import {
  Injectable,
  UnauthorizedException,
  ConflictException,
  Logger,
  OnModuleInit,
} from '@nestjs/common';
import * as argon2 from 'argon2';
import type { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { withUser } from '../prisma/context';
import { SessionService } from './session.service';
import { generateSlug } from '../common/utils/slug';
import { RegisterInput, LoginInput, AuthResponse, MeResponse } from '@crm/shared';

@Injectable()
export class AuthService implements OnModuleInit {
  private readonly logger = new Logger(AuthService.name);
  private dummyHash!: string;

  constructor(
    private readonly prisma: PrismaService,
    private readonly sessionService: SessionService,
  ) {}

  async onModuleInit(): Promise<void> {
    // Precompute dummy hash for constant-time login failure comparison
    this.dummyHash = await argon2.hash('DummyPassword123!', {
      type: argon2.argon2id,
      memoryCost: 65536,
      timeCost: 3,
      parallelism: 4,
    });
  }

  // Exposed for testing dummy hash verification without timing flakiness
  getDummyHash(): string {
    return this.dummyHash;
  }

  async verifyPassword(hash: string, plain: string): Promise<boolean> {
    return argon2.verify(hash, plain);
  }

  async register(
    input: RegisterInput,
    metadata?: { userAgent?: string; ip?: string },
  ): Promise<AuthResponse & { token: string }> {
    const passwordHash = await argon2.hash(input.password, {
      type: argon2.argon2id,
      memoryCost: 65536,
      timeCost: 3,
      parallelism: 4,
    });

    const workspaceName = input.workspaceName || `${input.name}'s Workspace`;

    // Atomically create user and first workspace
    const result = await this.prisma.$transaction(async (tx: Prisma.TransactionClient) => {
      // 1. Register user
      const [userRes] = await tx.$queryRaw<[{ auth_register_user: string }]>`
        SELECT auth_register_user(${input.email}, ${input.name}, ${passwordHash});
      `;
      const userId = userRes.auth_register_user;

      // 2. Set user context for workspace creation
      await tx.$executeRaw`SELECT set_config('app.user_id', ${userId}, true);`;

      // 3. Create workspace with retry on slug collision using SAVEPOINTs.
      // A slug unique_violation inside a Postgres transaction puts the tx in
      // error state (25P02). We isolate each attempt with a SAVEPOINT so only
      // the sub-statement rolls back, keeping the outer tx (with the new user)
      // alive for the next attempt.
      let workspaceId: string | null = null;
      let chosenSlug = '';
      const maxRetries = 3;

      for (let attempt = 0; attempt < maxRetries; attempt++) {
        const slug = generateSlug(workspaceName);
        const savepointName = `slug_retry_${attempt}`;
        try {
          await tx.$executeRawUnsafe(`SAVEPOINT ${savepointName}`);
          const [wsRes] = await tx.$queryRaw<[{ create_workspace: string }]>`
            SELECT create_workspace(${workspaceName}, ${slug});
          `;
          await tx.$executeRawUnsafe(`RELEASE SAVEPOINT ${savepointName}`);
          workspaceId = wsRes.create_workspace;
          chosenSlug = slug;
          break;
        } catch (err: unknown) {
          // Roll back only to the savepoint so the outer tx stays healthy
          await tx.$executeRawUnsafe(`ROLLBACK TO SAVEPOINT ${savepointName}`).catch(() => {});
          const errMsg = err instanceof Error ? err.message : String(err);
          if (errMsg.includes('Workspace slug already taken')) {
            if (attempt < maxRetries - 1) {
              continue;
            }
            throw new ConflictException('Failed to generate a unique workspace slug');
          }
          throw err;
        }
      }

      if (!workspaceId) {
        throw new ConflictException('Failed to generate a unique workspace slug');
      }

      return {
        userId,
        workspaceId,
        slug: chosenSlug,
      };
    });

    // 4. Create session
    const { token } = await this.sessionService.createSession(result.userId, metadata);

    return {
      user: {
        id: result.userId,
        name: input.name,
        email: input.email,
        createdAt: new Date(),
      },
      workspace: {
        id: result.workspaceId,
        name: workspaceName,
        slug: result.slug,
        role: 'owner',
      },
      token,
    };
  }

  async login(
    input: LoginInput,
    metadata?: { userAgent?: string; ip?: string },
  ): Promise<AuthResponse & { token: string }> {
    const rows = await this.prisma.$queryRaw<
      Array<{
        id: string;
        name: string;
        email: string;
        password_hash: string;
      }>
    >`
      SELECT * FROM auth_find_user_by_email(${input.email});
    `;

    if (!rows || rows.length === 0) {
      // Run verify against dummy hash so timing is uniform
      await this.verifyPassword(this.dummyHash, input.password);
      throw new UnauthorizedException('Invalid email or password');
    }

    const user = rows[0]!;
    const isPasswordValid = await this.verifyPassword(user.password_hash, input.password);

    if (!isPasswordValid) {
      throw new UnauthorizedException('Invalid email or password');
    }

    // Fetch primary/first workspace for response
    const memberships = await withUser(
      this.prisma,
      { userId: user.id },
      async (tx) => {
        return tx.workspaceMember.findMany({
          where: { userId: user.id },
          include: { workspace: true },
          take: 1,
        });
      },
    );

    const firstMembership = memberships[0];
    const defaultWorkspace = firstMembership
      ? {
          id: firstMembership.workspace.id,
          name: firstMembership.workspace.name,
          slug: firstMembership.workspace.slug,
          role: firstMembership.role as 'owner' | 'admin' | 'member',
        }
      : undefined;

    const { token } = await this.sessionService.createSession(user.id, metadata);

    return {
      user: {
        id: user.id,
        name: user.name,
        email: user.email,
        createdAt: new Date(),
      },
      workspace: defaultWorkspace,
      token,
    };
  }

  async logout(rawToken: string, userId: string): Promise<void> {
    await this.sessionService.deleteSession(rawToken, userId);
  }

  async getMe(userId: string): Promise<MeResponse> {
    return withUser(this.prisma, { userId }, async (tx) => {
      const user = await tx.user.findUniqueOrThrow({
        where: { id: userId },
      });

      const members = await tx.workspaceMember.findMany({
        where: { userId },
        include: { workspace: true },
      });

      return {
        user: {
          id: user.id,
          name: user.name,
          email: user.email,
        },
        workspaces: members.map((m) => ({
          id: m.workspace.id,
          name: m.workspace.name,
          slug: m.workspace.slug,
          role: m.role as 'owner' | 'admin' | 'member',
        })),
      };
    });
  }
}

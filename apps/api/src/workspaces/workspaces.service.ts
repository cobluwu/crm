import {
  Injectable,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { withUser, withWorkspace } from '../prisma/context';
import { generateSlug } from '../common/utils/slug';
import {
  CreateWorkspaceInput,
  UpdateWorkspaceInput,
  WorkspaceResponse,
} from '@crm/shared';

@Injectable()
export class WorkspacesService {
  constructor(private readonly prisma: PrismaService) {}

  async listUserWorkspaces(userId: string): Promise<WorkspaceResponse[]> {
    return withUser(this.prisma, { userId }, async (tx) => {
      const members = await tx.workspaceMember.findMany({
        where: { userId },
        include: { workspace: true },
        orderBy: { createdAt: 'desc' },
      });

      return members.map((m) => ({
        id: m.workspace.id,
        name: m.workspace.name,
        slug: m.workspace.slug,
        createdAt: m.workspace.createdAt,
        role: m.role as 'owner' | 'admin' | 'member',
      }));
    });
  }

  async createWorkspace(
    userId: string,
    input: CreateWorkspaceInput,
  ): Promise<WorkspaceResponse> {
    const maxRetries = 3;
    let createdWsId: string | null = null;
    let chosenSlug = '';

    // Each retry attempt runs in its own independent transaction so a
    // unique_violation on slug does NOT poison subsequent Postgres queries
    // with error code 25P02 ("current transaction is aborted").
    for (let attempt = 0; attempt < maxRetries; attempt++) {
      const slug = generateSlug(input.name);
      try {
        await withUser(this.prisma, { userId }, async (tx) => {
          const [res] = await tx.$queryRaw<[{ create_workspace: string }]>`
            SELECT create_workspace(${input.name}, ${slug});
          `;
          createdWsId = res.create_workspace;
          chosenSlug = slug;
        });
        break; // success — exit retry loop
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : String(err);
        if (msg.includes('Workspace slug already taken')) {
          if (attempt < maxRetries - 1) {
            continue; // next attempt uses a fresh transaction
          }
          throw new ConflictException('Failed to generate a unique workspace slug');
        }
        throw err;
      }
    }

    if (!createdWsId) {
      throw new ConflictException('Failed to generate a unique workspace slug');
    }

    return {
      id: createdWsId,
      name: input.name,
      slug: chosenSlug,
      createdAt: new Date(),
      role: 'owner',
    };
  }

  async getWorkspace(
    userId: string,
    workspaceId: string,
  ): Promise<WorkspaceResponse> {
    return withWorkspace(
      this.prisma,
      { userId, workspaceId },
      async (tx) => {
        const ws = await tx.workspace.findUnique({
          where: { id: workspaceId },
          include: {
            members: {
              where: { userId },
            },
          },
        });

        if (!ws) {
          throw new NotFoundException('Workspace not found');
        }

        return {
          id: ws.id,
          name: ws.name,
          slug: ws.slug,
          createdAt: ws.createdAt,
          role: (ws.members[0]?.role as 'owner' | 'admin' | 'member') || 'member',
        };
      },
    );
  }

  async updateWorkspace(
    userId: string,
    workspaceId: string,
    input: UpdateWorkspaceInput,
  ): Promise<WorkspaceResponse> {
    return withWorkspace(
      this.prisma,
      { userId, workspaceId },
      async (tx) => {
        const updated = await tx.workspace.update({
          where: { id: workspaceId },
          data: { name: input.name },
        });

        return {
          id: updated.id,
          name: updated.name,
          slug: updated.slug,
          createdAt: updated.createdAt,
        };
      },
    );
  }

  async deleteWorkspace(
    userId: string,
    workspaceId: string,
  ): Promise<{ success: boolean }> {
    return withWorkspace(
      this.prisma,
      { userId, workspaceId },
      async (tx) => {
        await tx.workspace.delete({
          where: { id: workspaceId },
        });
        return { success: true };
      },
    );
  }
}

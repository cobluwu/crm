import {
  Injectable,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import * as crypto from 'crypto';
import { getEnv } from '../../config/env';
import { PrismaService } from '../../prisma/prisma.service';
import { withWorkspace, withUser } from '../../prisma/context';
import {
  CreateInvitationInput,
  CreateInvitationResponse,
  InvitationResponse,
} from '@crm/shared';

@Injectable()
export class InvitationsService {
  constructor(private readonly prisma: PrismaService) {}

  private hashToken(token: string): string {
    return crypto.createHash('sha256').update(token).digest('hex');
  }

  async createInvitation(
    actingUserId: string,
    workspaceId: string,
    input: CreateInvitationInput,
  ): Promise<CreateInvitationResponse> {
    const email = input.email.toLowerCase().trim();

    return withWorkspace(
      this.prisma,
      { userId: actingUserId, workspaceId },
      async (tx) => {
        // Amendment 8: Return 409 if email already belongs to a member of that workspace
        const existingMembers = await tx.workspaceMember.findMany({
          where: {
            workspaceId,
            user: {
              email,
            },
          },
        });

        if (existingMembers.length > 0) {
          throw new ConflictException(
            'A user with this email is already a member of this workspace',
          );
        }

        // Check if an existing unaccepted, unexpired invitation exists
        const existingInv = await tx.invitation.findFirst({
          where: {
            workspaceId,
            email,
            acceptedAt: null,
            expiresAt: { gt: new Date() },
          },
        });

        if (existingInv) {
          throw new ConflictException(
            'An active invitation for this email already exists',
          );
        }

        const rawToken = crypto.randomBytes(32).toString('hex');
        const tokenHash = this.hashToken(rawToken);
        const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000); // 7 days

        const created = await tx.invitation.create({
          data: {
            workspaceId,
            email,
            role: input.role,
            tokenHash,
            expiresAt,
            invitedBy: actingUserId,
          },
        });

        const env = getEnv();
        return {
          id: created.id,
          workspaceId: created.workspaceId,
          email: created.email,
          role: created.role as 'admin' | 'member',
          expiresAt: created.expiresAt,
          acceptedAt: created.acceptedAt,
          invitedBy: created.invitedBy,
          inviteLink: `${env.WEB_URL}/accept-invite?token=${rawToken}`,
        };
      },
    );
  }

  async listInvitations(
    actingUserId: string,
    workspaceId: string,
  ): Promise<InvitationResponse[]> {
    return withWorkspace(
      this.prisma,
      { userId: actingUserId, workspaceId },
      async (tx) => {
        const invs = await tx.invitation.findMany({
          where: {
            workspaceId,
            acceptedAt: null,
            expiresAt: { gt: new Date() },
          },
          orderBy: { expiresAt: 'asc' },
        });

        return invs.map((inv) => ({
          id: inv.id,
          workspaceId: inv.workspaceId,
          email: inv.email,
          role: inv.role as 'admin' | 'member',
          expiresAt: inv.expiresAt,
          acceptedAt: inv.acceptedAt,
          invitedBy: inv.invitedBy,
        }));
      },
    );
  }

  async revokeInvitation(
    actingUserId: string,
    workspaceId: string,
    invitationId: string,
  ): Promise<{ success: boolean }> {
    return withWorkspace(
      this.prisma,
      { userId: actingUserId, workspaceId },
      async (tx) => {
        const existing = await tx.invitation.findUnique({
          where: { id: invitationId },
        });

        if (!existing || existing.workspaceId !== workspaceId) {
          throw new NotFoundException('Invitation not found');
        }

        await tx.invitation.delete({
          where: { id: invitationId },
        });

        return { success: true };
      },
    );
  }

  async acceptInvitation(
    userId: string,
    rawToken: string,
  ): Promise<{ workspaceId: string; role: string }> {
    const tokenHash = this.hashToken(rawToken);

    return withUser(this.prisma, { userId }, async (tx) => {
      const rows = await tx.$queryRaw<
        Array<{ workspace_id: string; role: string }>
      >`
        SELECT * FROM accept_invitation(${tokenHash});
      `;

      if (!rows || rows.length === 0) {
        throw new NotFoundException('Invitation not found or invalid');
      }

      return {
        workspaceId: rows[0]!.workspace_id,
        role: rows[0]!.role,
      };
    });
  }
}

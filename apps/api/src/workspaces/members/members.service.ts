import {
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { withWorkspace } from '../../prisma/context';
import {
  UpdateMemberRoleInput,
  MemberResponse,
} from '@crm/shared';

@Injectable()
export class MembersService {
  constructor(private readonly prisma: PrismaService) {}

  async listMembers(
    actingUserId: string,
    workspaceId: string,
  ): Promise<MemberResponse[]> {
    return withWorkspace(
      this.prisma,
      { userId: actingUserId, workspaceId },
      async (tx) => {
        const members = await tx.workspaceMember.findMany({
          where: { workspaceId },
          include: {
            user: {
              select: {
                id: true,
                name: true,
                email: true,
              },
            },
          },
          orderBy: { createdAt: 'asc' },
        });

        return members.map((m) => ({
          userId: m.userId,
          workspaceId: m.workspaceId,
          role: m.role as 'owner' | 'admin' | 'member',
          createdAt: m.createdAt,
          user: m.user,
        }));
      },
    );
  }

  async updateMemberRole(
    actingUserId: string,
    workspaceId: string,
    targetUserId: string,
    input: UpdateMemberRoleInput,
  ): Promise<MemberResponse> {
    return withWorkspace(
      this.prisma,
      { userId: actingUserId, workspaceId },
      async (tx) => {
        // Find existing membership
        const existing = await tx.workspaceMember.findUnique({
          where: {
            workspaceId_userId: {
              workspaceId,
              userId: targetUserId,
            },
          },
        });

        if (!existing) {
          throw new NotFoundException('Member not found in workspace');
        }

        // DB trigger `validate_workspace_member_mutation` enforces owner-only permissions for granting/demoting owner
        const updated = await tx.workspaceMember.update({
          where: {
            workspaceId_userId: {
              workspaceId,
              userId: targetUserId,
            },
          },
          data: {
            role: input.role,
          },
          include: {
            user: {
              select: {
                id: true,
                name: true,
                email: true,
              },
            },
          },
        });

        return {
          userId: updated.userId,
          workspaceId: updated.workspaceId,
          role: updated.role as 'owner' | 'admin' | 'member',
          createdAt: updated.createdAt,
          user: updated.user,
        };
      },
    );
  }

  async removeMember(
    actingUserId: string,
    workspaceId: string,
    targetUserId: string,
  ): Promise<{ success: boolean }> {
    return withWorkspace(
      this.prisma,
      { userId: actingUserId, workspaceId },
      async (tx) => {
        // Serialize with deal owner assignment/update to prevent P2003 FK violations and ON DELETE SET NULL lock inversions
        await tx.$executeRaw`
          SELECT pg_advisory_xact_lock(hashtextextended('pipelines:' || ${workspaceId}, 0))
        `;

        const existing = await tx.workspaceMember.findUnique({
          where: {
            workspaceId_userId: {
              workspaceId,
              userId: targetUserId,
            },
          },
        });

        if (!existing) {
          throw new NotFoundException('Member not found in workspace');
        }

        // DB trigger enforces that only owner can remove owner, and last owner cannot be removed
        await tx.workspaceMember.delete({
          where: {
            workspaceId_userId: {
              workspaceId,
              userId: targetUserId,
            },
          },
        });

        return { success: true };
      },
    );
  }

  async leaveWorkspace(
    actingUserId: string,
    workspaceId: string,
  ): Promise<{ success: boolean }> {
    return withWorkspace(
      this.prisma,
      { userId: actingUserId, workspaceId },
      async (tx) => {
        // Serialize with deal owner assignment/update to prevent P2003 FK violations and ON DELETE SET NULL lock inversions
        await tx.$executeRaw`
          SELECT pg_advisory_xact_lock(hashtextextended('pipelines:' || ${workspaceId}, 0))
        `;

        // DB trigger ensures last remaining owner cannot leave
        await tx.workspaceMember.delete({
          where: {
            workspaceId_userId: {
              workspaceId,
              userId: actingUserId,
            },
          },
        });

        return { success: true };
      },
    );
  }
}

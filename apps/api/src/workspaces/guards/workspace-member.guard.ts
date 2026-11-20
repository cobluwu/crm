import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  BadRequestException,
  Injectable,
} from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { withUser } from '../../prisma/context';
import { AuthenticatedRequest } from '../../auth/guards/auth.guard';
import { WorkspaceRole } from '@crm/shared';
import { isValidUuid } from '../../common/utils/uuid';

export interface WorkspaceContext {
  id: string;
  role: WorkspaceRole;
}

export interface WorkspaceRequest extends AuthenticatedRequest {
  workspace: WorkspaceContext;
}

@Injectable()
export class WorkspaceMemberGuard implements CanActivate {
  constructor(private readonly prisma: PrismaService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<WorkspaceRequest>();
    const workspaceId = request.params['workspaceId'];

    if (!workspaceId) {
      throw new BadRequestException('Workspace ID route parameter is required');
    }

    if (!isValidUuid(workspaceId)) {
      throw new BadRequestException('Invalid workspace ID format');
    }

    if (!request.user || !request.user.id) {
      throw new ForbiddenException('User context required');
    }

    // Read user's role from their own workspace_members row under withUser
    const member = await withUser(
      this.prisma,
      { userId: request.user.id },
      async (tx) => {
        return tx.workspaceMember.findUnique({
          where: {
            workspaceId_userId: {
              workspaceId,
              userId: request.user.id,
            },
          },
        });
      },
    );

    if (!member) {
      throw new ForbiddenException('Not a member of this workspace');
    }

    request.workspace = {
      id: workspaceId,
      role: member.role as WorkspaceRole,
    };

    return true;
  }
}

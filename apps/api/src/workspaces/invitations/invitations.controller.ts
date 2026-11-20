import {
  Controller,
  Get,
  Post,
  Delete,
  Param,
  Body,
  Req,
  UseGuards,
  BadRequestException,
} from '@nestjs/common';
import { InvitationsService } from './invitations.service';
import { AuthGuard, AuthenticatedRequest } from '../../auth/guards/auth.guard';
import {
  WorkspaceMemberGuard,
  WorkspaceRequest,
} from '../guards/workspace-member.guard';
import { RolesGuard, Roles } from '../guards/roles.guard';
import {
  createInvitationSchema,
  acceptInvitationSchema,
  CreateInvitationInput,
  AcceptInvitationInput,
  CreateInvitationResponse,
  InvitationResponse,
} from '@crm/shared';
import { isValidUuid } from '../../common/utils/uuid';

@Controller('workspaces/:workspaceId/invitations')
export class WorkspaceInvitationsController {
  constructor(private readonly invitationsService: InvitationsService) {}

  @Post()
  @UseGuards(AuthGuard, WorkspaceMemberGuard, RolesGuard)
  @Roles('owner', 'admin')
  async createInvitation(
    @Param('workspaceId') workspaceId: string,
    @Body() body: unknown,
    @Req() req: WorkspaceRequest,
  ): Promise<CreateInvitationResponse> {
    const parse = createInvitationSchema.safeParse(body);
    if (!parse.success) {
      throw new BadRequestException({
        message: 'Validation failed',
        details: parse.error.flatten().fieldErrors,
      });
    }

    return this.invitationsService.createInvitation(
      req.user.id,
      workspaceId,
      parse.data as CreateInvitationInput,
    );
  }

  @Get()
  @UseGuards(AuthGuard, WorkspaceMemberGuard, RolesGuard)
  @Roles('owner', 'admin')
  async listInvitations(
    @Param('workspaceId') workspaceId: string,
    @Req() req: WorkspaceRequest,
  ): Promise<InvitationResponse[]> {
    return this.invitationsService.listInvitations(req.user.id, workspaceId);
  }

  @Delete(':invitationId')
  @UseGuards(AuthGuard, WorkspaceMemberGuard, RolesGuard)
  @Roles('owner', 'admin')
  async revokeInvitation(
    @Param('workspaceId') workspaceId: string,
    @Param('invitationId') invitationId: string,
    @Req() req: WorkspaceRequest,
  ): Promise<{ success: boolean }> {
    if (!isValidUuid(invitationId)) {
      throw new BadRequestException('Invalid invitation ID format');
    }

    return this.invitationsService.revokeInvitation(
      req.user.id,
      workspaceId,
      invitationId,
    );
  }
}

@Controller('invitations')
export class PublicInvitationsController {
  constructor(private readonly invitationsService: InvitationsService) {}

  @Post('accept')
  @UseGuards(AuthGuard)
  async acceptInvitation(
    @Body() body: unknown,
    @Req() req: AuthenticatedRequest,
  ): Promise<{ workspaceId: string; role: string }> {
    const parse = acceptInvitationSchema.safeParse(body);
    if (!parse.success) {
      throw new BadRequestException({
        message: 'Validation failed',
        details: parse.error.flatten().fieldErrors,
      });
    }

    const { token } = parse.data as AcceptInvitationInput;
    return this.invitationsService.acceptInvitation(req.user.id, token);
  }
}

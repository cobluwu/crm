import {
  Controller,
  Get,
  Patch,
  Delete,
  Post,
  Param,
  Body,
  Req,
  UseGuards,
  HttpCode,
  HttpStatus,
  BadRequestException,
} from '@nestjs/common';
import { MembersService } from './members.service';
import { AuthGuard } from '../../auth/guards/auth.guard';
import {
  WorkspaceMemberGuard,
  WorkspaceRequest,
} from '../guards/workspace-member.guard';
import { RolesGuard, Roles } from '../guards/roles.guard';
import {
  updateMemberRoleSchema,
  UpdateMemberRoleInput,
  MemberResponse,
} from '@crm/shared';
import { isValidUuid } from '../../common/utils/uuid';

@Controller('workspaces/:workspaceId/members')
export class MembersController {
  constructor(private readonly membersService: MembersService) {}

  @Get()
  @UseGuards(AuthGuard, WorkspaceMemberGuard)
  async listMembers(
    @Param('workspaceId') workspaceId: string,
    @Req() req: WorkspaceRequest,
  ): Promise<MemberResponse[]> {
    return this.membersService.listMembers(req.user.id, workspaceId);
  }

  @Patch(':userId')
  @UseGuards(AuthGuard, WorkspaceMemberGuard, RolesGuard)
  @Roles('owner', 'admin')
  async updateMemberRole(
    @Param('workspaceId') workspaceId: string,
    @Param('userId') targetUserId: string,
    @Body() body: unknown,
    @Req() req: WorkspaceRequest,
  ): Promise<MemberResponse> {
    if (!isValidUuid(targetUserId)) {
      throw new BadRequestException('Invalid user ID format');
    }

    const parse = updateMemberRoleSchema.safeParse(body);
    if (!parse.success) {
      throw new BadRequestException({
        message: 'Validation failed',
        details: parse.error.flatten().fieldErrors,
      });
    }

    return this.membersService.updateMemberRole(
      req.user.id,
      workspaceId,
      targetUserId,
      parse.data as UpdateMemberRoleInput,
    );
  }

  @Delete(':userId')
  @UseGuards(AuthGuard, WorkspaceMemberGuard, RolesGuard)
  @Roles('owner', 'admin')
  async removeMember(
    @Param('workspaceId') workspaceId: string,
    @Param('userId') targetUserId: string,
    @Req() req: WorkspaceRequest,
  ): Promise<{ success: boolean }> {
    if (!isValidUuid(targetUserId)) {
      throw new BadRequestException('Invalid user ID format');
    }

    return this.membersService.removeMember(req.user.id, workspaceId, targetUserId);
  }

  @Post('leave')
  @HttpCode(HttpStatus.OK)
  @UseGuards(AuthGuard, WorkspaceMemberGuard)
  async leaveWorkspace(
    @Param('workspaceId') workspaceId: string,
    @Req() req: WorkspaceRequest,
  ): Promise<{ success: boolean }> {
    return this.membersService.leaveWorkspace(req.user.id, workspaceId);
  }
}

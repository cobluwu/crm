import { Module } from '@nestjs/common';
import { WorkspacesController } from './workspaces.controller';
import { WorkspacesService } from './workspaces.service';
import { MembersController } from './members/members.controller';
import { MembersService } from './members/members.service';
import {
  WorkspaceInvitationsController,
  PublicInvitationsController,
} from './invitations/invitations.controller';
import { InvitationsService } from './invitations/invitations.service';
import { WorkspaceMemberGuard } from './guards/workspace-member.guard';
import { RolesGuard } from './guards/roles.guard';
import { AuthModule } from '../auth/auth.module';

@Module({
  imports: [AuthModule],
  controllers: [
    WorkspacesController,
    MembersController,
    WorkspaceInvitationsController,
    PublicInvitationsController,
  ],
  providers: [
    WorkspacesService,
    MembersService,
    InvitationsService,
    WorkspaceMemberGuard,
    RolesGuard,
  ],
  exports: [WorkspacesService, WorkspaceMemberGuard, RolesGuard],
})
export class WorkspacesModule {}

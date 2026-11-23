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
import { FieldDefinitionsController } from './field-definitions/field-definitions.controller';
import { FieldDefinitionsService } from './field-definitions/field-definitions.service';
import { CompaniesController } from './companies/companies.controller';
import { CompaniesService } from './companies/companies.service';
import { PeopleController } from './people/people.controller';
import { PeopleService } from './people/people.service';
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
    FieldDefinitionsController,
    CompaniesController,
    PeopleController,
  ],
  providers: [
    WorkspacesService,
    MembersService,
    InvitationsService,
    FieldDefinitionsService,
    CompaniesService,
    PeopleService,
    WorkspaceMemberGuard,
    RolesGuard,
  ],
  exports: [
    WorkspacesService,
    FieldDefinitionsService,
    CompaniesService,
    PeopleService,
    WorkspaceMemberGuard,
    RolesGuard,
  ],
})
export class WorkspacesModule {}

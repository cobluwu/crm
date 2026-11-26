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
import { PipelinesController } from './pipelines/pipelines.controller';
import { PipelinesService } from './pipelines/pipelines.service';
import { DealsController } from './deals/deals.controller';
import { DealsService } from './deals/deals.service';
import { NotesController } from './notes/notes.controller';
import { NotesService } from './notes/notes.service';
import { TasksController } from './tasks/tasks.controller';
import { TasksService } from './tasks/tasks.service';
import { ActivityController } from './activity/activity.controller';
import { ActivityService } from './activity/activity.service';
import { SavedViewsController } from './saved-views/saved-views.controller';
import { SavedViewsService } from './saved-views/saved-views.service';
import { DashboardController } from './dashboard/dashboard.controller';
import { DashboardService } from './dashboard/dashboard.service';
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
    PipelinesController,
    DealsController,
    NotesController,
    TasksController,
    ActivityController,
    SavedViewsController,
    DashboardController,
  ],
  providers: [
    WorkspacesService,
    MembersService,
    InvitationsService,
    FieldDefinitionsService,
    CompaniesService,
    PeopleService,
    PipelinesService,
    DealsService,
    NotesService,
    TasksService,
    ActivityService,
    SavedViewsService,
    DashboardService,
    WorkspaceMemberGuard,
    RolesGuard,
  ],
  exports: [
    WorkspacesService,
    FieldDefinitionsService,
    CompaniesService,
    PeopleService,
    PipelinesService,
    DealsService,
    NotesService,
    TasksService,
    ActivityService,
    SavedViewsService,
    DashboardService,
    WorkspaceMemberGuard,
    RolesGuard,
  ],
})
export class WorkspacesModule {}

import {
  Controller,
  Get,
  Post,
  Patch,
  Delete,
  Body,
  Param,
  Req,
  UseGuards,
  BadRequestException,
} from '@nestjs/common';
import { WorkspacesService } from './workspaces.service';
import { AuthGuard, AuthenticatedRequest } from '../auth/guards/auth.guard';
import { WorkspaceMemberGuard, WorkspaceRequest } from './guards/workspace-member.guard';
import { RolesGuard, Roles } from './guards/roles.guard';
import {
  createWorkspaceSchema,
  updateWorkspaceSchema,
  CreateWorkspaceInput,
  UpdateWorkspaceInput,
  WorkspaceResponse,
} from '@crm/shared';

@Controller('workspaces')
export class WorkspacesController {
  constructor(private readonly workspacesService: WorkspacesService) {}

  @Get()
  @UseGuards(AuthGuard)
  async listUserWorkspaces(
    @Req() req: AuthenticatedRequest,
  ): Promise<WorkspaceResponse[]> {
    return this.workspacesService.listUserWorkspaces(req.user.id);
  }

  @Post()
  @UseGuards(AuthGuard)
  async createWorkspace(
    @Body() body: unknown,
    @Req() req: AuthenticatedRequest,
  ): Promise<WorkspaceResponse> {
    const parse = createWorkspaceSchema.safeParse(body);
    if (!parse.success) {
      throw new BadRequestException({
        message: 'Validation failed',
        details: parse.error.flatten().fieldErrors,
      });
    }

    return this.workspacesService.createWorkspace(
      req.user.id,
      parse.data as CreateWorkspaceInput,
    );
  }

  @Get(':workspaceId')
  @UseGuards(AuthGuard, WorkspaceMemberGuard)
  async getWorkspace(
    @Param('workspaceId') workspaceId: string,
    @Req() req: WorkspaceRequest,
  ): Promise<WorkspaceResponse> {
    return this.workspacesService.getWorkspace(req.user.id, workspaceId);
  }

  @Patch(':workspaceId')
  @UseGuards(AuthGuard, WorkspaceMemberGuard, RolesGuard)
  @Roles('owner', 'admin')
  async updateWorkspace(
    @Param('workspaceId') workspaceId: string,
    @Body() body: unknown,
    @Req() req: WorkspaceRequest,
  ): Promise<WorkspaceResponse> {
    const parse = updateWorkspaceSchema.safeParse(body);
    if (!parse.success) {
      throw new BadRequestException({
        message: 'Validation failed',
        details: parse.error.flatten().fieldErrors,
      });
    }

    return this.workspacesService.updateWorkspace(
      req.user.id,
      workspaceId,
      parse.data as UpdateWorkspaceInput,
    );
  }

  @Delete(':workspaceId')
  @UseGuards(AuthGuard, WorkspaceMemberGuard, RolesGuard)
  @Roles('owner')
  async deleteWorkspace(
    @Param('workspaceId') workspaceId: string,
    @Req() req: WorkspaceRequest,
  ): Promise<{ success: boolean }> {
    return this.workspacesService.deleteWorkspace(req.user.id, workspaceId);
  }
}

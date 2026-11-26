import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import {
  createSavedViewSchema,
  deleteSavedViewSchema,
  listSavedViewsQuerySchema,
  SavedViewResponse,
  updateSavedViewSchema,
} from '@crm/shared';
import { AuthGuard } from '../../auth/guards/auth.guard';
import {
  WorkspaceMemberGuard,
  WorkspaceRequest,
} from '../guards/workspace-member.guard';
import { assertUuidParam, parseOrThrow } from '../common/validation.helpers';
import { SavedViewsService } from './saved-views.service';

@Controller('workspaces/:workspaceId/saved-views')
@UseGuards(AuthGuard, WorkspaceMemberGuard)
export class SavedViewsController {
  constructor(private readonly savedViewsService: SavedViewsService) {}

  @Get()
  async list(
    @Param('workspaceId') workspaceId: string,
    @Req() req: WorkspaceRequest,
    @Query() rawQuery: Record<string, unknown>,
  ): Promise<{ data: SavedViewResponse[] }> {
    assertUuidParam(workspaceId, 'workspace');
    const query = parseOrThrow(listSavedViewsQuerySchema, rawQuery ?? {});
    return this.savedViewsService.list(req.user.id, workspaceId, query);
  }

  @Get(':viewId')
  async getById(
    @Param('workspaceId') workspaceId: string,
    @Param('viewId') viewId: string,
    @Req() req: WorkspaceRequest,
  ): Promise<SavedViewResponse> {
    assertUuidParam(workspaceId, 'workspace');
    assertUuidParam(viewId, 'saved view');
    return this.savedViewsService.getById(req.user.id, workspaceId, viewId);
  }

  @Post()
  @HttpCode(HttpStatus.CREATED)
  async create(
    @Param('workspaceId') workspaceId: string,
    @Req() req: WorkspaceRequest,
    @Body() body: unknown,
  ): Promise<SavedViewResponse> {
    assertUuidParam(workspaceId, 'workspace');
    const input = parseOrThrow(createSavedViewSchema, body ?? {});
    return this.savedViewsService.create(
      req.user.id,
      workspaceId,
      req.workspace.role,
      input,
    );
  }

  @Patch(':viewId')
  async update(
    @Param('workspaceId') workspaceId: string,
    @Param('viewId') viewId: string,
    @Req() req: WorkspaceRequest,
    @Body() body: unknown,
  ): Promise<SavedViewResponse> {
    assertUuidParam(workspaceId, 'workspace');
    assertUuidParam(viewId, 'saved view');
    const input = parseOrThrow(updateSavedViewSchema, body ?? {});
    return this.savedViewsService.update(
      req.user.id,
      workspaceId,
      req.workspace.role,
      viewId,
      input,
    );
  }

  @Delete(':viewId')
  async delete(
    @Param('workspaceId') workspaceId: string,
    @Param('viewId') viewId: string,
    @Req() req: WorkspaceRequest,
    @Body() body: unknown,
  ): Promise<{ success: true }> {
    assertUuidParam(workspaceId, 'workspace');
    assertUuidParam(viewId, 'saved view');
    const input = parseOrThrow(deleteSavedViewSchema, body ?? {});
    return this.savedViewsService.delete(
      req.user.id,
      workspaceId,
      req.workspace.role,
      viewId,
      input,
    );
  }
}

import {
  Controller,
  Get,
  Post,
  Patch,
  Delete,
  Body,
  Param,
  Query,
  Req,
  UseGuards,
  HttpCode,
  HttpStatus,
} from '@nestjs/common';
import { AuthGuard } from '../../auth/guards/auth.guard';
import {
  WorkspaceMemberGuard,
  WorkspaceRequest,
} from '../guards/workspace-member.guard';
import { TasksService } from './tasks.service';
import { assertUuidParam, parseOrThrow } from '../common/validation.helpers';
import {
  createTaskSchema,
  updateTaskSchema,
  taskVersionActionSchema,
  listTasksQuerySchema,
  TaskResponse,
  PaginatedResponse,
} from '@crm/shared';

@Controller('workspaces/:workspaceId/tasks')
@UseGuards(AuthGuard, WorkspaceMemberGuard)
export class TasksController {
  constructor(private readonly tasksService: TasksService) {}

  @Get()
  async list(
    @Param('workspaceId') workspaceId: string,
    @Req() req: WorkspaceRequest,
    @Query() rawQuery: Record<string, unknown>,
  ): Promise<PaginatedResponse<TaskResponse>> {
    assertUuidParam(workspaceId, 'workspace');
    const query = parseOrThrow(listTasksQuerySchema, rawQuery ?? {});
    return this.tasksService.list(req.user.id, workspaceId, query);
  }

  @Post()
  @HttpCode(HttpStatus.CREATED)
  async create(
    @Param('workspaceId') workspaceId: string,
    @Req() req: WorkspaceRequest,
    @Body() body: unknown,
  ): Promise<TaskResponse> {
    assertUuidParam(workspaceId, 'workspace');
    const input = parseOrThrow(createTaskSchema, body ?? {});
    return this.tasksService.create(req.user.id, workspaceId, input);
  }

  @Patch(':taskId')
  async update(
    @Param('workspaceId') workspaceId: string,
    @Param('taskId') taskId: string,
    @Req() req: WorkspaceRequest,
    @Body() body: unknown,
  ): Promise<TaskResponse> {
    assertUuidParam(workspaceId, 'workspace');
    assertUuidParam(taskId, 'task');
    const input = parseOrThrow(updateTaskSchema, body ?? {});
    return this.tasksService.update(req.user.id, workspaceId, taskId, input);
  }

  @Post(':taskId/complete')
  @HttpCode(HttpStatus.OK)
  async complete(
    @Param('workspaceId') workspaceId: string,
    @Param('taskId') taskId: string,
    @Req() req: WorkspaceRequest,
    @Body() body: unknown,
  ): Promise<TaskResponse> {
    assertUuidParam(workspaceId, 'workspace');
    assertUuidParam(taskId, 'task');
    const input = parseOrThrow(taskVersionActionSchema, body ?? {});
    return this.tasksService.complete(req.user.id, workspaceId, taskId, input);
  }

  @Post(':taskId/reopen')
  @HttpCode(HttpStatus.OK)
  async reopen(
    @Param('workspaceId') workspaceId: string,
    @Param('taskId') taskId: string,
    @Req() req: WorkspaceRequest,
    @Body() body: unknown,
  ): Promise<TaskResponse> {
    assertUuidParam(workspaceId, 'workspace');
    assertUuidParam(taskId, 'task');
    const input = parseOrThrow(taskVersionActionSchema, body ?? {});
    return this.tasksService.reopen(req.user.id, workspaceId, taskId, input);
  }

  @Delete(':taskId')
  async softDelete(
    @Param('workspaceId') workspaceId: string,
    @Param('taskId') taskId: string,
    @Req() req: WorkspaceRequest,
    @Body() body: unknown,
  ): Promise<{ success: true }> {
    assertUuidParam(workspaceId, 'workspace');
    assertUuidParam(taskId, 'task');
    const input = parseOrThrow(taskVersionActionSchema, body ?? {});
    return this.tasksService.softDelete(
      req.user.id,
      workspaceId,
      req.workspace.role,
      taskId,
      input,
    );
  }
}

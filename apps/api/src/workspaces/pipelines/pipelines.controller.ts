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
  HttpCode,
  HttpStatus,
  BadRequestException,
} from '@nestjs/common';
import { PipelinesService } from './pipelines.service';
import { AuthGuard } from '../../auth/guards/auth.guard';
import {
  WorkspaceMemberGuard,
  WorkspaceRequest,
} from '../guards/workspace-member.guard';
import { RolesGuard, Roles } from '../guards/roles.guard';
import { isValidUuid } from '../../common/utils/uuid';
import {
  createPipelineSchema,
  updatePipelineSchema,
  setDefaultPipelineSchema,
  deletePipelineSchema,
  createPipelineStageSchema,
  updatePipelineStageSchema,
  reorderPipelineStagesSchema,
  deletePipelineStageSchema,
  CreatePipelineInput,
  UpdatePipelineInput,
  SetDefaultPipelineInput,
  DeletePipelineInput,
  CreatePipelineStageInput,
  UpdatePipelineStageInput,
  ReorderPipelineStagesInput,
  DeletePipelineStageInput,
  PipelineResponse,
  PipelineStageResponse,
  ArchivePipelineResponse,
  ArchivePipelineStageResponse,
} from '@crm/shared';

function assertUuidParam(value: string, label: string): void {
  if (!isValidUuid(value)) {
    throw new BadRequestException(`Invalid ${label} ID format`);
  }
}

function parseBodyOrThrow<T>(
  schema: { safeParse: (data: unknown) => { success: true; data: T } | { success: false; error: { flatten: () => { fieldErrors: unknown; formErrors: unknown } } } },
  rawBody: unknown,
): T {
  const result = schema.safeParse(rawBody);
  if (!result.success) {
    const flattened = result.error.flatten();
    throw new BadRequestException({
      message: 'Validation failed',
      details: {
        fieldErrors: flattened.fieldErrors,
        ...(Array.isArray(flattened.formErrors) && flattened.formErrors.length > 0
          ? { formErrors: flattened.formErrors }
          : {}),
      },
    });
  }
  return result.data;
}

@Controller('workspaces/:workspaceId/pipelines')
export class PipelinesController {
  constructor(private readonly pipelinesService: PipelinesService) {}

  @Get()
  @UseGuards(AuthGuard, WorkspaceMemberGuard)
  async list(
    @Param('workspaceId') workspaceId: string,
    @Req() req: WorkspaceRequest,
  ): Promise<PipelineResponse[]> {
    return this.pipelinesService.list(req.user.id, workspaceId);
  }

  @Post()
  @UseGuards(AuthGuard, WorkspaceMemberGuard, RolesGuard)
  @Roles('owner', 'admin')
  async create(
    @Param('workspaceId') workspaceId: string,
    @Req() req: WorkspaceRequest,
    @Body() body: unknown,
  ): Promise<PipelineResponse> {
    const input = parseBodyOrThrow<CreatePipelineInput>(
      createPipelineSchema,
      body,
    );
    return this.pipelinesService.create(req.user.id, workspaceId, input);
  }

  @Get(':id')
  @UseGuards(AuthGuard, WorkspaceMemberGuard)
  async getById(
    @Param('workspaceId') workspaceId: string,
    @Param('id') pipelineId: string,
    @Req() req: WorkspaceRequest,
  ): Promise<PipelineResponse> {
    assertUuidParam(pipelineId, 'pipeline');
    return this.pipelinesService.getById(req.user.id, workspaceId, pipelineId);
  }

  @Patch(':id')
  @UseGuards(AuthGuard, WorkspaceMemberGuard, RolesGuard)
  @Roles('owner', 'admin')
  async update(
    @Param('workspaceId') workspaceId: string,
    @Param('id') pipelineId: string,
    @Req() req: WorkspaceRequest,
    @Body() body: unknown,
  ): Promise<PipelineResponse> {
    assertUuidParam(pipelineId, 'pipeline');
    const input = parseBodyOrThrow<UpdatePipelineInput>(
      updatePipelineSchema,
      body,
    );
    return this.pipelinesService.update(
      req.user.id,
      workspaceId,
      pipelineId,
      input,
    );
  }

  @Post(':id/default')
  @HttpCode(HttpStatus.OK)
  @UseGuards(AuthGuard, WorkspaceMemberGuard, RolesGuard)
  @Roles('owner', 'admin')
  async setDefault(
    @Param('workspaceId') workspaceId: string,
    @Param('id') pipelineId: string,
    @Req() req: WorkspaceRequest,
    @Body() body: unknown,
  ): Promise<PipelineResponse> {
    assertUuidParam(pipelineId, 'pipeline');
    const input = parseBodyOrThrow<SetDefaultPipelineInput>(
      setDefaultPipelineSchema,
      body ?? {},
    );
    return this.pipelinesService.setDefault(
      req.user.id,
      workspaceId,
      pipelineId,
      input,
    );
  }

  @Delete(':id')
  @UseGuards(AuthGuard, WorkspaceMemberGuard, RolesGuard)
  @Roles('owner', 'admin')
  async archivePipeline(
    @Param('workspaceId') workspaceId: string,
    @Param('id') pipelineId: string,
    @Req() req: WorkspaceRequest,
    @Body() body: unknown,
  ): Promise<ArchivePipelineResponse> {
    assertUuidParam(pipelineId, 'pipeline');
    const input = parseBodyOrThrow<DeletePipelineInput>(
      deletePipelineSchema,
      body ?? {},
    );
    return this.pipelinesService.archivePipeline(
      req.user.id,
      workspaceId,
      pipelineId,
      input,
    );
  }

  @Post(':pipelineId/stages')
  @UseGuards(AuthGuard, WorkspaceMemberGuard, RolesGuard)
  @Roles('owner', 'admin')
  async createStage(
    @Param('workspaceId') workspaceId: string,
    @Param('pipelineId') pipelineId: string,
    @Req() req: WorkspaceRequest,
    @Body() body: unknown,
  ): Promise<PipelineStageResponse> {
    assertUuidParam(pipelineId, 'pipeline');
    const input = parseBodyOrThrow<CreatePipelineStageInput>(
      createPipelineStageSchema,
      body,
    );
    return this.pipelinesService.createStage(
      req.user.id,
      workspaceId,
      pipelineId,
      input,
    );
  }

  @Post(':pipelineId/stages/reorder')
  @HttpCode(HttpStatus.OK)
  @UseGuards(AuthGuard, WorkspaceMemberGuard, RolesGuard)
  @Roles('owner', 'admin')
  async reorderStages(
    @Param('workspaceId') workspaceId: string,
    @Param('pipelineId') pipelineId: string,
    @Req() req: WorkspaceRequest,
    @Body() body: unknown,
  ): Promise<PipelineStageResponse[]> {
    assertUuidParam(pipelineId, 'pipeline');
    const input = parseBodyOrThrow<ReorderPipelineStagesInput>(
      reorderPipelineStagesSchema,
      body,
    );
    return this.pipelinesService.reorderStages(
      req.user.id,
      workspaceId,
      pipelineId,
      input,
    );
  }

  @Patch(':pipelineId/stages/:stageId')
  @UseGuards(AuthGuard, WorkspaceMemberGuard, RolesGuard)
  @Roles('owner', 'admin')
  async updateStage(
    @Param('workspaceId') workspaceId: string,
    @Param('pipelineId') pipelineId: string,
    @Param('stageId') stageId: string,
    @Req() req: WorkspaceRequest,
    @Body() body: unknown,
  ): Promise<PipelineStageResponse> {
    assertUuidParam(pipelineId, 'pipeline');
    assertUuidParam(stageId, 'stage');
    const input = parseBodyOrThrow<UpdatePipelineStageInput>(
      updatePipelineStageSchema,
      body,
    );
    return this.pipelinesService.updateStage(
      req.user.id,
      workspaceId,
      pipelineId,
      stageId,
      input,
    );
  }

  @Delete(':pipelineId/stages/:stageId')
  @UseGuards(AuthGuard, WorkspaceMemberGuard, RolesGuard)
  @Roles('owner', 'admin')
  async archiveStage(
    @Param('workspaceId') workspaceId: string,
    @Param('pipelineId') pipelineId: string,
    @Param('stageId') stageId: string,
    @Req() req: WorkspaceRequest,
    @Body() body: unknown,
  ): Promise<ArchivePipelineStageResponse> {
    assertUuidParam(pipelineId, 'pipeline');
    assertUuidParam(stageId, 'stage');
    const input = parseBodyOrThrow<DeletePipelineStageInput>(
      deletePipelineStageSchema,
      body ?? {},
    );
    return this.pipelinesService.archiveStage(
      req.user.id,
      workspaceId,
      pipelineId,
      stageId,
      input,
    );
  }
}

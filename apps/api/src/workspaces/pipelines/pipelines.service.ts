import {
  Injectable,
  NotFoundException,
  ConflictException,
  BadRequestException,
} from '@nestjs/common';
import { Prisma, Pipeline, PipelineStage, PipelineStageType as PrismaStageType } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { withWorkspace } from '../../prisma/context';
import {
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
  PipelineStageType,
  ArchivePipelineResponse,
  ArchivePipelineStageResponse,
} from '@crm/shared';

const STAGE_POSITION_STEP = 1024;
const MAX_INT4 = 2_147_483_647;
const MAX_STAGES_PER_PIPELINE = 100;

interface DefaultStageTemplateItem {
  name: string;
  stage_type: PipelineStageType;
  probability: number;
  color: string;
}

const DEFAULT_PIPELINE_STAGES: readonly DefaultStageTemplateItem[] = [
  { name: 'Lead', stage_type: 'open', probability: 10, color: 'blue' },
  { name: 'Qualified', stage_type: 'open', probability: 25, color: 'indigo' },
  { name: 'Proposal', stage_type: 'open', probability: 50, color: 'purple' },
  { name: 'Negotiation', stage_type: 'open', probability: 80, color: 'amber' },
  { name: 'Closed Won', stage_type: 'won', probability: 100, color: 'green' },
  { name: 'Closed Lost', stage_type: 'lost', probability: 0, color: 'red' },
];

interface LockedPipelineRow {
  id: string;
  name: string;
  is_default: boolean;
  created_at: Date;
  updated_at: Date;
}

interface LockedStageRow {
  id: string;
  name: string;
  position: number;
  stage_type: PipelineStageType;
  probability: number;
  created_at: Date;
  updated_at: Date;
  deleted_at: Date | null;
}

interface LockedDealRow {
  id: string;
  stage_id: string;
  closed_at: Date | null;
  version: number;
}

function normalizeDescription(value: string | null | undefined): string | null | undefined {
  if (value === undefined) return undefined;
  if (value === null) return null;
  const trimmed = value.trim();
  return trimmed.length === 0 ? null : trimmed;
}

function isUniqueConstraintError(err: unknown): { isUnique: boolean; constraint?: string } {
  const prismaErr = err as { code?: string; meta?: { target?: unknown; constraint?: unknown } };
  if (prismaErr.code === 'P2002' || prismaErr.code === '23505') {
    const rawTarget = prismaErr.meta?.constraint ?? prismaErr.meta?.target;
    const constraint = Array.isArray(rawTarget)
      ? rawTarget.join(',')
      : typeof rawTarget === 'string'
        ? rawTarget
        : undefined;
    return { isUnique: true, constraint };
  }
  return { isUnique: false };
}

function assertMatchingTimestamp(
  current: Date,
  expectedIso: string,
  message: string,
): void {
  const expectedMs = Date.parse(expectedIso);
  if (Number.isNaN(expectedMs) || current.getTime() !== expectedMs) {
    throw new ConflictException({
      message,
      details: { reason: 'STALE_VERSION' },
    });
  }
}

function mapStageToResponse(stage: PipelineStage): PipelineStageResponse {
  return {
    id: stage.id,
    workspaceId: stage.workspaceId,
    pipelineId: stage.pipelineId,
    name: stage.name,
    description: stage.description,
    position: stage.position,
    color: stage.color,
    stageType: stage.stageType as PipelineStageType,
    probability: stage.probability,
    createdAt: stage.createdAt,
    updatedAt: stage.updatedAt,
    deletedAt: stage.deletedAt,
  };
}

function mapPipelineToResponse(
  pipeline: Pipeline & { stages?: PipelineStage[] },
  dealCount?: number,
  stagesUpdatedAt?: Date,
): PipelineResponse {
  return {
    id: pipeline.id,
    workspaceId: pipeline.workspaceId,
    name: pipeline.name,
    description: pipeline.description,
    isDefault: pipeline.isDefault,
    createdBy: pipeline.createdBy,
    createdAt: pipeline.createdAt,
    updatedAt: pipeline.updatedAt,
    ...(stagesUpdatedAt !== undefined ? { stagesUpdatedAt } : {}),
    ...(pipeline.stages ? { stages: pipeline.stages.map(mapStageToResponse) } : {}),
    ...(dealCount !== undefined ? { dealCount } : {}),
  };
}

@Injectable()
export class PipelinesService {
  constructor(private readonly prisma: PrismaService) {}

  async list(userId: string, workspaceId: string): Promise<PipelineResponse[]> {
    return withWorkspace(this.prisma, { userId, workspaceId }, async (tx) => {
      const pipelines = await tx.pipeline.findMany({
        where: { workspaceId, deletedAt: null },
        include: {
          stages: {
            where: { deletedAt: null },
            orderBy: [{ position: 'asc' }, { createdAt: 'asc' }, { id: 'asc' }],
          },
        },
        orderBy: [{ isDefault: 'desc' }, { createdAt: 'asc' }, { id: 'asc' }],
      });

      const dealCounts = await tx.deal.groupBy({
        by: ['pipelineId'],
        where: { workspaceId, deletedAt: null },
        _count: { _all: true },
      });

      const countByPipeline = new Map<string, number>();
      for (const row of dealCounts) {
        countByPipeline.set(row.pipelineId, row._count._all);
      }

      const stageUpdatedRows = await tx.$queryRaw<
        Array<{ pipeline_id: string; max_updated_at: Date }>
      >`
        SELECT pipeline_id, MAX(updated_at) AS max_updated_at
        FROM pipeline_stages
        WHERE workspace_id = ${workspaceId}::uuid
        GROUP BY pipeline_id
      `;
      const stagesUpdatedAtByPipeline = new Map<string, Date>();
      for (const row of stageUpdatedRows) {
        stagesUpdatedAtByPipeline.set(row.pipeline_id, row.max_updated_at);
      }

      return pipelines.map((p) =>
        mapPipelineToResponse(
          p,
          countByPipeline.get(p.id) ?? 0,
          stagesUpdatedAtByPipeline.get(p.id) ?? p.updatedAt,
        ),
      );
    });
  }

  async getById(
    userId: string,
    workspaceId: string,
    pipelineId: string,
  ): Promise<PipelineResponse> {
    return withWorkspace(this.prisma, { userId, workspaceId }, async (tx) => {
      const pipeline = await tx.pipeline.findFirst({
        where: { id: pipelineId, workspaceId, deletedAt: null },
        include: {
          stages: {
            where: { deletedAt: null },
            orderBy: [{ position: 'asc' }, { createdAt: 'asc' }, { id: 'asc' }],
          },
        },
      });

      if (!pipeline) {
        throw new NotFoundException('Pipeline not found');
      }

      const dealCount = await tx.deal.count({
        where: { workspaceId, pipelineId, deletedAt: null },
      });

      const stagesUpdatedAt = await this.getStagesUpdatedAt(
        tx,
        workspaceId,
        pipelineId,
        pipeline.updatedAt,
      );

      return mapPipelineToResponse(pipeline, dealCount, stagesUpdatedAt);
    });
  }

  async create(
    userId: string,
    workspaceId: string,
    input: CreatePipelineInput,
  ): Promise<PipelineResponse> {
    return withWorkspace(this.prisma, { userId, workspaceId }, async (tx) => {
      await this.acquireWorkspacePipelineLock(tx, workspaceId);

      // Serialize active pipeline creation and default flag switching per workspace
      const activePipelines = await tx.$queryRaw<LockedPipelineRow[]>`
        SELECT id, name, is_default, created_at, updated_at
        FROM pipelines
        WHERE workspace_id = ${workspaceId}::uuid
          AND deleted_at IS NULL
        ORDER BY created_at ASC, id ASC
        FOR UPDATE
      `;

      const normalizedName = input.name.toLowerCase();
      if (activePipelines.some((p) => p.name.toLowerCase() === normalizedName)) {
        throw new ConflictException(
          'A pipeline with this name already exists in this workspace',
        );
      }

      const shouldBeDefault = input.is_default || activePipelines.length === 0;
      if (shouldBeDefault && activePipelines.some((p) => p.is_default)) {
        await tx.$executeRaw`
          UPDATE pipelines
          SET is_default = false, updated_at = now()
          WHERE workspace_id = ${workspaceId}::uuid
            AND is_default = true
            AND deleted_at IS NULL
        `;
      }

      const stagesToCreate = this.prepareInitialStages(input.stages);

      try {
        const createdPipeline = await tx.pipeline.create({
          data: {
            workspaceId,
            name: input.name,
            description: normalizeDescription(input.description) ?? null,
            isDefault: shouldBeDefault,
            createdBy: userId,
          },
        });

        await tx.pipelineStage.createMany({
          data: stagesToCreate.map((s) => ({
            workspaceId,
            pipelineId: createdPipeline.id,
            name: s.name,
            description: s.description,
            color: s.color,
            stageType: s.stageType as PrismaStageType,
            probability: s.probability,
            position: s.position,
          })),
        });

        const created = await tx.pipeline.findFirstOrThrow({
          where: { id: createdPipeline.id, workspaceId, deletedAt: null },
          include: {
            stages: {
              where: { deletedAt: null },
              orderBy: [{ position: 'asc' }, { createdAt: 'asc' }, { id: 'asc' }],
            },
          },
        });

        const stagesUpdatedAt = await this.getStagesUpdatedAt(
          tx,
          workspaceId,
          created.id,
          created.updatedAt,
        );

        return mapPipelineToResponse(created, 0, stagesUpdatedAt);
      } catch (err: unknown) {
        const uniqueInfo = isUniqueConstraintError(err);
        if (uniqueInfo.isUnique) {
          if (uniqueInfo.constraint?.includes('single_default')) {
            throw new ConflictException(
              'Default pipeline selection conflicted with another update; please retry',
            );
          }
          if (uniqueInfo.constraint?.includes('pipeline_stages')) {
            throw new ConflictException(
              'Duplicate stage name within pipeline',
            );
          }
          throw new ConflictException(
            'A pipeline with this name already exists in this workspace',
          );
        }
        throw err;
      }
    });
  }

  async update(
    userId: string,
    workspaceId: string,
    pipelineId: string,
    input: UpdatePipelineInput,
  ): Promise<PipelineResponse> {
    return this.updateInternal(userId, workspaceId, pipelineId, input);
  }

  async setDefault(
    userId: string,
    workspaceId: string,
    pipelineId: string,
    input: SetDefaultPipelineInput = {},
  ): Promise<PipelineResponse> {
    return this.updateInternal(userId, workspaceId, pipelineId, {
      is_default: true,
      ...(input.expected_updated_at !== undefined
        ? { expected_updated_at: input.expected_updated_at }
        : {}),
    });
  }

  private async updateInternal(
    userId: string,
    workspaceId: string,
    pipelineId: string,
    input: Omit<UpdatePipelineInput, 'expected_updated_at'> & {
      expected_updated_at?: string;
    },
  ): Promise<PipelineResponse> {
    return withWorkspace(this.prisma, { userId, workspaceId }, async (tx) => {
      await this.acquireWorkspacePipelineLock(tx, workspaceId);

      const activePipelines = await tx.$queryRaw<LockedPipelineRow[]>`
        SELECT id, name, is_default, created_at, updated_at
        FROM pipelines
        WHERE workspace_id = ${workspaceId}::uuid
          AND deleted_at IS NULL
        ORDER BY created_at ASC, id ASC
        FOR UPDATE
      `;

      const existing = activePipelines.find((p) => p.id === pipelineId);
      if (!existing) {
        throw new NotFoundException('Pipeline not found');
      }

      if (input.expected_updated_at !== undefined) {
        assertMatchingTimestamp(
          existing.updated_at,
          input.expected_updated_at,
          'Pipeline was modified concurrently; refresh and retry',
        );
      }

      if (input.is_default === false && existing.is_default) {
        throw new ConflictException({
          message:
            'Workspace must retain an active default pipeline; set another pipeline as default instead',
          details: { reason: 'DEFAULT_PIPELINE_REQUIRED' },
        });
      }

      if (
        input.name !== undefined &&
        input.name.toLowerCase() !== existing.name.toLowerCase()
      ) {
        const dup = activePipelines.some(
          (p) =>
            p.id !== pipelineId &&
            p.name.toLowerCase() === input.name!.toLowerCase(),
        );
        if (dup) {
          throw new ConflictException(
            'A pipeline with this name already exists in this workspace',
          );
        }
      }

      const settingDefault = input.is_default === true && !existing.is_default;
      if (settingDefault) {
        await tx.$executeRaw`
          UPDATE pipelines
          SET is_default = false, updated_at = now()
          WHERE workspace_id = ${workspaceId}::uuid
            AND is_default = true
            AND deleted_at IS NULL
            AND id <> ${pipelineId}::uuid
        `;
      }

      const hasChanges =
        input.name !== undefined ||
        input.description !== undefined ||
        settingDefault;

      try {
        if (hasChanges) {
          await tx.pipeline.update({
            where: { id: pipelineId },
            data: {
              ...(input.name !== undefined ? { name: input.name } : {}),
              ...(input.description !== undefined
                ? { description: normalizeDescription(input.description) ?? null }
                : {}),
              ...(settingDefault ? { isDefault: true } : {}),
            },
          });
        }
      } catch (err: unknown) {
        const uniqueInfo = isUniqueConstraintError(err);
        if (uniqueInfo.isUnique) {
          if (uniqueInfo.constraint?.includes('single_default')) {
            throw new ConflictException(
              'Default pipeline selection conflicted with another update; please retry',
            );
          }
          throw new ConflictException(
            'A pipeline with this name already exists in this workspace',
          );
        }
        throw err;
      }

      const updated = await tx.pipeline.findFirstOrThrow({
        where: { id: pipelineId, workspaceId, deletedAt: null },
        include: {
          stages: {
            where: { deletedAt: null },
            orderBy: [{ position: 'asc' }, { createdAt: 'asc' }, { id: 'asc' }],
          },
        },
      });

      const dealCount = await tx.deal.count({
        where: { workspaceId, pipelineId, deletedAt: null },
      });

      const stagesUpdatedAt = await this.getStagesUpdatedAt(
        tx,
        workspaceId,
        pipelineId,
        updated.updatedAt,
      );

      return mapPipelineToResponse(updated, dealCount, stagesUpdatedAt);
    });
  }

  async archivePipeline(
    userId: string,
    workspaceId: string,
    pipelineId: string,
    input: DeletePipelineInput,
  ): Promise<ArchivePipelineResponse> {
    return withWorkspace(this.prisma, { userId, workspaceId }, async (tx) => {
      await this.acquireWorkspacePipelineLock(tx, workspaceId);

      const activePipelines = await tx.$queryRaw<LockedPipelineRow[]>`
        SELECT id, name, is_default, created_at, updated_at
        FROM pipelines
        WHERE workspace_id = ${workspaceId}::uuid
          AND deleted_at IS NULL
        ORDER BY created_at ASC, id ASC
        FOR UPDATE
      `;

      const sourcePipeline = activePipelines.find((p) => p.id === pipelineId);
      if (!sourcePipeline) {
        throw new NotFoundException('Pipeline not found');
      }

      if (input.expected_updated_at !== undefined) {
        assertMatchingTimestamp(
          sourcePipeline.updated_at,
          input.expected_updated_at,
          'Pipeline was modified concurrently; refresh and retry',
        );
      }

      if (activePipelines.length <= 1) {
        throw new ConflictException({
          message: 'Cannot archive the last active pipeline in a workspace',
          details: { reason: 'LAST_PIPELINE' },
        });
      }

      let newDefaultPipelineId: string | undefined;
      if (input.new_default_pipeline_id !== undefined) {
        if (input.new_default_pipeline_id === pipelineId) {
          throw new BadRequestException(
            'Replacement default pipeline cannot be the pipeline being archived',
          );
        }
        const validReplacement = activePipelines.some(
          (p) => p.id === input.new_default_pipeline_id,
        );
        if (!validReplacement) {
          throw new BadRequestException(
            'Replacement default pipeline must be an active pipeline in this workspace',
          );
        }
        newDefaultPipelineId = input.new_default_pipeline_id;
      } else if (sourcePipeline.is_default) {
        const oldestRemaining = activePipelines.find((p) => p.id !== pipelineId);
        newDefaultPipelineId = oldestRemaining!.id;
      }

      const hasStageOptions =
        input.default_target_stage_id !== undefined ||
        (input.stage_mappings !== undefined &&
          Object.keys(input.stage_mappings).length > 0);
      if (hasStageOptions && !input.reassign_to_pipeline_id) {
        throw new BadRequestException(
          'reassign_to_pipeline_id is required when specifying target stages',
        );
      }

      let targetPipeline: LockedPipelineRow | undefined;
      if (input.reassign_to_pipeline_id !== undefined) {
        if (input.reassign_to_pipeline_id === pipelineId) {
          throw new BadRequestException(
            'Cannot reassign deals to the pipeline being archived',
          );
        }
        targetPipeline = activePipelines.find(
          (p) => p.id === input.reassign_to_pipeline_id,
        );
        if (!targetPipeline) {
          throw new BadRequestException(
            'Target reassignment pipeline must be an active pipeline in this workspace',
          );
        }
      }

      const activeDeals = await tx.$queryRaw<LockedDealRow[]>`
        SELECT id, stage_id, closed_at, version
        FROM deals
        WHERE workspace_id = ${workspaceId}::uuid
          AND pipeline_id = ${pipelineId}::uuid
          AND deleted_at IS NULL
        ORDER BY position ASC, created_at ASC, id ASC
        FOR UPDATE
      `;

      if (activeDeals.length > 0 && !targetPipeline) {
        throw new ConflictException({
          message:
            'Cannot archive pipeline with active deals without a reassignment destination',
          details: {
            reason: 'PIPELINE_IN_USE',
            activeDealCount: activeDeals.length,
          },
        });
      }

      const now = new Date();

      if (targetPipeline) {
        const sourceStages = await tx.$queryRaw<LockedStageRow[]>`
          SELECT id, name, position, stage_type, probability, created_at, updated_at, deleted_at
          FROM pipeline_stages
          WHERE workspace_id = ${workspaceId}::uuid
            AND pipeline_id = ${pipelineId}::uuid
          FOR UPDATE
        `;
        const sourceStageMap = new Map(sourceStages.map((s) => [s.id, s]));

        const targetStages = await tx.$queryRaw<LockedStageRow[]>`
          SELECT id, name, position, stage_type, probability, created_at, updated_at, deleted_at
          FROM pipeline_stages
          WHERE workspace_id = ${workspaceId}::uuid
            AND pipeline_id = ${targetPipeline.id}::uuid
            AND deleted_at IS NULL
          ORDER BY position ASC, created_at ASC, id ASC
          FOR UPDATE
        `;
        const targetStageMap = new Map(targetStages.map((s) => [s.id, s]));

        if (
          input.default_target_stage_id !== undefined &&
          !targetStageMap.has(input.default_target_stage_id)
        ) {
          throw new BadRequestException(
            'default_target_stage_id must be an active stage in the destination pipeline',
          );
        }

        if (input.stage_mappings) {
          for (const [srcStageId, destStageId] of Object.entries(input.stage_mappings)) {
            if (!sourceStageMap.has(srcStageId)) {
              throw new BadRequestException(
                'All stage_mappings keys must belong to the pipeline being archived',
              );
            }
            if (!targetStageMap.has(destStageId)) {
              throw new BadRequestException(
                'All stage_mappings targets must be active stages in the destination pipeline',
              );
            }
          }
        }

        if (activeDeals.length > 0) {
          const dealTargetPairs: Array<{
            deal: LockedDealRow;
            sourceStage: LockedStageRow;
            targetStage: LockedStageRow;
          }> = [];

          for (const deal of activeDeals) {
            const targetStageId =
              input.stage_mappings?.[deal.stage_id] ?? input.default_target_stage_id;
            if (!targetStageId) {
              throw new BadRequestException(
                'A target stage mapping or default_target_stage_id is required for every source stage containing active deals',
              );
            }
            const targetStage = targetStageMap.get(targetStageId);
            const sourceStage = sourceStageMap.get(deal.stage_id);
            if (!targetStage || !sourceStage) {
              throw new BadRequestException('Invalid target stage mapping');
            }
            dealTargetPairs.push({ deal, sourceStage, targetStage });
          }

          await this.reassignDealsAndRecordHistory(
            tx,
            userId,
            workspaceId,
            sourcePipeline,
            targetPipeline,
            dealTargetPairs,
            'pipeline_archived_reassignment',
            now,
          );
        }
      }

      // Archive all active stages of the source pipeline and clear is_default on source before promoting new default
      await tx.pipelineStage.updateMany({
        where: { workspaceId, pipelineId, deletedAt: null },
        data: { deletedAt: now },
      });

      await tx.pipeline.update({
        where: { id: pipelineId },
        data: {
          deletedAt: now,
          isDefault: false,
        },
      });

      if (newDefaultPipelineId) {
        await tx.$executeRaw`
          UPDATE pipelines
          SET is_default = false, updated_at = now()
          WHERE workspace_id = ${workspaceId}::uuid
            AND is_default = true
            AND deleted_at IS NULL
            AND id <> ${newDefaultPipelineId}::uuid
        `;
        await tx.pipeline.update({
          where: { id: newDefaultPipelineId },
          data: { isDefault: true },
        });
      }

      return {
        success: true,
        id: pipelineId,
        archivedAt: now,
        movedDeals: activeDeals.length,
        ...(newDefaultPipelineId ? { newDefaultPipelineId } : {}),
      };
    });
  }

  async createStage(
    userId: string,
    workspaceId: string,
    pipelineId: string,
    input: CreatePipelineStageInput,
  ): Promise<PipelineStageResponse> {
    return withWorkspace(this.prisma, { userId, workspaceId }, async (tx) => {
      await this.acquireWorkspacePipelineLock(tx, workspaceId);

      const [pipeline] = await tx.$queryRaw<LockedPipelineRow[]>`
        SELECT id, name, is_default, created_at, updated_at
        FROM pipelines
        WHERE workspace_id = ${workspaceId}::uuid
          AND id = ${pipelineId}::uuid
          AND deleted_at IS NULL
        FOR UPDATE
      `;
      if (!pipeline) {
        throw new NotFoundException('Pipeline not found');
      }

      const activeStages = await tx.$queryRaw<LockedStageRow[]>`
        SELECT id, name, position, stage_type, probability, created_at, updated_at, deleted_at
        FROM pipeline_stages
        WHERE workspace_id = ${workspaceId}::uuid
          AND pipeline_id = ${pipelineId}::uuid
          AND deleted_at IS NULL
        ORDER BY position ASC, created_at ASC, id ASC
        FOR UPDATE
      `;

      if (activeStages.length >= MAX_STAGES_PER_PIPELINE) {
        throw new BadRequestException(
          `Maximum limit of ${MAX_STAGES_PER_PIPELINE} active stages per pipeline reached`,
        );
      }

      const normalizedName = input.name.toLowerCase();
      if (activeStages.some((s) => s.name.toLowerCase() === normalizedName)) {
        throw new ConflictException(
          'A stage with this name already exists in this pipeline',
        );
      }

      const { newPosition, rebalancedExisting } =
        this.computeInsertPositionWithRebalance(activeStages, input.position);

      for (const upd of rebalancedExisting) {
        await tx.$executeRaw`
          UPDATE pipeline_stages
          SET position = ${upd.position}, updated_at = now()
          WHERE workspace_id = ${workspaceId}::uuid
            AND pipeline_id = ${pipelineId}::uuid
            AND id = ${upd.id}::uuid
        `;
      }

      try {
        const created = await tx.pipelineStage.create({
          data: {
            workspaceId,
            pipelineId,
            name: input.name,
            description: normalizeDescription(input.description) ?? null,
            color: input.color,
            stageType: input.stage_type as PrismaStageType,
            probability: input.probability,
            position: newPosition,
          },
        });

        return mapStageToResponse(created);
      } catch (err: unknown) {
        const uniqueInfo = isUniqueConstraintError(err);
        if (uniqueInfo.isUnique) {
          throw new ConflictException(
            'A stage with this name already exists in this pipeline',
          );
        }
        throw err;
      }
    });
  }

  async updateStage(
    userId: string,
    workspaceId: string,
    pipelineId: string,
    stageId: string,
    input: UpdatePipelineStageInput,
  ): Promise<PipelineStageResponse> {
    return withWorkspace(this.prisma, { userId, workspaceId }, async (tx) => {
      await this.acquireWorkspacePipelineLock(tx, workspaceId);

      const [pipeline] = await tx.$queryRaw<LockedPipelineRow[]>`
        SELECT id, name, is_default, created_at, updated_at
        FROM pipelines
        WHERE workspace_id = ${workspaceId}::uuid
          AND id = ${pipelineId}::uuid
          AND deleted_at IS NULL
        FOR UPDATE
      `;
      if (!pipeline) {
        throw new NotFoundException('Pipeline not found');
      }

      const activeStages = await tx.$queryRaw<LockedStageRow[]>`
        SELECT id, name, position, stage_type, probability, created_at, updated_at, deleted_at
        FROM pipeline_stages
        WHERE workspace_id = ${workspaceId}::uuid
          AND pipeline_id = ${pipelineId}::uuid
          AND deleted_at IS NULL
        ORDER BY position ASC, created_at ASC, id ASC
        FOR UPDATE
      `;

      const existing = activeStages.find((s) => s.id === stageId);
      if (!existing) {
        throw new NotFoundException('Pipeline stage not found');
      }

      assertMatchingTimestamp(
        existing.updated_at,
        input.expected_updated_at,
        'Stage was modified concurrently; refresh and retry',
      );

      const targetStageType: PipelineStageType =
        input.stage_type ?? existing.stage_type;

      // Reject changing stage_type if active deals exist to avoid corrupting closed_at / history semantics
      if (targetStageType !== existing.stage_type) {
        const activeDealCount = await tx.deal.count({
          where: {
            workspaceId,
            pipelineId,
            stageId,
            deletedAt: null,
          },
        });
        if (activeDealCount > 0) {
          throw new ConflictException({
            message:
              'Cannot change stage type while stage contains active deals; reassign or move deals first',
            details: {
              reason: 'STAGE_HAS_ACTIVE_DEALS',
              activeDealCount,
            },
          });
        }
      }

      let resolvedProbability: number = existing.probability;
      if (input.probability !== undefined) {
        if (targetStageType === 'won' && input.probability !== 100) {
          throw new BadRequestException('Won stage probability must be 100');
        }
        if (targetStageType === 'lost' && input.probability !== 0) {
          throw new BadRequestException('Lost stage probability must be 0');
        }
        resolvedProbability = input.probability;
      } else if (input.stage_type !== undefined && input.stage_type !== existing.stage_type) {
        if (targetStageType === 'won') {
          resolvedProbability = 100;
        } else if (targetStageType === 'lost') {
          resolvedProbability = 0;
        }
      }

      if (
        input.name !== undefined &&
        input.name.toLowerCase() !== existing.name.toLowerCase()
      ) {
        const dup = activeStages.some(
          (s) =>
            s.id !== stageId &&
            s.name.toLowerCase() === input.name!.toLowerCase(),
        );
        if (dup) {
          throw new ConflictException(
            'A stage with this name already exists in this pipeline',
          );
        }
      }

      const hasChanges =
        input.name !== undefined ||
        input.description !== undefined ||
        input.color !== undefined ||
        input.stage_type !== undefined ||
        resolvedProbability !== existing.probability;

      try {
        if (hasChanges) {
          await tx.pipelineStage.update({
            where: { id: stageId },
            data: {
              ...(input.name !== undefined ? { name: input.name } : {}),
              ...(input.description !== undefined
                ? { description: normalizeDescription(input.description) ?? null }
                : {}),
              ...(input.color !== undefined ? { color: input.color } : {}),
              ...(input.stage_type !== undefined
                ? { stageType: targetStageType as PrismaStageType }
                : {}),
              ...(resolvedProbability !== existing.probability ||
              input.probability !== undefined
                ? { probability: resolvedProbability }
                : {}),
            },
          });
        }
      } catch (err: unknown) {
        const uniqueInfo = isUniqueConstraintError(err);
        if (uniqueInfo.isUnique) {
          throw new ConflictException(
            'A stage with this name already exists in this pipeline',
          );
        }
        throw err;
      }

      const updated = await tx.pipelineStage.findFirstOrThrow({
        where: { id: stageId, workspaceId, pipelineId, deletedAt: null },
      });

      return mapStageToResponse(updated);
    });
  }

  async reorderStages(
    userId: string,
    workspaceId: string,
    pipelineId: string,
    input: ReorderPipelineStagesInput,
  ): Promise<PipelineStageResponse[]> {
    if (new Set(input.ids).size !== input.ids.length) {
      throw new BadRequestException('Duplicate stage IDs are not allowed');
    }

    return withWorkspace(this.prisma, { userId, workspaceId }, async (tx) => {
      await this.acquireWorkspacePipelineLock(tx, workspaceId);

      const [pipeline] = await tx.$queryRaw<LockedPipelineRow[]>`
        SELECT id, name, is_default, created_at, updated_at
        FROM pipelines
        WHERE workspace_id = ${workspaceId}::uuid
          AND id = ${pipelineId}::uuid
          AND deleted_at IS NULL
        FOR UPDATE
      `;
      if (!pipeline) {
        throw new NotFoundException('Pipeline not found');
      }

      const allStages = await tx.$queryRaw<LockedStageRow[]>`
        SELECT id, name, position, stage_type, probability, created_at, updated_at, deleted_at
        FROM pipeline_stages
        WHERE workspace_id = ${workspaceId}::uuid
          AND pipeline_id = ${pipelineId}::uuid
        ORDER BY position ASC, created_at ASC, id ASC
        FOR UPDATE
      `;

      const currentStagesUpdatedAt = allStages.reduce<Date>(
        (max, stage) => (stage.updated_at > max ? stage.updated_at : max),
        pipeline.created_at,
      );
      assertMatchingTimestamp(
        currentStagesUpdatedAt,
        input.expected_updated_at,
        'Pipeline stages changed concurrently; refresh and retry',
      );

      const allKnownIds = new Set(allStages.map((s) => s.id));
      const activeIds = new Set(
        allStages.filter((s) => s.deleted_at === null).map((s) => s.id),
      );

      for (const stageId of input.ids) {
        if (!allKnownIds.has(stageId)) {
          throw new BadRequestException(
            'All stage IDs must belong to this pipeline',
          );
        }
        if (!activeIds.has(stageId)) {
          throw new ConflictException({
            message: 'Cannot reorder archived stages; refresh pipeline stages and retry',
            details: { reason: 'STAGE_ARCHIVED' },
          });
        }
      }

      if (input.ids.length !== activeIds.size) {
        throw new ConflictException({
          message:
            'Reorder request must include all active stages in the pipeline',
          details: { reason: 'STALE_STAGE_SET' },
        });
      }

      for (let i = 0; i < input.ids.length; i++) {
        const position = (i + 1) * STAGE_POSITION_STEP;
        await tx.$executeRaw`
          UPDATE pipeline_stages
          SET position = ${position}, updated_at = now()
          WHERE workspace_id = ${workspaceId}::uuid
            AND pipeline_id = ${pipelineId}::uuid
            AND id = ${input.ids[i]!}::uuid
        `;
      }

      const reordered = await tx.pipelineStage.findMany({
        where: { workspaceId, pipelineId, deletedAt: null },
        orderBy: [{ position: 'asc' }, { createdAt: 'asc' }, { id: 'asc' }],
      });

      return reordered.map(mapStageToResponse);
    });
  }

  async archiveStage(
    userId: string,
    workspaceId: string,
    pipelineId: string,
    stageId: string,
    input: DeletePipelineStageInput,
  ): Promise<ArchivePipelineStageResponse> {
    return withWorkspace(this.prisma, { userId, workspaceId }, async (tx) => {
      await this.acquireWorkspacePipelineLock(tx, workspaceId);

      const [pipeline] = await tx.$queryRaw<LockedPipelineRow[]>`
        SELECT id, name, is_default, created_at, updated_at
        FROM pipelines
        WHERE workspace_id = ${workspaceId}::uuid
          AND id = ${pipelineId}::uuid
          AND deleted_at IS NULL
        FOR UPDATE
      `;
      if (!pipeline) {
        throw new NotFoundException('Pipeline not found');
      }

      const activeStages = await tx.$queryRaw<LockedStageRow[]>`
        SELECT id, name, position, stage_type, probability, created_at, updated_at, deleted_at
        FROM pipeline_stages
        WHERE workspace_id = ${workspaceId}::uuid
          AND pipeline_id = ${pipelineId}::uuid
          AND deleted_at IS NULL
        ORDER BY position ASC, created_at ASC, id ASC
        FOR UPDATE
      `;

      const sourceStage = activeStages.find((s) => s.id === stageId);
      if (!sourceStage) {
        throw new NotFoundException('Pipeline stage not found');
      }

      if (input.expected_updated_at !== undefined) {
        assertMatchingTimestamp(
          sourceStage.updated_at,
          input.expected_updated_at,
          'Stage was modified concurrently; refresh and retry',
        );
      }

      if (activeStages.length <= 1) {
        throw new ConflictException({
          message: 'Cannot archive the last active stage in a pipeline',
          details: { reason: 'LAST_STAGE' },
        });
      }

      let targetStage: LockedStageRow | undefined;
      if (input.reassign_to_stage_id !== undefined) {
        if (input.reassign_to_stage_id === stageId) {
          throw new BadRequestException(
            'Cannot reassign deals to the stage being archived',
          );
        }
        targetStage = activeStages.find((s) => s.id === input.reassign_to_stage_id);
        if (!targetStage) {
          throw new BadRequestException(
            'Target reassignment stage must be an active stage in the same pipeline',
          );
        }
      }

      const activeDeals = await tx.$queryRaw<LockedDealRow[]>`
        SELECT id, stage_id, closed_at, version
        FROM deals
        WHERE workspace_id = ${workspaceId}::uuid
          AND pipeline_id = ${pipelineId}::uuid
          AND stage_id = ${stageId}::uuid
          AND deleted_at IS NULL
        ORDER BY position ASC, created_at ASC, id ASC
        FOR UPDATE
      `;

      if (activeDeals.length > 0 && !targetStage) {
        throw new ConflictException({
          message:
            'Cannot archive stage with active deals without specifying a reassignment stage',
          details: {
            reason: 'STAGE_IN_USE',
            activeDealCount: activeDeals.length,
          },
        });
      }

      const now = new Date();

      if (activeDeals.length > 0 && targetStage) {
        const dealPairs = activeDeals.map((deal) => ({
          deal,
          sourceStage,
          targetStage: targetStage!,
        }));
        await this.reassignDealsAndRecordHistory(
          tx,
          userId,
          workspaceId,
          pipeline,
          pipeline,
          dealPairs,
          'stage_archived_reassignment',
          now,
        );
      }

      await tx.pipelineStage.update({
        where: { id: stageId },
        data: { deletedAt: now, updatedAt: now },
      });

      return {
        success: true,
        id: stageId,
        archivedAt: now,
        movedDeals: activeDeals.length,
      };
    });
  }

  private async getStagesUpdatedAt(
    tx: Prisma.TransactionClient,
    workspaceId: string,
    pipelineId: string,
    fallback: Date,
  ): Promise<Date> {
    const [row] = await tx.$queryRaw<Array<{ max_updated_at: Date | null }>>`
      SELECT MAX(updated_at) AS max_updated_at
      FROM pipeline_stages
      WHERE workspace_id = ${workspaceId}::uuid
        AND pipeline_id = ${pipelineId}::uuid
    `;
    return row?.max_updated_at ?? fallback;
  }

  private async acquireWorkspacePipelineLock(
    tx: Prisma.TransactionClient,
    workspaceId: string,
  ): Promise<void> {
    await tx.$executeRaw`
      SELECT pg_advisory_xact_lock(hashtextextended('pipelines:' || ${workspaceId}, 0))
    `;
  }

  private prepareInitialStages(
    inputStages?: CreatePipelineInput['stages'],
  ): Array<{
    name: string;
    description: string | null;
    color: string;
    stageType: PipelineStageType;
    probability: number;
    position: number;
  }> {
    if (!inputStages) {
      return DEFAULT_PIPELINE_STAGES.map((s, idx) => ({
        name: s.name,
        description: null,
        color: s.color,
        stageType: s.stage_type,
        probability: s.probability,
        position: (idx + 1) * STAGE_POSITION_STEP,
      }));
    }

    const withOrder = inputStages.map((s, idx) => ({ stage: s, originalIdx: idx }));
    withOrder.sort((a, b) => {
      const posA = a.stage.position ?? Number.MAX_SAFE_INTEGER;
      const posB = b.stage.position ?? Number.MAX_SAFE_INTEGER;
      if (posA !== posB) return posA - posB;
      return a.originalIdx - b.originalIdx;
    });

    return withOrder.map(({ stage }, idx) => ({
      name: stage.name,
      description: normalizeDescription(stage.description) ?? null,
      color: stage.color,
      stageType: stage.stage_type,
      probability: stage.probability,
      position: (idx + 1) * STAGE_POSITION_STEP,
    }));
  }

  private computeInsertPositionWithRebalance(
    activeStages: LockedStageRow[],
    requestedIndex?: number,
  ): {
    newPosition: number;
    rebalancedExisting: Array<{ id: string; position: number }>;
  } {
    if (activeStages.length === 0) {
      return { newPosition: STAGE_POSITION_STEP, rebalancedExisting: [] };
    }

    const insertIdx =
      requestedIndex === undefined
        ? activeStages.length
        : Math.max(0, Math.min(requestedIndex, activeStages.length));

    if (insertIdx === activeStages.length) {
      const lastPos = activeStages[activeStages.length - 1]!.position;
      if (lastPos <= MAX_INT4 - STAGE_POSITION_STEP) {
        return {
          newPosition: lastPos + STAGE_POSITION_STEP,
          rebalancedExisting: [],
        };
      }
      const rebalancedExisting = activeStages.map((s, idx) => ({
        id: s.id,
        position: (idx + 1) * STAGE_POSITION_STEP,
      }));
      return {
        newPosition: (activeStages.length + 1) * STAGE_POSITION_STEP,
        rebalancedExisting,
      };
    }

    if (insertIdx === 0) {
      const firstPos = activeStages[0]!.position;
      if (firstPos >= 2) {
        return {
          newPosition: Math.floor(firstPos / 2),
          rebalancedExisting: [],
        };
      }
      // Gap before index 0 exhausted (0 or 1): rebalance existing starting at 2 * STEP
      const rebalancedExisting = activeStages.map((s, idx) => ({
        id: s.id,
        position: (idx + 2) * STAGE_POSITION_STEP,
      }));
      return {
        newPosition: STAGE_POSITION_STEP,
        rebalancedExisting,
      };
    }

    const prevPos = activeStages[insertIdx - 1]!.position;
    const nextPos = activeStages[insertIdx]!.position;
    const gap = nextPos - prevPos;
    if (gap >= 2) {
      return {
        newPosition: prevPos + Math.floor(gap / 2),
        rebalancedExisting: [],
      };
    }

    // Gap between insertIdx-1 and insertIdx is exhausted: rebalance full list with new stage at insertIdx
    const rebalancedExisting = activeStages.map((s, idx) => ({
      id: s.id,
      position: (idx < insertIdx ? idx + 1 : idx + 2) * STAGE_POSITION_STEP,
    }));
    return {
      newPosition: (insertIdx + 1) * STAGE_POSITION_STEP,
      rebalancedExisting,
    };
  }

  private async reassignDealsAndRecordHistory(
    tx: Prisma.TransactionClient,
    actorUserId: string,
    workspaceId: string,
    sourcePipeline: LockedPipelineRow,
    targetPipeline: LockedPipelineRow,
    dealPairs: Array<{
      deal: LockedDealRow;
      sourceStage: LockedStageRow;
      targetStage: LockedStageRow;
    }>,
    reason: 'pipeline_archived_reassignment' | 'stage_archived_reassignment',
    now: Date,
  ): Promise<void> {
    const targetStageIds = Array.from(
      new Set(dealPairs.map((p) => p.targetStage.id)),
    );

    const maxPosRows = await tx.$queryRaw<Array<{ stage_id: string; max_pos: number }>>`
      SELECT stage_id, COALESCE(MAX(position), -1024)::int AS max_pos
      FROM deals
      WHERE workspace_id = ${workspaceId}::uuid
        AND pipeline_id = ${targetPipeline.id}::uuid
        AND stage_id = ANY(${targetStageIds}::uuid[])
        AND deleted_at IS NULL
      GROUP BY stage_id
    `;
    const nextPosByStage = new Map<string, number>();
    for (const stId of targetStageIds) {
      nextPosByStage.set(stId, 0);
    }
    for (const row of maxPosRows) {
      nextPosByStage.set(row.stage_id, row.max_pos + STAGE_POSITION_STEP);
    }

    const dealCountByTargetStage = new Map<string, number>();
    for (const { targetStage } of dealPairs) {
      dealCountByTargetStage.set(
        targetStage.id,
        (dealCountByTargetStage.get(targetStage.id) ?? 0) + 1,
      );
    }

    for (const [stId, dealCount] of dealCountByTargetStage.entries()) {
      const startPos = nextPosByStage.get(stId) ?? 0;
      const finalPos = startPos + (dealCount - 1) * STAGE_POSITION_STEP;
      if (startPos > MAX_INT4 || finalPos > MAX_INT4) {
        throw new ConflictException({
          message:
            'Target stage deal positions exceed maximum integer limit; rebalance destination stage positions before reassigning deals',
          details: { reason: 'DEAL_POSITION_OVERFLOW' },
        });
      }
    }

    const historyRows: Prisma.DealStageHistoryCreateManyInput[] = [];

    for (const { deal, sourceStage, targetStage } of dealPairs) {
      const nextPosition = nextPosByStage.get(targetStage.id) ?? 0;
      nextPosByStage.set(targetStage.id, nextPosition + STAGE_POSITION_STEP);

      let nextClosedAt: Date | null;
      if (targetStage.stage_type === 'open') {
        nextClosedAt = null;
      } else if (sourceStage.stage_type === targetStage.stage_type) {
        nextClosedAt = deal.closed_at ?? now;
      } else {
        nextClosedAt = now;
      }

      await tx.deal.update({
        where: { id: deal.id },
        data: {
          pipelineId: targetPipeline.id,
          stageId: targetStage.id,
          closedAt: nextClosedAt,
          stageEnteredAt: now,
          position: nextPosition,
          version: deal.version + 1,
        },
      });

      historyRows.push({
        workspaceId,
        dealId: deal.id,
        previousPipelineId: sourcePipeline.id,
        newPipelineId: targetPipeline.id,
        previousStageId: sourceStage.id,
        newStageId: targetStage.id,
        actorUserId,
        changedAt: now,
        reason,
        metadata: {
          previousPipelineName: sourcePipeline.name,
          newPipelineName: targetPipeline.name,
          previousStageName: sourceStage.name,
          newStageName: targetStage.name,
          previousStageType: sourceStage.stage_type,
          newStageType: targetStage.stage_type,
        } satisfies Record<string, string>,
      });
    }

    if (historyRows.length > 0) {
      await tx.dealStageHistory.createMany({
        data: historyRows,
      });
    }
  }
}

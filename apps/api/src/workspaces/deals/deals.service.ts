import {
  Injectable,
  NotFoundException,
  ConflictException,
  BadRequestException,
} from '@nestjs/common';
import { Prisma, Deal } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { withWorkspace } from '../../prisma/context';
import { buildRecordQueries, RecordFilterItem } from '../common/record-query.builder';
import {
  CreateDealInput,
  UpdateDealInput,
  MoveDealInput,
  DeleteDealInput,
  AddDealPersonInput,
  UpdateDealPersonInput,
  DealResponse,
  DealContactSummary,
  DealStageHistoryResponse,
  PaginatedResponse,
  PipelineStageType,
  normalizeMonetaryAmount,
  formatMonetaryAmountFromDecimal,
} from '@crm/shared';

const DEAL_POSITION_STEP = 1024;
const MAX_INT4 = 2_147_483_647;

interface LockedDealRow {
  id: string;
  pipeline_id: string;
  stage_id: string;
  name: string;
  amount: Prisma.Decimal | null;
  currency: string;
  expected_close_date: Date | null;
  closed_at: Date | null;
  description: string | null;
  loss_reason: string | null;
  company_id: string | null;
  owner_id: string | null;
  position: number;
  version: number;
}

interface LockedPipelineRow {
  id: string;
  name: string;
}

interface LockedStageRow {
  id: string;
  name: string;
  stage_type: PipelineStageType;
  probability: number;
  color: string;
  position: number;
}

interface RawDealListRow {
  id: string;
  workspaceId: string;
  pipelineId: string;
  stageId: string;
  name: string;
  amount: string | null;
  currency: string;
  expectedCloseDate: string | null;
  closedAt: Date | null;
  stageEnteredAt: Date;
  description: string | null;
  lossReason: string | null;
  position: number;
  version: number;
  companyId: string | null;
  ownerId: string | null;
  createdBy: string;
  createdAt: Date;
  updatedAt: Date;
  pipeline_name: string;
  stage_name: string;
  stage_type: PipelineStageType;
  stage_probability: number;
  stage_color: string;
  stage_position: number;
  comp_id: string | null;
  comp_name: string | null;
  comp_domain: string | null;
  owner_user_id: string | null;
  owner_name: string | null;
  owner_email: string | null;
}

function normalizeOptionalText(
  value: string | null | undefined,
): string | null | undefined {
  if (value === undefined) return undefined;
  if (value === null) return null;
  const trimmed = value.trim();
  return trimmed.length === 0 ? null : trimmed;
}

function parseExpectedCloseDate(
  value: string | null | undefined,
): Date | null | undefined {
  if (value === undefined) return undefined;
  if (value === null) return null;
  const [y, m, d] = value.split('-').map(Number);
  return new Date(Date.UTC(y!, m! - 1, d!));
}

function formatExpectedCloseDate(date: Date | null): string | null {
  return date ? date.toISOString().slice(0, 10) : null;
}

@Injectable()
export class DealsService {
  constructor(private readonly prisma: PrismaService) {}

  async list(
    userId: string,
    workspaceId: string,
    options: {
      limit: number;
      offset: number;
      search?: string;
      sortBy: string;
      sortOrder: 'asc' | 'desc';
      filters?: RecordFilterItem[];
    },
  ): Promise<PaginatedResponse<DealResponse>> {
    return withWorkspace(this.prisma, { userId, workspaceId }, async (tx) => {
      const { itemsQuery, countQuery } = buildRecordQueries({
        objectType: 'deal',
        workspaceId,
        limit: options.limit,
        offset: options.offset,
        search: options.search,
        sortBy: options.sortBy,
        sortOrder: options.sortOrder,
        filters: options.filters,
        activeDefinitions: [],
      });

      const [items, countResult] = await Promise.all([
        tx.$queryRaw<RawDealListRow[]>(itemsQuery),
        tx.$queryRaw<[{ count: number }]>(countQuery),
      ]);

      const total = countResult[0]?.count ?? 0;
      const dealIds = items.map((d) => d.id);
      const contactsByDeal = new Map<string, DealContactSummary[]>();

      if (dealIds.length > 0) {
        const contactRows = await tx.dealPerson.findMany({
          where: {
            workspaceId,
            dealId: { in: dealIds },
            person: { deletedAt: null },
          },
          include: {
            person: {
              select: {
                id: true,
                firstName: true,
                lastName: true,
                email: true,
              },
            },
          },
          orderBy: [
            { isPrimary: 'desc' },
            { createdAt: 'asc' },
            { personId: 'asc' },
          ],
        });

        for (const link of contactRows) {
          const list = contactsByDeal.get(link.dealId) ?? [];
          list.push({
            personId: link.personId,
            firstName: link.person.firstName,
            lastName: link.person.lastName,
            email: link.person.email,
            isPrimary: link.isPrimary,
            role: link.role,
          });
          contactsByDeal.set(link.dealId, list);
        }
      }

      const data: DealResponse[] = items.map((row) => ({
        id: row.id,
        workspaceId: row.workspaceId,
        pipelineId: row.pipelineId,
        stageId: row.stageId,
        name: row.name,
        amount: formatMonetaryAmountFromDecimal(row.amount, row.currency),
        currency: row.currency,
        expectedCloseDate: row.expectedCloseDate,
        closedAt: row.closedAt,
        stageEnteredAt: row.stageEnteredAt,
        description: row.description,
        lossReason: row.lossReason,
        position: row.position,
        version: row.version,
        companyId: row.comp_id ? row.companyId : null,
        ownerId: row.owner_user_id ? row.ownerId : null,
        createdBy: row.createdBy,
        createdAt: row.createdAt,
        updatedAt: row.updatedAt,
        pipeline: {
          id: row.pipelineId,
          name: row.pipeline_name,
        },
        stage: {
          id: row.stageId,
          name: row.stage_name,
          stageType: row.stage_type,
          probability: row.stage_probability,
          color: row.stage_color,
          position: row.stage_position,
        },
        company: row.comp_id
          ? {
              id: row.comp_id,
              name: row.comp_name ?? '',
              domain: row.comp_domain,
            }
          : null,
        owner: row.owner_user_id
          ? {
              userId: row.owner_user_id,
              name: row.owner_name ?? '',
              email: row.owner_email ?? '',
            }
          : null,
        contacts: contactsByDeal.get(row.id) ?? [],
      }));

      return {
        data,
        total,
        limit: options.limit,
        offset: options.offset,
      };
    });
  }

  async getById(
    userId: string,
    workspaceId: string,
    dealId: string,
  ): Promise<DealResponse> {
    return withWorkspace(this.prisma, { userId, workspaceId }, async (tx) => {
      return this.hydrateDealByIdOrThrow(tx, workspaceId, dealId);
    });
  }

  async create(
    userId: string,
    workspaceId: string,
    input: CreateDealInput,
  ): Promise<DealResponse> {
    return withWorkspace(this.prisma, { userId, workspaceId }, async (tx) => {
      await this.acquireWorkspacePipelineLock(tx, workspaceId);

      // 1. Resolve target pipeline and stage after acquiring lock
      const pipeline = await this.resolveActivePipelineForCreate(
        tx,
        workspaceId,
        input.pipeline_id,
      );
      const stage = await this.resolveActiveStageForCreate(
        tx,
        workspaceId,
        pipeline.id,
        input.stage_id,
      );

      // 2. Validate financial precision
      let normalizedAmount: Prisma.Decimal | null = null;
      if (input.amount !== undefined && input.amount !== null) {
        const res = normalizeMonetaryAmount(input.amount, input.currency);
        if (!res.ok) {
          throw new BadRequestException(res.message);
        }
        normalizedAmount = new Prisma.Decimal(res.value);
      }

      // 3. Validate associations within current workspace
      if (input.company_id) {
        await this.assertActiveCompanyInWorkspace(
          tx,
          workspaceId,
          input.company_id,
        );
      }
      if (input.owner_id) {
        await this.assertMemberInWorkspace(tx, workspaceId, input.owner_id);
      }

      const uniquePersonIds = input.person_ids
        ? Array.from(new Set(input.person_ids))
        : [];
      if (uniquePersonIds.length > 0) {
        await this.assertActivePeopleInWorkspace(tx, workspaceId, uniquePersonIds);
      }

      // 4. Allocate destination sparse position safely under lock
      const nextPosition = await this.allocateStagePosition(
        tx,
        workspaceId,
        pipeline.id,
        stage.id,
      );

      const now = new Date();
      const closedAt = stage.stage_type === 'open' ? null : now;

      // 5. Persist deal, initial contacts, and initial immutable history atomically
      const created: Deal = await tx.deal.create({
        data: {
          workspaceId,
          pipelineId: pipeline.id,
          stageId: stage.id,
          name: input.name,
          amount: normalizedAmount,
          currency: input.currency,
          expectedCloseDate: parseExpectedCloseDate(input.expected_close_date) ?? null,
          closedAt,
          stageEnteredAt: now,
          description: normalizeOptionalText(input.description) ?? null,
          position: nextPosition,
          version: 1,
          companyId: input.company_id ?? null,
          ownerId: input.owner_id ?? null,
          createdBy: userId,
        },
      });

      if (uniquePersonIds.length > 0) {
        await tx.dealPerson.createMany({
          data: uniquePersonIds.map((personId) => ({
            workspaceId,
            dealId: created.id,
            personId,
            isPrimary: input.primary_person_id === personId,
            createdBy: userId,
          })),
        });
      }

      await tx.dealStageHistory.create({
        data: {
          workspaceId,
          dealId: created.id,
          previousPipelineId: null,
          newPipelineId: pipeline.id,
          previousStageId: null,
          newStageId: stage.id,
          actorUserId: userId,
          changedAt: now,
          reason: 'deal_created',
          metadata: {
            newPipelineName: pipeline.name,
            newStageName: stage.name,
            newStageType: stage.stage_type,
          } satisfies Record<string, string>,
        },
      });

      return this.hydrateDealByIdOrThrow(tx, workspaceId, created.id);
    });
  }

  async update(
    userId: string,
    workspaceId: string,
    dealId: string,
    input: UpdateDealInput,
  ): Promise<DealResponse> {
    return withWorkspace(this.prisma, { userId, workspaceId }, async (tx) => {
      await this.acquireWorkspacePipelineLock(tx, workspaceId);

      const [existing] = await tx.$queryRaw<LockedDealRow[]>`
        SELECT
          id,
          pipeline_id,
          stage_id,
          name,
          amount,
          currency,
          expected_close_date,
          closed_at,
          description,
          loss_reason,
          company_id,
          owner_id,
          position,
          version
        FROM deals
        WHERE workspace_id = ${workspaceId}::uuid
          AND id = ${dealId}::uuid
          AND deleted_at IS NULL
        FOR UPDATE
      `;
      if (!existing) {
        throw new NotFoundException('Deal not found');
      }

      if (existing.version !== input.expected_version) {
        throw new ConflictException({
          message: 'Deal was modified concurrently; refresh and retry',
          details: { reason: 'STALE_VERSION' },
        });
      }

      // Financial validation (handles currency changes on existing amounts)
      const resolvedCurrency = input.currency ?? existing.currency;
      let amountUpdate: Prisma.Decimal | null | undefined = undefined;
      if (input.amount !== undefined) {
        if (input.amount === null) {
          amountUpdate = null;
        } else {
          const res = normalizeMonetaryAmount(input.amount, resolvedCurrency);
          if (!res.ok) {
            throw new BadRequestException(res.message);
          }
          amountUpdate = new Prisma.Decimal(res.value);
        }
      } else if (
        input.currency !== undefined &&
        input.currency !== existing.currency &&
        existing.amount !== null
      ) {
        const res = normalizeMonetaryAmount(
          existing.amount.toString(),
          resolvedCurrency,
        );
        if (!res.ok) {
          throw new BadRequestException(res.message);
        }
        amountUpdate = new Prisma.Decimal(res.value);
      }

      // Associations
      if (input.company_id !== undefined && input.company_id !== null) {
        await this.assertActiveCompanyInWorkspace(
          tx,
          workspaceId,
          input.company_id,
        );
      }
      if (input.owner_id !== undefined && input.owner_id !== null) {
        await this.assertMemberInWorkspace(tx, workspaceId, input.owner_id);
      }

      const targetPipelineId = input.pipeline_id ?? existing.pipeline_id;
      const targetStageId = input.stage_id ?? existing.stage_id;
      const isStageChange =
        targetPipelineId !== existing.pipeline_id ||
        targetStageId !== existing.stage_id;

      let nextPosition = input.position;
      let closedAtUpdate: Date | null | undefined = undefined;
      let stageEnteredAtUpdate: Date | undefined = undefined;
      let sourcePipeline: LockedPipelineRow | undefined;
      let sourceStage: LockedStageRow | undefined;
      let targetPipeline: LockedPipelineRow | undefined;
      let targetStage: LockedStageRow | undefined;

      const now = new Date();

      if (isStageChange) {
        sourcePipeline = await this.getLockedPipelineOrFail(
          tx,
          workspaceId,
          existing.pipeline_id,
          'Source pipeline not found',
        );
        sourceStage = await this.getLockedStageOrFail(
          tx,
          workspaceId,
          existing.pipeline_id,
          existing.stage_id,
          'Source stage not found',
        );
        targetPipeline = await this.assertActivePipelineForMutation(
          tx,
          workspaceId,
          targetPipelineId,
        );
        targetStage = await this.assertActiveStageForMutation(
          tx,
          workspaceId,
          targetPipelineId,
          targetStageId,
        );

        nextPosition = await this.allocateStagePosition(
          tx,
          workspaceId,
          targetPipelineId,
          targetStageId,
          existing.id,
          input.position,
        );

        closedAtUpdate = this.computeClosedAtTransition(
          sourceStage.stage_type,
          targetStage.stage_type,
          existing.closed_at,
          now,
        );
        stageEnteredAtUpdate = now;
      } else if (input.position !== undefined) {
        nextPosition = await this.allocateStagePosition(
          tx,
          workspaceId,
          existing.pipeline_id,
          existing.stage_id,
          existing.id,
          input.position,
        );
      }

      const normalizedDescription =
        input.description !== undefined
          ? (normalizeOptionalText(input.description) ?? null)
          : undefined;
      const normalizedLossReason =
        input.loss_reason !== undefined
          ? (normalizeOptionalText(input.loss_reason) ?? null)
          : undefined;
      const normalizedExpectedCloseDate =
        input.expected_close_date !== undefined
          ? (parseExpectedCloseDate(input.expected_close_date) ?? null)
          : undefined;

      const amountChanged =
        amountUpdate !== undefined &&
        !(
          (amountUpdate === null && existing.amount === null) ||
          (amountUpdate !== null &&
            existing.amount !== null &&
            amountUpdate.equals(existing.amount))
        );
      const expectedCloseChanged =
        normalizedExpectedCloseDate !== undefined &&
        formatExpectedCloseDate(normalizedExpectedCloseDate) !==
          formatExpectedCloseDate(existing.expected_close_date);
      const positionChanged =
        nextPosition !== undefined && nextPosition !== existing.position;

      const hasChanges =
        (input.name !== undefined && input.name !== existing.name) ||
        (normalizedDescription !== undefined &&
          normalizedDescription !== existing.description) ||
        (normalizedLossReason !== undefined &&
          normalizedLossReason !== existing.loss_reason) ||
        amountChanged ||
        (input.currency !== undefined && input.currency !== existing.currency) ||
        expectedCloseChanged ||
        (input.company_id !== undefined &&
          (input.company_id ?? null) !== existing.company_id) ||
        (input.owner_id !== undefined &&
          (input.owner_id ?? null) !== existing.owner_id) ||
        isStageChange ||
        positionChanged;

      if (!hasChanges) {
        return this.hydrateDealByIdOrThrow(tx, workspaceId, existing.id);
      }

      await tx.deal.update({
        where: { id: existing.id },
        data: {
          ...(input.name !== undefined ? { name: input.name } : {}),
          ...(normalizedDescription !== undefined
            ? { description: normalizedDescription }
            : {}),
          ...(normalizedLossReason !== undefined
            ? { lossReason: normalizedLossReason }
            : {}),
          ...(amountUpdate !== undefined ? { amount: amountUpdate } : {}),
          ...(input.currency !== undefined ? { currency: input.currency } : {}),
          ...(normalizedExpectedCloseDate !== undefined
            ? { expectedCloseDate: normalizedExpectedCloseDate }
            : {}),
          ...(input.company_id !== undefined
            ? { companyId: input.company_id ?? null }
            : {}),
          ...(input.owner_id !== undefined
            ? { ownerId: input.owner_id ?? null }
            : {}),
          ...(isStageChange
            ? {
                pipelineId: targetPipelineId,
                stageId: targetStageId,
                closedAt: closedAtUpdate,
                stageEnteredAt: stageEnteredAtUpdate,
              }
            : {}),
          ...(positionChanged ? { position: nextPosition } : {}),
          version: existing.version + 1,
        },
      });

      if (isStageChange && sourcePipeline && sourceStage && targetPipeline && targetStage) {
        await tx.dealStageHistory.create({
          data: {
            workspaceId,
            dealId: existing.id,
            previousPipelineId: existing.pipeline_id,
            newPipelineId: targetPipelineId,
            previousStageId: existing.stage_id,
            newStageId: targetStageId,
            actorUserId: userId,
            changedAt: now,
            reason: 'deal_updated',
            metadata: {
              previousPipelineName: sourcePipeline.name,
              newPipelineName: targetPipeline.name,
              previousStageName: sourceStage.name,
              newStageName: targetStage.name,
              previousStageType: sourceStage.stage_type,
              newStageType: targetStage.stage_type,
            } satisfies Record<string, string>,
          },
        });
      }

      const trackedChanges: Record<string, { from: string | null; to: string | null }> = {};
      if (input.name !== undefined && input.name !== existing.name) {
        trackedChanges.name = { from: existing.name, to: input.name };
      }
      if (amountChanged) {
        trackedChanges.amount = {
          from: existing.amount ? existing.amount.toString() : null,
          to: amountUpdate ? amountUpdate.toString() : null,
        };
      }
      if (input.currency !== undefined && input.currency !== existing.currency) {
        trackedChanges.currency = { from: existing.currency, to: input.currency };
      }
      if (expectedCloseChanged) {
        trackedChanges.expected_close_date = {
          from: formatExpectedCloseDate(existing.expected_close_date),
          to: formatExpectedCloseDate(normalizedExpectedCloseDate ?? null),
        };
      }
      if (
        input.owner_id !== undefined &&
        (input.owner_id ?? null) !== existing.owner_id
      ) {
        trackedChanges.owner_id = {
          from: existing.owner_id,
          to: input.owner_id ?? null,
        };
      }
      if (
        input.company_id !== undefined &&
        (input.company_id ?? null) !== existing.company_id
      ) {
        trackedChanges.company_id = {
          from: existing.company_id,
          to: input.company_id ?? null,
        };
      }
      if (
        normalizedLossReason !== undefined &&
        normalizedLossReason !== existing.loss_reason
      ) {
        trackedChanges.loss_reason = {
          from: existing.loss_reason,
          to: normalizedLossReason,
        };
      }

      if (Object.keys(trackedChanges).length > 0) {
        const actor = await tx.user.findUnique({
          where: { id: userId },
          select: { name: true },
        });
        await tx.activityEvent.create({
          data: {
            workspaceId,
            eventType: 'deal_updated',
            actorUserId: userId,
            actorDisplayName: actor?.name ?? null,
            dealId: existing.id,
            occurredAt: now,
            metadata: { changes: trackedChanges } as Prisma.InputJsonValue,
          },
        });
      }

      return this.hydrateDealByIdOrThrow(tx, workspaceId, existing.id);
    });
  }

  async move(
    userId: string,
    workspaceId: string,
    dealId: string,
    input: MoveDealInput,
  ): Promise<DealResponse> {
    return withWorkspace(this.prisma, { userId, workspaceId }, async (tx) => {
      await this.acquireWorkspacePipelineLock(tx, workspaceId);

      const [existing] = await tx.$queryRaw<LockedDealRow[]>`
        SELECT id, pipeline_id, stage_id, name, amount, currency, closed_at, position, version
        FROM deals
        WHERE workspace_id = ${workspaceId}::uuid
          AND id = ${dealId}::uuid
          AND deleted_at IS NULL
        FOR UPDATE
      `;
      if (!existing) {
        throw new NotFoundException('Deal not found');
      }

      if (existing.version !== input.expected_version) {
        throw new ConflictException({
          message: 'Deal was modified concurrently; refresh and retry',
          details: { reason: 'STALE_VERSION' },
        });
      }

      const targetPipelineId = input.to_pipeline_id ?? existing.pipeline_id;
      const targetPipeline = await this.assertActivePipelineForMutation(
        tx,
        workspaceId,
        targetPipelineId,
      );
      const targetStage = await this.assertActiveStageForMutation(
        tx,
        workspaceId,
        targetPipeline.id,
        input.to_stage_id,
      );

      const isStageChange =
        targetPipeline.id !== existing.pipeline_id ||
        targetStage.id !== existing.stage_id;

      const nextPosition = await this.allocateStagePosition(
        tx,
        workspaceId,
        targetPipeline.id,
        targetStage.id,
        existing.id,
        input.position,
      );

      const now = new Date();

      if (!isStageChange) {
        await tx.deal.update({
          where: { id: existing.id },
          data: {
            position: nextPosition,
            ...(input.loss_reason !== undefined
              ? { lossReason: normalizeOptionalText(input.loss_reason) ?? null }
              : {}),
            version: existing.version + 1,
          },
        });
        return this.hydrateDealByIdOrThrow(tx, workspaceId, existing.id);
      }

      const sourcePipeline = await this.getLockedPipelineOrFail(
        tx,
        workspaceId,
        existing.pipeline_id,
        'Source pipeline not found',
      );
      const sourceStage = await this.getLockedStageOrFail(
        tx,
        workspaceId,
        existing.pipeline_id,
        existing.stage_id,
        'Source stage not found',
      );

      const nextClosedAt = this.computeClosedAtTransition(
        sourceStage.stage_type,
        targetStage.stage_type,
        existing.closed_at,
        now,
      );

      await tx.deal.update({
        where: { id: existing.id },
        data: {
          pipelineId: targetPipeline.id,
          stageId: targetStage.id,
          closedAt: nextClosedAt,
          stageEnteredAt: now,
          position: nextPosition,
          ...(input.loss_reason !== undefined
            ? { lossReason: normalizeOptionalText(input.loss_reason) ?? null }
            : {}),
          version: existing.version + 1,
        },
      });

      await tx.dealStageHistory.create({
        data: {
          workspaceId,
          dealId: existing.id,
          previousPipelineId: existing.pipeline_id,
          newPipelineId: targetPipeline.id,
          previousStageId: existing.stage_id,
          newStageId: targetStage.id,
          actorUserId: userId,
          changedAt: now,
          reason: normalizeOptionalText(input.reason) ?? 'deal_moved',
          metadata: {
            previousPipelineName: sourcePipeline.name,
            newPipelineName: targetPipeline.name,
            previousStageName: sourceStage.name,
            newStageName: targetStage.name,
            previousStageType: sourceStage.stage_type,
            newStageType: targetStage.stage_type,
          } satisfies Record<string, string>,
        },
      });

      return this.hydrateDealByIdOrThrow(tx, workspaceId, existing.id);
    });
  }

  async softDelete(
    userId: string,
    workspaceId: string,
    dealId: string,
    input: DeleteDealInput,
  ): Promise<{ success: boolean }> {
    return withWorkspace(this.prisma, { userId, workspaceId }, async (tx) => {
      await this.acquireWorkspacePipelineLock(tx, workspaceId);

      const [existing] = await tx.$queryRaw<LockedDealRow[]>`
        SELECT
          id,
          pipeline_id,
          stage_id,
          name,
          amount,
          currency,
          expected_close_date,
          closed_at,
          description,
          loss_reason,
          company_id,
          owner_id,
          position,
          version
        FROM deals
        WHERE workspace_id = ${workspaceId}::uuid
          AND id = ${dealId}::uuid
          AND deleted_at IS NULL
        FOR UPDATE
      `;
      if (!existing) {
        throw new NotFoundException('Deal not found');
      }

      if (existing.version !== input.expected_version) {
        throw new ConflictException({
          message: 'Deal was modified concurrently; refresh and retry',
          details: { reason: 'STALE_VERSION' },
        });
      }

      await tx.deal.update({
        where: { id: dealId },
        data: {
          deletedAt: new Date(),
          version: existing.version + 1,
        },
      });

      return { success: true };
    });
  }

  async bulkSoftDelete(
    userId: string,
    workspaceId: string,
    ids: string[],
  ): Promise<{ deleted: number }> {
    if (!Array.isArray(ids) || ids.length === 0 || ids.length > 100) {
      throw new BadRequestException('ids must be an array of 1 to 100 UUIDs');
    }

    return withWorkspace(this.prisma, { userId, workspaceId }, async (tx) => {
      await this.acquireWorkspacePipelineLock(tx, workspaceId);

      // Lock active target deal rows in deterministic order before bulk soft-delete
      const lockedRows = await tx.$queryRaw<Array<{ id: string }>>`
        SELECT id
        FROM deals
        WHERE workspace_id = ${workspaceId}::uuid
          AND id = ANY(${ids}::uuid[])
          AND deleted_at IS NULL
        ORDER BY id ASC
        FOR UPDATE
      `;
      if (lockedRows.length === 0) {
        return { deleted: 0 };
      }

      const now = new Date();
      const updated = await tx.deal.updateMany({
        where: {
          id: { in: lockedRows.map((r) => r.id) },
          workspaceId,
          deletedAt: null,
        },
        data: {
          deletedAt: now,
          version: { increment: 1 },
        },
      });

      return { deleted: updated.count };
    });
  }

  async getHistory(
    userId: string,
    workspaceId: string,
    dealId: string,
  ): Promise<DealStageHistoryResponse[]> {
    return withWorkspace(this.prisma, { userId, workspaceId }, async (tx) => {
      const deal = await tx.deal.findFirst({
        where: { id: dealId, workspaceId, deletedAt: null },
        select: { id: true },
      });
      if (!deal) {
        throw new NotFoundException('Deal not found');
      }

      const rows = await tx.dealStageHistory.findMany({
        where: { workspaceId, dealId },
        orderBy: [{ changedAt: 'desc' }, { id: 'desc' }],
      });

      return rows.map((row) => {
        const meta =
          row.metadata && typeof row.metadata === 'object' && !Array.isArray(row.metadata)
            ? (row.metadata as Record<string, unknown>)
            : null;
        return {
          id: row.id,
          workspaceId: row.workspaceId,
          dealId: row.dealId,
          previousPipelineId: row.previousPipelineId,
          newPipelineId: row.newPipelineId,
          previousStageId: row.previousStageId,
          newStageId: row.newStageId,
          previousStageType:
            (meta?.['previousStageType'] as PipelineStageType | undefined) ?? null,
          newStageType: meta?.['newStageType'] as PipelineStageType | undefined,
          actorUserId: row.actorUserId,
          changedAt: row.changedAt,
          reason: row.reason,
          metadata: meta,
        };
      });
    });
  }

  async addContact(
    userId: string,
    workspaceId: string,
    dealId: string,
    input: AddDealPersonInput,
  ): Promise<DealContactSummary> {
    return withWorkspace(this.prisma, { userId, workspaceId }, async (tx) => {
      await this.acquireWorkspacePipelineLock(tx, workspaceId);

      const [deal] = await tx.$queryRaw<Array<{ id: string }>>`
        SELECT id FROM deals
        WHERE workspace_id = ${workspaceId}::uuid
          AND id = ${dealId}::uuid
          AND deleted_at IS NULL
        FOR UPDATE
      `;
      if (!deal) {
        throw new NotFoundException('Deal not found');
      }

      const person = await tx.person.findFirst({
        where: { id: input.person_id, workspaceId, deletedAt: null },
        select: {
          id: true,
          firstName: true,
          lastName: true,
          email: true,
        },
      });
      if (!person) {
        throw new BadRequestException(
          'Referenced person does not exist in this workspace',
        );
      }

      const existingLink = await tx.dealPerson.findUnique({
        where: {
          workspaceId_dealId_personId: {
            workspaceId,
            dealId,
            personId: input.person_id,
          },
        },
      });
      if (existingLink) {
        throw new ConflictException('Contact is already linked to this deal');
      }

      if (input.is_primary) {
        await tx.dealPerson.updateMany({
          where: { workspaceId, dealId, isPrimary: true },
          data: { isPrimary: false },
        });
      }

      const created = await tx.dealPerson.create({
        data: {
          workspaceId,
          dealId,
          personId: input.person_id,
          isPrimary: input.is_primary,
          role: normalizeOptionalText(input.role) ?? null,
          createdBy: userId,
        },
      });

      return {
        personId: created.personId,
        firstName: person.firstName,
        lastName: person.lastName,
        email: person.email,
        isPrimary: created.isPrimary,
        role: created.role,
      };
    });
  }

  async updateContact(
    userId: string,
    workspaceId: string,
    dealId: string,
    personId: string,
    input: UpdateDealPersonInput,
  ): Promise<DealContactSummary> {
    return withWorkspace(this.prisma, { userId, workspaceId }, async (tx) => {
      await this.acquireWorkspacePipelineLock(tx, workspaceId);

      const [deal] = await tx.$queryRaw<Array<{ id: string }>>`
        SELECT id FROM deals
        WHERE workspace_id = ${workspaceId}::uuid
          AND id = ${dealId}::uuid
          AND deleted_at IS NULL
        FOR UPDATE
      `;
      if (!deal) {
        throw new NotFoundException('Deal not found');
      }

      const existingLink = await tx.dealPerson.findFirst({
        where: {
          workspaceId,
          dealId,
          personId,
          person: { deletedAt: null },
        },
        include: {
          person: {
            select: {
              id: true,
              firstName: true,
              lastName: true,
              email: true,
            },
          },
        },
      });
      if (!existingLink) {
        throw new NotFoundException('Contact association not found on this deal');
      }

      if (input.is_primary === true) {
        await tx.dealPerson.updateMany({
          where: {
            workspaceId,
            dealId,
            isPrimary: true,
            personId: { not: personId },
          },
          data: { isPrimary: false },
        });
      }

      const updated = await tx.dealPerson.update({
        where: {
          workspaceId_dealId_personId: {
            workspaceId,
            dealId,
            personId,
          },
        },
        data: {
          ...(input.is_primary !== undefined ? { isPrimary: input.is_primary } : {}),
          ...(input.role !== undefined
            ? { role: normalizeOptionalText(input.role) ?? null }
            : {}),
        },
      });

      return {
        personId: updated.personId,
        firstName: existingLink.person.firstName,
        lastName: existingLink.person.lastName,
        email: existingLink.person.email,
        isPrimary: updated.isPrimary,
        role: updated.role,
      };
    });
  }

  async removeContact(
    userId: string,
    workspaceId: string,
    dealId: string,
    personId: string,
  ): Promise<{ success: boolean }> {
    return withWorkspace(this.prisma, { userId, workspaceId }, async (tx) => {
      await this.acquireWorkspacePipelineLock(tx, workspaceId);

      const [deal] = await tx.$queryRaw<Array<{ id: string }>>`
        SELECT id FROM deals
        WHERE workspace_id = ${workspaceId}::uuid
          AND id = ${dealId}::uuid
          AND deleted_at IS NULL
        FOR UPDATE
      `;
      if (!deal) {
        throw new NotFoundException('Deal not found');
      }

      const deleted = await tx.dealPerson.deleteMany({
        where: { workspaceId, dealId, personId },
      });
      if (deleted.count === 0) {
        throw new NotFoundException('Contact association not found on this deal');
      }

      return { success: true };
    });
  }

  private async acquireWorkspacePipelineLock(
    tx: Prisma.TransactionClient,
    workspaceId: string,
  ): Promise<void> {
    await tx.$executeRaw`
      SELECT pg_advisory_xact_lock(hashtextextended('pipelines:' || ${workspaceId}, 0))
    `;
  }

  private async resolveActivePipelineForCreate(
    tx: Prisma.TransactionClient,
    workspaceId: string,
    pipelineId?: string,
  ): Promise<LockedPipelineRow> {
    if (pipelineId) {
      return this.assertActivePipelineForMutation(tx, workspaceId, pipelineId);
    }

    const [pipeline] = await tx.$queryRaw<LockedPipelineRow[]>`
      SELECT id, name
      FROM pipelines
      WHERE workspace_id = ${workspaceId}::uuid
        AND deleted_at IS NULL
      ORDER BY is_default DESC, created_at ASC, id ASC
      LIMIT 1
      FOR UPDATE
    `;
    if (!pipeline) {
      throw new ConflictException(
        'No active pipeline exists in this workspace',
      );
    }
    return pipeline;
  }

  private async resolveActiveStageForCreate(
    tx: Prisma.TransactionClient,
    workspaceId: string,
    pipelineId: string,
    stageId?: string,
  ): Promise<LockedStageRow> {
    if (stageId) {
      return this.assertActiveStageForMutation(
        tx,
        workspaceId,
        pipelineId,
        stageId,
      );
    }

    const [stage] = await tx.$queryRaw<LockedStageRow[]>`
      SELECT id, name, stage_type, probability, color, position
      FROM pipeline_stages
      WHERE workspace_id = ${workspaceId}::uuid
        AND pipeline_id = ${pipelineId}::uuid
        AND deleted_at IS NULL
      ORDER BY position ASC, created_at ASC, id ASC
      LIMIT 1
      FOR UPDATE
    `;
    if (!stage) {
      throw new ConflictException(
        'No active stages exist in the selected pipeline',
      );
    }
    return stage;
  }

  private async assertActivePipelineForMutation(
    tx: Prisma.TransactionClient,
    workspaceId: string,
    pipelineId: string,
  ): Promise<LockedPipelineRow> {
    const [pipeline] = await tx.$queryRaw<LockedPipelineRow[]>`
      SELECT id, name
      FROM pipelines
      WHERE workspace_id = ${workspaceId}::uuid
        AND id = ${pipelineId}::uuid
        AND deleted_at IS NULL
      FOR UPDATE
    `;
    if (!pipeline) {
      throw new BadRequestException(
        'Referenced pipeline does not exist or is archived in this workspace',
      );
    }
    return pipeline;
  }

  private async assertActiveStageForMutation(
    tx: Prisma.TransactionClient,
    workspaceId: string,
    pipelineId: string,
    stageId: string,
  ): Promise<LockedStageRow> {
    const [stage] = await tx.$queryRaw<LockedStageRow[]>`
      SELECT id, name, stage_type, probability, color, position
      FROM pipeline_stages
      WHERE workspace_id = ${workspaceId}::uuid
        AND pipeline_id = ${pipelineId}::uuid
        AND id = ${stageId}::uuid
        AND deleted_at IS NULL
      FOR UPDATE
    `;
    if (!stage) {
      throw new BadRequestException(
        'Referenced stage does not exist or is archived in the target pipeline',
      );
    }
    return stage;
  }

  private async getLockedPipelineOrFail(
    tx: Prisma.TransactionClient,
    workspaceId: string,
    pipelineId: string,
    errorMessage: string,
  ): Promise<LockedPipelineRow> {
    const [pipeline] = await tx.$queryRaw<LockedPipelineRow[]>`
      SELECT id, name
      FROM pipelines
      WHERE workspace_id = ${workspaceId}::uuid
        AND id = ${pipelineId}::uuid
      FOR UPDATE
    `;
    if (!pipeline) {
      throw new NotFoundException(errorMessage);
    }
    return pipeline;
  }

  private async getLockedStageOrFail(
    tx: Prisma.TransactionClient,
    workspaceId: string,
    pipelineId: string,
    stageId: string,
    errorMessage: string,
  ): Promise<LockedStageRow> {
    const [stage] = await tx.$queryRaw<LockedStageRow[]>`
      SELECT id, name, stage_type, probability, color, position
      FROM pipeline_stages
      WHERE workspace_id = ${workspaceId}::uuid
        AND pipeline_id = ${pipelineId}::uuid
        AND id = ${stageId}::uuid
      FOR UPDATE
    `;
    if (!stage) {
      throw new NotFoundException(errorMessage);
    }
    return stage;
  }

  private async assertActiveCompanyInWorkspace(
    tx: Prisma.TransactionClient,
    workspaceId: string,
    companyId: string,
  ): Promise<void> {
    const company = await tx.company.findFirst({
      where: { id: companyId, workspaceId, deletedAt: null },
      select: { id: true },
    });
    if (!company) {
      throw new BadRequestException(
        'Referenced company does not exist in this workspace',
      );
    }
  }

  private async assertMemberInWorkspace(
    tx: Prisma.TransactionClient,
    workspaceId: string,
    memberUserId: string,
  ): Promise<void> {
    const member = await tx.workspaceMember.findUnique({
      where: {
        workspaceId_userId: { workspaceId, userId: memberUserId },
      },
      select: { userId: true },
    });
    if (!member) {
      throw new BadRequestException(
        'Referenced owner is not an active member of this workspace',
      );
    }
  }

  private async assertActivePeopleInWorkspace(
    tx: Prisma.TransactionClient,
    workspaceId: string,
    personIds: string[],
  ): Promise<void> {
    const count = await tx.person.count({
      where: {
        id: { in: personIds },
        workspaceId,
        deletedAt: null,
      },
    });
    if (count !== personIds.length) {
      throw new BadRequestException(
        'One or more referenced people do not exist in this workspace',
      );
    }
  }

  private async allocateStagePosition(
    tx: Prisma.TransactionClient,
    workspaceId: string,
    pipelineId: string,
    stageId: string,
    excludeDealId?: string,
    requestedIndex?: number,
  ): Promise<number> {
    const activeDeals = await tx.$queryRaw<Array<{ id: string; position: number }>>`
      SELECT id, position
      FROM deals
      WHERE workspace_id = ${workspaceId}::uuid
        AND pipeline_id = ${pipelineId}::uuid
        AND stage_id = ${stageId}::uuid
        AND deleted_at IS NULL
        AND (${excludeDealId ?? null}::uuid IS NULL OR id <> ${excludeDealId ?? null}::uuid)
      ORDER BY position ASC, created_at ASC, id ASC
      FOR UPDATE
    `;

    if (activeDeals.length === 0) {
      return DEAL_POSITION_STEP;
    }

    const insertIdx =
      requestedIndex === undefined
        ? activeDeals.length
        : Math.max(0, Math.min(requestedIndex, activeDeals.length));

    let rebalanced: Array<{ id: string; position: number }> = [];
    let targetPos: number;

    if (insertIdx === activeDeals.length) {
      const lastPos = activeDeals[activeDeals.length - 1]!.position;
      if (lastPos <= MAX_INT4 - DEAL_POSITION_STEP) {
        return lastPos + DEAL_POSITION_STEP;
      }
      if ((activeDeals.length + 1) * DEAL_POSITION_STEP > MAX_INT4) {
        throw new ConflictException({
          message:
            'Destination stage deal positions exceed maximum integer limit',
          details: { reason: 'DEAL_POSITION_OVERFLOW' },
        });
      }
      rebalanced = activeDeals.map((d, idx) => ({
        id: d.id,
        position: (idx + 1) * DEAL_POSITION_STEP,
      }));
      targetPos = (activeDeals.length + 1) * DEAL_POSITION_STEP;
    } else if (insertIdx === 0) {
      const firstPos = activeDeals[0]!.position;
      if (firstPos >= 2) {
        return Math.floor(firstPos / 2);
      }
      if ((activeDeals.length + 1) * DEAL_POSITION_STEP > MAX_INT4) {
        throw new ConflictException({
          message:
            'Destination stage deal positions exceed maximum integer limit',
          details: { reason: 'DEAL_POSITION_OVERFLOW' },
        });
      }
      rebalanced = activeDeals.map((d, idx) => ({
        id: d.id,
        position: (idx + 2) * DEAL_POSITION_STEP,
      }));
      targetPos = DEAL_POSITION_STEP;
    } else {
      const prevPos = activeDeals[insertIdx - 1]!.position;
      const nextPos = activeDeals[insertIdx]!.position;
      const gap = nextPos - prevPos;
      if (gap >= 2) {
        return prevPos + Math.floor(gap / 2);
      }
      if ((activeDeals.length + 1) * DEAL_POSITION_STEP > MAX_INT4) {
        throw new ConflictException({
          message:
            'Destination stage deal positions exceed maximum integer limit',
          details: { reason: 'DEAL_POSITION_OVERFLOW' },
        });
      }
      rebalanced = activeDeals.map((d, idx) => ({
        id: d.id,
        position: (idx < insertIdx ? idx + 1 : idx + 2) * DEAL_POSITION_STEP,
      }));
      targetPos = (insertIdx + 1) * DEAL_POSITION_STEP;
    }

    if (rebalanced.length > 0) {
      const ids = rebalanced.map((upd) => upd.id);
      const positions = rebalanced.map((upd) => upd.position);
      await tx.$executeRaw`
        UPDATE deals AS d
        SET position = v.position, updated_at = now()
        FROM unnest(${ids}::uuid[], ${positions}::int[]) AS v(id, position)
        WHERE d.workspace_id = ${workspaceId}::uuid
          AND d.id = v.id
      `;
    }

    return targetPos;
  }

  private computeClosedAtTransition(
    sourceStageType: PipelineStageType,
    targetStageType: PipelineStageType,
    existingClosedAt: Date | null,
    now: Date,
  ): Date | null {
    if (targetStageType === 'open') {
      return null;
    }
    if (sourceStageType === targetStageType) {
      return existingClosedAt ?? now;
    }
    return now;
  }

  private async hydrateDealByIdOrThrow(
    tx: Prisma.TransactionClient,
    workspaceId: string,
    dealId: string,
  ): Promise<DealResponse> {
    const deal = await tx.deal.findFirst({
      where: { id: dealId, workspaceId, deletedAt: null },
      include: {
        pipeline: {
          select: { id: true, name: true },
        },
        stage: {
          select: {
            id: true,
            name: true,
            stageType: true,
            probability: true,
            color: true,
            position: true,
          },
        },
        company: {
          select: {
            id: true,
            name: true,
            domain: true,
            deletedAt: true,
          },
        },
        owner: {
          select: {
            userId: true,
            user: {
              select: {
                id: true,
                name: true,
                email: true,
              },
            },
          },
        },
        contacts: {
          where: {
            person: { deletedAt: null },
          },
          include: {
            person: {
              select: {
                id: true,
                firstName: true,
                lastName: true,
                email: true,
              },
            },
          },
          orderBy: [
            { isPrimary: 'desc' },
            { createdAt: 'asc' },
            { personId: 'asc' },
          ],
        },
      },
    });

    if (!deal) {
      throw new NotFoundException('Deal not found');
    }

    const activeCompany =
      deal.company && !deal.company.deletedAt
        ? {
            id: deal.company.id,
            name: deal.company.name,
            domain: deal.company.domain,
          }
        : null;

    const ownerSummary = deal.owner
      ? {
          userId: deal.owner.userId,
          name: deal.owner.user.name,
          email: deal.owner.user.email,
        }
      : null;

    const contacts: DealContactSummary[] = deal.contacts.map((c) => ({
      personId: c.personId,
      firstName: c.person.firstName,
      lastName: c.person.lastName,
      email: c.person.email,
      isPrimary: c.isPrimary,
      role: c.role,
    }));

    return {
      id: deal.id,
      workspaceId: deal.workspaceId,
      pipelineId: deal.pipelineId,
      stageId: deal.stageId,
      name: deal.name,
      amount: formatMonetaryAmountFromDecimal(deal.amount, deal.currency),
      currency: deal.currency,
      expectedCloseDate: formatExpectedCloseDate(deal.expectedCloseDate),
      closedAt: deal.closedAt,
      stageEnteredAt: deal.stageEnteredAt,
      description: deal.description,
      lossReason: deal.lossReason,
      position: deal.position,
      version: deal.version,
      companyId: activeCompany ? deal.companyId : null,
      ownerId: ownerSummary ? deal.ownerId : null,
      createdBy: deal.createdBy,
      createdAt: deal.createdAt,
      updatedAt: deal.updatedAt,
      pipeline: {
        id: deal.pipeline.id,
        name: deal.pipeline.name,
      },
      stage: {
        id: deal.stage.id,
        name: deal.stage.name,
        stageType: deal.stage.stageType as PipelineStageType,
        probability: deal.stage.probability,
        color: deal.stage.color,
        position: deal.stage.position,
      },
      company: activeCompany,
      owner: ownerSummary,
      contacts,
    };
  }
}

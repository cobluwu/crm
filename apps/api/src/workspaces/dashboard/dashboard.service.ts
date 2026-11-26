import { Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import {
  DashboardCurrencyTotal,
  DashboardPipelineSummary,
  DashboardStageSummary,
  DashboardSummaryQueryInput,
  DashboardSummaryResponse,
  DashboardWeightedCurrencyTotal,
  PipelineStageType,
  formatMonetaryAmountFromDecimal,
} from '@crm/shared';
import { PrismaService } from '../../prisma/prisma.service';
import { withWorkspace } from '../../prisma/context';

interface DealMetricsRow {
  currency: string;
  open_deal_count: number;
  open_unpriced_count: number;
  open_total_amount: string;
  open_weighted_amount: string;
  expected_deal_count: number;
  expected_unpriced_count: number;
  expected_total_amount: string;
  expected_weighted_amount: string;
  won_deal_count: number;
  won_unpriced_count: number;
  won_total_amount: string;
}

interface PipelineStageMetricsRow {
  pipeline_id: string;
  pipeline_name: string;
  pipeline_is_default: boolean;
  stage_id: string | null;
  stage_name: string | null;
  stage_type: PipelineStageType | null;
  stage_probability: number | null;
  stage_position: number | null;
  currency: string | null;
  deal_count: number;
  unpriced_deal_count: number;
  total_amount: string;
}

interface ResolvedUtcPeriod {
  closeFrom: string;
  closeTo: string;
  closedFromUtc: string;
  closedToExclusiveUtc: string;
}

function resolveUtcPeriod(
  closeFrom?: string,
  closeTo?: string,
): ResolvedUtcPeriod {
  let resolvedFrom = closeFrom;
  let resolvedTo = closeTo;

  if (!resolvedFrom || !resolvedTo) {
    const now = new Date();
    const year = now.getUTCFullYear();
    const month = now.getUTCMonth();
    resolvedFrom = new Date(Date.UTC(year, month, 1)).toISOString().slice(0, 10);
    resolvedTo = new Date(Date.UTC(year, month + 1, 0))
      .toISOString()
      .slice(0, 10);
  }

  const [fromY, fromM, fromD] = resolvedFrom.split('-').map(Number);
  const [toY, toM, toD] = resolvedTo.split('-').map(Number);

  return {
    closeFrom: resolvedFrom,
    closeTo: resolvedTo,
    closedFromUtc: new Date(
      Date.UTC(fromY!, fromM! - 1, fromD!, 0, 0, 0, 0),
    ).toISOString(),
    closedToExclusiveUtc: new Date(
      Date.UTC(toY!, toM! - 1, toD! + 1, 0, 0, 0, 0),
    ).toISOString(),
  };
}

function formatMoneyOrZero(raw: string, currency: string): string {
  return formatMonetaryAmountFromDecimal(raw, currency) ?? '0';
}

@Injectable()
export class DashboardService {
  constructor(private readonly prisma: PrismaService) {}

  async getSummary(
    userId: string,
    workspaceId: string,
    query: DashboardSummaryQueryInput,
  ): Promise<DashboardSummaryResponse> {
    const period = resolveUtcPeriod(query.close_from, query.close_to);

    return withWorkspace(this.prisma, { userId, workspaceId }, async (tx) => {
      if (query.pipeline_id) {
        const existingPipeline = await tx.$queryRaw<Array<{ id: string }>>`
          SELECT id
          FROM pipelines
          WHERE workspace_id = ${workspaceId}::uuid
            AND id = ${query.pipeline_id}::uuid
            AND deleted_at IS NULL
        `;
        if (existingPipeline.length === 0) {
          throw new NotFoundException('Pipeline not found');
        }
      }

      const pipelineDealFilter = query.pipeline_id
        ? Prisma.sql`AND d.pipeline_id = ${query.pipeline_id}::uuid`
        : Prisma.empty;

      const pipelineSummaryFilter = query.pipeline_id
        ? Prisma.sql`AND p.id = ${query.pipeline_id}::uuid`
        : Prisma.empty;

      const dealMetricRows = await tx.$queryRaw<DealMetricsRow[]>`
        SELECT
          d.currency AS currency,
          COUNT(*) FILTER (WHERE ps.stage_type = 'open')::int AS open_deal_count,
          COUNT(*) FILTER (
            WHERE ps.stage_type = 'open' AND d.amount IS NULL
          )::int AS open_unpriced_count,
          COALESCE(
            SUM(d.amount) FILTER (WHERE ps.stage_type = 'open'),
            0
          )::text AS open_total_amount,
          COALESCE(
            SUM(d.amount * ps.probability * 0.01) FILTER (
              WHERE ps.stage_type = 'open'
            ),
            0
          )::text AS open_weighted_amount,
          COUNT(*) FILTER (
            WHERE ps.stage_type = 'open'
              AND d.expected_close_date >= ${period.closeFrom}::date
              AND d.expected_close_date <= ${period.closeTo}::date
          )::int AS expected_deal_count,
          COUNT(*) FILTER (
            WHERE ps.stage_type = 'open'
              AND d.expected_close_date >= ${period.closeFrom}::date
              AND d.expected_close_date <= ${period.closeTo}::date
              AND d.amount IS NULL
          )::int AS expected_unpriced_count,
          COALESCE(
            SUM(d.amount) FILTER (
              WHERE ps.stage_type = 'open'
                AND d.expected_close_date >= ${period.closeFrom}::date
                AND d.expected_close_date <= ${period.closeTo}::date
            ),
            0
          )::text AS expected_total_amount,
          COALESCE(
            SUM(d.amount * ps.probability * 0.01) FILTER (
              WHERE ps.stage_type = 'open'
                AND d.expected_close_date >= ${period.closeFrom}::date
                AND d.expected_close_date <= ${period.closeTo}::date
            ),
            0
          )::text AS expected_weighted_amount,
          COUNT(*) FILTER (
            WHERE ps.stage_type = 'won'
              AND d.closed_at >= ${period.closedFromUtc}::timestamptz
              AND d.closed_at < ${period.closedToExclusiveUtc}::timestamptz
          )::int AS won_deal_count,
          COUNT(*) FILTER (
            WHERE ps.stage_type = 'won'
              AND d.closed_at >= ${period.closedFromUtc}::timestamptz
              AND d.closed_at < ${period.closedToExclusiveUtc}::timestamptz
              AND d.amount IS NULL
          )::int AS won_unpriced_count,
          COALESCE(
            SUM(d.amount) FILTER (
              WHERE ps.stage_type = 'won'
                AND d.closed_at >= ${period.closedFromUtc}::timestamptz
                AND d.closed_at < ${period.closedToExclusiveUtc}::timestamptz
            ),
            0
          )::text AS won_total_amount
        FROM deals d
        INNER JOIN pipelines p
          ON p.workspace_id = d.workspace_id
          AND p.id = d.pipeline_id
          AND p.deleted_at IS NULL
        INNER JOIN pipeline_stages ps
          ON ps.workspace_id = d.workspace_id
          AND ps.pipeline_id = d.pipeline_id
          AND ps.id = d.stage_id
          AND ps.deleted_at IS NULL
        WHERE d.workspace_id = ${workspaceId}::uuid
          AND d.deleted_at IS NULL
          ${pipelineDealFilter}
        GROUP BY d.currency
        ORDER BY d.currency ASC
      `;

      const stageRows = await tx.$queryRaw<PipelineStageMetricsRow[]>`
        SELECT
          p.id AS pipeline_id,
          p.name AS pipeline_name,
          p.is_default AS pipeline_is_default,
          ps.id AS stage_id,
          ps.name AS stage_name,
          ps.stage_type AS stage_type,
          ps.probability AS stage_probability,
          ps.position AS stage_position,
          d.currency AS currency,
          COUNT(d.id)::int AS deal_count,
          COUNT(d.id) FILTER (WHERE d.amount IS NULL)::int AS unpriced_deal_count,
          COALESCE(SUM(d.amount), 0)::text AS total_amount
        FROM pipelines p
        LEFT JOIN pipeline_stages ps
          ON ps.workspace_id = p.workspace_id
          AND ps.pipeline_id = p.id
          AND ps.deleted_at IS NULL
        LEFT JOIN deals d
          ON d.workspace_id = ps.workspace_id
          AND d.pipeline_id = p.id
          AND d.stage_id = ps.id
          AND d.deleted_at IS NULL
        WHERE p.workspace_id = ${workspaceId}::uuid
          AND p.deleted_at IS NULL
          ${pipelineSummaryFilter}
        GROUP BY
          p.id,
          p.name,
          p.is_default,
          p.created_at,
          ps.id,
          ps.name,
          ps.stage_type,
          ps.probability,
          ps.position,
          d.currency
        ORDER BY
          p.created_at ASC,
          ps.position ASC NULLS LAST,
          d.currency ASC NULLS LAST
      `;

      let openDealCount = 0;
      let openUnpricedCount = 0;
      const openTotalsByCurrency: DashboardWeightedCurrencyTotal[] = [];

      let expectedDealCount = 0;
      let expectedUnpricedCount = 0;
      const expectedTotalsByCurrency: DashboardWeightedCurrencyTotal[] = [];

      let wonDealCount = 0;
      let wonUnpricedCount = 0;
      const wonTotalsByCurrency: DashboardCurrencyTotal[] = [];

      for (const row of dealMetricRows) {
        if (row.open_deal_count > 0) {
          openDealCount += row.open_deal_count;
          openUnpricedCount += row.open_unpriced_count;
          openTotalsByCurrency.push({
            currency: row.currency,
            dealCount: row.open_deal_count,
            unpricedDealCount: row.open_unpriced_count,
            totalAmount: formatMoneyOrZero(row.open_total_amount, row.currency),
            weightedAmount: formatMoneyOrZero(
              row.open_weighted_amount,
              row.currency,
            ),
          });
        }

        if (row.expected_deal_count > 0) {
          expectedDealCount += row.expected_deal_count;
          expectedUnpricedCount += row.expected_unpriced_count;
          expectedTotalsByCurrency.push({
            currency: row.currency,
            dealCount: row.expected_deal_count,
            unpricedDealCount: row.expected_unpriced_count,
            totalAmount: formatMoneyOrZero(
              row.expected_total_amount,
              row.currency,
            ),
            weightedAmount: formatMoneyOrZero(
              row.expected_weighted_amount,
              row.currency,
            ),
          });
        }

        if (row.won_deal_count > 0) {
          wonDealCount += row.won_deal_count;
          wonUnpricedCount += row.won_unpriced_count;
          wonTotalsByCurrency.push({
            currency: row.currency,
            dealCount: row.won_deal_count,
            unpricedDealCount: row.won_unpriced_count,
            totalAmount: formatMoneyOrZero(row.won_total_amount, row.currency),
          });
        }
      }

      const pipelineMap = new Map<string, DashboardPipelineSummary>();
      const stageMap = new Map<string, DashboardStageSummary>();

      for (const row of stageRows) {
        let pipeline = pipelineMap.get(row.pipeline_id);
        if (!pipeline) {
          pipeline = {
            id: row.pipeline_id,
            name: row.pipeline_name,
            isDefault: row.pipeline_is_default,
            stages: [],
          };
          pipelineMap.set(row.pipeline_id, pipeline);
        }

        if (!row.stage_id) {
          continue;
        }

        let stage = stageMap.get(row.stage_id);
        if (!stage) {
          stage = {
            id: row.stage_id,
            name: row.stage_name!,
            stageType: row.stage_type!,
            probability: row.stage_probability!,
            position: row.stage_position!,
            dealCount: 0,
            unpricedDealCount: 0,
            totalsByCurrency: [],
          };
          stageMap.set(row.stage_id, stage);
          pipeline.stages.push(stage);
        }

        if (row.currency !== null && row.deal_count > 0) {
          stage.dealCount += row.deal_count;
          stage.unpricedDealCount += row.unpriced_deal_count;
          stage.totalsByCurrency.push({
            currency: row.currency,
            dealCount: row.deal_count,
            unpricedDealCount: row.unpriced_deal_count,
            totalAmount: formatMoneyOrZero(row.total_amount, row.currency),
          });
        }
      }

      return {
        period: {
          closeFrom: period.closeFrom,
          closeTo: period.closeTo,
        },
        pipelineId: query.pipeline_id ?? null,
        openPipeline: {
          dealCount: openDealCount,
          unpricedDealCount: openUnpricedCount,
          totalsByCurrency: openTotalsByCurrency,
        },
        expectedClosing: {
          dealCount: expectedDealCount,
          unpricedDealCount: expectedUnpricedCount,
          totalsByCurrency: expectedTotalsByCurrency,
        },
        wonRevenue: {
          dealCount: wonDealCount,
          unpricedDealCount: wonUnpricedCount,
          totalsByCurrency: wonTotalsByCurrency,
        },
        pipelines: Array.from(pipelineMap.values()),
      };
    });
  }
}

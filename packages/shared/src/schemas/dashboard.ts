import { z } from 'zod';
import { canonicalUuidSchema } from './uuid';
import { isoCurrencySchema } from './currency';
import { pipelineStageTypeSchema } from './pipelines';

const ISO_DATE_ONLY_REGEX = /^\d{4}-\d{2}-\d{2}$/;

export function isValidUtcCalendarDate(val: string): boolean {
  if (!ISO_DATE_ONLY_REGEX.test(val)) return false;
  const [y, m, d] = val.split('-').map(Number);
  const dt = new Date(Date.UTC(y!, m! - 1, d!));
  return (
    dt.getUTCFullYear() === y &&
    dt.getUTCMonth() === m! - 1 &&
    dt.getUTCDate() === d
  );
}

export const dashboardDateSchema = z
  .string()
  .trim()
  .refine(
    isValidUtcCalendarDate,
    'Date must be a valid YYYY-MM-DD calendar date',
  );

export const dashboardSummaryQuerySchema = z
  .object({
    pipeline_id: canonicalUuidSchema.optional(),
    close_from: dashboardDateSchema.optional(),
    close_to: dashboardDateSchema.optional(),
  })
  .strict()
  .superRefine((data, ctx) => {
    if (Boolean(data.close_from) !== Boolean(data.close_to)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: [data.close_from ? 'close_to' : 'close_from'],
        message: 'Both close_from and close_to must be provided together',
      });
      return;
    }
    if (data.close_from && data.close_to && data.close_from > data.close_to) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['close_to'],
        message: 'close_to cannot be earlier than close_from',
      });
    }
  });

export type DashboardSummaryQueryInput = z.infer<
  typeof dashboardSummaryQuerySchema
>;

export const dashboardCurrencyTotalSchema = z.object({
  currency: isoCurrencySchema,
  dealCount: z.number().int().min(0),
  unpricedDealCount: z.number().int().min(0),
  totalAmount: z.string(),
});
export type DashboardCurrencyTotal = z.infer<
  typeof dashboardCurrencyTotalSchema
>;

export const dashboardWeightedCurrencyTotalSchema =
  dashboardCurrencyTotalSchema.extend({
    weightedAmount: z.string(),
  });
export type DashboardWeightedCurrencyTotal = z.infer<
  typeof dashboardWeightedCurrencyTotalSchema
>;

export const dashboardStageSummarySchema = z.object({
  id: canonicalUuidSchema,
  name: z.string(),
  stageType: pipelineStageTypeSchema,
  probability: z.number().int().min(0).max(100),
  position: z.number().int(),
  dealCount: z.number().int().min(0),
  unpricedDealCount: z.number().int().min(0),
  totalsByCurrency: z.array(dashboardCurrencyTotalSchema),
});
export type DashboardStageSummary = z.infer<typeof dashboardStageSummarySchema>;

export const dashboardPipelineSummarySchema = z.object({
  id: canonicalUuidSchema,
  name: z.string(),
  isDefault: z.boolean(),
  stages: z.array(dashboardStageSummarySchema),
});
export type DashboardPipelineSummary = z.infer<
  typeof dashboardPipelineSummarySchema
>;

export const dashboardSummaryResponseSchema = z.object({
  period: z.object({
    closeFrom: dashboardDateSchema,
    closeTo: dashboardDateSchema,
  }),
  pipelineId: canonicalUuidSchema.nullable(),
  openPipeline: z.object({
    dealCount: z.number().int().min(0),
    unpricedDealCount: z.number().int().min(0),
    totalsByCurrency: z.array(dashboardWeightedCurrencyTotalSchema),
  }),
  expectedClosing: z.object({
    dealCount: z.number().int().min(0),
    unpricedDealCount: z.number().int().min(0),
    totalsByCurrency: z.array(dashboardWeightedCurrencyTotalSchema),
  }),
  wonRevenue: z.object({
    dealCount: z.number().int().min(0),
    unpricedDealCount: z.number().int().min(0),
    totalsByCurrency: z.array(dashboardCurrencyTotalSchema),
  }),
  pipelines: z.array(dashboardPipelineSummarySchema),
});
export type DashboardSummaryResponse = z.infer<
  typeof dashboardSummaryResponseSchema
>;

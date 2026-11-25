import { z } from 'zod';
import { canonicalUuidSchema } from './uuid';
import { isoCurrencySchema, monetaryAmountRawSchema, normalizeMonetaryAmount } from './currency';
import { pipelineStageTypeSchema } from './pipelines';

const ISO_DATE_ONLY_REGEX = /^\d{4}-\d{2}-\d{2}$/;

function isValidCalendarDate(val: string): boolean {
  if (!ISO_DATE_ONLY_REGEX.test(val)) return false;
  const [y, m, d] = val.split('-').map(Number);
  const dt = new Date(Date.UTC(y!, m! - 1, d!));
  return (
    dt.getUTCFullYear() === y &&
    dt.getUTCMonth() === m! - 1 &&
    dt.getUTCDate() === d
  );
}

export const expectedCloseDateSchema = z
  .string()
  .trim()
  .refine(isValidCalendarDate, 'Expected close date must be a valid YYYY-MM-DD calendar date');

export const createDealSchema = z
  .object({
    name: z
      .string()
      .trim()
      .min(1, 'Deal name is required')
      .max(200, 'Deal name cannot exceed 200 characters'),
    pipeline_id: canonicalUuidSchema.optional(),
    stage_id: canonicalUuidSchema.optional(),
    amount: monetaryAmountRawSchema.optional().nullable(),
    currency: isoCurrencySchema.default('USD'),
    expected_close_date: expectedCloseDateSchema.optional().nullable(),
    description: z.string().trim().max(5000).optional().nullable(),
    company_id: canonicalUuidSchema.optional().nullable(),
    owner_id: canonicalUuidSchema.optional().nullable(),
    person_ids: z.array(canonicalUuidSchema).max(50).optional(),
    primary_person_id: canonicalUuidSchema.optional().nullable(),
  })
  .strict()
  .superRefine((data, ctx) => {
    if (data.stage_id && !data.pipeline_id) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['pipeline_id'],
        message: 'pipeline_id is required when stage_id is specified',
      });
    }
    if (data.primary_person_id && !data.person_ids?.includes(data.primary_person_id)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['primary_person_id'],
        message: 'primary_person_id must be included in person_ids',
      });
    }
    if (data.amount !== undefined && data.amount !== null) {
      const normalized = normalizeMonetaryAmount(data.amount, data.currency);
      if (!normalized.ok) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['amount'],
          message: normalized.message,
        });
      }
    }
  });

export type CreateDealInput = z.infer<typeof createDealSchema>;

export const updateDealSchema = z
  .object({
    name: z
      .string()
      .trim()
      .min(1, 'Deal name is required')
      .max(200, 'Deal name cannot exceed 200 characters')
      .optional(),
    pipeline_id: canonicalUuidSchema.optional(),
    stage_id: canonicalUuidSchema.optional(),
    amount: monetaryAmountRawSchema.optional().nullable(),
    currency: isoCurrencySchema.optional(),
    expected_close_date: expectedCloseDateSchema.optional().nullable(),
    description: z.string().trim().max(5000).optional().nullable(),
    loss_reason: z.string().trim().max(500).optional().nullable(),
    company_id: canonicalUuidSchema.optional().nullable(),
    owner_id: canonicalUuidSchema.optional().nullable(),
    position: z.number().int().min(0).optional(),
    expected_version: z.number().int().min(1),
  })
  .strict()
  .superRefine((data, ctx) => {
    if (data.pipeline_id && !data.stage_id) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['stage_id'],
        message: 'stage_id is required when changing pipeline_id',
      });
    }
    if (data.amount !== undefined && data.amount !== null) {
      // If currency is omitted on PATCH, enforce strict 4-decimal DB cap; service re-validates against deal's stored currency
      if (data.currency) {
        const normalized = normalizeMonetaryAmount(data.amount, data.currency);
        if (!normalized.ok) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ['amount'],
            message: normalized.message,
          });
        }
      } else {
        const checkFour = normalizeMonetaryAmount(data.amount, 'CLF');
        if (!checkFour.ok) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ['amount'],
            message: checkFour.message,
          });
        }
      }
    }
  });

export type UpdateDealInput = z.infer<typeof updateDealSchema>;

export const moveDealSchema = z
  .object({
    to_stage_id: canonicalUuidSchema,
    to_pipeline_id: canonicalUuidSchema.optional(),
    position: z.number().int().min(0).optional(),
    expected_version: z.number().int().min(1),
    reason: z.string().trim().max(500).optional().nullable(),
    loss_reason: z.string().trim().max(500).optional().nullable(),
  })
  .strict();

export type MoveDealInput = z.infer<typeof moveDealSchema>;

export const addDealPersonSchema = z
  .object({
    person_id: canonicalUuidSchema,
    is_primary: z.boolean().optional().default(false),
    role: z.string().trim().max(80).optional().nullable(),
  })
  .strict();

export type AddDealPersonInput = z.infer<typeof addDealPersonSchema>;

export const updateDealPersonSchema = z
  .object({
    is_primary: z.boolean().optional(),
    role: z.string().trim().max(80).optional().nullable(),
  })
  .strict();

export type UpdateDealPersonInput = z.infer<typeof updateDealPersonSchema>;

export const deleteDealSchema = z
  .object({
    expected_version: z.number().int().min(1),
  })
  .strict();
export type DeleteDealInput = z.infer<typeof deleteDealSchema>;

export const bulkDeleteDealsSchema = z
  .object({
    ids: z
      .array(canonicalUuidSchema)
      .min(1, 'At least one ID is required')
      .max(100, 'Cannot bulk delete more than 100 deals at once'),
  })
  .strict();
export type BulkDeleteDealsInput = z.infer<typeof bulkDeleteDealsSchema>;

export const dealSortFieldSchema = z.enum([
  'name',
  'amount',
  'currency',
  'expected_close_date',
  'closed_at',
  'stage_entered_at',
  'position',
  'created_at',
  'updated_at',
]);
export type DealSortField = z.infer<typeof dealSortFieldSchema>;

export const listDealsQuerySchema = z
  .object({
    limit: z.coerce.number().int().min(1).max(100).default(25),
    offset: z.coerce.number().int().min(0).default(0),
    search: z.string().trim().max(100).optional(),
    sort_by: dealSortFieldSchema.default('created_at'),
    sort_order: z.enum(['asc', 'desc']).default('desc'),
    filters: z.string().optional(),
    pipeline_id: canonicalUuidSchema.optional(),
    stage_id: canonicalUuidSchema.optional(),
    owner_id: canonicalUuidSchema.optional(),
    company_id: canonicalUuidSchema.optional(),
    expected_close_from: expectedCloseDateSchema.optional(),
    expected_close_to: expectedCloseDateSchema.optional(),
  })
  .strict()
  .superRefine((data, ctx) => {
    if (
      data.expected_close_from &&
      data.expected_close_to &&
      data.expected_close_from > data.expected_close_to
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['expected_close_to'],
        message: 'expected_close_to cannot be earlier than expected_close_from',
      });
    }
  });
export type ListDealsQueryInput = z.infer<typeof listDealsQuerySchema>;

export const dealContactSummarySchema = z.object({
  personId: canonicalUuidSchema,
  firstName: z.string(),
  lastName: z.string().nullable(),
  email: z.string().nullable(),
  isPrimary: z.boolean(),
  role: z.string().nullable(),
});
export type DealContactSummary = z.infer<typeof dealContactSummarySchema>;

export const dealOwnerSummarySchema = z.object({
  userId: canonicalUuidSchema,
  name: z.string(),
  email: z.string(),
});
export type DealOwnerSummary = z.infer<typeof dealOwnerSummarySchema>;

export const dealPipelineSummarySchema = z.object({
  id: canonicalUuidSchema,
  name: z.string(),
});
export type DealPipelineSummary = z.infer<typeof dealPipelineSummarySchema>;

export const dealStageSummarySchema = z.object({
  id: canonicalUuidSchema,
  name: z.string(),
  stageType: pipelineStageTypeSchema,
  probability: z.number().int().min(0).max(100),
  color: z.string(),
  position: z.number().int(),
});
export type DealStageSummary = z.infer<typeof dealStageSummarySchema>;

export const dealCompanySummarySchema = z.object({
  id: canonicalUuidSchema,
  name: z.string(),
  domain: z.string().nullable(),
});
export type DealCompanySummary = z.infer<typeof dealCompanySummarySchema>;

export const dealResponseSchema = z.object({
  id: canonicalUuidSchema,
  workspaceId: canonicalUuidSchema,
  pipelineId: canonicalUuidSchema,
  stageId: canonicalUuidSchema,
  name: z.string(),
  amount: z.string().nullable(),
  currency: isoCurrencySchema,
  expectedCloseDate: z.string().nullable(),
  closedAt: z.string().datetime().or(z.date()).nullable(),
  stageEnteredAt: z.string().datetime().or(z.date()),
  description: z.string().nullable(),
  lossReason: z.string().nullable(),
  position: z.number().int(),
  version: z.number().int().min(1),
  companyId: canonicalUuidSchema.nullable(),
  ownerId: canonicalUuidSchema.nullable(),
  createdBy: canonicalUuidSchema,
  createdAt: z.string().datetime().or(z.date()),
  updatedAt: z.string().datetime().or(z.date()),
  pipeline: dealPipelineSummarySchema.optional(),
  stage: dealStageSummarySchema.optional(),
  company: dealCompanySummarySchema.nullable().optional(),
  owner: dealOwnerSummarySchema.nullable().optional(),
  contacts: z.array(dealContactSummarySchema).optional(),
});
export type DealResponse = z.infer<typeof dealResponseSchema>;

export const dealStageHistoryResponseSchema = z.object({
  id: canonicalUuidSchema,
  workspaceId: canonicalUuidSchema,
  dealId: canonicalUuidSchema,
  previousPipelineId: canonicalUuidSchema.nullable(),
  newPipelineId: canonicalUuidSchema,
  previousStageId: canonicalUuidSchema.nullable(),
  newStageId: canonicalUuidSchema,
  previousStageType: pipelineStageTypeSchema.nullable().optional(),
  newStageType: pipelineStageTypeSchema.optional(),
  actorUserId: canonicalUuidSchema,
  changedAt: z.string().datetime().or(z.date()),
  reason: z.string().nullable(),
  metadata: z.record(z.unknown()).nullable(),
});
export type DealStageHistoryResponse = z.infer<typeof dealStageHistoryResponseSchema>;

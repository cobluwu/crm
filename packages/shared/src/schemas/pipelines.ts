import { z } from 'zod';
import { canonicalUuidSchema } from './uuid';
import { isoCurrencySchema } from './currency';

export const pipelineStageTypeSchema = z.enum(['open', 'won', 'lost']);
export type PipelineStageType = z.infer<typeof pipelineStageTypeSchema>;

export const stageColorSchema = z.enum([
  'gray',
  'blue',
  'indigo',
  'purple',
  'amber',
  'orange',
  'green',
  'red',
  'teal',
  'pink',
]);
export type StageColor = z.infer<typeof stageColorSchema>;

export const stageProbabilitySchema = z
  .number()
  .int('Probability must be a whole integer percentage')
  .min(0, 'Probability must be between 0 and 100')
  .max(100, 'Probability must be between 0 and 100');

function validateStageTypeProbability(
  data: { stage_type?: PipelineStageType; probability?: number },
  ctx: z.RefinementCtx,
): void {
  if (data.stage_type === 'won' && data.probability !== undefined && data.probability !== 100) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['probability'],
      message: 'Won stage probability must be 100',
    });
  }
  if (data.stage_type === 'lost' && data.probability !== undefined && data.probability !== 0) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['probability'],
      message: 'Lost stage probability must be 0',
    });
  }
}

export const createPipelineStageSchema = z
  .object({
    name: z
      .string()
      .trim()
      .min(1, 'Stage name is required')
      .max(100, 'Stage name cannot exceed 100 characters'),
    description: z.string().trim().max(500).optional().nullable(),
    color: stageColorSchema.default('gray'),
    stage_type: pipelineStageTypeSchema.default('open'),
    probability: stageProbabilitySchema.optional(),
    position: z.number().int().min(0).optional(),
  })
  .strict()
  .transform((data) => {
    // Default won -> 100, lost -> 0, open -> 0 when probability omitted
    const resolvedProb =
      data.probability !== undefined
        ? data.probability
        : data.stage_type === 'won'
          ? 100
          : 0;
    return { ...data, probability: resolvedProb };
  })
  .superRefine(validateStageTypeProbability);

export type CreatePipelineStageInput = z.infer<typeof createPipelineStageSchema>;

export const isoTimestampSchema = z
  .string()
  .datetime({ offset: true, message: 'Must be a valid ISO-8601 datetime with timezone' });

export const updatePipelineStageSchema = z
  .object({
    name: z
      .string()
      .trim()
      .min(1, 'Stage name is required')
      .max(100, 'Stage name cannot exceed 100 characters')
      .optional(),
    description: z.string().trim().max(500).optional().nullable(),
    color: stageColorSchema.optional(),
    stage_type: pipelineStageTypeSchema.optional(),
    probability: stageProbabilitySchema.optional(),
    expected_updated_at: isoTimestampSchema,
  })
  .strict()
  .superRefine(validateStageTypeProbability);

export type UpdatePipelineStageInput = z.infer<typeof updatePipelineStageSchema>;

export const reorderPipelineStagesSchema = z
  .object({
    ids: z
      .array(canonicalUuidSchema)
      .min(1, 'At least one stage ID is required')
      .max(100, 'Cannot reorder more than 100 stages at once')
      .refine((ids) => new Set(ids).size === ids.length, {
        message: 'Duplicate stage IDs are not allowed',
      }),
    expected_updated_at: isoTimestampSchema,
  })
  .strict();
export type ReorderPipelineStagesInput = z.infer<typeof reorderPipelineStagesSchema>;

export const deletePipelineStageSchema = z
  .object({
    reassign_to_stage_id: canonicalUuidSchema.optional(),
    expected_updated_at: isoTimestampSchema.optional(),
  })
  .strict();
export type DeletePipelineStageInput = z.infer<typeof deletePipelineStageSchema>;

export const createPipelineSchema = z
  .object({
    name: z
      .string()
      .trim()
      .min(1, 'Pipeline name is required')
      .max(120, 'Pipeline name cannot exceed 120 characters'),
    description: z.string().trim().max(500).optional().nullable(),
    is_default: z.boolean().optional().default(false),
    stages: z.array(createPipelineStageSchema).min(1).max(50).optional(),
  })
  .strict()
  .superRefine((data, ctx) => {
    if (!data.stages) return;
    const seen = new Set<string>();
    data.stages.forEach((stage, idx) => {
      const normalized = stage.name.toLowerCase();
      if (seen.has(normalized)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['stages', idx, 'name'],
          message: `Duplicate stage name "${stage.name}" within pipeline`,
        });
      }
      seen.add(normalized);
    });
  });
export type CreatePipelineInput = z.infer<typeof createPipelineSchema>;

export const updatePipelineSchema = z
  .object({
    name: z
      .string()
      .trim()
      .min(1, 'Pipeline name is required')
      .max(120, 'Pipeline name cannot exceed 120 characters')
      .optional(),
    description: z.string().trim().max(500).optional().nullable(),
    is_default: z.boolean().optional(),
    expected_updated_at: isoTimestampSchema,
  })
  .strict();
export type UpdatePipelineInput = z.infer<typeof updatePipelineSchema>;

export const setDefaultPipelineSchema = z
  .object({
    expected_updated_at: isoTimestampSchema.optional(),
  })
  .strict();
export type SetDefaultPipelineInput = z.infer<typeof setDefaultPipelineSchema>;

export const deletePipelineSchema = z
  .object({
    reassign_to_pipeline_id: canonicalUuidSchema.optional(),
    default_target_stage_id: canonicalUuidSchema.optional(),
    stage_mappings: z.record(canonicalUuidSchema, canonicalUuidSchema).optional(),
    new_default_pipeline_id: canonicalUuidSchema.optional(),
    expected_updated_at: isoTimestampSchema.optional(),
  })
  .strict();
export type DeletePipelineInput = z.infer<typeof deletePipelineSchema>;

export const archivePipelineResponseSchema = z.object({
  success: z.literal(true),
  id: canonicalUuidSchema,
  archivedAt: z.string().datetime().or(z.date()),
  movedDeals: z.number().int().min(0),
  newDefaultPipelineId: canonicalUuidSchema.optional(),
});
export type ArchivePipelineResponse = z.infer<typeof archivePipelineResponseSchema>;

export const archivePipelineStageResponseSchema = z.object({
  success: z.literal(true),
  id: canonicalUuidSchema,
  archivedAt: z.string().datetime().or(z.date()),
  movedDeals: z.number().int().min(0),
});
export type ArchivePipelineStageResponse = z.infer<typeof archivePipelineStageResponseSchema>;

export const pipelineMetricsQuerySchema = z.object({
  owner_id: canonicalUuidSchema.optional(),
  close_from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  close_to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  closed_from: z.string().datetime().optional(),
  closed_to: z.string().datetime().optional(),
});
export type PipelineMetricsQueryInput = z.infer<typeof pipelineMetricsQuerySchema>;

export const pipelineStageResponseSchema = z.object({
  id: canonicalUuidSchema,
  workspaceId: canonicalUuidSchema,
  pipelineId: canonicalUuidSchema,
  name: z.string(),
  description: z.string().nullable(),
  position: z.number().int(),
  color: z.string(),
  stageType: pipelineStageTypeSchema,
  probability: z.number().int().min(0).max(100),
  createdAt: z.string().datetime().or(z.date()),
  updatedAt: z.string().datetime().or(z.date()),
  deletedAt: z.string().datetime().or(z.date()).nullable().optional(),
});
export type PipelineStageResponse = z.infer<typeof pipelineStageResponseSchema>;

export const pipelineResponseSchema = z.object({
  id: canonicalUuidSchema,
  workspaceId: canonicalUuidSchema,
  name: z.string(),
  description: z.string().nullable(),
  isDefault: z.boolean(),
  createdBy: canonicalUuidSchema.nullable(),
  createdAt: z.string().datetime().or(z.date()),
  updatedAt: z.string().datetime().or(z.date()),
  stagesUpdatedAt: isoTimestampSchema.or(z.date()).optional(),
  stages: z.array(pipelineStageResponseSchema).optional(),
  dealCount: z.number().int().optional(),
});
export type PipelineResponse = z.infer<typeof pipelineResponseSchema>;

export const pipelineMetricsByCurrencySchema = z.object({
  currency: isoCurrencySchema,
  decimals: z.union([z.literal(0), z.literal(2), z.literal(3)]),
  wonRevenue: z.string(),
  openPipelineValue: z.string(),
  weightedPipelineValue: z.string(),
  expectedClosingValue: z.string(),
  expectedClosingWeightedValue: z.string(),
  lostDealValue: z.string(),
});
export type PipelineMetricsByCurrency = z.infer<typeof pipelineMetricsByCurrencySchema>;

export const pipelineMetricsResponseSchema = z.object({
  pipelineId: canonicalUuidSchema,
  totalDeals: z.number().int().min(0),
  openDeals: z.number().int().min(0),
  wonDeals: z.number().int().min(0),
  lostDeals: z.number().int().min(0),
  closedWinRate: z.number().nullable(),
  overallConversionRate: z.number().nullable(),
  byCurrency: z.array(pipelineMetricsByCurrencySchema),
});
export type PipelineMetricsResponse = z.infer<typeof pipelineMetricsResponseSchema>;

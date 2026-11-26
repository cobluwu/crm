import { z } from 'zod';
import { canonicalUuidSchema } from './uuid';
import { filterItemSchema, listFilterOpSchema, ListFilterOp } from './query';
import { dealSortFieldSchema } from './deals';

export const savedViewObjectTypeSchema = z.enum(['person', 'company', 'deal']);
export type SavedViewObjectType = z.infer<typeof savedViewObjectTypeSchema>;

export const savedViewVisibilitySchema = z.enum(['personal', 'workspace']);
export type SavedViewVisibility = z.infer<typeof savedViewVisibilitySchema>;

export const savedViewNameSchema = z
  .string()
  .trim()
  .min(1, 'View name is required')
  .max(80, 'View name cannot exceed 80 characters');

export const savedViewSortOrderSchema = z.enum(['asc', 'desc']);
export type SavedViewSortOrder = z.infer<typeof savedViewSortOrderSchema>;

export const dealViewModeSchema = z.enum(['board', 'table']);
export type DealViewMode = z.infer<typeof dealViewModeSchema>;

export const SAVED_VIEW_MAX_FILTERS = 25;
export const SAVED_VIEW_CUSTOM_FIELD_KEY_REGEX = /^[a-z][a-z0-9_]{0,49}$/;
const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const DATE_ONLY_REGEX = /^\d{4}-\d{2}-\d{2}$/;
const ISO_DATE_REGEX =
  /^\d{4}-\d{2}-\d{2}(?:T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,9})?)?(?:Z|[+-]\d{2}:?\d{2})?)?$/;

export const PERSON_CORE_FIELD_TYPES = {
  id: 'uuid',
  first_name: 'string',
  last_name: 'string',
  email: 'string',
  phone: 'string',
  job_title: 'string',
  city: 'string',
  company_id: 'uuid',
  created_at: 'date',
  updated_at: 'date',
} as const;

export const COMPANY_CORE_FIELD_TYPES = {
  id: 'uuid',
  name: 'string',
  domain: 'string',
  industry: 'string',
  employees: 'number',
  city: 'string',
  country: 'string',
  created_at: 'date',
  updated_at: 'date',
} as const;

export const DEAL_CORE_FIELD_TYPES = {
  id: 'uuid',
  pipeline_id: 'uuid',
  stage_id: 'uuid',
  name: 'string',
  amount: 'decimal',
  currency: 'string',
  expected_close_date: 'date_only',
  closed_at: 'date',
  stage_entered_at: 'date',
  position: 'number',
  company_id: 'uuid',
  owner_id: 'uuid',
  created_by: 'uuid',
  created_at: 'date',
  updated_at: 'date',
} as const;

type CoreFieldKind = 'uuid' | 'string' | 'number' | 'decimal' | 'date' | 'date_only';

const ALLOWED_OPS_BY_KIND: Record<CoreFieldKind, readonly ListFilterOp[]> = {
  uuid: ['eq', 'neq', 'in', 'is_empty', 'is_not_empty'],
  string: ['eq', 'neq', 'contains', 'in', 'is_empty', 'is_not_empty'],
  number: ['eq', 'neq', 'gt', 'lt', 'in', 'is_empty', 'is_not_empty'],
  decimal: ['eq', 'neq', 'gt', 'lt', 'in', 'is_empty', 'is_not_empty'],
  date: ['eq', 'neq', 'gt', 'lt', 'is_empty', 'is_not_empty'],
  date_only: ['eq', 'neq', 'gt', 'lt', 'is_empty', 'is_not_empty'],
};

function isValidScalarForKind(kind: CoreFieldKind, value: unknown): boolean {
  if (kind === 'uuid') {
    return typeof value === 'string' && UUID_REGEX.test(value);
  }
  if (kind === 'string') {
    return typeof value === 'string';
  }
  if (kind === 'number') {
    if (typeof value === 'boolean' || value === null || value === undefined || Array.isArray(value)) {
      return false;
    }
    const n = Number(value);
    return Number.isFinite(n);
  }
  if (kind === 'decimal') {
    if (typeof value === 'number') {
      return Number.isFinite(value) && !/[eE]/.test(value.toString());
    }
    return typeof value === 'string' && /^-?\d+(?:\.\d+)?$/.test(value.trim());
  }
  if (kind === 'date_only') {
    return typeof value === 'string' && DATE_ONLY_REGEX.test(value.trim());
  }
  return typeof value === 'string' && ISO_DATE_REGEX.test(value.trim()) && !Number.isNaN(Date.parse(value.trim()));
}

function validateSavedViewFilter(
  filter: z.infer<typeof filterItemSchema>,
  coreFields: Record<string, CoreFieldKind>,
  allowCustomFields: boolean,
): string | null {
  const opCheck = listFilterOpSchema.safeParse(filter.op);
  if (!opCheck.success) {
    return `Unsupported filter operator "${String(filter.op)}"`;
  }

  const kind = coreFields[filter.field];
  if (!kind) {
    if (!allowCustomFields) {
      return `Unsupported filter field "${filter.field}"`;
    }
    if (!SAVED_VIEW_CUSTOM_FIELD_KEY_REGEX.test(filter.field)) {
      return `Invalid filter field key "${filter.field}"`;
    }
    if (filter.op === 'in') {
      if (!Array.isArray(filter.value) || filter.value.length === 0 || filter.value.length > 100) {
        return `Filter "${filter.field}" with operator "in" requires a non-empty array of at most 100 values`;
      }
    }
    return null;
  }

  const allowedOps = ALLOWED_OPS_BY_KIND[kind];
  if (!allowedOps.includes(filter.op)) {
    return `Operator "${filter.op}" is not supported for field "${filter.field}"`;
  }

  if (filter.op === 'is_empty' || filter.op === 'is_not_empty') {
    return null;
  }

  if (filter.op === 'in') {
    if (!Array.isArray(filter.value) || filter.value.length === 0 || filter.value.length > 100) {
      return `Filter "${filter.field}" with operator "in" requires a non-empty array of at most 100 values`;
    }
    for (const item of filter.value) {
      if (!isValidScalarForKind(kind, item)) {
        return `Invalid value in "in" filter for "${filter.field}"`;
      }
    }
    return null;
  }

  if (!isValidScalarForKind(kind, filter.value)) {
    return `Invalid value for "${filter.field}" (${kind})`;
  }

  return null;
}

const strictFilterItemSchema = filterItemSchema.strict();

const columnVisibilitySchema = z.record(
  z.string().trim().min(1).max(64),
  z.boolean(),
);

export const personSavedViewConfigSchema = z
  .object({
    v: z.literal(1),
    search: z.string().trim().max(100).optional(),
    sort_by: z
      .string()
      .trim()
      .min(1)
      .max(50)
      .default('created_at')
      .refine(
        (val) =>
          val in PERSON_CORE_FIELD_TYPES ||
          SAVED_VIEW_CUSTOM_FIELD_KEY_REGEX.test(val),
        'Invalid sort_by field for person view',
      ),
    sort_order: savedViewSortOrderSchema.default('desc'),
    filters: z
      .array(strictFilterItemSchema)
      .max(SAVED_VIEW_MAX_FILTERS, `At most ${SAVED_VIEW_MAX_FILTERS} filters are allowed`)
      .default([]),
    column_visibility: columnVisibilitySchema.optional(),
  })
  .strict()
  .superRefine((cfg, ctx) => {
    cfg.filters.forEach((f, idx) => {
      const err = validateSavedViewFilter(f, PERSON_CORE_FIELD_TYPES, true);
      if (err) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['filters', idx],
          message: err,
        });
      }
    });
  });

export type PersonSavedViewConfig = z.infer<typeof personSavedViewConfigSchema>;

export const companySavedViewConfigSchema = z
  .object({
    v: z.literal(1),
    search: z.string().trim().max(100).optional(),
    sort_by: z
      .string()
      .trim()
      .min(1)
      .max(50)
      .default('created_at')
      .refine(
        (val) =>
          val in COMPANY_CORE_FIELD_TYPES ||
          SAVED_VIEW_CUSTOM_FIELD_KEY_REGEX.test(val),
        'Invalid sort_by field for company view',
      ),
    sort_order: savedViewSortOrderSchema.default('desc'),
    filters: z
      .array(strictFilterItemSchema)
      .max(SAVED_VIEW_MAX_FILTERS, `At most ${SAVED_VIEW_MAX_FILTERS} filters are allowed`)
      .default([]),
    column_visibility: columnVisibilitySchema.optional(),
  })
  .strict()
  .superRefine((cfg, ctx) => {
    cfg.filters.forEach((f, idx) => {
      const err = validateSavedViewFilter(f, COMPANY_CORE_FIELD_TYPES, true);
      if (err) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['filters', idx],
          message: err,
        });
      }
    });
  });

export type CompanySavedViewConfig = z.infer<typeof companySavedViewConfigSchema>;

export const dealSavedViewConfigSchema = z
  .object({
    v: z.literal(1),
    view_mode: dealViewModeSchema.default('board'),
    pipeline_id: canonicalUuidSchema.optional().nullable(),
    search: z.string().trim().max(100).optional(),
    sort_by: dealSortFieldSchema.default('created_at'),
    sort_order: savedViewSortOrderSchema.default('desc'),
    filters: z
      .array(strictFilterItemSchema)
      .max(SAVED_VIEW_MAX_FILTERS, `At most ${SAVED_VIEW_MAX_FILTERS} filters are allowed`)
      .default([]),
    column_visibility: columnVisibilitySchema.optional(),
  })
  .strict()
  .superRefine((cfg, ctx) => {
    cfg.filters.forEach((f, idx) => {
      const err = validateSavedViewFilter(f, DEAL_CORE_FIELD_TYPES, false);
      if (err) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['filters', idx],
          message: err,
        });
      }
    });
  });

export type DealSavedViewConfig = z.infer<typeof dealSavedViewConfigSchema>;

export const savedViewConfigSchema = z.union([
  dealSavedViewConfigSchema,
  personSavedViewConfigSchema,
  companySavedViewConfigSchema,
]);
export type SavedViewConfig =
  | PersonSavedViewConfig
  | CompanySavedViewConfig
  | DealSavedViewConfig;

export const createSavedViewSchema = z.discriminatedUnion('object_type', [
  z
    .object({
      object_type: z.literal('person'),
      name: savedViewNameSchema,
      visibility: savedViewVisibilitySchema.default('personal'),
      config: personSavedViewConfigSchema,
    })
    .strict(),
  z
    .object({
      object_type: z.literal('company'),
      name: savedViewNameSchema,
      visibility: savedViewVisibilitySchema.default('personal'),
      config: companySavedViewConfigSchema,
    })
    .strict(),
  z
    .object({
      object_type: z.literal('deal'),
      name: savedViewNameSchema,
      visibility: savedViewVisibilitySchema.default('personal'),
      config: dealSavedViewConfigSchema,
    })
    .strict(),
]);

export type CreateSavedViewInput = z.infer<typeof createSavedViewSchema>;

export const updateSavedViewSchema = z
  .object({
    name: savedViewNameSchema.optional(),
    visibility: savedViewVisibilitySchema.optional(),
    config: z.record(z.unknown()).optional(),
    expected_version: z.number().int().min(1),
  })
  .strict();

export type UpdateSavedViewInput = z.infer<typeof updateSavedViewSchema>;

export const deleteSavedViewSchema = z
  .object({
    expected_version: z.number().int().min(1),
  })
  .strict();

export type DeleteSavedViewInput = z.infer<typeof deleteSavedViewSchema>;

export const listSavedViewsQuerySchema = z
  .object({
    object_type: savedViewObjectTypeSchema,
  })
  .strict();

export type ListSavedViewsQuery = z.infer<typeof listSavedViewsQuerySchema>;

export const savedViewResponseSchema = z.object({
  id: canonicalUuidSchema,
  workspaceId: canonicalUuidSchema,
  objectType: savedViewObjectTypeSchema,
  name: z.string(),
  visibility: savedViewVisibilitySchema,
  config: z.record(z.unknown()),
  ownerUserId: canonicalUuidSchema.nullable(),
  creatorDisplayName: z.string().nullable(),
  version: z.number().int().min(1),
  createdAt: z.string().datetime().or(z.date()),
  updatedAt: z.string().datetime().or(z.date()),
});

export type SavedViewResponse = z.infer<typeof savedViewResponseSchema>;

export function parseSavedViewConfigForObject(
  objectType: SavedViewObjectType,
  rawConfig: unknown,
) {
  if (objectType === 'person') {
    return personSavedViewConfigSchema.safeParse(rawConfig);
  }
  if (objectType === 'company') {
    return companySavedViewConfigSchema.safeParse(rawConfig);
  }
  return dealSavedViewConfigSchema.safeParse(rawConfig);
}

import { z } from 'zod';

export const fieldObjectTypeSchema = z.enum(['company', 'person']);
export type FieldObjectType = z.infer<typeof fieldObjectTypeSchema>;

export const fieldTypeSchema = z.enum([
  'text',
  'number',
  'boolean',
  'date',
  'select',
  'multi_select',
  'url',
  'email',
  'phone',
  'currency',
]);
export type FieldType = z.infer<typeof fieldTypeSchema>;

export const currencyValueSchema = z.object({
  amount: z.number().finite(),
  currency: z.string().length(3).regex(/^[A-Z]{3}$/, 'Must be a 3-letter ISO currency code'),
});
export type CurrencyValue = z.infer<typeof currencyValueSchema>;

export const createFieldDefinitionSchema = z.object({
  object: fieldObjectTypeSchema,
  key: z
    .string()
    .trim()
    .regex(
      /^[a-z][a-z0-9_]{1,49}$/,
      'Key must start with a lowercase letter, contain only lowercase letters, digits, and underscores, and be 2-50 characters long',
    ),
  label: z
    .string()
    .trim()
    .min(1, 'Label is required')
    .max(100, 'Label cannot exceed 100 characters'),
  type: fieldTypeSchema,
  options: z
    .array(z.string().trim().min(1, 'Option cannot be empty').max(100, 'Option cannot exceed 100 characters'))
    .max(100, 'Cannot exceed 100 options')
    .optional()
    .nullable(),
  position: z.number().int().min(0).optional(),
}).refine(
  (data) => {
    if (data.type === 'select' || data.type === 'multi_select') {
      return Array.isArray(data.options) && data.options.length > 0;
    }
    return true;
  },
  {
    message: 'Options array is required for select and multi_select field types',
    path: ['options'],
  },
);
export type CreateFieldDefinitionInput = z.infer<typeof createFieldDefinitionSchema>;

export const updateFieldDefinitionSchema = z.object({
  label: z
    .string()
    .trim()
    .min(1, 'Label is required')
    .max(100, 'Label cannot exceed 100 characters')
    .optional(),
  type: fieldTypeSchema.optional(),
  options: z
    .array(z.string().trim().min(1, 'Option cannot be empty').max(100, 'Option cannot exceed 100 characters'))
    .max(100, 'Cannot exceed 100 options')
    .optional()
    .nullable(),
  position: z.number().int().min(0).optional(),
});
export type UpdateFieldDefinitionInput = z.infer<typeof updateFieldDefinitionSchema>;

export const reorderFieldDefinitionsSchema = z.object({
  object: fieldObjectTypeSchema,
  ids: z
    .array(z.string().uuid())
    .min(1, 'At least one ID is required')
    .max(100, 'Cannot reorder more than 100 fields at once'),
});
export type ReorderFieldDefinitionsInput = z.infer<typeof reorderFieldDefinitionsSchema>;

export const fieldDefinitionResponseSchema = z.object({
  id: z.string().uuid(),
  workspaceId: z.string().uuid(),
  object: fieldObjectTypeSchema,
  key: z.string(),
  label: z.string(),
  type: fieldTypeSchema,
  options: z.array(z.string()).nullable().optional(),
  position: z.number().int(),
  createdAt: z.string().datetime().or(z.date()),
  archivedAt: z.string().datetime().or(z.date()).nullable().optional(),
});
export type FieldDefinitionResponse = z.infer<typeof fieldDefinitionResponseSchema>;

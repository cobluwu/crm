import { z } from 'zod';

export const listFilterOpSchema = z.enum([
  'eq',
  'neq',
  'contains',
  'gt',
  'lt',
  'in',
  'is_empty',
  'is_not_empty',
]);
export type ListFilterOp = z.infer<typeof listFilterOpSchema>;

export const filterItemSchema = z.object({
  field: z.string().trim().min(1).max(50),
  op: listFilterOpSchema,
  value: z.any().optional(),
});
export type FilterItem = z.infer<typeof filterItemSchema>;

export const listQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(25),
  offset: z.coerce.number().int().min(0).default(0),
  search: z.string().trim().max(100).optional(),
  sort_by: z.string().trim().max(50).default('created_at'),
  sort_order: z.enum(['asc', 'desc']).default('desc'),
  filters: z.string().optional(), // JSON-serialized FilterItem[]
});
export type ListQueryInput = z.infer<typeof listQuerySchema>;

export interface PaginatedResponse<T> {
  data: T[];
  total: number;
  limit: number;
  offset: number;
}

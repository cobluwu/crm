import { z } from 'zod';

export const createCompanySchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, 'Company name is required')
    .max(200, 'Company name cannot exceed 200 characters'),
  domain: z
    .string()
    .trim()
    .toLowerCase()
    .max(255, 'Domain cannot exceed 255 characters')
    .optional()
    .nullable(),
  industry: z.string().trim().max(100).optional().nullable(),
  employees: z.number().int().min(0).optional().nullable(),
  city: z.string().trim().max(100).optional().nullable(),
  country: z.string().trim().max(100).optional().nullable(),
  custom_fields: z.record(z.unknown()).default({}),
});
export type CreateCompanyInput = z.infer<typeof createCompanySchema>;

export const updateCompanySchema = createCompanySchema.partial();
export type UpdateCompanyInput = z.infer<typeof updateCompanySchema>;

export const bulkDeleteSchema = z.object({
  ids: z
    .array(z.string().uuid())
    .min(1, 'At least one ID is required')
    .max(100, 'Cannot bulk delete more than 100 records at once'),
});
export type BulkDeleteInput = z.infer<typeof bulkDeleteSchema>;

export const bulkDeleteResponseSchema = z.object({
  deleted: z.number().int().min(0),
});
export type BulkDeleteResponse = z.infer<typeof bulkDeleteResponseSchema>;

export const companyResponseSchema = z.object({
  id: z.string().uuid(),
  workspaceId: z.string().uuid(),
  name: z.string(),
  domain: z.string().nullable(),
  industry: z.string().nullable(),
  employees: z.number().nullable(),
  city: z.string().nullable(),
  country: z.string().nullable(),
  customFields: z.record(z.unknown()),
  createdBy: z.string().uuid(),
  createdAt: z.string().datetime().or(z.date()),
  updatedAt: z.string().datetime().or(z.date()),
  peopleCount: z.number().int().optional(),
});
export type CompanyResponse = z.infer<typeof companyResponseSchema>;

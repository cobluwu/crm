import { z } from 'zod';

export const createPersonSchema = z.object({
  first_name: z
    .string()
    .trim()
    .min(1, 'First name is required')
    .max(100, 'First name cannot exceed 100 characters'),
  last_name: z.string().trim().max(100).optional().nullable(),
  email: z
    .string()
    .trim()
    .toLowerCase()
    .email('Invalid email address')
    .max(255, 'Email cannot exceed 255 characters')
    .optional()
    .nullable(),
  phone: z.string().trim().max(50, 'Phone cannot exceed 50 characters').optional().nullable(),
  job_title: z.string().trim().max(100).optional().nullable(),
  city: z.string().trim().max(100).optional().nullable(),
  company_id: z.string().uuid('Invalid company ID format').optional().nullable(),
  custom_fields: z.record(z.unknown()).default({}),
});
export type CreatePersonInput = z.infer<typeof createPersonSchema>;

export const updatePersonSchema = createPersonSchema.partial();
export type UpdatePersonInput = z.infer<typeof updatePersonSchema>;

export const personCompanySummarySchema = z.object({
  id: z.string().uuid(),
  name: z.string(),
  domain: z.string().nullable(),
});
export type PersonCompanySummary = z.infer<typeof personCompanySummarySchema>;

export const personResponseSchema = z.object({
  id: z.string().uuid(),
  workspaceId: z.string().uuid(),
  firstName: z.string(),
  lastName: z.string().nullable(),
  email: z.string().nullable(),
  phone: z.string().nullable(),
  jobTitle: z.string().nullable(),
  city: z.string().nullable(),
  companyId: z.string().uuid().nullable(),
  company: personCompanySummarySchema.nullable().optional(),
  customFields: z.record(z.unknown()),
  createdBy: z.string().uuid(),
  createdAt: z.string().datetime().or(z.date()),
  updatedAt: z.string().datetime().or(z.date()),
});
export type PersonResponse = z.infer<typeof personResponseSchema>;

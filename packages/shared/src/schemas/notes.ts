import { z } from 'zod';
import { canonicalUuidSchema } from './uuid';

function countTargetIds(data: {
  deal_id?: string | undefined;
  person_id?: string | undefined;
  company_id?: string | undefined;
}): number {
  return (
    (data.deal_id ? 1 : 0) +
    (data.person_id ? 1 : 0) +
    (data.company_id ? 1 : 0)
  );
}

export const noteBodySchema = z
  .string()
  .trim()
  .min(1, 'Note body is required')
  .max(10000, 'Note body cannot exceed 10,000 characters');

export const createNoteSchema = z
  .object({
    deal_id: canonicalUuidSchema.optional(),
    person_id: canonicalUuidSchema.optional(),
    company_id: canonicalUuidSchema.optional(),
    body: noteBodySchema,
  })
  .strict()
  .superRefine((data, ctx) => {
    if (countTargetIds(data) !== 1) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['deal_id'],
        message: 'Exactly one of deal_id, person_id, or company_id must be provided',
      });
    }
  });

export type CreateNoteInput = z.infer<typeof createNoteSchema>;

export const updateNoteSchema = z
  .object({
    body: noteBodySchema,
  })
  .strict();

export type UpdateNoteInput = z.infer<typeof updateNoteSchema>;

export const listNotesQuerySchema = z
  .object({
    deal_id: canonicalUuidSchema.optional(),
    person_id: canonicalUuidSchema.optional(),
    company_id: canonicalUuidSchema.optional(),
    limit: z.coerce.number().int().min(1).max(100).default(25),
    offset: z.coerce.number().int().min(0).default(0),
  })
  .strict()
  .superRefine((data, ctx) => {
    if (countTargetIds(data) !== 1) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['deal_id'],
        message: 'Exactly one of deal_id, person_id, or company_id must be provided',
      });
    }
  });

export type ListNotesQuery = z.infer<typeof listNotesQuerySchema>;

export const noteResponseSchema = z.object({
  id: canonicalUuidSchema,
  workspaceId: canonicalUuidSchema,
  dealId: canonicalUuidSchema.nullable(),
  personId: canonicalUuidSchema.nullable(),
  companyId: canonicalUuidSchema.nullable(),
  body: z.string(),
  createdBy: canonicalUuidSchema.nullable(),
  creatorDisplayName: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
});

export type NoteResponse = z.infer<typeof noteResponseSchema>;

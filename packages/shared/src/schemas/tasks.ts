import { z } from 'zod';
import { canonicalUuidSchema } from './uuid';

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

export const taskStatusSchema = z.enum(['open', 'completed']);
export type TaskStatusValue = z.infer<typeof taskStatusSchema>;

export const taskPrioritySchema = z.enum(['low', 'medium', 'high', 'urgent']);
export type TaskPriorityValue = z.infer<typeof taskPrioritySchema>;

export const taskDueDateSchema = z
  .string()
  .trim()
  .refine(isValidCalendarDate, 'Due date must be a valid YYYY-MM-DD calendar date');

export const taskDueAtSchema = z
  .string()
  .datetime({ offset: true, message: 'due_at must be a valid ISO-8601 UTC timestamp' });

export const taskTitleSchema = z
  .string()
  .trim()
  .min(1, 'Task title is required')
  .max(200, 'Task title cannot exceed 200 characters');

export const createTaskSchema = z
  .object({
    title: taskTitleSchema,
    description: z.string().trim().max(5000).optional().nullable(),
    priority: taskPrioritySchema.default('medium'),
    due_date: taskDueDateSchema.optional().nullable(),
    due_at: taskDueAtSchema.optional().nullable(),
    assignee_id: canonicalUuidSchema.optional().nullable(),
    deal_id: canonicalUuidSchema.optional().nullable(),
    person_id: canonicalUuidSchema.optional().nullable(),
    company_id: canonicalUuidSchema.optional().nullable(),
  })
  .strict()
  .superRefine((data, ctx) => {
    if (data.due_at && !data.due_date) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['due_date'],
        message: 'due_date is required when due_at is specified',
      });
    }
  });

export type CreateTaskInput = z.infer<typeof createTaskSchema>;

export const updateTaskSchema = z
  .object({
    title: taskTitleSchema.optional(),
    description: z.string().trim().max(5000).optional().nullable(),
    priority: taskPrioritySchema.optional(),
    due_date: taskDueDateSchema.optional().nullable(),
    due_at: taskDueAtSchema.optional().nullable(),
    assignee_id: canonicalUuidSchema.optional().nullable(),
    deal_id: canonicalUuidSchema.optional().nullable(),
    person_id: canonicalUuidSchema.optional().nullable(),
    company_id: canonicalUuidSchema.optional().nullable(),
    expected_version: z.number().int().min(1),
  })
  .strict()
  .superRefine((data, ctx) => {
    if (data.due_at && data.due_date === null) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['due_date'],
        message: 'due_date cannot be cleared while due_at is specified',
      });
    }
  });

export type UpdateTaskInput = z.infer<typeof updateTaskSchema>;

export const taskVersionActionSchema = z
  .object({
    expected_version: z.number().int().min(1),
  })
  .strict();

export type TaskVersionActionInput = z.infer<typeof taskVersionActionSchema>;

const booleanQueryFlag = z
  .union([z.boolean(), z.enum(['true', 'false'])])
  .transform((val) => val === true || val === 'true');

export const listTasksQuerySchema = z
  .object({
    deal_id: canonicalUuidSchema.optional(),
    person_id: canonicalUuidSchema.optional(),
    company_id: canonicalUuidSchema.optional(),
    assignee_id: canonicalUuidSchema.optional(),
    status: taskStatusSchema.optional(),
    priority: taskPrioritySchema.optional(),
    overdue: booleanQueryFlag.optional(),
    include_archived_parents: booleanQueryFlag.default(false),
    limit: z.coerce.number().int().min(1).max(100).default(25),
    offset: z.coerce.number().int().min(0).default(0),
  })
  .strict();

export type ListTasksQuery = z.infer<typeof listTasksQuerySchema>;

export const taskLinkedEntitySchema = z.object({
  id: canonicalUuidSchema,
  name: z.string(),
});

export const taskArchivedLinksSchema = z.object({
  deal: z.boolean().optional(),
  person: z.boolean().optional(),
  company: z.boolean().optional(),
});

export const taskResponseSchema = z.object({
  id: canonicalUuidSchema,
  workspaceId: canonicalUuidSchema,
  title: z.string(),
  description: z.string().nullable(),
  status: taskStatusSchema,
  priority: taskPrioritySchema,
  dueDate: z.string().nullable(),
  dueAt: z.string().nullable(),
  completedAt: z.string().nullable(),
  completedBy: canonicalUuidSchema.nullable(),
  completedByDisplayName: z.string().nullable(),
  assigneeId: canonicalUuidSchema.nullable(),
  dealId: canonicalUuidSchema.nullable(),
  personId: canonicalUuidSchema.nullable(),
  companyId: canonicalUuidSchema.nullable(),
  version: z.number().int().min(1),
  createdBy: canonicalUuidSchema.nullable(),
  creatorDisplayName: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
  deal: taskLinkedEntitySchema.nullable().optional(),
  person: taskLinkedEntitySchema.nullable().optional(),
  company: taskLinkedEntitySchema.nullable().optional(),
  archivedLinks: taskArchivedLinksSchema.optional(),
});

export type TaskResponse = z.infer<typeof taskResponseSchema>;

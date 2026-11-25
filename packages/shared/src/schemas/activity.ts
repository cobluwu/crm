import { z } from 'zod';
import { canonicalUuidSchema } from './uuid';

export const activityEntityTypeSchema = z.enum(['deal', 'person', 'company']);
export type ActivityEntityType = z.infer<typeof activityEntityTypeSchema>;

export const activityFilterSchema = z.enum(['all', 'stage', 'notes_tasks']);
export type ActivityFilter = z.infer<typeof activityFilterSchema>;

export const activitySourceSchema = z.enum(['activity_event', 'stage_history']);
export type ActivitySource = z.infer<typeof activitySourceSchema>;

export const activityEventTypeSchema = z.enum([
  'note_created',
  'task_created',
  'task_completed',
  'task_reopened',
  'deal_updated',
]);
export type ActivityEventTypeValue = z.infer<typeof activityEventTypeSchema>;

export const activityCursorSchema = z
  .object({
    v: z.literal(1),
    occurredAt: z.string().datetime({ offset: true }),
    source: activitySourceSchema,
    id: canonicalUuidSchema,
  })
  .strict();

export type ActivityCursor = z.infer<typeof activityCursorSchema>;

export const listActivityQuerySchema = z
  .object({
    entity_type: activityEntityTypeSchema,
    entity_id: canonicalUuidSchema,
    filter: activityFilterSchema.default('all'),
    limit: z.coerce.number().int().min(1).max(100).default(25),
    cursor: z.string().trim().min(1).max(1024).optional(),
  })
  .strict();

export type ListActivityQuery = z.infer<typeof listActivityQuerySchema>;

export const activityTimelineItemSchema = z.object({
  id: canonicalUuidSchema,
  source: activitySourceSchema,
  eventType: z.string(),
  actorUserId: canonicalUuidSchema.nullable(),
  actorDisplayName: z.string().nullable(),
  occurredAt: z.string(),
  dealId: canonicalUuidSchema.nullable(),
  personId: canonicalUuidSchema.nullable(),
  companyId: canonicalUuidSchema.nullable(),
  noteId: canonicalUuidSchema.nullable(),
  taskId: canonicalUuidSchema.nullable(),
  metadata: z.record(z.unknown()).nullable(),
});

export type ActivityTimelineItem = z.infer<typeof activityTimelineItemSchema>;

export const activityTimelinePageSchema = z.object({
  data: z.array(activityTimelineItemSchema),
  nextCursor: z.string().nullable(),
  hasMore: z.boolean(),
});

export type ActivityTimelinePage = z.infer<typeof activityTimelinePageSchema>;

import {
  Injectable,
  NotFoundException,
  BadRequestException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { withWorkspace } from '../../prisma/context';
import {
  activityCursorSchema,
  ActivityCursor,
  ActivitySource,
  ActivityTimelineItem,
  ActivityTimelinePage,
  ListActivityQuery,
} from '@crm/shared';

interface RawTimelineRow {
  id: string;
  source: ActivitySource;
  event_type: string;
  actor_user_id: string | null;
  actor_display_name: string | null;
  occurred_at: Date;
  deal_id: string | null;
  person_id: string | null;
  company_id: string | null;
  note_id: string | null;
  task_id: string | null;
  metadata: unknown;
}

function decodeCursorOrThrow(rawCursor: string): ActivityCursor {
  try {
    const json = Buffer.from(rawCursor, 'base64url').toString('utf8');
    const parsed: unknown = JSON.parse(json);
    const result = activityCursorSchema.safeParse(parsed);
    if (!result.success) {
      throw new Error('Invalid cursor shape');
    }
    return result.data;
  } catch {
    throw new BadRequestException({
      message: 'Invalid activity pagination cursor',
      details: { reason: 'INVALID_CURSOR' },
    });
  }
}

function encodeCursor(item: ActivityTimelineItem): string {
  const payload: ActivityCursor = {
    v: 1,
    occurredAt: item.occurredAt,
    source: item.source,
    id: item.id,
  };
  return Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
}

function toTimelineItem(row: RawTimelineRow): ActivityTimelineItem {
  const metadata =
    row.metadata && typeof row.metadata === 'object' && !Array.isArray(row.metadata)
      ? (row.metadata as Record<string, unknown>)
      : null;

  return {
    id: row.id,
    source: row.source,
    eventType: row.event_type,
    actorUserId: row.actor_user_id,
    actorDisplayName: row.actor_display_name,
    occurredAt: row.occurred_at.toISOString(),
    dealId: row.deal_id,
    personId: row.person_id,
    companyId: row.company_id,
    noteId: row.note_id,
    taskId: row.task_id,
    metadata,
  };
}

@Injectable()
export class ActivityService {
  constructor(private readonly prisma: PrismaService) {}

  private async assertActiveEntity(
    tx: Prisma.TransactionClient,
    workspaceId: string,
    entityType: ListActivityQuery['entity_type'],
    entityId: string,
  ): Promise<void> {
    if (entityType === 'deal') {
      const deal = await tx.deal.findFirst({
        where: { id: entityId, workspaceId, deletedAt: null },
        select: { id: true },
      });
      if (!deal) throw new NotFoundException('Deal not found');
      return;
    }

    if (entityType === 'person') {
      const person = await tx.person.findFirst({
        where: { id: entityId, workspaceId, deletedAt: null },
        select: { id: true },
      });
      if (!person) throw new NotFoundException('Person not found');
      return;
    }

    const company = await tx.company.findFirst({
      where: { id: entityId, workspaceId, deletedAt: null },
      select: { id: true },
    });
    if (!company) throw new NotFoundException('Company not found');
  }

  async list(
    userId: string,
    workspaceId: string,
    query: ListActivityQuery,
  ): Promise<ActivityTimelinePage> {
    if (query.entity_type !== 'deal' && query.filter === 'stage') {
      throw new BadRequestException(
        'filter=stage is only supported for deal timelines',
      );
    }

    const cursor = query.cursor ? decodeCursorOrThrow(query.cursor) : null;
    const cursorOccurredAt = cursor ? new Date(cursor.occurredAt) : null;
    const cursorSource = cursor ? cursor.source : null;
    const cursorId = cursor ? cursor.id : null;
    const fetchLimit = query.limit + 1;

    return withWorkspace(this.prisma, { userId, workspaceId }, async (tx) => {
      await this.assertActiveEntity(
        tx,
        workspaceId,
        query.entity_type,
        query.entity_id,
      );

      let rows: RawTimelineRow[];

      if (query.entity_type === 'deal' && query.filter === 'all') {
        rows = await tx.$queryRaw<RawTimelineRow[]>(Prisma.sql`
          SELECT * FROM (
            SELECT
              ae.id,
              'activity_event'::text AS source,
              ae.event_type::text AS event_type,
              ae.actor_user_id,
              ae.actor_display_name,
              ae.occurred_at,
              ae.deal_id,
              ae.person_id,
              ae.company_id,
              ae.note_id,
              ae.task_id,
              ae.metadata
            FROM activity_events ae
            WHERE ae.workspace_id = ${workspaceId}::uuid
              AND ae.deal_id = ${query.entity_id}::uuid
              AND (
                ${cursorOccurredAt}::timestamptz IS NULL
                OR (ae.occurred_at, 'activity_event'::text, ae.id)
                   < (${cursorOccurredAt}::timestamptz, ${cursorSource}::text, ${cursorId}::uuid)
              )

            UNION ALL

            SELECT
              dsh.id,
              'stage_history'::text AS source,
              COALESCE(dsh.reason, 'deal_moved') AS event_type,
              dsh.actor_user_id,
              u.name AS actor_display_name,
              dsh.changed_at AS occurred_at,
              dsh.deal_id,
              NULL::uuid AS person_id,
              NULL::uuid AS company_id,
              NULL::uuid AS note_id,
              NULL::uuid AS task_id,
              dsh.metadata
            FROM deal_stage_history dsh
            LEFT JOIN users u ON u.id = dsh.actor_user_id
            WHERE dsh.workspace_id = ${workspaceId}::uuid
              AND dsh.deal_id = ${query.entity_id}::uuid
              AND (
                ${cursorOccurredAt}::timestamptz IS NULL
                OR (dsh.changed_at, 'stage_history'::text, dsh.id)
                   < (${cursorOccurredAt}::timestamptz, ${cursorSource}::text, ${cursorId}::uuid)
              )
          ) merged
          ORDER BY occurred_at DESC, source DESC, id DESC
          LIMIT ${fetchLimit}
        `);
      } else if (query.entity_type === 'deal' && query.filter === 'stage') {
        rows = await tx.$queryRaw<RawTimelineRow[]>(Prisma.sql`
          SELECT
            dsh.id,
            'stage_history'::text AS source,
            COALESCE(dsh.reason, 'deal_moved') AS event_type,
            dsh.actor_user_id,
            u.name AS actor_display_name,
            dsh.changed_at AS occurred_at,
            dsh.deal_id,
            NULL::uuid AS person_id,
            NULL::uuid AS company_id,
            NULL::uuid AS note_id,
            NULL::uuid AS task_id,
            dsh.metadata
          FROM deal_stage_history dsh
          LEFT JOIN users u ON u.id = dsh.actor_user_id
          WHERE dsh.workspace_id = ${workspaceId}::uuid
            AND dsh.deal_id = ${query.entity_id}::uuid
            AND (
              ${cursorOccurredAt}::timestamptz IS NULL
              OR (dsh.changed_at, 'stage_history'::text, dsh.id)
                 < (${cursorOccurredAt}::timestamptz, ${cursorSource}::text, ${cursorId}::uuid)
            )
          ORDER BY dsh.changed_at DESC, dsh.id DESC
          LIMIT ${fetchLimit}
        `);
      } else {
        const entityFilterSql =
          query.entity_type === 'deal'
            ? Prisma.sql`ae.deal_id = ${query.entity_id}::uuid`
            : query.entity_type === 'person'
              ? Prisma.sql`ae.person_id = ${query.entity_id}::uuid`
              : Prisma.sql`ae.company_id = ${query.entity_id}::uuid`;

        const notesTasksOnlySql =
          query.filter === 'notes_tasks'
            ? Prisma.sql`AND ae.event_type IN ('note_created'::activity_event_type, 'task_created'::activity_event_type, 'task_completed'::activity_event_type, 'task_reopened'::activity_event_type)`
            : Prisma.empty;

        rows = await tx.$queryRaw<RawTimelineRow[]>(Prisma.sql`
          SELECT
            ae.id,
            'activity_event'::text AS source,
            ae.event_type::text AS event_type,
            ae.actor_user_id,
            ae.actor_display_name,
            ae.occurred_at,
            ae.deal_id,
            ae.person_id,
            ae.company_id,
            ae.note_id,
            ae.task_id,
            ae.metadata
          FROM activity_events ae
          WHERE ae.workspace_id = ${workspaceId}::uuid
            AND ${entityFilterSql}
            ${notesTasksOnlySql}
            AND (
              ${cursorOccurredAt}::timestamptz IS NULL
              OR (ae.occurred_at, 'activity_event'::text, ae.id)
                 < (${cursorOccurredAt}::timestamptz, ${cursorSource}::text, ${cursorId}::uuid)
            )
          ORDER BY ae.occurred_at DESC, ae.id DESC
          LIMIT ${fetchLimit}
        `);
      }

      const hasMore = rows.length > query.limit;
      const pageItems = rows.slice(0, query.limit).map(toTimelineItem);
      const lastItem = pageItems[pageItems.length - 1];
      const nextCursor = hasMore && lastItem ? encodeCursor(lastItem) : null;

      return {
        data: pageItems,
        nextCursor,
        hasMore,
      };
    });
  }
}

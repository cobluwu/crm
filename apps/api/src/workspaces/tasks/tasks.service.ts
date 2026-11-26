import {
  Injectable,
  NotFoundException,
  ConflictException,
  BadRequestException,
  ForbiddenException,
} from '@nestjs/common';
import {
  Prisma,
  TaskStatus,
  TaskPriority,
  WorkspaceRole,
} from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { withWorkspace } from '../../prisma/context';
import {
  CreateTaskInput,
  UpdateTaskInput,
  TaskVersionActionInput,
  ListTasksQuery,
  TaskResponse,
  PaginatedResponse,
} from '@crm/shared';

interface LockedTaskRow {
  id: string;
  title: string;
  status: TaskStatus;
  due_date: Date | null;
  due_at: Date | null;
  deal_id: string | null;
  person_id: string | null;
  company_id: string | null;
  created_by: string | null;
  assignee_id: string | null;
  version: number;
}

const taskWithRelationsInclude = {
  deal: { select: { id: true, name: true, deletedAt: true } },
  person: { select: { id: true, firstName: true, lastName: true, deletedAt: true } },
  company: { select: { id: true, name: true, deletedAt: true } },
} satisfies Prisma.TaskInclude;

type TaskWithRelations = Prisma.TaskGetPayload<{
  include: typeof taskWithRelationsInclude;
}>;

function parseDateOnly(value: string | null | undefined): Date | null | undefined {
  if (value === undefined) return undefined;
  if (value === null) return null;
  const [y, m, d] = value.split('-').map(Number);
  return new Date(Date.UTC(y!, m! - 1, d!));
}

function formatDateOnly(date: Date | null): string | null {
  return date ? date.toISOString().slice(0, 10) : null;
}

function toTaskResponse(task: TaskWithRelations): TaskResponse {
  const archivedLinks: { deal?: boolean; person?: boolean; company?: boolean } = {};
  if (task.deal && task.deal.deletedAt !== null) archivedLinks.deal = true;
  if (task.person && task.person.deletedAt !== null) archivedLinks.person = true;
  if (task.company && task.company.deletedAt !== null) archivedLinks.company = true;

  const personFullName = task.person
    ? [task.person.firstName, task.person.lastName].filter(Boolean).join(' ')
    : null;

  return {
    id: task.id,
    workspaceId: task.workspaceId,
    title: task.title,
    description: task.description,
    status: task.status,
    priority: task.priority,
    dueDate: formatDateOnly(task.dueDate),
    dueAt: task.dueAt ? task.dueAt.toISOString() : null,
    completedAt: task.completedAt ? task.completedAt.toISOString() : null,
    completedBy: task.completedBy,
    completedByDisplayName: task.completedByDisplayName,
    assigneeId: task.assigneeId,
    dealId: task.dealId,
    personId: task.personId,
    companyId: task.companyId,
    version: task.version,
    createdBy: task.createdBy,
    creatorDisplayName: task.creatorDisplayName,
    createdAt: task.createdAt.toISOString(),
    updatedAt: task.updatedAt.toISOString(),
    deal: task.deal && task.deal.deletedAt === null
      ? { id: task.deal.id, name: task.deal.name }
      : null,
    person: task.person && task.person.deletedAt === null
      ? { id: task.person.id, name: personFullName ?? '' }
      : null,
    company: task.company && task.company.deletedAt === null
      ? { id: task.company.id, name: task.company.name }
      : null,
    ...(Object.keys(archivedLinks).length > 0 ? { archivedLinks } : {}),
  };
}

@Injectable()
export class TasksService {
  constructor(private readonly prisma: PrismaService) {}

  private async assertMemberInWorkspace(
    tx: Prisma.TransactionClient,
    workspaceId: string,
    memberUserId: string,
  ): Promise<void> {
    const member = await tx.workspaceMember.findUnique({
      where: { workspaceId_userId: { workspaceId, userId: memberUserId } },
      select: { userId: true },
    });
    if (!member) {
      throw new BadRequestException('Assignee must be an active member of this workspace');
    }
  }

  private async assertActiveParentsForMutation(
    tx: Prisma.TransactionClient,
    workspaceId: string,
    links: {
      dealId?: string | null;
      personId?: string | null;
      companyId?: string | null;
    },
  ): Promise<void> {
    if (links.dealId) {
      const deal = await tx.deal.findFirst({
        where: { id: links.dealId, workspaceId, deletedAt: null },
        select: { id: true },
      });
      if (!deal) {
        throw new BadRequestException('Linked deal not found or has been archived');
      }
    }
    if (links.personId) {
      const person = await tx.person.findFirst({
        where: { id: links.personId, workspaceId, deletedAt: null },
        select: { id: true },
      });
      if (!person) {
        throw new BadRequestException('Linked person not found or has been archived');
      }
    }
    if (links.companyId) {
      const company = await tx.company.findFirst({
        where: { id: links.companyId, workspaceId, deletedAt: null },
        select: { id: true },
      });
      if (!company) {
        throw new BadRequestException('Linked company not found or has been archived');
      }
    }
  }

  private async assertScopedQueryParentsActive(
    tx: Prisma.TransactionClient,
    workspaceId: string,
    query: ListTasksQuery,
  ): Promise<void> {
    if (query.deal_id) {
      const deal = await tx.deal.findFirst({
        where: { id: query.deal_id, workspaceId, deletedAt: null },
        select: { id: true },
      });
      if (!deal) throw new NotFoundException('Deal not found');
    }
    if (query.person_id) {
      const person = await tx.person.findFirst({
        where: { id: query.person_id, workspaceId, deletedAt: null },
        select: { id: true },
      });
      if (!person) throw new NotFoundException('Person not found');
    }
    if (query.company_id) {
      const company = await tx.company.findFirst({
        where: { id: query.company_id, workspaceId, deletedAt: null },
        select: { id: true },
      });
      if (!company) throw new NotFoundException('Company not found');
    }
  }

  async list(
    userId: string,
    workspaceId: string,
    query: ListTasksQuery,
  ): Promise<PaginatedResponse<TaskResponse>> {
    return withWorkspace(this.prisma, { userId, workspaceId }, async (tx) => {
      await this.assertScopedQueryParentsActive(tx, workspaceId, query);

      const conditions: Prisma.Sql[] = [
        Prisma.sql`t.workspace_id = ${workspaceId}::uuid`,
        Prisma.sql`t.deleted_at IS NULL`,
      ];

      if (query.deal_id) {
        conditions.push(Prisma.sql`t.deal_id = ${query.deal_id}::uuid`);
      }
      if (query.person_id) {
        conditions.push(Prisma.sql`t.person_id = ${query.person_id}::uuid`);
      }
      if (query.company_id) {
        conditions.push(Prisma.sql`t.company_id = ${query.company_id}::uuid`);
      }
      if (query.assignee_id) {
        conditions.push(Prisma.sql`t.assignee_id = ${query.assignee_id}::uuid`);
      }
      if (query.status) {
        conditions.push(Prisma.sql`t.status = ${query.status}::task_status`);
      }
      if (query.priority) {
        conditions.push(Prisma.sql`t.priority = ${query.priority}::task_priority`);
      }

      if (query.overdue === true) {
        conditions.push(Prisma.sql`
          t.status = 'open'::task_status AND (
            (t.due_at IS NOT NULL AND t.due_at < now())
            OR (t.due_at IS NULL AND t.due_date < (now() AT TIME ZONE 'UTC')::date)
          )
        `);
      } else if (query.overdue === false) {
        conditions.push(Prisma.sql`
          NOT (
            t.status = 'open'::task_status AND (
              (t.due_at IS NOT NULL AND t.due_at < now())
              OR (t.due_at IS NULL AND t.due_date < (now() AT TIME ZONE 'UTC')::date)
            )
          )
        `);
      }

      if (!query.include_archived_parents) {
        conditions.push(Prisma.sql`
          (
            (t.deal_id IS NULL AND t.person_id IS NULL AND t.company_id IS NULL)
            OR EXISTS (
              SELECT 1 FROM deals d
              WHERE d.workspace_id = t.workspace_id AND d.id = t.deal_id AND d.deleted_at IS NULL
            )
            OR EXISTS (
              SELECT 1 FROM people p
              WHERE p.workspace_id = t.workspace_id AND p.id = t.person_id AND p.deleted_at IS NULL
            )
            OR EXISTS (
              SELECT 1 FROM companies c
              WHERE c.workspace_id = t.workspace_id AND c.id = t.company_id AND c.deleted_at IS NULL
            )
          )
        `);
      }

      const whereSql = Prisma.join(conditions, ' AND ');

      const [countRow] = await tx.$queryRaw<Array<{ total: bigint }>>(Prisma.sql`
        SELECT count(*)::bigint AS total
        FROM tasks t
        WHERE ${whereSql}
      `);
      const total = Number(countRow?.total ?? 0);

      if (total === 0) {
        return { data: [], total: 0, limit: query.limit, offset: query.offset };
      }

      const idRows = await tx.$queryRaw<Array<{ id: string }>>(Prisma.sql`
        SELECT t.id
        FROM tasks t
        WHERE ${whereSql}
        ORDER BY t.status ASC, t.due_date ASC NULLS LAST, t.created_at DESC, t.id DESC
        LIMIT ${query.limit}
        OFFSET ${query.offset}
      `);

      const ids = idRows.map((r) => r.id);
      if (ids.length === 0) {
        return { data: [], total, limit: query.limit, offset: query.offset };
      }

      const hydrated = await tx.task.findMany({
        where: { workspaceId, id: { in: ids } },
        include: taskWithRelationsInclude,
      });
      const byId = new Map(hydrated.map((item) => [item.id, item]));
      const ordered = ids
        .map((id) => byId.get(id))
        .filter((item): item is TaskWithRelations => item !== undefined);

      return {
        data: ordered.map(toTaskResponse),
        total,
        limit: query.limit,
        offset: query.offset,
      };
    });
  }

  async create(
    userId: string,
    workspaceId: string,
    input: CreateTaskInput,
  ): Promise<TaskResponse> {
    return withWorkspace(this.prisma, { userId, workspaceId }, async (tx) => {
      if (input.assignee_id) {
        await this.assertMemberInWorkspace(tx, workspaceId, input.assignee_id);
      }

      await this.assertActiveParentsForMutation(tx, workspaceId, {
        dealId: input.deal_id,
        personId: input.person_id,
        companyId: input.company_id,
      });

      const actor = await tx.user.findUnique({
        where: { id: userId },
        select: { name: true },
      });
      const actorDisplayName = actor?.name ?? null;

      const created = await tx.task.create({
        data: {
          workspaceId,
          title: input.title,
          description: input.description ?? null,
          priority: input.priority as TaskPriority,
          dueDate: parseDateOnly(input.due_date) ?? null,
          dueAt: input.due_at ? new Date(input.due_at) : null,
          assigneeId: input.assignee_id ?? null,
          dealId: input.deal_id ?? null,
          personId: input.person_id ?? null,
          companyId: input.company_id ?? null,
          createdBy: userId,
          creatorDisplayName: actorDisplayName,
        },
        include: taskWithRelationsInclude,
      });

      await tx.activityEvent.create({
        data: {
          workspaceId,
          eventType: 'task_created',
          actorUserId: userId,
          actorDisplayName,
          dealId: created.dealId,
          personId: created.personId,
          companyId: created.companyId,
          taskId: created.id,
          metadata: {
            taskTitle: created.title,
          } satisfies Record<string, string>,
        },
      });

      return toTaskResponse(created);
    });
  }

  private async lockTaskOrThrow(
    tx: Prisma.TransactionClient,
    workspaceId: string,
    taskId: string,
    expectedVersion: number,
  ): Promise<LockedTaskRow> {
    const [existing] = await tx.$queryRaw<LockedTaskRow[]>`
      SELECT
        id,
        title,
        status,
        due_date,
        due_at,
        deal_id,
        person_id,
        company_id,
        created_by,
        assignee_id,
        version
      FROM tasks
      WHERE workspace_id = ${workspaceId}::uuid
        AND id = ${taskId}::uuid
        AND deleted_at IS NULL
      FOR UPDATE
    `;

    if (!existing) {
      throw new NotFoundException('Task not found');
    }

    if (existing.version !== expectedVersion) {
      throw new ConflictException({
        message: 'Task was modified concurrently; refresh and retry',
        details: { reason: 'STALE_VERSION' },
      });
    }

    return existing;
  }

  async update(
    userId: string,
    workspaceId: string,
    taskId: string,
    input: UpdateTaskInput,
  ): Promise<TaskResponse> {
    return withWorkspace(this.prisma, { userId, workspaceId }, async (tx) => {
      const existing = await this.lockTaskOrThrow(
        tx,
        workspaceId,
        taskId,
        input.expected_version,
      );

      if (input.assignee_id !== undefined && input.assignee_id !== null) {
        await this.assertMemberInWorkspace(tx, workspaceId, input.assignee_id);
      }

      await this.assertActiveParentsForMutation(tx, workspaceId, {
        dealId: input.deal_id,
        personId: input.person_id,
        companyId: input.company_id,
      });

      const nextDueDate =
        input.due_date !== undefined
          ? (parseDateOnly(input.due_date) ?? null)
          : existing.due_date;
      const nextDueAt =
        input.due_at !== undefined
          ? (input.due_at ? new Date(input.due_at) : null)
          : existing.due_at;

      if (nextDueAt !== null && nextDueDate === null) {
        throw new BadRequestException('due_date is required when due_at is set');
      }

      const updated = await tx.task.update({
        where: { id: existing.id },
        data: {
          ...(input.title !== undefined ? { title: input.title } : {}),
          ...(input.description !== undefined
            ? { description: input.description ?? null }
            : {}),
          ...(input.priority !== undefined
            ? { priority: input.priority as TaskPriority }
            : {}),
          ...(input.due_date !== undefined ? { dueDate: nextDueDate } : {}),
          ...(input.due_at !== undefined ? { dueAt: nextDueAt } : {}),
          ...(input.assignee_id !== undefined
            ? { assigneeId: input.assignee_id ?? null }
            : {}),
          ...(input.deal_id !== undefined ? { dealId: input.deal_id ?? null } : {}),
          ...(input.person_id !== undefined ? { personId: input.person_id ?? null } : {}),
          ...(input.company_id !== undefined
            ? { companyId: input.company_id ?? null }
            : {}),
          version: existing.version + 1,
        },
        include: taskWithRelationsInclude,
      });

      return toTaskResponse(updated);
    });
  }

  async complete(
    userId: string,
    workspaceId: string,
    taskId: string,
    input: TaskVersionActionInput,
  ): Promise<TaskResponse> {
    return withWorkspace(this.prisma, { userId, workspaceId }, async (tx) => {
      const existing = await this.lockTaskOrThrow(
        tx,
        workspaceId,
        taskId,
        input.expected_version,
      );

      if (existing.status !== 'open') {
        throw new ConflictException({
          message: 'Task is already completed',
          details: { reason: 'INVALID_STATE_TRANSITION' },
        });
      }

      const actor = await tx.user.findUnique({
        where: { id: userId },
        select: { name: true },
      });
      const actorDisplayName = actor?.name?.trim() || 'Workspace member';
      const now = new Date();

      const updated = await tx.task.update({
        where: { id: existing.id },
        data: {
          status: 'completed',
          completedAt: now,
          completedBy: userId,
          completedByDisplayName: actorDisplayName,
          version: existing.version + 1,
        },
        include: taskWithRelationsInclude,
      });

      await tx.activityEvent.create({
        data: {
          workspaceId,
          eventType: 'task_completed',
          actorUserId: userId,
          actorDisplayName,
          dealId: updated.dealId,
          personId: updated.personId,
          companyId: updated.companyId,
          taskId: updated.id,
          occurredAt: now,
          metadata: {
            taskTitle: updated.title,
          } satisfies Record<string, string>,
        },
      });

      return toTaskResponse(updated);
    });
  }

  async reopen(
    userId: string,
    workspaceId: string,
    taskId: string,
    input: TaskVersionActionInput,
  ): Promise<TaskResponse> {
    return withWorkspace(this.prisma, { userId, workspaceId }, async (tx) => {
      const existing = await this.lockTaskOrThrow(
        tx,
        workspaceId,
        taskId,
        input.expected_version,
      );

      if (existing.status !== 'completed') {
        throw new ConflictException({
          message: 'Task is already open',
          details: { reason: 'INVALID_STATE_TRANSITION' },
        });
      }

      const actor = await tx.user.findUnique({
        where: { id: userId },
        select: { name: true },
      });
      const actorDisplayName = actor?.name ?? null;
      const now = new Date();

      const updated = await tx.task.update({
        where: { id: existing.id },
        data: {
          status: 'open',
          completedAt: null,
          completedBy: null,
          completedByDisplayName: null,
          version: existing.version + 1,
        },
        include: taskWithRelationsInclude,
      });

      await tx.activityEvent.create({
        data: {
          workspaceId,
          eventType: 'task_reopened',
          actorUserId: userId,
          actorDisplayName,
          dealId: updated.dealId,
          personId: updated.personId,
          companyId: updated.companyId,
          taskId: updated.id,
          occurredAt: now,
          metadata: {
            taskTitle: updated.title,
          } satisfies Record<string, string>,
        },
      });

      return toTaskResponse(updated);
    });
  }

  async softDelete(
    userId: string,
    workspaceId: string,
    workspaceRole: WorkspaceRole,
    taskId: string,
    input: TaskVersionActionInput,
  ): Promise<{ success: true }> {
    return withWorkspace(this.prisma, { userId, workspaceId }, async (tx) => {
      const existing = await this.lockTaskOrThrow(
        tx,
        workspaceId,
        taskId,
        input.expected_version,
      );

      if (
        workspaceRole === 'member' &&
        existing.created_by !== userId &&
        existing.assignee_id !== userId
      ) {
        throw new ForbiddenException(
          'Only the task creator, assignee, or an admin can delete this task',
        );
      }

      await tx.task.update({
        where: { id: existing.id },
        data: {
          deletedAt: new Date(),
          version: existing.version + 1,
        },
      });

      return { success: true };
    });
  }
}

import { PrismaClient, Prisma } from '@prisma/client';
import * as argon2 from 'argon2';
import { withWorkspace } from './context';

const crmAppUrl =
  process.env.DATABASE_URL ||
  'postgresql://crm_app:crm_app_secret@localhost:5433/crm_dev';

const crmOwnerUrl =
  process.env.MIGRATION_DATABASE_URL ||
  'postgresql://crm_owner:crm_owner_secret@localhost:5433/crm_dev';

const prisma = new PrismaClient({
  datasources: { db: { url: crmAppUrl } },
});

const ownerPrisma = new PrismaClient({
  datasources: { db: { url: crmOwnerUrl } },
});

const FK_ERROR_REGEX = /Foreign key constraint violated|violates foreign key constraint/i;
const CHECK_ERROR_REGEX = /violates check constraint/i;
const PERMISSION_ERROR_REGEX = /permission denied/i;

describe('Milestone 2 Phase 2G.1 — Notes, Tasks & Activity Schema, RLS, FKs & Constraints (as crm_app)', () => {
  let aliceId: string;
  let bobId: string;
  let acmeWorkspaceId: string;
  let starkWorkspaceId: string;
  let acmeDealId: string;
  let starkDealId: string;
  let acmePersonId: string;
  let starkPersonId: string;

  const createdTempWorkspaceIds: string[] = [];
  const createdTempUserIds: string[] = [];

  beforeAll(async () => {
    await prisma.$connect();
    await ownerPrisma.$connect();

    const [alice] = await prisma.$queryRaw<Array<{ id: string }>>`
      SELECT id FROM auth_find_user_by_email('alice@acme.com');
    `;
    aliceId = alice!.id;

    const [bob] = await prisma.$queryRaw<Array<{ id: string }>>`
      SELECT id FROM auth_find_user_by_email('bob@stark.com');
    `;
    bobId = bob!.id;

    const workspaces = await ownerPrisma.workspace.findMany();
    acmeWorkspaceId = workspaces.find((w) => w.slug === 'acme')!.id;
    starkWorkspaceId = workspaces.find((w) => w.slug === 'stark')!.id;

    await withWorkspace(prisma, { userId: aliceId, workspaceId: acmeWorkspaceId }, async (tx) => {
      const person = await tx.person.findFirstOrThrow({ where: { deletedAt: null } });
      acmePersonId = person.id;
      const pipeline = await tx.pipeline.findFirstOrThrow({
        where: { isDefault: true, deletedAt: null },
        include: { stages: { where: { deletedAt: null }, orderBy: { position: 'asc' } } },
      });
      const deal = await tx.deal.create({
        data: {
          workspaceId: acmeWorkspaceId,
          pipelineId: pipeline.id,
          stageId: pipeline.stages[0]!.id,
          name: 'Phase 2G Test Deal Acme',
          createdBy: aliceId,
        },
      });
      acmeDealId = deal.id;
    });

    await withWorkspace(prisma, { userId: bobId, workspaceId: starkWorkspaceId }, async (tx) => {
      const person = await tx.person.findFirstOrThrow({ where: { deletedAt: null } });
      starkPersonId = person.id;
      const pipeline = await tx.pipeline.findFirstOrThrow({
        where: { isDefault: true, deletedAt: null },
        include: { stages: { where: { deletedAt: null }, orderBy: { position: 'asc' } } },
      });
      const deal = await tx.deal.create({
        data: {
          workspaceId: starkWorkspaceId,
          pipelineId: pipeline.id,
          stageId: pipeline.stages[0]!.id,
          name: 'Phase 2G Test Deal Stark',
          createdBy: bobId,
        },
      });
      starkDealId = deal.id;
    });
  });

  afterAll(async () => {
    await ownerPrisma.$executeRaw`DELETE FROM deals WHERE id = ${acmeDealId}::uuid;`;
    await ownerPrisma.$executeRaw`DELETE FROM deals WHERE id = ${starkDealId}::uuid;`;
    for (const wsId of createdTempWorkspaceIds) {
      await ownerPrisma.$executeRaw`DELETE FROM workspaces WHERE id = ${wsId}::uuid;`;
    }
    for (const uId of createdTempUserIds) {
      await ownerPrisma.$executeRaw`DELETE FROM users WHERE id = ${uId}::uuid;`;
    }
    await prisma.$disconnect();
    await ownerPrisma.$disconnect();
  });

  it('1. Enforces FORCE RLS on notes, tasks, and activity_events (fail-closed without context and isolated across workspaces)', async () => {
    // Without workspace context, crm_app sees 0 rows
    const notesNoCtx = await prisma.note.findMany();
    const tasksNoCtx = await prisma.task.findMany();
    const activityNoCtx = await prisma.activityEvent.findMany();
    expect(notesNoCtx).toHaveLength(0);
    expect(tasksNoCtx).toHaveLength(0);
    expect(activityNoCtx).toHaveLength(0);

    // Create in Acme
    const { noteId, taskId } = await withWorkspace(
      prisma,
      { userId: aliceId, workspaceId: acmeWorkspaceId },
      async (tx) => {
        const note = await tx.note.create({
          data: {
            workspaceId: acmeWorkspaceId,
            dealId: acmeDealId,
            body: 'Acme confidential note',
            createdBy: aliceId,
            creatorDisplayName: 'Alice',
          },
        });
        const task = await tx.task.create({
          data: {
            workspaceId: acmeWorkspaceId,
            dealId: acmeDealId,
            title: 'Acme confidential task',
            createdBy: aliceId,
            creatorDisplayName: 'Alice',
          },
        });
        await tx.activityEvent.create({
          data: {
            workspaceId: acmeWorkspaceId,
            eventType: 'note_created',
            actorUserId: aliceId,
            actorDisplayName: 'Alice',
            dealId: acmeDealId,
            noteId: note.id,
          },
        });
        return { noteId: note.id, taskId: task.id };
      },
    );

    // Stark cannot see Acme's rows
    await withWorkspace(prisma, { userId: bobId, workspaceId: starkWorkspaceId }, async (tx) => {
      expect(await tx.note.findUnique({ where: { id: noteId } })).toBeNull();
      expect(await tx.task.findUnique({ where: { id: taskId } })).toBeNull();
      const events = await tx.activityEvent.findMany({ where: { dealId: acmeDealId } });
      expect(events).toHaveLength(0);
    });
  });

  it('2. Enforces append-only grants on activity_events for crm_app (no UPDATE or DELETE)', async () => {
    const eventId = await withWorkspace(
      prisma,
      { userId: aliceId, workspaceId: acmeWorkspaceId },
      async (tx) => {
        const event = await tx.activityEvent.create({
          data: {
            workspaceId: acmeWorkspaceId,
            eventType: 'deal_updated',
            actorUserId: aliceId,
            actorDisplayName: 'Alice',
            dealId: acmeDealId,
          },
        });
        return event.id;
      },
    );

    await expect(
      withWorkspace(prisma, { userId: aliceId, workspaceId: acmeWorkspaceId }, (tx) =>
        tx.$executeRaw`UPDATE activity_events SET actor_display_name = 'Tampered' WHERE id = ${eventId}::uuid`,
      ),
    ).rejects.toThrow(PERMISSION_ERROR_REGEX);

    await expect(
      withWorkspace(prisma, { userId: aliceId, workspaceId: acmeWorkspaceId }, (tx) =>
        tx.$executeRaw`DELETE FROM activity_events WHERE id = ${eventId}::uuid`,
      ),
    ).rejects.toThrow(PERMISSION_ERROR_REGEX);
  });

  it('3. Rejects cross-workspace composite FK references', async () => {
    await expect(
      withWorkspace(prisma, { userId: aliceId, workspaceId: acmeWorkspaceId }, (tx) =>
        tx.note.create({
          data: {
            workspaceId: acmeWorkspaceId,
            dealId: starkDealId,
            body: 'Cross-workspace attempt',
            createdBy: aliceId,
          },
        }),
      ),
    ).rejects.toThrow(FK_ERROR_REGEX);

    await expect(
      withWorkspace(prisma, { userId: aliceId, workspaceId: acmeWorkspaceId }, (tx) =>
        tx.task.create({
          data: {
            workspaceId: acmeWorkspaceId,
            personId: starkPersonId,
            title: 'Cross-workspace task attempt',
            createdBy: aliceId,
          },
        }),
      ),
    ).rejects.toThrow(FK_ERROR_REGEX);
  });

  it('4. Column-scoped ON DELETE SET NULL preserves workspace_id when deleting workspace_member, note, or task', async () => {
    const email = `temp-2g-member-${Date.now()}@example.com`;
    const passwordHash = await argon2.hash('TempPass123!');
    const tempUser = await ownerPrisma.user.create({
      data: {
        name: 'Temp Member 2G',
        email,
        credentials: { create: { passwordHash } },
      },
    });
    createdTempUserIds.push(tempUser.id);

    await ownerPrisma.workspaceMember.create({
      data: {
        workspaceId: acmeWorkspaceId,
        userId: tempUser.id,
        role: 'member',
      },
    });

    const { noteId, taskId, noteEventId, taskEventId } = await withWorkspace(
      prisma,
      { userId: aliceId, workspaceId: acmeWorkspaceId },
      async (tx) => {
        const note = await tx.note.create({
          data: {
            workspaceId: acmeWorkspaceId,
            personId: acmePersonId,
            body: 'Note to be hard-deleted',
            createdBy: aliceId,
            creatorDisplayName: 'Alice',
          },
        });
        const task = await tx.task.create({
          data: {
            workspaceId: acmeWorkspaceId,
            dealId: acmeDealId,
            title: 'Assigned to temp member',
            assigneeId: tempUser.id,
            createdBy: aliceId,
            creatorDisplayName: 'Alice',
          },
        });
        const noteEvent = await tx.activityEvent.create({
          data: {
            workspaceId: acmeWorkspaceId,
            eventType: 'note_created',
            actorUserId: aliceId,
            actorDisplayName: 'Alice',
            personId: acmePersonId,
            noteId: note.id,
          },
        });
        const taskEvent = await tx.activityEvent.create({
          data: {
            workspaceId: acmeWorkspaceId,
            eventType: 'task_created',
            actorUserId: aliceId,
            actorDisplayName: 'Alice',
            dealId: acmeDealId,
            taskId: task.id,
          },
        });
        return {
          noteId: note.id,
          taskId: task.id,
          noteEventId: noteEvent.id,
          taskEventId: taskEvent.id,
        };
      },
    );

    // Delete workspace_members row -> tasks.assignee_id becomes NULL, workspace_id stays intact
    await ownerPrisma.workspaceMember.delete({
      where: {
        workspaceId_userId: { workspaceId: acmeWorkspaceId, userId: tempUser.id },
      },
    });

    await withWorkspace(prisma, { userId: aliceId, workspaceId: acmeWorkspaceId }, async (tx) => {
      const updatedTask = await tx.task.findUniqueOrThrow({ where: { id: taskId } });
      expect(updatedTask.workspaceId).toBe(acmeWorkspaceId);
      expect(updatedTask.assigneeId).toBeNull();

      // Hard-delete note and task -> activity_events.note_id and task_id become NULL, workspace_id preserved
      await tx.note.delete({ where: { id: noteId } });
      await tx.task.delete({ where: { id: taskId } });

      const updatedNoteEvent = await tx.activityEvent.findUniqueOrThrow({ where: { id: noteEventId } });
      expect(updatedNoteEvent.workspaceId).toBe(acmeWorkspaceId);
      expect(updatedNoteEvent.noteId).toBeNull();

      const updatedTaskEvent = await tx.activityEvent.findUniqueOrThrow({ where: { id: taskEventId } });
      expect(updatedTaskEvent.workspaceId).toBe(acmeWorkspaceId);
      expect(updatedTaskEvent.taskId).toBeNull();
    });
  });

  it('5. Creator and completer deletion nullifies user FKs while preserving immutable display-name snapshots', async () => {
    const email = `temp-2g-creator-${Date.now()}@example.com`;
    const passwordHash = await argon2.hash('TempPass123!');
    const tempUser = await ownerPrisma.user.create({
      data: {
        name: 'Historical Author',
        email,
        credentials: { create: { passwordHash } },
      },
    });
    createdTempUserIds.push(tempUser.id);

    await ownerPrisma.workspaceMember.create({
      data: { workspaceId: acmeWorkspaceId, userId: tempUser.id, role: 'member' },
    });

    const { noteId, taskId, eventId } = await withWorkspace(
      prisma,
      { userId: tempUser.id, workspaceId: acmeWorkspaceId },
      async (tx) => {
        const note = await tx.note.create({
          data: {
            workspaceId: acmeWorkspaceId,
            dealId: acmeDealId,
            body: 'Authored before account deletion',
            createdBy: tempUser.id,
            creatorDisplayName: tempUser.name,
          },
        });
        const task = await tx.task.create({
          data: {
            workspaceId: acmeWorkspaceId,
            dealId: acmeDealId,
            title: 'Completed before account deletion',
            status: 'completed',
            completedAt: new Date(),
            completedBy: tempUser.id,
            completedByDisplayName: tempUser.name,
            createdBy: tempUser.id,
            creatorDisplayName: tempUser.name,
          },
        });
        const event = await tx.activityEvent.create({
          data: {
            workspaceId: acmeWorkspaceId,
            eventType: 'task_completed',
            actorUserId: tempUser.id,
            actorDisplayName: tempUser.name,
            dealId: acmeDealId,
            taskId: task.id,
          },
        });
        return { noteId: note.id, taskId: task.id, eventId: event.id };
      },
    );

    // Delete global user
    await ownerPrisma.user.delete({ where: { id: tempUser.id } });

    await withWorkspace(prisma, { userId: aliceId, workspaceId: acmeWorkspaceId }, async (tx) => {
      const note = await tx.note.findUniqueOrThrow({ where: { id: noteId } });
      expect(note.createdBy).toBeNull();
      expect(note.creatorDisplayName).toBe('Historical Author');

      const task = await tx.task.findUniqueOrThrow({ where: { id: taskId } });
      expect(task.createdBy).toBeNull();
      expect(task.creatorDisplayName).toBe('Historical Author');
      expect(task.completedBy).toBeNull();
      expect(task.completedByDisplayName).toBe('Historical Author');
      expect(task.completedAt).not.toBeNull();

      const event = await tx.activityEvent.findUniqueOrThrow({ where: { id: eventId } });
      expect(event.actorUserId).toBeNull();
      expect(event.actorDisplayName).toBe('Historical Author');
    });
  });

  it('6. Enforces CHECK constraints on notes and tasks', async () => {
    const runFail = (fn: (tx: Prisma.TransactionClient) => Promise<unknown>) =>
      withWorkspace(prisma, { userId: aliceId, workspaceId: acmeWorkspaceId }, fn);

    // notes_single_target_check: 0 targets
    await expect(
      runFail((tx) =>
        tx.note.create({
          data: { workspaceId: acmeWorkspaceId, body: 'No parent', createdBy: aliceId },
        }),
      ),
    ).rejects.toThrow(CHECK_ERROR_REGEX);

    // notes_single_target_check: 2 targets
    await expect(
      runFail((tx) =>
        tx.note.create({
          data: {
            workspaceId: acmeWorkspaceId,
            dealId: acmeDealId,
            personId: acmePersonId,
            body: 'Two parents',
            createdBy: aliceId,
          },
        }),
      ),
    ).rejects.toThrow(CHECK_ERROR_REGEX);

    // notes_body_length_check: whitespace-only
    await expect(
      runFail((tx) =>
        tx.note.create({
          data: {
            workspaceId: acmeWorkspaceId,
            dealId: acmeDealId,
            body: '   ',
            createdBy: aliceId,
          },
        }),
      ),
    ).rejects.toThrow(CHECK_ERROR_REGEX);

    // tasks_due_at_requires_date_check
    await expect(
      runFail((tx) =>
        tx.task.create({
          data: {
            workspaceId: acmeWorkspaceId,
            title: 'Due time without date',
            dueAt: new Date(),
            createdBy: aliceId,
          },
        }),
      ),
    ).rejects.toThrow(CHECK_ERROR_REGEX);

    // tasks_completed_consistency_check: completed without completed_at
    await expect(
      runFail((tx) =>
        tx.task.create({
          data: {
            workspaceId: acmeWorkspaceId,
            title: 'Completed without timestamp',
            status: 'completed',
            completedByDisplayName: 'Alice',
            createdBy: aliceId,
          },
        }),
      ),
    ).rejects.toThrow(CHECK_ERROR_REGEX);

    // tasks_completed_consistency_check: completed with NULL completed_by_display_name
    await expect(
      runFail((tx) =>
        tx.task.create({
          data: {
            workspaceId: acmeWorkspaceId,
            title: 'Completed without display name',
            status: 'completed',
            completedAt: new Date(),
            completedByDisplayName: null,
            createdBy: aliceId,
          },
        }),
      ),
    ).rejects.toThrow(CHECK_ERROR_REGEX);

    // tasks_completed_consistency_check: completed with whitespace-only completed_by_display_name
    await expect(
      runFail((tx) =>
        tx.task.create({
          data: {
            workspaceId: acmeWorkspaceId,
            title: 'Completed with blank display name',
            status: 'completed',
            completedAt: new Date(),
            completedByDisplayName: '   ',
            createdBy: aliceId,
          },
        }),
      ),
    ).rejects.toThrow(CHECK_ERROR_REGEX);

    // tasks_completed_consistency_check: completed with NULL completed_by but valid display-name is accepted
    await withWorkspace(prisma, { userId: aliceId, workspaceId: acmeWorkspaceId }, async (tx) => {
      const created = await tx.task.create({
        data: {
          workspaceId: acmeWorkspaceId,
          title: 'Completed with null user fk and valid snapshot',
          status: 'completed',
          completedAt: new Date(),
          completedBy: null,
          completedByDisplayName: 'Former Member',
          createdBy: aliceId,
        },
      });
      expect(created.completedBy).toBeNull();
      expect(created.completedByDisplayName).toBe('Former Member');
    });

    // tasks_completed_consistency_check: open with completed_at
    await expect(
      runFail((tx) =>
        tx.task.create({
          data: {
            workspaceId: acmeWorkspaceId,
            title: 'Open with completedAt',
            status: 'open',
            completedAt: new Date(),
            createdBy: aliceId,
          },
        }),
      ),
    ).rejects.toThrow(CHECK_ERROR_REGEX);

    // tasks_completed_consistency_check: open with completed_by
    await expect(
      runFail((tx) =>
        tx.task.create({
          data: {
            workspaceId: acmeWorkspaceId,
            title: 'Open with completer',
            status: 'open',
            completedBy: aliceId,
            createdBy: aliceId,
          },
        }),
      ),
    ).rejects.toThrow(CHECK_ERROR_REGEX);

    // tasks_completed_consistency_check: open with completed_by_display_name
    await expect(
      runFail((tx) =>
        tx.task.create({
          data: {
            workspaceId: acmeWorkspaceId,
            title: 'Open with completer display name',
            status: 'open',
            completedByDisplayName: 'Alice',
            createdBy: aliceId,
          },
        }),
      ),
    ).rejects.toThrow(CHECK_ERROR_REGEX);

    // tasks_version_positive_check
    await expect(
      runFail((tx) =>
        tx.task.create({
          data: {
            workspaceId: acmeWorkspaceId,
            title: 'Zero version',
            version: 0,
            createdBy: aliceId,
          },
        }),
      ),
    ).rejects.toThrow(CHECK_ERROR_REGEX);
  });

  it('7. Verifies UTC overdue SQL predicate for both due_at and date-only due_date tasks', async () => {
    await withWorkspace(prisma, { userId: aliceId, workspaceId: acmeWorkspaceId }, async (tx) => {
      const yesterdayUtc = new Date(Date.now() - 86_400_000);
      const tomorrowUtc = new Date(Date.now() + 86_400_000);
      const pastInstant = new Date(Date.now() - 3_600_000);

      const overdueDateTask = await tx.task.create({
        data: {
          workspaceId: acmeWorkspaceId,
          title: 'Overdue date-only',
          dueDate: new Date(yesterdayUtc.toISOString().slice(0, 10)),
          createdBy: aliceId,
        },
      });
      const futureDateTask = await tx.task.create({
        data: {
          workspaceId: acmeWorkspaceId,
          title: 'Future date-only',
          dueDate: new Date(tomorrowUtc.toISOString().slice(0, 10)),
          createdBy: aliceId,
        },
      });
      const overdueInstantTask = await tx.task.create({
        data: {
          workspaceId: acmeWorkspaceId,
          title: 'Overdue due_at',
          dueDate: new Date(pastInstant.toISOString().slice(0, 10)),
          dueAt: pastInstant,
          createdBy: aliceId,
        },
      });

      const overdueRows = await tx.$queryRaw<Array<{ id: string }>>(Prisma.sql`
        SELECT id FROM tasks
        WHERE deleted_at IS NULL
          AND status = 'open'
          AND (
            (due_at IS NOT NULL AND due_at < now())
            OR (due_at IS NULL AND due_date < (now() AT TIME ZONE 'UTC')::date)
          )
      `);

      const ids = overdueRows.map((r) => r.id);
      expect(ids).toContain(overdueDateTask.id);
      expect(ids).toContain(overdueInstantTask.id);
      expect(ids).not.toContain(futureDateTask.id);
    });
  });
});

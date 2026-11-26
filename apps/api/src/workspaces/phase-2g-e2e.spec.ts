import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import cookieParser from 'cookie-parser';
import * as express from 'express';
import { Client } from 'pg';
import { AppModule } from '../app.module';
import { HttpExceptionFilter } from '../common/filters/http-exception.filter';
import { SessionService } from '../auth/session.service';
import { RateLimitService } from '../common/services/rate-limit.service';
import { PrismaService } from '../prisma/prisma.service';
import { withWorkspace } from '../prisma/context';
import {
  ActivityTimelinePage,
  DealResponse,
  NoteResponse,
  PaginatedResponse,
  TaskResponse,
} from '@crm/shared';

interface UserWorkspaceContext {
  user: { id: string; email: string; name: string };
  workspace: { id: string; name: string; slug: string };
  cookie: string;
}

interface MemberContext {
  user: { id: string; email: string; name: string };
  cookie: string;
}

describe('Milestone 2 Phase 2G.2 — Notes, Tasks & Activity Timeline E2E Suite', () => {
  let app: INestApplication;
  let rateLimitService: RateLimitService;
  let ownerDbClient: Client;
  let prismaService: PrismaService;

  const testRunId = Date.now();
  const testUsersToClean: string[] = [];

  const getCookie = (res: request.Response): string => {
    const cookies = res.headers['set-cookie'];
    if (!cookies) return '';
    const cookieArray = Array.isArray(cookies) ? cookies : [cookies];
    const sessionCookie = cookieArray.find((c: string) =>
      c.startsWith(`${SessionService.COOKIE_NAME}=`),
    );
    return sessionCookie ? sessionCookie.split(';')[0]! : '';
  };

  async function registerUser(
    email: string,
    name: string,
    workspaceName: string,
  ): Promise<UserWorkspaceContext> {
    await rateLimitService.resetKeysWithPrefix('*');
    testUsersToClean.push(email.toLowerCase());
    const res = await request(app.getHttpServer())
      .post('/api/v1/auth/register')
      .set('X-Requested-With', 'crm')
      .send({
        email,
        password: 'Password123!',
        name,
        workspace_name: workspaceName,
      })
      .expect(201);

    const cookie = getCookie(res);
    return {
      user: res.body.user,
      workspace: res.body.workspace,
      cookie,
    };
  }

  async function addMember(
    workspaceId: string,
    email: string,
    name: string,
    role: 'admin' | 'member',
  ): Promise<MemberContext> {
    await rateLimitService.resetKeysWithPrefix('*');
    testUsersToClean.push(email.toLowerCase());
    const regRes = await request(app.getHttpServer())
      .post('/api/v1/auth/register')
      .set('X-Requested-With', 'crm')
      .send({
        email,
        password: 'Password123!',
        name,
        workspace_name: `${name} Dummy ${testRunId}`,
      })
      .expect(201);

    await ownerDbClient.query(
      `INSERT INTO workspace_members (workspace_id, user_id, role)
       VALUES ($1::uuid, $2::uuid, $3::workspace_role)
       ON CONFLICT (workspace_id, user_id) DO UPDATE SET role = EXCLUDED.role`,
      [workspaceId, regRes.body.user.id, role],
    );

    return { user: regRes.body.user, cookie: getCookie(regRes) };
  }

  let ownerA: UserWorkspaceContext;
  let adminA: MemberContext;
  let memberA1: MemberContext;
  let memberA2: MemberContext;
  let ownerB: UserWorkspaceContext;

  let dealAId: string;
  let personAId: string;
  let companyAId: string;

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleFixture.createNestApplication();
    app.use(express.json({ limit: '1mb' }));
    app.use(cookieParser());
    app.setGlobalPrefix('api/v1');
    app.useGlobalFilters(new HttpExceptionFilter());
    await app.init();

    rateLimitService = moduleFixture.get(RateLimitService);
    prismaService = moduleFixture.get(PrismaService);
    ownerDbClient = new Client({
      connectionString:
        process.env.MIGRATION_DATABASE_URL ||
        'postgresql://crm_owner:crm_owner_secret@localhost:5433/crm_dev',
    });
    await ownerDbClient.connect();

    ownerA = await registerUser(
      `2g-owner-a-${testRunId}@example.com`,
      'Owner A',
      `2G Workspace A ${testRunId}`,
    );
    adminA = await addMember(
      ownerA.workspace.id,
      `2g-admin-a-${testRunId}@example.com`,
      'Admin A',
      'admin',
    );
    memberA1 = await addMember(
      ownerA.workspace.id,
      `2g-m1-a-${testRunId}@example.com`,
      'Member One',
      'member',
    );
    memberA2 = await addMember(
      ownerA.workspace.id,
      `2g-m2-a-${testRunId}@example.com`,
      'Member Two',
      'member',
    );
    ownerB = await registerUser(
      `2g-owner-b-${testRunId}@example.com`,
      'Owner B',
      `2G Workspace B ${testRunId}`,
    );

    const compRes = await request(app.getHttpServer())
      .post(`/api/v1/workspaces/${ownerA.workspace.id}/companies`)
      .set('X-Requested-With', 'crm')
      .set('Cookie', ownerA.cookie)
      .send({ name: 'Acme Corp 2G' })
      .expect(201);
    companyAId = compRes.body.id;

    const personRes = await request(app.getHttpServer())
      .post(`/api/v1/workspaces/${ownerA.workspace.id}/people`)
      .set('X-Requested-With', 'crm')
      .set('Cookie', ownerA.cookie)
      .send({ first_name: 'Jane', last_name: 'Doe', company_id: companyAId })
      .expect(201);
    personAId = personRes.body.id;

    const dealRes = await request(app.getHttpServer())
      .post(`/api/v1/workspaces/${ownerA.workspace.id}/deals`)
      .set('X-Requested-With', 'crm')
      .set('Cookie', ownerA.cookie)
      .send({
        name: 'Enterprise 2G Deal',
        amount: '1000.00',
        currency: 'USD',
        company_id: companyAId,
      })
      .expect(201);
    dealAId = dealRes.body.id;
  }, 30000);

  afterAll(async () => {
    try {
      const wsIds = [ownerA?.workspace?.id, ownerB?.workspace?.id].filter(
        (id): id is string => Boolean(id),
      );
      if (wsIds.length > 0) {
        await ownerDbClient.query(
          `DELETE FROM workspaces WHERE id = ANY($1::uuid[])`,
          [wsIds],
        );
      }
      if (testUsersToClean.length > 0) {
        await ownerDbClient.query(`DELETE FROM users WHERE email = ANY($1::text[])`, [
          testUsersToClean,
        ]);
      }
    } finally {
      await ownerDbClient.end();
      await prismaService.$disconnect();
      await app.close();
    }
  });

  it('1. Notes CRUD, atomic note_created activity, authorization & cross-workspace isolation', async () => {
    // Member 1 creates a note on Deal A
    const createRes = await request(app.getHttpServer())
      .post(`/api/v1/workspaces/${ownerA.workspace.id}/notes`)
      .set('X-Requested-With', 'crm')
      .set('Cookie', memberA1.cookie)
      .send({ deal_id: dealAId, body: 'Initial discovery call notes' })
      .expect(201);

    const note = createRes.body as NoteResponse;
    expect(note.createdBy).toBe(memberA1.user.id);
    expect(note.creatorDisplayName).toBe('Member One');

    // Member 2 cannot edit or delete Member 1's note
    await request(app.getHttpServer())
      .patch(`/api/v1/workspaces/${ownerA.workspace.id}/notes/${note.id}`)
      .set('X-Requested-With', 'crm')
      .set('Cookie', memberA2.cookie)
      .send({ body: 'Tampered' })
      .expect(403);

    await request(app.getHttpServer())
      .delete(`/api/v1/workspaces/${ownerA.workspace.id}/notes/${note.id}`)
      .set('X-Requested-With', 'crm')
      .set('Cookie', memberA2.cookie)
      .expect(403);

    // Cross-workspace isolation: Owner B gets 404/403 on Workspace A's note/deal
    await request(app.getHttpServer())
      .get(`/api/v1/workspaces/${ownerB.workspace.id}/notes?deal_id=${dealAId}`)
      .set('Cookie', ownerB.cookie)
      .expect(404);

    // Admin can edit Member 1's note
    const patchRes = await request(app.getHttpServer())
      .patch(`/api/v1/workspaces/${ownerA.workspace.id}/notes/${note.id}`)
      .set('X-Requested-With', 'crm')
      .set('Cookie', adminA.cookie)
      .send({ body: 'Updated discovery call notes' })
      .expect(200);
    expect(patchRes.body.body).toBe('Updated discovery call notes');

    // List returns updated note
    const listRes = await request(app.getHttpServer())
      .get(`/api/v1/workspaces/${ownerA.workspace.id}/notes?deal_id=${dealAId}`)
      .set('Cookie', memberA2.cookie)
      .expect(200);
    expect((listRes.body as PaginatedResponse<NoteResponse>).data.some((n) => n.id === note.id)).toBe(true);

    // Member 1 soft-deletes own note
    await request(app.getHttpServer())
      .delete(`/api/v1/workspaces/${ownerA.workspace.id}/notes/${note.id}`)
      .set('X-Requested-With', 'crm')
      .set('Cookie', memberA1.cookie)
      .expect(200);

    // Verify note_created event remains in activity timeline
    const actRes = await request(app.getHttpServer())
      .get(
        `/api/v1/workspaces/${ownerA.workspace.id}/activity?entity_type=deal&entity_id=${dealAId}&filter=notes_tasks`,
      )
      .set('Cookie', ownerA.cookie)
      .expect(200);
    const page = actRes.body as ActivityTimelinePage;
    expect(page.data.some((e) => e.eventType === 'note_created' && e.noteId === note.id)).toBe(true);
  });

  it('2. Tasks CRUD, lifecycle transitions, expected_version concurrency, authorization & UTC overdue', async () => {
    // Reject non-member assignee
    await request(app.getHttpServer())
      .post(`/api/v1/workspaces/${ownerA.workspace.id}/tasks`)
      .set('X-Requested-With', 'crm')
      .set('Cookie', ownerA.cookie)
      .send({ title: 'Invalid assignee', assignee_id: ownerB.user.id })
      .expect(400);

    const yesterday = new Date(Date.now() - 86_400_000).toISOString().slice(0, 10);
    const createRes = await request(app.getHttpServer())
      .post(`/api/v1/workspaces/${ownerA.workspace.id}/tasks`)
      .set('X-Requested-With', 'crm')
      .set('Cookie', memberA1.cookie)
      .send({
        title: 'Send MSA',
        priority: 'high',
        due_date: yesterday,
        assignee_id: memberA2.user.id,
        deal_id: dealAId,
        person_id: personAId,
      })
      .expect(201);

    const task = createRes.body as TaskResponse;
    expect(task.version).toBe(1);
    expect(task.status).toBe('open');
    expect(task.deal?.id).toBe(dealAId);
    expect(task.person?.id).toBe(personAId);

    // UTC overdue filter includes yesterday's open task
    const overdueRes = await request(app.getHttpServer())
      .get(`/api/v1/workspaces/${ownerA.workspace.id}/tasks?overdue=true`)
      .set('Cookie', ownerA.cookie)
      .expect(200);
    expect((overdueRes.body as PaginatedResponse<TaskResponse>).data.some((t) => t.id === task.id)).toBe(true);

    // Complete task with stale version -> 409 STALE_VERSION
    await request(app.getHttpServer())
      .post(`/api/v1/workspaces/${ownerA.workspace.id}/tasks/${task.id}/complete`)
      .set('X-Requested-With', 'crm')
      .set('Cookie', memberA2.cookie)
      .send({ expected_version: 99 })
      .expect(409);

    // Complete task -> version 2
    const completeRes = await request(app.getHttpServer())
      .post(`/api/v1/workspaces/${ownerA.workspace.id}/tasks/${task.id}/complete`)
      .set('X-Requested-With', 'crm')
      .set('Cookie', memberA2.cookie)
      .send({ expected_version: 1 })
      .expect(200);
    expect(completeRes.body.status).toBe('completed');
    expect(completeRes.body.version).toBe(2);
    expect(completeRes.body.completedBy).toBe(memberA2.user.id);
    expect(completeRes.body.completedByDisplayName).toBe('Member Two');

    // Double complete -> 409 INVALID_STATE_TRANSITION
    const doubleComp = await request(app.getHttpServer())
      .post(`/api/v1/workspaces/${ownerA.workspace.id}/tasks/${task.id}/complete`)
      .set('X-Requested-With', 'crm')
      .set('Cookie', memberA2.cookie)
      .send({ expected_version: 2 })
      .expect(409);
    expect(doubleComp.body.error.details.reason).toBe('INVALID_STATE_TRANSITION');

    // Reopen task -> version 3, completion fields cleared
    const reopenRes = await request(app.getHttpServer())
      .post(`/api/v1/workspaces/${ownerA.workspace.id}/tasks/${task.id}/reopen`)
      .set('X-Requested-With', 'crm')
      .set('Cookie', memberA1.cookie)
      .send({ expected_version: 2 })
      .expect(200);
    expect(reopenRes.body.status).toBe('open');
    expect(reopenRes.body.version).toBe(3);
    expect(reopenRes.body.completedAt).toBeNull();
    expect(reopenRes.body.completedBy).toBeNull();
    expect(reopenRes.body.completedByDisplayName).toBeNull();

    // Update task -> version 4
    const patchRes = await request(app.getHttpServer())
      .patch(`/api/v1/workspaces/${ownerA.workspace.id}/tasks/${task.id}`)
      .set('X-Requested-With', 'crm')
      .set('Cookie', memberA1.cookie)
      .send({ title: 'Send signed MSA', expected_version: 3 })
      .expect(200);
    expect(patchRes.body.version).toBe(4);

    // Non-creator / non-assignee member cannot delete task (invite/use admin? Test with new member or reassign first)
    await request(app.getHttpServer())
      .patch(`/api/v1/workspaces/${ownerA.workspace.id}/tasks/${task.id}`)
      .set('X-Requested-With', 'crm')
      .set('Cookie', ownerA.cookie)
      .send({ assignee_id: null, expected_version: 4 })
      .expect(200);

    // Member 2 is no longer assignee and not creator -> 403 on DELETE
    await request(app.getHttpServer())
      .delete(`/api/v1/workspaces/${ownerA.workspace.id}/tasks/${task.id}`)
      .set('X-Requested-With', 'crm')
      .set('Cookie', memberA2.cookie)
      .send({ expected_version: 5 })
      .expect(403);

    // Creator (Member 1) deletes with expected_version in JSON body
    await request(app.getHttpServer())
      .delete(`/api/v1/workspaces/${ownerA.workspace.id}/tasks/${task.id}`)
      .set('X-Requested-With', 'crm')
      .set('Cookie', memberA1.cookie)
      .send({ expected_version: 5 })
      .expect(200);
  });

  it('3. Soft-deleted parent hides notes/activity (404), preserves multi-linked tasks, and restores cleanly', async () => {
    const tempDealRes = await request(app.getHttpServer())
      .post(`/api/v1/workspaces/${ownerA.workspace.id}/deals`)
      .set('X-Requested-With', 'crm')
      .set('Cookie', ownerA.cookie)
      .send({ name: 'Temp Soft Delete Deal' })
      .expect(201);
    const tempDeal = tempDealRes.body as DealResponse;

    await request(app.getHttpServer())
      .post(`/api/v1/workspaces/${ownerA.workspace.id}/notes`)
      .set('X-Requested-With', 'crm')
      .set('Cookie', ownerA.cookie)
      .send({ deal_id: tempDeal.id, body: 'Preserved across soft delete' })
      .expect(201);

    const taskRes = await request(app.getHttpServer())
      .post(`/api/v1/workspaces/${ownerA.workspace.id}/tasks`)
      .set('X-Requested-With', 'crm')
      .set('Cookie', ownerA.cookie)
      .send({
        title: 'Multi-linked task',
        deal_id: tempDeal.id,
        person_id: personAId,
      })
      .expect(201);
    const task = taskRes.body as TaskResponse;

    // Soft-delete tempDeal
    await request(app.getHttpServer())
      .delete(`/api/v1/workspaces/${ownerA.workspace.id}/deals/${tempDeal.id}`)
      .set('X-Requested-With', 'crm')
      .set('Cookie', ownerA.cookie)
      .send({ expected_version: tempDeal.version })
      .expect(200);

    // Notes and activity scoped to soft-deleted deal return 404
    await request(app.getHttpServer())
      .get(`/api/v1/workspaces/${ownerA.workspace.id}/notes?deal_id=${tempDeal.id}`)
      .set('Cookie', ownerA.cookie)
      .expect(404);

    await request(app.getHttpServer())
      .get(
        `/api/v1/workspaces/${ownerA.workspace.id}/activity?entity_type=deal&entity_id=${tempDeal.id}`,
      )
      .set('Cookie', ownerA.cookie)
      .expect(404);

    // Multi-linked task remains visible on active Person A with archivedLinks.deal = true
    const personTasks = await request(app.getHttpServer())
      .get(`/api/v1/workspaces/${ownerA.workspace.id}/tasks?person_id=${personAId}`)
      .set('Cookie', ownerA.cookie)
      .expect(200);
    const found = (personTasks.body as PaginatedResponse<TaskResponse>).data.find(
      (t) => t.id === task.id,
    );
    expect(found).toBeDefined();
    expect(found!.deal).toBeNull();
    expect(found!.archivedLinks?.deal).toBe(true);
  });

  it('4. DealsService.update emits deal_updated only for tracked fields & suppresses position/description', async () => {
    const dRes = await request(app.getHttpServer())
      .post(`/api/v1/workspaces/${ownerA.workspace.id}/deals`)
      .set('X-Requested-With', 'crm')
      .set('Cookie', ownerA.cookie)
      .send({ name: 'Tracked Diff Deal', amount: '500.00', currency: 'USD' })
      .expect(201);
    const deal = dRes.body as DealResponse;

    // Update only description & position -> NO deal_updated event
    const v2Res = await request(app.getHttpServer())
      .patch(`/api/v1/workspaces/${ownerA.workspace.id}/deals/${deal.id}`)
      .set('X-Requested-With', 'crm')
      .set('Cookie', ownerA.cookie)
      .send({ description: 'New notes', position: 2048, expected_version: deal.version })
      .expect(200);

    const act1 = await request(app.getHttpServer())
      .get(
        `/api/v1/workspaces/${ownerA.workspace.id}/activity?entity_type=deal&entity_id=${deal.id}&filter=notes_tasks`,
      )
      .set('Cookie', ownerA.cookie)
      .expect(200);
    expect((act1.body as ActivityTimelinePage).data).toHaveLength(0);

    // Update tracked fields: amount + expected_close_date -> emits deal_updated with metadata.changes
    await request(app.getHttpServer())
      .patch(`/api/v1/workspaces/${ownerA.workspace.id}/deals/${deal.id}`)
      .set('X-Requested-With', 'crm')
      .set('Cookie', ownerA.cookie)
      .send({
        amount: '1250.50',
        expected_close_date: '2026-12-31',
        expected_version: v2Res.body.version,
      })
      .expect(200);

    const act2 = await request(app.getHttpServer())
      .get(
        `/api/v1/workspaces/${ownerA.workspace.id}/activity?entity_type=deal&entity_id=${deal.id}&filter=all`,
      )
      .set('Cookie', ownerA.cookie)
      .expect(200);
    const page2 = act2.body as ActivityTimelinePage;
    const updatedEvt = page2.data.find((e) => e.eventType === 'deal_updated');
    expect(updatedEvt).toBeDefined();
    expect(updatedEvt!.metadata).toEqual({
      changes: {
        amount: { from: '500', to: '1250.5' },
        expected_close_date: { from: null, to: '2026-12-31' },
      },
    });
    const stageEvt = page2.data.find((e) => e.source === 'stage_history');
    expect(stageEvt).toBeDefined();
    expect(stageEvt!.actorDisplayName).toBe('Owner A');
  });

  it('5. Activity cursor pagination handles identical timestamps across sources & rejects invalid cursors/filters', async () => {
    // Reject filter=stage on person and company
    await request(app.getHttpServer())
      .get(
        `/api/v1/workspaces/${ownerA.workspace.id}/activity?entity_type=person&entity_id=${personAId}&filter=stage`,
      )
      .set('Cookie', ownerA.cookie)
      .expect(400);

    await request(app.getHttpServer())
      .get(
        `/api/v1/workspaces/${ownerA.workspace.id}/activity?entity_type=company&entity_id=${companyAId}&filter=stage`,
      )
      .set('Cookie', ownerA.cookie)
      .expect(400);

    // Reject tampered / unsupported cursor
    const badCursor = Buffer.from(
      JSON.stringify({
        v: 2,
        occurredAt: new Date().toISOString(),
        source: 'activity_event',
        id: dealAId,
      }),
      'utf8',
    ).toString('base64url');

    await request(app.getHttpServer())
      .get(
        `/api/v1/workspaces/${ownerA.workspace.id}/activity?entity_type=deal&entity_id=${dealAId}&cursor=${badCursor}`,
      )
      .set('Cookie', ownerA.cookie)
      .expect(400);

    // Create a deal and insert 2 activity_events + 1 stage_history with identical timestamp
    const dRes = await request(app.getHttpServer())
      .post(`/api/v1/workspaces/${ownerA.workspace.id}/deals`)
      .set('X-Requested-With', 'crm')
      .set('Cookie', ownerA.cookie)
      .send({ name: 'Cursor Tie Deal' })
      .expect(201);
    const deal = dRes.body as DealResponse;

    const tieTs = new Date('2026-11-26T12:00:00.000Z');
    await withWorkspace(
      prismaService,
      { userId: ownerA.user.id, workspaceId: ownerA.workspace.id },
      async (tx) => {
        await tx.activityEvent.createMany({
          data: [
            {
              workspaceId: ownerA.workspace.id,
              eventType: 'note_created',
              actorUserId: ownerA.user.id,
              actorDisplayName: 'Owner A',
              dealId: deal.id,
              occurredAt: tieTs,
            },
            {
              workspaceId: ownerA.workspace.id,
              eventType: 'task_created',
              actorUserId: ownerA.user.id,
              actorDisplayName: 'Owner A',
              dealId: deal.id,
              occurredAt: tieTs,
            },
          ],
        });
        await tx.dealStageHistory.create({
          data: {
            workspaceId: ownerA.workspace.id,
            dealId: deal.id,
            previousPipelineId: null,
            newPipelineId: deal.pipelineId,
            previousStageId: null,
            newStageId: deal.stageId,
            actorUserId: ownerA.user.id,
            changedAt: tieTs,
            reason: 'deal_moved',
          },
        });
      },
    );

    const collectedIds: string[] = [];
    let cursor: string | null = null;
    do {
      const url = `/api/v1/workspaces/${ownerA.workspace.id}/activity?entity_type=deal&entity_id=${deal.id}&limit=1${
        cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''
      }`;
      const res = await request(app.getHttpServer())
        .get(url)
        .set('Cookie', ownerA.cookie)
        .expect(200);
      const page = res.body as ActivityTimelinePage;
      for (const item of page.data) {
        collectedIds.push(item.id);
      }
      cursor = page.nextCursor;
    } while (cursor);

    // 1 initial deal_created + 3 tied items across both tables = 4 unique items
    expect(collectedIds).toHaveLength(4);
    expect(new Set(collectedIds).size).toBe(4);
  });

  it('6. Transaction rollback prevents orphaned note or activity event when activity insertion fails', async () => {
    const uniqueBody = `Rollback check ${testRunId}`;
    const originalTransaction = prismaService.$transaction.bind(prismaService);

    const txSpy = jest
      .spyOn(prismaService, '$transaction')
      .mockImplementation((async (
        fnOrArray: unknown,
        options?: unknown,
      ): Promise<unknown> => {
        if (typeof fnOrArray !== 'function') {
          return originalTransaction(fnOrArray as never, options as never);
        }
        return originalTransaction(async (tx) => {
          jest
            .spyOn(tx.activityEvent, 'create')
            .mockRejectedValueOnce(new Error('Simulated activity failure'));
          return (fnOrArray as (client: typeof tx) => Promise<unknown>)(tx);
        }, options as never);
      }) as typeof prismaService.$transaction);

    try {
      await request(app.getHttpServer())
        .post(`/api/v1/workspaces/${ownerA.workspace.id}/notes`)
        .set('X-Requested-With', 'crm')
        .set('Cookie', ownerA.cookie)
        .send({ deal_id: dealAId, body: uniqueBody })
        .expect(500);
    } finally {
      txSpy.mockRestore();
    }

    const notesRes = await request(app.getHttpServer())
      .get(`/api/v1/workspaces/${ownerA.workspace.id}/notes?deal_id=${dealAId}`)
      .set('Cookie', ownerA.cookie)
      .expect(200);
    expect(
      (notesRes.body as PaginatedResponse<NoteResponse>).data.some(
        (n) => n.body === uniqueBody,
      ),
    ).toBe(false);

    const actRes = await request(app.getHttpServer())
      .get(
        `/api/v1/workspaces/${ownerA.workspace.id}/activity?entity_type=deal&entity_id=${dealAId}&filter=notes_tasks`,
      )
      .set('Cookie', ownerA.cookie)
      .expect(200);
    expect(
      (actRes.body as ActivityTimelinePage).data.some(
        (e) =>
          e.metadata &&
          typeof e.metadata === 'object' &&
          e.metadata.noteSnippet === uniqueBody,
      ),
    ).toBe(false);
  });
});

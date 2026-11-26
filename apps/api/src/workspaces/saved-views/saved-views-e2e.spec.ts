import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import cookieParser from 'cookie-parser';
import * as express from 'express';
import { Client } from 'pg';
import { AppModule } from '../../app.module';
import { HttpExceptionFilter } from '../../common/filters/http-exception.filter';
import { SessionService } from '../../auth/session.service';
import { RateLimitService } from '../../common/services/rate-limit.service';
import { PrismaService } from '../../prisma/prisma.service';
import { SavedViewResponse } from '@crm/shared';

interface UserWorkspaceContext {
  user: { id: string; email: string; name: string };
  workspace: { id: string; name: string; slug: string };
  cookie: string;
}

interface MemberContext {
  user: { id: string; email: string; name: string };
  cookie: string;
}

describe('Milestone 2 Phase 2H.2 — Saved Views Backend APIs E2E Suite', () => {
  let app: INestApplication;
  let rateLimitService: RateLimitService;
  let ownerDbClient: Client;
  let prismaService: PrismaService;

  const testRunId = Date.now();
  const testUsersToClean: string[] = [];
  const testWorkspaceIdsToClean: string[] = [];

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
        workspaceName,
      })
      .expect(201);

    testWorkspaceIdsToClean.push(res.body.workspace.id);
    return {
      user: res.body.user,
      workspace: res.body.workspace,
      cookie: getCookie(res),
    };
  }

  async function addMember(
    workspaceId: string,
    email: string,
    name: string,
    role: 'admin' | 'member',
  ): Promise<MemberContext> {
    const reg = await registerUser(email, name, `${name} Dummy ${testRunId}`);
    await ownerDbClient.query(
      `INSERT INTO workspace_members (workspace_id, user_id, role)
       VALUES ($1::uuid, $2::uuid, $3::workspace_role)
       ON CONFLICT (workspace_id, user_id) DO UPDATE SET role = EXCLUDED.role`,
      [workspaceId, reg.user.id, role],
    );
    return { user: reg.user, cookie: reg.cookie };
  }

  let ownerA: UserWorkspaceContext;
  let adminA: MemberContext;
  let memberA1: MemberContext;
  let memberA2: MemberContext;
  let ownerB: UserWorkspaceContext;

  let pipelineAId: string;
  let pipelineBId: string;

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
      `2h2-owner-a-${testRunId}@example.com`,
      'Owner A',
      `2H2 Workspace A ${testRunId}`,
    );
    adminA = await addMember(
      ownerA.workspace.id,
      `2h2-admin-a-${testRunId}@example.com`,
      'Admin A',
      'admin',
    );
    memberA1 = await addMember(
      ownerA.workspace.id,
      `2h2-member-a1-${testRunId}@example.com`,
      'Member A1',
      'member',
    );
    memberA2 = await addMember(
      ownerA.workspace.id,
      `2h2-member-a2-${testRunId}@example.com`,
      'Member A2',
      'member',
    );
    ownerB = await registerUser(
      `2h2-owner-b-${testRunId}@example.com`,
      'Owner B',
      `2H2 Workspace B ${testRunId}`,
    );

    const pARes = await request(app.getHttpServer())
      .get(`/api/v1/workspaces/${ownerA.workspace.id}/pipelines`)
      .set('Cookie', ownerA.cookie)
      .expect(200);
    pipelineAId = pARes.body[0].id;

    const pBRes = await request(app.getHttpServer())
      .get(`/api/v1/workspaces/${ownerB.workspace.id}/pipelines`)
      .set('Cookie', ownerB.cookie)
      .expect(200);
    pipelineBId = pBRes.body[0].id;
  }, 30000);

  afterAll(async () => {
    try {
      if (testWorkspaceIdsToClean.length > 0) {
        await ownerDbClient.query(
          `DELETE FROM workspaces WHERE id = ANY($1::uuid[])`,
          [testWorkspaceIdsToClean],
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

  it('1. CRUD lifecycle, visibility restrictions, attribution snapshot, and 404 isolation', async () => {
    // Ordinary member cannot create workspace view
    await request(app.getHttpServer())
      .post(`/api/v1/workspaces/${ownerA.workspace.id}/saved-views`)
      .set('X-Requested-With', 'crm')
      .set('Cookie', memberA1.cookie)
      .send({
        object_type: 'person',
        name: 'Member Shared Attempt',
        visibility: 'workspace',
        config: { v: 1 },
      })
      .expect(403);

    // Ordinary member creates personal view
    const personalRes = await request(app.getHttpServer())
      .post(`/api/v1/workspaces/${ownerA.workspace.id}/saved-views`)
      .set('X-Requested-With', 'crm')
      .set('Cookie', memberA1.cookie)
      .send({
        object_type: 'person',
        name: 'Member A1 Private Leads',
        visibility: 'personal',
        config: {
          v: 1,
          search: 'acme',
          sort_by: 'first_name',
          sort_order: 'asc',
          filters: [{ field: 'email', op: 'contains', value: '@acme.com' }],
          column_visibility: { phone: false },
        },
      })
      .expect(201);

    const personalView = personalRes.body as SavedViewResponse;
    expect(personalView.version).toBe(1);
    expect(personalView.ownerUserId).toBe(memberA1.user.id);
    expect(personalView.creatorDisplayName).toBe('Member A1');

    // Admin creates workspace view on deals
    const sharedRes = await request(app.getHttpServer())
      .post(`/api/v1/workspaces/${ownerA.workspace.id}/saved-views`)
      .set('X-Requested-With', 'crm')
      .set('Cookie', adminA.cookie)
      .send({
        object_type: 'deal',
        name: 'Shared Open Deals',
        visibility: 'workspace',
        config: {
          v: 1,
          view_mode: 'table',
          pipeline_id: pipelineAId,
          sort_by: 'amount',
          sort_order: 'desc',
          filters: [{ field: 'amount', op: 'gt', value: '5000' }],
          column_visibility: { lossReason: false },
        },
      })
      .expect(201);

    const sharedView = sharedRes.body as SavedViewResponse;
    expect(sharedView.visibility).toBe('workspace');

    // memberA1 lists person views -> sees their personal view
    const listA1Person = await request(app.getHttpServer())
      .get(`/api/v1/workspaces/${ownerA.workspace.id}/saved-views?object_type=person`)
      .set('Cookie', memberA1.cookie)
      .expect(200);
    expect(listA1Person.body.data.map((v: SavedViewResponse) => v.id)).toContain(
      personalView.id,
    );

    // memberA2 lists person views -> does NOT see memberA1's personal view
    const listA2Person = await request(app.getHttpServer())
      .get(`/api/v1/workspaces/${ownerA.workspace.id}/saved-views?object_type=person`)
      .set('Cookie', memberA2.cookie)
      .expect(200);
    expect(listA2Person.body.data.map((v: SavedViewResponse) => v.id)).not.toContain(
      personalView.id,
    );

    // memberA2 and even ownerA get 404 when reading memberA1's personal view directly
    await request(app.getHttpServer())
      .get(`/api/v1/workspaces/${ownerA.workspace.id}/saved-views/${personalView.id}`)
      .set('Cookie', memberA2.cookie)
      .expect(404);
    await request(app.getHttpServer())
      .get(`/api/v1/workspaces/${ownerA.workspace.id}/saved-views/${personalView.id}`)
      .set('Cookie', ownerA.cookie)
      .expect(404);

    // memberA2 CAN list and read workspace-visible deal view
    const listA2Deal = await request(app.getHttpServer())
      .get(`/api/v1/workspaces/${ownerA.workspace.id}/saved-views?object_type=deal`)
      .set('Cookie', memberA2.cookie)
      .expect(200);
    expect(listA2Deal.body.data.map((v: SavedViewResponse) => v.id)).toContain(
      sharedView.id,
    );
    await request(app.getHttpServer())
      .get(`/api/v1/workspaces/${ownerA.workspace.id}/saved-views/${sharedView.id}`)
      .set('Cookie', memberA2.cookie)
      .expect(200);

    // memberA2 cannot edit or delete workspace view (403)
    await request(app.getHttpServer())
      .patch(`/api/v1/workspaces/${ownerA.workspace.id}/saved-views/${sharedView.id}`)
      .set('X-Requested-With', 'crm')
      .set('Cookie', memberA2.cookie)
      .send({ name: 'Hijacked', expected_version: 1 })
      .expect(403);
    await request(app.getHttpServer())
      .delete(`/api/v1/workspaces/${ownerA.workspace.id}/saved-views/${sharedView.id}`)
      .set('X-Requested-With', 'crm')
      .set('Cookie', memberA2.cookie)
      .send({ expected_version: 1 })
      .expect(403);

    // memberA1 cannot promote own personal view to workspace (403)
    await request(app.getHttpServer())
      .patch(`/api/v1/workspaces/${ownerA.workspace.id}/saved-views/${personalView.id}`)
      .set('X-Requested-With', 'crm')
      .set('Cookie', memberA1.cookie)
      .send({ visibility: 'workspace', expected_version: 1 })
      .expect(403);

    // ownerA cannot downgrade workspace view to personal (400)
    await request(app.getHttpServer())
      .patch(`/api/v1/workspaces/${ownerA.workspace.id}/saved-views/${sharedView.id}`)
      .set('X-Requested-With', 'crm')
      .set('Cookie', ownerA.cookie)
      .send({ visibility: 'personal', expected_version: 1 })
      .expect(400);

    // Admin promotes own personal view to workspace (200)
    const adminPersonal = await request(app.getHttpServer())
      .post(`/api/v1/workspaces/${ownerA.workspace.id}/saved-views`)
      .set('X-Requested-With', 'crm')
      .set('Cookie', adminA.cookie)
      .send({
        object_type: 'company',
        name: 'Admin Private Companies',
        visibility: 'personal',
        config: { v: 1 },
      })
      .expect(201);

    const promoted = await request(app.getHttpServer())
      .patch(
        `/api/v1/workspaces/${ownerA.workspace.id}/saved-views/${adminPersonal.body.id}`,
      )
      .set('X-Requested-With', 'crm')
      .set('Cookie', adminA.cookie)
      .send({ visibility: 'workspace', expected_version: 1 })
      .expect(200);
    expect(promoted.body.visibility).toBe('workspace');
    expect(promoted.body.version).toBe(2);

    // Cleanup
    await request(app.getHttpServer())
      .delete(`/api/v1/workspaces/${ownerA.workspace.id}/saved-views/${personalView.id}`)
      .set('X-Requested-With', 'crm')
      .set('Cookie', memberA1.cookie)
      .send({ expected_version: 1 })
      .expect(200);
  });

  it('2. Optimistic concurrency: stale expected_version returns 409 STALE_VERSION on PATCH, concurrent PATCH, and DELETE', async () => {
    const createRes = await request(app.getHttpServer())
      .post(`/api/v1/workspaces/${ownerA.workspace.id}/saved-views`)
      .set('X-Requested-With', 'crm')
      .set('Cookie', ownerA.cookie)
      .send({
        object_type: 'company',
        name: 'Concurrent Shared View',
        visibility: 'workspace',
        config: { v: 1 },
      })
      .expect(201);

    const viewId = createRes.body.id as string;

    // Concurrent updates with expected_version: 1 -> one wins (200), one fails (409 STALE_VERSION)
    const [r1, r2] = await Promise.all([
      request(app.getHttpServer())
        .patch(`/api/v1/workspaces/${ownerA.workspace.id}/saved-views/${viewId}`)
        .set('X-Requested-With', 'crm')
        .set('Cookie', ownerA.cookie)
        .send({ name: 'Update One', expected_version: 1 }),
      request(app.getHttpServer())
        .patch(`/api/v1/workspaces/${ownerA.workspace.id}/saved-views/${viewId}`)
        .set('X-Requested-With', 'crm')
        .set('Cookie', adminA.cookie)
        .send({ name: 'Update Two', expected_version: 1 }),
    ]);

    const statuses = [r1.status, r2.status].sort((a, b) => a - b);
    expect(statuses).toEqual([200, 409]);
    const conflictRes = r1.status === 409 ? r1 : r2;
    expect(conflictRes.body.error.details.reason).toBe('STALE_VERSION');

    // Delete with stale version 1 fails (409 STALE_VERSION)
    const staleDel = await request(app.getHttpServer())
      .delete(`/api/v1/workspaces/${ownerA.workspace.id}/saved-views/${viewId}`)
      .set('X-Requested-With', 'crm')
      .set('Cookie', adminA.cookie)
      .send({ expected_version: 1 })
      .expect(409);
    expect(staleDel.body.error.details.reason).toBe('STALE_VERSION');

    // Delete with current version 2 succeeds
    await request(app.getHttpServer())
      .delete(`/api/v1/workspaces/${ownerA.workspace.id}/saved-views/${viewId}`)
      .set('X-Requested-With', 'crm')
      .set('Cookie', adminA.cookie)
      .send({ expected_version: 2 })
      .expect(200);
  });

  it('3. Server-side custom field validation: active accepted, archived/foreign/incompatible/deal-custom rejected', async () => {
    // Create active + archived custom fields in Workspace A, and active field in Workspace B
    const activeNumField = await request(app.getHttpServer())
      .post(`/api/v1/workspaces/${ownerA.workspace.id}/field-definitions`)
      .set('X-Requested-With', 'crm')
      .set('Cookie', ownerA.cookie)
      .send({
        object: 'person',
        key: 'lead_score',
        label: 'Lead Score',
        type: 'number',
      })
      .expect(201);

    const archivedField = await request(app.getHttpServer())
      .post(`/api/v1/workspaces/${ownerA.workspace.id}/field-definitions`)
      .set('X-Requested-With', 'crm')
      .set('Cookie', ownerA.cookie)
      .send({
        object: 'person',
        key: 'legacy_tier',
        label: 'Legacy Tier',
        type: 'text',
      })
      .expect(201);

    await request(app.getHttpServer())
      .delete(
        `/api/v1/workspaces/${ownerA.workspace.id}/field-definitions/${archivedField.body.id}`,
      )
      .set('X-Requested-With', 'crm')
      .set('Cookie', ownerA.cookie)
      .expect(200);

    await request(app.getHttpServer())
      .post(`/api/v1/workspaces/${ownerB.workspace.id}/field-definitions`)
      .set('X-Requested-With', 'crm')
      .set('Cookie', ownerB.cookie)
      .send({
        object: 'person',
        key: 'wsb_only_field',
        label: 'WS B Only',
        type: 'text',
      })
      .expect(201);

    // Active custom field with compatible operator + sort + column visibility succeeds
    const validCustom = await request(app.getHttpServer())
      .post(`/api/v1/workspaces/${ownerA.workspace.id}/saved-views`)
      .set('X-Requested-With', 'crm')
      .set('Cookie', memberA1.cookie)
      .send({
        object_type: 'person',
        name: 'High Lead Score',
        visibility: 'personal',
        config: {
          v: 1,
          sort_by: 'lead_score',
          sort_order: 'desc',
          filters: [{ field: 'lead_score', op: 'gt', value: 75 }],
          column_visibility: { cf_lead_score: true, phone: false },
        },
      })
      .expect(201);
    expect(validCustom.body.config.sort_by).toBe('lead_score');
    expect(activeNumField.body.key).toBe('lead_score');

    // Archived custom field rejected
    await request(app.getHttpServer())
      .post(`/api/v1/workspaces/${ownerA.workspace.id}/saved-views`)
      .set('X-Requested-With', 'crm')
      .set('Cookie', memberA1.cookie)
      .send({
        object_type: 'person',
        name: 'Archived Field Filter',
        visibility: 'personal',
        config: {
          v: 1,
          filters: [{ field: 'legacy_tier', op: 'eq', value: 'gold' }],
        },
      })
      .expect(400);

    // Foreign workspace custom field rejected
    await request(app.getHttpServer())
      .post(`/api/v1/workspaces/${ownerA.workspace.id}/saved-views`)
      .set('X-Requested-With', 'crm')
      .set('Cookie', memberA1.cookie)
      .send({
        object_type: 'person',
        name: 'Foreign Field Filter',
        visibility: 'personal',
        config: {
          v: 1,
          filters: [{ field: 'wsb_only_field', op: 'eq', value: 'x' }],
        },
      })
      .expect(400);

    // Incompatible operator on number custom field (contains) rejected
    await request(app.getHttpServer())
      .post(`/api/v1/workspaces/${ownerA.workspace.id}/saved-views`)
      .set('X-Requested-With', 'crm')
      .set('Cookie', memberA1.cookie)
      .send({
        object_type: 'person',
        name: 'Bad Operator',
        visibility: 'personal',
        config: {
          v: 1,
          filters: [{ field: 'lead_score', op: 'contains', value: '7' }],
        },
      })
      .expect(400);

    // Invalid column_visibility key rejected
    await request(app.getHttpServer())
      .post(`/api/v1/workspaces/${ownerA.workspace.id}/saved-views`)
      .set('X-Requested-With', 'crm')
      .set('Cookie', memberA1.cookie)
      .send({
        object_type: 'person',
        name: 'Bad Column Key',
        visibility: 'personal',
        config: {
          v: 1,
          column_visibility: { cf_unknown_col: false },
        },
      })
      .expect(400);

    // Deal custom field rejected and foreign pipeline_id rejected
    await request(app.getHttpServer())
      .post(`/api/v1/workspaces/${ownerA.workspace.id}/saved-views`)
      .set('X-Requested-With', 'crm')
      .set('Cookie', ownerA.cookie)
      .send({
        object_type: 'deal',
        name: 'Deal Custom Reject',
        visibility: 'personal',
        config: {
          v: 1,
          column_visibility: { cf_lead_score: true },
        },
      })
      .expect(400);

    await request(app.getHttpServer())
      .post(`/api/v1/workspaces/${ownerA.workspace.id}/saved-views`)
      .set('X-Requested-With', 'crm')
      .set('Cookie', ownerA.cookie)
      .send({
        object_type: 'deal',
        name: 'Foreign Pipeline Reject',
        visibility: 'personal',
        config: {
          v: 1,
          pipeline_id: pipelineBId,
        },
      })
      .expect(400);
  });

  it('4. Cross-workspace isolation and stewardship after shared-view creator leaves', async () => {
    const sharedByAdmin = await request(app.getHttpServer())
      .post(`/api/v1/workspaces/${ownerA.workspace.id}/saved-views`)
      .set('X-Requested-With', 'crm')
      .set('Cookie', adminA.cookie)
      .send({
        object_type: 'company',
        name: 'Surviving Shared View',
        visibility: 'workspace',
        config: { v: 1 },
      })
      .expect(201);

    const viewId = sharedByAdmin.body.id as string;

    // Owner B cannot access Workspace A routes
    await request(app.getHttpServer())
      .get(`/api/v1/workspaces/${ownerA.workspace.id}/saved-views?object_type=company`)
      .set('Cookie', ownerB.cookie)
      .expect(403);
    await request(app.getHttpServer())
      .get(`/api/v1/workspaces/${ownerA.workspace.id}/saved-views/${viewId}`)
      .set('Cookie', ownerB.cookie)
      .expect(403);

    // Admin A leaves Workspace A -> owner_user_id becomes NULL, creatorDisplayName preserved, Owner A can still update & delete it
    await request(app.getHttpServer())
      .post(`/api/v1/workspaces/${ownerA.workspace.id}/members/leave`)
      .set('X-Requested-With', 'crm')
      .set('Cookie', adminA.cookie)
      .expect(200);

    const afterLeaveGet = await request(app.getHttpServer())
      .get(`/api/v1/workspaces/${ownerA.workspace.id}/saved-views/${viewId}`)
      .set('Cookie', ownerA.cookie)
      .expect(200);
    expect(afterLeaveGet.body.ownerUserId).toBeNull();
    expect(afterLeaveGet.body.creatorDisplayName).toBe('Admin A');

    const ownerUpdated = await request(app.getHttpServer())
      .patch(`/api/v1/workspaces/${ownerA.workspace.id}/saved-views/${viewId}`)
      .set('X-Requested-With', 'crm')
      .set('Cookie', ownerA.cookie)
      .send({ name: 'Steward Updated View', expected_version: 1 })
      .expect(200);
    expect(ownerUpdated.body.version).toBe(2);

    await request(app.getHttpServer())
      .delete(`/api/v1/workspaces/${ownerA.workspace.id}/saved-views/${viewId}`)
      .set('X-Requested-With', 'crm')
      .set('Cookie', ownerA.cookie)
      .send({ expected_version: 2 })
      .expect(200);
  });
});

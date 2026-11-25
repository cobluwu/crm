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
import { PipelineResponse, PipelineStageResponse } from '@crm/shared';

interface UserWorkspaceContext {
  user: { id: string; email: string; name: string };
  workspace: { id: string; name: string; slug: string };
  cookie: string;
}

interface MemberContext {
  user: { id: string; email: string; name: string };
  cookie: string;
}

describe('Milestone 2 Phase 2B — Pipeline Management API E2E Suite', () => {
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
      });

    expect(res.status).toBe(201);
    return {
      user: res.body.user,
      workspace: res.body.workspace,
      cookie: getCookie(res),
    };
  }

  async function addMember(
    workspaceId: string,
    memberEmail: string,
    memberName: string,
    role: 'admin' | 'member',
  ): Promise<MemberContext> {
    await rateLimitService.resetKeysWithPrefix('*');
    testUsersToClean.push(memberEmail.toLowerCase());
    const regRes = await request(app.getHttpServer())
      .post('/api/v1/auth/register')
      .set('X-Requested-With', 'crm')
      .send({
        email: memberEmail,
        password: 'Password123!',
        name: memberName,
        workspace_name: `${memberName} Dummy`,
      });
    expect(regRes.status).toBe(201);

    await ownerDbClient.query(
      `INSERT INTO workspace_members (workspace_id, user_id, role)
       VALUES ($1, $2, $3)
       ON CONFLICT (workspace_id, user_id) DO UPDATE SET role = EXCLUDED.role`,
      [workspaceId, regRes.body.user.id, role],
    );

    return {
      user: regRes.body.user,
      cookie: getCookie(regRes),
    };
  }

  async function insertDealViaWorkspace(params: {
    userId: string;
    workspaceId: string;
    pipelineId: string;
    stageId: string;
    name: string;
    position?: number;
    closedAt?: Date | null;
    deletedAt?: Date | null;
  }): Promise<string> {
    return withWorkspace(
      prismaService,
      { userId: params.userId, workspaceId: params.workspaceId },
      async (tx) => {
        const created = await tx.deal.create({
          data: {
            workspaceId: params.workspaceId,
            pipelineId: params.pipelineId,
            stageId: params.stageId,
            name: params.name,
            position: params.position ?? 0,
            currency: 'USD',
            createdBy: params.userId,
            closedAt: params.closedAt ?? null,
            deletedAt: params.deletedAt ?? null,
          },
        });
        return created.id;
      },
    );
  }

  beforeAll(async () => {
    ownerDbClient = new Client({
      connectionString:
        process.env.MIGRATION_DATABASE_URL ||
        'postgresql://crm_owner:crm_owner_secret@localhost:5433/crm_dev',
    });
    await ownerDbClient.connect();

    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleFixture.createNestApplication();
    app.use(cookieParser());
    app.use(express.json({ limit: '100kb' }));
    app.use(express.urlencoded({ extended: true, limit: '100kb' }));
    app.setGlobalPrefix('api/v1');
    app.useGlobalFilters(new HttpExceptionFilter());

    prismaService = app.get(PrismaService);
    rateLimitService = app.get(RateLimitService);
    rateLimitService.setPrefix(`crm:test:2b:${testRunId}:`);
    await rateLimitService.resetKeysWithPrefix('*');

    await app.init();
  });

  afterAll(async () => {
    if (testUsersToClean.length > 0) {
      const userRows = await ownerDbClient.query(
        'SELECT id FROM users WHERE lower(email) = ANY($1::text[])',
        [testUsersToClean],
      );
      const userIds = userRows.rows.map((r) => r.id);
      if (userIds.length > 0) {
        const wsRows = await ownerDbClient.query(
          'SELECT DISTINCT workspace_id FROM workspace_members WHERE user_id = ANY($1::uuid[])',
          [userIds],
        );
        const wsIds = wsRows.rows.map((r) => r.workspace_id);

        if (wsIds.length > 0) {
          await ownerDbClient.query(
            'DELETE FROM deal_stage_history WHERE workspace_id = ANY($1::uuid[])',
            [wsIds],
          );
          await ownerDbClient.query(
            'DELETE FROM deal_people WHERE workspace_id = ANY($1::uuid[])',
            [wsIds],
          );
          await ownerDbClient.query(
            'DELETE FROM deals WHERE workspace_id = ANY($1::uuid[])',
            [wsIds],
          );
          await ownerDbClient.query(
            'DELETE FROM pipeline_stages WHERE workspace_id = ANY($1::uuid[])',
            [wsIds],
          );
          await ownerDbClient.query(
            'DELETE FROM pipelines WHERE workspace_id = ANY($1::uuid[])',
            [wsIds],
          );
          await ownerDbClient.query(
            'DELETE FROM people WHERE workspace_id = ANY($1::uuid[])',
            [wsIds],
          );
          await ownerDbClient.query(
            'DELETE FROM companies WHERE workspace_id = ANY($1::uuid[])',
            [wsIds],
          );
          await ownerDbClient.query(
            'DELETE FROM field_definitions WHERE workspace_id = ANY($1::uuid[])',
            [wsIds],
          );
          await ownerDbClient.query(
            'DELETE FROM workspaces WHERE id = ANY($1::uuid[])',
            [wsIds],
          );
        }

        await ownerDbClient.query('DELETE FROM users WHERE id = ANY($1::uuid[])', [
          userIds,
        ]);
      }
    }

    await rateLimitService.resetKeysWithPrefix('*');
    await ownerDbClient.end();
    await app.close();
  });

  describe('1. Pipelines CRUD, Default Uniqueness & Concurrency', () => {
    let ownerA: UserWorkspaceContext;
    let adminA: MemberContext;
    let memberA: MemberContext;
    let defaultPipelineId: string;
    let customPipelineId: string;

    beforeAll(async () => {
      ownerA = await registerUser(
        `owner_p1_${testRunId}@test.com`,
        'Owner P1',
        'Pipeline Alpha',
      );
      adminA = await addMember(
        ownerA.workspace.id,
        `admin_p1_${testRunId}@test.com`,
        'Admin P1',
        'admin',
      );
      memberA = await addMember(
        ownerA.workspace.id,
        `member_p1_${testRunId}@test.com`,
        'Member P1',
        'member',
      );
    });

    it('1.1 newly registered workspace has default Sales Pipeline with 6 seeded stages', async () => {
      const res = await request(app.getHttpServer())
        .get(`/api/v1/workspaces/${ownerA.workspace.id}/pipelines`)
        .set('Cookie', memberA.cookie);

      expect(res.status).toBe(200);
      expect(Array.isArray(res.body)).toBe(true);
      expect(res.body).toHaveLength(1);

      const sales: PipelineResponse = res.body[0];
      defaultPipelineId = sales.id;
      expect(sales.name).toBe('Sales Pipeline');
      expect(sales.isDefault).toBe(true);
      expect(sales.workspaceId).toBe(ownerA.workspace.id);
      expect(sales.dealCount).toBe(0);
      expect(sales.stages).toHaveLength(6);
      expect(sales.stages!.map((s) => [s.name, s.stageType, s.probability])).toEqual([
        ['Lead', 'open', 10],
        ['Qualified', 'open', 25],
        ['Proposal', 'open', 50],
        ['Negotiation', 'open', 80],
        ['Closed Won', 'won', 100],
        ['Closed Lost', 'lost', 0],
      ]);
    });

    it('1.2 admin can create pipeline with default template stages (sparse 1024 spacing) and custom stages', async () => {
      const createDefaultStages = await request(app.getHttpServer())
        .post(`/api/v1/workspaces/${ownerA.workspace.id}/pipelines`)
        .set('X-Requested-With', 'crm')
        .set('Cookie', adminA.cookie)
        .send({
          name: '  Enterprise Pipeline  ',
          description: '  Large accounts  ',
        });

      expect(createDefaultStages.status).toBe(201);
      const ent: PipelineResponse = createDefaultStages.body;
      customPipelineId = ent.id;
      expect(ent.name).toBe('Enterprise Pipeline');
      expect(ent.description).toBe('Large accounts');
      expect(ent.isDefault).toBe(false);
      expect(ent.createdBy).toBe(adminA.user.id);
      expect(ent.stages!.map((s) => s.position)).toEqual([
        1024, 2048, 3072, 4096, 5120, 6144,
      ]);

      const createCustomStages = await request(app.getHttpServer())
        .post(`/api/v1/workspaces/${ownerA.workspace.id}/pipelines`)
        .set('X-Requested-With', 'crm')
        .set('Cookie', ownerA.cookie)
        .send({
          name: 'Partnerships',
          stages: [
            { name: 'Intro', color: 'blue', stage_type: 'open', probability: 20 },
            { name: 'Signed', color: 'green', stage_type: 'won' },
            { name: 'Declined', color: 'red', stage_type: 'lost' },
          ],
        });

      expect(createCustomStages.status).toBe(201);
      const ptn: PipelineResponse = createCustomStages.body;
      expect(ptn.stages!.map((s) => [s.name, s.probability, s.position])).toEqual([
        ['Intro', 20, 1024],
        ['Signed', 100, 2048],
        ['Declined', 0, 3072],
      ]);
    });

    it('1.3 retrieves single pipeline with stages and rejects invalid/non-existent IDs cleanly', async () => {
      const getRes = await request(app.getHttpServer())
        .get(
          `/api/v1/workspaces/${ownerA.workspace.id}/pipelines/${customPipelineId}`,
        )
        .set('Cookie', memberA.cookie);

      expect(getRes.status).toBe(200);
      expect(getRes.body.id).toBe(customPipelineId);
      expect(getRes.body.stages).toHaveLength(6);

      const badId = await request(app.getHttpServer())
        .get(`/api/v1/workspaces/${ownerA.workspace.id}/pipelines/not-a-uuid`)
        .set('Cookie', memberA.cookie);
      expect(badId.status).toBe(400);

      const missingId = await request(app.getHttpServer())
        .get(
          `/api/v1/workspaces/${ownerA.workspace.id}/pipelines/018f6e80-8b1e-7b2c-8a3d-4e5f6a7b8c9d`,
        )
        .set('Cookie', memberA.cookie);
      expect(missingId.status).toBe(404);
    });

    it('1.4 enforces case-insensitive unique pipeline names and supports updates + optimistic conflict', async () => {
      // Case-insensitive duplicate on create -> 409
      const dupCreate = await request(app.getHttpServer())
        .post(`/api/v1/workspaces/${ownerA.workspace.id}/pipelines`)
        .set('X-Requested-With', 'crm')
        .set('Cookie', ownerA.cookie)
        .send({ name: 'enterprise pipeline' });
      expect(dupCreate.status).toBe(409);

      // Update name + description -> 200
      const getBefore = await request(app.getHttpServer())
        .get(
          `/api/v1/workspaces/${ownerA.workspace.id}/pipelines/${customPipelineId}`,
        )
        .set('Cookie', adminA.cookie);
      const staleUpdatedAt = getBefore.body.updatedAt;

      const patchRes = await request(app.getHttpServer())
        .patch(
          `/api/v1/workspaces/${ownerA.workspace.id}/pipelines/${customPipelineId}`,
        )
        .set('X-Requested-With', 'crm')
        .set('Cookie', adminA.cookie)
        .send({
          name: '  Strategic Accounts ',
          description: null,
          expected_updated_at: staleUpdatedAt,
        });
      expect(patchRes.status).toBe(200);
      expect(patchRes.body.name).toBe('Strategic Accounts');
      expect(patchRes.body.description).toBeNull();

      // Stale expected_updated_at -> 409 Conflict (no overwrite)
      const stalePatch = await request(app.getHttpServer())
        .patch(
          `/api/v1/workspaces/${ownerA.workspace.id}/pipelines/${customPipelineId}`,
        )
        .set('X-Requested-With', 'crm')
        .set('Cookie', ownerA.cookie)
        .send({
          name: 'Should Not Overwrite',
          expected_updated_at: staleUpdatedAt,
        });
      expect(stalePatch.status).toBe(409);

      // Case-insensitive duplicate on rename -> 409
      const dupRename = await request(app.getHttpServer())
        .patch(
          `/api/v1/workspaces/${ownerA.workspace.id}/pipelines/${customPipelineId}`,
        )
        .set('X-Requested-With', 'crm')
        .set('Cookie', adminA.cookie)
        .send({
          name: 'SALES PIPELINE',
          expected_updated_at: patchRes.body.updatedAt,
        });
      expect(dupRename.status).toBe(409);
    });

    it('1.5 switches default pipeline atomically, blocks unsetting default, and maintains single default under concurrency', async () => {
      const preList = await request(app.getHttpServer())
        .get(`/api/v1/workspaces/${ownerA.workspace.id}/pipelines`)
        .set('Cookie', ownerA.cookie);
      const currentDefault = (preList.body as PipelineResponse[]).find(
        (p) => p.id === defaultPipelineId,
      )!;
      const customTarget = (preList.body as PipelineResponse[]).find(
        (p) => p.id === customPipelineId,
      )!;

      // Cannot unset is_default directly on current default
      const unsetDefault = await request(app.getHttpServer())
        .patch(
          `/api/v1/workspaces/${ownerA.workspace.id}/pipelines/${defaultPipelineId}`,
        )
        .set('X-Requested-With', 'crm')
        .set('Cookie', ownerA.cookie)
        .send({
          is_default: false,
          expected_updated_at: currentDefault.updatedAt,
        });
      expect(unsetDefault.status).toBe(409);

      // Switch default via PATCH
      const setViaPatch = await request(app.getHttpServer())
        .patch(
          `/api/v1/workspaces/${ownerA.workspace.id}/pipelines/${customPipelineId}`,
        )
        .set('X-Requested-With', 'crm')
        .set('Cookie', ownerA.cookie)
        .send({
          is_default: true,
          expected_updated_at: customTarget.updatedAt,
        });
      expect(setViaPatch.status).toBe(200);
      expect(setViaPatch.body.isDefault).toBe(true);

      // Fire 5 concurrent default-switch + default-create requests
      const listNow = await request(app.getHttpServer())
        .get(`/api/v1/workspaces/${ownerA.workspace.id}/pipelines`)
        .set('Cookie', ownerA.cookie);
      const allPipelines = listNow.body as PipelineResponse[];
      const nonDefaultThird = allPipelines[2]!;

      const concurrentOps = [
        request(app.getHttpServer())
          .post(
            `/api/v1/workspaces/${ownerA.workspace.id}/pipelines/${allPipelines[0]!.id}/default`,
          )
          .set('X-Requested-With', 'crm')
          .set('Cookie', ownerA.cookie),
        request(app.getHttpServer())
          .post(
            `/api/v1/workspaces/${ownerA.workspace.id}/pipelines/${allPipelines[1]!.id}/default`,
          )
          .set('X-Requested-With', 'crm')
          .set('Cookie', adminA.cookie),
        request(app.getHttpServer())
          .patch(
            `/api/v1/workspaces/${ownerA.workspace.id}/pipelines/${nonDefaultThird.id}`,
          )
          .set('X-Requested-With', 'crm')
          .set('Cookie', ownerA.cookie)
          .send({
            is_default: true,
            expected_updated_at: nonDefaultThird.updatedAt,
          }),
        request(app.getHttpServer())
          .post(`/api/v1/workspaces/${ownerA.workspace.id}/pipelines`)
          .set('X-Requested-With', 'crm')
          .set('Cookie', ownerA.cookie)
          .send({ name: 'Concurrent Default A', is_default: true }),
        request(app.getHttpServer())
          .post(`/api/v1/workspaces/${ownerA.workspace.id}/pipelines`)
          .set('X-Requested-With', 'crm')
          .set('Cookie', adminA.cookie)
          .send({ name: 'Concurrent Default B', is_default: true }),
      ];

      const results = await Promise.all(concurrentOps);
      for (const r of results) {
        expect([200, 201]).toContain(r.status);
      }

      const afterList = await request(app.getHttpServer())
        .get(`/api/v1/workspaces/${ownerA.workspace.id}/pipelines`)
        .set('Cookie', ownerA.cookie);
      const defaults = (afterList.body as PipelineResponse[]).filter(
        (p) => p.isDefault,
      );
      expect(defaults).toHaveLength(1);
    });
  });

  describe('2. Pipeline Archiving, Default Handoff, Deal Reassignment & Name Reuse', () => {
    let owner: UserWorkspaceContext;
    let pDefaultId: string;
    let pSalesStages: PipelineStageResponse[];
    let pSecond: PipelineResponse;
    let pThird: PipelineResponse;

    beforeAll(async () => {
      owner = await registerUser(
        `owner_p2_${testRunId}@test.com`,
        'Owner P2',
        'Archive Corp',
      );

      const initialList = await request(app.getHttpServer())
        .get(`/api/v1/workspaces/${owner.workspace.id}/pipelines`)
        .set('Cookie', owner.cookie);
      const first: PipelineResponse = initialList.body[0];
      pDefaultId = first.id;
      pSalesStages = first.stages!;

      const res2 = await request(app.getHttpServer())
        .post(`/api/v1/workspaces/${owner.workspace.id}/pipelines`)
        .set('X-Requested-With', 'crm')
        .set('Cookie', owner.cookie)
        .send({ name: 'Mid-Market' });
      pSecond = res2.body;

      const res3 = await request(app.getHttpServer())
        .post(`/api/v1/workspaces/${owner.workspace.id}/pipelines`)
        .set('X-Requested-With', 'crm')
        .set('Cookie', owner.cookie)
        .send({ name: 'Channel' });
      pThird = res3.body;
    });

    it('2.1 rejects archiving pipeline with active deals unless reassignment destination supplied', async () => {
      const openStage = pThird.stages!.find((s) => s.stageType === 'open')!;
      await insertDealViaWorkspace({
        userId: owner.user.id,
        workspaceId: owner.workspace.id,
        pipelineId: pThird.id,
        stageId: openStage.id,
        name: 'Channel Deal 1',
      });

      const failRes = await request(app.getHttpServer())
        .delete(`/api/v1/workspaces/${owner.workspace.id}/pipelines/${pThird.id}`)
        .set('X-Requested-With', 'crm')
        .set('Cookie', owner.cookie);

      expect(failRes.status).toBe(409);
      expect(failRes.body.error.details.reason).toBe('PIPELINE_IN_USE');
      expect(failRes.body.error.details.activeDealCount).toBe(1);
    });

    it('2.2 atomically reassigns deals + writes deal_stage_history when archiving pipeline, and allows archived name reuse', async () => {
      const targetOpen = pSecond.stages!.find((s) => s.stageType === 'open')!;
      const targetWon = pSecond.stages!.find((s) => s.stageType === 'won')!;
      const srcLead = pThird.stages!.find((s) => s.name === 'Lead')!;
      const srcProposal = pThird.stages!.find((s) => s.name === 'Proposal')!;

      const deal2Id = await insertDealViaWorkspace({
        userId: owner.user.id,
        workspaceId: owner.workspace.id,
        pipelineId: pThird.id,
        stageId: srcProposal.id,
        name: 'Channel Deal 2',
      });

      // Also insert an already soft-deleted deal (should NOT block or be moved)
      await insertDealViaWorkspace({
        userId: owner.user.id,
        workspaceId: owner.workspace.id,
        pipelineId: pThird.id,
        stageId: srcLead.id,
        name: 'Deleted Deal',
        deletedAt: new Date(),
      });

      const archiveRes = await request(app.getHttpServer())
        .delete(`/api/v1/workspaces/${owner.workspace.id}/pipelines/${pThird.id}`)
        .set('X-Requested-With', 'crm')
        .set('Cookie', owner.cookie)
        .send({
          reassign_to_pipeline_id: pSecond.id,
          default_target_stage_id: targetOpen.id,
          stage_mappings: {
            [srcProposal.id]: targetWon.id,
          },
        });

      expect(archiveRes.status).toBe(200);
      expect(archiveRes.body.success).toBe(true);
      expect(archiveRes.body.movedDeals).toBe(2);

      // Verify Channel is gone from active list
      const getArchived = await request(app.getHttpServer())
        .get(`/api/v1/workspaces/${owner.workspace.id}/pipelines/${pThird.id}`)
        .set('Cookie', owner.cookie);
      expect(getArchived.status).toBe(404);

      // Verify deal_stage_history recorded and closedAt updated on won deal
      await withWorkspace(
        prismaService,
        { userId: owner.user.id, workspaceId: owner.workspace.id },
        async (tx) => {
          const deal2 = await tx.deal.findUniqueOrThrow({ where: { id: deal2Id } });
          expect(deal2.pipelineId).toBe(pSecond.id);
          expect(deal2.stageId).toBe(targetWon.id);
          expect(deal2.closedAt).not.toBeNull();
          expect(deal2.version).toBe(2);

          const history = await tx.dealStageHistory.findMany({
            where: { workspaceId: owner.workspace.id, dealId: deal2Id },
          });
          expect(history).toHaveLength(1);
          expect(history[0]!.previousPipelineId).toBe(pThird.id);
          expect(history[0]!.newPipelineId).toBe(pSecond.id);
          expect(history[0]!.previousStageId).toBe(srcProposal.id);
          expect(history[0]!.newStageId).toBe(targetWon.id);
          expect(history[0]!.reason).toBe('pipeline_archived_reassignment');
          expect(history[0]!.actorUserId).toBe(owner.user.id);
        },
      );

      // Reusing archived pipeline name succeeds
      const reuseRes = await request(app.getHttpServer())
        .post(`/api/v1/workspaces/${owner.workspace.id}/pipelines`)
        .set('X-Requested-With', 'crm')
        .set('Cookie', owner.cookie)
        .send({ name: 'channel' });
      expect(reuseRes.status).toBe(201);
    });

    it('2.3 promotes replacement default on archiving default pipeline and blocks archiving last pipeline', async () => {
      // Move remaining active deals or archive without active deals in default pipeline
      // Reject archiving with archived replacement pipeline (pThird is archived)
      const invalidRepl = await request(app.getHttpServer())
        .delete(
          `/api/v1/workspaces/${owner.workspace.id}/pipelines/${pDefaultId}`,
        )
        .set('X-Requested-With', 'crm')
        .set('Cookie', owner.cookie)
        .send({ new_default_pipeline_id: pThird.id });
      expect(invalidRepl.status).toBe(400);

      // Reject reassigning deals to an archived destination pipeline
      const archivedDest = await request(app.getHttpServer())
        .delete(
          `/api/v1/workspaces/${owner.workspace.id}/pipelines/${pSecond.id}`,
        )
        .set('X-Requested-With', 'crm')
        .set('Cookie', owner.cookie)
        .send({ reassign_to_pipeline_id: pThird.id });
      expect(archivedDest.status).toBe(400);

      // Reject self as replacement
      const selfRepl = await request(app.getHttpServer())
        .delete(
          `/api/v1/workspaces/${owner.workspace.id}/pipelines/${pDefaultId}`,
        )
        .set('X-Requested-With', 'crm')
        .set('Cookie', owner.cookie)
        .send({ new_default_pipeline_id: pDefaultId });
      expect(selfRepl.status).toBe(400);

      // Archive default pipeline -> automatically promotes oldest remaining active (pSecond)
      expect(pSalesStages.length).toBeGreaterThan(0);
      const delDefault = await request(app.getHttpServer())
        .delete(
          `/api/v1/workspaces/${owner.workspace.id}/pipelines/${pDefaultId}`,
        )
        .set('X-Requested-With', 'crm')
        .set('Cookie', owner.cookie);

      expect(delDefault.status).toBe(200);
      expect(delDefault.body.newDefaultPipelineId).toBe(pSecond.id);

      const listNow = await request(app.getHttpServer())
        .get(`/api/v1/workspaces/${owner.workspace.id}/pipelines`)
        .set('Cookie', owner.cookie);
      const remaining = listNow.body as PipelineResponse[];
      expect(remaining.find((p) => p.id === pSecond.id)!.isDefault).toBe(true);

      // Archive all but one (reassigning pSecond deals to explicit replacement default)
      const reusedChannel = remaining.find(
        (p) => p.name.toLowerCase() === 'channel',
      )!;
      const extraP = await request(app.getHttpServer())
        .post(`/api/v1/workspaces/${owner.workspace.id}/pipelines`)
        .set('X-Requested-With', 'crm')
        .set('Cookie', owner.cookie)
        .send({ name: 'Explicit Default Target' });
      expect(extraP.status).toBe(201);

      const archSecond = await request(app.getHttpServer())
        .delete(
          `/api/v1/workspaces/${owner.workspace.id}/pipelines/${pSecond.id}`,
        )
        .set('X-Requested-With', 'crm')
        .set('Cookie', owner.cookie)
        .send({
          reassign_to_pipeline_id: reusedChannel.id,
          default_target_stage_id: reusedChannel.stages![0]!.id,
          new_default_pipeline_id: extraP.body.id,
        });
      expect(archSecond.status).toBe(200);
      expect(archSecond.body.newDefaultPipelineId).toBe(extraP.body.id);

      const archChannel = await request(app.getHttpServer())
        .delete(
          `/api/v1/workspaces/${owner.workspace.id}/pipelines/${reusedChannel.id}`,
        )
        .set('X-Requested-With', 'crm')
        .set('Cookie', owner.cookie)
        .send({
          reassign_to_pipeline_id: extraP.body.id,
          default_target_stage_id: extraP.body.stages[0].id,
        });
      expect(archChannel.status).toBe(200);

      // Deleting sole remaining pipeline -> 409 LAST_PIPELINE
      const archLast = await request(app.getHttpServer())
        .delete(
          `/api/v1/workspaces/${owner.workspace.id}/pipelines/${extraP.body.id}`,
        )
        .set('X-Requested-With', 'crm')
        .set('Cookie', owner.cookie);
      expect(archLast.status).toBe(409);
      expect(archLast.body.error.details.reason).toBe('LAST_PIPELINE');
    });
  });

  describe('3. Stage Management, Probabilities, Reordering, Sparse Rebalancing & Archival', () => {
    let owner: UserWorkspaceContext;
    let pipeline: PipelineResponse;
    let secondPipeline: PipelineResponse;

    beforeAll(async () => {
      owner = await registerUser(
        `owner_s1_${testRunId}@test.com`,
        'Owner S1',
        'Stage Corp',
      );

      const p1 = await request(app.getHttpServer())
        .post(`/api/v1/workspaces/${owner.workspace.id}/pipelines`)
        .set('X-Requested-With', 'crm')
        .set('Cookie', owner.cookie)
        .send({
          name: 'Stage Test Pipeline',
          stages: [
            { name: 'Discovery', stage_type: 'open', probability: 15, color: 'blue' },
            { name: 'Demo', stage_type: 'open', probability: 40, color: 'indigo' },
            { name: 'Won', stage_type: 'won', color: 'green' },
            { name: 'Lost', stage_type: 'lost', color: 'red' },
          ],
        });
      expect(p1.status).toBe(201);
      pipeline = p1.body;

      const p2 = await request(app.getHttpServer())
        .post(`/api/v1/workspaces/${owner.workspace.id}/pipelines`)
        .set('X-Requested-With', 'crm')
        .set('Cookie', owner.cookie)
        .send({ name: 'Other Pipeline' });
      expect(p2.status).toBe(201);
      secondPipeline = p2.body;
    });

    it('3.1 creates stages, enforces case-insensitive unique names within pipeline, and validates won/lost probabilities', async () => {
      // Create open stage appended (+1024)
      const createOpen = await request(app.getHttpServer())
        .post(
          `/api/v1/workspaces/${owner.workspace.id}/pipelines/${pipeline.id}/stages`,
        )
        .set('X-Requested-With', 'crm')
        .set('Cookie', owner.cookie)
        .send({
          name: '  Legal Review  ',
          stage_type: 'open',
          probability: 85,
          color: 'purple',
        });
      expect(createOpen.status).toBe(201);
      expect(createOpen.body.name).toBe('Legal Review');
      expect(createOpen.body.position).toBe(4096 + 1024);

      // Duplicate case-insensitive name in same pipeline -> 409
      const dupStage = await request(app.getHttpServer())
        .post(
          `/api/v1/workspaces/${owner.workspace.id}/pipelines/${pipeline.id}/stages`,
        )
        .set('X-Requested-With', 'crm')
        .set('Cookie', owner.cookie)
        .send({ name: 'discovery', stage_type: 'open', probability: 10 });
      expect(dupStage.status).toBe(409);

      // Invalid probabilities on create
      const badProbOver = await request(app.getHttpServer())
        .post(
          `/api/v1/workspaces/${owner.workspace.id}/pipelines/${pipeline.id}/stages`,
        )
        .set('X-Requested-With', 'crm')
        .set('Cookie', owner.cookie)
        .send({ name: 'Over', stage_type: 'open', probability: 101 });
      expect(badProbOver.status).toBe(400);

      const badWon = await request(app.getHttpServer())
        .post(
          `/api/v1/workspaces/${owner.workspace.id}/pipelines/${pipeline.id}/stages`,
        )
        .set('X-Requested-With', 'crm')
        .set('Cookie', owner.cookie)
        .send({ name: 'Bad Won', stage_type: 'won', probability: 90 });
      expect(badWon.status).toBe(400);

      const badLost = await request(app.getHttpServer())
        .post(
          `/api/v1/workspaces/${owner.workspace.id}/pipelines/${pipeline.id}/stages`,
        )
        .set('X-Requested-With', 'crm')
        .set('Cookie', owner.cookie)
        .send({ name: 'Bad Lost', stage_type: 'lost', probability: 10 });
      expect(badLost.status).toBe(400);

      // Update won stage probability -> 400
      const wonStage = pipeline.stages!.find((s) => s.stageType === 'won')!;
      const patchWonProb = await request(app.getHttpServer())
        .patch(
          `/api/v1/workspaces/${owner.workspace.id}/pipelines/${pipeline.id}/stages/${wonStage.id}`,
        )
        .set('X-Requested-With', 'crm')
        .set('Cookie', owner.cookie)
        .send({ probability: 50, expected_updated_at: wonStage.updatedAt });
      expect(patchWonProb.status).toBe(400);

      // Update lost stage probability -> 400
      const lostStage = pipeline.stages!.find((s) => s.stageType === 'lost')!;
      const patchLostProb = await request(app.getHttpServer())
        .patch(
          `/api/v1/workspaces/${owner.workspace.id}/pipelines/${pipeline.id}/stages/${lostStage.id}`,
        )
        .set('X-Requested-With', 'crm')
        .set('Cookie', owner.cookie)
        .send({ probability: 25, expected_updated_at: lostStage.updatedAt });
      expect(patchLostProb.status).toBe(400);

      // Update open stage probability + stale version check
      const legalStage: PipelineStageResponse = createOpen.body;
      const patchOk = await request(app.getHttpServer())
        .patch(
          `/api/v1/workspaces/${owner.workspace.id}/pipelines/${pipeline.id}/stages/${legalStage.id}`,
        )
        .set('X-Requested-With', 'crm')
        .set('Cookie', owner.cookie)
        .send({
          probability: 90,
          color: 'teal',
          expected_updated_at: legalStage.updatedAt,
        });
      expect(patchOk.status).toBe(200);
      expect(patchOk.body.probability).toBe(90);

      const patchStale = await request(app.getHttpServer())
        .patch(
          `/api/v1/workspaces/${owner.workspace.id}/pipelines/${pipeline.id}/stages/${legalStage.id}`,
        )
        .set('X-Requested-With', 'crm')
        .set('Cookie', owner.cookie)
        .send({
          probability: 95,
          expected_updated_at: legalStage.updatedAt,
        });
      expect(patchStale.status).toBe(409);
    });

    it('3.2 reorders stages transactionally with 1024 sparse positions and blocks stale/partial/alien IDs', async () => {
      const current = await request(app.getHttpServer())
        .get(`/api/v1/workspaces/${owner.workspace.id}/pipelines/${pipeline.id}`)
        .set('Cookie', owner.cookie);
      const stages: PipelineStageResponse[] = current.body.stages;
      const reversedIds = [...stages].reverse().map((s) => s.id);

      // Reject partial stage IDs -> 409
      const partialRes = await request(app.getHttpServer())
        .post(
          `/api/v1/workspaces/${owner.workspace.id}/pipelines/${pipeline.id}/stages/reorder`,
        )
        .set('X-Requested-With', 'crm')
        .set('Cookie', owner.cookie)
        .send({
          ids: reversedIds.slice(0, 2),
          expected_updated_at: current.body.stagesUpdatedAt,
        });
      expect(partialRes.status).toBe(409);

      // Reject IDs from other pipeline -> 400
      const alienRes = await request(app.getHttpServer())
        .post(
          `/api/v1/workspaces/${owner.workspace.id}/pipelines/${pipeline.id}/stages/reorder`,
        )
        .set('X-Requested-With', 'crm')
        .set('Cookie', owner.cookie)
        .send({
          ids: [...reversedIds.slice(0, stages.length - 1), secondPipeline.stages![0]!.id],
          expected_updated_at: current.body.stagesUpdatedAt,
        });
      expect(alienRes.status).toBe(400);

      // Valid reorder -> 200 with 1024 increments
      const reorderRes = await request(app.getHttpServer())
        .post(
          `/api/v1/workspaces/${owner.workspace.id}/pipelines/${pipeline.id}/stages/reorder`,
        )
        .set('X-Requested-With', 'crm')
        .set('Cookie', owner.cookie)
        .send({
          ids: reversedIds,
          expected_updated_at: current.body.stagesUpdatedAt,
        });

      expect(reorderRes.status).toBe(200);
      expect((reorderRes.body as PipelineStageResponse[]).map((s) => s.id)).toEqual(
        reversedIds,
      );
      expect(
        (reorderRes.body as PipelineStageResponse[]).map((s) => s.position),
      ).toEqual([1024, 2048, 3072, 4096, 5120]);
    });

    it('3.3 exhausts sparse gap on repeated insertions at index 1 and rebalances atomically', async () => {
      const pRes = await request(app.getHttpServer())
        .post(`/api/v1/workspaces/${owner.workspace.id}/pipelines`)
        .set('X-Requested-With', 'crm')
        .set('Cookie', owner.cookie)
        .send({
          name: 'Rebalance Pipeline',
          stages: [
            { name: 'Start', stage_type: 'open', probability: 10 },
            { name: 'End', stage_type: 'won' },
          ],
        });
      expect(pRes.status).toBe(201);
      const rbId: string = pRes.body.id;

      // Insert 11 stages at index 1: gaps halve 1024 -> 512 -> ... -> 1 -> rebalance!
      let rebalanceObserved = false;
      for (let i = 1; i <= 11; i++) {
        const ins = await request(app.getHttpServer())
          .post(`/api/v1/workspaces/${owner.workspace.id}/pipelines/${rbId}/stages`)
          .set('X-Requested-With', 'crm')
          .set('Cookie', owner.cookie)
          .send({
            name: `GapStep ${i}`,
            stage_type: 'open',
            probability: 20,
            position: 1,
          });
        expect(ins.status).toBe(201);
        if (i === 11) {
          const check = await request(app.getHttpServer())
            .get(`/api/v1/workspaces/${owner.workspace.id}/pipelines/${rbId}`)
            .set('Cookie', owner.cookie);
          const positions = (check.body.stages as PipelineStageResponse[]).map(
            (s) => s.position,
          );
          const expected = positions.map((_, idx) => (idx + 1) * 1024);
          expect(positions).toEqual(expected);
          expect(check.body.stages[1].name).toBe('GapStep 11');
          rebalanceObserved = true;
        }
      }
      expect(rebalanceObserved).toBe(true);
    });

    it('3.4 safely archives stages, rejects stage with active deals unless reassigned in same pipeline, and rejects archived/other-pipeline targets', async () => {
      const getP = await request(app.getHttpServer())
        .get(`/api/v1/workspaces/${owner.workspace.id}/pipelines/${pipeline.id}`)
        .set('Cookie', owner.cookie);
      const stages: PipelineStageResponse[] = getP.body.stages;
      const demoStage = stages.find((s) => s.name === 'Demo')!;
      const discoveryStage = stages.find((s) => s.name === 'Discovery')!;
      const legalStage = stages.find((s) => s.name === 'Legal Review')!;

      // Archive empty Legal Review stage -> 200
      const archiveEmpty = await request(app.getHttpServer())
        .delete(
          `/api/v1/workspaces/${owner.workspace.id}/pipelines/${pipeline.id}/stages/${legalStage.id}`,
        )
        .set('X-Requested-With', 'crm')
        .set('Cookie', owner.cookie);
      expect(archiveEmpty.status).toBe(200);
      expect(archiveEmpty.body.movedDeals).toBe(0);

      // Reusing archived stage name succeeds
      const reuseStage = await request(app.getHttpServer())
        .post(
          `/api/v1/workspaces/${owner.workspace.id}/pipelines/${pipeline.id}/stages`,
        )
        .set('X-Requested-With', 'crm')
        .set('Cookie', owner.cookie)
        .send({ name: 'legal review', stage_type: 'open', probability: 75 });
      expect(reuseStage.status).toBe(201);

      // Insert active deal in Demo stage
      const dealId = await insertDealViaWorkspace({
        userId: owner.user.id,
        workspaceId: owner.workspace.id,
        pipelineId: pipeline.id,
        stageId: demoStage.id,
        name: 'Stage Reassign Deal',
      });

      // Cannot change stage_type of Demo while active deal exists -> 409
      const changeTypeWithDeals = await request(app.getHttpServer())
        .patch(
          `/api/v1/workspaces/${owner.workspace.id}/pipelines/${pipeline.id}/stages/${demoStage.id}`,
        )
        .set('X-Requested-With', 'crm')
        .set('Cookie', owner.cookie)
        .send({ stage_type: 'won', expected_updated_at: demoStage.updatedAt });
      expect(changeTypeWithDeals.status).toBe(409);

      // Archive Demo without reassignment -> 409 STAGE_IN_USE
      const noReassign = await request(app.getHttpServer())
        .delete(
          `/api/v1/workspaces/${owner.workspace.id}/pipelines/${pipeline.id}/stages/${demoStage.id}`,
        )
        .set('X-Requested-With', 'crm')
        .set('Cookie', owner.cookie);
      expect(noReassign.status).toBe(409);
      expect(noReassign.body.error.details.reason).toBe('STAGE_IN_USE');

      // Reject archived target stage -> 400
      const archivedTarget = await request(app.getHttpServer())
        .delete(
          `/api/v1/workspaces/${owner.workspace.id}/pipelines/${pipeline.id}/stages/${demoStage.id}`,
        )
        .set('X-Requested-With', 'crm')
        .set('Cookie', owner.cookie)
        .send({ reassign_to_stage_id: legalStage.id });
      expect(archivedTarget.status).toBe(400);

      // Reject target stage from another pipeline -> 400
      const otherPipelineTarget = await request(app.getHttpServer())
        .delete(
          `/api/v1/workspaces/${owner.workspace.id}/pipelines/${pipeline.id}/stages/${demoStage.id}`,
        )
        .set('X-Requested-With', 'crm')
        .set('Cookie', owner.cookie)
        .send({ reassign_to_stage_id: secondPipeline.stages![0]!.id });
      expect(otherPipelineTarget.status).toBe(400);

      // Valid reassignment to Discovery + archive atomically -> 200
      const validReassign = await request(app.getHttpServer())
        .delete(
          `/api/v1/workspaces/${owner.workspace.id}/pipelines/${pipeline.id}/stages/${demoStage.id}`,
        )
        .set('X-Requested-With', 'crm')
        .set('Cookie', owner.cookie)
        .send({ reassign_to_stage_id: discoveryStage.id });

      expect(validReassign.status).toBe(200);
      expect(validReassign.body.movedDeals).toBe(1);

      await withWorkspace(
        prismaService,
        { userId: owner.user.id, workspaceId: owner.workspace.id },
        async (tx) => {
          const moved = await tx.deal.findUniqueOrThrow({ where: { id: dealId } });
          expect(moved.stageId).toBe(discoveryStage.id);
          expect(moved.version).toBe(2);

          const hist = await tx.dealStageHistory.findMany({
            where: { workspaceId: owner.workspace.id, dealId },
          });
          expect(hist).toHaveLength(1);
          expect(hist[0]!.previousStageId).toBe(demoStage.id);
          expect(hist[0]!.newStageId).toBe(discoveryStage.id);
          expect(hist[0]!.reason).toBe('stage_archived_reassignment');
        },
      );

      // Reject archiving last remaining stage in a single-stage pipeline -> 409 LAST_STAGE
      const singleP = await request(app.getHttpServer())
        .post(`/api/v1/workspaces/${owner.workspace.id}/pipelines`)
        .set('X-Requested-With', 'crm')
        .set('Cookie', owner.cookie)
        .send({
          name: 'Single Stage Pipeline',
          stages: [{ name: 'Only Stage', stage_type: 'open', probability: 10 }],
        });
      expect(singleP.status).toBe(201);
      const lastStageId = singleP.body.stages[0].id;

      const archiveLast = await request(app.getHttpServer())
        .delete(
          `/api/v1/workspaces/${owner.workspace.id}/pipelines/${singleP.body.id}/stages/${lastStageId}`,
        )
        .set('X-Requested-With', 'crm')
        .set('Cookie', owner.cookie);
      expect(archiveLast.status).toBe(409);
      expect(archiveLast.body.error.details.reason).toBe('LAST_STAGE');
    });
  });

  describe('4. Security, RBAC, Tenant Isolation & PostgreSQL RLS Verification', () => {
    let ownerA: UserWorkspaceContext;
    let memberA: MemberContext;
    let ownerB: UserWorkspaceContext;
    let pipelineA: PipelineResponse;
    let pipelineB: PipelineResponse;

    beforeAll(async () => {
      ownerA = await registerUser(
        `sec_a_${testRunId}@test.com`,
        'Sec Owner A',
        'Security Alpha',
      );
      memberA = await addMember(
        ownerA.workspace.id,
        `sec_mem_a_${testRunId}@test.com`,
        'Sec Member A',
        'member',
      );
      ownerB = await registerUser(
        `sec_b_${testRunId}@test.com`,
        'Sec Owner B',
        'Security Beta',
      );

      const listA = await request(app.getHttpServer())
        .get(`/api/v1/workspaces/${ownerA.workspace.id}/pipelines`)
        .set('Cookie', ownerA.cookie);
      pipelineA = listA.body[0];

      const listB = await request(app.getHttpServer())
        .get(`/api/v1/workspaces/${ownerB.workspace.id}/pipelines`)
        .set('Cookie', ownerB.cookie);
      pipelineB = listB.body[0];
    });

    it('4.1 crm_app connects without superuser/bypassrls and unset workspace context returns 0 rows', async () => {
      const [role] = await prismaService.$queryRaw<
        Array<{ current_user: string; rolsuper: boolean; rolbypassrls: boolean }>
      >`
        SELECT current_user, rolsuper, rolbypassrls
        FROM pg_roles
        WHERE rolname = current_user
      `;
      expect(role!.current_user).toBe('crm_app');
      expect(role!.rolsuper).toBe(false);
      expect(role!.rolbypassrls).toBe(false);

      const leakedPipelines = await prismaService.pipeline.findMany();
      const leakedStages = await prismaService.pipelineStage.findMany();
      expect(leakedPipelines).toEqual([]);
      expect(leakedStages).toEqual([]);

      await expect(
        prismaService.$executeRaw`
          INSERT INTO pipelines (workspace_id, name, created_by)
          VALUES (${ownerA.workspace.id}::uuid, 'RLS Bypass Attempt', ${ownerA.user.id}::uuid)
        `,
      ).rejects.toThrow();

      // withWorkspace A sees only Workspace A pipelines and 0 of Workspace B
      const visibleList = await request(app.getHttpServer())
        .get(`/api/v1/workspaces/${ownerA.workspace.id}/pipelines`)
        .set('Cookie', ownerA.cookie);
      expect(visibleList.status).toBe(200);
      const visibleIds = (visibleList.body as PipelineResponse[]).map((p) => p.id);
      expect(visibleIds).toContain(pipelineA.id);
      expect(visibleIds).not.toContain(pipelineB.id);
    });

    it('4.2 unauthenticated callers receive 401 and plain members receive 403 on all pipeline/stage writes', async () => {
      const unauthGet = await request(app.getHttpServer()).get(
        `/api/v1/workspaces/${ownerA.workspace.id}/pipelines`,
      );
      expect(unauthGet.status).toBe(401);

      const stageA = pipelineA.stages![0]!;

      expect(
        (
          await request(app.getHttpServer())
            .post(`/api/v1/workspaces/${ownerA.workspace.id}/pipelines`)
            .set('X-Requested-With', 'crm')
            .set('Cookie', memberA.cookie)
            .send({ name: 'Member Attempt' })
        ).status,
      ).toBe(403);

      expect(
        (
          await request(app.getHttpServer())
            .patch(
              `/api/v1/workspaces/${ownerA.workspace.id}/pipelines/${pipelineA.id}`,
            )
            .set('X-Requested-With', 'crm')
            .set('Cookie', memberA.cookie)
            .send({ name: 'Member Hack' })
        ).status,
      ).toBe(403);

      expect(
        (
          await request(app.getHttpServer())
            .post(
              `/api/v1/workspaces/${ownerA.workspace.id}/pipelines/${pipelineA.id}/default`,
            )
            .set('X-Requested-With', 'crm')
            .set('Cookie', memberA.cookie)
        ).status,
      ).toBe(403);

      expect(
        (
          await request(app.getHttpServer())
            .delete(
              `/api/v1/workspaces/${ownerA.workspace.id}/pipelines/${pipelineA.id}`,
            )
            .set('X-Requested-With', 'crm')
            .set('Cookie', memberA.cookie)
        ).status,
      ).toBe(403);

      expect(
        (
          await request(app.getHttpServer())
            .post(
              `/api/v1/workspaces/${ownerA.workspace.id}/pipelines/${pipelineA.id}/stages`,
            )
            .set('X-Requested-With', 'crm')
            .set('Cookie', memberA.cookie)
            .send({ name: 'Member Stage' })
        ).status,
      ).toBe(403);

      expect(
        (
          await request(app.getHttpServer())
            .patch(
              `/api/v1/workspaces/${ownerA.workspace.id}/pipelines/${pipelineA.id}/stages/${stageA.id}`,
            )
            .set('X-Requested-With', 'crm')
            .set('Cookie', memberA.cookie)
            .send({ name: 'Member Edit' })
        ).status,
      ).toBe(403);

      expect(
        (
          await request(app.getHttpServer())
            .post(
              `/api/v1/workspaces/${ownerA.workspace.id}/pipelines/${pipelineA.id}/stages/reorder`,
            )
            .set('X-Requested-With', 'crm')
            .set('Cookie', memberA.cookie)
            .send({ ids: pipelineA.stages!.map((s) => s.id) })
        ).status,
      ).toBe(403);

      expect(
        (
          await request(app.getHttpServer())
            .delete(
              `/api/v1/workspaces/${ownerA.workspace.id}/pipelines/${pipelineA.id}/stages/${stageA.id}`,
            )
            .set('X-Requested-With', 'crm')
            .set('Cookie', memberA.cookie)
        ).status,
      ).toBe(403);
    });

    it('4.3 rejects client-supplied ownership and workspace fields', async () => {
      const injectRes = await request(app.getHttpServer())
        .post(`/api/v1/workspaces/${ownerA.workspace.id}/pipelines`)
        .set('X-Requested-With', 'crm')
        .set('Cookie', ownerA.cookie)
        .send({
          name: 'Injected',
          workspace_id: ownerB.workspace.id,
          created_by: ownerB.user.id,
        });
      expect(injectRes.status).toBe(400);

      const injectStageRes = await request(app.getHttpServer())
        .post(
          `/api/v1/workspaces/${ownerA.workspace.id}/pipelines/${pipelineA.id}/stages`,
        )
        .set('X-Requested-With', 'crm')
        .set('Cookie', ownerA.cookie)
        .send({
          name: 'Injected Stage',
          workspace_id: ownerB.workspace.id,
          pipeline_id: pipelineB.id,
        });
      expect(injectStageRes.status).toBe(400);
    });

    it('4.4 prevents Workspace A from accessing, modifying, or reassigning Workspace B pipelines/stages', async () => {
      // Cross-workspace URL path -> 403
      expect(
        (
          await request(app.getHttpServer())
            .get(`/api/v1/workspaces/${ownerB.workspace.id}/pipelines`)
            .set('Cookie', ownerA.cookie)
        ).status,
      ).toBe(403);

      expect(
        (
          await request(app.getHttpServer())
            .post(
              `/api/v1/workspaces/${ownerB.workspace.id}/pipelines/${pipelineB.id}/stages`,
            )
            .set('X-Requested-With', 'crm')
            .set('Cookie', ownerA.cookie)
            .send({ name: 'Intrusion' })
        ).status,
      ).toBe(403);

      // Workspace B IDs passed under Workspace A path -> 404 (no cross-workspace leak)
      expect(
        (
          await request(app.getHttpServer())
            .get(
              `/api/v1/workspaces/${ownerA.workspace.id}/pipelines/${pipelineB.id}`,
            )
            .set('Cookie', ownerA.cookie)
        ).status,
      ).toBe(404);

      expect(
        (
          await request(app.getHttpServer())
            .patch(
              `/api/v1/workspaces/${ownerA.workspace.id}/pipelines/${pipelineB.id}`,
            )
            .set('X-Requested-With', 'crm')
            .set('Cookie', ownerA.cookie)
            .send({
              name: 'Hijacked',
              expected_updated_at: new Date().toISOString(),
            })
        ).status,
      ).toBe(404);

      expect(
        (
          await request(app.getHttpServer())
            .patch(
              `/api/v1/workspaces/${ownerA.workspace.id}/pipelines/${pipelineB.id}/stages/${pipelineB.stages![0]!.id}`,
            )
            .set('X-Requested-With', 'crm')
            .set('Cookie', ownerA.cookie)
            .send({
              name: 'Hijacked Stage',
              expected_updated_at: new Date().toISOString(),
            })
        ).status,
      ).toBe(404);

      // Reassigning Workspace A pipeline deals to Workspace B pipeline -> 400 (identical to non-existent)
      const secondA = await request(app.getHttpServer())
        .post(`/api/v1/workspaces/${ownerA.workspace.id}/pipelines`)
        .set('X-Requested-With', 'crm')
        .set('Cookie', ownerA.cookie)
        .send({ name: 'Temp A' });
      expect(secondA.status).toBe(201);

      const crossReassign = await request(app.getHttpServer())
        .delete(
          `/api/v1/workspaces/${ownerA.workspace.id}/pipelines/${secondA.body.id}`,
        )
        .set('X-Requested-With', 'crm')
        .set('Cookie', ownerA.cookie)
        .send({
          reassign_to_pipeline_id: pipelineB.id,
          default_target_stage_id: pipelineB.stages![0]!.id,
        });
      expect(crossReassign.status).toBe(400);

      // Same error status as totally unknown UUID (no existence leak)
      const missingReassign = await request(app.getHttpServer())
        .delete(
          `/api/v1/workspaces/${ownerA.workspace.id}/pipelines/${secondA.body.id}`,
        )
        .set('X-Requested-With', 'crm')
        .set('Cookie', ownerA.cookie)
        .send({
          reassign_to_pipeline_id: '018f6e80-8b1e-7b2c-8a3d-4e5f6a7b8c9d',
        });
      expect(missingReassign.status).toBe(400);
    });
  });

  describe('5. Phase 2B Hardening — Concurrency Tokens, Timestamp Formats, Decoupling & Overflow Guard', () => {
    let owner: UserWorkspaceContext;

    function formatAsOffsetPlus0530(isoString: string): string {
      const ms = Date.parse(isoString);
      const offsetMinutes = 330; // +05:30
      const shifted = new Date(ms + offsetMinutes * 60_000);
      const yyyy = shifted.getUTCFullYear();
      const mm = String(shifted.getUTCMonth() + 1).padStart(2, '0');
      const dd = String(shifted.getUTCDate()).padStart(2, '0');
      const hh = String(shifted.getUTCHours()).padStart(2, '0');
      const mi = String(shifted.getUTCMinutes()).padStart(2, '0');
      const ss = String(shifted.getUTCSeconds()).padStart(2, '0');
      const mmm = String(shifted.getUTCMilliseconds()).padStart(3, '0');
      return `${yyyy}-${mm}-${dd}T${hh}:${mi}:${ss}.${mmm}+05:30`;
    }

    beforeAll(async () => {
      owner = await registerUser(
        `hardening_${testRunId}@test.com`,
        'Hardening Owner',
        'Concurrency Corp',
      );
    });

    it('5.1 requires concurrency tokens on update/reorder and accepts equivalent ISO timestamp formats', async () => {
      const pRes = await request(app.getHttpServer())
        .post(`/api/v1/workspaces/${owner.workspace.id}/pipelines`)
        .set('X-Requested-With', 'crm')
        .set('Cookie', owner.cookie)
        .send({ name: 'Format Test Pipeline' });
      expect(pRes.status).toBe(201);
      const pipeline: PipelineResponse = pRes.body;
      const stage0 = pipeline.stages![0]!;

      // Missing expected_updated_at on pipeline update, stage update, and stage reorder -> 400
      expect(
        (
          await request(app.getHttpServer())
            .patch(`/api/v1/workspaces/${owner.workspace.id}/pipelines/${pipeline.id}`)
            .set('X-Requested-With', 'crm')
            .set('Cookie', owner.cookie)
            .send({ name: 'No Token' })
        ).status,
      ).toBe(400);

      expect(
        (
          await request(app.getHttpServer())
            .patch(
              `/api/v1/workspaces/${owner.workspace.id}/pipelines/${pipeline.id}/stages/${stage0.id}`,
            )
            .set('X-Requested-With', 'crm')
            .set('Cookie', owner.cookie)
            .send({ name: 'No Token Stage' })
        ).status,
      ).toBe(400);

      expect(
        (
          await request(app.getHttpServer())
            .post(
              `/api/v1/workspaces/${owner.workspace.id}/pipelines/${pipeline.id}/stages/reorder`,
            )
            .set('X-Requested-With', 'crm')
            .set('Cookie', owner.cookie)
            .send({ ids: pipeline.stages!.map((s) => s.id) })
        ).status,
      ).toBe(400);

      // Invalid timestamp string -> 400
      expect(
        (
          await request(app.getHttpServer())
            .patch(`/api/v1/workspaces/${owner.workspace.id}/pipelines/${pipeline.id}`)
            .set('X-Requested-With', 'crm')
            .set('Cookie', owner.cookie)
            .send({ name: 'Bad TS', expected_updated_at: 'invalid-date' })
        ).status,
      ).toBe(400);

      // Equivalent ISO instant expressed as +05:30 offset succeeds -> 200
      const pipelinePatchOffset = await request(app.getHttpServer())
        .patch(`/api/v1/workspaces/${owner.workspace.id}/pipelines/${pipeline.id}`)
        .set('X-Requested-With', 'crm')
        .set('Cookie', owner.cookie)
        .send({
          name: 'Format Test Updated',
          expected_updated_at: formatAsOffsetPlus0530(String(pipeline.updatedAt)),
        });
      expect(pipelinePatchOffset.status).toBe(200);

      // Equivalent exact zero-millisecond formatting (e.g. without .000Z) via withWorkspace fixed timestamp
      const exactZeroMsIso = '2026-11-25T02:00:00Z';
      await withWorkspace(
        prismaService,
        { userId: owner.user.id, workspaceId: owner.workspace.id },
        async (tx) => {
          await tx.$executeRaw`
            UPDATE pipelines
            SET updated_at = ${'2026-11-25T02:00:00.000Z'}::timestamptz
            WHERE workspace_id = ${owner.workspace.id}::uuid
              AND id = ${pipeline.id}::uuid
          `;
        },
      );
      const zeroMsPatch = await request(app.getHttpServer())
        .patch(`/api/v1/workspaces/${owner.workspace.id}/pipelines/${pipeline.id}`)
        .set('X-Requested-With', 'crm')
        .set('Cookie', owner.cookie)
        .send({
          description: 'Zero-ms normalized check',
          expected_updated_at: exactZeroMsIso,
        });
      expect(zeroMsPatch.status).toBe(200);
    });

    it('5.2 decouples independent pipeline metadata updates from stage mutations without false conflicts', async () => {
      const pRes = await request(app.getHttpServer())
        .post(`/api/v1/workspaces/${owner.workspace.id}/pipelines`)
        .set('X-Requested-With', 'crm')
        .set('Cookie', owner.cookie)
        .send({ name: 'Decoupled Pipeline' });
      expect(pRes.status).toBe(201);
      const initial: PipelineResponse = pRes.body;
      const stageA = initial.stages![0]!;
      const initialPipelineUpdatedAt = initial.updatedAt;
      const initialStagesUpdatedAt = initial.stagesUpdatedAt!;

      // Ensure timestamps differ cleanly from creation ms
      await new Promise((resolve) => setTimeout(resolve, 15));

      // Admin B edits stage probability and adds a stage
      const stageUpdate = await request(app.getHttpServer())
        .patch(
          `/api/v1/workspaces/${owner.workspace.id}/pipelines/${initial.id}/stages/${stageA.id}`,
        )
        .set('X-Requested-With', 'crm')
        .set('Cookie', owner.cookie)
        .send({ probability: 30, expected_updated_at: stageA.updatedAt });
      expect(stageUpdate.status).toBe(200);

      const addedStage = await request(app.getHttpServer())
        .post(`/api/v1/workspaces/${owner.workspace.id}/pipelines/${initial.id}/stages`)
        .set('X-Requested-With', 'crm')
        .set('Cookie', owner.cookie)
        .send({ name: 'Extra Stage', stage_type: 'open', probability: 60 });
      expect(addedStage.status).toBe(201);

      // Admin A renames pipeline using pre-stage-edit pipeline.updatedAt -> succeeds (200)
      const metadataRename = await request(app.getHttpServer())
        .patch(`/api/v1/workspaces/${owner.workspace.id}/pipelines/${initial.id}`)
        .set('X-Requested-With', 'crm')
        .set('Cookie', owner.cookie)
        .send({
          name: 'Decoupled Renamed',
          expected_updated_at: initialPipelineUpdatedAt,
        });
      expect(metadataRename.status).toBe(200);

      // Concurrent reorder using stale pre-stage-edit stagesUpdatedAt -> 409 STALE_VERSION
      const allNowIds = (metadataRename.body as PipelineResponse).stages!.map((s) => s.id);
      const staleReorder = await request(app.getHttpServer())
        .post(
          `/api/v1/workspaces/${owner.workspace.id}/pipelines/${initial.id}/stages/reorder`,
        )
        .set('X-Requested-With', 'crm')
        .set('Cookie', owner.cookie)
        .send({
          ids: [...allNowIds].reverse(),
          expected_updated_at: initialStagesUpdatedAt,
        });
      expect(staleReorder.status).toBe(409);

      // Now rename pipeline again, then reorder using stagesUpdatedAt captured BEFORE that rename -> succeeds (200)
      const stagesTokenBeforeSecondRename = metadataRename.body.stagesUpdatedAt;
      await new Promise((resolve) => setTimeout(resolve, 15));

      const secondRename = await request(app.getHttpServer())
        .patch(`/api/v1/workspaces/${owner.workspace.id}/pipelines/${initial.id}`)
        .set('X-Requested-With', 'crm')
        .set('Cookie', owner.cookie)
        .send({
          description: 'Independent rename',
          expected_updated_at: metadataRename.body.updatedAt,
        });
      expect(secondRename.status).toBe(200);

      const reorderAfterRename = await request(app.getHttpServer())
        .post(
          `/api/v1/workspaces/${owner.workspace.id}/pipelines/${initial.id}/stages/reorder`,
        )
        .set('X-Requested-With', 'crm')
        .set('Cookie', owner.cookie)
        .send({
          ids: [...allNowIds].reverse(),
          expected_updated_at: stagesTokenBeforeSecondRename,
        });
      expect(reorderAfterRename.status).toBe(200);
    });

    it('5.3 rejects stale stage archival and concurrent same-set stage reorders with 409 STALE_VERSION', async () => {
      const pRes = await request(app.getHttpServer())
        .post(`/api/v1/workspaces/${owner.workspace.id}/pipelines`)
        .set('X-Requested-With', 'crm')
        .set('Cookie', owner.cookie)
        .send({ name: 'Stale Stage Tests' });
      expect(pRes.status).toBe(201);
      const p: PipelineResponse = pRes.body;
      const targetStage = p.stages![0]!;

      await new Promise((resolve) => setTimeout(resolve, 15));

      // Edit target stage -> advances its updated_at
      const editStage = await request(app.getHttpServer())
        .patch(
          `/api/v1/workspaces/${owner.workspace.id}/pipelines/${p.id}/stages/${targetStage.id}`,
        )
        .set('X-Requested-With', 'crm')
        .set('Cookie', owner.cookie)
        .send({ probability: 15, expected_updated_at: targetStage.updatedAt });
      expect(editStage.status).toBe(200);

      // Archiving target stage using pre-edit expected_updated_at -> 409 STALE_VERSION
      const staleArchive = await request(app.getHttpServer())
        .delete(
          `/api/v1/workspaces/${owner.workspace.id}/pipelines/${p.id}/stages/${targetStage.id}`,
        )
        .set('X-Requested-With', 'crm')
        .set('Cookie', owner.cookie)
        .send({ expected_updated_at: targetStage.updatedAt });
      expect(staleArchive.status).toBe(409);
      expect(staleArchive.body.error.details.reason).toBe('STALE_VERSION');

      // Archiving with fresh updated_at (plus offset format) -> 200
      const freshArchive = await request(app.getHttpServer())
        .delete(
          `/api/v1/workspaces/${owner.workspace.id}/pipelines/${p.id}/stages/${targetStage.id}`,
        )
        .set('X-Requested-With', 'crm')
        .set('Cookie', owner.cookie)
        .send({
          expected_updated_at: formatAsOffsetPlus0530(String(editStage.body.updatedAt)),
        });
      expect(freshArchive.status).toBe(200);

      // Concurrent same-set reorder race -> first wins (200), second using original stagesUpdatedAt fails (409)
      const fetched = await request(app.getHttpServer())
        .get(`/api/v1/workspaces/${owner.workspace.id}/pipelines/${p.id}`)
        .set('Cookie', owner.cookie);
      const currentStages: PipelineStageResponse[] = fetched.body.stages;
      const sharedToken = fetched.body.stagesUpdatedAt;
      const orderOne = [...currentStages].reverse().map((s) => s.id);
      const orderTwo = [currentStages[1]!.id, currentStages[0]!.id, ...currentStages.slice(2).map((s) => s.id)];

      const [r1, r2] = await Promise.all([
        request(app.getHttpServer())
          .post(`/api/v1/workspaces/${owner.workspace.id}/pipelines/${p.id}/stages/reorder`)
          .set('X-Requested-With', 'crm')
          .set('Cookie', owner.cookie)
          .send({ ids: orderOne, expected_updated_at: sharedToken }),
        request(app.getHttpServer())
          .post(`/api/v1/workspaces/${owner.workspace.id}/pipelines/${p.id}/stages/reorder`)
          .set('X-Requested-With', 'crm')
          .set('Cookie', owner.cookie)
          .send({ ids: orderTwo, expected_updated_at: sharedToken }),
      ]);
      const statuses = [r1.status, r2.status].sort((a, b) => a - b);
      expect(statuses).toEqual([200, 409]);
    });

    it('5.4 guards against INT4 overflow when reassigning deals into a saturated destination stage', async () => {
      const pRes = await request(app.getHttpServer())
        .post(`/api/v1/workspaces/${owner.workspace.id}/pipelines`)
        .set('X-Requested-With', 'crm')
        .set('Cookie', owner.cookie)
        .send({
          name: 'Overflow Guard Pipeline',
          stages: [
            { name: 'Source', stage_type: 'open', probability: 20 },
            { name: 'Saturated Target', stage_type: 'open', probability: 50 },
            { name: 'Won', stage_type: 'won' },
          ],
        });
      expect(pRes.status).toBe(201);
      const pipeline: PipelineResponse = pRes.body;
      const srcStage = pipeline.stages![0]!;
      const saturatedTarget = pipeline.stages![1]!;

      // Seed saturated target with deal near MAX_INT4 and source with deal to move
      await insertDealViaWorkspace({
        userId: owner.user.id,
        workspaceId: owner.workspace.id,
        pipelineId: pipeline.id,
        stageId: saturatedTarget.id,
        name: 'Near Int4 Max Deal',
        position: 2_147_483_000,
      });
      const srcDealId = await insertDealViaWorkspace({
        userId: owner.user.id,
        workspaceId: owner.workspace.id,
        pipelineId: pipeline.id,
        stageId: srcStage.id,
        name: 'Overflow Blocked Deal',
        position: 0,
      });

      const overflowRes = await request(app.getHttpServer())
        .delete(
          `/api/v1/workspaces/${owner.workspace.id}/pipelines/${pipeline.id}/stages/${srcStage.id}`,
        )
        .set('X-Requested-With', 'crm')
        .set('Cookie', owner.cookie)
        .send({ reassign_to_stage_id: saturatedTarget.id });

      expect(overflowRes.status).toBe(409);
      expect(overflowRes.body.error.details.reason).toBe('DEAL_POSITION_OVERFLOW');

      // Verify full rollback: source stage still active and deal untouched
      const afterCheck = await request(app.getHttpServer())
        .get(`/api/v1/workspaces/${owner.workspace.id}/pipelines/${pipeline.id}`)
        .set('Cookie', owner.cookie);
      expect(afterCheck.status).toBe(200);
      expect((afterCheck.body.stages as PipelineStageResponse[]).some((s) => s.id === srcStage.id)).toBe(true);

      await withWorkspace(
        prismaService,
        { userId: owner.user.id, workspaceId: owner.workspace.id },
        async (tx) => {
          const deal = await tx.deal.findUniqueOrThrow({ where: { id: srcDealId } });
          expect(deal.stageId).toBe(srcStage.id);
          expect(deal.version).toBe(1);
        },
      );
    });
  });
});

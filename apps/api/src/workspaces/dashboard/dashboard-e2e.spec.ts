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
import { DashboardSummaryResponse } from '@crm/shared';

interface UserWorkspaceContext {
  user: { id: string; email: string; name: string };
  workspace: { id: string; name: string; slug: string };
  cookie: string;
}

interface StageSummary {
  id: string;
  name: string;
  stageType: 'open' | 'won' | 'lost';
  probability: number;
}

describe('Milestone 2 Phase 2H.4 — Dashboard Backend Aggregation E2E Suite', () => {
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

  let ownerA: UserWorkspaceContext;
  let ownerB: UserWorkspaceContext;
  let defaultPipelineAId: string;
  let defaultStagesA: StageSummary[];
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
      `2h4-owner-a-${testRunId}@example.com`,
      'Owner A',
      `2H4 Workspace A ${testRunId}`,
    );
    ownerB = await registerUser(
      `2h4-owner-b-${testRunId}@example.com`,
      'Owner B',
      `2H4 Workspace B ${testRunId}`,
    );

    const pARes = await request(app.getHttpServer())
      .get(`/api/v1/workspaces/${ownerA.workspace.id}/pipelines`)
      .set('Cookie', ownerA.cookie)
      .expect(200);
    defaultPipelineAId = pARes.body[0].id;
    defaultStagesA = pARes.body[0].stages;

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
        await ownerDbClient.query(
          `DELETE FROM users WHERE email = ANY($1::text[])`,
          [testUsersToClean],
        );
      }
    } finally {
      await ownerDbClient.end();
      await prismaService.$disconnect();
      await app.close();
    }
  });

  async function createDeal(
    ctx: UserWorkspaceContext,
    payload: {
      name: string;
      pipeline_id: string;
      stage_id: string;
      amount?: string | number | null;
      currency?: string;
      expected_close_date?: string | null;
    },
  ): Promise<{ id: string; version: number }> {
    const res = await request(app.getHttpServer())
      .post(`/api/v1/workspaces/${ctx.workspace.id}/deals`)
      .set('X-Requested-With', 'crm')
      .set('Cookie', ctx.cookie)
      .send(payload)
      .expect(201);
    return { id: res.body.id, version: res.body.version };
  }

  it('1. aggregates open & weighted pipeline, expected closing, won revenue, precision, and stage summaries', async () => {
    const leadStage = defaultStagesA.find((s) => s.name === 'Lead')!; // 10%
    const qualifiedStage = defaultStagesA.find((s) => s.name === 'Qualified')!; // 25%
    const proposalStage = defaultStagesA.find((s) => s.name === 'Proposal')!; // 50%
    const wonStage = defaultStagesA.find((s) => s.stageType === 'won')!;
    const lostStage = defaultStagesA.find((s) => s.stageType === 'lost')!;

    // Create a second pipeline with a 33% open stage for precision testing & empty stages
    const customPipelineRes = await request(app.getHttpServer())
      .post(`/api/v1/workspaces/${ownerA.workspace.id}/pipelines`)
      .set('X-Requested-With', 'crm')
      .set('Cookie', ownerA.cookie)
      .send({
        name: 'Precision Pipeline',
        stages: [
          { name: 'Precision Open', stage_type: 'open', probability: 33, color: 'blue' },
          { name: 'Empty Open', stage_type: 'open', probability: 60, color: 'gray' },
          { name: 'Precision Won', stage_type: 'won', probability: 100, color: 'green' },
          { name: 'Precision Lost', stage_type: 'lost', probability: 0, color: 'red' },
        ],
      })
      .expect(201);

    const customPipelineId: string = customPipelineRes.body.id;
    const customStages: StageSummary[] = customPipelineRes.body.stages;
    const precisionOpenStage = customStages.find((s) => s.name === 'Precision Open')!;

    // Also create an archived pipeline & archived stage to confirm exclusion
    const archivedPipelineRes = await request(app.getHttpServer())
      .post(`/api/v1/workspaces/${ownerA.workspace.id}/pipelines`)
      .set('X-Requested-With', 'crm')
      .set('Cookie', ownerA.cookie)
      .send({
        name: 'To Be Archived Pipeline',
        stages: [
          { name: 'Archived Open', stage_type: 'open', probability: 50, color: 'blue' },
          { name: 'Archived Won', stage_type: 'won', probability: 100, color: 'green' },
          { name: 'Archived Lost', stage_type: 'lost', probability: 0, color: 'red' },
        ],
      })
      .expect(201);
    const archivedPipelineId: string = archivedPipelineRes.body.id;
    const archivedOpenStageId: string = archivedPipelineRes.body.stages[0].id;

    await createDeal(ownerA, {
      name: 'Deal in Archived Pipeline',
      pipeline_id: archivedPipelineId,
      stage_id: archivedOpenStageId,
      amount: '9999.00',
      currency: 'USD',
      expected_close_date: '2026-11-15',
    });

    await request(app.getHttpServer())
      .delete(`/api/v1/workspaces/${ownerA.workspace.id}/pipelines/${archivedPipelineId}`)
      .set('X-Requested-With', 'crm')
      .set('Cookie', ownerA.cookie)
      .send({
        expected_updated_at: archivedPipelineRes.body.updatedAt,
        reassign_to_pipeline_id: defaultPipelineAId,
        stage_mappings: {
          [archivedPipelineRes.body.stages[0].id]: leadStage.id,
          [archivedPipelineRes.body.stages[1].id]: wonStage.id,
          [archivedPipelineRes.body.stages[2].id]: lostStage.id,
        },
      })
      .expect(200);

    // Delete that migrated deal so default pipeline stays clean for our exact assertions
    const listArchivedDeal = await request(app.getHttpServer())
      .get(`/api/v1/workspaces/${ownerA.workspace.id}/deals?search=Deal%20in%20Archived`)
      .set('Cookie', ownerA.cookie)
      .expect(200);
    const migratedDeal = listArchivedDeal.body.data[0];
    await request(app.getHttpServer())
      .delete(`/api/v1/workspaces/${ownerA.workspace.id}/deals/${migratedDeal.id}`)
      .set('X-Requested-With', 'crm')
      .set('Cookie', ownerA.cookie)
      .send({ expected_version: migratedDeal.version })
      .expect(200);

    // 1. Open USD deals across multiple stages + float-trap 0.10 + 0.20 + null + zero + out-of-range + soft-deleted
    // Lead (10%): 0.10 USD (expected 2026-11-01 - inclusive start)
    await createDeal(ownerA, {
      name: 'USD Open Lead Boundary Start',
      pipeline_id: defaultPipelineAId,
      stage_id: leadStage.id,
      amount: '0.10',
      currency: 'USD',
      expected_close_date: '2026-11-01',
    });
    // Qualified (25%): 0.20 USD (expected 2026-11-30 - inclusive end)
    await createDeal(ownerA, {
      name: 'USD Open Qualified Boundary End',
      pipeline_id: defaultPipelineAId,
      stage_id: qualifiedStage.id,
      amount: '0.20',
      currency: 'USD',
      expected_close_date: '2026-11-30',
    });
    // Proposal (50%): 100.00 USD (expected 2026-12-05 - outside Nov range)
    await createDeal(ownerA, {
      name: 'USD Open Proposal Next Month',
      pipeline_id: defaultPipelineAId,
      stage_id: proposalStage.id,
      amount: '100.00',
      currency: 'USD',
      expected_close_date: '2026-12-05',
    });
    // Lead (10%): null amount USD (expected 2026-11-15)
    await createDeal(ownerA, {
      name: 'USD Open Unpriced',
      pipeline_id: defaultPipelineAId,
      stage_id: leadStage.id,
      amount: null,
      currency: 'USD',
      expected_close_date: '2026-11-15',
    });
    // Lead (10%): 0.00 USD (expected 2026-11-15) - NOT unpriced
    await createDeal(ownerA, {
      name: 'USD Open Zero',
      pipeline_id: defaultPipelineAId,
      stage_id: leadStage.id,
      amount: '0.00',
      currency: 'USD',
      expected_close_date: '2026-11-15',
    });
    // Soft-deleted open USD deal - must be excluded everywhere
    const deletedOpen = await createDeal(ownerA, {
      name: 'USD Open Deleted',
      pipeline_id: defaultPipelineAId,
      stage_id: proposalStage.id,
      amount: '5000.00',
      currency: 'USD',
      expected_close_date: '2026-11-15',
    });
    await request(app.getHttpServer())
      .delete(`/api/v1/workspaces/${ownerA.workspace.id}/deals/${deletedOpen.id}`)
      .set('X-Requested-With', 'crm')
      .set('Cookie', ownerA.cookie)
      .send({ expected_version: deletedOpen.version })
      .expect(200);

    // 2. Multi-currency + 4-decimal CLF precision in Precision Open (33%)
    await createDeal(ownerA, {
      name: 'CLF Precision 4-Dec',
      pipeline_id: customPipelineId,
      stage_id: precisionOpenStage.id,
      amount: '100.1234',
      currency: 'CLF',
      expected_close_date: '2026-11-20',
    });
    await createDeal(ownerA, {
      name: 'EUR Open Multi',
      pipeline_id: defaultPipelineAId,
      stage_id: proposalStage.id,
      amount: '250.50',
      currency: 'EUR',
      expected_close_date: '2026-11-10',
    });

    // 3. Won & Lost & Reopened lifecycle deals
    // Won USD inside Nov UTC range (2026-11-01T00:00:00.000Z)
    const wonNovStart = await createDeal(ownerA, {
      name: 'USD Won Nov Start',
      pipeline_id: defaultPipelineAId,
      stage_id: wonStage.id,
      amount: '1000.00',
      currency: 'USD',
      expected_close_date: '2026-10-01', // should NOT affect wonRevenue since closed_at is used
    });
    // Won USD at Nov end (2026-11-30T23:59:59.999Z)
    const wonNovEnd = await createDeal(ownerA, {
      name: 'USD Won Nov End',
      pipeline_id: defaultPipelineAId,
      stage_id: wonStage.id,
      amount: '250.25',
      currency: 'USD',
    });
    // Won USD unpriced inside Nov
    const wonNovUnpriced = await createDeal(ownerA, {
      name: 'USD Won Nov Unpriced',
      pipeline_id: defaultPipelineAId,
      stage_id: wonStage.id,
      amount: null,
      currency: 'USD',
    });
    // Won USD outside Nov (2026-12-01T00:00:00.000Z - exclusive upper bound!)
    const wonDecStart = await createDeal(ownerA, {
      name: 'USD Won Dec Start',
      pipeline_id: defaultPipelineAId,
      stage_id: wonStage.id,
      amount: '777.00',
      currency: 'USD',
    });
    // Won EUR inside Nov
    const wonEurNov = await createDeal(ownerA, {
      name: 'EUR Won Nov',
      pipeline_id: defaultPipelineAId,
      stage_id: wonStage.id,
      amount: '500.00',
      currency: 'EUR',
    });
    // Lost deal - must NEVER appear in wonRevenue or openPipeline
    const lostDeal = await createDeal(ownerA, {
      name: 'USD Lost Deal',
      pipeline_id: defaultPipelineAId,
      stage_id: lostStage.id,
      amount: '400.00',
      currency: 'USD',
    });
    // Transition lost -> won via move endpoint: must update closed_at and appear in wonRevenue
    const lostToWon = await createDeal(ownerA, {
      name: 'USD Lost To Won',
      pipeline_id: defaultPipelineAId,
      stage_id: lostStage.id,
      amount: '300.00',
      currency: 'USD',
    });
    // Reopened won deal: won -> open clears closed_at and moves it to openPipeline
    const reopenedDeal = await createDeal(ownerA, {
      name: 'USD Reopened From Won',
      pipeline_id: defaultPipelineAId,
      stage_id: wonStage.id,
      amount: '800.00',
      currency: 'USD',
      expected_close_date: '2026-12-20',
    });

    // Set deterministic UTC closed_at timestamps for the won/lost deals via ownerDbClient with RLS context
    await ownerDbClient.query('BEGIN');
    await ownerDbClient.query(
      `SELECT set_config('app.user_id', $1, true), set_config('app.workspace_id', $2, true)`,
      [ownerA.user.id, ownerA.workspace.id],
    );
    await ownerDbClient.query(
      `UPDATE deals SET closed_at = '2026-11-01T00:00:00.000Z'::timestamptz WHERE id = $1::uuid`,
      [wonNovStart.id],
    );
    await ownerDbClient.query(
      `UPDATE deals SET closed_at = '2026-11-30T23:59:59.999Z'::timestamptz WHERE id = $1::uuid`,
      [wonNovEnd.id],
    );
    await ownerDbClient.query(
      `UPDATE deals SET closed_at = '2026-11-15T12:00:00.000Z'::timestamptz WHERE id = $1::uuid`,
      [wonNovUnpriced.id],
    );
    await ownerDbClient.query(
      `UPDATE deals SET closed_at = '2026-12-01T00:00:00.000Z'::timestamptz WHERE id = $1::uuid`,
      [wonDecStart.id],
    );
    await ownerDbClient.query(
      `UPDATE deals SET closed_at = '2026-11-10T08:00:00.000Z'::timestamptz WHERE id = $1::uuid`,
      [wonEurNov.id],
    );
    await ownerDbClient.query(
      `UPDATE deals SET closed_at = '2026-11-10T08:00:00.000Z'::timestamptz WHERE id = $1::uuid`,
      [lostDeal.id],
    );
    await ownerDbClient.query(
      `UPDATE deals SET closed_at = '2026-10-05T08:00:00.000Z'::timestamptz WHERE id = $1::uuid`,
      [lostToWon.id],
    );
    await ownerDbClient.query('COMMIT');

    // Move lostToWon -> wonStage (updates closed_at to now; we'll set it to Nov 2026 to be deterministic)
    const movedToWonRes = await request(app.getHttpServer())
      .post(`/api/v1/workspaces/${ownerA.workspace.id}/deals/${lostToWon.id}/move`)
      .set('X-Requested-With', 'crm')
      .set('Cookie', ownerA.cookie)
      .send({ to_stage_id: wonStage.id, expected_version: lostToWon.version })
      .expect(200);
    expect(movedToWonRes.body.closedAt).not.toBeNull();
    expect(movedToWonRes.body.closedAt).not.toBe('2026-10-05T08:00:00.000Z');
    await ownerDbClient.query('BEGIN');
    await ownerDbClient.query(
      `SELECT set_config('app.user_id', $1, true), set_config('app.workspace_id', $2, true)`,
      [ownerA.user.id, ownerA.workspace.id],
    );
    await ownerDbClient.query(
      `UPDATE deals SET closed_at = '2026-11-20T10:00:00.000Z'::timestamptz WHERE id = $1::uuid`,
      [lostToWon.id],
    );
    await ownerDbClient.query('COMMIT');

    // Move reopenedDeal -> proposalStage (50%) - must clear closed_at
    const reopenedRes = await request(app.getHttpServer())
      .post(`/api/v1/workspaces/${ownerA.workspace.id}/deals/${reopenedDeal.id}/move`)
      .set('X-Requested-With', 'crm')
      .set('Cookie', ownerA.cookie)
      .send({ to_stage_id: proposalStage.id, expected_version: reopenedDeal.version })
      .expect(200);
    expect(reopenedRes.body.closedAt).toBeNull();

    // Query Dashboard Summary for 2026-11-01 .. 2026-11-30
    const res = await request(app.getHttpServer())
      .get(
        `/api/v1/workspaces/${ownerA.workspace.id}/dashboard/summary?close_from=2026-11-01&close_to=2026-11-30`,
      )
      .set('Cookie', ownerA.cookie)
      .expect(200);

    const body = res.body as DashboardSummaryResponse;
    expect(body.period).toEqual({ closeFrom: '2026-11-01', closeTo: '2026-11-30' });
    expect(body.pipelineId).toBeNull();

    // Open Pipeline (all active open deals regardless of expected_close_date):
    // USD: 0.10 (10% -> 0.01) + 0.20 (25% -> 0.05) + 100.00 (50% -> 50.00) + null + 0.00 + 800.00 (50% -> 400.00)
    //   count = 6, unpriced = 1, total = 900.30, weighted = 450.06
    // EUR: 250.50 (50% -> 125.25) -> count = 1, unpriced = 0
    // CLF: 100.1234 (33% -> 33.040722) -> count = 1, unpriced = 0
    expect(body.openPipeline.dealCount).toBe(8);
    expect(body.openPipeline.unpricedDealCount).toBe(1);
    expect(body.openPipeline.totalsByCurrency).toEqual([
      {
        currency: 'CLF',
        dealCount: 1,
        unpricedDealCount: 0,
        totalAmount: '100.1234',
        weightedAmount: '33.040722',
      },
      {
        currency: 'EUR',
        dealCount: 1,
        unpricedDealCount: 0,
        totalAmount: '250.50',
        weightedAmount: '125.25',
      },
      {
        currency: 'USD',
        dealCount: 6,
        unpricedDealCount: 1,
        totalAmount: '900.30',
        weightedAmount: '450.06',
      },
    ]);

    // Expected Closing (2026-11-01 .. 2026-11-30 inclusive):
    // USD: 0.10 (10%) + 0.20 (25%) + null + 0.00 => count = 4, unpriced = 1, total = 0.30, weighted = 0.06
    // EUR: 250.50 (50%) => count = 1, total = 250.50, weighted = 125.25
    // CLF: 100.1234 (33%) => count = 1, total = 100.1234, weighted = 33.040722
    expect(body.expectedClosing.dealCount).toBe(6);
    expect(body.expectedClosing.unpricedDealCount).toBe(1);
    expect(body.expectedClosing.totalsByCurrency).toEqual([
      {
        currency: 'CLF',
        dealCount: 1,
        unpricedDealCount: 0,
        totalAmount: '100.1234',
        weightedAmount: '33.040722',
      },
      {
        currency: 'EUR',
        dealCount: 1,
        unpricedDealCount: 0,
        totalAmount: '250.50',
        weightedAmount: '125.25',
      },
      {
        currency: 'USD',
        dealCount: 4,
        unpricedDealCount: 1,
        totalAmount: '0.30',
        weightedAmount: '0.06',
      },
    ]);

    // Won Revenue (closed_at in [2026-11-01T00:00:00.000Z, 2026-12-01T00:00:00.000Z)):
    // USD: 1000.00 + 250.25 + null + 300.00 => count = 4, unpriced = 1, total = 1550.25
    // EUR: 500.00 => count = 1, unpriced = 0, total = 500.00
    expect(body.wonRevenue.totalsByCurrency).toEqual([
      {
        currency: 'EUR',
        dealCount: 1,
        unpricedDealCount: 0,
        totalAmount: '500.00',
      },
      {
        currency: 'USD',
        dealCount: 4,
        unpricedDealCount: 1,
        totalAmount: '1550.25',
      },
    ]);
    expect(body.wonRevenue.dealCount).toBe(5);
    expect(body.wonRevenue.unpricedDealCount).toBe(1);

    // Pipelines & stages: archived pipeline excluded; empty stages included with totalsByCurrency: []
    expect(body.pipelines.map((p) => p.id)).toEqual([
      defaultPipelineAId,
      customPipelineId,
    ]);
    const customSummary = body.pipelines.find((p) => p.id === customPipelineId)!;
    const emptyStageSummary = customSummary.stages.find((s) => s.name === 'Empty Open')!;
    expect(emptyStageSummary.dealCount).toBe(0);
    expect(emptyStageSummary.unpricedDealCount).toBe(0);
    expect(emptyStageSummary.totalsByCurrency).toEqual([]);

    // Proposal stage in default pipeline has both EUR (250.50) and USD (100.00 + 800.00 = 900.00)
    const defaultSummary = body.pipelines.find((p) => p.id === defaultPipelineAId)!;
    const proposalSummary = defaultSummary.stages.find((s) => s.id === proposalStage.id)!;
    expect(proposalSummary.dealCount).toBe(3);
    expect(proposalSummary.totalsByCurrency).toEqual([
      { currency: 'EUR', dealCount: 1, unpricedDealCount: 0, totalAmount: '250.50' },
      { currency: 'USD', dealCount: 2, unpricedDealCount: 0, totalAmount: '900.00' },
    ]);

    // Changing date range does NOT affect openPipeline
    const otherRangeRes = await request(app.getHttpServer())
      .get(
        `/api/v1/workspaces/${ownerA.workspace.id}/dashboard/summary?close_from=2027-01-01&close_to=2027-01-31`,
      )
      .set('Cookie', ownerA.cookie)
      .expect(200);
    expect(otherRangeRes.body.openPipeline).toEqual(body.openPipeline);
    expect(otherRangeRes.body.expectedClosing.dealCount).toBe(0);
    expect(otherRangeRes.body.wonRevenue.dealCount).toBe(0);

    // Filtering by pipeline_id scopes all metrics and pipelines array
    const filteredRes = await request(app.getHttpServer())
      .get(
        `/api/v1/workspaces/${ownerA.workspace.id}/dashboard/summary?pipeline_id=${customPipelineId}&close_from=2026-11-01&close_to=2026-11-30`,
      )
      .set('Cookie', ownerA.cookie)
      .expect(200);
    expect(filteredRes.body.pipelineId).toBe(customPipelineId);
    expect(filteredRes.body.openPipeline.dealCount).toBe(1);
    expect(filteredRes.body.pipelines).toHaveLength(1);
    expect(filteredRes.body.pipelines[0].id).toBe(customPipelineId);
  });

  it('2. defaults period to current UTC month and enforces tenant isolation & input validation', async () => {
    const now = new Date();
    const expectedFrom = new Date(
      Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1),
    )
      .toISOString()
      .slice(0, 10);
    const expectedTo = new Date(
      Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 0),
    )
      .toISOString()
      .slice(0, 10);

    const defaultRes = await request(app.getHttpServer())
      .get(`/api/v1/workspaces/${ownerB.workspace.id}/dashboard/summary`)
      .set('Cookie', ownerB.cookie)
      .expect(200);

    expect(defaultRes.body.period).toEqual({
      closeFrom: expectedFrom,
      closeTo: expectedTo,
    });
    expect(defaultRes.body.openPipeline.dealCount).toBe(0);

    // Cross-workspace access denied (403)
    await request(app.getHttpServer())
      .get(`/api/v1/workspaces/${ownerA.workspace.id}/dashboard/summary`)
      .set('Cookie', ownerB.cookie)
      .expect(403);

    // Cross-workspace pipeline_id rejected with 404 (RLS + workspace filter)
    await request(app.getHttpServer())
      .get(
        `/api/v1/workspaces/${ownerA.workspace.id}/dashboard/summary?pipeline_id=${pipelineBId}`,
      )
      .set('Cookie', ownerA.cookie)
      .expect(404);

    // Invalid pipeline_id UUID format -> 400
    await request(app.getHttpServer())
      .get(
        `/api/v1/workspaces/${ownerA.workspace.id}/dashboard/summary?pipeline_id=not-a-uuid`,
      )
      .set('Cookie', ownerA.cookie)
      .expect(400);

    // Malformed calendar date -> 400
    await request(app.getHttpServer())
      .get(
        `/api/v1/workspaces/${ownerA.workspace.id}/dashboard/summary?close_from=2026-02-30&close_to=2026-03-01`,
      )
      .set('Cookie', ownerA.cookie)
      .expect(400);

    // Inverted range -> 400
    await request(app.getHttpServer())
      .get(
        `/api/v1/workspaces/${ownerA.workspace.id}/dashboard/summary?close_from=2026-11-20&close_to=2026-11-10`,
      )
      .set('Cookie', ownerA.cookie)
      .expect(400);

    // Partial range -> 400
    await request(app.getHttpServer())
      .get(
        `/api/v1/workspaces/${ownerA.workspace.id}/dashboard/summary?close_from=2026-11-01`,
      )
      .set('Cookie', ownerA.cookie)
      .expect(400);
  });
});

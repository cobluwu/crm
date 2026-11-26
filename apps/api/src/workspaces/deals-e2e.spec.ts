import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import cookieParser from 'cookie-parser';
import * as express from 'express';
import { Client } from 'pg';
import { Prisma } from '@prisma/client';
import { AppModule } from '../app.module';
import { HttpExceptionFilter } from '../common/filters/http-exception.filter';
import { SessionService } from '../auth/session.service';
import { RateLimitService } from '../common/services/rate-limit.service';
import { PrismaService } from '../prisma/prisma.service';
import { withWorkspace } from '../prisma/context';
import {
  DealResponse,
  DealStageHistoryResponse,
  PipelineResponse,
  PipelineStageResponse,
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

describe('Milestone 2 Phase 2C — Deals API E2E Suite', () => {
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
    rateLimitService.setPrefix(`crm:test:2c:${testRunId}:`);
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

  describe('1. Deals CRUD, Financial Precision, Filtering, Sorting & Pagination', () => {
    let owner: UserWorkspaceContext;
    let member: MemberContext;
    let defaultPipeline: PipelineResponse;
    let companyId: string;
    let dealUsdId: string;
    let dealJpyId: string;
    let dealKwdId: string;

    beforeAll(async () => {
      owner = await registerUser(
        `owner_d1_${testRunId}@test.com`,
        'Owner D1',
        'Deals Alpha',
      );
      member = await addMember(
        owner.workspace.id,
        `member_d1_${testRunId}@test.com`,
        'Member D1',
        'member',
      );

      const pRes = await request(app.getHttpServer())
        .get(`/api/v1/workspaces/${owner.workspace.id}/pipelines`)
        .set('Cookie', owner.cookie);
      defaultPipeline = pRes.body[0];

      const compRes = await request(app.getHttpServer())
        .post(`/api/v1/workspaces/${owner.workspace.id}/companies`)
        .set('X-Requested-With', 'crm')
        .set('Cookie', member.cookie)
        .send({ name: 'Acme Buyers' });
      expect(compRes.status).toBe(201);
      companyId = compRes.body.id;
    });

    it('1.1 creates deals with default pipeline/stage, exact ISO 4217 decimal scales, and rejects bad precision/payloads', async () => {
      // Plain workspace member can create deal (defaults to workspace default pipeline & first stage)
      const usdRes = await request(app.getHttpServer())
        .post(`/api/v1/workspaces/${owner.workspace.id}/deals`)
        .set('X-Requested-With', 'crm')
        .set('Cookie', member.cookie)
        .send({
          name: '  Enterprise Platform  ',
          description: 'Annual seat license',
          amount: '50000.25',
          currency: 'usd',
          expected_close_date: '2026-12-31',
          company_id: companyId,
          owner_id: member.user.id,
        });

      expect(usdRes.status).toBe(201);
      const usd: DealResponse = usdRes.body;
      dealUsdId = usd.id;
      expect(usd.name).toBe('Enterprise Platform');
      expect(usd.amount).toBe('50000.25');
      expect(usd.currency).toBe('USD');
      expect(usd.expectedCloseDate).toBe('2026-12-31');
      expect(usd.pipelineId).toBe(defaultPipeline.id);
      expect(usd.stageId).toBe(defaultPipeline.stages![0]!.id);
      expect(usd.version).toBe(1);
      expect(usd.closedAt).toBeNull();
      expect(usd.company?.id).toBe(companyId);
      expect(usd.owner?.userId).toBe(member.user.id);
      expect(usd.createdBy).toBe(member.user.id);

      // Zero-decimal JPY
      const jpyRes = await request(app.getHttpServer())
        .post(`/api/v1/workspaces/${owner.workspace.id}/deals`)
        .set('X-Requested-With', 'crm')
        .set('Cookie', owner.cookie)
        .send({
          name: 'Tokyo Expansion',
          amount: '500000',
          currency: 'JPY',
          expected_close_date: '2026-11-15',
          owner_id: owner.user.id,
        });
      expect(jpyRes.status).toBe(201);
      expect(jpyRes.body.amount).toBe('500000');
      expect(jpyRes.body.currency).toBe('JPY');
      dealJpyId = jpyRes.body.id;

      // Three-decimal KWD created directly in Won stage -> closedAt populated
      const wonStage = defaultPipeline.stages!.find((s) => s.stageType === 'won')!;
      const kwdRes = await request(app.getHttpServer())
        .post(`/api/v1/workspaces/${owner.workspace.id}/deals`)
        .set('X-Requested-With', 'crm')
        .set('Cookie', owner.cookie)
        .send({
          name: 'Kuwait Sovereign Deal',
          pipeline_id: defaultPipeline.id,
          stage_id: wonStage.id,
          amount: '45.125',
          currency: 'KWD',
          expected_close_date: '2026-10-01',
        });
      expect(kwdRes.status).toBe(201);
      expect(kwdRes.body.amount).toBe('45.125');
      expect(kwdRes.body.closedAt).not.toBeNull();
      dealKwdId = kwdRes.body.id;

      // Reject excess decimals rather than rounding silently (100.5 JPY, 10.123 USD)
      expect(
        (
          await request(app.getHttpServer())
            .post(`/api/v1/workspaces/${owner.workspace.id}/deals`)
            .set('X-Requested-With', 'crm')
            .set('Cookie', owner.cookie)
            .send({ name: 'Bad JPY', amount: '100.5', currency: 'JPY' })
        ).status,
      ).toBe(400);

      expect(
        (
          await request(app.getHttpServer())
            .post(`/api/v1/workspaces/${owner.workspace.id}/deals`)
            .set('X-Requested-With', 'crm')
            .set('Cookie', owner.cookie)
            .send({ name: 'Bad USD', amount: '10.123', currency: 'USD' })
        ).status,
      ).toBe(400);

      // Reject unknown ISO currency, negative amount, and invalid calendar date
      expect(
        (
          await request(app.getHttpServer())
            .post(`/api/v1/workspaces/${owner.workspace.id}/deals`)
            .set('X-Requested-With', 'crm')
            .set('Cookie', owner.cookie)
            .send({ name: 'Bad Cur', amount: '100', currency: 'ZZZ' })
        ).status,
      ).toBe(400);

      expect(
        (
          await request(app.getHttpServer())
            .post(`/api/v1/workspaces/${owner.workspace.id}/deals`)
            .set('X-Requested-With', 'crm')
            .set('Cookie', owner.cookie)
            .send({ name: 'Neg', amount: '-5', currency: 'USD' })
        ).status,
      ).toBe(400);

      expect(
        (
          await request(app.getHttpServer())
            .post(`/api/v1/workspaces/${owner.workspace.id}/deals`)
            .set('X-Requested-With', 'crm')
            .set('Cookie', owner.cookie)
            .send({ name: 'Feb30', expected_close_date: '2026-02-30' })
        ).status,
      ).toBe(400);
    });

    it('1.2 lists deals with search, filtering, sorting, and pagination, and rejects invalid query params', async () => {
      const wonStage = defaultPipeline.stages!.find((s) => s.stageType === 'won')!;

      // Pagination & sorting by amount desc
      const sortedRes = await request(app.getHttpServer())
        .get(
          `/api/v1/workspaces/${owner.workspace.id}/deals?limit=2&offset=0&sort_by=amount&sort_order=desc`,
        )
        .set('Cookie', member.cookie);
      expect(sortedRes.status).toBe(200);
      expect(sortedRes.body.total).toBe(3);
      expect(sortedRes.body.data).toHaveLength(2);
      expect(sortedRes.body.data.map((d: DealResponse) => d.id)).toEqual([
        dealJpyId,
        dealUsdId,
      ]);

      // Search ILIKE on description / name
      const searchRes = await request(app.getHttpServer())
        .get(`/api/v1/workspaces/${owner.workspace.id}/deals?search=seat%20license`)
        .set('Cookie', owner.cookie);
      expect(searchRes.status).toBe(200);
      expect(searchRes.body.data.map((d: DealResponse) => d.id)).toEqual([
        dealUsdId,
      ]);

      // Convenience filters: stage_id, company_id, owner_id, expected_close_from/to
      const stageFilter = await request(app.getHttpServer())
        .get(
          `/api/v1/workspaces/${owner.workspace.id}/deals?stage_id=${wonStage.id}`,
        )
        .set('Cookie', owner.cookie);
      expect(stageFilter.status).toBe(200);
      expect(stageFilter.body.data.map((d: DealResponse) => d.id)).toEqual([
        dealKwdId,
      ]);

      const windowFilter = await request(app.getHttpServer())
        .get(
          `/api/v1/workspaces/${owner.workspace.id}/deals?expected_close_from=2026-11-01&expected_close_to=2026-11-30&owner_id=${owner.user.id}`,
        )
        .set('Cookie', owner.cookie);
      expect(windowFilter.status).toBe(200);
      expect(windowFilter.body.data.map((d: DealResponse) => d.id)).toEqual([
        dealJpyId,
      ]);

      const companyFilter = await request(app.getHttpServer())
        .get(
          `/api/v1/workspaces/${owner.workspace.id}/deals?company_id=${companyId}`,
        )
        .set('Cookie', owner.cookie);
      expect(companyFilter.status).toBe(200);
      expect(companyFilter.body.data.map((d: DealResponse) => d.id)).toEqual([
        dealUsdId,
      ]);

      // Invalid sort column & malformed UUID param -> 400
      expect(
        (
          await request(app.getHttpServer())
            .get(
              `/api/v1/workspaces/${owner.workspace.id}/deals?sort_by=id;DROP`,
            )
            .set('Cookie', owner.cookie)
        ).status,
      ).toBe(400);

      expect(
        (
          await request(app.getHttpServer())
            .get(`/api/v1/workspaces/${owner.workspace.id}/deals/bad-uuid`)
            .set('Cookie', owner.cookie)
        ).status,
      ).toBe(400);
    });

    it('1.3 retrieves single deal, updates properties with precision + optimistic check, and soft-deletes cleanly', async () => {
      const getRes = await request(app.getHttpServer())
        .get(`/api/v1/workspaces/${owner.workspace.id}/deals/${dealUsdId}`)
        .set('Cookie', member.cookie);
      expect(getRes.status).toBe(200);
      expect(getRes.body.id).toBe(dealUsdId);

      // Cannot switch currency USD (50000.25) -> JPY without valid integer amount -> 400
      const badCurChange = await request(app.getHttpServer())
        .patch(`/api/v1/workspaces/${owner.workspace.id}/deals/${dealUsdId}`)
        .set('X-Requested-With', 'crm')
        .set('Cookie', member.cookie)
        .send({ currency: 'JPY', expected_version: 1 });
      expect(badCurChange.status).toBe(400);

      // Updating JPY deal amount with fractional decimal when currency omitted rejects 400
      const badJpyFraction = await request(app.getHttpServer())
        .patch(`/api/v1/workspaces/${owner.workspace.id}/deals/${dealJpyId}`)
        .set('X-Requested-With', 'crm')
        .set('Cookie', owner.cookie)
        .send({ amount: '500.25', expected_version: 1 });
      expect(badJpyFraction.status).toBe(400);

      // PATCH without expected_version rejects 400
      const missingVersionPatch = await request(app.getHttpServer())
        .patch(`/api/v1/workspaces/${owner.workspace.id}/deals/${dealUsdId}`)
        .set('X-Requested-With', 'crm')
        .set('Cookie', member.cookie)
        .send({ name: 'Missing Version' });
      expect(missingVersionPatch.status).toBe(400);

      // Valid update increments version
      const updateRes = await request(app.getHttpServer())
        .patch(`/api/v1/workspaces/${owner.workspace.id}/deals/${dealUsdId}`)
        .set('X-Requested-With', 'crm')
        .set('Cookie', member.cookie)
        .send({
          name: 'Enterprise Platform v2',
          amount: '75000.50',
          expected_version: 1,
        });
      expect(updateRes.status).toBe(200);
      expect(updateRes.body.name).toBe('Enterprise Platform v2');
      expect(updateRes.body.amount).toBe('75000.50');
      expect(updateRes.body.version).toBe(2);

      // True no-op PATCH does NOT increment version or updatedAt
      const noopRes1 = await request(app.getHttpServer())
        .patch(`/api/v1/workspaces/${owner.workspace.id}/deals/${dealUsdId}`)
        .set('X-Requested-With', 'crm')
        .set('Cookie', member.cookie)
        .send({ expected_version: 2 });
      expect(noopRes1.status).toBe(200);
      expect(noopRes1.body.version).toBe(2);
      expect(noopRes1.body.updatedAt).toBe(updateRes.body.updatedAt);

      const noopRes2 = await request(app.getHttpServer())
        .patch(`/api/v1/workspaces/${owner.workspace.id}/deals/${dealUsdId}`)
        .set('X-Requested-With', 'crm')
        .set('Cookie', member.cookie)
        .send({
          name: 'Enterprise Platform v2',
          amount: '75000.5',
          expected_version: 2,
        });
      expect(noopRes2.status).toBe(200);
      expect(noopRes2.body.version).toBe(2);
      expect(noopRes2.body.updatedAt).toBe(updateRes.body.updatedAt);

      // Stale version rejected with 409 STALE_VERSION
      const staleUpdate = await request(app.getHttpServer())
        .patch(`/api/v1/workspaces/${owner.workspace.id}/deals/${dealUsdId}`)
        .set('X-Requested-With', 'crm')
        .set('Cookie', owner.cookie)
        .send({ name: 'Overwrite', expected_version: 1 });
      expect(staleUpdate.status).toBe(409);

      // DELETE without expected_version rejected 400
      const missingVersionDel = await request(app.getHttpServer())
        .delete(`/api/v1/workspaces/${owner.workspace.id}/deals/${dealJpyId}`)
        .set('X-Requested-With', 'crm')
        .set('Cookie', owner.cookie)
        .send({});
      expect(missingVersionDel.status).toBe(400);

      // Stale delete rejected 409, valid delete 200 and hides deal from get/list
      const staleDelete = await request(app.getHttpServer())
        .delete(`/api/v1/workspaces/${owner.workspace.id}/deals/${dealJpyId}`)
        .set('X-Requested-With', 'crm')
        .set('Cookie', owner.cookie)
        .send({ expected_version: 99 });
      expect(staleDelete.status).toBe(409);

      const delRes = await request(app.getHttpServer())
        .delete(`/api/v1/workspaces/${owner.workspace.id}/deals/${dealJpyId}`)
        .set('X-Requested-With', 'crm')
        .set('Cookie', owner.cookie)
        .send({ expected_version: 1 });
      expect(delRes.status).toBe(200);
      expect(delRes.body.success).toBe(true);

      const getDeleted = await request(app.getHttpServer())
        .get(`/api/v1/workspaces/${owner.workspace.id}/deals/${dealJpyId}`)
        .set('Cookie', owner.cookie);
      expect(getDeleted.status).toBe(404);

      // Bulk delete KWD deal cleanly
      const bulkRes = await request(app.getHttpServer())
        .post(`/api/v1/workspaces/${owner.workspace.id}/deals/bulk-delete`)
        .set('X-Requested-With', 'crm')
        .set('Cookie', owner.cookie)
        .send({ ids: [dealKwdId, '018f6e80-8b1e-7b2c-8a3d-4e5f6a7b8c9d'] });
      expect(bulkRes.status).toBe(201);
      expect(bulkRes.body.deleted).toBe(1);
    });
  });

  describe('2. Deal Associations, Contacts Management & Soft-Delete Cleanup', () => {
    let owner: UserWorkspaceContext;
    let otherWorkspace: UserWorkspaceContext;
    let comp1Id: string;
    let comp2Id: string;
    let person1Id: string;
    let person2Id: string;
    let person3Id: string;
    let alienCompId: string;
    let alienPersonId: string;

    beforeAll(async () => {
      owner = await registerUser(
        `owner_d2_${testRunId}@test.com`,
        'Owner D2',
        'Assoc Alpha',
      );
      otherWorkspace = await registerUser(
        `other_d2_${testRunId}@test.com`,
        'Other D2',
        'Assoc Beta',
      );

      comp1Id = (
        await request(app.getHttpServer())
          .post(`/api/v1/workspaces/${owner.workspace.id}/companies`)
          .set('X-Requested-With', 'crm')
          .set('Cookie', owner.cookie)
          .send({ name: 'Company One' })
      ).body.id;

      comp2Id = (
        await request(app.getHttpServer())
          .post(`/api/v1/workspaces/${owner.workspace.id}/companies`)
          .set('X-Requested-With', 'crm')
          .set('Cookie', owner.cookie)
          .send({ name: 'Company Two' })
      ).body.id;

      person1Id = (
        await request(app.getHttpServer())
          .post(`/api/v1/workspaces/${owner.workspace.id}/people`)
          .set('X-Requested-With', 'crm')
          .set('Cookie', owner.cookie)
          .send({ first_name: 'Alice', last_name: 'One', company_id: comp1Id })
      ).body.id;

      person2Id = (
        await request(app.getHttpServer())
          .post(`/api/v1/workspaces/${owner.workspace.id}/people`)
          .set('X-Requested-With', 'crm')
          .set('Cookie', owner.cookie)
          .send({ first_name: 'Bob', last_name: 'Two', company_id: comp1Id })
      ).body.id;

      person3Id = (
        await request(app.getHttpServer())
          .post(`/api/v1/workspaces/${owner.workspace.id}/people`)
          .set('X-Requested-With', 'crm')
          .set('Cookie', owner.cookie)
          .send({ first_name: 'Carol', last_name: 'Three' })
      ).body.id;

      alienCompId = (
        await request(app.getHttpServer())
          .post(`/api/v1/workspaces/${otherWorkspace.workspace.id}/companies`)
          .set('X-Requested-With', 'crm')
          .set('Cookie', otherWorkspace.cookie)
          .send({ name: 'Alien Corp' })
      ).body.id;

      alienPersonId = (
        await request(app.getHttpServer())
          .post(`/api/v1/workspaces/${otherWorkspace.workspace.id}/people`)
          .set('X-Requested-With', 'crm')
          .set('Cookie', otherWorkspace.cookie)
          .send({ first_name: 'Alien', last_name: 'Contact' })
      ).body.id;
    });

    it('2.1 validates workspace company/people/owner associations and manages primary contacts cleanly', async () => {
      // Cross-workspace company, person, and owner rejected with 400
      expect(
        (
          await request(app.getHttpServer())
            .post(`/api/v1/workspaces/${owner.workspace.id}/deals`)
            .set('X-Requested-With', 'crm')
            .set('Cookie', owner.cookie)
            .send({ name: 'Alien Co', company_id: alienCompId })
        ).status,
      ).toBe(400);

      expect(
        (
          await request(app.getHttpServer())
            .post(`/api/v1/workspaces/${owner.workspace.id}/deals`)
            .set('X-Requested-With', 'crm')
            .set('Cookie', owner.cookie)
            .send({ name: 'Alien P', person_ids: [alienPersonId] })
        ).status,
      ).toBe(400);

      expect(
        (
          await request(app.getHttpServer())
            .post(`/api/v1/workspaces/${owner.workspace.id}/deals`)
            .set('X-Requested-With', 'crm')
            .set('Cookie', owner.cookie)
            .send({ name: 'Alien Owner', owner_id: otherWorkspace.user.id })
        ).status,
      ).toBe(400);

      // Create deal with company1 + two people (person1 primary)
      const createdRes = await request(app.getHttpServer())
        .post(`/api/v1/workspaces/${owner.workspace.id}/deals`)
        .set('X-Requested-With', 'crm')
        .set('Cookie', owner.cookie)
        .send({
          name: 'Multi Contact Deal',
          company_id: comp1Id,
          person_ids: [person1Id, person2Id],
          primary_person_id: person1Id,
        });
      expect(createdRes.status).toBe(201);
      const dealId: string = createdRes.body.id;
      expect(createdRes.body.contacts).toHaveLength(2);
      expect(
        createdRes.body.contacts.find((c: { personId: string }) => c.personId === person1Id)
          .isPrimary,
      ).toBe(true);

      // Add person3 as NEW primary contact -> clears person1 primary atomically
      const addP3 = await request(app.getHttpServer())
        .post(`/api/v1/workspaces/${owner.workspace.id}/deals/${dealId}/contacts`)
        .set('X-Requested-With', 'crm')
        .set('Cookie', owner.cookie)
        .send({ person_id: person3Id, is_primary: true, role: 'Decision Maker' });
      expect(addP3.status).toBe(201);
      expect(addP3.body.isPrimary).toBe(true);
      expect(addP3.body.role).toBe('Decision Maker');

      // Duplicate add -> 409
      const dupAdd = await request(app.getHttpServer())
        .post(`/api/v1/workspaces/${owner.workspace.id}/deals/${dealId}/contacts`)
        .set('X-Requested-With', 'crm')
        .set('Cookie', owner.cookie)
        .send({ person_id: person3Id });
      expect(dupAdd.status).toBe(409);

      // Promote person2 back to primary via PATCH
      const patchP2 = await request(app.getHttpServer())
        .patch(
          `/api/v1/workspaces/${owner.workspace.id}/deals/${dealId}/contacts/${person2Id}`,
        )
        .set('X-Requested-With', 'crm')
        .set('Cookie', owner.cookie)
        .send({ is_primary: true, role: 'Champion' });
      expect(patchP2.status).toBe(200);
      expect(patchP2.body.isPrimary).toBe(true);

      const verifyDeal = await request(app.getHttpServer())
        .get(`/api/v1/workspaces/${owner.workspace.id}/deals/${dealId}`)
        .set('Cookie', owner.cookie);
      const primaries = verifyDeal.body.contacts.filter(
        (c: { isPrimary: boolean }) => c.isPrimary,
      );
      expect(primaries).toHaveLength(1);
      expect(primaries[0].personId).toBe(person2Id);

      // Remove person1
      const removeP1 = await request(app.getHttpServer())
        .delete(
          `/api/v1/workspaces/${owner.workspace.id}/deals/${dealId}/contacts/${person1Id}`,
        )
        .set('X-Requested-With', 'crm')
        .set('Cookie', owner.cookie);
      expect(removeP1.status).toBe(200);

      // Reassign deal company to comp2
      const reassignComp = await request(app.getHttpServer())
        .patch(`/api/v1/workspaces/${owner.workspace.id}/deals/${dealId}`)
        .set('X-Requested-With', 'crm')
        .set('Cookie', owner.cookie)
        .send({ company_id: comp2Id, expected_version: 1 });
      expect(reassignComp.status).toBe(200);
      expect(reassignComp.body.companyId).toBe(comp2Id);
      expect(reassignComp.body.company.name).toBe('Company Two');

      // Soft-delete Company Two -> deal companyId becomes null
      const delComp2 = await request(app.getHttpServer())
        .delete(`/api/v1/workspaces/${owner.workspace.id}/companies/${comp2Id}`)
        .set('X-Requested-With', 'crm')
        .set('Cookie', owner.cookie);
      expect(delComp2.status).toBe(200);

      // Soft-delete person2 -> removed from deal_people contacts cleanly
      const delPerson2 = await request(app.getHttpServer())
        .delete(`/api/v1/workspaces/${owner.workspace.id}/people/${person2Id}`)
        .set('X-Requested-With', 'crm')
        .set('Cookie', owner.cookie);
      expect(delPerson2.status).toBe(200);

      const afterCleanup = await request(app.getHttpServer())
        .get(`/api/v1/workspaces/${owner.workspace.id}/deals/${dealId}`)
        .set('Cookie', owner.cookie);
      expect(afterCleanup.status).toBe(200);
      expect(afterCleanup.body.companyId).toBeNull();
      expect(afterCleanup.body.company).toBeNull();
      expect(afterCleanup.body.contacts.map((c: { personId: string }) => c.personId)).toEqual([
        person3Id,
      ]);
    });
  });

  describe('3. Stage & Pipeline Movement, Closure Semantics, History & Role Immutability', () => {
    let owner: UserWorkspaceContext;
    let otherWorkspace: UserWorkspaceContext;
    let pDefault: PipelineResponse;
    let pSecond: PipelineResponse;
    let pOtherWs: PipelineResponse;
    let archivedPipelineId: string;
    let archivedStageId: string;

    beforeAll(async () => {
      owner = await registerUser(
        `owner_d3_${testRunId}@test.com`,
        'Owner D3',
        'Move Corp',
      );
      otherWorkspace = await registerUser(
        `other_d3_${testRunId}@test.com`,
        'Other D3',
        'Foreign Corp',
      );

      pDefault = (
        await request(app.getHttpServer())
          .get(`/api/v1/workspaces/${owner.workspace.id}/pipelines`)
          .set('Cookie', owner.cookie)
      ).body[0];

      pSecond = (
        await request(app.getHttpServer())
          .post(`/api/v1/workspaces/${owner.workspace.id}/pipelines`)
          .set('X-Requested-With', 'crm')
          .set('Cookie', owner.cookie)
          .send({
            name: 'Enterprise Track',
            stages: [
              { name: 'Ent Intake', stage_type: 'open', probability: 15 },
              { name: 'Ent Won', stage_type: 'won' },
              { name: 'Ent Lost', stage_type: 'lost' },
              { name: 'Obsolete', stage_type: 'open', probability: 5 },
            ],
          })
      ).body;

      // Archive Obsolete stage and one temp pipeline for negative destination checks
      archivedStageId = pSecond.stages!.find((s) => s.name === 'Obsolete')!.id;
      await request(app.getHttpServer())
        .delete(
          `/api/v1/workspaces/${owner.workspace.id}/pipelines/${pSecond.id}/stages/${archivedStageId}`,
        )
        .set('X-Requested-With', 'crm')
        .set('Cookie', owner.cookie);

      const tempP = (
        await request(app.getHttpServer())
          .post(`/api/v1/workspaces/${owner.workspace.id}/pipelines`)
          .set('X-Requested-With', 'crm')
          .set('Cookie', owner.cookie)
          .send({ name: 'Temp Archived Pipeline' })
      ).body;
      archivedPipelineId = tempP.id;
      await request(app.getHttpServer())
        .delete(
          `/api/v1/workspaces/${owner.workspace.id}/pipelines/${archivedPipelineId}`,
        )
        .set('X-Requested-With', 'crm')
        .set('Cookie', owner.cookie);

      pOtherWs = (
        await request(app.getHttpServer())
          .get(`/api/v1/workspaces/${otherWorkspace.workspace.id}/pipelines`)
          .set('Cookie', otherWorkspace.cookie)
      ).body[0];
    });

    it('3.1 moves deals within/across pipelines with history, closure timestamps, stale version 409, and immutable ledger', async () => {
      const leadStage = pDefault.stages!.find((s) => s.name === 'Lead')!;
      const propStage = pDefault.stages!.find((s) => s.name === 'Proposal')!;
      const wonStage = pDefault.stages!.find((s) => s.stageType === 'won')!;
      const entIntake = pSecond.stages!.find((s) => s.name === 'Ent Intake')!;
      const entLost = pSecond.stages!.find((s) => s.stageType === 'lost')!;

      const createRes = await request(app.getHttpServer())
        .post(`/api/v1/workspaces/${owner.workspace.id}/deals`)
        .set('X-Requested-With', 'crm')
        .set('Cookie', owner.cookie)
        .send({ name: 'Lifecycle Deal', amount: '12000.00', currency: 'USD' });
      expect(createRes.status).toBe(201);
      const dealId: string = createRes.body.id;

      // Initial creation history recorded cleanly
      const h1 = await request(app.getHttpServer())
        .get(`/api/v1/workspaces/${owner.workspace.id}/deals/${dealId}/history`)
        .set('Cookie', owner.cookie);
      expect(h1.status).toBe(200);
      expect(h1.body).toHaveLength(1);
      expect(h1.body[0].previousPipelineId).toBeNull();
      expect(h1.body[0].previousStageId).toBeNull();
      expect(h1.body[0].newPipelineId).toBe(pDefault.id);
      expect(h1.body[0].newStageId).toBe(leadStage.id);
      expect(h1.body[0].reason).toBe('deal_created');

      // 1) Same-pipeline move Lead -> Proposal (v1 -> v2)
      const move1 = await request(app.getHttpServer())
        .post(`/api/v1/workspaces/${owner.workspace.id}/deals/${dealId}/move`)
        .set('X-Requested-With', 'crm')
        .set('Cookie', owner.cookie)
        .send({
          to_stage_id: propStage.id,
          expected_version: 1,
          reason: 'Qualified call complete',
        });
      expect(move1.status).toBe(200);
      expect(move1.body.version).toBe(2);
      expect(move1.body.stageId).toBe(propStage.id);
      expect(move1.body.closedAt).toBeNull();

      // 2) Reorder within SAME stage Proposal -> updates position & version, adds NO duplicate history
      const sameStageReorder = await request(app.getHttpServer())
        .post(`/api/v1/workspaces/${owner.workspace.id}/deals/${dealId}/move`)
        .set('X-Requested-With', 'crm')
        .set('Cookie', owner.cookie)
        .send({ to_stage_id: propStage.id, expected_version: 2, position: 0 });
      expect(sameStageReorder.status).toBe(200);
      expect(sameStageReorder.body.version).toBe(3);

      const hAfterReorder = await request(app.getHttpServer())
        .get(`/api/v1/workspaces/${owner.workspace.id}/deals/${dealId}/history`)
        .set('Cookie', owner.cookie);
      expect(hAfterReorder.body).toHaveLength(2); // still 2: creation + move1

      // 3) Move Proposal -> Closed Won (v3 -> v4) sets closedAt
      const moveWon = await request(app.getHttpServer())
        .post(`/api/v1/workspaces/${owner.workspace.id}/deals/${dealId}/move`)
        .set('X-Requested-With', 'crm')
        .set('Cookie', owner.cookie)
        .send({ to_stage_id: wonStage.id, expected_version: 3 });
      expect(moveWon.status).toBe(200);
      expect(moveWon.body.version).toBe(4);
      expect(moveWon.body.closedAt).not.toBeNull();

      // 4) Cross-pipeline move Closed Won (Default) -> Ent Intake Open (pSecond) clears closedAt (v4 -> v5)
      const moveCrossOpen = await request(app.getHttpServer())
        .post(`/api/v1/workspaces/${owner.workspace.id}/deals/${dealId}/move`)
        .set('X-Requested-With', 'crm')
        .set('Cookie', owner.cookie)
        .send({
          to_pipeline_id: pSecond.id,
          to_stage_id: entIntake.id,
          expected_version: 4,
          reason: 'Re-scoped into Enterprise',
        });
      expect(moveCrossOpen.status).toBe(200);
      expect(moveCrossOpen.body.version).toBe(5);
      expect(moveCrossOpen.body.pipelineId).toBe(pSecond.id);
      expect(moveCrossOpen.body.stageId).toBe(entIntake.id);
      expect(moveCrossOpen.body.closedAt).toBeNull();

      // 5) Move to Lost sets closedAt and lossReason (v5 -> v6)
      const moveLost = await request(app.getHttpServer())
        .post(`/api/v1/workspaces/${owner.workspace.id}/deals/${dealId}/move`)
        .set('X-Requested-With', 'crm')
        .set('Cookie', owner.cookie)
        .send({
          to_stage_id: entLost.id,
          expected_version: 5,
          loss_reason: 'Budget freeze',
        });
      expect(moveLost.status).toBe(200);
      expect(moveLost.body.version).toBe(6);
      expect(moveLost.body.closedAt).not.toBeNull();
      expect(moveLost.body.lossReason).toBe('Budget freeze');

      // 6) Stale version & invalid/archived/foreign destinations produce NO partial update or history
      const staleMove = await request(app.getHttpServer())
        .post(`/api/v1/workspaces/${owner.workspace.id}/deals/${dealId}/move`)
        .set('X-Requested-With', 'crm')
        .set('Cookie', owner.cookie)
        .send({ to_stage_id: entIntake.id, expected_version: 5 });
      expect(staleMove.status).toBe(409);

      const archivedStageMove = await request(app.getHttpServer())
        .post(`/api/v1/workspaces/${owner.workspace.id}/deals/${dealId}/move`)
        .set('X-Requested-With', 'crm')
        .set('Cookie', owner.cookie)
        .send({ to_stage_id: archivedStageId, expected_version: 6 });
      expect(archivedStageMove.status).toBe(400);

      const archivedPipelineMove = await request(app.getHttpServer())
        .post(`/api/v1/workspaces/${owner.workspace.id}/deals/${dealId}/move`)
        .set('X-Requested-With', 'crm')
        .set('Cookie', owner.cookie)
        .send({
          to_pipeline_id: archivedPipelineId,
          to_stage_id: entIntake.id,
          expected_version: 6,
        });
      expect(archivedPipelineMove.status).toBe(400);

      const foreignMove = await request(app.getHttpServer())
        .post(`/api/v1/workspaces/${owner.workspace.id}/deals/${dealId}/move`)
        .set('X-Requested-With', 'crm')
        .set('Cookie', owner.cookie)
        .send({
          to_pipeline_id: pOtherWs.id,
          to_stage_id: pOtherWs.stages![0]!.id,
          expected_version: 6,
        });
      expect(foreignMove.status).toBe(400);

      // Wrong pipeline+stage mismatch (default stage under pSecond pipeline) -> 400
      const mismatchMove = await request(app.getHttpServer())
        .post(`/api/v1/workspaces/${owner.workspace.id}/deals/${dealId}/move`)
        .set('X-Requested-With', 'crm')
        .set('Cookie', owner.cookie)
        .send({
          to_pipeline_id: pSecond.id,
          to_stage_id: propStage.id,
          expected_version: 6,
        });
      expect(mismatchMove.status).toBe(400);

      // Verify full history ledger has exactly 5 transitions (created + 4 stage changes) & snapshots
      const finalHistRes = await request(app.getHttpServer())
        .get(`/api/v1/workspaces/${owner.workspace.id}/deals/${dealId}/history`)
        .set('Cookie', owner.cookie);
      expect(finalHistRes.status).toBe(200);
      const history: DealStageHistoryResponse[] = finalHistRes.body;
      expect(history).toHaveLength(5);

      const crossEntry = history.find(
        (h) => h.previousPipelineId === pDefault.id && h.newPipelineId === pSecond.id,
      )!;
      expect(crossEntry.previousStageId).toBe(wonStage.id);
      expect(crossEntry.newStageId).toBe(entIntake.id);
      expect(crossEntry.actorUserId).toBe(owner.user.id);
      expect(crossEntry.reason).toBe('Re-scoped into Enterprise');
      expect(crossEntry.metadata).toEqual({
        previousPipelineName: pDefault.name,
        newPipelineName: pSecond.name,
        previousStageName: wonStage.name,
        newStageName: entIntake.name,
        previousStageType: 'won',
        newStageType: 'open',
      });

      // Verify crm_app cannot UPDATE or DELETE deal_stage_history directly
      await expect(
        withWorkspace(
          prismaService,
          { userId: owner.user.id, workspaceId: owner.workspace.id },
          async (tx) =>
            tx.$executeRaw`UPDATE deal_stage_history SET reason = 'tampered' WHERE deal_id = ${dealId}::uuid`,
        ),
      ).rejects.toThrow(/permission denied/i);

      await expect(
        withWorkspace(
          prismaService,
          { userId: owner.user.id, workspaceId: owner.workspace.id },
          async (tx) =>
            tx.$executeRaw`DELETE FROM deal_stage_history WHERE deal_id = ${dealId}::uuid`,
        ),
      ).rejects.toThrow(/permission denied/i);
    });
  });

  describe('4. Concurrency Serialization, Position Collision Prevention & Tenant Isolation', () => {
    let ownerA: UserWorkspaceContext;
    let ownerB: UserWorkspaceContext;
    let pDefaultA: PipelineResponse;
    let pSecondA: PipelineResponse;
    let pDefaultB: PipelineResponse;

    beforeAll(async () => {
      ownerA = await registerUser(
        `owner_d4_a_${testRunId}@test.com`,
        'Owner D4 A',
        'Concurrent Deals A',
      );
      ownerB = await registerUser(
        `owner_d4_b_${testRunId}@test.com`,
        'Owner D4 B',
        'Concurrent Deals B',
      );

      pDefaultA = (
        await request(app.getHttpServer())
          .get(`/api/v1/workspaces/${ownerA.workspace.id}/pipelines`)
          .set('Cookie', ownerA.cookie)
      ).body[0];

      pSecondA = (
        await request(app.getHttpServer())
          .post(`/api/v1/workspaces/${ownerA.workspace.id}/pipelines`)
          .set('X-Requested-With', 'crm')
          .set('Cookie', ownerA.cookie)
          .send({
            name: 'Race Target Pipeline',
            stages: [
              { name: 'Stage One', stage_type: 'open', probability: 20 },
              { name: 'Stage Two', stage_type: 'open', probability: 50 },
              { name: 'Won', stage_type: 'won' },
            ],
          })
      ).body;

      pDefaultB = (
        await request(app.getHttpServer())
          .get(`/api/v1/workspaces/${ownerB.workspace.id}/pipelines`)
          .set('Cookie', ownerB.cookie)
      ).body[0];
    });

    it('4.1 allocates distinct sparse positions under concurrent deal creation and concurrent moves into the same stage', async () => {
      const stage1 = pSecondA.stages![0]!;
      const stage2 = pSecondA.stages![1]!;

      // 5 concurrent creates into Stage One -> distinct sparse positions [1024..5120]
      const creates = await Promise.all(
        [1, 2, 3, 4, 5].map((i) =>
          request(app.getHttpServer())
            .post(`/api/v1/workspaces/${ownerA.workspace.id}/deals`)
            .set('X-Requested-With', 'crm')
            .set('Cookie', ownerA.cookie)
            .send({
              name: `Concurrent Deal ${i}`,
              pipeline_id: pSecondA.id,
              stage_id: stage1.id,
            }),
        ),
      );
      for (const r of creates) {
        expect(r.status).toBe(201);
      }
      const createdPositions = creates
        .map((r) => r.body.position as number)
        .sort((a, b) => a - b);
      expect(createdPositions).toEqual([1024, 2048, 3072, 4096, 5120]);

      // 3 concurrent moves of DIFFERENT deals into empty Stage Two -> distinct sparse positions [1024, 2048, 3072]
      const movesDifferentDeals = await Promise.all(
        creates.slice(0, 3).map((r) =>
          request(app.getHttpServer())
            .post(
              `/api/v1/workspaces/${ownerA.workspace.id}/deals/${r.body.id}/move`,
            )
            .set('X-Requested-With', 'crm')
            .set('Cookie', ownerA.cookie)
            .send({ to_stage_id: stage2.id, expected_version: 1 }),
        ),
      );
      for (const r of movesDifferentDeals) {
        expect(r.status).toBe(200);
      }
      expect(
        movesDifferentDeals
          .map((r) => r.body.position as number)
          .sort((a, b) => a - b),
      ).toEqual([1024, 2048, 3072]);

      // 2 concurrent moves of the SAME deal with same expected_version -> [200, 409] with exactly 1 move history row
      const raceDealId: string = creates[3]!.body.id;
      const [m1, m2] = await Promise.all([
        request(app.getHttpServer())
          .post(`/api/v1/workspaces/${ownerA.workspace.id}/deals/${raceDealId}/move`)
          .set('X-Requested-With', 'crm')
          .set('Cookie', ownerA.cookie)
          .send({ to_stage_id: stage2.id, expected_version: 1 }),
        request(app.getHttpServer())
          .post(`/api/v1/workspaces/${ownerA.workspace.id}/deals/${raceDealId}/move`)
          .set('X-Requested-With', 'crm')
          .set('Cookie', ownerA.cookie)
          .send({
            to_stage_id: pSecondA.stages![2]!.id,
            expected_version: 1,
          }),
      ]);
      expect([m1.status, m2.status].sort((a, b) => a - b)).toEqual([200, 409]);

      const histRes = await request(app.getHttpServer())
        .get(`/api/v1/workspaces/${ownerA.workspace.id}/deals/${raceDealId}/history`)
        .set('Cookie', ownerA.cookie);
      expect(histRes.body).toHaveLength(2); // creation + 1 winning move
    });

    it('4.2 serializes deal creation against stage/pipeline archival so no deal lands in an archived pipeline or stage', async () => {
      const stageTemp = (
        await request(app.getHttpServer())
          .post(
            `/api/v1/workspaces/${ownerA.workspace.id}/pipelines/${pSecondA.id}/stages`,
          )
          .set('X-Requested-With', 'crm')
          .set('Cookie', ownerA.cookie)
          .send({ name: 'Ephemeral Stage', stage_type: 'open', probability: 10 })
      ).body as PipelineStageResponse;

      // Race deal creation in Ephemeral Stage vs archiving Ephemeral Stage
      const [dealCreateRes, stageArchiveRes] = await Promise.all([
        request(app.getHttpServer())
          .post(`/api/v1/workspaces/${ownerA.workspace.id}/deals`)
          .set('X-Requested-With', 'crm')
          .set('Cookie', ownerA.cookie)
          .send({
            name: 'Race Stage Archive Deal',
            pipeline_id: pSecondA.id,
            stage_id: stageTemp.id,
          }),
        request(app.getHttpServer())
          .delete(
            `/api/v1/workspaces/${ownerA.workspace.id}/pipelines/${pSecondA.id}/stages/${stageTemp.id}`,
          )
          .set('X-Requested-With', 'crm')
          .set('Cookie', ownerA.cookie),
      ]);

      // Either archive ran first (200) -> create rejected (400), OR create ran first (201) -> archive blocked (409 STAGE_IN_USE)
      const outcomeValid =
        (stageArchiveRes.status === 200 && dealCreateRes.status === 400) ||
        (dealCreateRes.status === 201 && stageArchiveRes.status === 409);
      expect(outcomeValid).toBe(true);

      // Also race deal move into a temporary pipeline vs archiving that temporary pipeline
      const tempPipeline = (
        await request(app.getHttpServer())
          .post(`/api/v1/workspaces/${ownerA.workspace.id}/pipelines`)
          .set('X-Requested-With', 'crm')
          .set('Cookie', ownerA.cookie)
          .send({
            name: 'Ephemeral Pipeline',
            stages: [
              { name: 'Temp Open', stage_type: 'open', probability: 20 },
              { name: 'Temp Won', stage_type: 'won' },
            ],
          })
      ).body as PipelineResponse;

      const movableDeal = (
        await request(app.getHttpServer())
          .post(`/api/v1/workspaces/${ownerA.workspace.id}/deals`)
          .set('X-Requested-With', 'crm')
          .set('Cookie', ownerA.cookie)
          .send({
            name: 'Pipeline Race Deal',
            pipeline_id: pDefaultA.id,
            stage_id: pDefaultA.stages![0]!.id,
          })
      ).body as DealResponse;

      const [moveIntoTempRes, archiveTempPipelineRes] = await Promise.all([
        request(app.getHttpServer())
          .post(
            `/api/v1/workspaces/${ownerA.workspace.id}/deals/${movableDeal.id}/move`,
          )
          .set('X-Requested-With', 'crm')
          .set('Cookie', ownerA.cookie)
          .send({
            to_pipeline_id: tempPipeline.id,
            to_stage_id: tempPipeline.stages![0]!.id,
            expected_version: movableDeal.version,
          }),
        request(app.getHttpServer())
          .delete(
            `/api/v1/workspaces/${ownerA.workspace.id}/pipelines/${tempPipeline.id}`,
          )
          .set('X-Requested-With', 'crm')
          .set('Cookie', ownerA.cookie),
      ]);

      const pipelineRaceValid =
        (archiveTempPipelineRes.status === 200 && moveIntoTempRes.status === 400) ||
        (moveIntoTempRes.status === 200 && archiveTempPipelineRes.status === 409);
      expect(pipelineRaceValid).toBe(true);

      // Verify invariant in PostgreSQL: zero active deals in an archived stage or archived pipeline
      const orphanedDeals = await withWorkspace(
        prismaService,
        { userId: ownerA.user.id, workspaceId: ownerA.workspace.id },
        async (tx) =>
          tx.$queryRaw<Array<{ id: string }>>`
            SELECT d.id
            FROM deals d
            JOIN pipelines p ON p.id = d.pipeline_id
            JOIN pipeline_stages s ON s.id = d.stage_id
            WHERE d.workspace_id = ${ownerA.workspace.id}::uuid
              AND d.deleted_at IS NULL
              AND (p.deleted_at IS NOT NULL OR s.deleted_at IS NOT NULL)
          `,
      );
      expect(orphanedDeals).toEqual([]);
    });

    it('4.3 rebalances sparse positions cleanly without INT4 overflow when near MAX_INT4 or when gaps exhaust', async () => {
      const overflowStage = pSecondA.stages![0]!;
      const dealAtMax = (
        await request(app.getHttpServer())
          .post(`/api/v1/workspaces/${ownerA.workspace.id}/deals`)
          .set('X-Requested-With', 'crm')
          .set('Cookie', ownerA.cookie)
          .send({
            name: 'Deal Saturated Max',
            pipeline_id: pSecondA.id,
            stage_id: overflowStage.id,
          })
      ).body;

      await withWorkspace(
        prismaService,
        { userId: ownerA.user.id, workspaceId: ownerA.workspace.id },
        async (tx) => {
          await tx.deal.update({
            where: { id: dealAtMax.id },
            data: { position: 2_147_483_500 },
          });
        },
      );

      // Creating another deal detects lastPos + 1024 > MAX_INT4 and transactionally rebalances stage positions
      const rebalancedCreate = await request(app.getHttpServer())
        .post(`/api/v1/workspaces/${ownerA.workspace.id}/deals`)
        .set('X-Requested-With', 'crm')
        .set('Cookie', ownerA.cookie)
        .send({
          name: 'Post-Rebalance Deal',
          pipeline_id: pSecondA.id,
          stage_id: overflowStage.id,
        });
      expect(rebalancedCreate.status).toBe(201);
      expect(rebalancedCreate.body.position).toBeLessThan(2_147_483_500);
      expect(rebalancedCreate.body.position % 1024).toBe(0);

      // Verify existing dealAtMax was safely rebalanced without DB integer overflow
      const afterMaxCheck = await request(app.getHttpServer())
        .get(`/api/v1/workspaces/${ownerA.workspace.id}/deals/${dealAtMax.id}`)
        .set('Cookie', ownerA.cookie);
      expect(afterMaxCheck.status).toBe(200);
      expect(afterMaxCheck.body.position).toBeLessThan(rebalancedCreate.body.position);
    });

    it('4.4 enforces tenant isolation, RLS fail-closed behavior, and strict rejection of spoofed ownership fields', async () => {
      // Unset workspace context fails closed on deals & deal_people & history
      expect(await prismaService.deal.findMany()).toEqual([]);
      expect(await prismaService.dealPerson.findMany()).toEqual([]);
      expect(await prismaService.dealStageHistory.findMany()).toEqual([]);

      await expect(
        prismaService.$executeRaw`
          INSERT INTO deals (workspace_id, pipeline_id, stage_id, name, created_by)
          VALUES (${ownerA.workspace.id}::uuid, ${pDefaultA.id}::uuid, ${pDefaultA.stages![0]!.id}::uuid, 'RLS Spoof', ${ownerA.user.id}::uuid)
        `,
      ).rejects.toThrow();

      // Reject spoofed workspace/owner/system fields -> 400
      expect(
        (
          await request(app.getHttpServer())
            .post(`/api/v1/workspaces/${ownerA.workspace.id}/deals`)
            .set('X-Requested-With', 'crm')
            .set('Cookie', ownerA.cookie)
            .send({
              name: 'Spoof',
              workspace_id: ownerB.workspace.id,
              created_by: ownerB.user.id,
            })
        ).status,
      ).toBe(400);

      // Create deal in Workspace B
      const dealB = (
        await request(app.getHttpServer())
          .post(`/api/v1/workspaces/${ownerB.workspace.id}/deals`)
          .set('X-Requested-With', 'crm')
          .set('Cookie', ownerB.cookie)
          .send({
            name: 'Secret Deal B',
            pipeline_id: pDefaultB.id,
            stage_id: pDefaultB.stages![0]!.id,
          })
      ).body as DealResponse;

      // Workspace A hitting Workspace B routes -> 403
      expect(
        (
          await request(app.getHttpServer())
            .get(`/api/v1/workspaces/${ownerB.workspace.id}/deals`)
            .set('Cookie', ownerA.cookie)
        ).status,
      ).toBe(403);

      // Workspace A referencing Workspace B dealId under Workspace A route -> 404 (no existence leak)
      expect(
        (
          await request(app.getHttpServer())
            .get(`/api/v1/workspaces/${ownerA.workspace.id}/deals/${dealB.id}`)
            .set('Cookie', ownerA.cookie)
        ).status,
      ).toBe(404);

      expect(
        (
          await request(app.getHttpServer())
            .patch(`/api/v1/workspaces/${ownerA.workspace.id}/deals/${dealB.id}`)
            .set('X-Requested-With', 'crm')
            .set('Cookie', ownerA.cookie)
            .send({ name: 'Cross Hack', expected_version: 1 })
        ).status,
      ).toBe(404);

      expect(
        (
          await request(app.getHttpServer())
            .post(
              `/api/v1/workspaces/${ownerA.workspace.id}/deals/${dealB.id}/move`,
            )
            .set('X-Requested-With', 'crm')
            .set('Cookie', ownerA.cookie)
            .send({
              to_stage_id: pDefaultA.stages![0]!.id,
              expected_version: 1,
            })
        ).status,
      ).toBe(404);

      expect(
        (
          await request(app.getHttpServer())
            .get(
              `/api/v1/workspaces/${ownerA.workspace.id}/deals/${dealB.id}/history`,
            )
            .set('Cookie', ownerA.cookie)
        ).status,
      ).toBe(404);
    });
  });

  describe('5. Phase 2C Hardening Regression Tests (Filters, CLF, Move Safeguards & Cleanup Concurrency)', () => {
    let owner: UserWorkspaceContext;
    let pDefault: PipelineResponse;
    let pSecond: PipelineResponse;

    beforeAll(async () => {
      owner = await registerUser(
        `owner_d5_${testRunId}@test.com`,
        'Owner D5',
        'Hardening Corp',
      );
      pDefault = (
        await request(app.getHttpServer())
          .get(`/api/v1/workspaces/${owner.workspace.id}/pipelines`)
          .set('Cookie', owner.cookie)
      ).body[0];

      pSecond = (
        await request(app.getHttpServer())
          .post(`/api/v1/workspaces/${owner.workspace.id}/pipelines`)
          .set('X-Requested-With', 'crm')
          .set('Cookie', owner.cookie)
          .send({
            name: 'Hardening Pipeline',
            stages: [
              { name: 'H Open', stage_type: 'open', probability: 20 },
              { name: 'H Won', stage_type: 'won' },
            ],
          })
      ).body;
    });

    it('5.1 rejects non-string contains, impossible timestamp rollovers, and excessive filters with 400; handles CLF 4-decimal currency', async () => {
      // CLF 4-decimal currency creation, update, and over-precision rejection
      const clfCreate = await request(app.getHttpServer())
        .post(`/api/v1/workspaces/${owner.workspace.id}/deals`)
        .set('X-Requested-With', 'crm')
        .set('Cookie', owner.cookie)
        .send({ name: 'Chilean UF Deal', amount: '123.4567', currency: 'CLF' });
      expect(clfCreate.status).toBe(201);
      expect(clfCreate.body.amount).toBe('123.4567');
      expect(clfCreate.body.currency).toBe('CLF');

      const clfPatch = await request(app.getHttpServer())
        .patch(`/api/v1/workspaces/${owner.workspace.id}/deals/${clfCreate.body.id}`)
        .set('X-Requested-With', 'crm')
        .set('Cookie', owner.cookie)
        .send({ amount: '123.45', expected_version: 1 });
      expect(clfPatch.status).toBe(200);
      expect(clfPatch.body.amount).toBe('123.4500');

      const clfBad = await request(app.getHttpServer())
        .post(`/api/v1/workspaces/${owner.workspace.id}/deals`)
        .set('X-Requested-With', 'crm')
        .set('Cookie', owner.cookie)
        .send({ name: 'Bad CLF', amount: '123.45678', currency: 'CLF' });
      expect(clfBad.status).toBe(400);

      // contains on non-string fields -> 400 (never 500)
      for (const field of ['amount', 'expected_close_date', 'created_at', 'position']) {
        const res = await request(app.getHttpServer())
          .get(
            `/api/v1/workspaces/${owner.workspace.id}/deals?filters=${encodeURIComponent(
              JSON.stringify([{ field, op: 'contains', value: '123' }]),
            )}`,
          )
          .set('Cookie', owner.cookie);
        expect(res.status).toBe(400);
      }

      // Impossible calendar rollover on timestamp filter -> 400
      const badDateRes = await request(app.getHttpServer())
        .get(
          `/api/v1/workspaces/${owner.workspace.id}/deals?filters=${encodeURIComponent(
            JSON.stringify([
              { field: 'created_at', op: 'gt', value: '2026-02-30T10:00:00Z' },
            ]),
          )}`,
        )
        .set('Cookie', owner.cookie);
      expect(badDateRes.status).toBe(400);

      // Too many filters (> 25) -> 400
      const tooManyFilters = Array.from({ length: 26 }, () => ({
        field: 'name',
        op: 'contains',
        value: 'UF',
      }));
      const tooManyRes = await request(app.getHttpServer())
        .get(
          `/api/v1/workspaces/${owner.workspace.id}/deals?filters=${encodeURIComponent(
            JSON.stringify(tooManyFilters),
          )}`,
        )
        .set('Cookie', owner.cookie);
      expect(tooManyRes.status).toBe(400);
    });

    it('5.2 prevents PATCH from bypassing move validation/concurrency and records history on PATCH stage changes', async () => {
      const deal = (
        await request(app.getHttpServer())
          .post(`/api/v1/workspaces/${owner.workspace.id}/deals`)
          .set('X-Requested-With', 'crm')
          .set('Cookie', owner.cookie)
          .send({ name: 'Patch Move Guard Deal' })
      ).body as DealResponse;

      // PATCH stage change without expected_version -> 400
      const bypassAttempt = await request(app.getHttpServer())
        .patch(`/api/v1/workspaces/${owner.workspace.id}/deals/${deal.id}`)
        .set('X-Requested-With', 'crm')
        .set('Cookie', owner.cookie)
        .send({
          pipeline_id: pSecond.id,
          stage_id: pSecond.stages![1]!.id,
        });
      expect(bypassAttempt.status).toBe(400);

      // PATCH stage change with valid expected_version -> 200, updates closedAt and writes history
      const patchMove = await request(app.getHttpServer())
        .patch(`/api/v1/workspaces/${owner.workspace.id}/deals/${deal.id}`)
        .set('X-Requested-With', 'crm')
        .set('Cookie', owner.cookie)
        .send({
          pipeline_id: pSecond.id,
          stage_id: pSecond.stages![1]!.id,
          expected_version: 1,
        });
      expect(patchMove.status).toBe(200);
      expect(patchMove.body.version).toBe(2);
      expect(patchMove.body.closedAt).not.toBeNull();

      const histRes = await request(app.getHttpServer())
        .get(`/api/v1/workspaces/${owner.workspace.id}/deals/${deal.id}/history`)
        .set('Cookie', owner.cookie);
      expect(histRes.body).toHaveLength(2);
      expect(histRes.body[0].previousPipelineId).toBe(pDefault.id);
      expect(histRes.body[0].newPipelineId).toBe(pSecond.id);
    });

    it('5.3 serializes concurrent primary-contact promotions and concurrent company/person cleanup without deadlocks or orphans', async () => {
      const [c1, c2, c3] = await Promise.all(
        ['Race Co 1', 'Race Co 2', 'Race Co 3'].map((name) =>
          request(app.getHttpServer())
            .post(`/api/v1/workspaces/${owner.workspace.id}/companies`)
            .set('X-Requested-With', 'crm')
            .set('Cookie', owner.cookie)
            .send({ name }),
        ),
      );
      const [p1, p2, p3] = await Promise.all(
        ['P One', 'P Two', 'P Three'].map((first_name) =>
          request(app.getHttpServer())
            .post(`/api/v1/workspaces/${owner.workspace.id}/people`)
            .set('X-Requested-With', 'crm')
            .set('Cookie', owner.cookie)
            .send({ first_name }),
        ),
      );

      const deal = (
        await request(app.getHttpServer())
          .post(`/api/v1/workspaces/${owner.workspace.id}/deals`)
          .set('X-Requested-With', 'crm')
          .set('Cookie', owner.cookie)
          .send({ name: 'Concurrent Assoc Deal' })
      ).body as DealResponse;

      // Concurrent primary-contact additions -> all 3 link, at most 1 is_primary
      const addPrimaryResults = await Promise.all(
        [p1!.body.id, p2!.body.id, p3!.body.id].map((personId) =>
          request(app.getHttpServer())
            .post(
              `/api/v1/workspaces/${owner.workspace.id}/deals/${deal.id}/contacts`,
            )
            .set('X-Requested-With', 'crm')
            .set('Cookie', owner.cookie)
            .send({ person_id: personId, is_primary: true }),
        ),
      );
      for (const r of addPrimaryResults) {
        expect(r.status).toBe(201);
      }

      const afterPrimaries = await request(app.getHttpServer())
        .get(`/api/v1/workspaces/${owner.workspace.id}/deals/${deal.id}`)
        .set('Cookie', owner.cookie);
      expect(
        afterPrimaries.body.contacts.filter((c: { isPrimary: boolean }) => c.isPrimary),
      ).toHaveLength(1);

      // Concurrent DELETE /companies/:id vs PATCH /deals/:id assigning that company
      const [delCompRes, assignCompRes] = await Promise.all([
        request(app.getHttpServer())
          .delete(
            `/api/v1/workspaces/${owner.workspace.id}/companies/${c1!.body.id}`,
          )
          .set('X-Requested-With', 'crm')
          .set('Cookie', owner.cookie),
        request(app.getHttpServer())
          .patch(`/api/v1/workspaces/${owner.workspace.id}/deals/${deal.id}`)
          .set('X-Requested-With', 'crm')
          .set('Cookie', owner.cookie)
          .send({ company_id: c1!.body.id, expected_version: 1 }),
      ]);
      expect(delCompRes.status).toBe(200);
      expect([200, 400]).toContain(assignCompRes.status);

      // Concurrent POST /companies/bulk-delete vs POST /deals referencing c2
      const [bulkDelCoRes, createWithC2Res] = await Promise.all([
        request(app.getHttpServer())
          .post(`/api/v1/workspaces/${owner.workspace.id}/companies/bulk-delete`)
          .set('X-Requested-With', 'crm')
          .set('Cookie', owner.cookie)
          .send({ ids: [c2!.body.id, c3!.body.id] }),
        request(app.getHttpServer())
          .post(`/api/v1/workspaces/${owner.workspace.id}/deals`)
          .set('X-Requested-With', 'crm')
          .set('Cookie', owner.cookie)
          .send({ name: 'Race C2 Deal', company_id: c2!.body.id }),
      ]);
      expect(bulkDelCoRes.status).toBe(201);
      expect([201, 400]).toContain(createWithC2Res.status);

      // Concurrent DELETE /people/:id & bulk-delete vs contact association
      const p4 = (
        await request(app.getHttpServer())
          .post(`/api/v1/workspaces/${owner.workspace.id}/people`)
          .set('X-Requested-With', 'crm')
          .set('Cookie', owner.cookie)
          .send({ first_name: 'P Four' })
      ).body;

      const [delP4Res, addP4Res, bulkDelPeopleRes] = await Promise.all([
        request(app.getHttpServer())
          .delete(`/api/v1/workspaces/${owner.workspace.id}/people/${p4.id}`)
          .set('X-Requested-With', 'crm')
          .set('Cookie', owner.cookie),
        request(app.getHttpServer())
          .post(
            `/api/v1/workspaces/${owner.workspace.id}/deals/${deal.id}/contacts`,
          )
          .set('X-Requested-With', 'crm')
          .set('Cookie', owner.cookie)
          .send({ person_id: p4.id, is_primary: false }),
        request(app.getHttpServer())
          .post(`/api/v1/workspaces/${owner.workspace.id}/people/bulk-delete`)
          .set('X-Requested-With', 'crm')
          .set('Cookie', owner.cookie)
          .send({ ids: [p1!.body.id, p2!.body.id] }),
      ]);
      expect(delP4Res.status).toBe(200);
      expect([201, 400]).toContain(addP4Res.status);
      expect(bulkDelPeopleRes.status).toBe(201);

      // Verify PostgreSQL invariants directly: zero active deals pointing to deleted companies,
      // and zero deal_people rows pointing to deleted people
      const orphanStats = await withWorkspace(
        prismaService,
        { userId: owner.user.id, workspaceId: owner.workspace.id },
        async (tx) => {
          const deletedCompanyDeals = await tx.$queryRaw<Array<{ count: number }>>`
            SELECT COUNT(*)::int AS count
            FROM deals d
            JOIN companies c ON c.id = d.company_id
            WHERE d.workspace_id = ${owner.workspace.id}::uuid
              AND d.deleted_at IS NULL
              AND c.deleted_at IS NOT NULL
          `;
          const deletedPersonLinks = await tx.$queryRaw<Array<{ count: number }>>`
            SELECT COUNT(*)::int AS count
            FROM deal_people dp
            JOIN people p ON p.id = dp.person_id
            WHERE dp.workspace_id = ${owner.workspace.id}::uuid
              AND p.deleted_at IS NOT NULL
          `;
          return {
            deletedCompanyDeals: deletedCompanyDeals[0]?.count ?? 0,
            deletedPersonLinks: deletedPersonLinks[0]?.count ?? 0,
          };
        },
      );
      expect(orphanStats).toEqual({
        deletedCompanyDeals: 0,
        deletedPersonLinks: 0,
      });
    });
  });

  describe('6. Phase 2C Final Regression Coverage Completion', () => {
    let owner: UserWorkspaceContext;
    let otherWorkspace: UserWorkspaceContext;
    let pDefault: PipelineResponse;
    let pSecond: PipelineResponse;
    let pOtherWs: PipelineResponse;

    beforeAll(async () => {
      owner = await registerUser(
        `owner_d6_${testRunId}@test.com`,
        'Owner D6',
        'Regression Alpha',
      );
      otherWorkspace = await registerUser(
        `other_d6_${testRunId}@test.com`,
        'Other D6',
        'Regression Beta',
      );

      pDefault = (
        await request(app.getHttpServer())
          .get(`/api/v1/workspaces/${owner.workspace.id}/pipelines`)
          .set('Cookie', owner.cookie)
      ).body[0];

      pSecond = (
        await request(app.getHttpServer())
          .post(`/api/v1/workspaces/${owner.workspace.id}/pipelines`)
          .set('X-Requested-With', 'crm')
          .set('Cookie', owner.cookie)
          .send({
            name: 'Regression Pipeline Two',
            stages: [
              { name: 'Reg Open', stage_type: 'open', probability: 25 },
              { name: 'Reg Won', stage_type: 'won' },
              { name: 'Reg Lost', stage_type: 'lost' },
            ],
          })
      ).body;

      pOtherWs = (
        await request(app.getHttpServer())
          .get(`/api/v1/workspaces/${otherWorkspace.workspace.id}/pipelines`)
          .set('Cookie', otherWorkspace.cookie)
      ).body[0];
    });

    it('6.1 serializes PATCH stage/pipeline changes against stage and pipeline archival with zero orphans or invalid history', async () => {
      // 1) Same-pipeline PATCH stage change vs stage archival
      const ephemStageSame = (
        await request(app.getHttpServer())
          .post(
            `/api/v1/workspaces/${owner.workspace.id}/pipelines/${pSecond.id}/stages`,
          )
          .set('X-Requested-With', 'crm')
          .set('Cookie', owner.cookie)
          .send({ name: 'Patch Ephemeral Same', stage_type: 'open', probability: 15 })
      ).body as PipelineStageResponse;

      const dealSame = (
        await request(app.getHttpServer())
          .post(`/api/v1/workspaces/${owner.workspace.id}/deals`)
          .set('X-Requested-With', 'crm')
          .set('Cookie', owner.cookie)
          .send({
            name: 'Patch Stage Archive Race',
            pipeline_id: pSecond.id,
            stage_id: pSecond.stages![0]!.id,
          })
      ).body as DealResponse;

      const [patchSameRes, archiveStageSameRes] = await Promise.all([
        request(app.getHttpServer())
          .patch(`/api/v1/workspaces/${owner.workspace.id}/deals/${dealSame.id}`)
          .set('X-Requested-With', 'crm')
          .set('Cookie', owner.cookie)
          .send({
            stage_id: ephemStageSame.id,
            expected_version: dealSame.version,
          }),
        request(app.getHttpServer())
          .delete(
            `/api/v1/workspaces/${owner.workspace.id}/pipelines/${pSecond.id}/stages/${ephemStageSame.id}`,
          )
          .set('X-Requested-With', 'crm')
          .set('Cookie', owner.cookie),
      ]);

      expect(patchSameRes.status).not.toBe(500);
      expect(archiveStageSameRes.status).not.toBe(500);
      const sameOutcomeValid =
        (patchSameRes.status === 200 && archiveStageSameRes.status === 409) ||
        (archiveStageSameRes.status === 200 && patchSameRes.status === 400);
      expect(sameOutcomeValid).toBe(true);

      // 2) Cross-pipeline PATCH pipeline/stage change vs stage archival
      const ephemStageCross = (
        await request(app.getHttpServer())
          .post(
            `/api/v1/workspaces/${owner.workspace.id}/pipelines/${pSecond.id}/stages`,
          )
          .set('X-Requested-With', 'crm')
          .set('Cookie', owner.cookie)
          .send({ name: 'Patch Ephemeral Cross', stage_type: 'open', probability: 35 })
      ).body as PipelineStageResponse;

      const dealCrossStage = (
        await request(app.getHttpServer())
          .post(`/api/v1/workspaces/${owner.workspace.id}/deals`)
          .set('X-Requested-With', 'crm')
          .set('Cookie', owner.cookie)
          .send({
            name: 'Patch Cross Stage Archive Race',
            pipeline_id: pDefault.id,
            stage_id: pDefault.stages![0]!.id,
          })
      ).body as DealResponse;

      const [patchCrossStageRes, archiveCrossStageRes] = await Promise.all([
        request(app.getHttpServer())
          .patch(
            `/api/v1/workspaces/${owner.workspace.id}/deals/${dealCrossStage.id}`,
          )
          .set('X-Requested-With', 'crm')
          .set('Cookie', owner.cookie)
          .send({
            pipeline_id: pSecond.id,
            stage_id: ephemStageCross.id,
            expected_version: dealCrossStage.version,
          }),
        request(app.getHttpServer())
          .delete(
            `/api/v1/workspaces/${owner.workspace.id}/pipelines/${pSecond.id}/stages/${ephemStageCross.id}`,
          )
          .set('X-Requested-With', 'crm')
          .set('Cookie', owner.cookie),
      ]);

      expect(patchCrossStageRes.status).not.toBe(500);
      expect(archiveCrossStageRes.status).not.toBe(500);
      const crossStageOutcomeValid =
        (patchCrossStageRes.status === 200 && archiveCrossStageRes.status === 409) ||
        (archiveCrossStageRes.status === 200 && patchCrossStageRes.status === 400);
      expect(crossStageOutcomeValid).toBe(true);

      // 3) Cross-pipeline PATCH pipeline/stage change vs pipeline archival
      const tempPipeline = (
        await request(app.getHttpServer())
          .post(`/api/v1/workspaces/${owner.workspace.id}/pipelines`)
          .set('X-Requested-With', 'crm')
          .set('Cookie', owner.cookie)
          .send({
            name: 'Patch Ephemeral Pipeline',
            stages: [
              { name: 'Temp Open', stage_type: 'open', probability: 20 },
              { name: 'Temp Won', stage_type: 'won' },
            ],
          })
      ).body as PipelineResponse;

      const dealPipelineRace = (
        await request(app.getHttpServer())
          .post(`/api/v1/workspaces/${owner.workspace.id}/deals`)
          .set('X-Requested-With', 'crm')
          .set('Cookie', owner.cookie)
          .send({
            name: 'Patch Pipeline Archive Race',
            pipeline_id: pDefault.id,
            stage_id: pDefault.stages![0]!.id,
          })
      ).body as DealResponse;

      const [patchPipeRes, archivePipeRes] = await Promise.all([
        request(app.getHttpServer())
          .patch(
            `/api/v1/workspaces/${owner.workspace.id}/deals/${dealPipelineRace.id}`,
          )
          .set('X-Requested-With', 'crm')
          .set('Cookie', owner.cookie)
          .send({
            pipeline_id: tempPipeline.id,
            stage_id: tempPipeline.stages![0]!.id,
            expected_version: dealPipelineRace.version,
          }),
        request(app.getHttpServer())
          .delete(
            `/api/v1/workspaces/${owner.workspace.id}/pipelines/${tempPipeline.id}`,
          )
          .set('X-Requested-With', 'crm')
          .set('Cookie', owner.cookie),
      ]);

      expect(patchPipeRes.status).not.toBe(500);
      expect(archivePipeRes.status).not.toBe(500);
      const pipeOutcomeValid =
        (patchPipeRes.status === 200 && archivePipeRes.status === 409) ||
        (archivePipeRes.status === 200 && patchPipeRes.status === 400);
      expect(pipeOutcomeValid).toBe(true);

      // Verify PostgreSQL state directly: zero active deals in archived stage/pipeline,
      // and every deal's history matches its actual final stage & version
      const dbVerification = await withWorkspace(
        prismaService,
        { userId: owner.user.id, workspaceId: owner.workspace.id },
        async (tx) => {
          const orphanedDeals = await tx.$queryRaw<Array<{ id: string }>>`
            SELECT d.id
            FROM deals d
            JOIN pipelines p ON p.id = d.pipeline_id
            JOIN pipeline_stages s ON s.id = d.stage_id
            WHERE d.workspace_id = ${owner.workspace.id}::uuid
              AND d.deleted_at IS NULL
              AND (p.deleted_at IS NOT NULL OR s.deleted_at IS NOT NULL)
          `;

          const dealIds = [dealSame.id, dealCrossStage.id, dealPipelineRace.id];
          const deals = await tx.deal.findMany({
            where: { workspaceId: owner.workspace.id, id: { in: dealIds } },
            select: { id: true, pipelineId: true, stageId: true, version: true },
          });
          const histories = await tx.dealStageHistory.findMany({
            where: { workspaceId: owner.workspace.id, dealId: { in: dealIds } },
            orderBy: [{ changedAt: 'asc' }, { id: 'asc' }],
          });
          return { orphanedDeals, deals, histories };
        },
      );

      expect(dbVerification.orphanedDeals).toEqual([]);

      const assertDealHistoryConsistency = (
        dealId: string,
        patchSucceeded: boolean,
        expectedFinalStageId: string,
      ) => {
        const dealRow = dbVerification.deals.find((d) => d.id === dealId)!;
        const rows = dbVerification.histories.filter((h) => h.dealId === dealId);
        if (patchSucceeded) {
          expect(dealRow.version).toBe(2);
          expect(dealRow.stageId).toBe(expectedFinalStageId);
          expect(rows).toHaveLength(2);
          expect(rows[1]!.newStageId).toBe(expectedFinalStageId);
        } else {
          expect(dealRow.version).toBe(1);
          expect(rows).toHaveLength(1);
          expect(rows[0]!.reason).toBe('deal_created');
        }
      };

      assertDealHistoryConsistency(
        dealSame.id,
        patchSameRes.status === 200,
        ephemStageSame.id,
      );
      assertDealHistoryConsistency(
        dealCrossStage.id,
        patchCrossStageRes.status === 200,
        ephemStageCross.id,
      );
      assertDealHistoryConsistency(
        dealPipelineRace.id,
        patchPipeRes.status === 200,
        tempPipeline.stages![0]!.id,
      );
    });

    it('6.2 enforces cross-workspace mutation isolation on PATCH, contact associations, and bulk-delete', async () => {
      const foreignCompany = (
        await request(app.getHttpServer())
          .post(`/api/v1/workspaces/${otherWorkspace.workspace.id}/companies`)
          .set('X-Requested-With', 'crm')
          .set('Cookie', otherWorkspace.cookie)
          .send({ name: 'Foreign Isolation Co' })
      ).body;

      const foreignPerson = (
        await request(app.getHttpServer())
          .post(`/api/v1/workspaces/${otherWorkspace.workspace.id}/people`)
          .set('X-Requested-With', 'crm')
          .set('Cookie', otherWorkspace.cookie)
          .send({ first_name: 'Foreign', last_name: 'Person' })
      ).body;

      const foreignDeal = (
        await request(app.getHttpServer())
          .post(`/api/v1/workspaces/${otherWorkspace.workspace.id}/deals`)
          .set('X-Requested-With', 'crm')
          .set('Cookie', otherWorkspace.cookie)
          .send({
            name: 'Foreign Untouched Deal',
            pipeline_id: pOtherWs.id,
            stage_id: pOtherWs.stages![0]!.id,
          })
      ).body as DealResponse;

      const ownDeal = (
        await request(app.getHttpServer())
          .post(`/api/v1/workspaces/${owner.workspace.id}/deals`)
          .set('X-Requested-With', 'crm')
          .set('Cookie', owner.cookie)
          .send({
            name: 'Own Isolation Deal',
            pipeline_id: pDefault.id,
            stage_id: pDefault.stages![0]!.id,
          })
      ).body as DealResponse;

      const ownDisposableDeal = (
        await request(app.getHttpServer())
          .post(`/api/v1/workspaces/${owner.workspace.id}/deals`)
          .set('X-Requested-With', 'crm')
          .set('Cookie', owner.cookie)
          .send({ name: 'Own Bulk Disposable Deal' })
      ).body as DealResponse;

      // PATCH assigning foreign company -> 400
      const patchForeignCo = await request(app.getHttpServer())
        .patch(`/api/v1/workspaces/${owner.workspace.id}/deals/${ownDeal.id}`)
        .set('X-Requested-With', 'crm')
        .set('Cookie', owner.cookie)
        .send({ company_id: foreignCompany.id, expected_version: 1 });
      expect(patchForeignCo.status).toBe(400);

      // PATCH assigning foreign owner -> 400
      const patchForeignOwner = await request(app.getHttpServer())
        .patch(`/api/v1/workspaces/${owner.workspace.id}/deals/${ownDeal.id}`)
        .set('X-Requested-With', 'crm')
        .set('Cookie', owner.cookie)
        .send({ owner_id: otherWorkspace.user.id, expected_version: 1 });
      expect(patchForeignOwner.status).toBe(400);

      // PATCH assigning foreign pipeline + stage -> 400
      const patchForeignPipelineStage = await request(app.getHttpServer())
        .patch(`/api/v1/workspaces/${owner.workspace.id}/deals/${ownDeal.id}`)
        .set('X-Requested-With', 'crm')
        .set('Cookie', owner.cookie)
        .send({
          pipeline_id: pOtherWs.id,
          stage_id: pOtherWs.stages![0]!.id,
          expected_version: 1,
        });
      expect(patchForeignPipelineStage.status).toBe(400);

      // PATCH assigning foreign stage inside own pipeline -> 400
      const patchForeignStageOnly = await request(app.getHttpServer())
        .patch(`/api/v1/workspaces/${owner.workspace.id}/deals/${ownDeal.id}`)
        .set('X-Requested-With', 'crm')
        .set('Cookie', owner.cookie)
        .send({
          stage_id: pOtherWs.stages![0]!.id,
          expected_version: 1,
        });
      expect(patchForeignStageOnly.status).toBe(400);

      // POST contact association with foreign person -> 400
      const addForeignPerson = await request(app.getHttpServer())
        .post(`/api/v1/workspaces/${owner.workspace.id}/deals/${ownDeal.id}/contacts`)
        .set('X-Requested-With', 'crm')
        .set('Cookie', owner.cookie)
        .send({ person_id: foreignPerson.id, is_primary: true });
      expect(addForeignPerson.status).toBe(400);

      // PATCH contact association with foreign person -> 404
      const patchForeignPerson = await request(app.getHttpServer())
        .patch(
          `/api/v1/workspaces/${owner.workspace.id}/deals/${ownDeal.id}/contacts/${foreignPerson.id}`,
        )
        .set('X-Requested-With', 'crm')
        .set('Cookie', owner.cookie)
        .send({ is_primary: true, role: 'Spoof' });
      expect(patchForeignPerson.status).toBe(404);

      // Bulk-delete containing only foreign deal ID -> 201, deleted: 0
      const bulkForeignOnly = await request(app.getHttpServer())
        .post(`/api/v1/workspaces/${owner.workspace.id}/deals/bulk-delete`)
        .set('X-Requested-With', 'crm')
        .set('Cookie', owner.cookie)
        .send({ ids: [foreignDeal.id] });
      expect(bulkForeignOnly.status).toBe(201);
      expect(bulkForeignOnly.body).toEqual({ deleted: 0 });

      // Bulk-delete containing mixed own + foreign deal IDs -> 201, deleted: 1
      const bulkMixed = await request(app.getHttpServer())
        .post(`/api/v1/workspaces/${owner.workspace.id}/deals/bulk-delete`)
        .set('X-Requested-With', 'crm')
        .set('Cookie', owner.cookie)
        .send({ ids: [ownDisposableDeal.id, foreignDeal.id] });
      expect(bulkMixed.status).toBe(201);
      expect(bulkMixed.body).toEqual({ deleted: 1 });

      // Verify PostgreSQL state in both workspaces directly
      const ownDbState = await withWorkspace(
        prismaService,
        { userId: owner.user.id, workspaceId: owner.workspace.id },
        async (tx) => {
          const dealRow = await tx.deal.findUnique({ where: { id: ownDeal.id } });
          const disposableRow = await tx.deal.findUnique({
            where: { id: ownDisposableDeal.id },
          });
          const contactCount = await tx.dealPerson.count({
            where: { workspaceId: owner.workspace.id, dealId: ownDeal.id },
          });
          return { dealRow, disposableRow, contactCount };
        },
      );
      expect(ownDbState.dealRow).toMatchObject({
        id: ownDeal.id,
        pipelineId: pDefault.id,
        stageId: pDefault.stages![0]!.id,
        companyId: null,
        ownerId: null,
        version: 1,
        deletedAt: null,
      });
      expect(ownDbState.disposableRow?.deletedAt).not.toBeNull();
      expect(ownDbState.contactCount).toBe(0);

      const foreignDbState = await withWorkspace(
        prismaService,
        {
          userId: otherWorkspace.user.id,
          workspaceId: otherWorkspace.workspace.id,
        },
        async (tx) => {
          return tx.deal.findUnique({ where: { id: foreignDeal.id } });
        },
      );
      expect(foreignDbState).toMatchObject({
        id: foreignDeal.id,
        name: 'Foreign Untouched Deal',
        version: 1,
        deletedAt: null,
      });
    });

    it('6.3 rolls back entire deal mutation if deal_stage_history insert fails mid-transaction', async () => {
      const leadStage = pDefault.stages![0]!;
      const proposalStage = pDefault.stages![1]!;
      const wonStage = pDefault.stages!.find((s) => s.stageType === 'won')!;

      const created = (
        await request(app.getHttpServer())
          .post(`/api/v1/workspaces/${owner.workspace.id}/deals`)
          .set('X-Requested-With', 'crm')
          .set('Cookie', owner.cookie)
          .send({
            name: 'Rollback Integrity Deal',
            pipeline_id: pDefault.id,
            stage_id: leadStage.id,
          })
      ).body as DealResponse;

      const snapshotBefore = await withWorkspace(
        prismaService,
        { userId: owner.user.id, workspaceId: owner.workspace.id },
        async (tx) => {
          const deal = await tx.deal.findUniqueOrThrow({ where: { id: created.id } });
          const historyCount = await tx.dealStageHistory.count({
            where: { workspaceId: owner.workspace.id, dealId: created.id },
          });
          return { deal, historyCount };
        },
      );
      expect(snapshotBefore.historyCount).toBe(1);

      const origTransaction = prismaService.$transaction.bind(prismaService);

      // 1) Failure during deal_stage_history insert on POST /move rolls back deals UPDATE
      const installHistoryInsertFailure = () =>
        jest.spyOn(prismaService, '$transaction').mockImplementation(((
          fnOrArr: unknown,
          options?: unknown,
        ) => {
          if (typeof fnOrArr !== 'function') {
            return (origTransaction as (arg: unknown, opts?: unknown) => Promise<unknown>)(
              fnOrArr,
              options,
            );
          }
          const fn = fnOrArr as (tx: Prisma.TransactionClient) => Promise<unknown>;
          return origTransaction(async (tx) => {
            const origCreate = tx.dealStageHistory.create.bind(tx.dealStageHistory);
            jest
              .spyOn(tx.dealStageHistory, 'create')
              .mockImplementation(((args: Prisma.DealStageHistoryCreateArgs) => {
                // Force real PostgreSQL FK violation inside the same transaction after tx.deal.update ran
                const unchecked =
                  args.data as Prisma.DealStageHistoryUncheckedCreateInput;
                return origCreate({
                  ...args,
                  data: {
                    ...unchecked,
                    newStageId: '00000000-0000-0000-0000-000000000000',
                  },
                });
              }) as unknown as typeof tx.dealStageHistory.create);
            return fn(tx);
          }, options as never);
        }) as typeof prismaService.$transaction);

      const moveSpy = installHistoryInsertFailure();
      let failedMoveRes: request.Response;
      try {
        failedMoveRes = await request(app.getHttpServer())
          .post(`/api/v1/workspaces/${owner.workspace.id}/deals/${created.id}/move`)
          .set('X-Requested-With', 'crm')
          .set('Cookie', owner.cookie)
          .send({
            to_stage_id: proposalStage.id,
            expected_version: 1,
            reason: 'Must roll back',
          });
      } finally {
        moveSpy.mockRestore();
      }
      expect(failedMoveRes.status).toBe(500);

      // Verify complete rollback in PG after POST /move failure
      const afterFailedMove = await withWorkspace(
        prismaService,
        { userId: owner.user.id, workspaceId: owner.workspace.id },
        async (tx) => {
          const deal = await tx.deal.findUniqueOrThrow({ where: { id: created.id } });
          const historyCount = await tx.dealStageHistory.count({
            where: { workspaceId: owner.workspace.id, dealId: created.id },
          });
          return { deal, historyCount };
        },
      );
      expect(afterFailedMove.deal.stageId).toBe(leadStage.id);
      expect(afterFailedMove.deal.pipelineId).toBe(pDefault.id);
      expect(afterFailedMove.deal.version).toBe(1);
      expect(afterFailedMove.deal.position).toBe(snapshotBefore.deal.position);
      expect(afterFailedMove.deal.updatedAt.getTime()).toBe(
        snapshotBefore.deal.updatedAt.getTime(),
      );
      expect(afterFailedMove.deal.stageEnteredAt.getTime()).toBe(
        snapshotBefore.deal.stageEnteredAt.getTime(),
      );
      expect(afterFailedMove.deal.closedAt).toBeNull();
      expect(afterFailedMove.historyCount).toBe(1);

      // 2) Failure during deal_stage_history insert on PATCH stage+name change rolls back ALL updated fields
      const patchSpy = installHistoryInsertFailure();
      let failedPatchRes: request.Response;
      try {
        failedPatchRes = await request(app.getHttpServer())
          .patch(`/api/v1/workspaces/${owner.workspace.id}/deals/${created.id}`)
          .set('X-Requested-With', 'crm')
          .set('Cookie', owner.cookie)
          .send({
            name: 'Mutated Name Should Roll Back',
            stage_id: wonStage.id,
            expected_version: 1,
          });
      } finally {
        patchSpy.mockRestore();
      }
      expect(failedPatchRes.status).toBe(500);

      const afterFailedPatch = await withWorkspace(
        prismaService,
        { userId: owner.user.id, workspaceId: owner.workspace.id },
        async (tx) => {
          const deal = await tx.deal.findUniqueOrThrow({ where: { id: created.id } });
          const historyCount = await tx.dealStageHistory.count({
            where: { workspaceId: owner.workspace.id, dealId: created.id },
          });
          return { deal, historyCount };
        },
      );
      expect(afterFailedPatch.deal.name).toBe('Rollback Integrity Deal');
      expect(afterFailedPatch.deal.stageId).toBe(leadStage.id);
      expect(afterFailedPatch.deal.version).toBe(1);
      expect(afterFailedPatch.deal.closedAt).toBeNull();
      expect(afterFailedPatch.deal.updatedAt.getTime()).toBe(
        snapshotBefore.deal.updatedAt.getTime(),
      );
      expect(afterFailedPatch.historyCount).toBe(1);

      // 3) Normal move succeeds cleanly afterwards using version 1
      const recoveryMove = await request(app.getHttpServer())
        .post(`/api/v1/workspaces/${owner.workspace.id}/deals/${created.id}/move`)
        .set('X-Requested-With', 'crm')
        .set('Cookie', owner.cookie)
        .send({ to_stage_id: proposalStage.id, expected_version: 1 });
      expect(recoveryMove.status).toBe(200);
      expect(recoveryMove.body.version).toBe(2);
      expect(recoveryMove.body.stageId).toBe(proposalStage.id);
    });

    it('6.4 preserves exact 14-integer-digit monetary amount 12345678901234.12 across create, list, detail, and PostgreSQL', async () => {
      const exactAmount = '12345678901234.12';
      const dealName = `Large Precision ${testRunId}`;

      const createRes = await request(app.getHttpServer())
        .post(`/api/v1/workspaces/${owner.workspace.id}/deals`)
        .set('X-Requested-With', 'crm')
        .set('Cookie', owner.cookie)
        .send({
          name: dealName,
          amount: exactAmount,
          currency: 'USD',
        });
      expect(createRes.status).toBe(201);
      expect(createRes.body.amount).toBe(exactAmount);
      expect(createRes.body.currency).toBe('USD');
      const dealId: string = createRes.body.id;

      const listRes = await request(app.getHttpServer())
        .get(
          `/api/v1/workspaces/${owner.workspace.id}/deals?search=${encodeURIComponent(
            dealName,
          )}`,
        )
        .set('Cookie', owner.cookie);
      expect(listRes.status).toBe(200);
      expect(listRes.body.data).toHaveLength(1);
      expect(listRes.body.data[0].id).toBe(dealId);
      expect(listRes.body.data[0].amount).toBe(exactAmount);

      const detailRes = await request(app.getHttpServer())
        .get(`/api/v1/workspaces/${owner.workspace.id}/deals/${dealId}`)
        .set('Cookie', owner.cookie);
      expect(detailRes.status).toBe(200);
      expect(detailRes.body.amount).toBe(exactAmount);

      const dbRow = await withWorkspace(
        prismaService,
        { userId: owner.user.id, workspaceId: owner.workspace.id },
        async (tx) => {
          const [row] = await tx.$queryRaw<Array<{ amount_text: string }>>`
            SELECT amount::text AS amount_text
            FROM deals
            WHERE workspace_id = ${owner.workspace.id}::uuid
              AND id = ${dealId}::uuid
          `;
          return row;
        },
      );
      expect(dbRow?.amount_text).toBe('12345678901234.1200');
    });

    it('6.5 rebalances positions on repeated position:0 insertion and middle-gap exhaustion within workspace/stage scope', async () => {
      const rebalPipeline = (
        await request(app.getHttpServer())
          .post(`/api/v1/workspaces/${owner.workspace.id}/pipelines`)
          .set('X-Requested-With', 'crm')
          .set('Cookie', owner.cookie)
          .send({
            name: 'Rebalance Test Pipeline',
            stages: [
              { name: 'Staging', stage_type: 'open', probability: 10 },
              { name: 'Stage Zero', stage_type: 'open', probability: 30 },
              { name: 'Stage Middle', stage_type: 'open', probability: 60 },
              { name: 'Stage Untouched', stage_type: 'open', probability: 80 },
            ],
          })
      ).body as PipelineResponse;

      const staging = rebalPipeline.stages![0]!;
      const stageZero = rebalPipeline.stages![1]!;
      const stageMiddle = rebalPipeline.stages![2]!;
      const stageUntouched = rebalPipeline.stages![3]!;

      // Control deals in another stage and another workspace
      const untouchedDeal = (
        await request(app.getHttpServer())
          .post(`/api/v1/workspaces/${owner.workspace.id}/deals`)
          .set('X-Requested-With', 'crm')
          .set('Cookie', owner.cookie)
          .send({
            name: 'Untouched Stage Control',
            pipeline_id: rebalPipeline.id,
            stage_id: stageUntouched.id,
          })
      ).body as DealResponse;
      expect(untouchedDeal.position).toBe(1024);

      const foreignControlDeal = (
        await request(app.getHttpServer())
          .post(`/api/v1/workspaces/${otherWorkspace.workspace.id}/deals`)
          .set('X-Requested-With', 'crm')
          .set('Cookie', otherWorkspace.cookie)
          .send({
            name: 'Foreign Stage Control',
            pipeline_id: pOtherWs.id,
            stage_id: pOtherWs.stages![0]!.id,
          })
      ).body as DealResponse;
      const foreignInitialPos = foreignControlDeal.position;

      // Part A: Repeated insertion at position: 0 until firstPos === 1, then trigger rebalance
      const z0 = (
        await request(app.getHttpServer())
          .post(`/api/v1/workspaces/${owner.workspace.id}/deals`)
          .set('X-Requested-With', 'crm')
          .set('Cookie', owner.cookie)
          .send({
            name: 'Zero-0',
            pipeline_id: rebalPipeline.id,
            stage_id: stageZero.id,
          })
      ).body as DealResponse;
      expect(z0.position).toBe(1024);

      const zeroInsertedIds: string[] = [z0.id];
      for (let i = 1; i <= 11; i++) {
        const tmp = (
          await request(app.getHttpServer())
            .post(`/api/v1/workspaces/${owner.workspace.id}/deals`)
            .set('X-Requested-With', 'crm')
            .set('Cookie', owner.cookie)
            .send({
              name: `Zero-${i}`,
              pipeline_id: rebalPipeline.id,
              stage_id: staging.id,
            })
        ).body as DealResponse;

        const moved = await request(app.getHttpServer())
          .post(`/api/v1/workspaces/${owner.workspace.id}/deals/${tmp.id}/move`)
          .set('X-Requested-With', 'crm')
          .set('Cookie', owner.cookie)
          .send({
            to_stage_id: stageZero.id,
            position: 0,
            expected_version: tmp.version,
          });
        expect(moved.status).toBe(200);
        if (i === 10) {
          expect(moved.body.position).toBe(1);
        }
        if (i === 11) {
          // Rebalanced: new head gets 1024, existing 11 deals get 2048..12288
          expect(moved.body.position).toBe(1024);
        }
        zeroInsertedIds.unshift(tmp.id);
      }

      const zeroListRes = await request(app.getHttpServer())
        .get(
          `/api/v1/workspaces/${owner.workspace.id}/deals?stage_id=${stageZero.id}&sort_by=position&sort_order=asc&limit=50`,
        )
        .set('Cookie', owner.cookie);
      expect(zeroListRes.status).toBe(200);
      expect(zeroListRes.body.data.map((d: DealResponse) => d.id)).toEqual(
        zeroInsertedIds,
      );
      expect(zeroListRes.body.data.map((d: DealResponse) => d.position)).toEqual(
        zeroInsertedIds.map((_, idx) => (idx + 1) * 1024),
      );

      // Part B: Middle-position insertion until gap (1025 - 1024 = 1 < 2) exhausts, then trigger rebalance
      const mLeft = (
        await request(app.getHttpServer())
          .post(`/api/v1/workspaces/${owner.workspace.id}/deals`)
          .set('X-Requested-With', 'crm')
          .set('Cookie', owner.cookie)
          .send({
            name: 'Mid-Left',
            pipeline_id: rebalPipeline.id,
            stage_id: stageMiddle.id,
          })
      ).body as DealResponse;
      const mRight = (
        await request(app.getHttpServer())
          .post(`/api/v1/workspaces/${owner.workspace.id}/deals`)
          .set('X-Requested-With', 'crm')
          .set('Cookie', owner.cookie)
          .send({
            name: 'Mid-Right',
            pipeline_id: rebalPipeline.id,
            stage_id: stageMiddle.id,
          })
      ).body as DealResponse;
      expect(mLeft.position).toBe(1024);
      expect(mRight.position).toBe(2048);

      const middleTailIds: string[] = [mRight.id];
      for (let i = 1; i <= 11; i++) {
        const tmp = (
          await request(app.getHttpServer())
            .post(`/api/v1/workspaces/${owner.workspace.id}/deals`)
            .set('X-Requested-With', 'crm')
            .set('Cookie', owner.cookie)
            .send({
              name: `Mid-${i}`,
              pipeline_id: rebalPipeline.id,
              stage_id: staging.id,
            })
        ).body as DealResponse;

        const moved = await request(app.getHttpServer())
          .post(`/api/v1/workspaces/${owner.workspace.id}/deals/${tmp.id}/move`)
          .set('X-Requested-With', 'crm')
          .set('Cookie', owner.cookie)
          .send({
            to_stage_id: stageMiddle.id,
            position: 1,
            expected_version: tmp.version,
          });
        expect(moved.status).toBe(200);
        if (i === 10) {
          expect(moved.body.position).toBe(1025);
        }
        if (i === 11) {
          expect(moved.body.position).toBe(2048);
        }
        middleTailIds.unshift(tmp.id);
      }

      const expectedMiddleOrder = [mLeft.id, ...middleTailIds];
      const middleListRes = await request(app.getHttpServer())
        .get(
          `/api/v1/workspaces/${owner.workspace.id}/deals?stage_id=${stageMiddle.id}&sort_by=position&sort_order=asc&limit=50`,
        )
        .set('Cookie', owner.cookie);
      expect(middleListRes.status).toBe(200);
      expect(middleListRes.body.data.map((d: DealResponse) => d.id)).toEqual(
        expectedMiddleOrder,
      );
      expect(middleListRes.body.data.map((d: DealResponse) => d.position)).toEqual(
        expectedMiddleOrder.map((_, idx) => (idx + 1) * 1024),
      );

      // Verify PostgreSQL positions, uniqueness, positive bounds, and stage/workspace isolation
      const dbPositions = await withWorkspace(
        prismaService,
        { userId: owner.user.id, workspaceId: owner.workspace.id },
        async (tx) => {
          const zeroRows = await tx.deal.findMany({
            where: {
              workspaceId: owner.workspace.id,
              stageId: stageZero.id,
              deletedAt: null,
            },
            orderBy: [{ position: 'asc' }, { id: 'asc' }],
            select: { id: true, position: true },
          });
          const midRows = await tx.deal.findMany({
            where: {
              workspaceId: owner.workspace.id,
              stageId: stageMiddle.id,
              deletedAt: null,
            },
            orderBy: [{ position: 'asc' }, { id: 'asc' }],
            select: { id: true, position: true },
          });
          const untouched = await tx.deal.findUniqueOrThrow({
            where: { id: untouchedDeal.id },
            select: { position: true },
          });
          return { zeroRows, midRows, untouched };
        },
      );

      expect(dbPositions.zeroRows.map((r) => r.id)).toEqual(zeroInsertedIds);
      expect(new Set(dbPositions.zeroRows.map((r) => r.position)).size).toBe(
        zeroInsertedIds.length,
      );
      expect(dbPositions.midRows.map((r) => r.id)).toEqual(expectedMiddleOrder);
      expect(new Set(dbPositions.midRows.map((r) => r.position)).size).toBe(
        expectedMiddleOrder.length,
      );
      expect(dbPositions.untouched.position).toBe(1024);

      const foreignDbControl = await withWorkspace(
        prismaService,
        {
          userId: otherWorkspace.user.id,
          workspaceId: otherWorkspace.workspace.id,
        },
        async (tx) =>
          tx.deal.findUniqueOrThrow({
            where: { id: foreignControlDeal.id },
            select: { position: true },
          }),
      );
      expect(foreignDbControl.position).toBe(foreignInitialPos);
    }, 15000);

    it('6.6 handles Won -> Won, Won -> Lost, Lost -> Won, and Won/Lost -> Open transitions atomically', async () => {
      const open1 = pDefault.stages!.find((s) => s.stageType === 'open')!;
      const won1 = pDefault.stages!.find((s) => s.stageType === 'won')!;
      const lost1 = pDefault.stages!.find((s) => s.stageType === 'lost')!;

      const open2 = pSecond.stages!.find((s) => s.stageType === 'open')!;
      const won2 = pSecond.stages!.find((s) => s.stageType === 'won')!;
      const lost2 = pSecond.stages!.find((s) => s.stageType === 'lost')!;

      const deal = (
        await request(app.getHttpServer())
          .post(`/api/v1/workspaces/${owner.workspace.id}/deals`)
          .set('X-Requested-With', 'crm')
          .set('Cookie', owner.cookie)
          .send({
            name: 'Won Lost Matrix Deal',
            pipeline_id: pDefault.id,
            stage_id: open1.id,
          })
      ).body as DealResponse;
      expect(deal.closedAt).toBeNull();

      // 1) Open -> Won1 (sets closedAt)
      const toWon1 = await request(app.getHttpServer())
        .post(`/api/v1/workspaces/${owner.workspace.id}/deals/${deal.id}/move`)
        .set('X-Requested-With', 'crm')
        .set('Cookie', owner.cookie)
        .send({ to_stage_id: won1.id, expected_version: 1 });
      expect(toWon1.status).toBe(200);
      expect(toWon1.body.closedAt).not.toBeNull();
      const firstWonClosedAt: string = toWon1.body.closedAt;

      // 2) Won1 -> Won2 (cross-pipeline Won -> Won preserves existing closedAt)
      const toWon2 = await request(app.getHttpServer())
        .post(`/api/v1/workspaces/${owner.workspace.id}/deals/${deal.id}/move`)
        .set('X-Requested-With', 'crm')
        .set('Cookie', owner.cookie)
        .send({
          to_pipeline_id: pSecond.id,
          to_stage_id: won2.id,
          expected_version: 2,
        });
      expect(toWon2.status).toBe(200);
      expect(toWon2.body.closedAt).toBe(firstWonClosedAt);

      // 3) Won2 -> Lost2 (updates closedAt and records lossReason)
      const toLost2 = await request(app.getHttpServer())
        .post(`/api/v1/workspaces/${owner.workspace.id}/deals/${deal.id}/move`)
        .set('X-Requested-With', 'crm')
        .set('Cookie', owner.cookie)
        .send({
          to_stage_id: lost2.id,
          expected_version: 3,
          loss_reason: 'Selected competitor',
        });
      expect(toLost2.status).toBe(200);
      expect(toLost2.body.closedAt).not.toBeNull();
      expect(new Date(toLost2.body.closedAt).getTime()).toBeGreaterThanOrEqual(
        new Date(firstWonClosedAt).getTime(),
      );
      expect(toLost2.body.lossReason).toBe('Selected competitor');
      const lostClosedAt: string = toLost2.body.closedAt;

      // 4) Lost2 -> Won1 (cross-pipeline Lost -> Won updates closedAt)
      const lostToWon1 = await request(app.getHttpServer())
        .post(`/api/v1/workspaces/${owner.workspace.id}/deals/${deal.id}/move`)
        .set('X-Requested-With', 'crm')
        .set('Cookie', owner.cookie)
        .send({
          to_pipeline_id: pDefault.id,
          to_stage_id: won1.id,
          expected_version: 4,
          loss_reason: null,
        });
      expect(lostToWon1.status).toBe(200);
      expect(lostToWon1.body.closedAt).not.toBeNull();
      expect(new Date(lostToWon1.body.closedAt).getTime()).toBeGreaterThanOrEqual(
        new Date(lostClosedAt).getTime(),
      );
      expect(lostToWon1.body.lossReason).toBeNull();

      // 5) Won1 -> Open1 (clears closedAt)
      const wonToOpen = await request(app.getHttpServer())
        .post(`/api/v1/workspaces/${owner.workspace.id}/deals/${deal.id}/move`)
        .set('X-Requested-With', 'crm')
        .set('Cookie', owner.cookie)
        .send({ to_stage_id: open1.id, expected_version: 5 });
      expect(wonToOpen.status).toBe(200);
      expect(wonToOpen.body.closedAt).toBeNull();

      // 6) Open1 -> Lost1 (sets closedAt + lossReason), then Lost1 -> Open2 (clears closedAt)
      const openToLost1 = await request(app.getHttpServer())
        .post(`/api/v1/workspaces/${owner.workspace.id}/deals/${deal.id}/move`)
        .set('X-Requested-With', 'crm')
        .set('Cookie', owner.cookie)
        .send({
          to_stage_id: lost1.id,
          expected_version: 6,
          loss_reason: 'Budget deferred',
        });
      expect(openToLost1.status).toBe(200);
      expect(openToLost1.body.closedAt).not.toBeNull();
      expect(openToLost1.body.lossReason).toBe('Budget deferred');

      const lostToOpen2 = await request(app.getHttpServer())
        .post(`/api/v1/workspaces/${owner.workspace.id}/deals/${deal.id}/move`)
        .set('X-Requested-With', 'crm')
        .set('Cookie', owner.cookie)
        .send({
          to_pipeline_id: pSecond.id,
          to_stage_id: open2.id,
          expected_version: 7,
          loss_reason: null,
        });
      expect(lostToOpen2.status).toBe(200);
      expect(lostToOpen2.body.closedAt).toBeNull();
      expect(lostToOpen2.body.lossReason).toBeNull();

      // Verify DB state & complete 8-entry immutable history ledger
      const dbResult = await withWorkspace(
        prismaService,
        { userId: owner.user.id, workspaceId: owner.workspace.id },
        async (tx) => {
          const dealRow = await tx.deal.findUniqueOrThrow({ where: { id: deal.id } });
          const historyRows = await tx.dealStageHistory.findMany({
            where: { workspaceId: owner.workspace.id, dealId: deal.id },
            orderBy: [{ changedAt: 'asc' }, { id: 'asc' }],
          });
          return { dealRow, historyRows };
        },
      );
      expect(dbResult.dealRow.closedAt).toBeNull();
      expect(dbResult.dealRow.lossReason).toBeNull();
      expect(dbResult.dealRow.version).toBe(8);
      expect(dbResult.historyRows).toHaveLength(8);
      const transitions = dbResult.historyRows.slice(1).map((r) => {
        const m = r.metadata as Record<string, string>;
        return `${m['previousStageType']}->${m['newStageType']}`;
      });
      expect(transitions).toEqual([
        'open->won',
        'won->won',
        'won->lost',
        'lost->won',
        'won->open',
        'open->lost',
        'lost->open',
      ]);
    });

    it('6.7 handles concurrent deal owner assignment/update vs workspace member removal safely without 500 or deadlocks', async () => {
      // 1) Controlled concurrency: POST /deals assigning owner vs DELETE /members/:userId
      const createRaceMembers = await Promise.all(
        [1, 2, 3, 4].map((i) =>
          addMember(
            owner.workspace.id,
            `race_create_m${i}_${testRunId}@test.com`,
            `Race Create M${i}`,
            'member',
          ),
        ),
      );

      const createRaceOutcomes = await Promise.all(
        createRaceMembers.map(async (m, idx) => {
          const [createDealRes, removeMemberRes] = await Promise.all([
            request(app.getHttpServer())
              .post(`/api/v1/workspaces/${owner.workspace.id}/deals`)
              .set('X-Requested-With', 'crm')
              .set('Cookie', owner.cookie)
              .send({
                name: `Owner Race Create ${idx}`,
                owner_id: m.user.id,
              }),
            request(app.getHttpServer())
              .delete(
                `/api/v1/workspaces/${owner.workspace.id}/members/${m.user.id}`,
              )
              .set('X-Requested-With', 'crm')
              .set('Cookie', owner.cookie),
          ]);
          return { memberId: m.user.id, createDealRes, removeMemberRes };
        }),
      );

      for (const outcome of createRaceOutcomes) {
        expect(outcome.removeMemberRes.status).toBe(200);
        expect([201, 400]).toContain(outcome.createDealRes.status);
      }

      // 2) Controlled concurrency: PATCH /deals/:id assigning owner vs DELETE /members/:userId
      const patchRaceMembers = await Promise.all(
        [1, 2, 3, 4].map((i) =>
          addMember(
            owner.workspace.id,
            `race_patch_m${i}_${testRunId}@test.com`,
            `Race Patch M${i}`,
            'member',
          ),
        ),
      );

      const patchTargetDeals = await Promise.all(
        patchRaceMembers.map((_, idx) =>
          request(app.getHttpServer())
            .post(`/api/v1/workspaces/${owner.workspace.id}/deals`)
            .set('X-Requested-With', 'crm')
            .set('Cookie', owner.cookie)
            .send({ name: `Owner Race Patch ${idx}` }),
        ),
      );

      const patchRaceOutcomes = await Promise.all(
        patchRaceMembers.map(async (m, idx) => {
          const dealId = patchTargetDeals[idx]!.body.id as string;
          const [patchDealRes, removeMemberRes] = await Promise.all([
            request(app.getHttpServer())
              .patch(`/api/v1/workspaces/${owner.workspace.id}/deals/${dealId}`)
              .set('X-Requested-With', 'crm')
              .set('Cookie', owner.cookie)
              .send({ owner_id: m.user.id, expected_version: 1 }),
            request(app.getHttpServer())
              .delete(
                `/api/v1/workspaces/${owner.workspace.id}/members/${m.user.id}`,
              )
              .set('X-Requested-With', 'crm')
              .set('Cookie', owner.cookie),
          ]);
          return { memberId: m.user.id, dealId, patchDealRes, removeMemberRes };
        }),
      );

      for (const outcome of patchRaceOutcomes) {
        expect(outcome.removeMemberRes.status).toBe(200);
        expect([200, 400]).toContain(outcome.patchDealRes.status);
      }

      // 3) Controlled concurrency: deal ALREADY owned by member, PATCH updating name+owner vs DELETE /members/:userId
      const existingOwnedMember = await addMember(
        owner.workspace.id,
        `race_owned_${testRunId}@test.com`,
        'Race Owned Member',
        'member',
      );
      const preOwnedDeal = (
        await request(app.getHttpServer())
          .post(`/api/v1/workspaces/${owner.workspace.id}/deals`)
          .set('X-Requested-With', 'crm')
          .set('Cookie', owner.cookie)
          .send({
            name: 'Pre-Owned Deal',
            owner_id: existingOwnedMember.user.id,
          })
      ).body as DealResponse;
      expect(preOwnedDeal.ownerId).toBe(existingOwnedMember.user.id);

      const [patchPreOwnedRes, removePreOwnedRes] = await Promise.all([
        request(app.getHttpServer())
          .patch(
            `/api/v1/workspaces/${owner.workspace.id}/deals/${preOwnedDeal.id}`,
          )
          .set('X-Requested-With', 'crm')
          .set('Cookie', owner.cookie)
          .send({
            name: 'Pre-Owned Updated',
            owner_id: existingOwnedMember.user.id,
            expected_version: 1,
          }),
        request(app.getHttpServer())
          .delete(
            `/api/v1/workspaces/${owner.workspace.id}/members/${existingOwnedMember.user.id}`,
          )
          .set('X-Requested-With', 'crm')
          .set('Cookie', owner.cookie),
      ]);
      expect(removePreOwnedRes.status).toBe(200);
      expect([200, 400]).toContain(patchPreOwnedRes.status);

      // Verify PostgreSQL invariants: zero deals with non-null owner_id lacking a valid workspace_members row
      const orphanOwners = await withWorkspace(
        prismaService,
        { userId: owner.user.id, workspaceId: owner.workspace.id },
        async (tx) =>
          tx.$queryRaw<Array<{ id: string; owner_id: string }>>`
            SELECT d.id, d.owner_id
            FROM deals d
            LEFT JOIN workspace_members wm
              ON wm.workspace_id = d.workspace_id
             AND wm.user_id = d.owner_id
            WHERE d.workspace_id = ${owner.workspace.id}::uuid
              AND d.owner_id IS NOT NULL
              AND wm.user_id IS NULL
          `,
      );
      expect(orphanOwners).toEqual([]);

      // Also confirm composite FK ON DELETE SET NULL cleared preOwnedDeal.owner_id
      const preOwnedAfter = await request(app.getHttpServer())
        .get(`/api/v1/workspaces/${owner.workspace.id}/deals/${preOwnedDeal.id}`)
        .set('Cookie', owner.cookie);
      expect(preOwnedAfter.status).toBe(200);
      expect(preOwnedAfter.body.ownerId).toBeNull();
      expect(preOwnedAfter.body.owner).toBeNull();

      // 4) Also verify POST /members/leave vs PATCH /deals/:id assigning leaving member
      const leavingMember = await addMember(
        owner.workspace.id,
        `race_leave_${testRunId}@test.com`,
        'Race Leave Member',
        'member',
      );
      const leaveTargetDeal = (
        await request(app.getHttpServer())
          .post(`/api/v1/workspaces/${owner.workspace.id}/deals`)
          .set('X-Requested-With', 'crm')
          .set('Cookie', owner.cookie)
          .send({ name: 'Owner Race Leave Deal' })
      ).body as DealResponse;

      const [patchLeaveRes, leaveRes] = await Promise.all([
        request(app.getHttpServer())
          .patch(
            `/api/v1/workspaces/${owner.workspace.id}/deals/${leaveTargetDeal.id}`,
          )
          .set('X-Requested-With', 'crm')
          .set('Cookie', owner.cookie)
          .send({ owner_id: leavingMember.user.id, expected_version: 1 }),
        request(app.getHttpServer())
          .post(`/api/v1/workspaces/${owner.workspace.id}/members/leave`)
          .set('X-Requested-With', 'crm')
          .set('Cookie', leavingMember.cookie),
      ]);
      expect(leaveRes.status).toBe(200);
      expect([200, 400]).toContain(patchLeaveRes.status);

      const leaveDealAfter = await request(app.getHttpServer())
        .get(
          `/api/v1/workspaces/${owner.workspace.id}/deals/${leaveTargetDeal.id}`,
        )
        .set('Cookie', owner.cookie);
      expect(leaveDealAfter.status).toBe(200);
      expect(leaveDealAfter.body.ownerId).toBeNull();
    });
  });
});

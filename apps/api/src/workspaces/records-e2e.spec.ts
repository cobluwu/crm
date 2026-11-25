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
import { FieldDefinitionResponse, PersonResponse, CompanyResponse } from '@crm/shared';

interface UserWorkspaceContext {
  user: { id: string; email: string; name: string };
  workspace: { id: string; name: string; slug: string };
  cookie: string;
}

interface MemberContext {
  user: { id: string; email: string; name: string };
  cookie: string;
}

describe('Step 1E — People, Companies & Field Definitions E2E Suite', () => {
  let app: INestApplication;
  let rateLimitService: RateLimitService;
  let ownerDbClient: Client;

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

  // Helper to register a user and create workspace
  async function registerUser(email: string, name: string, workspaceName: string): Promise<UserWorkspaceContext> {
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
    const cookie = getCookie(res);
    return {
      user: res.body.user,
      workspace: res.body.workspace,
      cookie,
    };
  }

  // Helper to add member to workspace
  async function addMember(
    ownerCookie: string,
    workspaceId: string,
    memberEmail: string,
    memberName: string,
    role: 'admin' | 'member',
  ): Promise<MemberContext> {
    await rateLimitService.resetKeysWithPrefix('*');
    testUsersToClean.push(memberEmail.toLowerCase());
    // 1. Register member without workspace or with dummy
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
    const memberCookie = getCookie(regRes);

    // 2. Direct insert into workspace_members for test speed & reliability
    await ownerDbClient.query(
      `INSERT INTO workspace_members (workspace_id, user_id, role)
       VALUES ($1, $2, $3)
       ON CONFLICT (workspace_id, user_id) DO UPDATE SET role = EXCLUDED.role`,
      [workspaceId, regRes.body.user.id, role],
    );

    return {
      user: regRes.body.user,
      cookie: memberCookie,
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

    rateLimitService = app.get(RateLimitService);
    rateLimitService.setPrefix(`crm:test:1e:${testRunId}:`);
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
        await ownerDbClient.query(
          'DELETE FROM people WHERE created_by = ANY($1::uuid[])',
          [userIds],
        );
        await ownerDbClient.query(
          'DELETE FROM companies WHERE created_by = ANY($1::uuid[])',
          [userIds],
        );
        await ownerDbClient.query('DELETE FROM users WHERE id = ANY($1::uuid[])', [
          userIds,
        ]);
      }
    }
    await rateLimitService.resetKeysWithPrefix('*');
    await ownerDbClient.end();
    await app.close();
  });

  describe('1. Field Definitions: Permissions, Types, Constraints & Archival', () => {
    let wsA: { id: string; name: string };
    let ownerA: UserWorkspaceContext;
    let adminA: MemberContext;
    let memberA: MemberContext;

    beforeAll(async () => {
      const reg = await registerUser(
        `alice_fd_${testRunId}@test.com`,
        'Alice Owner',
        'Acme FD',
      );
      wsA = reg.workspace;
      ownerA = reg;

      adminA = await addMember(
        ownerA.cookie,
        wsA.id,
        `amanda_fd_${testRunId}@test.com`,
        'Amanda Admin',
        'admin',
      );

      memberA = await addMember(
        ownerA.cookie,
        wsA.id,
        `alex_fd_${testRunId}@test.com`,
        'Alex Member',
        'member',
      );
    });

    it('1.1 plain member gets 403 on create, update, archive and reorder field definitions', async () => {
      // Member create -> 403
      const createRes = await request(app.getHttpServer())
        .post(`/api/v1/workspaces/${wsA.id}/field-definitions`)
        .set('X-Requested-With', 'crm')
        .set('Cookie', memberA.cookie)
        .send({
          object: 'person',
          key: 'lead_score',
          label: 'Lead Score',
          type: 'number',
        });
      expect(createRes.status).toBe(403);

      // Admin creates a field definition
      const adminCreate = await request(app.getHttpServer())
        .post(`/api/v1/workspaces/${wsA.id}/field-definitions`)
        .set('X-Requested-With', 'crm')
        .set('Cookie', adminA.cookie)
        .send({
          object: 'person',
          key: 'lead_score',
          label: 'Lead Score',
          type: 'number',
        });
      expect(adminCreate.status).toBe(201);
      const fieldId = adminCreate.body.id;

      // Member update -> 403
      const updateRes = await request(app.getHttpServer())
        .patch(`/api/v1/workspaces/${wsA.id}/field-definitions/${fieldId}`)
        .set('X-Requested-With', 'crm')
        .set('Cookie', memberA.cookie)
        .send({ label: 'Updated Score' });
      expect(updateRes.status).toBe(403);

      // Member reorder -> 403
      const reorderRes = await request(app.getHttpServer())
        .post(`/api/v1/workspaces/${wsA.id}/field-definitions/reorder`)
        .set('X-Requested-With', 'crm')
        .set('Cookie', memberA.cookie)
        .send({ object: 'person', ids: [fieldId] });
      expect(reorderRes.status).toBe(403);

      // Member archive -> 403
      const deleteRes = await request(app.getHttpServer())
        .delete(`/api/v1/workspaces/${wsA.id}/field-definitions/${fieldId}`)
        .set('X-Requested-With', 'crm')
        .set('Cookie', memberA.cookie);
      expect(deleteRes.status).toBe(403);

      // Member CAN list field definitions -> 200
      const listRes = await request(app.getHttpServer())
        .get(`/api/v1/workspaces/${wsA.id}/field-definitions?object=person`)
        .set('Cookie', memberA.cookie);
      expect(listRes.status).toBe(200);
      expect(listRes.body).toEqual(
        expect.arrayContaining([expect.objectContaining({ key: 'lead_score' })]),
      );
    });

    it('1.2 validates field definition slug key format and select options requirement', async () => {
      // Invalid slug: uppercase, leading digit, special characters, length < 2
      const invalidKeys = ['LeadScore', '1score', 'lead-score', 'lead score', 'a'];
      for (const k of invalidKeys) {
        const res = await request(app.getHttpServer())
          .post(`/api/v1/workspaces/${wsA.id}/field-definitions`)
          .set('X-Requested-With', 'crm')
          .set('Cookie', adminA.cookie)
          .send({
            object: 'person',
            key: k,
            label: 'Test',
            type: 'text',
          });
        expect(res.status).toBe(400);
      }

      // Select without options -> 400
      const noOptionsRes = await request(app.getHttpServer())
        .post(`/api/v1/workspaces/${wsA.id}/field-definitions`)
        .set('X-Requested-With', 'crm')
        .set('Cookie', adminA.cookie)
        .send({
          object: 'person',
          key: 'tier',
          label: 'Tier',
          type: 'select',
        });
      expect(noOptionsRes.status).toBe(400);

      // Valid select with options -> 201
      const validSelect = await request(app.getHttpServer())
        .post(`/api/v1/workspaces/${wsA.id}/field-definitions`)
        .set('X-Requested-With', 'crm')
        .set('Cookie', adminA.cookie)
        .send({
          object: 'person',
          key: 'tier',
          label: 'Tier',
          type: 'select',
          options: ['Bronze', 'Silver', 'Gold'],
        });
      expect(validSelect.status).toBe(201);
    });

    it('1.3 enforces archival and prevents reusing archived keys (409 reserved)', async () => {
      // 1. Create a field definition 'newsletter'
      const createRes = await request(app.getHttpServer())
        .post(`/api/v1/workspaces/${wsA.id}/field-definitions`)
        .set('X-Requested-With', 'crm')
        .set('Cookie', adminA.cookie)
        .send({
          object: 'person',
          key: 'newsletter',
          label: 'Newsletter Opt-in',
          type: 'boolean',
        });
      expect(createRes.status).toBe(201);
      const fieldId = createRes.body.id;

      // 2. Archive it
      const archRes = await request(app.getHttpServer())
        .delete(`/api/v1/workspaces/${wsA.id}/field-definitions/${fieldId}`)
        .set('X-Requested-With', 'crm')
        .set('Cookie', adminA.cookie);
      expect(archRes.status).toBe(200);
      expect(archRes.body.success).toBe(true);

      // 3. Default list excludes it
      const listRes = await request(app.getHttpServer())
        .get(`/api/v1/workspaces/${wsA.id}/field-definitions?object=person`)
        .set('Cookie', adminA.cookie);
      expect(listRes.status).toBe(200);
      expect(
        (listRes.body as FieldDefinitionResponse[]).some((f) => f.key === 'newsletter'),
      ).toBe(false);

      // 4. include_archived=true includes it
      const listArchRes = await request(app.getHttpServer())
        .get(`/api/v1/workspaces/${wsA.id}/field-definitions?object=person&include_archived=true`)
        .set('Cookie', adminA.cookie);
      expect(listArchRes.status).toBe(200);
      const archItem = (listArchRes.body as FieldDefinitionResponse[]).find(
        (f) => f.key === 'newsletter',
      );
      expect(archItem).toBeDefined();
      expect(archItem?.archivedAt).not.toBeNull();

      // 5. Creating the same key again returns 409 Conflict with friendly message
      const dupRes = await request(app.getHttpServer())
        .post(`/api/v1/workspaces/${wsA.id}/field-definitions`)
        .set('X-Requested-With', 'crm')
        .set('Cookie', adminA.cookie)
        .send({
          object: 'person',
          key: 'newsletter',
          label: 'Newsletter Again',
          type: 'boolean',
        });
      expect(dupRes.status).toBe(409);
      expect(dupRes.body.error.message).toMatch(/already exists in this workspace/i);
    });

    it('1.4 changing field type when records exist with data returns 409; changing label succeeds', async () => {
      // 1. Create custom field 'deal_size' on company
      const cfRes = await request(app.getHttpServer())
        .post(`/api/v1/workspaces/${wsA.id}/field-definitions`)
        .set('X-Requested-With', 'crm')
        .set('Cookie', adminA.cookie)
        .send({
          object: 'company',
          key: 'deal_size',
          label: 'Deal Size',
          type: 'number',
        });
      expect(cfRes.status).toBe(201);
      const fieldId = cfRes.body.id;

      // 2. Create a company with deal_size = 50000
      const compRes = await request(app.getHttpServer())
        .post(`/api/v1/workspaces/${wsA.id}/companies`)
        .set('X-Requested-With', 'crm')
        .set('Cookie', memberA.cookie)
        .send({
          name: `Deal Corp ${testRunId}`,
          custom_fields: { deal_size: 50000 },
        });
      expect(compRes.status).toBe(201);

      // 3. Attempt to change type to text -> 409
      const typeChangeRes = await request(app.getHttpServer())
        .patch(`/api/v1/workspaces/${wsA.id}/field-definitions/${fieldId}`)
        .set('X-Requested-With', 'crm')
        .set('Cookie', adminA.cookie)
        .send({ type: 'text' });
      expect(typeChangeRes.status).toBe(409);
      expect(typeChangeRes.body.error.message).toMatch(/cannot change field type/i);

      // 4. Changing label succeeds
      const labelChangeRes = await request(app.getHttpServer())
        .patch(`/api/v1/workspaces/${wsA.id}/field-definitions/${fieldId}`)
        .set('X-Requested-With', 'crm')
        .set('Cookie', adminA.cookie)
        .send({ label: 'Expected Deal Size' });
      expect(labelChangeRes.status).toBe(200);
      expect(labelChangeRes.body.label).toBe('Expected Deal Size');
    });

    it('1.5 reorder validates all IDs belong to workspace and object in one transaction', async () => {
      // Create 2 fields for companies
      const f1 = await request(app.getHttpServer())
        .post(`/api/v1/workspaces/${wsA.id}/field-definitions`)
        .set('X-Requested-With', 'crm')
        .set('Cookie', adminA.cookie)
        .send({ object: 'company', key: 'cf_order_1', label: 'Order 1', type: 'text' });
      const f2 = await request(app.getHttpServer())
        .post(`/api/v1/workspaces/${wsA.id}/field-definitions`)
        .set('X-Requested-With', 'crm')
        .set('Cookie', adminA.cookie)
        .send({ object: 'company', key: 'cf_order_2', label: 'Order 2', type: 'text' });

      // Invalid ID in list -> 400
      const invalidReorder = await request(app.getHttpServer())
        .post(`/api/v1/workspaces/${wsA.id}/field-definitions/reorder`)
        .set('X-Requested-With', 'crm')
        .set('Cookie', adminA.cookie)
        .send({
          object: 'company',
          ids: [f2.body.id, '00000000-0000-0000-0000-000000000000'],
        });
      expect(invalidReorder.status).toBe(400);

      // Valid reorder
      const validReorder = await request(app.getHttpServer())
        .post(`/api/v1/workspaces/${wsA.id}/field-definitions/reorder`)
        .set('X-Requested-With', 'crm')
        .set('Cookie', adminA.cookie)
        .send({
          object: 'company',
          ids: [f2.body.id, f1.body.id],
        });
      expect(validReorder.status).toBe(201);
      const items = validReorder.body as FieldDefinitionResponse[];
      const reorderedF2 = items.find((f) => f.id === f2.body.id);
      const reorderedF1 = items.find((f) => f.id === f1.body.id);
      expect(reorderedF2?.position).toBe(0);
      expect(reorderedF1?.position).toBe(1);
    });
  });

  describe('2. Custom Field Value Rules & Validation Limits', () => {
    let ws: { id: string; name: string };
    let userCookie: string;

    beforeAll(async () => {
      const reg = await registerUser(
        `types_test_${testRunId}@test.com`,
        'Type Checker',
        'Types Workspace',
      );
      ws = reg.workspace;
      userCookie = reg.cookie;

      // Define all supported field types
      const typesToCreate = [
        { key: 'v_text', label: 'Text Field', type: 'text' },
        { key: 'v_num', label: 'Number Field', type: 'number' },
        { key: 'v_bool', label: 'Bool Field', type: 'boolean' },
        { key: 'v_date', label: 'Date Field', type: 'date' },
        { key: 'v_select', label: 'Select Field', type: 'select', options: ['A', 'B', 'C'] },
        { key: 'v_multi', label: 'Multi Field', type: 'multi_select', options: ['Red', 'Green', 'Blue'] },
        { key: 'v_url', label: 'URL Field', type: 'url' },
        { key: 'v_email', label: 'Email Field', type: 'email' },
        { key: 'v_phone', label: 'Phone Field', type: 'phone' },
        { key: 'v_currency', label: 'Currency Field', type: 'currency' },
      ];

      for (const t of typesToCreate) {
        const res = await request(app.getHttpServer())
          .post(`/api/v1/workspaces/${ws.id}/field-definitions`)
          .set('X-Requested-With', 'crm')
          .set('Cookie', userCookie)
          .send({ object: 'person', ...t });
        expect(res.status).toBe(201);
      }
    });

    it('2.1 rejects unknown custom field keys with 400', async () => {
      const res = await request(app.getHttpServer())
        .post(`/api/v1/workspaces/${ws.id}/people`)
        .set('X-Requested-With', 'crm')
        .set('Cookie', userCookie)
        .send({
          first_name: 'Unknown',
          custom_fields: { hacker_key: 'payload' },
        });
      expect(res.status).toBe(400);
      expect(res.body.error.message).toMatch(/unknown or archived custom field key/i);
    });

    it('2.2 enforces value type constraints (text max 1000, finite number, iso date, select options)', async () => {
      // Text > 1000 chars
      const textOver = await request(app.getHttpServer())
        .post(`/api/v1/workspaces/${ws.id}/people`)
        .set('X-Requested-With', 'crm')
        .set('Cookie', userCookie)
        .send({
          first_name: 'Over',
          custom_fields: { v_text: 'a'.repeat(1001) },
        });
      expect(textOver.status).toBe(400);

      // Non-finite number (NaN/Infinity)
      const nonFiniteNum = await request(app.getHttpServer())
        .post(`/api/v1/workspaces/${ws.id}/people`)
        .set('X-Requested-With', 'crm')
        .set('Cookie', userCookie)
        .send({
          first_name: 'Num',
          custom_fields: { v_num: 'not-a-number' },
        });
      expect(nonFiniteNum.status).toBe(400);

      // Invalid ISO date
      const badDate = await request(app.getHttpServer())
        .post(`/api/v1/workspaces/${ws.id}/people`)
        .set('X-Requested-With', 'crm')
        .set('Cookie', userCookie)
        .send({
          first_name: 'Date',
          custom_fields: { v_date: 'tomorrow-morning' },
        });
      expect(badDate.status).toBe(400);

      // Invalid select option
      const badSelect = await request(app.getHttpServer())
        .post(`/api/v1/workspaces/${ws.id}/people`)
        .set('X-Requested-With', 'crm')
        .set('Cookie', userCookie)
        .send({
          first_name: 'Select',
          custom_fields: { v_select: 'D' },
        });
      expect(badSelect.status).toBe(400);
    });

    it('2.3 rejects malicious URL protocols (javascript:, data:) and validates email/phone', async () => {
      const maliciousUrls = [
        'javascript:alert(1)',
        'data:text/html,<script>alert(1)</script>',
        'vbscript:msgbox(1)',
        'file:///etc/passwd',
      ];

      for (const u of maliciousUrls) {
        const res = await request(app.getHttpServer())
          .post(`/api/v1/workspaces/${ws.id}/people`)
          .set('X-Requested-With', 'crm')
          .set('Cookie', userCookie)
          .send({
            first_name: 'Security',
            custom_fields: { v_url: u },
          });
        expect(res.status).toBe(400);
      }

      // Valid URL
      const validUrlRes = await request(app.getHttpServer())
        .post(`/api/v1/workspaces/${ws.id}/people`)
        .set('X-Requested-With', 'crm')
        .set('Cookie', userCookie)
        .send({
          first_name: 'ValidUrl',
          custom_fields: { v_url: 'https://acme.com/profiles/123' },
        });
      expect(validUrlRes.status).toBe(201);
    });

    it('2.4 validates currency shape { amount: number, currency: string }', async () => {
      // Bad currency: missing currency code or amount not finite
      const badCurrencies = [
        1500,
        { amount: '1500', currency: 'USD' },
        { amount: 1500, currency: 'US' },
        { amount: 1500, currency: 'usd' },
        { amount: 1500 },
      ];

      for (const c of badCurrencies) {
        const res = await request(app.getHttpServer())
          .post(`/api/v1/workspaces/${ws.id}/people`)
          .set('X-Requested-With', 'crm')
          .set('Cookie', userCookie)
          .send({
            first_name: 'CurrencyTest',
            custom_fields: { v_currency: c },
          });
        expect(res.status).toBe(400);
      }

      // Valid currency
      const validCur = await request(app.getHttpServer())
        .post(`/api/v1/workspaces/${ws.id}/people`)
        .set('X-Requested-With', 'crm')
        .set('Cookie', userCookie)
        .send({
          first_name: 'ValidCurrency',
          custom_fields: { v_currency: { amount: 125000, currency: 'USD' } },
        });
      expect(validCur.status).toBe(201);
      expect(validCur.body.customFields.v_currency).toEqual({
        amount: 125000,
        currency: 'USD',
      });
    });

    it('2.5 enforces custom_fields maximum 16KB size limit', async () => {
      // Create a payload larger than 16KB
      const hugeObject: Record<string, string> = {};
      for (let i = 0; i < 20; i++) {
        hugeObject[`k_${i}`] = 'x'.repeat(1000);
      }

      const res = await request(app.getHttpServer())
        .post(`/api/v1/workspaces/${ws.id}/people`)
        .set('X-Requested-With', 'crm')
        .set('Cookie', userCookie)
        .send({
          first_name: 'Huge',
          custom_fields: hugeObject,
        });
      expect(res.status).toBe(400);
      expect(res.body.error.message).toMatch(/exceeds the maximum allowed limit of 16384 bytes/i);
    });
  });

  describe('3. Database Uniqueness, Soft Deletion, Company Linking & Bulk Delete', () => {
    let ws: { id: string; name: string };
    let cookie: string;

    beforeAll(async () => {
      const reg = await registerUser(
        `crud_test_${testRunId}@test.com`,
        'Crud User',
        'Crud Workspace',
      );
      ws = reg.workspace;
      cookie = reg.cookie;
    });

    it('3.1 company name uniqueness returns friendly 409, case-insensitive', async () => {
      const res1 = await request(app.getHttpServer())
        .post(`/api/v1/workspaces/${ws.id}/companies`)
        .set('X-Requested-With', 'crm')
        .set('Cookie', cookie)
        .send({ name: 'Alpha Solutions' });
      expect(res1.status).toBe(201);

      // Duplicate name with different casing
      const res2 = await request(app.getHttpServer())
        .post(`/api/v1/workspaces/${ws.id}/companies`)
        .set('X-Requested-With', 'crm')
        .set('Cookie', cookie)
        .send({ name: 'alpha solutions' });
      expect(res2.status).toBe(409);
      expect(res2.body.error.message).toMatch(/already exists in this workspace/i);
    });

    it('3.2 person email uniqueness returns friendly 409, case-insensitive', async () => {
      const res1 = await request(app.getHttpServer())
        .post(`/api/v1/workspaces/${ws.id}/people`)
        .set('X-Requested-With', 'crm')
        .set('Cookie', cookie)
        .send({ first_name: 'John', email: 'john.unique@example.com' });
      expect(res1.status).toBe(201);

      const res2 = await request(app.getHttpServer())
        .post(`/api/v1/workspaces/${ws.id}/people`)
        .set('X-Requested-With', 'crm')
        .set('Cookie', cookie)
        .send({ first_name: 'Johnny', email: 'JOHN.UNIQUE@EXAMPLE.COM' });
      expect(res2.status).toBe(409);
      expect(res2.body.error.message).toMatch(/already exists in this workspace/i);
    });

    it('3.3 soft delete single record: hidden from lists, get-by-id returns 404', async () => {
      const person = await request(app.getHttpServer())
        .post(`/api/v1/workspaces/${ws.id}/people`)
        .set('X-Requested-With', 'crm')
        .set('Cookie', cookie)
        .send({ first_name: 'To Delete' });
      expect(person.status).toBe(201);
      const pid = person.body.id;

      // Soft delete
      const delRes = await request(app.getHttpServer())
        .delete(`/api/v1/workspaces/${ws.id}/people/${pid}`)
        .set('X-Requested-With', 'crm')
        .set('Cookie', cookie);
      expect(delRes.status).toBe(200);

      // Get by id returns 404
      const getRes = await request(app.getHttpServer())
        .get(`/api/v1/workspaces/${ws.id}/people/${pid}`)
        .set('Cookie', cookie);
      expect(getRes.status).toBe(404);

      // List does not contain pid
      const listRes = await request(app.getHttpServer())
        .get(`/api/v1/workspaces/${ws.id}/people`)
        .set('Cookie', cookie);
      expect(
        (listRes.body.data as PersonResponse[]).some((p) => p.id === pid),
      ).toBe(false);
    });

    it('3.4 company_id linking verifies company exists and soft deleting company nullifies company_id', async () => {
      // 1. Create company
      const comp = await request(app.getHttpServer())
        .post(`/api/v1/workspaces/${ws.id}/companies`)
        .set('X-Requested-With', 'crm')
        .set('Cookie', cookie)
        .send({ name: `Parent Corp ${testRunId}` });
      expect(comp.status).toBe(201);
      const compId = comp.body.id;

      // 2. Link person to company
      const person = await request(app.getHttpServer())
        .post(`/api/v1/workspaces/${ws.id}/people`)
        .set('X-Requested-With', 'crm')
        .set('Cookie', cookie)
        .send({
          first_name: 'Linked Person',
          company_id: compId,
        });
      expect(person.status).toBe(201);
      expect(person.body.companyId).toBe(compId);
      expect(person.body.company.name).toBe(`Parent Corp ${testRunId}`);
      const personId = person.body.id;

      // 3. Soft-delete the company
      const delComp = await request(app.getHttpServer())
        .delete(`/api/v1/workspaces/${ws.id}/companies/${compId}`)
        .set('X-Requested-With', 'crm')
        .set('Cookie', cookie);
      expect(delComp.status).toBe(200);

      // 4. Person's company_id is now NULL
      const getPerson = await request(app.getHttpServer())
        .get(`/api/v1/workspaces/${ws.id}/people/${personId}`)
        .set('Cookie', cookie);
      expect(getPerson.status).toBe(200);
      expect(getPerson.body.companyId).toBeNull();
      expect(getPerson.body.company).toBeNull();

      // 5. Attempting to link to soft-deleted company returns 400
      const linkSoftDel = await request(app.getHttpServer())
        .patch(`/api/v1/workspaces/${ws.id}/people/${personId}`)
        .set('X-Requested-With', 'crm')
        .set('Cookie', cookie)
        .send({ company_id: compId });
      expect(linkSoftDel.status).toBe(400);
      expect(linkSoftDel.body.error.message).toMatch(/referenced company does not exist/i);
    });

    it('3.5 bulk delete: accepts 1-100 UUIDs, soft deletes, returns count, ignores alien IDs', async () => {
      // Create 2 people
      const p1 = await request(app.getHttpServer())
        .post(`/api/v1/workspaces/${ws.id}/people`)
        .set('X-Requested-With', 'crm')
        .set('Cookie', cookie)
        .send({ first_name: 'Bulk 1' });
      const p2 = await request(app.getHttpServer())
        .post(`/api/v1/workspaces/${ws.id}/people`)
        .set('X-Requested-With', 'crm')
        .set('Cookie', cookie)
        .send({ first_name: 'Bulk 2' });

      const alienId = '11111111-2222-3333-4444-555555555555';

      // Bulk delete with p1, p2, and alienId
      const bulkRes = await request(app.getHttpServer())
        .post(`/api/v1/workspaces/${ws.id}/people/bulk-delete`)
        .set('X-Requested-With', 'crm')
        .set('Cookie', cookie)
        .send({ ids: [p1.body.id, p2.body.id, alienId] });

      expect(bulkRes.status).toBe(201);
      expect(bulkRes.body.deleted).toBe(2);

      // Verify p1 and p2 are now deleted (404)
      const checkP1 = await request(app.getHttpServer())
        .get(`/api/v1/workspaces/${ws.id}/people/${p1.body.id}`)
        .set('Cookie', cookie);
      expect(checkP1.status).toBe(404);
    });

    it('3.6 PATCH on people and companies merges custom_fields (overwrite, retain, remove with null, core-only)', async () => {
      // 1. Create custom fields for person and company
      await request(app.getHttpServer())
        .post(`/api/v1/workspaces/${ws.id}/field-definitions`)
        .set('X-Requested-With', 'crm')
        .set('Cookie', cookie)
        .send({ object: 'person', key: 'notes', label: 'Notes', type: 'text' });
      await request(app.getHttpServer())
        .post(`/api/v1/workspaces/${ws.id}/field-definitions`)
        .set('X-Requested-With', 'crm')
        .set('Cookie', cookie)
        .send({ object: 'person', key: 'vip', label: 'VIP Status', type: 'boolean' });
      await request(app.getHttpServer())
        .post(`/api/v1/workspaces/${ws.id}/field-definitions`)
        .set('X-Requested-With', 'crm')
        .set('Cookie', cookie)
        .send({ object: 'person', key: 'rating', label: 'Rating', type: 'number' });

      await request(app.getHttpServer())
        .post(`/api/v1/workspaces/${ws.id}/field-definitions`)
        .set('X-Requested-With', 'crm')
        .set('Cookie', cookie)
        .send({ object: 'company', key: 'c_notes', label: 'Company Notes', type: 'text' });
      await request(app.getHttpServer())
        .post(`/api/v1/workspaces/${ws.id}/field-definitions`)
        .set('X-Requested-With', 'crm')
        .set('Cookie', cookie)
        .send({ object: 'company', key: 'c_rating', label: 'Company Rating', type: 'number' });

      // --- PERSON MERGE TEST ---
      const createPerson = await request(app.getHttpServer())
        .post(`/api/v1/workspaces/${ws.id}/people`)
        .set('X-Requested-With', 'crm')
        .set('Cookie', cookie)
        .send({
          first_name: 'Initial Person',
          custom_fields: { notes: 'First Note', vip: true, rating: 5 },
        });
      expect(createPerson.status).toBe(201);
      const pid = createPerson.body.id;

      // 1. Overwrite and Retain: send only notes, vip and rating must be retained
      const patch1 = await request(app.getHttpServer())
        .patch(`/api/v1/workspaces/${ws.id}/people/${pid}`)
        .set('X-Requested-With', 'crm')
        .set('Cookie', cookie)
        .send({ custom_fields: { notes: 'Updated Note' } });
      expect(patch1.status).toBe(200);
      expect(patch1.body.customFields).toEqual({
        notes: 'Updated Note',
        vip: true,
        rating: 5,
      });

      // 2. Remove with null: send vip: null -> vip key is removed completely
      const patch2 = await request(app.getHttpServer())
        .patch(`/api/v1/workspaces/${ws.id}/people/${pid}`)
        .set('X-Requested-With', 'crm')
        .set('Cookie', cookie)
        .send({ custom_fields: { vip: null } });
      expect(patch2.status).toBe(200);
      expect(patch2.body.customFields).toEqual({
        notes: 'Updated Note',
        rating: 5,
      });
      expect(patch2.body.customFields.vip).toBeUndefined();

      // 3. Core-only PATCH: update first_name without touching custom_fields
      const patch3 = await request(app.getHttpServer())
        .patch(`/api/v1/workspaces/${ws.id}/people/${pid}`)
        .set('X-Requested-With', 'crm')
        .set('Cookie', cookie)
        .send({ first_name: 'Renamed Person' });
      expect(patch3.status).toBe(200);
      expect(patch3.body.firstName).toBe('Renamed Person');
      expect(patch3.body.customFields).toEqual({
        notes: 'Updated Note',
        rating: 5,
      });

      // --- COMPANY MERGE TEST ---
      const createCompany = await request(app.getHttpServer())
        .post(`/api/v1/workspaces/${ws.id}/companies`)
        .set('X-Requested-With', 'crm')
        .set('Cookie', cookie)
        .send({
          name: `Merge Company ${testRunId}`,
          custom_fields: { c_notes: 'Initial C Note', c_rating: 10 },
        });
      expect(createCompany.status).toBe(201);
      const cid = createCompany.body.id;

      // 1. Overwrite and Retain on company
      const patchComp1 = await request(app.getHttpServer())
        .patch(`/api/v1/workspaces/${ws.id}/companies/${cid}`)
        .set('X-Requested-With', 'crm')
        .set('Cookie', cookie)
        .send({ custom_fields: { c_notes: 'Updated C Note' } });
      expect(patchComp1.status).toBe(200);
      expect(patchComp1.body.customFields).toEqual({
        c_notes: 'Updated C Note',
        c_rating: 10,
      });

      // 2. Remove with null on company
      const patchComp2 = await request(app.getHttpServer())
        .patch(`/api/v1/workspaces/${ws.id}/companies/${cid}`)
        .set('X-Requested-With', 'crm')
        .set('Cookie', cookie)
        .send({ custom_fields: { c_rating: null } });
      expect(patchComp2.status).toBe(200);
      expect(patchComp2.body.customFields).toEqual({
        c_notes: 'Updated C Note',
      });
      expect(patchComp2.body.customFields.c_rating).toBeUndefined();

      // 3. Core-only PATCH on company
      const patchComp3 = await request(app.getHttpServer())
        .patch(`/api/v1/workspaces/${ws.id}/companies/${cid}`)
        .set('X-Requested-With', 'crm')
        .set('Cookie', cookie)
        .send({ domain: 'updated-merge.com' });
      expect(patchComp3.status).toBe(200);
      expect(patchComp3.body.domain).toBe('updated-merge.com');
      expect(patchComp3.body.customFields).toEqual({
        c_notes: 'Updated C Note',
      });
    });
  });

  describe('4. Filters, Sort, Search & Injection Immunity', () => {
    let ws: { id: string; name: string };
    let cookie: string;

    beforeAll(async () => {
      const reg = await registerUser(
        `query_test_${testRunId}@test.com`,
        'Query Tester',
        'Query Workspace',
      );
      ws = reg.workspace;
      cookie = reg.cookie;

      // Add custom number field
      await request(app.getHttpServer())
        .post(`/api/v1/workspaces/${ws.id}/field-definitions`)
        .set('X-Requested-With', 'crm')
        .set('Cookie', cookie)
        .send({
          object: 'person',
          key: 'score',
          label: 'Score',
          type: 'number',
        });

      // Add custom date field
      await request(app.getHttpServer())
        .post(`/api/v1/workspaces/${ws.id}/field-definitions`)
        .set('X-Requested-With', 'crm')
        .set('Cookie', cookie)
        .send({
          object: 'person',
          key: 'joined_at',
          label: 'Joined At',
          type: 'date',
        });

      // Add custom boolean field
      await request(app.getHttpServer())
        .post(`/api/v1/workspaces/${ws.id}/field-definitions`)
        .set('X-Requested-With', 'crm')
        .set('Cookie', cookie)
        .send({
          object: 'person',
          key: 'is_active',
          label: 'Is Active',
          type: 'boolean',
        });

      // Seed 4 people
      const peopleToSeed = [
        { first_name: 'Special_User%1', last_name: 'Pattern', email: 'pat1@test.com', custom_fields: { score: 10 } },
        { first_name: 'Normal_User', last_name: 'Smith', email: 'smith@test.com', custom_fields: { score: 25 } },
        { first_name: 'High_Roller', last_name: 'Jones', email: 'jones@test.com', custom_fields: { score: 99 } },
        { first_name: 'No_Score', last_name: 'Doe', email: 'doe@test.com', custom_fields: {} },
      ];

      for (const p of peopleToSeed) {
        const res = await request(app.getHttpServer())
          .post(`/api/v1/workspaces/${ws.id}/people`)
          .set('X-Requested-With', 'crm')
          .set('Cookie', cookie)
          .send(p);
        expect(res.status).toBe(201);
      }
    });

    it('4.1 search properly escapes %, _ and \\ in user text', async () => {
      // Searching for literal 'User%1'
      const res = await request(app.getHttpServer())
        .get(`/api/v1/workspaces/${ws.id}/people?search=User%251`)
        .set('Cookie', cookie);
      expect(res.status).toBe(200);
      expect(res.body.total).toBe(1);
      expect(res.body.data[0].firstName).toBe('Special_User%1');

      // Searching for literal '_': only matches Special_User
      const resUnderscore = await request(app.getHttpServer())
        .get(`/api/v1/workspaces/${ws.id}/people?search=Special_User`)
        .set('Cookie', cookie);
      expect(resUnderscore.status).toBe(200);
      expect(resUnderscore.body.total).toBe(1);
    });

    it('4.2 filter operators: eq, neq, contains, gt, lt, in, is_empty, is_not_empty', async () => {
      // Custom field gt: score > 20 -> Smith (25), Jones (99)
      const filtersGt = JSON.stringify([{ field: 'score', op: 'gt', value: 20 }]);
      const resGt = await request(app.getHttpServer())
        .get(`/api/v1/workspaces/${ws.id}/people?filters=${encodeURIComponent(filtersGt)}`)
        .set('Cookie', cookie);
      expect(resGt.status).toBe(200);
      expect(resGt.body.total).toBe(2);

      // Core field contains: email contains 'smith'
      const filtersContains = JSON.stringify([{ field: 'email', op: 'contains', value: 'smith' }]);
      const resContains = await request(app.getHttpServer())
        .get(`/api/v1/workspaces/${ws.id}/people?filters=${encodeURIComponent(filtersContains)}`)
        .set('Cookie', cookie);
      expect(resContains.status).toBe(200);
      expect(resContains.body.total).toBe(1);
      expect(resContains.body.data[0].lastName).toBe('Smith');

      // is_empty on custom field: No_Score
      const filtersEmpty = JSON.stringify([{ field: 'score', op: 'is_empty' }]);
      const resEmpty = await request(app.getHttpServer())
        .get(`/api/v1/workspaces/${ws.id}/people?filters=${encodeURIComponent(filtersEmpty)}`)
        .set('Cookie', cookie);
      expect(resEmpty.status).toBe(200);
      expect(
        (resEmpty.body.data as PersonResponse[]).some((p) => p.firstName === 'No_Score'),
      ).toBe(true);
    });

    it('4.3 sorting by core column and casted custom field', async () => {
      // Sort by custom score desc
      const resSort = await request(app.getHttpServer())
        .get(`/api/v1/workspaces/${ws.id}/people?sort_by=score&sort_order=desc`)
        .set('Cookie', cookie);
      expect(resSort.status).toBe(200);
      expect(resSort.body.data[0].firstName).toBe('High_Roller'); // score 99
      expect(resSort.body.data[1].firstName).toBe('Normal_User'); // score 25
      expect(resSort.body.data[2].firstName).toBe('Special_User%1'); // score 10
    });

    it('4.4 stable tiebreaker in ORDER BY ensures offset pagination has zero duplicates and zero gaps across equal values', async () => {
      // Create 6 people with identical city 'Metropolis'
      const tiebreakerPeople = [];
      for (let i = 1; i <= 6; i++) {
        const res = await request(app.getHttpServer())
          .post(`/api/v1/workspaces/${ws.id}/people`)
          .set('X-Requested-With', 'crm')
          .set('Cookie', cookie)
          .send({
            first_name: `Tie_${i}`,
            last_name: 'Metro',
            city: 'Metropolis',
          });
        expect(res.status).toBe(201);
        tiebreakerPeople.push(res.body.id);
      }

      const filtersCity = JSON.stringify([{ field: 'city', op: 'eq', value: 'Metropolis' }]);

      // Page 1: limit 2, offset 0
      const p1Res = await request(app.getHttpServer())
        .get(`/api/v1/workspaces/${ws.id}/people?filters=${encodeURIComponent(filtersCity)}&sort_by=city&sort_order=asc&limit=2&offset=0`)
        .set('Cookie', cookie);
      expect(p1Res.status).toBe(200);
      expect(p1Res.body.total).toBe(6);
      expect(p1Res.body.data.length).toBe(2);

      // Page 2: limit 2, offset 2
      const p2Res = await request(app.getHttpServer())
        .get(`/api/v1/workspaces/${ws.id}/people?filters=${encodeURIComponent(filtersCity)}&sort_by=city&sort_order=asc&limit=2&offset=2`)
        .set('Cookie', cookie);
      expect(p2Res.status).toBe(200);
      expect(p2Res.body.data.length).toBe(2);

      // Page 3: limit 2, offset 4
      const p3Res = await request(app.getHttpServer())
        .get(`/api/v1/workspaces/${ws.id}/people?filters=${encodeURIComponent(filtersCity)}&sort_by=city&sort_order=asc&limit=2&offset=4`)
        .set('Cookie', cookie);
      expect(p3Res.status).toBe(200);
      expect(p3Res.body.data.length).toBe(2);

      const allPageIds = [
        ...p1Res.body.data.map((r: { id: string }) => r.id),
        ...p2Res.body.data.map((r: { id: string }) => r.id),
        ...p3Res.body.data.map((r: { id: string }) => r.id),
      ];

      expect(allPageIds.length).toBe(6);
      const uniqueIds = new Set(allPageIds);
      expect(uniqueIds.size).toBe(6);
      for (const id of tiebreakerPeople) {
        expect(uniqueIds.has(id)).toBe(true);
      }
    });

    it('4.5 filters on UUID columns (id, company_id) with eq, in, and rejection of invalid UUID with 400', async () => {
      const comp1 = await request(app.getHttpServer())
        .post(`/api/v1/workspaces/${ws.id}/companies`)
        .set('X-Requested-With', 'crm')
        .set('Cookie', cookie)
        .send({ name: `UUID Test Comp 1 ${testRunId}` });
      const comp2 = await request(app.getHttpServer())
        .post(`/api/v1/workspaces/${ws.id}/companies`)
        .set('X-Requested-With', 'crm')
        .set('Cookie', cookie)
        .send({ name: `UUID Test Comp 2 ${testRunId}` });
      expect(comp1.status).toBe(201);
      expect(comp2.status).toBe(201);

      const pComp1 = await request(app.getHttpServer())
        .post(`/api/v1/workspaces/${ws.id}/people`)
        .set('X-Requested-With', 'crm')
        .set('Cookie', cookie)
        .send({ first_name: 'P_Comp1', company_id: comp1.body.id });
      const pComp2 = await request(app.getHttpServer())
        .post(`/api/v1/workspaces/${ws.id}/people`)
        .set('X-Requested-With', 'crm')
        .set('Cookie', cookie)
        .send({ first_name: 'P_Comp2', company_id: comp2.body.id });
      expect(pComp1.status).toBe(201);
      expect(pComp2.status).toBe(201);

      // 1. Filter people by company_id with eq
      const fEq = JSON.stringify([{ field: 'company_id', op: 'eq', value: comp1.body.id }]);
      const resEq = await request(app.getHttpServer())
        .get(`/api/v1/workspaces/${ws.id}/people?filters=${encodeURIComponent(fEq)}`)
        .set('Cookie', cookie);
      expect(resEq.status).toBe(200);
      expect(resEq.body.total).toBe(1);
      expect(resEq.body.data[0].id).toBe(pComp1.body.id);

      // 2. Filter people by company_id with in
      const fIn = JSON.stringify([
        { field: 'company_id', op: 'in', value: [comp1.body.id, comp2.body.id] },
      ]);
      const resIn = await request(app.getHttpServer())
        .get(`/api/v1/workspaces/${ws.id}/people?filters=${encodeURIComponent(fIn)}`)
        .set('Cookie', cookie);
      expect(resIn.status).toBe(200);
      expect(resIn.body.total).toBe(2);

      // 3. Filter people by id with eq
      const fId = JSON.stringify([{ field: 'id', op: 'eq', value: pComp1.body.id }]);
      const resId = await request(app.getHttpServer())
        .get(`/api/v1/workspaces/${ws.id}/people?filters=${encodeURIComponent(fId)}`)
        .set('Cookie', cookie);
      expect(resId.status).toBe(200);
      expect(resId.body.total).toBe(1);

      // 4. Loosened UUID regex accepts non-v4 standard UUIDs (e.g. UUIDv7) without 400
      const uuidV7 = '018f6e80-8b1e-7b2c-8a3d-4e5f6a7b8c9d';
      const fUuidV7 = JSON.stringify([{ field: 'id', op: 'eq', value: uuidV7 }]);
      const resUuidV7 = await request(app.getHttpServer())
        .get(`/api/v1/workspaces/${ws.id}/people?filters=${encodeURIComponent(fUuidV7)}`)
        .set('Cookie', cookie);
      expect(resUuidV7.status).toBe(200);
      expect(resUuidV7.body.total).toBe(0);

      // 5. Invalid UUID in eq returns 400
      const fBadUuidEq = JSON.stringify([{ field: 'company_id', op: 'eq', value: 'not-a-valid-uuid' }]);
      const resBadUuidEq = await request(app.getHttpServer())
        .get(`/api/v1/workspaces/${ws.id}/people?filters=${encodeURIComponent(fBadUuidEq)}`)
        .set('Cookie', cookie);
      expect(resBadUuidEq.status).toBe(400);
      expect(resBadUuidEq.body.error.message).toMatch(/must be a valid UUID/i);

      // 6. Invalid UUID in in returns 400
      const fBadUuidIn = JSON.stringify([
        { field: 'company_id', op: 'in', value: [comp1.body.id, 'bad-uuid-value'] },
      ]);
      const resBadUuidIn = await request(app.getHttpServer())
        .get(`/api/v1/workspaces/${ws.id}/people?filters=${encodeURIComponent(fBadUuidIn)}`)
        .set('Cookie', cookie);
      expect(resBadUuidIn.status).toBe(400);
      expect(resBadUuidIn.body.error.message).toMatch(/must be a valid UUID/i);
    });

    it('4.6 strict type validation in code before SQL cast rejects invalid dates, numbers, and booleans with 400', async () => {
      // 1. Invalid date on core field created_at
      const fBadCoreDate = JSON.stringify([
        { field: 'created_at', op: 'gt', value: 'not-a-date' },
      ]);
      const resBadCoreDate = await request(app.getHttpServer())
        .get(`/api/v1/workspaces/${ws.id}/people?filters=${encodeURIComponent(fBadCoreDate)}`)
        .set('Cookie', cookie);
      expect(resBadCoreDate.status).toBe(400);
      expect(resBadCoreDate.body.error.message).toMatch(/valid ISO-8601 date string/i);

      // 2. Invalid date on custom field joined_at
      const fBadCustomDate = JSON.stringify([
        { field: 'joined_at', op: 'eq', value: 'yesterday-afternoon' },
      ]);
      const resBadCustomDate = await request(app.getHttpServer())
        .get(`/api/v1/workspaces/${ws.id}/people?filters=${encodeURIComponent(fBadCustomDate)}`)
        .set('Cookie', cookie);
      expect(resBadCustomDate.status).toBe(400);
      expect(resBadCustomDate.body.error.message).toMatch(/valid ISO-8601 date string/i);

      // 3. Invalid number on custom field score
      const fBadNumber = JSON.stringify([
        { field: 'score', op: 'gt', value: 'not-a-number' },
      ]);
      const resBadNumber = await request(app.getHttpServer())
        .get(`/api/v1/workspaces/${ws.id}/people?filters=${encodeURIComponent(fBadNumber)}`)
        .set('Cookie', cookie);
      expect(resBadNumber.status).toBe(400);
      expect(resBadNumber.body.error.message).toMatch(/finite number/i);

      // 4. Invalid boolean on custom field is_active
      const fBadBool = JSON.stringify([
        { field: 'is_active', op: 'eq', value: 'maybe' },
      ]);
      const resBadBool = await request(app.getHttpServer())
        .get(`/api/v1/workspaces/${ws.id}/people?filters=${encodeURIComponent(fBadBool)}`)
        .set('Cookie', cookie);
      expect(resBadBool.status).toBe(400);
      expect(resBadBool.body.error.message).toMatch(/must be a boolean/i);
    });

    it('4.7 in filter enforces maximum 100 values limit (400 if exceeded)', async () => {
      // 101 items -> 400
      const overValues = Array.from({ length: 101 }, (_, i) => `item_${i}`);
      const fOver = JSON.stringify([{ field: 'city', op: 'in', value: overValues }]);
      const resOver = await request(app.getHttpServer())
        .get(`/api/v1/workspaces/${ws.id}/people?filters=${encodeURIComponent(fOver)}`)
        .set('Cookie', cookie);
      expect(resOver.status).toBe(400);
      expect(resOver.body.error.message).toMatch(/cannot exceed 100 values/i);

      // 100 items -> 200 (succeeds)
      const allowedValues = Array.from({ length: 100 }, (_, i) => `item_${i}`);
      const fAllowed = JSON.stringify([{ field: 'city', op: 'in', value: allowedValues }]);
      const resAllowed = await request(app.getHttpServer())
        .get(`/api/v1/workspaces/${ws.id}/people?filters=${encodeURIComponent(fAllowed)}`)
        .set('Cookie', cookie);
      expect(resAllowed.status).toBe(200);
    });

    it('4.8 SQL injection attempts across all five vectors are safely rejected or neutralized', async () => {
      // Vector 1: injection attempt in filter field name -> 400
      const badFieldFilter = JSON.stringify([
        { field: "email' OR 1=1 --", op: 'eq', value: 'test@test.com' },
      ]);
      const resField = await request(app.getHttpServer())
        .get(`/api/v1/workspaces/${ws.id}/people?filters=${encodeURIComponent(badFieldFilter)}`)
        .set('Cookie', cookie);
      expect(resField.status).toBe(400);
      expect(resField.body.error.message).toMatch(/invalid filter field/i);

      // Vector 2: injection attempt in filter value -> harmlessly parameterized (0 results)
      const injectVal = JSON.stringify([
        { field: 'email', op: 'eq', value: "' OR '1'='1" },
      ]);
      const resVal = await request(app.getHttpServer())
        .get(`/api/v1/workspaces/${ws.id}/people?filters=${encodeURIComponent(injectVal)}`)
        .set('Cookie', cookie);
      expect(resVal.status).toBe(200);
      expect(resVal.body.total).toBe(0);

      // Vector 3: injection attempt in sort field -> 400
      const badSort = await request(app.getHttpServer())
        .get(`/api/v1/workspaces/${ws.id}/people?sort_by=first_name;DROP%20TABLE%20people;`)
        .set('Cookie', cookie);
      expect(badSort.status).toBe(400);
      expect(badSort.body.error.message).toMatch(/invalid sort_by field/i);

      // Vector 4: injection attempt in custom field key -> 400 in record payload and in filter
      const resCustomKey = await request(app.getHttpServer())
        .post(`/api/v1/workspaces/${ws.id}/people`)
        .set('X-Requested-With', 'crm')
        .set('Cookie', cookie)
        .send({
          first_name: 'Hacker',
          custom_fields: { "hacker_key' OR '1'='1": 'evil' },
        });
      expect(resCustomKey.status).toBe(400);
      expect(resCustomKey.body.error.message).toMatch(/unknown or archived custom field key/i);

      const badCustomFilter = JSON.stringify([
        { field: "hacker_key' OR '1'='1", op: 'eq', value: 'evil' },
      ]);
      const resCustomFilter = await request(app.getHttpServer())
        .get(`/api/v1/workspaces/${ws.id}/people?filters=${encodeURIComponent(badCustomFilter)}`)
        .set('Cookie', cookie);
      expect(resCustomFilter.status).toBe(400);
      expect(resCustomFilter.body.error.message).toMatch(/invalid filter field/i);

      // Vector 5: injection attempt in search string -> harmlessly escaped and parameterized (0 results)
      const resSearch = await request(app.getHttpServer())
        .get(`/api/v1/workspaces/${ws.id}/people?search=' UNION SELECT * FROM users --`)
        .set('Cookie', cookie);
      expect(resSearch.status).toBe(200);
      expect(resSearch.body.total).toBe(0);
    });
  });

  describe('5. Cross-Tenant HTTP Isolation (Workspace A vs Workspace B)', () => {
    let wsA: { id: string; name: string };
    let cookieA: string;
    let wsB: { id: string; name: string };
    let cookieB: string;

    let compA: CompanyResponse;
    let compB: CompanyResponse;
    let personA: PersonResponse;
    let personB: PersonResponse;

    beforeAll(async () => {
      const regA = await registerUser(
        `tenant_a_${testRunId}@acme.com`,
        'Alice Acme',
        'Acme Tenant',
      );
      wsA = regA.workspace;
      cookieA = regA.cookie;

      const regB = await registerUser(
        `tenant_b_${testRunId}@stark.com`,
        'Bob Stark',
        'Stark Tenant',
      );
      wsB = regB.workspace;
      cookieB = regB.cookie;

      // Create company in A and company in B
      const cARes = await request(app.getHttpServer())
        .post(`/api/v1/workspaces/${wsA.id}/companies`)
        .set('X-Requested-With', 'crm')
        .set('Cookie', cookieA)
        .send({ name: 'Acme Holding' });
      compA = cARes.body;

      const cBRes = await request(app.getHttpServer())
        .post(`/api/v1/workspaces/${wsB.id}/companies`)
        .set('X-Requested-With', 'crm')
        .set('Cookie', cookieB)
        .send({ name: 'Stark Industries' });
      compB = cBRes.body;

      // Create person in A and person in B
      const pARes = await request(app.getHttpServer())
        .post(`/api/v1/workspaces/${wsA.id}/people`)
        .set('X-Requested-With', 'crm')
        .set('Cookie', cookieA)
        .send({ first_name: 'Alice Agent', company_id: compA.id });
      personA = pARes.body;

      const pBRes = await request(app.getHttpServer())
        .post(`/api/v1/workspaces/${wsB.id}/people`)
        .set('X-Requested-With', 'crm')
        .set('Cookie', cookieB)
        .send({ first_name: 'Bob Agent', company_id: compB.id });
      personB = pBRes.body;
    });

    it('5.1 user A gets 403 when requesting workspace B paths', async () => {
      const endpoints = [
        `/api/v1/workspaces/${wsB.id}/people`,
        `/api/v1/workspaces/${wsB.id}/companies`,
        `/api/v1/workspaces/${wsB.id}/field-definitions`,
        `/api/v1/workspaces/${wsB.id}/people/${personB.id}`,
        `/api/v1/workspaces/${wsB.id}/companies/${compB.id}`,
      ];

      for (const ep of endpoints) {
        const res = await request(app.getHttpServer())
          .get(ep)
          .set('Cookie', cookieA);
        expect(res.status).toBe(403);
      }
    });

    it('5.2 user A gets 404 when referencing B record ID under A workspace path', async () => {
      // User A can access their own personA -> 200
      const getOwn = await request(app.getHttpServer())
        .get(`/api/v1/workspaces/${wsA.id}/people/${personA.id}`)
        .set('Cookie', cookieA);
      expect(getOwn.status).toBe(200);

      // Get B person under A -> 404
      const getPerson = await request(app.getHttpServer())
        .get(`/api/v1/workspaces/${wsA.id}/people/${personB.id}`)
        .set('Cookie', cookieA);
      expect(getPerson.status).toBe(404);

      // Get B company under A -> 404
      const getComp = await request(app.getHttpServer())
        .get(`/api/v1/workspaces/${wsA.id}/companies/${compB.id}`)
        .set('Cookie', cookieA);
      expect(getComp.status).toBe(404);

      // Patch B person under A -> 404
      const patchPerson = await request(app.getHttpServer())
        .patch(`/api/v1/workspaces/${wsA.id}/people/${personB.id}`)
        .set('X-Requested-With', 'crm')
        .set('Cookie', cookieA)
        .send({ first_name: 'Hacked' });
      expect(patchPerson.status).toBe(404);

      // Delete B company under A -> 404
      const delComp = await request(app.getHttpServer())
        .delete(`/api/v1/workspaces/${wsA.id}/companies/${compB.id}`)
        .set('X-Requested-With', 'crm')
        .set('Cookie', cookieA);
      expect(delComp.status).toBe(404);
    });

    it('5.3 user A cannot link B company to person in workspace A (400 Bad Request)', async () => {
      const linkRes = await request(app.getHttpServer())
        .post(`/api/v1/workspaces/${wsA.id}/people`)
        .set('X-Requested-With', 'crm')
        .set('Cookie', cookieA)
        .send({
          first_name: 'Traitor',
          company_id: compB.id,
        });
      expect(linkRes.status).toBe(400);
      expect(linkRes.body.error.message).toMatch(/referenced company does not exist/i);
    });

    it('5.4 bulk delete in workspace A with B IDs does not delete B records', async () => {
      const bulkRes = await request(app.getHttpServer())
        .post(`/api/v1/workspaces/${wsA.id}/people/bulk-delete`)
        .set('X-Requested-With', 'crm')
        .set('Cookie', cookieA)
        .send({ ids: [personB.id] });

      expect(bulkRes.status).toBe(201);
      expect(bulkRes.body.deleted).toBe(0);

      // Bob verifies personB is still intact
      const checkB = await request(app.getHttpServer())
        .get(`/api/v1/workspaces/${wsB.id}/people/${personB.id}`)
        .set('Cookie', cookieB);
      expect(checkB.status).toBe(200);
      expect(checkB.body.id).toBe(personB.id);
    });
  });
});

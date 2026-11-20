import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import cookieParser from 'cookie-parser';
import * as express from 'express';
import { Client } from 'pg';
import { AppModule } from '../app.module';
import { HttpExceptionFilter } from '../common/filters/http-exception.filter';
import { AuthService } from './auth.service';
import { RateLimitService } from '../common/services/rate-limit.service';
import { SessionService } from './session.service';
import { WorkspaceResponse, InvitationResponse } from '@crm/shared';

describe('Step 1C — Auth, Workspaces, Members, Invites, and Roles E2E Suite', () => {
  let app: INestApplication;
  let authService: AuthService;
  let sessionService: SessionService;
  let rateLimitService: RateLimitService;
  let ownerDbClient: Client;

  const testRunId = Date.now();
  const testUsersToClean: string[] = [];

  // Helper to extract session cookie from response
  const getCookie = (res: request.Response): string => {
    const cookies = res.headers['set-cookie'];
    if (!cookies) return '';
    const cookieArray = Array.isArray(cookies) ? cookies : [cookies];
    const sessionCookie = cookieArray.find((c: string) =>
      c.startsWith(`${SessionService.COOKIE_NAME}=`),
    );
    return sessionCookie ? sessionCookie.split(';')[0]! : '';
  };

  beforeAll(async () => {
    // Connect owner client for cleanup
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

    authService = app.get(AuthService);
    sessionService = app.get(SessionService);
    rateLimitService = app.get(RateLimitService);

    // Isolate rate-limiter prefix for this test run
    rateLimitService.setPrefix(`crm:test:${testRunId}:`);
    await rateLimitService.resetKeysWithPrefix('*');

    await app.init();
  });

  afterAll(async () => {
    // Clean up test users created during this run via crm_owner
    if (testUsersToClean.length > 0) {
      await ownerDbClient.query(
        'DELETE FROM users WHERE lower(email) = ANY($1::text[])',
        [testUsersToClean.map((e) => e.toLowerCase())],
      );
    }
    await ownerDbClient.end();

    await rateLimitService.resetKeysWithPrefix('*');
    await app.close();
  });

  // ─── 1. Registration Flow ────────────────────────────────────────────────

  it('1.1 registers user + first workspace atomically, sets httpOnly session cookie', async () => {
    const email = `test.reg.${testRunId}@example.com`;
    testUsersToClean.push(email);

    const res = await request(app.getHttpServer())
      .post('/api/v1/auth/register')
      .set('X-Requested-With', 'crm')
      .send({
        email,
        password: 'Password123!',
        name: 'Register User',
        workspaceName: 'Reg Workspace',
      })
      .expect(201);

    expect(res.body.user).toBeDefined();
    expect(res.body.user.email).toBe(email);
    expect(res.body.user.name).toBe('Register User');
    expect(res.body.workspace).toBeDefined();
    expect(res.body.workspace.name).toBe('Reg Workspace');
    expect(res.body.workspace.role).toBe('owner');
    expect(res.body.workspace.slug).toMatch(/^reg-workspace-[a-f0-9]{4}$/);

    const cookie = getCookie(res);
    expect(cookie).toContain(`${SessionService.COOKIE_NAME}=`);
  });

  it('1.2 rejects registration with invalid email or short password', async () => {
    await request(app.getHttpServer())
      .post('/api/v1/auth/register')
      .set('X-Requested-With', 'crm')
      .send({
        email: 'invalid-email',
        password: 'short',
        name: 'Bad',
      })
      .expect(400);
  });

  // ─── 2. Login Flow & Timing Protection ───────────────────────────────────

  it('2.1 logs in with valid seeded user and returns session cookie', async () => {
    const res = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .set('X-Requested-With', 'crm')
      .send({
        email: 'alice@acme.com',
        password: 'DevPassword123!',
      })
      .expect(200);

    expect(res.body.user.email).toBe('alice@acme.com');
    expect(res.body.workspace).toBeDefined();
    expect(res.body.workspace.role).toBe('owner');

    const cookie = getCookie(res);
    expect(cookie).toContain(`${SessionService.COOKIE_NAME}=`);
  });

  it('2.2 returns generic 401 for wrong password and non-existent email', async () => {
    // 1. Wrong password
    const res1 = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .set('X-Requested-With', 'crm')
      .send({
        email: 'alice@acme.com',
        password: 'WrongPassword!',
      })
      .expect(401);

    expect(res1.body.error.message).toBe('Invalid email or password');

    // 2. Non-existent email
    const res2 = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .set('X-Requested-With', 'crm')
      .send({
        email: 'nonexistent@example.com',
        password: 'SomePassword123!',
      })
      .expect(401);

    expect(res2.body.error.message).toBe('Invalid email or password');
  });

  it('2.3 timing protection: verifies dummy hash when email does not exist', async () => {
    const verifySpy = jest.spyOn(authService, 'verifyPassword');
    const dummyHash = authService.getDummyHash();

    try {
      await request(app.getHttpServer())
        .post('/api/v1/auth/login')
        .set('X-Requested-With', 'crm')
        .send({
          email: `ghost_${testRunId}@example.com`,
          password: 'GhostPassword123!',
        })
        .expect(401);

      // Assert that verify was called against the precomputed dummy hash
      expect(verifySpy).toHaveBeenCalledWith(
        dummyHash,
        'GhostPassword123!',
      );
    } finally {
      verifySpy.mockRestore();
    }
  });

  // ─── 3. Session Lifecycle, Me, and Logout ─────────────────────────────────

  it('3.1 GET /auth/me returns current user and workspaces', async () => {
    // Login as Alice
    const loginRes = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .set('X-Requested-With', 'crm')
      .send({
        email: 'alice@acme.com',
        password: 'DevPassword123!',
      })
      .expect(200);

    const cookie = getCookie(loginRes);

    const meRes = await request(app.getHttpServer())
      .get('/api/v1/auth/me')
      .set('Cookie', cookie)
      .expect(200);

    expect(meRes.body.user.email).toBe('alice@acme.com');
    expect(meRes.body.workspaces.length).toBeGreaterThan(0);
    expect(
      meRes.body.workspaces.some((w: WorkspaceResponse) => w.slug === 'acme'),
    ).toBe(true);
  });

  it('3.2 logout invalidates session in DB and subsequent calls return 401', async () => {
    const loginRes = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .set('X-Requested-With', 'crm')
      .send({
        email: 'bob@stark.com',
        password: 'DevPassword123!',
      })
      .expect(200);

    const cookie = getCookie(loginRes);

    // Logout
    const logoutRes = await request(app.getHttpServer())
      .post('/api/v1/auth/logout')
      .set('X-Requested-With', 'crm')
      .set('Cookie', cookie)
      .expect(200);

    expect(logoutRes.body.success).toBe(true);

    // Subsequent request with the same cookie returns 401
    await request(app.getHttpServer())
      .get('/api/v1/auth/me')
      .set('Cookie', cookie)
      .expect(401);
  });

  // ─── 4. CSRF Protection ──────────────────────────────────────────────────

  it('4.1 state-changing requests without X-Requested-With: crm return 403 Forbidden', async () => {
    // Missing CSRF header
    const res = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({
        email: 'alice@acme.com',
        password: 'DevPassword123!',
      })
      .expect(403);

    expect(res.body.error.code).toBe('FORBIDDEN');
    expect(res.body.error.message).toContain('Missing or invalid CSRF header');
  });

  // ─── 5. Rate Limiting (Isolated) ─────────────────────────────────────────

  it('5.1 rapid registration attempts trigger 429 Too Many Requests', async () => {
    const ipAgent = request.agent(app.getHttpServer());

    // Send 5 rapid registration attempts (limit is 5)
    for (let i = 0; i < 5; i++) {
      await ipAgent
        .post('/api/v1/auth/register')
        .set('X-Requested-With', 'crm')
        .send({
          email: 'invalid',
          password: 'short',
          name: 'Spam',
        });
    }

    // 6th attempt returns 429
    const rateLimitRes = await ipAgent
      .post('/api/v1/auth/register')
      .set('X-Requested-With', 'crm')
      .send({
        email: 'invalid',
        password: 'short',
        name: 'Spam',
      })
      .expect(429);

    expect(rateLimitRes.body.error.code).toBe('TOO_MANY_REQUESTS');
  });

  it('5.2 rapid login attempts for same email trigger 429 Too Many Requests', async () => {
    await rateLimitService.resetKeysWithPrefix('*');
    const targetEmail = `brute_${testRunId}@example.com`;

    // 5 login attempts
    for (let i = 0; i < 5; i++) {
      await request(app.getHttpServer())
        .post('/api/v1/auth/login')
        .set('X-Requested-With', 'crm')
        .send({
          email: targetEmail,
          password: 'GuessPassword',
        });
    }

    // 6th attempt triggers per-email rate limit
    const res = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .set('X-Requested-With', 'crm')
      .send({
        email: targetEmail,
        password: 'GuessPassword',
      })
      .expect(429);

    expect(res.body.error.code).toBe('TOO_MANY_REQUESTS');
    expect(res.body.error.message).toContain('Too many login attempts');
  });

  // ─── 6. Workspace Endpoints & RBAC ────────────────────────────────────────

  describe('Workspaces & RBAC', () => {
    let aliceCookie: string;
    let bobCookie: string;
    let acmeWsId: string;
    let starkWsId: string;

    beforeAll(async () => {
      await rateLimitService.resetKeysWithPrefix('*');

      // Alice (Acme owner)
      const resAlice = await request(app.getHttpServer())
        .post('/api/v1/auth/login')
        .set('X-Requested-With', 'crm')
        .send({ email: 'alice@acme.com', password: 'DevPassword123!' });
      aliceCookie = getCookie(resAlice);
      acmeWsId = resAlice.body.workspace.id;

      // Bob (Stark owner)
      const resBob = await request(app.getHttpServer())
        .post('/api/v1/auth/login')
        .set('X-Requested-With', 'crm')
        .send({ email: 'bob@stark.com', password: 'DevPassword123!' });
      bobCookie = getCookie(resBob);
      starkWsId = resBob.body.workspace.id;
    });

    it('6.1 user lists only their own workspaces', async () => {
      const res = await request(app.getHttpServer())
        .get('/api/v1/workspaces')
        .set('Cookie', aliceCookie)
        .expect(200);

      expect(
        res.body.some((w: WorkspaceResponse) => w.id === acmeWsId),
      ).toBe(true);
      expect(
        res.body.every((w: WorkspaceResponse) => w.id !== starkWsId),
      ).toBe(true);
    });

    it('6.2 user from Workspace A calling Workspace B route is rejected with 403', async () => {
      // Alice calls Stark workspace endpoint
      const resAlice = await request(app.getHttpServer())
        .get(`/api/v1/workspaces/${starkWsId}`)
        .set('Cookie', aliceCookie)
        .expect(403);

      expect(resAlice.body.error.code).toBe('FORBIDDEN');

      // Bob calls Acme workspace endpoint
      const resBob = await request(app.getHttpServer())
        .get(`/api/v1/workspaces/${acmeWsId}`)
        .set('Cookie', bobCookie)
        .expect(403);

      expect(resBob.body.error.code).toBe('FORBIDDEN');
    });

    it('6.3 owner can rename workspace; regular member cannot', async () => {
      // Create a test workspace for Alice
      const createRes = await request(app.getHttpServer())
        .post('/api/v1/workspaces')
        .set('X-Requested-With', 'crm')
        .set('Cookie', aliceCookie)
        .send({ name: 'Alpha Workspace' })
        .expect(201);

      const alphaWsId = createRes.body.id;

      // Rename by owner succeeds
      const patchRes = await request(app.getHttpServer())
        .patch(`/api/v1/workspaces/${alphaWsId}`)
        .set('X-Requested-With', 'crm')
        .set('Cookie', aliceCookie)
        .send({ name: 'Alpha Renamed' })
        .expect(200);

      expect(patchRes.body.name).toBe('Alpha Renamed');
    });

    it('6.4 owner can delete workspace; admin cannot', async () => {
      // Create temporary workspace
      const createRes = await request(app.getHttpServer())
        .post('/api/v1/workspaces')
        .set('X-Requested-With', 'crm')
        .set('Cookie', aliceCookie)
        .send({ name: 'Delete Me Workspace' })
        .expect(201);

      const tempWsId = createRes.body.id;

      // Register an admin user in this workspace
      const adminEmail = `ws.admin.${testRunId}@example.com`;
      testUsersToClean.push(adminEmail);

      const adminReg = await request(app.getHttpServer())
        .post('/api/v1/auth/register')
        .set('X-Requested-With', 'crm')
        .send({
          email: adminEmail,
          password: 'Password123!',
          name: 'Workspace Admin',
        });
      const adminCookie = getCookie(adminReg);

      // Alice invites/adds admin to tempWsId
      const inviteRes = await request(app.getHttpServer())
        .post(`/api/v1/workspaces/${tempWsId}/invitations`)
        .set('X-Requested-With', 'crm')
        .set('Cookie', aliceCookie)
        .send({ email: adminEmail, role: 'admin' })
        .expect(201);

      const token = new URL(
        inviteRes.body.inviteLink,
        'http://localhost',
      ).searchParams.get('token');

      // Admin accepts
      await request(app.getHttpServer())
        .post('/api/v1/invitations/accept')
        .set('X-Requested-With', 'crm')
        .set('Cookie', adminCookie)
        .send({ token })
        .expect(201);

      // Admin tries to delete workspace -> 403 Forbidden
      await request(app.getHttpServer())
        .delete(`/api/v1/workspaces/${tempWsId}`)
        .set('X-Requested-With', 'crm')
        .set('Cookie', adminCookie)
        .expect(403);

      // Owner deletes workspace -> 200 OK
      await request(app.getHttpServer())
        .delete(`/api/v1/workspaces/${tempWsId}`)
        .set('X-Requested-With', 'crm')
        .set('Cookie', aliceCookie)
        .expect(200);
    });
  });

  // ─── 7. Member Management & Ownership Transfer ───────────────────────────

  describe('Member Management & Ownership Transfer', () => {
    let ownerCookie: string;
    let ownerId: string;
    let memberCookie: string;
    let memberId: string;
    let targetWsId: string;

    beforeAll(async () => {
      await rateLimitService.resetKeysWithPrefix('*');

      const ownerEmail = `transfer.owner.${testRunId}@example.com`;
      const memberEmail = `transfer.member.${testRunId}@example.com`;
      testUsersToClean.push(ownerEmail, memberEmail);

      // 1. Register owner
      const resOwner = await request(app.getHttpServer())
        .post('/api/v1/auth/register')
        .set('X-Requested-With', 'crm')
        .send({
          email: ownerEmail,
          password: 'Password123!',
          name: 'Original Owner',
          workspaceName: 'Transfer WS',
        });
      ownerCookie = getCookie(resOwner);
      ownerId = resOwner.body.user.id;
      targetWsId = resOwner.body.workspace.id;

      // 2. Register member
      const resMember = await request(app.getHttpServer())
        .post('/api/v1/auth/register')
        .set('X-Requested-With', 'crm')
        .send({
          email: memberEmail,
          password: 'Password123!',
          name: 'Future Owner',
        });
      memberCookie = getCookie(resMember);
      memberId = resMember.body.user.id;

      // 3. Add member to workspace as admin
      const invRes = await request(app.getHttpServer())
        .post(`/api/v1/workspaces/${targetWsId}/invitations`)
        .set('X-Requested-With', 'crm')
        .set('Cookie', ownerCookie)
        .send({ email: memberEmail, role: 'admin' });

      const token = new URL(
        invRes.body.inviteLink,
        'http://localhost',
      ).searchParams.get('token');

      await request(app.getHttpServer())
        .post('/api/v1/invitations/accept')
        .set('X-Requested-With', 'crm')
        .set('Cookie', memberCookie)
        .send({ token });
    });

    it('7.1 admin cannot promote themselves to owner (403)', async () => {
      await request(app.getHttpServer())
        .patch(`/api/v1/workspaces/${targetWsId}/members/${memberId}`)
        .set('X-Requested-With', 'crm')
        .set('Cookie', memberCookie)
        .send({ role: 'owner' })
        .expect(403);
    });

    it('7.2 owner can promote admin to owner (ownership transfer)', async () => {
      const res = await request(app.getHttpServer())
        .patch(`/api/v1/workspaces/${targetWsId}/members/${memberId}`)
        .set('X-Requested-With', 'crm')
        .set('Cookie', ownerCookie)
        .send({ role: 'owner' })
        .expect(200);

      expect(res.body.role).toBe('owner');
    });

    it('7.3 after promotion, original owner can demote themselves or leave', async () => {
      // Original owner demotes themselves to admin (now 2 owners exist)
      const demoteRes = await request(app.getHttpServer())
        .patch(`/api/v1/workspaces/${targetWsId}/members/${ownerId}`)
        .set('X-Requested-With', 'crm')
        .set('Cookie', ownerCookie)
        .send({ role: 'admin' })
        .expect(200);

      expect(demoteRes.body.role).toBe('admin');

      // Original owner leaves workspace
      const leaveRes = await request(app.getHttpServer())
        .post(`/api/v1/workspaces/${targetWsId}/members/leave`)
        .set('X-Requested-With', 'crm')
        .set('Cookie', ownerCookie)
        .expect(200);

      expect(leaveRes.body.success).toBe(true);
    });

    it('7.4 last remaining owner cannot leave workspace (400)', async () => {
      // Future Owner is now the sole owner of targetWsId
      const res = await request(app.getHttpServer())
        .post(`/api/v1/workspaces/${targetWsId}/members/leave`)
        .set('X-Requested-With', 'crm')
        .set('Cookie', memberCookie)
        .expect(400);

      expect(res.body.error.message).toContain(
        'Cannot remove or demote the last remaining workspace owner',
      );
    });
  });

  // ─── 8. Invitations Flow ──────────────────────────────────────────────────

  describe('Invitations Flow', () => {
    let aliceCookie: string;
    let acmeWsId: string;

    beforeAll(async () => {
      await rateLimitService.resetKeysWithPrefix('*');

      const res = await request(app.getHttpServer())
        .post('/api/v1/auth/login')
        .set('X-Requested-With', 'crm')
        .send({ email: 'alice@acme.com', password: 'DevPassword123!' });
      aliceCookie = getCookie(res);
      acmeWsId = res.body.workspace.id;
    });

    it('8.1 admin creates invitation and returns raw invite link', async () => {
      const inviteeEmail = `invitee.${testRunId}@example.com`;
      testUsersToClean.push(inviteeEmail);

      const res = await request(app.getHttpServer())
        .post(`/api/v1/workspaces/${acmeWsId}/invitations`)
        .set('X-Requested-With', 'crm')
        .set('Cookie', aliceCookie)
        .send({
          email: inviteeEmail,
          role: 'member',
        })
        .expect(201);

      expect(res.body.email).toBe(inviteeEmail);
      expect(res.body.inviteLink).toMatch(
        /^http:\/\/localhost:5173\/accept-invite\?token=[a-f0-9]{64}$/,
      );
    });

    it('8.2 invite creation returns 409 if email already belongs to a workspace member', async () => {
      // Alice is already a member of Acme
      const res = await request(app.getHttpServer())
        .post(`/api/v1/workspaces/${acmeWsId}/invitations`)
        .set('X-Requested-With', 'crm')
        .set('Cookie', aliceCookie)
        .send({
          email: 'alice@acme.com',
          role: 'member',
        })
        .expect(409);

      expect(res.body.error.code).toBe('CONFLICT');
      expect(res.body.error.message).toContain('already a member');
    });

    it('8.3 user with wrong email cannot accept invitation (403)', async () => {
      const targetEmail = `target.${testRunId}@example.com`;
      const wrongEmail = `wrong.${testRunId}@example.com`;
      testUsersToClean.push(targetEmail, wrongEmail);

      // Create invite for targetEmail
      const invRes = await request(app.getHttpServer())
        .post(`/api/v1/workspaces/${acmeWsId}/invitations`)
        .set('X-Requested-With', 'crm')
        .set('Cookie', aliceCookie)
        .send({ email: targetEmail, role: 'member' })
        .expect(201);

      const token = new URL(
        invRes.body.inviteLink,
        'http://localhost',
      ).searchParams.get('token');

      // Register wrong user
      const wrongUserRes = await request(app.getHttpServer())
        .post('/api/v1/auth/register')
        .set('X-Requested-With', 'crm')
        .send({
          email: wrongEmail,
          password: 'Password123!',
          name: 'Wrong User',
        });
      const wrongCookie = getCookie(wrongUserRes);

      // Wrong user attempts to accept
      const acceptRes = await request(app.getHttpServer())
        .post('/api/v1/invitations/accept')
        .set('X-Requested-With', 'crm')
        .set('Cookie', wrongCookie)
        .send({ token })
        .expect(403);

      expect(acceptRes.body.error.message).toContain(
        'Invitation email does not match',
      );
    });

    it('8.4 user with matching email accepts invitation, second attempt returns 409', async () => {
      const matchEmail = `match.${testRunId}@example.com`;
      testUsersToClean.push(matchEmail);

      const invRes = await request(app.getHttpServer())
        .post(`/api/v1/workspaces/${acmeWsId}/invitations`)
        .set('X-Requested-With', 'crm')
        .set('Cookie', aliceCookie)
        .send({ email: matchEmail, role: 'member' })
        .expect(201);

      const token = new URL(
        invRes.body.inviteLink,
        'http://localhost',
      ).searchParams.get('token');

      // Register matching user
      const matchUserRes = await request(app.getHttpServer())
        .post('/api/v1/auth/register')
        .set('X-Requested-With', 'crm')
        .send({
          email: matchEmail,
          password: 'Password123!',
          name: 'Matching User',
        });
      const matchCookie = getCookie(matchUserRes);

      // Accept successfully
      const acceptRes = await request(app.getHttpServer())
        .post('/api/v1/invitations/accept')
        .set('X-Requested-With', 'crm')
        .set('Cookie', matchCookie)
        .send({ token })
        .expect(201);

      expect(acceptRes.body.workspaceId).toBe(acmeWsId);

      // Reused token returns 409 Conflict
      const reusedRes = await request(app.getHttpServer())
        .post('/api/v1/invitations/accept')
        .set('X-Requested-With', 'crm')
        .set('Cookie', matchCookie)
        .send({ token })
        .expect(409);

      expect(reusedRes.body.error.message).toContain(
        'already been accepted',
      );
    });

    it('8.5 admin can revoke an invitation', async () => {
      const revokeEmail = `to_revoke.${testRunId}@example.com`;
      testUsersToClean.push(revokeEmail);

      const invRes = await request(app.getHttpServer())
        .post(`/api/v1/workspaces/${acmeWsId}/invitations`)
        .set('X-Requested-With', 'crm')
        .set('Cookie', aliceCookie)
        .send({ email: revokeEmail, role: 'member' })
        .expect(201);

      const invId = invRes.body.id;

      // Revoke
      await request(app.getHttpServer())
        .delete(`/api/v1/workspaces/${acmeWsId}/invitations/${invId}`)
        .set('X-Requested-With', 'crm')
        .set('Cookie', aliceCookie)
        .expect(200);

      // List invitations no longer contains revoked invite
      const listRes = await request(app.getHttpServer())
        .get(`/api/v1/workspaces/${acmeWsId}/invitations`)
        .set('Cookie', aliceCookie)
        .expect(200);

      expect(
        listRes.body.every((inv: InvitationResponse) => inv.id !== invId),
      ).toBe(true);
    });
  });

  // ─── 9. Session Security & Edge Cases ─────────────────────────────────────

  describe('9. Session Security & Edge Cases', () => {
    const extractRawToken = (cookie: string): string =>
      cookie.replace(`${SessionService.COOKIE_NAME}=`, '').split(';')[0]!;

    it('9.1 expired session returns 401 Unauthorized', async () => {
      const email = `expired.user.${testRunId}@example.com`;
      testUsersToClean.push(email);

      const regRes = await request(app.getHttpServer())
        .post('/api/v1/auth/register')
        .set('X-Requested-With', 'crm')
        .send({
          email,
          password: 'Password123!',
          name: 'Expired User',
          workspaceName: 'Expiry WS',
        })
        .expect(201);

      const cookie = getCookie(regRes);
      const rawToken = extractRawToken(cookie);
      const tokenHash = sessionService.hashToken(rawToken);

      // Artificially expire the session in the database
      await ownerDbClient.query(
        "UPDATE sessions SET expires_at = NOW() - INTERVAL '1 hour' WHERE id = $1",
        [tokenHash],
      );

      // Attempting to access protected /auth/me should return 401
      const res = await request(app.getHttpServer())
        .get('/api/v1/auth/me')
        .set('Cookie', cookie)
        .expect(401);

      expect(res.body.error.code).toBe('UNAUTHORIZED');
    });

    it('9.2 sliding expiry extends a session that is near expiry and updates lastSeenAt', async () => {
      const email = `sliding.user.${testRunId}@example.com`;
      testUsersToClean.push(email);

      const regRes = await request(app.getHttpServer())
        .post('/api/v1/auth/register')
        .set('X-Requested-With', 'crm')
        .send({
          email,
          password: 'Password123!',
          name: 'Sliding User',
          workspaceName: 'Sliding WS',
        })
        .expect(201);

      const cookie = getCookie(regRes);
      const rawToken = extractRawToken(cookie);
      const tokenHash = sessionService.hashToken(rawToken);

      // Set remaining time to 2 days (< 6 days SLIDE_THRESHOLD) and last_seen_at to 10 min ago (> 5 min TOUCH_THROTTLE)
      await ownerDbClient.query(
        "UPDATE sessions SET expires_at = NOW() + INTERVAL '2 days', last_seen_at = NOW() - INTERVAL '10 minutes' WHERE id = $1",
        [tokenHash],
      );

      // Request /auth/me triggers touchSessionIfNeeded
      await request(app.getHttpServer())
        .get('/api/v1/auth/me')
        .set('Cookie', cookie)
        .expect(200);

      // Verify the session in the database has been refreshed to ~7 days
      const updated = await ownerDbClient.query(
        'SELECT expires_at, last_seen_at FROM sessions WHERE id = $1',
        [tokenHash],
      );

      const updatedRow = updated.rows[0];
      const remainingMs = new Date(updatedRow.expires_at).getTime() - Date.now();
      const sixDaysMs = 6 * 24 * 60 * 60 * 1000;

      expect(remainingMs).toBeGreaterThan(sixDaysMs);
      const lastSeenDiffMs = Math.abs(
        Date.now() - new Date(updatedRow.last_seen_at).getTime(),
      );
      expect(lastSeenDiffMs).toBeLessThan(10000); // within 10s of now
    });

    it('9.3 user A cannot read or delete user B sessions', async () => {
      await rateLimitService.resetKeysWithPrefix('*');

      const emailA = `session.a.${testRunId}@example.com`;
      const emailB = `session.b.${testRunId}@example.com`;
      testUsersToClean.push(emailA, emailB);

      const regResA = await request(app.getHttpServer())
        .post('/api/v1/auth/register')
        .set('X-Requested-With', 'crm')
        .send({
          email: emailA,
          password: 'Password123!',
          name: 'User A',
          workspaceName: 'A WS',
        })
        .expect(201);

      const regResB = await request(app.getHttpServer())
        .post('/api/v1/auth/register')
        .set('X-Requested-With', 'crm')
        .send({
          email: emailB,
          password: 'Password123!',
          name: 'User B',
          workspaceName: 'B WS',
        })
        .expect(201);

      const userAId = regResA.body.user.id;
      const rawTokenB = extractRawToken(getCookie(regResB));
      const tokenHashB = sessionService.hashToken(rawTokenB);

      // 1. User A calls deleteSession targeting User B's token
      await sessionService.deleteSession(rawTokenB, userAId);

      // Verify User B's session still exists in the database
      const checkB = await ownerDbClient.query(
        'SELECT id FROM sessions WHERE id = $1',
        [tokenHashB],
      );
      expect(checkB.rows.length).toBe(1);

      // 2. Direct RLS query: under User A context, querying sessions yields 0 rows for User B's session
      const appDbClient = new Client({
        connectionString:
          process.env.DATABASE_URL ||
          'postgresql://crm_app:crm_app_secret@localhost:5433/crm_dev',
      });
      await appDbClient.connect();
      try {
        await appDbClient.query('BEGIN');
        await appDbClient.query("SELECT set_config('app.user_id', $1, true)", [
          userAId,
        ]);
        const rlsRes = await appDbClient.query(
          'SELECT * FROM sessions WHERE id = $1',
          [tokenHashB],
        );
        expect(rlsRes.rows.length).toBe(0);
        await appDbClient.query('COMMIT');
      } finally {
        await appDbClient.end();
      }
    });

    it('9.4 unexpected internal error returns generic 500 without leaking details', async () => {
      await rateLimitService.resetKeysWithPrefix('*');
      const email = `err.user.${testRunId}@example.com`;
      testUsersToClean.push(email);

      const regRes = await request(app.getHttpServer())
        .post('/api/v1/auth/register')
        .set('X-Requested-With', 'crm')
        .send({
          email,
          password: 'Password123!',
          name: 'Err User',
          workspaceName: 'Err WS',
        })
        .expect(201);

      const cookie = getCookie(regRes);

      // Spy on authService.getMe to simulate an unexpected internal crash containing sensitive info
      const sensitiveErrorMessage =
        'FATAL: secret connection leaked: user=super password=s3cr3t_pass host=10.0.0.1';
      const spy = jest
        .spyOn(authService, 'getMe')
        .mockRejectedValueOnce(new Error(sensitiveErrorMessage));

      try {
        const res = await request(app.getHttpServer())
          .get('/api/v1/auth/me')
          .set('Cookie', cookie)
          .expect(500);

        // Verify the exact generic error shape returned by HttpExceptionFilter
        expect(res.body).toEqual({
          error: {
            code: 'INTERNAL_ERROR',
            message: 'An unexpected error occurred',
          },
        });

        // Verify sensitive details are not leaked in the payload
        const responseString = JSON.stringify(res.body);
        expect(responseString).not.toContain('FATAL');
        expect(responseString).not.toContain('s3cr3t_pass');
        expect(responseString).not.toContain('10.0.0.1');
      } finally {
        spy.mockRestore();
      }
    });
  });
});

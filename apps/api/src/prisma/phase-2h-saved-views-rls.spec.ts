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

const CHECK_ERROR_REGEX = /violates check constraint/i;
const OWNER_ERROR_REGEX = /must be owner of function/i;

describe('Milestone 2 Phase 2H.1 — Saved Views Schema, RLS, Constraints & Membership Trigger (as crm_app)', () => {
  let aliceId: string;
  let bobId: string;
  let acmeWorkspaceId: string;
  let starkWorkspaceId: string;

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
  });

  afterAll(async () => {
    for (const wsId of createdTempWorkspaceIds) {
      await ownerPrisma.$executeRaw`DELETE FROM workspaces WHERE id = ${wsId}::uuid;`;
    }
    for (const uId of createdTempUserIds) {
      await ownerPrisma.$executeRaw`DELETE FROM users WHERE id = ${uId}::uuid;`;
    }
    await prisma.$disconnect();
    await ownerPrisma.$disconnect();
  });

  it('1. Enforces FORCE RLS and fail-closed tenant isolation on saved_views', async () => {
    // Without workspace context, crm_app sees 0 rows
    const noCtx = await prisma.savedView.findMany();
    expect(noCtx).toHaveLength(0);

    // Direct insert without workspace context fails RLS
    await expect(
      prisma.savedView.create({
        data: {
          workspaceId: acmeWorkspaceId,
          objectType: 'person',
          name: 'No context view',
          visibility: 'personal',
          config: { v: 1 },
          ownerUserId: aliceId,
        },
      }),
    ).rejects.toThrow();

    // Create view in Acme
    const acmeView = await withWorkspace(
      prisma,
      { userId: aliceId, workspaceId: acmeWorkspaceId },
      async (tx) => {
        return tx.savedView.create({
          data: {
            workspaceId: acmeWorkspaceId,
            objectType: 'person',
            name: 'Acme Alice View',
            visibility: 'personal',
            config: { v: 1, sort_by: 'created_at', sort_order: 'desc', filters: [] },
            ownerUserId: aliceId,
            creatorDisplayName: 'Alice',
          },
        });
      },
    );

    // Stark cannot read or update Acme's view
    await withWorkspace(
      prisma,
      { userId: bobId, workspaceId: starkWorkspaceId },
      async (tx) => {
        const starkViews = await tx.savedView.findMany();
        expect(starkViews.some((v) => v.id === acmeView.id)).toBe(false);

        const updated = await tx.savedView.updateMany({
          where: { id: acmeView.id },
          data: { name: 'Hacked' },
        });
        expect(updated.count).toBe(0);
      },
    );

    await ownerPrisma.$executeRaw`DELETE FROM saved_views WHERE id = ${acmeView.id}::uuid;`;
  });

  it('2. Enforces CHECK constraints: personal views require owner_user_id; workspace views allow NULL', async () => {
    // Personal view with NULL owner_user_id must fail
    await expect(
      withWorkspace(prisma, { userId: aliceId, workspaceId: acmeWorkspaceId }, (tx) =>
        tx.savedView.create({
          data: {
            workspaceId: acmeWorkspaceId,
            objectType: 'company',
            name: 'Orphan Personal',
            visibility: 'personal',
            config: { v: 1 },
            ownerUserId: null,
          },
        }),
      ),
    ).rejects.toThrow(CHECK_ERROR_REGEX);

    // Blank name must fail
    await expect(
      withWorkspace(prisma, { userId: aliceId, workspaceId: acmeWorkspaceId }, (tx) =>
        tx.savedView.create({
          data: {
            workspaceId: acmeWorkspaceId,
            objectType: 'company',
            name: '   ',
            visibility: 'workspace',
            config: { v: 1 },
            ownerUserId: aliceId,
          },
        }),
      ),
    ).rejects.toThrow(CHECK_ERROR_REGEX);

    // Workspace view with NULL owner_user_id is valid
    await withWorkspace(
      prisma,
      { userId: aliceId, workspaceId: acmeWorkspaceId },
      async (tx) => {
        const shared = await tx.savedView.create({
          data: {
            workspaceId: acmeWorkspaceId,
            objectType: 'deal',
            name: 'Shared No Owner',
            visibility: 'workspace',
            config: { v: 1 },
            ownerUserId: null,
            creatorDisplayName: 'Former Admin',
          },
        });
        expect(shared.ownerUserId).toBeNull();
        await tx.savedView.delete({ where: { id: shared.id } });
      },
    );
  });

  it('3. Normal membership removal deletes personal views and preserves workspace views with owner_user_id = NULL', async () => {
    const hash = await argon2.hash('TempPass123!');
    const tempUser = await ownerPrisma.user.create({
      data: {
        name: 'Leaving Member',
        email: `leaving-2h-${Date.now()}@acme.com`,
        credentials: { create: { passwordHash: hash } },
      },
    });
    createdTempUserIds.push(tempUser.id);

    await ownerPrisma.workspaceMember.create({
      data: {
        workspaceId: acmeWorkspaceId,
        userId: tempUser.id,
        role: 'admin',
      },
    });

    const { personalId, workspaceIdView } = await withWorkspace(
      prisma,
      { userId: tempUser.id, workspaceId: acmeWorkspaceId },
      async (tx) => {
        const personal = await tx.savedView.create({
          data: {
            workspaceId: acmeWorkspaceId,
            objectType: 'person',
            name: 'My Private View',
            visibility: 'personal',
            config: { v: 1 },
            ownerUserId: tempUser.id,
            creatorDisplayName: 'Leaving Member',
          },
        });
        const shared = await tx.savedView.create({
          data: {
            workspaceId: acmeWorkspaceId,
            objectType: 'deal',
            name: 'Team Pipeline View',
            visibility: 'workspace',
            config: { v: 1 },
            ownerUserId: tempUser.id,
            creatorDisplayName: 'Leaving Member',
          },
        });
        return { personalId: personal.id, workspaceIdView: shared.id };
      },
    );

    // crm_app removes membership inside withWorkspace
    await withWorkspace(
      prisma,
      { userId: aliceId, workspaceId: acmeWorkspaceId },
      async (tx) => {
        await tx.workspaceMember.delete({
          where: {
            workspaceId_userId: {
              workspaceId: acmeWorkspaceId,
              userId: tempUser.id,
            },
          },
        });

        const personalRow = await tx.savedView.findUnique({ where: { id: personalId } });
        expect(personalRow).toBeNull();

        const sharedRow = await tx.savedView.findUnique({ where: { id: workspaceIdView } });
        expect(sharedRow).not.toBeNull();
        expect(sharedRow!.ownerUserId).toBeNull();
        expect(sharedRow!.creatorDisplayName).toBe('Leaving Member');

        await tx.savedView.delete({ where: { id: workspaceIdView } });
      },
    );
  });

  it('4. Multi-workspace user deletion deletes personal views in every workspace, preserves shared views, and restores app.workspace_id', async () => {
    const hash = await argon2.hash('MultiWsPass123!');
    const multiUser = await ownerPrisma.user.create({
      data: {
        name: 'Multi WS User',
        email: `multi-ws-2h-${Date.now()}@acme.com`,
        credentials: { create: { passwordHash: hash } },
      },
    });

    await ownerPrisma.workspaceMember.createMany({
      data: [
        { workspaceId: acmeWorkspaceId, userId: multiUser.id, role: 'admin' },
        { workspaceId: starkWorkspaceId, userId: multiUser.id, role: 'admin' },
      ],
    });

    const acmeIds = await withWorkspace(
      prisma,
      { userId: multiUser.id, workspaceId: acmeWorkspaceId },
      async (tx) => {
        const p = await tx.savedView.create({
          data: {
            workspaceId: acmeWorkspaceId,
            objectType: 'person',
            name: 'Acme Personal',
            visibility: 'personal',
            config: { v: 1 },
            ownerUserId: multiUser.id,
          },
        });
        const w = await tx.savedView.create({
          data: {
            workspaceId: acmeWorkspaceId,
            objectType: 'company',
            name: 'Acme Shared',
            visibility: 'workspace',
            config: { v: 1 },
            ownerUserId: multiUser.id,
            creatorDisplayName: 'Multi WS User',
          },
        });
        return { personalId: p.id, sharedId: w.id };
      },
    );

    const starkIds = await withWorkspace(
      prisma,
      { userId: multiUser.id, workspaceId: starkWorkspaceId },
      async (tx) => {
        const p = await tx.savedView.create({
          data: {
            workspaceId: starkWorkspaceId,
            objectType: 'deal',
            name: 'Stark Personal',
            visibility: 'personal',
            config: { v: 1 },
            ownerUserId: multiUser.id,
          },
        });
        const w = await tx.savedView.create({
          data: {
            workspaceId: starkWorkspaceId,
            objectType: 'deal',
            name: 'Stark Shared',
            visibility: 'workspace',
            config: { v: 1 },
            ownerUserId: multiUser.id,
            creatorDisplayName: 'Multi WS User',
          },
        });
        return { personalId: p.id, sharedId: w.id };
      },
    );

    // Delete user directly (no app.workspace_id set) -> cascades to both workspaces
    await ownerPrisma.$transaction(async (tx) => {
      await tx.user.delete({ where: { id: multiUser.id } });
      const [setting] = await tx.$queryRaw<Array<{ ws: string | null }>>`
        SELECT current_setting('app.workspace_id', true) AS ws;
      `;
      expect(setting?.ws ?? '').toBe('');
    });

    await withWorkspace(
      prisma,
      { userId: aliceId, workspaceId: acmeWorkspaceId },
      async (tx) => {
        expect(await tx.savedView.findUnique({ where: { id: acmeIds.personalId } })).toBeNull();
        const acmeShared = await tx.savedView.findUnique({ where: { id: acmeIds.sharedId } });
        expect(acmeShared).not.toBeNull();
        expect(acmeShared!.ownerUserId).toBeNull();
        await tx.savedView.delete({ where: { id: acmeIds.sharedId } });
      },
    );

    await withWorkspace(
      prisma,
      { userId: bobId, workspaceId: starkWorkspaceId },
      async (tx) => {
        expect(await tx.savedView.findUnique({ where: { id: starkIds.personalId } })).toBeNull();
        const starkShared = await tx.savedView.findUnique({ where: { id: starkIds.sharedId } });
        expect(starkShared).not.toBeNull();
        expect(starkShared!.ownerUserId).toBeNull();
        await tx.savedView.delete({ where: { id: starkIds.sharedId } });
      },
    );
  });

  it('5. Rolls back membership deletion atomically if transaction fails after trigger', async () => {
    const hash = await argon2.hash('RollbackPass123!');
    const rbUser = await ownerPrisma.user.create({
      data: {
        name: 'Rollback Member',
        email: `rb-2h-${Date.now()}@acme.com`,
        credentials: { create: { passwordHash: hash } },
      },
    });
    createdTempUserIds.push(rbUser.id);

    await ownerPrisma.workspaceMember.create({
      data: { workspaceId: acmeWorkspaceId, userId: rbUser.id, role: 'member' },
    });

    const view = await withWorkspace(
      prisma,
      { userId: rbUser.id, workspaceId: acmeWorkspaceId },
      async (tx) => {
        return tx.savedView.create({
          data: {
            workspaceId: acmeWorkspaceId,
            objectType: 'person',
            name: 'Rollback View',
            visibility: 'personal',
            config: { v: 1 },
            ownerUserId: rbUser.id,
          },
        });
      },
    );

    // Attempt deletion inside a transaction that then fails -> trigger delete must roll back
    await expect(
      withWorkspace(
        prisma,
        { userId: aliceId, workspaceId: acmeWorkspaceId },
        async (tx) => {
          await tx.workspaceMember.delete({
            where: {
              workspaceId_userId: { workspaceId: acmeWorkspaceId, userId: rbUser.id },
            },
          });
          throw new Error('Simulated downstream failure');
        },
      ),
    ).rejects.toThrow('Simulated downstream failure');

    await withWorkspace(
      prisma,
      { userId: rbUser.id, workspaceId: acmeWorkspaceId },
      async (tx) => {
        const stillExists = await tx.savedView.findUnique({ where: { id: view.id } });
        expect(stillExists).not.toBeNull();
      },
    );
  });

  it('6. Verifies role attributes, function ownership, and that crm_app cannot execute or alter the trigger function', async () => {
    const roles = await ownerPrisma.$queryRaw<
      Array<{
        rolname: string;
        rolsuper: boolean;
        rolbypassrls: boolean;
      }>
    >`
      SELECT rolname, rolsuper, rolbypassrls
      FROM pg_roles
      WHERE rolname IN ('crm_app', 'crm_owner')
      ORDER BY rolname;
    `;
    expect(roles).toEqual([
      { rolname: 'crm_app', rolsuper: false, rolbypassrls: false },
      { rolname: 'crm_owner', rolsuper: false, rolbypassrls: false },
    ]);

    const [fnMeta] = await ownerPrisma.$queryRaw<
      Array<{
        owner: string;
        prosecdef: boolean;
        proconfig: string[] | null;
        crm_app_can_exec: boolean;
      }>
    >`
      SELECT
        pg_get_userbyid(proowner)::text AS owner,
        prosecdef,
        proconfig,
        has_function_privilege('crm_app', oid, 'EXECUTE') AS crm_app_can_exec
      FROM pg_proc
      WHERE proname = 'delete_personal_saved_views_on_member_delete';
    `;

    expect(fnMeta).toEqual({
      owner: 'crm_owner',
      prosecdef: true,
      proconfig: ['search_path=public, pg_temp'],
      crm_app_can_exec: false,
    });

    await expect(
      prisma.$executeRaw(
        Prisma.raw(
          'ALTER FUNCTION public.delete_personal_saved_views_on_member_delete() RENAME TO renamed_fn',
        ),
      ),
    ).rejects.toThrow(OWNER_ERROR_REGEX);
  });
});

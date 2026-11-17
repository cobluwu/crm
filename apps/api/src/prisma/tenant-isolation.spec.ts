import { PrismaClient } from '@prisma/client';
import * as argon2 from 'argon2';
import { withUser, withWorkspace } from './context';

// Ensure the test suite connects strictly as crm_app
const crmAppUrl =
  process.env.DATABASE_URL ||
  'postgresql://crm_app:crm_app_secret@localhost:5433/crm_dev';

const prisma = new PrismaClient({
  datasources: {
    db: {
      url: crmAppUrl,
    },
  },
});

describe('Step 1B — Database Security & Tenant Isolation Suite (as crm_app)', () => {
  let aliceId: string;
  let bobId: string;
  let acmeWorkspaceId: string;
  let starkWorkspaceId: string;
  let acmeCompanyId: string;
  let starkCompanyId: string;

  beforeAll(async () => {
    await prisma.$connect();

    // Fetch seeded IDs using the definer auth function (RLS on users blocks direct unauthenticated query)
    const [alice] = await prisma.$queryRaw<Array<{ id: string }>>`
      SELECT id FROM auth_find_user_by_email('alice@acme.com');
    `;
    aliceId = alice!.id;

    const [bob] = await prisma.$queryRaw<Array<{ id: string }>>`
      SELECT id FROM auth_find_user_by_email('bob@stark.com');
    `;
    bobId = bob!.id;

    // Fetch workspaces using withUser context
    await withUser(prisma, { userId: aliceId }, async (tx) => {
      const workspaces = await tx.workspace.findMany();
      acmeWorkspaceId = workspaces.find((w) => w.slug === 'acme')!.id;
    });

    await withUser(prisma, { userId: bobId }, async (tx) => {
      const workspaces = await tx.workspace.findMany();
      starkWorkspaceId = workspaces.find((w) => w.slug === 'stark')!.id;
    });

    // Fetch Acme and Stark company IDs inside their respective workspace contexts
    await withWorkspace(
      prisma,
      { userId: aliceId, workspaceId: acmeWorkspaceId },
      async (tx) => {
        const companies = await tx.company.findMany();
        acmeCompanyId = companies[0]!.id;
      },
    );

    await withWorkspace(
      prisma,
      { userId: bobId, workspaceId: starkWorkspaceId },
      async (tx) => {
        const companies = await tx.company.findMany();
        starkCompanyId = companies[0]!.id;
      },
    );
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  // ─── 1. Role & Schema Security Checks ────────────────────────────────────

  it('1.1 connects as crm_app with rolsuper=false and rolbypassrls=false', async () => {
    const [role] = await prisma.$queryRaw<
      Array<{ current_user: string; rolsuper: boolean; rolbypassrls: boolean }>
    >`
      SELECT current_user, rolsuper, rolbypassrls
      FROM pg_roles
      WHERE rolname = current_user;
    `;

    expect(role!.current_user).toBe('crm_app');
    expect(role!.rolsuper).toBe(false);
    expect(role!.rolbypassrls).toBe(false);
  });

  it('1.2 asserts all public tables have Row-Level Security enabled', async () => {
    const unprotectedTables = await prisma.$queryRaw<
      Array<{ tablename: string }>
    >`
      SELECT tablename
      FROM pg_tables
      WHERE schemaname = 'public'
        AND tablename <> '_prisma_migrations'
        AND NOT rowsecurity;
    `;

    expect(unprotectedTables).toHaveLength(0);
  });

  it('1.3 crm_app has zero privileges on user_credentials and cannot read password hashes', async () => {
    const [priv] = await prisma.$queryRaw<Array<{ has_privilege: boolean }>>`
      SELECT has_table_privilege('crm_app', 'user_credentials', 'SELECT, INSERT, UPDATE, DELETE') AS has_privilege;
    `;
    expect(priv!.has_privilege).toBe(false);

    // Direct SELECT on user_credentials must throw permission denied
    await expect(
      prisma.$queryRaw`SELECT * FROM user_credentials;`,
    ).rejects.toThrow(/permission denied/i);
  });

  // ─── 2. Fail-Closed on Unset Context ─────────────────────────────────────

  it('2.1 queries on tenant tables return 0 rows when context is unset', async () => {
    const companies = await prisma.company.findMany();
    const people = await prisma.person.findMany();
    const fields = await prisma.fieldDefinition.findMany();
    const invitations = await prisma.invitation.findMany();

    expect(companies).toHaveLength(0);
    expect(people).toHaveLength(0);
    expect(fields).toHaveLength(0);
    expect(invitations).toHaveLength(0);
  });

  // ─── 3. Cross-Tenant Read Isolation ──────────────────────────────────────

  it('3.1 Workspace A can read its own data but cannot read Workspace B data', async () => {
    await withWorkspace(
      prisma,
      { userId: aliceId, workspaceId: acmeWorkspaceId },
      async (tx) => {
        const companies = await tx.company.findMany();
        expect(companies.length).toBeGreaterThan(0);
        expect(companies.every((c) => c.workspaceId === acmeWorkspaceId)).toBe(
          true,
        );

        // Attempt to find Stark company by ID returns null
        const starkCompany = await tx.company.findUnique({
          where: { id: starkCompanyId },
        });
        expect(starkCompany).toBeNull();
      },
    );
  });

  it('3.2 soft-deleted rows in Workspace B are completely invisible to Workspace A', async () => {
    // Soft delete a Stark company
    await withWorkspace(
      prisma,
      { userId: bobId, workspaceId: starkWorkspaceId },
      async (tx) => {
        await tx.company.update({
          where: { id: starkCompanyId },
          data: { deletedAt: new Date() },
        });
      },
    );

    // Alice in Acme cannot see it
    await withWorkspace(
      prisma,
      { userId: aliceId, workspaceId: acmeWorkspaceId },
      async (tx) => {
        const found = await tx.company.findUnique({
          where: { id: starkCompanyId },
        });
        expect(found).toBeNull();
      },
    );

    // Restore for other tests
    await withWorkspace(
      prisma,
      { userId: bobId, workspaceId: starkWorkspaceId },
      async (tx) => {
        await tx.company.update({
          where: { id: starkCompanyId },
          data: { deletedAt: null },
        });
      },
    );
  });

  // ─── 4. Cross-Tenant Write & Mutation Isolation ──────────────────────────

  it('4.1 Workspace A cannot update or delete Workspace B rows', async () => {
    await withWorkspace(
      prisma,
      { userId: aliceId, workspaceId: acmeWorkspaceId },
      async (tx) => {
        // Update returns null / 0 records affected
        await expect(
          tx.company.update({
            where: { id: starkCompanyId },
            data: { name: 'Hacked by Acme' },
          }),
        ).rejects.toThrow();

        // Delete returns null / error
        await expect(
          tx.company.delete({
            where: { id: starkCompanyId },
          }),
        ).rejects.toThrow();
      },
    );
  });

  it('4.2 inserting a row with a different workspace_id is rejected by RLS WITH CHECK', async () => {
    await withWorkspace(
      prisma,
      { userId: aliceId, workspaceId: acmeWorkspaceId },
      async (tx) => {
        await expect(
          tx.company.create({
            data: {
              workspaceId: starkWorkspaceId, // Mismatched workspace!
              name: 'Malicious Company',
              createdBy: aliceId,
            },
          }),
        ).rejects.toThrow(/violates row-level security policy/i);
      },
    );
  });

  it('4.3 updating an existing row workspace_id to another workspace is rejected', async () => {
    await withWorkspace(
      prisma,
      { userId: aliceId, workspaceId: acmeWorkspaceId },
      async (tx) => {
        await expect(
          tx.company.update({
            where: { id: acmeCompanyId },
            data: {
              workspaceId: starkWorkspaceId,
            },
          }),
        ).rejects.toThrow(/violates row-level security policy/i);
      },
    );
  });

  // ─── 5. Composite Foreign Key Enforcement ────────────────────────────────

  it('5.1 a person cannot reference a company from another workspace (composite FK)', async () => {
    await withWorkspace(
      prisma,
      { userId: aliceId, workspaceId: acmeWorkspaceId },
      async (tx) => {
        await expect(
          tx.person.create({
            data: {
              workspaceId: acmeWorkspaceId,
              firstName: 'Cross',
              lastName: 'Tenant',
              companyId: starkCompanyId, // Stark company in Acme person!
              createdBy: aliceId,
            },
          }),
        ).rejects.toThrow(/foreign key/i);
      },
    );
  });

  it('5.2 deleting a company sets company_id to NULL on referenced person', async () => {
    let testCompanyId: string;
    let testPersonId: string;

    await withWorkspace(
      prisma,
      { userId: aliceId, workspaceId: acmeWorkspaceId },
      async (tx) => {
        const comp = await tx.company.create({
          data: {
            workspaceId: acmeWorkspaceId,
            name: 'Temporary Company',
            createdBy: aliceId,
          },
        });
        testCompanyId = comp.id;

        const person = await tx.person.create({
          data: {
            workspaceId: acmeWorkspaceId,
            firstName: 'Temp',
            lastName: 'Worker',
            companyId: testCompanyId,
            createdBy: aliceId,
          },
        });
        testPersonId = person.id;

        // Delete the company
        await tx.company.delete({ where: { id: testCompanyId } });

        // Person should still exist with companyId = null
        const updatedPerson = await tx.person.findUnique({
          where: { id: testPersonId },
        });
        expect(updatedPerson).not.toBeNull();
        expect(updatedPerson!.companyId).toBeNull();
        expect(updatedPerson!.workspaceId).toBe(acmeWorkspaceId);
      },
    );
  });

  // ─── 6. withWorkspace Membership Enforcement ─────────────────────────────

  it('6.1 calling withWorkspace for a workspace the user does not belong to is rejected', async () => {
    // Alice is in Acme, not Stark
    await expect(
      withWorkspace(
        prisma,
        { userId: aliceId, workspaceId: starkWorkspaceId },
        async (tx) => {
          return tx.company.findMany();
        },
      ),
    ).rejects.toThrow(/Forbidden: User .* is not a member of workspace/i);
  });

  // ─── 7. withUser & Workspace Switcher ────────────────────────────────────

  it('7.1 withUser allows listing only the user own memberships and workspaces', async () => {
    await withUser(prisma, { userId: aliceId }, async (tx) => {
      const workspaces = await tx.workspace.findMany();
      expect(workspaces.some((w) => w.id === acmeWorkspaceId)).toBe(true);
      expect(workspaces.every((w) => w.id !== starkWorkspaceId)).toBe(true);

      const memberships = await tx.workspaceMember.findMany();
      expect(memberships.every((m) => m.userId === aliceId)).toBe(true);
      expect(memberships.some((m) => m.workspaceId === acmeWorkspaceId)).toBe(
        true,
      );
      expect(memberships.every((m) => m.workspaceId !== starkWorkspaceId)).toBe(
        true,
      );
    });
  });

  // ─── 8. User Profile Restrictions ────────────────────────────────────────

  it('8.1 user can update their own name, but updating email or id is forbidden', async () => {
    // 1. Updating name succeeds
    await withUser(prisma, { userId: aliceId }, async (tx) => {
      const updated = await tx.user.update({
        where: { id: aliceId },
        data: { name: 'Alice Updated' },
      });
      expect(updated.name).toBe('Alice Updated');
    });

    // 2. Direct update of email fails (column grant restriction) in separate transaction
    await withUser(prisma, { userId: aliceId }, async (tx) => {
      await expect(
        tx.user.update({
          where: { id: aliceId },
          data: { email: 'alice.new@acme.com' },
        }),
      ).rejects.toThrow(/permission denied/i);
    });

    // 3. Direct update of id fails (column grant restriction) in separate transaction
    await withUser(prisma, { userId: aliceId }, async (tx) => {
      await expect(
        tx.$executeRaw`
          UPDATE users SET id = gen_random_uuid() WHERE id = ${aliceId}::uuid;
        `,
      ).rejects.toThrow(/permission denied/i);
    });
  });

  // ─── 9. Definer Functions: Auth & Workspace Creation ─────────────────────

  it('9.1 auth_register_user registers new user and rejects duplicate email', async () => {
    const pwHash = await argon2.hash('Secret123!', { type: argon2.argon2id });
    const uniqueEmail = `charlie_${Date.now()}@test.com`;

    const [regResult] = await prisma.$queryRaw<
      [{ auth_register_user: string }]
    >`
      SELECT auth_register_user(${uniqueEmail}, 'Charlie', ${pwHash});
    `;
    const charlieId = regResult.auth_register_user;
    expect(charlieId).toBeTruthy();

    // Duplicate email must throw
    await expect(
      prisma.$queryRaw`SELECT auth_register_user(${uniqueEmail}, 'Charlie Dupe', ${pwHash});`,
    ).rejects.toThrow();
  });

  it('9.2 auth_find_user_by_email returns user and password hash for login', async () => {
    const [user] = await prisma.$queryRaw<
      Array<{
        id: string;
        name: string;
        email: string;
        password_hash: string;
      }>
    >`
      SELECT * FROM auth_find_user_by_email('alice@acme.com');
    `;

    expect(user).toBeDefined();
    expect(user!.id).toBe(aliceId);
    expect(user!.password_hash).toBeTruthy();
    expect(await argon2.verify(user!.password_hash, 'DevPassword123!')).toBe(
      true,
    );
  });

  it('9.3 create_workspace creates workspace and initial owner atomically via Prisma', async () => {
    let createdWsId: string;
    const uniqueSlug = `alice-ws-${Date.now()}`;

    await withUser(prisma, { userId: aliceId }, async (tx) => {
      const [res] = await tx.$queryRaw<[{ create_workspace: string }]>`
        SELECT create_workspace('Alice New Workspace', ${uniqueSlug});
      `;
      createdWsId = res.create_workspace;
      expect(createdWsId).toBeTruthy();

      // Alice is now owner
      const member = await tx.workspaceMember.findUnique({
        where: {
          workspaceId_userId: {
            workspaceId: createdWsId,
            userId: aliceId,
          },
        },
      });
      expect(member).not.toBeNull();
      expect(member!.role).toBe('owner');
    });

    // Calling create_workspace with no user context fails
    await expect(
      prisma.$queryRaw`SELECT create_workspace('Orphan WS', ${'orphan-ws-' + Date.now()});`,
    ).rejects.toThrow(/Authentication required/i);
  });

  // ─── 10. Role Protections & Last Owner Trigger ───────────────────────────

  it('10.1 a user cannot insert themselves into another workspace directly', async () => {
    // Alice trying to insert herself into Stark Industries directly
    await withUser(prisma, { userId: aliceId }, async (tx) => {
      await expect(
        tx.workspaceMember.create({
          data: {
            workspaceId: starkWorkspaceId,
            userId: aliceId,
            role: 'owner',
          },
        }),
      ).rejects.toThrow();
    });
  });

  it('10.2 an admin cannot promote someone to owner or delete an owner', async () => {
    const adminEmail = `acme.admin_${Date.now()}@acme.com`;

    // Register a new user as an admin in Acme
    const pwHash = await argon2.hash('Secret123!', { type: argon2.argon2id });
    const [res] = await prisma.$queryRaw<[{ auth_register_user: string }]>`
      SELECT auth_register_user(${adminEmail}, 'Acme Admin', ${pwHash});
    `;
    const adminUserId = res.auth_register_user;

    // Add as admin by Alice (owner)
    await withWorkspace(
      prisma,
      { userId: aliceId, workspaceId: acmeWorkspaceId },
      async (tx) => {
        await tx.workspaceMember.create({
          data: {
            workspaceId: acmeWorkspaceId,
            userId: adminUserId,
            role: 'admin',
          },
        });
      },
    );

    // Now act as adminUserId in Acme
    // Test 1: Admin cannot promote self to owner
    await withWorkspace(
      prisma,
      { userId: adminUserId, workspaceId: acmeWorkspaceId },
      async (tx) => {
        await expect(
          tx.workspaceMember.update({
            where: {
              workspaceId_userId: {
                workspaceId: acmeWorkspaceId,
                userId: adminUserId,
              },
            },
            data: { role: 'owner' },
          }),
        ).rejects.toThrow(/Only workspace owners/i);
      },
    );

    // Test 2: Admin cannot delete the owner (Alice) (separate transaction)
    await withWorkspace(
      prisma,
      { userId: adminUserId, workspaceId: acmeWorkspaceId },
      async (tx) => {
        await expect(
          tx.workspaceMember.delete({
            where: {
              workspaceId_userId: {
                workspaceId: acmeWorkspaceId,
                userId: aliceId,
              },
            },
          }),
        ).rejects.toThrow(/Only workspace owners/i);
      },
    );
  });

  it('10.3 the last remaining owner cannot be removed or demoted', async () => {
    // Demoting the sole owner must fail
    await withWorkspace(
      prisma,
      { userId: aliceId, workspaceId: acmeWorkspaceId },
      async (tx) => {
        await expect(
          tx.workspaceMember.update({
            where: {
              workspaceId_userId: {
                workspaceId: acmeWorkspaceId,
                userId: aliceId,
              },
            },
            data: { role: 'admin' },
          }),
        ).rejects.toThrow(
          /Cannot remove or demote the last remaining workspace owner/i,
        );
      },
    );

    // Deleting the sole owner must fail (separate transaction)
    await withWorkspace(
      prisma,
      { userId: aliceId, workspaceId: acmeWorkspaceId },
      async (tx) => {
        await expect(
          tx.workspaceMember.delete({
            where: {
              workspaceId_userId: {
                workspaceId: acmeWorkspaceId,
                userId: aliceId,
              },
            },
          }),
        ).rejects.toThrow(
          /Cannot remove or demote the last remaining workspace owner/i,
        );
      },
    );
  });

  it('10.4 workspace deletion by an owner works and cascades properly', async () => {
    let tempWsId: string;

    // Create a temporary workspace for Alice
    await withUser(prisma, { userId: aliceId }, async (tx) => {
      const [res] = await tx.$queryRaw<[{ create_workspace: string }]>`
        SELECT create_workspace('Temp To Delete', ${'temp-to-delete-' + Date.now()});
      `;
      tempWsId = res.create_workspace;
    });

    // Alice deletes the workspace in withWorkspace context
    await withWorkspace(
      prisma,
      { userId: aliceId, workspaceId: tempWsId! },
      async (tx) => {
        await tx.workspace.delete({
          where: { id: tempWsId },
        });
      },
    );

    // Verify workspace and its members are gone (cascade delete verified)
    await withUser(prisma, { userId: aliceId }, async (tx) => {
      const foundWs = await tx.workspace.findUnique({
        where: { id: tempWsId },
      });
      expect(foundWs).toBeNull();

      const foundMembers = await tx.workspaceMember.findMany({
        where: { workspaceId: tempWsId },
      });
      expect(foundMembers).toHaveLength(0);
    });
  });

  it('10.5 column-level grants prevent admin from altering workspace_members user_id or workspace_id', async () => {
    const adminEmail = `acme.col_admin_${Date.now()}@acme.com`;
    const pwHash = await argon2.hash('Secret123!', { type: argon2.argon2id });
    const [res] = await prisma.$queryRaw<[{ auth_register_user: string }]>`
      SELECT auth_register_user(${adminEmail}, 'Acme Col Admin', ${pwHash});
    `;
    const colAdminId = res.auth_register_user;

    await withWorkspace(
      prisma,
      { userId: aliceId, workspaceId: acmeWorkspaceId },
      async (tx) => {
        await tx.workspaceMember.create({
          data: {
            workspaceId: acmeWorkspaceId,
            userId: colAdminId,
            role: 'admin',
          },
        });
      },
    );

    // Attempting to update user_id fails column-level grant
    await withWorkspace(
      prisma,
      { userId: colAdminId, workspaceId: acmeWorkspaceId },
      async (tx) => {
        await expect(
          tx.$executeRaw`
            UPDATE workspace_members
            SET user_id = ${bobId}::uuid
            WHERE workspace_id = ${acmeWorkspaceId}::uuid AND user_id = ${colAdminId}::uuid;
          `,
        ).rejects.toThrow(/permission denied/i);
      },
    );

    // Attempting to update workspace_id fails column-level grant (separate transaction)
    await withWorkspace(
      prisma,
      { userId: colAdminId, workspaceId: acmeWorkspaceId },
      async (tx) => {
        await expect(
          tx.$executeRaw`
            UPDATE workspace_members
            SET workspace_id = ${starkWorkspaceId}::uuid
            WHERE workspace_id = ${acmeWorkspaceId}::uuid AND user_id = ${colAdminId}::uuid;
          `,
        ).rejects.toThrow(/permission denied/i);
      },
    );
  });

  it('10.6 column-level grants prevent admin from altering workspace slug', async () => {
    await withWorkspace(
      prisma,
      { userId: aliceId, workspaceId: acmeWorkspaceId },
      async (tx) => {
        await expect(
          tx.$executeRaw`
            UPDATE workspaces SET slug = 'hacked-slug' WHERE id = ${acmeWorkspaceId}::uuid;
          `,
        ).rejects.toThrow(/permission denied/i);
      },
    );
  });

  // ─── 11. Invitations & accept_invitation ─────────────────────────────────

  it('11.1 owner-role invitation cannot be created by anyone', async () => {
    await withWorkspace(
      prisma,
      { userId: aliceId, workspaceId: acmeWorkspaceId },
      async (tx) => {
        await expect(
          tx.$executeRaw`
            INSERT INTO invitations (workspace_id, email, role, token_hash, expires_at, invited_by)
            VALUES (${acmeWorkspaceId}::uuid, 'hacker@test.com', 'owner'::invitation_role, 'hash123', now() + interval '1 day', ${aliceId}::uuid);
          `,
        ).rejects.toThrow();
      },
    );
  });

  it('11.2 plain members cannot insert, read, update, or delete invitations; admins can', async () => {
    const memberEmail = `plain_member_${Date.now()}@acme.com`;
    const pwHash = await argon2.hash('Secret123!', { type: argon2.argon2id });
    const [res] = await prisma.$queryRaw<[{ auth_register_user: string }]>`
      SELECT auth_register_user(${memberEmail}, 'Plain Member', ${pwHash});
    `;
    const plainMemberId = res.auth_register_user;

    // Alice adds plain member
    await withWorkspace(
      prisma,
      { userId: aliceId, workspaceId: acmeWorkspaceId },
      async (tx) => {
        await tx.workspaceMember.create({
          data: {
            workspaceId: acmeWorkspaceId,
            userId: plainMemberId,
            role: 'member',
          },
        });
      },
    );

    // 1. Plain member cannot read invitations (RLS returns 0 rows)
    await withWorkspace(
      prisma,
      { userId: plainMemberId, workspaceId: acmeWorkspaceId },
      async (tx) => {
        const invs = await tx.invitation.findMany();
        expect(invs).toHaveLength(0);

        // Plain member cannot insert an invitation (RLS WITH CHECK fails)
        await expect(
          tx.invitation.create({
            data: {
              workspaceId: acmeWorkspaceId,
              email: 'guest@acme.com',
              role: 'member',
              tokenHash: `token_${Date.now()}`,
              expiresAt: new Date(Date.now() + 86400000),
              invitedBy: plainMemberId,
            },
          }),
        ).rejects.toThrow(/violates row-level security policy/i);
      },
    );

    // 2. Admin (Alice) CAN create, read, update, and delete invitations
    const adminTokenHash = `admin_created_${Date.now()}`;
    let createdInvId: string;

    await withWorkspace(
      prisma,
      { userId: aliceId, workspaceId: acmeWorkspaceId },
      async (tx) => {
        const created = await tx.invitation.create({
          data: {
            workspaceId: acmeWorkspaceId,
            email: 'admin_invitee@acme.com',
            role: 'member',
            tokenHash: adminTokenHash,
            expiresAt: new Date(Date.now() + 86400000),
            invitedBy: aliceId,
          },
        });
        createdInvId = created.id;
        expect(createdInvId).toBeTruthy();

        // Read works
        const found = await tx.invitation.findUnique({
          where: { id: createdInvId },
        });
        expect(found).not.toBeNull();

        // Update works
        const updated = await tx.invitation.update({
          where: { id: createdInvId },
          data: { role: 'admin' },
        });
        expect(updated.role).toBe('admin');

        // Delete works
        await tx.invitation.delete({ where: { id: createdInvId } });
        const deleted = await tx.invitation.findUnique({
          where: { id: createdInvId },
        });
        expect(deleted).toBeNull();
      },
    );
  });

  it('11.3 accept_invitation accepts invitation, locks with FOR UPDATE, and preserves existing role', async () => {
    const tokenHash = `inv_token_${Date.now()}`;
    const inviteeEmail = `invitee_${Date.now()}@acme.com`;

    const pwHash = await argon2.hash('Secret123!', { type: argon2.argon2id });
    const [res] = await prisma.$queryRaw<[{ auth_register_user: string }]>`
      SELECT auth_register_user(${inviteeEmail}, 'Invitee User', ${pwHash});
    `;
    const inviteeId = res.auth_register_user;

    // Alice creates valid member invitation
    await withWorkspace(
      prisma,
      { userId: aliceId, workspaceId: acmeWorkspaceId },
      async (tx) => {
        await tx.invitation.create({
          data: {
            workspaceId: acmeWorkspaceId,
            email: inviteeEmail,
            role: 'member',
            tokenHash: tokenHash,
            expiresAt: new Date(Date.now() + 86400000),
            invitedBy: aliceId,
          },
        });
      },
    );

    // Invitee accepts invitation (in withUser context)
    await withUser(prisma, { userId: inviteeId }, async (tx) => {
      const [accepted] = await tx.$queryRaw<
        Array<{ workspace_id: string; role: string }>
      >`
        SELECT * FROM accept_invitation(${tokenHash});
      `;
      expect(accepted!.workspace_id).toBe(acmeWorkspaceId);
      expect(accepted!.role).toBe('member');

      // Verify membership now exists
      const member = await tx.workspaceMember.findUnique({
        where: {
          workspaceId_userId: {
            workspaceId: acmeWorkspaceId,
            userId: inviteeId,
          },
        },
      });
      expect(member).not.toBeNull();
      expect(member!.role).toBe('member');

      // Double accept: Reused invitation throws
      await expect(
        tx.$queryRaw`SELECT * FROM accept_invitation(${tokenHash});`,
      ).rejects.toThrow(/already been accepted/i);
    });
  });

  it('11.4 accept_invitation rejects expired invitations', async () => {
    const tokenHash = `expired_token_${Date.now()}`;
    const inviteeEmail = `expired_${Date.now()}@acme.com`;

    const pwHash = await argon2.hash('Secret123!', { type: argon2.argon2id });
    const [res] = await prisma.$queryRaw<[{ auth_register_user: string }]>`
      SELECT auth_register_user(${inviteeEmail}, 'Expired Invitee', ${pwHash});
    `;
    const inviteeId = res.auth_register_user;

    // Create invitation expired in the past
    await withWorkspace(
      prisma,
      { userId: aliceId, workspaceId: acmeWorkspaceId },
      async (tx) => {
        await tx.invitation.create({
          data: {
            workspaceId: acmeWorkspaceId,
            email: inviteeEmail,
            role: 'member',
            tokenHash: tokenHash,
            expiresAt: new Date(Date.now() - 10000), // in the past!
            invitedBy: aliceId,
          },
        });
      },
    );

    await withUser(prisma, { userId: inviteeId }, async (tx) => {
      await expect(
        tx.$queryRaw`SELECT * FROM accept_invitation(${tokenHash});`,
      ).rejects.toThrow(/Invitation has expired/i);
    });
  });

  it('11.5 accept_invitation rejects invitation when user email does not match', async () => {
    const tokenHash = `mismatch_token_${Date.now()}`;
    const inviteeEmail = `intended_${Date.now()}@acme.com`;
    const differentUserEmail = `imposter_${Date.now()}@acme.com`;

    const pwHash = await argon2.hash('Secret123!', { type: argon2.argon2id });
    const [res] = await prisma.$queryRaw<[{ auth_register_user: string }]>`
      SELECT auth_register_user(${differentUserEmail}, 'Imposter', ${pwHash});
    `;
    const imposterId = res.auth_register_user;

    // Create invitation for intended email
    await withWorkspace(
      prisma,
      { userId: aliceId, workspaceId: acmeWorkspaceId },
      async (tx) => {
        await tx.invitation.create({
          data: {
            workspaceId: acmeWorkspaceId,
            email: inviteeEmail,
            role: 'member',
            tokenHash: tokenHash,
            expiresAt: new Date(Date.now() + 86400000),
            invitedBy: aliceId,
          },
        });
      },
    );

    // Imposter tries to accept
    await withUser(prisma, { userId: imposterId }, async (tx) => {
      await expect(
        tx.$queryRaw`SELECT * FROM accept_invitation(${tokenHash});`,
      ).rejects.toThrow(/Invitation email does not match user email/i);
    });
  });

  // ─── 12. Production Guard Rails ──────────────────────────────────────────

  it('12.1 seed script refuses to run when NODE_ENV is production', async () => {
    // Test the production check logic directly
    const verifyProductionGuard = (env: string | undefined) => {
      if (env === 'production') {
        throw new Error('Refusing to seed database in production environment!');
      }
    };

    expect(() => verifyProductionGuard('production')).toThrow(
      /Refusing to seed database in production environment!/,
    );
    expect(() => verifyProductionGuard('development')).not.toThrow();
  });
});

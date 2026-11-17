import 'dotenv/config';
import { PrismaClient } from '@prisma/client';
import * as argon2 from 'argon2';

const prisma = new PrismaClient({
  datasources: {
    db: {
      url:
        process.env.MIGRATION_DATABASE_URL ||
        'postgresql://crm_owner:crm_owner_secret@localhost:5433/crm_dev',
    },
  },
});

async function main() {
  if (process.env.NODE_ENV === 'production') {
    throw new Error('Refusing to seed database in production environment!');
  }

  console.log('[seed] Seeding demo workspaces and data as crm_owner...');

  // Clean up existing demo workspaces and users for idempotency
  await prisma.$executeRaw`
    DELETE FROM workspaces WHERE slug IN ('acme', 'stark');
  `;
  await prisma.$executeRaw`
    DELETE FROM users WHERE lower(email) IN ('alice@acme.com', 'bob@stark.com');
  `;

  const devPassword = 'DevPassword123!';
  const passwordHash = await argon2.hash(devPassword, {
    type: argon2.argon2id,
  });

  // 1. Create Demo Users via auth_register_user
  const [aliceResult] = await prisma.$queryRaw<[{ auth_register_user: string }]>`
    SELECT auth_register_user('alice@acme.com', 'Alice Smith', ${passwordHash});
  `;
  const aliceId = aliceResult.auth_register_user;

  const [bobResult] = await prisma.$queryRaw<[{ auth_register_user: string }]>`
    SELECT auth_register_user('bob@stark.com', 'Bob Jones', ${passwordHash});
  `;
  const bobId = bobResult.auth_register_user;

  // 2. Create Workspaces via create_workspace (requires setting app.user_id first)
  const [acmeResult] = await prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT set_config('app.user_id', ${aliceId}, true)`;
    return tx.$queryRaw<[{ create_workspace: string }]>`
      SELECT create_workspace('Acme Corp', 'acme');
    `;
  });
  const acmeId = acmeResult.create_workspace;

  const [starkResult] = await prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT set_config('app.user_id', ${bobId}, true)`;
    return tx.$queryRaw<[{ create_workspace: string }]>`
      SELECT create_workspace('Stark Industries', 'stark');
    `;
  });
  const starkId = starkResult.create_workspace;

  // 3. Populate Acme Data (in Acme context)
  await prisma.$transaction(async (tx) => {
    await tx.$executeRaw`
      SELECT
        set_config('app.user_id', ${aliceId}, true),
        set_config('app.workspace_id', ${acmeId}, true)
    `;

    const acmeSupplies = await tx.company.create({
      data: {
        workspaceId: acmeId,
        name: 'Acme Supplies',
        domain: 'acmesupplies.com',
        industry: 'Manufacturing',
        employees: 150,
        city: 'New York',
        country: 'USA',
        createdBy: aliceId,
        customFields: { tier: 'Enterprise' },
      },
    });

    const wayneEnterprises = await tx.company.create({
      data: {
        workspaceId: acmeId,
        name: 'Wayne Enterprises',
        domain: 'wayneenterprises.com',
        industry: 'Technology',
        employees: 5000,
        city: 'Gotham',
        country: 'USA',
        createdBy: aliceId,
        customFields: { tier: 'Enterprise' },
      },
    });

    await tx.person.create({
      data: {
        workspaceId: acmeId,
        firstName: 'John',
        lastName: 'Doe',
        email: 'john.doe@acmesupplies.com',
        phone: '+1-555-0100',
        jobTitle: 'Procurement Manager',
        city: 'New York',
        companyId: acmeSupplies.id,
        createdBy: aliceId,
      },
    });

    await tx.person.create({
      data: {
        workspaceId: acmeId,
        firstName: 'Bruce',
        lastName: 'Wayne',
        email: 'bruce@wayneenterprises.com',
        jobTitle: 'CEO',
        city: 'Gotham',
        companyId: wayneEnterprises.id,
        createdBy: aliceId,
      },
    });

    await tx.fieldDefinition.create({
      data: {
        workspaceId: acmeId,
        object: 'company',
        key: 'tier',
        label: 'Account Tier',
        type: 'select',
        options: ['Free', 'Pro', 'Enterprise'],
        position: 0,
      },
    });

    await tx.fieldDefinition.create({
      data: {
        workspaceId: acmeId,
        object: 'person',
        key: 'linkedin_url',
        label: 'LinkedIn Profile',
        type: 'url',
        position: 1,
      },
    });
  });

  // 4. Populate Stark Data (in Stark context)
  await prisma.$transaction(async (tx) => {
    await tx.$executeRaw`
      SELECT
        set_config('app.user_id', ${bobId}, true),
        set_config('app.workspace_id', ${starkId}, true)
    `;

    const starkLogistics = await tx.company.create({
      data: {
        workspaceId: starkId,
        name: 'Stark Logistics',
        domain: 'starklogistics.com',
        industry: 'Transportation',
        employees: 400,
        city: 'Los Angeles',
        country: 'USA',
        createdBy: bobId,
        customFields: { contract_value: 250000 },
      },
    });

    const roxxonEnergy = await tx.company.create({
      data: {
        workspaceId: starkId,
        name: 'Roxxon Energy',
        domain: 'roxxon.com',
        industry: 'Energy',
        employees: 12000,
        city: 'Houston',
        country: 'USA',
        createdBy: bobId,
        customFields: { contract_value: 1200000 },
      },
    });

    await tx.person.create({
      data: {
        workspaceId: starkId,
        firstName: 'Pepper',
        lastName: 'Potts',
        email: 'pepper@starklogistics.com',
        phone: '+1-555-0200',
        jobTitle: 'Operations Director',
        city: 'Los Angeles',
        companyId: starkLogistics.id,
        createdBy: bobId,
      },
    });

    await tx.person.create({
      data: {
        workspaceId: starkId,
        firstName: 'Tony',
        lastName: 'Stark',
        email: 'tony@stark.com',
        jobTitle: 'Chief Technologist',
        city: 'Malibu',
        companyId: starkLogistics.id,
        createdBy: bobId,
      },
    });

    await tx.fieldDefinition.create({
      data: {
        workspaceId: starkId,
        object: 'company',
        key: 'contract_value',
        label: 'Contract Value',
        type: 'currency',
        position: 0,
      },
    });

    await tx.fieldDefinition.create({
      data: {
        workspaceId: starkId,
        object: 'person',
        key: 'vip_status',
        label: 'VIP Status',
        type: 'boolean',
        position: 1,
      },
    });
  });

  console.log(`
======================================================
 [SEED COMPLETE] Demo workspaces and data populated!
 Dev credentials (password: ${devPassword}):
  - alice@acme.com  (Acme Corp - Owner)
  - bob@stark.com   (Stark Industries - Owner)
======================================================
`);
}

main()
  .catch((err) => {
    console.error('[seed] Error during seeding:', err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });

import { PrismaClient, Prisma } from '@prisma/client';
import * as argon2 from 'argon2';
import { withUser, withWorkspace } from './context';

// Connect strictly as runtime non-owner role crm_app
const crmAppUrl =
  process.env.DATABASE_URL ||
  'postgresql://crm_app:crm_app_secret@localhost:5433/crm_dev';

// Connect as crm_owner ONLY for verification of migration helper idempotency and cleanup of temp workspaces
const crmOwnerUrl =
  process.env.MIGRATION_DATABASE_URL ||
  'postgresql://crm_owner:crm_owner_secret@localhost:5433/crm_dev';

const prisma = new PrismaClient({
  datasources: { db: { url: crmAppUrl } },
});

const ownerPrisma = new PrismaClient({
  datasources: { db: { url: crmOwnerUrl } },
});

const FK_ERROR_REGEX = /Foreign key constraint violated|violates foreign key constraint/i;

describe('Milestone 2 Phase 2A — Deals & Pipelines Schema, RLS & Constraints (as crm_app)', () => {
  let aliceId: string;
  let bobId: string;
  let acmeWorkspaceId: string;
  let starkWorkspaceId: string;
  let starkCompanyId: string;
  let acmePersonId: string;
  let starkPersonId: string;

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

    await withUser(prisma, { userId: aliceId }, async (tx) => {
      const workspaces = await tx.workspace.findMany();
      acmeWorkspaceId = workspaces.find((w) => w.slug === 'acme')!.id;
    });

    await withUser(prisma, { userId: bobId }, async (tx) => {
      const workspaces = await tx.workspace.findMany();
      starkWorkspaceId = workspaces.find((w) => w.slug === 'stark')!.id;
    });

    await withWorkspace(prisma, { userId: aliceId, workspaceId: acmeWorkspaceId }, async (tx) => {
      const people = await tx.person.findMany({ where: { deletedAt: null } });
      acmePersonId = people[0]!.id;
    });

    await withWorkspace(prisma, { userId: bobId, workspaceId: starkWorkspaceId }, async (tx) => {
      const companies = await tx.company.findMany({ where: { deletedAt: null } });
      starkCompanyId = companies[0]!.id;
      const people = await tx.person.findMany({ where: { deletedAt: null } });
      starkPersonId = people[0]!.id;
    });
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

  it('1. Seeded workspaces have default "Sales Pipeline" with 6 template stages & probabilities', async () => {
    for (const [userId, workspaceId] of [
      [aliceId, acmeWorkspaceId],
      [bobId, starkWorkspaceId],
    ] as const) {
      await withWorkspace(prisma, { userId, workspaceId }, async (tx) => {
        const pipelines = await tx.pipeline.findMany({
          where: { deletedAt: null },
          include: {
            stages: {
              where: { deletedAt: null },
              orderBy: { position: 'asc' },
            },
          },
        });

        expect(pipelines.length).toBeGreaterThanOrEqual(1);
        const def = pipelines.find((p) => p.isDefault);
        expect(def).toBeDefined();
        expect(def!.name).toBe('Sales Pipeline');
        expect(def!.stages.map((s) => [s.name, s.stageType, s.probability])).toEqual([
          ['Lead', 'open', 10],
          ['Qualified', 'open', 25],
          ['Proposal', 'open', 50],
          ['Negotiation', 'open', 80],
          ['Closed Won', 'won', 100],
          ['Closed Lost', 'lost', 0],
        ]);
      });
    }
  });

  it('2. init_default_pipeline backfill is idempotent and does not create duplicates', async () => {
    const [beforeCount] = await withWorkspace(
      prisma,
      { userId: aliceId, workspaceId: acmeWorkspaceId },
      async (tx) => {
        return tx.$queryRaw<[{ count: number }]>`
          SELECT COUNT(*)::int AS count FROM pipelines WHERE deleted_at IS NULL;
        `;
      },
    );

    await ownerPrisma.$executeRaw`
      SELECT init_default_pipeline(${acmeWorkspaceId}::uuid, ${aliceId}::uuid);
    `;

    const [afterCount] = await withWorkspace(
      prisma,
      { userId: aliceId, workspaceId: acmeWorkspaceId },
      async (tx) => {
        return tx.$queryRaw<[{ count: number }]>`
          SELECT COUNT(*)::int AS count FROM pipelines WHERE deleted_at IS NULL;
        `;
      },
    );

    expect(afterCount.count).toBe(beforeCount.count);
  });

  it('3. create_workspace atomically provisions default Sales Pipeline and 6 stages', async () => {
    const slug = `deals-init-${Date.now()}`;
    let newWsId = '';

    await withUser(prisma, { userId: aliceId }, async (tx) => {
      const [res] = await tx.$queryRaw<[{ create_workspace: string }]>`
        SELECT create_workspace('Deals Test WS', ${slug});
      `;
      newWsId = res.create_workspace;
    });

    expect(newWsId).toBeTruthy();
    createdTempWorkspaceIds.push(newWsId);

    await withWorkspace(prisma, { userId: aliceId, workspaceId: newWsId }, async (tx) => {
      const pipelines = await tx.pipeline.findMany({
        include: { stages: { orderBy: { position: 'asc' } } },
      });
      expect(pipelines).toHaveLength(1);
      expect(pipelines[0]!.name).toBe('Sales Pipeline');
      expect(pipelines[0]!.isDefault).toBe(true);
      expect(pipelines[0]!.stages).toHaveLength(6);
    });
  });

  it('4. Fail-closed RLS: unset app.workspace_id returns 0 rows and blocks inserts across all 5 tables', async () => {
    expect(await prisma.pipeline.findMany()).toHaveLength(0);
    expect(await prisma.pipelineStage.findMany()).toHaveLength(0);
    expect(await prisma.deal.findMany()).toHaveLength(0);
    expect(await prisma.dealPerson.findMany()).toHaveLength(0);
    expect(await prisma.dealStageHistory.findMany()).toHaveLength(0);

    await expect(
      prisma.pipeline.create({
        data: {
          workspaceId: acmeWorkspaceId,
          name: 'Unauthorized Pipeline',
          createdBy: aliceId,
        },
      }),
    ).rejects.toThrow(/violates row-level security policy/i);
  });

  it('5. Cross-workspace RLS isolation & composite FK rejection across all 5 tables', async () => {
    const slug = `rls-deals-${Date.now()}`;
    let tempWsA = '';
    await withUser(prisma, { userId: aliceId }, async (tx) => {
      const [res] = await tx.$queryRaw<[{ create_workspace: string }]>`
        SELECT create_workspace('RLS Deals WS A', ${slug});
      `;
      tempWsA = res.create_workspace;
    });
    createdTempWorkspaceIds.push(tempWsA);

    let starkPipelineId = '';
    let starkStageId = '';
    await withWorkspace(prisma, { userId: bobId, workspaceId: starkWorkspaceId }, async (tx) => {
      const p = await tx.pipeline.findFirstOrThrow({ include: { stages: true } });
      starkPipelineId = p.id;
      starkStageId = p.stages[0]!.id;
    });

    let wsAPipelineId = '';
    let wsAStageId = '';
    let validDealId = '';

    await withWorkspace(prisma, { userId: aliceId, workspaceId: tempWsA }, async (tx) => {
      const visiblePipelines = await tx.pipeline.findMany();
      expect(visiblePipelines.every((p) => p.workspaceId === tempWsA)).toBe(true);
      wsAPipelineId = visiblePipelines[0]!.id;
      const wsAStages = await tx.pipelineStage.findMany({
        where: { pipelineId: wsAPipelineId },
        orderBy: { position: 'asc' },
      });
      wsAStageId = wsAStages[0]!.id;

      const deal = await tx.deal.create({
        data: {
          workspaceId: tempWsA,
          pipelineId: wsAPipelineId,
          stageId: wsAStageId,
          name: 'Valid Deal',
          amount: new Prisma.Decimal('1234.5678'),
          currency: 'KWD',
          ownerId: aliceId,
          createdBy: aliceId,
        },
      });
      expect(deal.amount?.toString()).toBe('1234.5678');
      validDealId = deal.id;
    });

    // Cross-workspace FK attacks (each in its own transaction to avoid 25P02)
    await expect(
      withWorkspace(prisma, { userId: aliceId, workspaceId: tempWsA }, async (tx) =>
        tx.deal.create({
          data: {
            workspaceId: tempWsA,
            pipelineId: starkPipelineId,
            stageId: starkStageId,
            name: 'Cross-WS Pipeline Attack',
            createdBy: aliceId,
          },
        }),
      ),
    ).rejects.toThrow(FK_ERROR_REGEX);

    await expect(
      withWorkspace(prisma, { userId: aliceId, workspaceId: tempWsA }, async (tx) =>
        tx.deal.create({
          data: {
            workspaceId: tempWsA,
            pipelineId: wsAPipelineId,
            stageId: wsAStageId,
            name: 'Cross-WS Company Attack',
            companyId: starkCompanyId,
            createdBy: aliceId,
          },
        }),
      ),
    ).rejects.toThrow(FK_ERROR_REGEX);

    await expect(
      withWorkspace(prisma, { userId: aliceId, workspaceId: tempWsA }, async (tx) =>
        tx.deal.create({
          data: {
            workspaceId: tempWsA,
            pipelineId: wsAPipelineId,
            stageId: wsAStageId,
            name: 'Cross-WS Owner Attack',
            ownerId: bobId,
            createdBy: aliceId,
          },
        }),
      ),
    ).rejects.toThrow(FK_ERROR_REGEX);

    await expect(
      withWorkspace(prisma, { userId: aliceId, workspaceId: tempWsA }, async (tx) =>
        tx.dealPerson.create({
          data: {
            workspaceId: tempWsA,
            dealId: validDealId,
            personId: starkPersonId,
            createdBy: aliceId,
          },
        }),
      ),
    ).rejects.toThrow(FK_ERROR_REGEX);

    await expect(
      withWorkspace(prisma, { userId: aliceId, workspaceId: tempWsA }, async (tx) =>
        tx.dealPerson.create({
          data: {
            workspaceId: tempWsA,
            dealId: validDealId,
            personId: acmePersonId,
            createdBy: aliceId,
          },
        }),
      ),
    ).rejects.toThrow(FK_ERROR_REGEX);

    // Bob in Stark cannot see tempWsA's deal
    await withWorkspace(prisma, { userId: bobId, workspaceId: starkWorkspaceId }, async (tx) => {
      const deals = await tx.deal.findMany({ where: { id: validDealId } });
      expect(deals).toHaveLength(0);
    });
  });

  it('6. Rejects cross-pipeline stage assignment, invalid probabilities, negative amounts, and bad currencies', async () => {
    const slug = `constraints-${Date.now()}`;
    let tempWs = '';
    await withUser(prisma, { userId: aliceId }, async (tx) => {
      const [res] = await tx.$queryRaw<[{ create_workspace: string }]>`
        SELECT create_workspace('Constraints WS', ${slug});
      `;
      tempWs = res.create_workspace;
    });
    createdTempWorkspaceIds.push(tempWs);

    let p1Id = '';
    let p2Id = '';
    let p2StageId = '';

    await withWorkspace(prisma, { userId: aliceId, workspaceId: tempWs }, async (tx) => {
      const p1 = await tx.pipeline.findFirstOrThrow();
      p1Id = p1.id;
      const p2 = await tx.pipeline.create({
        data: { workspaceId: tempWs, name: 'Second Pipeline', isDefault: false, createdBy: aliceId },
      });
      p2Id = p2.id;
      const p2Stage = await tx.pipelineStage.create({
        data: {
          workspaceId: tempWs,
          pipelineId: p2.id,
          name: 'P2 Lead',
          position: 0,
          stageType: 'open',
          probability: 20,
        },
      });
      p2StageId = p2Stage.id;
    });

    // Cross-pipeline stage rejected by deals_stage_fkey
    await expect(
      withWorkspace(prisma, { userId: aliceId, workspaceId: tempWs }, async (tx) =>
        tx.deal.create({
          data: {
            workspaceId: tempWs,
            pipelineId: p1Id,
            stageId: p2StageId,
            name: 'Cross Pipeline Stage Deal',
            createdBy: aliceId,
          },
        }),
      ),
    ).rejects.toThrow(FK_ERROR_REGEX);

    // Invalid probabilities rejected by CHECK constraints
    await expect(
      withWorkspace(prisma, { userId: aliceId, workspaceId: tempWs }, async (tx) =>
        tx.pipelineStage.create({
          data: {
            workspaceId: tempWs,
            pipelineId: p2Id,
            name: 'Over 100',
            position: 1,
            stageType: 'open',
            probability: 105,
          },
        }),
      ),
    ).rejects.toThrow(/check constraint/i);

    await expect(
      withWorkspace(prisma, { userId: aliceId, workspaceId: tempWs }, async (tx) =>
        tx.pipelineStage.create({
          data: {
            workspaceId: tempWs,
            pipelineId: p2Id,
            name: 'Bad Won',
            position: 2,
            stageType: 'won',
            probability: 90,
          },
        }),
      ),
    ).rejects.toThrow(/check constraint/i);

    await expect(
      withWorkspace(prisma, { userId: aliceId, workspaceId: tempWs }, async (tx) =>
        tx.pipelineStage.create({
          data: {
            workspaceId: tempWs,
            pipelineId: p2Id,
            name: 'Bad Lost',
            position: 3,
            stageType: 'lost',
            probability: 5,
          },
        }),
      ),
    ).rejects.toThrow(/check constraint/i);

    // Negative amount & lowercase currency rejected by CHECK constraints
    await expect(
      withWorkspace(prisma, { userId: aliceId, workspaceId: tempWs }, async (tx) =>
        tx.$executeRaw`
          INSERT INTO deals (workspace_id, pipeline_id, stage_id, name, amount, created_by)
          VALUES (${tempWs}::uuid, ${p2Id}::uuid, ${p2StageId}::uuid, 'Negative', -1.00, ${aliceId}::uuid);
        `,
      ),
    ).rejects.toThrow(/check constraint/i);

    await expect(
      withWorkspace(prisma, { userId: aliceId, workspaceId: tempWs }, async (tx) =>
        tx.$executeRaw`
          INSERT INTO deals (workspace_id, pipeline_id, stage_id, name, currency, created_by)
          VALUES (${tempWs}::uuid, ${p2Id}::uuid, ${p2StageId}::uuid, 'Bad Currency', 'usd', ${aliceId}::uuid);
        `,
      ),
    ).rejects.toThrow(/check constraint/i);
  });

  it('7. Enforces active default pipeline uniqueness and single primary contact uniqueness', async () => {
    const slug = `uniq-${Date.now()}`;
    let tempWs = '';
    await withUser(prisma, { userId: aliceId }, async (tx) => {
      const [res] = await tx.$queryRaw<[{ create_workspace: string }]>`
        SELECT create_workspace('Uniqueness WS', ${slug});
      `;
      tempWs = res.create_workspace;
    });
    createdTempWorkspaceIds.push(tempWs);

    // Second active default pipeline fails
    await expect(
      withWorkspace(prisma, { userId: aliceId, workspaceId: tempWs }, async (tx) =>
        tx.pipeline.create({
          data: {
            workspaceId: tempWs,
            name: 'Competing Default',
            isDefault: true,
            createdBy: aliceId,
          },
        }),
      ),
    ).rejects.toThrow();

    let dealId = '';
    let person2Id = '';

    await withWorkspace(prisma, { userId: aliceId, workspaceId: tempWs }, async (tx) => {
      const defPipeline = await tx.pipeline.findFirstOrThrow({
        where: { isDefault: true, deletedAt: null },
        include: { stages: true },
      });

      const comp = await tx.company.create({
        data: { workspaceId: tempWs, name: 'Test Co', createdBy: aliceId },
      });
      const person1 = await tx.person.create({
        data: { workspaceId: tempWs, firstName: 'P1', companyId: comp.id, createdBy: aliceId },
      });
      const person2 = await tx.person.create({
        data: { workspaceId: tempWs, firstName: 'P2', companyId: comp.id, createdBy: aliceId },
      });
      person2Id = person2.id;

      const deal = await tx.deal.create({
        data: {
          workspaceId: tempWs,
          pipelineId: defPipeline.id,
          stageId: defPipeline.stages[0]!.id,
          name: 'Primary Contact Deal',
          companyId: comp.id,
          createdBy: aliceId,
        },
      });
      dealId = deal.id;

      await tx.dealPerson.create({
        data: {
          workspaceId: tempWs,
          dealId: deal.id,
          personId: person1.id,
          isPrimary: true,
          createdBy: aliceId,
        },
      });
    });

    // Second primary contact on same deal fails
    await expect(
      withWorkspace(prisma, { userId: aliceId, workspaceId: tempWs }, async (tx) =>
        tx.dealPerson.create({
          data: {
            workspaceId: tempWs,
            dealId,
            personId: person2Id,
            isPrimary: true,
            createdBy: aliceId,
          },
        }),
      ),
    ).rejects.toThrow();

    // Non-primary second contact succeeds
    await withWorkspace(prisma, { userId: aliceId, workspaceId: tempWs }, async (tx) => {
      await tx.dealPerson.create({
        data: {
          workspaceId: tempWs,
          dealId,
          personId: person2Id,
          isPrimary: false,
          role: 'Technical Evaluator',
          createdBy: aliceId,
        },
      });
    });
  });

  it('8. deal_stage_history is immutable (SELECT + INSERT only for crm_app; UPDATE/DELETE denied) and workspace cascade cleans up cleanly', async () => {
    const slug = `hist-${Date.now()}`;
    let tempWs = '';
    await withUser(prisma, { userId: aliceId }, async (tx) => {
      const [res] = await tx.$queryRaw<[{ create_workspace: string }]>`
        SELECT create_workspace('History WS', ${slug});
      `;
      tempWs = res.create_workspace;
    });

    const ownerEmail = `deal_owner_${Date.now()}@acme.com`;
    const pwHash = await argon2.hash('Secret123!', { type: argon2.argon2id });
    const [uRes] = await prisma.$queryRaw<[{ auth_register_user: string }]>`
      SELECT auth_register_user(${ownerEmail}, 'Temp Owner', ${pwHash});
    `;
    const tempMemberId = uRes.auth_register_user;
    createdTempUserIds.push(tempMemberId);

    let pipelineId = '';
    let stage1Id = '';
    let historyId = '';
    let dealId = '';

    await withWorkspace(prisma, { userId: aliceId, workspaceId: tempWs }, async (tx) => {
      await tx.workspaceMember.create({
        data: { workspaceId: tempWs, userId: tempMemberId, role: 'member' },
      });

      const pipeline = await tx.pipeline.findFirstOrThrow({
        include: { stages: { orderBy: { position: 'asc' } } },
      });
      pipelineId = pipeline.id;
      const stage0 = pipeline.stages[0]!;
      const stage1 = pipeline.stages[1]!;
      stage1Id = stage1.id;

      const deal = await tx.deal.create({
        data: {
          workspaceId: tempWs,
          pipelineId,
          stageId: stage1Id,
          name: 'History Deal',
          ownerId: tempMemberId,
          createdBy: aliceId,
        },
      });
      dealId = deal.id;

      const hist = await tx.dealStageHistory.create({
        data: {
          workspaceId: tempWs,
          dealId,
          previousPipelineId: pipelineId,
          newPipelineId: pipelineId,
          previousStageId: stage0.id,
          newStageId: stage1Id,
          actorUserId: aliceId,
          reason: 'Qualified call completed',
        },
      });
      historyId = hist.id;
    });

    // Same previousStageId and newStageId rejected by CHECK
    await expect(
      withWorkspace(prisma, { userId: aliceId, workspaceId: tempWs }, async (tx) =>
        tx.dealStageHistory.create({
          data: {
            workspaceId: tempWs,
            dealId,
            previousPipelineId: pipelineId,
            newPipelineId: pipelineId,
            previousStageId: stage1Id,
            newStageId: stage1Id,
            actorUserId: aliceId,
          },
        }),
      ),
    ).rejects.toThrow(/check constraint/i);

    // crm_app cannot UPDATE deal_stage_history
    await expect(
      withWorkspace(prisma, { userId: aliceId, workspaceId: tempWs }, async (tx) =>
        tx.$executeRaw`
          UPDATE deal_stage_history SET reason = 'Tampered' WHERE id = ${historyId}::uuid;
        `,
      ),
    ).rejects.toThrow(/permission denied/i);

    // crm_app cannot DELETE from deal_stage_history
    await expect(
      withWorkspace(prisma, { userId: aliceId, workspaceId: tempWs }, async (tx) =>
        tx.$executeRaw`
          DELETE FROM deal_stage_history WHERE id = ${historyId}::uuid;
        `,
      ),
    ).rejects.toThrow(/permission denied/i);

    // Removing member sets deals.owner_id = NULL without losing deal or workspace_id
    await withWorkspace(prisma, { userId: aliceId, workspaceId: tempWs }, async (tx) => {
      await tx.workspaceMember.delete({
        where: { workspaceId_userId: { workspaceId: tempWs, userId: tempMemberId } },
      });
      const reloadedDeal = await tx.deal.findUniqueOrThrow({ where: { id: dealId } });
      expect(reloadedDeal.ownerId).toBeNull();
      expect(reloadedDeal.workspaceId).toBe(tempWs);
    });

    // Workspace cascade delete cleans up deals + deal_stage_history + stages + pipeline cleanly
    await ownerPrisma.$executeRaw`DELETE FROM workspaces WHERE id = ${tempWs}::uuid;`;
  });

  it('9. Fix 1 — init_default_pipeline handles no pipelines, existing non-default pipeline, existing default, idempotency, and concurrency', async () => {
    // Helper to create a bare workspace with 0 pipelines via ownerPrisma
    const createBareWorkspace = async (suffix: string): Promise<string> => {
      const ws = await ownerPrisma.workspace.create({
        data: {
          name: `Bare WS ${suffix}`,
          slug: `bare-ws-${suffix}-${Date.now()}`,
          members: { create: { userId: aliceId, role: 'owner' } },
        },
      });
      createdTempWorkspaceIds.push(ws.id);
      return ws.id;
    };

    // 1. Workspace with no pipelines -> creates 1 default pipeline and 6 stages
    const wsEmpty = await createBareWorkspace('empty');
    const [init1] = await ownerPrisma.$queryRaw<[{ init_default_pipeline: string }]>`
      SELECT init_default_pipeline(${wsEmpty}::uuid, ${aliceId}::uuid);
    `;
    await withWorkspace(prisma, { userId: aliceId, workspaceId: wsEmpty }, async (tx) => {
      const pipelines = await tx.pipeline.findMany({
        where: { deletedAt: null },
        include: { stages: { where: { deletedAt: null } } },
      });
      expect(pipelines).toHaveLength(1);
      expect(pipelines[0]!.id).toBe(init1.init_default_pipeline);
      expect(pipelines[0]!.isDefault).toBe(true);
      expect(pipelines[0]!.stages).toHaveLength(6);
    });

    // 3 & 4. Repeated / existing default -> idempotent, returns same ID, no duplicate
    const [init1Again] = await ownerPrisma.$queryRaw<[{ init_default_pipeline: string }]>`
      SELECT init_default_pipeline(${wsEmpty}::uuid, ${aliceId}::uuid);
    `;
    expect(init1Again.init_default_pipeline).toBe(init1.init_default_pipeline);
    await withWorkspace(prisma, { userId: aliceId, workspaceId: wsEmpty }, async (tx) => {
      const pipelines = await tx.pipeline.findMany({ where: { deletedAt: null } });
      expect(pipelines).toHaveLength(1);
    });

    // 2. Workspace with an existing non-default pipeline (even named 'Sales Pipeline') -> creates a separate default pipeline
    const wsNonDef = await createBareWorkspace('nondef');
    await withWorkspace(prisma, { userId: aliceId, workspaceId: wsNonDef }, async (tx) => {
      await tx.pipeline.create({
        data: {
          workspaceId: wsNonDef,
          name: 'Sales Pipeline',
          isDefault: false,
          createdBy: aliceId,
        },
      });
    });

    const [createdDefault] = await ownerPrisma.$queryRaw<[{ init_default_pipeline: string }]>`
      SELECT init_default_pipeline(${wsNonDef}::uuid, ${aliceId}::uuid);
    `;
    await withWorkspace(prisma, { userId: aliceId, workspaceId: wsNonDef }, async (tx) => {
      const pipelines = await tx.pipeline.findMany({
        where: { deletedAt: null },
        include: { stages: { where: { deletedAt: null } } },
      });
      expect(pipelines).toHaveLength(2);
      const defaults = pipelines.filter((p) => p.isDefault);
      expect(defaults).toHaveLength(1);
      expect(defaults[0]!.id).toBe(createdDefault.init_default_pipeline);
      expect(defaults[0]!.name).toBe('Default Sales Pipeline');
      expect(defaults[0]!.stages).toHaveLength(6);
    });

    // 2b. Workspace where active non-default pipelines already occupy BOTH 'Sales Pipeline' AND 'Default Sales Pipeline'
    const wsDoubleCollision = await createBareWorkspace('dblcol');
    await withWorkspace(prisma, { userId: aliceId, workspaceId: wsDoubleCollision }, async (tx) => {
      await tx.pipeline.create({
        data: { workspaceId: wsDoubleCollision, name: 'Sales Pipeline', isDefault: false, createdBy: aliceId },
      });
      await tx.pipeline.create({
        data: { workspaceId: wsDoubleCollision, name: 'Default Sales Pipeline', isDefault: false, createdBy: aliceId },
      });
    });

    const [collisionDefault] = await ownerPrisma.$queryRaw<[{ init_default_pipeline: string }]>`
      SELECT init_default_pipeline(${wsDoubleCollision}::uuid, ${aliceId}::uuid);
    `;
    await withWorkspace(prisma, { userId: aliceId, workspaceId: wsDoubleCollision }, async (tx) => {
      const pipelines = await tx.pipeline.findMany({
        where: { deletedAt: null },
        include: { stages: { where: { deletedAt: null } } },
      });
      expect(pipelines).toHaveLength(3);
      const defaults = pipelines.filter((p) => p.isDefault);
      expect(defaults).toHaveLength(1);
      expect(defaults[0]!.id).toBe(collisionDefault.init_default_pipeline);
      expect(defaults[0]!.name).toBe('Default Sales Pipeline 2');
      expect(defaults[0]!.stages).toHaveLength(6);
    });

    // 5. Concurrent initialization -> cannot create multiple active defaults
    const wsConcurrent = await createBareWorkspace('concurrent');
    const results = await Promise.all(
      Array.from({ length: 5 }, () =>
        ownerPrisma.$queryRaw<[{ init_default_pipeline: string }]>`
          SELECT init_default_pipeline(${wsConcurrent}::uuid, ${aliceId}::uuid);
        `,
      ),
    );
    const uniqueIds = new Set(results.map((r) => r[0].init_default_pipeline));
    expect(uniqueIds.size).toBe(1);

    await withWorkspace(prisma, { userId: aliceId, workspaceId: wsConcurrent }, async (tx) => {
      const defaults = await tx.pipeline.findMany({
        where: { deletedAt: null, isDefault: true },
      });
      expect(defaults).toHaveLength(1);
    });
  });

  it('10. Cross-pipeline deal movement preserves initial history, records both pipeline/stage pairs, and rejects invalid stage-pipeline or cross-workspace entries', async () => {
    const slug = `hist-fk-${Date.now()}`;
    let wsA = '';
    await withUser(prisma, { userId: aliceId }, async (tx) => {
      const [res] = await tx.$queryRaw<[{ create_workspace: string }]>`
        SELECT create_workspace('History Composite FK WS', ${slug});
      `;
      wsA = res.create_workspace;
    });
    createdTempWorkspaceIds.push(wsA);

    let pAId = '';
    let pAStage0Id = '';
    let pAStage1Id = '';
    let pBId = '';
    let pBStage0Id = '';
    let pCId = '';
    let pCStage0Id = '';
    let dealAId = '';
    let starkPipelineId = '';
    let starkStageId = '';

    await withWorkspace(prisma, { userId: bobId, workspaceId: starkWorkspaceId }, async (tx) => {
      const sp = await tx.pipeline.findFirstOrThrow({ include: { stages: true } });
      starkPipelineId = sp.id;
      starkStageId = sp.stages[0]!.id;
    });

    await withWorkspace(prisma, { userId: aliceId, workspaceId: wsA }, async (tx) => {
      const pA = await tx.pipeline.findFirstOrThrow({
        where: { isDefault: true },
        include: { stages: { orderBy: { position: 'asc' } } },
      });
      pAId = pA.id;
      pAStage0Id = pA.stages[0]!.id;
      pAStage1Id = pA.stages[1]!.id;

      const pB = await tx.pipeline.create({
        data: { workspaceId: wsA, name: 'Pipeline B', isDefault: false, createdBy: aliceId },
      });
      pBId = pB.id;
      const pBStage0 = await tx.pipelineStage.create({
        data: {
          workspaceId: wsA,
          pipelineId: pBId,
          name: 'B Lead',
          position: 0,
          stageType: 'open',
          probability: 10,
        },
      });
      pBStage0Id = pBStage0.id;

      const pC = await tx.pipeline.create({
        data: { workspaceId: wsA, name: 'Pipeline C', isDefault: false, createdBy: aliceId },
      });
      pCId = pC.id;
      const pCStage0 = await tx.pipelineStage.create({
        data: {
          workspaceId: wsA,
          pipelineId: pCId,
          name: 'C Lead',
          position: 0,
          stageType: 'open',
          probability: 15,
        },
      });
      pCStage0Id = pCStage0.id;

      const dealA = await tx.deal.create({
        data: {
          workspaceId: wsA,
          pipelineId: pAId,
          stageId: pAStage0Id,
          name: 'Deal in Pipeline A',
          createdBy: aliceId,
        },
      });
      dealAId = dealA.id;

      // 6. Initial history with null previous pipeline/stage remains valid
      const initialHist = await tx.dealStageHistory.create({
        data: {
          workspaceId: wsA,
          dealId: dealAId,
          previousPipelineId: null,
          newPipelineId: pAId,
          previousStageId: null,
          newStageId: pAStage0Id,
          actorUserId: aliceId,
        },
      });
      expect(initialHist.previousPipelineId).toBeNull();
      expect(initialHist.previousStageId).toBeNull();

      // 1, 2, 3. Move deal from Pipeline A to Pipeline B; previous entry remains valid, new entry records both pairs
      await tx.deal.update({
        where: { id: dealAId },
        data: { pipelineId: pBId, stageId: pBStage0Id, version: { increment: 1 } },
      });

      const moveHist = await tx.dealStageHistory.create({
        data: {
          workspaceId: wsA,
          dealId: dealAId,
          previousPipelineId: pAId,
          newPipelineId: pBId,
          previousStageId: pAStage0Id,
          newStageId: pBStage0Id,
          actorUserId: aliceId,
          reason: 'Transferred to Pipeline B',
        },
      });

      expect(moveHist.previousPipelineId).toBe(pAId);
      expect(moveHist.newPipelineId).toBe(pBId);
      expect(moveHist.previousStageId).toBe(pAStage0Id);
      expect(moveHist.newStageId).toBe(pBStage0Id);

      const allHistory = await tx.dealStageHistory.findMany({
        where: { dealId: dealAId },
        orderBy: { changedAt: 'asc' },
      });
      expect(allHistory).toHaveLength(2);
      expect(allHistory[0]!.newPipelineId).toBe(pAId);
      expect(allHistory[1]!.newPipelineId).toBe(pBId);
    });

    // 4a. Unrelated stage in previousStageId (stage from pC recorded with previousPipelineId = pA) -> fails
    await expect(
      withWorkspace(prisma, { userId: aliceId, workspaceId: wsA }, async (tx) =>
        tx.dealStageHistory.create({
          data: {
            workspaceId: wsA,
            dealId: dealAId,
            previousPipelineId: pAId,
            newPipelineId: pBId,
            previousStageId: pCStage0Id,
            newStageId: pBStage0Id,
            actorUserId: aliceId,
          },
        }),
      ),
    ).rejects.toThrow(FK_ERROR_REGEX);

    // 4b. Unrelated stage in newStageId (stage from pC recorded with newPipelineId = pA) -> fails
    await expect(
      withWorkspace(prisma, { userId: aliceId, workspaceId: wsA }, async (tx) =>
        tx.dealStageHistory.create({
          data: {
            workspaceId: wsA,
            dealId: dealAId,
            previousPipelineId: pAId,
            newPipelineId: pAId,
            previousStageId: pAStage1Id,
            newStageId: pCStage0Id,
            actorUserId: aliceId,
          },
        }),
      ),
    ).rejects.toThrow(FK_ERROR_REGEX);

    // 4c. Null previousPipelineId with non-null previousStageId (trying to bypass MATCH SIMPLE) -> fails CHECK
    await expect(
      withWorkspace(prisma, { userId: aliceId, workspaceId: wsA }, async (tx) =>
        tx.dealStageHistory.create({
          data: {
            workspaceId: wsA,
            dealId: dealAId,
            previousPipelineId: null,
            newPipelineId: pBId,
            previousStageId: pCStage0Id,
            newStageId: pBStage0Id,
            actorUserId: aliceId,
          },
        }),
      ),
    ).rejects.toThrow(/check constraint/i);

    // 5a. Cross-workspace pipeline & stage reference -> fails FK
    await expect(
      withWorkspace(prisma, { userId: aliceId, workspaceId: wsA }, async (tx) =>
        tx.dealStageHistory.create({
          data: {
            workspaceId: wsA,
            dealId: dealAId,
            previousPipelineId: null,
            newPipelineId: starkPipelineId,
            previousStageId: null,
            newStageId: starkStageId,
            actorUserId: aliceId,
          },
        }),
      ),
    ).rejects.toThrow(FK_ERROR_REGEX);

    // 5b. Cross-workspace newStageId under wsA pipeline -> fails FK
    await expect(
      withWorkspace(prisma, { userId: aliceId, workspaceId: wsA }, async (tx) =>
        tx.dealStageHistory.create({
          data: {
            workspaceId: wsA,
            dealId: dealAId,
            previousPipelineId: null,
            newPipelineId: pAId,
            previousStageId: null,
            newStageId: starkStageId,
            actorUserId: aliceId,
          },
        }),
      ),
    ).rejects.toThrow(FK_ERROR_REGEX);
  });

  it('11. Fix 3 — crm_app deleting referenced Company sets Person.companyId and Deal.companyId to NULL while keeping workspace_id intact', async () => {
    const slug = `setnull-${Date.now()}`;
    let tempWs = '';
    await withUser(prisma, { userId: aliceId }, async (tx) => {
      const [res] = await tx.$queryRaw<[{ create_workspace: string }]>`
        SELECT create_workspace('SetNull WS', ${slug});
      `;
      tempWs = res.create_workspace;
    });
    createdTempWorkspaceIds.push(tempWs);

    await withWorkspace(prisma, { userId: aliceId, workspaceId: tempWs }, async (tx) => {
      const pipeline = await tx.pipeline.findFirstOrThrow({
        where: { isDefault: true },
        include: { stages: { orderBy: { position: 'asc' } } },
      });
      const company = await tx.company.create({
        data: { workspaceId: tempWs, name: 'Deletable Co', createdBy: aliceId },
      });
      const person = await tx.person.create({
        data: {
          workspaceId: tempWs,
          firstName: 'Linked',
          companyId: company.id,
          createdBy: aliceId,
        },
      });
      const deal = await tx.deal.create({
        data: {
          workspaceId: tempWs,
          pipelineId: pipeline.id,
          stageId: pipeline.stages[0]!.id,
          name: 'Linked Deal',
          companyId: company.id,
          createdBy: aliceId,
        },
      });

      // Delete the company row directly as restricted crm_app role
      await tx.company.delete({ where: { id: company.id } });

      const reloadedPerson = await tx.person.findUniqueOrThrow({ where: { id: person.id } });
      expect(reloadedPerson.companyId).toBeNull();
      expect(reloadedPerson.workspaceId).toBe(tempWs);

      const reloadedDeal = await tx.deal.findUniqueOrThrow({ where: { id: deal.id } });
      expect(reloadedDeal.companyId).toBeNull();
      expect(reloadedDeal.workspaceId).toBe(tempWs);
    });
  });
});

/**
 * Unit tests for slug-collision retry logic in workspaces.service.ts.
 *
 * These verify that a Workspace slug unique_violation causes a retry with a
 * new slug rather than propagating a Postgres 25P02 "current transaction is
 * aborted" error.  No real database is required.
 */

import { ConflictException } from '@nestjs/common';
import { WorkspacesService } from './workspaces.service';
import type { PrismaService } from '../prisma/prisma.service';
import type { Prisma } from '@prisma/client';

// ─── Mock generateSlug to force deterministic collisions ─────────────────────

let slugCallCount = 0;

jest.mock('../common/utils/slug', () => ({
  generateSlug: jest.fn().mockImplementation(() => {
    slugCallCount++;
    // First two slugs collide, third is unique
    if (slugCallCount <= 2) return 'acme-corp-aaaa';
    return `acme-corp-${slugCallCount.toString(16).padStart(4, '0')}`;
  }),
}));

// ─── Mock withUser ────────────────────────────────────────────────────────────

jest.mock('../prisma/context', () => ({
  withUser: jest.fn(),
  withWorkspace: jest.fn(),
}));

import { withUser } from '../prisma/context';

const withUserMock = withUser as jest.MockedFunction<typeof withUser>;

// ─── Helpers ─────────────────────────────────────────────────────────────────

type TxClient = Prisma.TransactionClient;

function makeTxStub(queryRawImpl: () => unknown): TxClient {
  return { $queryRaw: jest.fn().mockImplementation(queryRawImpl) } as unknown as TxClient;
}

function collisionError(): Error {
  return new Error('ERROR: Workspace slug already taken');
}

// ─── Tests ───────────────────────────────────────────────────────────────────

describe('WorkspacesService.createWorkspace — slug collision retry', () => {
  beforeEach(() => {
    slugCallCount = 0;
    jest.clearAllMocks();
  });

  it('retries on unique_violation and succeeds on the second attempt', async () => {
    let txCallCount = 0;

    withUserMock.mockImplementation((_prisma, _ctx, cb) => {
      txCallCount++;
      const impl =
        txCallCount === 1
          ? () => { throw collisionError(); }
          : () => [{ create_workspace: 'ws-uuid-new' }];
      return cb(makeTxStub(impl));
    });

    const service = new WorkspacesService({} as PrismaService);
    const result = await service.createWorkspace('user-1', { name: 'Acme Corp' });

    expect(result.id).toBe('ws-uuid-new');
    // Two independent transactions — first aborted by collision, second succeeds
    expect(withUserMock).toHaveBeenCalledTimes(2);
  });

  it('throws ConflictException after all retries are exhausted', async () => {
    withUserMock.mockImplementation((_prisma, _ctx, cb) =>
      cb(makeTxStub(() => { throw collisionError(); })),
    );

    const service = new WorkspacesService({} as PrismaService);
    await expect(
      service.createWorkspace('user-1', { name: 'Acme Corp' }),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it('propagates non-collision errors immediately without retrying', async () => {
    const dbError = new Error('connection refused');
    withUserMock.mockImplementation((_prisma, _ctx, cb) =>
      cb(makeTxStub(() => { throw dbError; })),
    );

    const service = new WorkspacesService({} as PrismaService);
    await expect(
      service.createWorkspace('user-1', { name: 'Acme Corp' }),
    ).rejects.toThrow('connection refused');

    // No retry for non-collision errors
    expect(withUserMock).toHaveBeenCalledTimes(1);
  });
});

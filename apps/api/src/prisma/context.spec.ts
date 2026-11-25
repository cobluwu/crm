import { PrismaClient } from '@prisma/client';
import { withUser, withWorkspace } from './context';

describe('Prisma Context UUID Validation (context.ts)', () => {
  const validV1 = '6ba7b810-9dad-11d1-80b4-00c04fd430c8';
  const validV4 = '550e8400-e29b-41d4-a716-446655440000';
  const validV7 = '018f6e80-8b1e-7b2c-8a3d-4e5f6a7b8c9d';

  function createMockPrisma() {
    const tx = {
      $executeRaw: jest.fn().mockResolvedValue(1),
      $queryRaw: jest.fn().mockResolvedValue([{ is_workspace_member: true }]),
    };

    const prisma = {
      $transaction: jest.fn(async (cb: (client: typeof tx) => Promise<unknown>) =>
        cb(tx),
      ),
    } as unknown as PrismaClient;

    return { prisma, tx };
  }

  it('accepts UUIDv1, UUIDv4, and UUIDv7 (upper and lower) in withUser', async () => {
    const { prisma } = createMockPrisma();

    await expect(withUser(prisma, { userId: validV1 }, async () => 'ok')).resolves.toBe('ok');
    await expect(withUser(prisma, { userId: validV4 }, async () => 'ok')).resolves.toBe('ok');
    await expect(withUser(prisma, { userId: validV7 }, async () => 'ok')).resolves.toBe('ok');
    await expect(
      withUser(prisma, { userId: validV7.toUpperCase() }, async () => 'ok'),
    ).resolves.toBe('ok');
  });

  it('accepts UUIDv7 and UUIDv4 in withWorkspace', async () => {
    const { prisma } = createMockPrisma();

    await expect(
      withWorkspace(
        prisma,
        { userId: validV7, workspaceId: validV4 },
        async () => 'scoped',
      ),
    ).resolves.toBe('scoped');
  });

  it('rejects invalid UUID versions, bad variant bits, missing values, and malformed IDs', async () => {
    const { prisma } = createMockPrisma();

    await expect(
      withUser(prisma, { userId: '00000000-0000-0000-8000-000000000000' }, async () => 'no'),
    ).rejects.toThrow(/Invalid UUID provided for userId/);

    await expect(
      withUser(prisma, { userId: '550e8400-e29b-91d4-a716-446655440000' }, async () => 'no'),
    ).rejects.toThrow(/Invalid UUID provided for userId/);

    await expect(
      withWorkspace(
        prisma,
        { userId: validV4, workspaceId: '550e8400-e29b-71d4-c716-446655440000' },
        async () => 'no',
      ),
    ).rejects.toThrow(/Invalid UUID provided for workspaceId/);

    await expect(
      withWorkspace(prisma, { userId: validV4, workspaceId: '' }, async () => 'no'),
    ).rejects.toThrow(/Invalid UUID provided for workspaceId/);

    await expect(
      withWorkspace(prisma, { userId: validV4, workspaceId: 'bad-uuid' }, async () => 'no'),
    ).rejects.toThrow(/Invalid UUID provided for workspaceId/);
  });
});

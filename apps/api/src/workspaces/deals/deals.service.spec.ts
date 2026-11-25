import { ConflictException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { DealsService } from './deals.service';
import { PrismaService } from '../../prisma/prisma.service';

describe('DealsService INT4 position overflow guard', () => {
  it('throws ConflictException DEAL_POSITION_OVERFLOW when stage rebalance itself exceeds MAX_INT4', async () => {
    const service = new DealsService({} as PrismaService);

    // Simulate > 2,097,151 active deals at the end position so even a full 1024-step rebalance exceeds MAX_INT4
    const hugeFakeDeals = {
      length: 2_097_152,
      [2_097_151]: { id: '018f6e80-8b1e-7b2c-8a3d-4e5f6a7b8c9d', position: 2_147_483_600 },
    } as unknown as Array<{ id: string; position: number }>;

    const mockTx = {
      $queryRaw: jest.fn().mockResolvedValue(hugeFakeDeals),
      $executeRaw: jest.fn(),
    } as unknown as Prisma.TransactionClient;

    const allocate = (
      service as unknown as {
        allocateStagePosition: (
          tx: Prisma.TransactionClient,
          wsId: string,
          pId: string,
          sId: string,
        ) => Promise<number>;
      }
    ).allocateStagePosition;

    await expect(
      allocate.call(
        service,
        mockTx,
        '550e8400-e29b-41d4-a716-446655440000',
        '550e8400-e29b-41d4-a716-446655440001',
        '550e8400-e29b-41d4-a716-446655440002',
      ),
    ).rejects.toThrow(ConflictException);

    expect(mockTx.$executeRaw).not.toHaveBeenCalled();
  });
});

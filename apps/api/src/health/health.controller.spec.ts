import { Test, TestingModule } from '@nestjs/testing';
import type { Response } from 'express';
import { HealthController } from './health.controller';
import { HealthService } from './health.service';
import type { HealthResponse } from '@crm/shared';

describe('HealthController', () => {
  let controller: HealthController;
  let service: HealthService;

  const createMockRes = (): Response => {
    const res = {
      status: jest.fn().mockReturnThis(),
      json: jest.fn().mockReturnThis(),
    } as unknown as Response;
    return res;
  };

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      controllers: [HealthController],
      providers: [
        {
          provide: HealthService,
          useValue: { check: jest.fn() },
        },
      ],
    }).compile();

    controller = module.get<HealthController>(HealthController);
    service = module.get<HealthService>(HealthService);
  });

  it('returns 200 when all services are healthy', async () => {
    const health: HealthResponse = {
      status: 'ok',
      database: 'connected',
      redis: 'connected',
      timestamp: new Date().toISOString(),
    };
    jest.spyOn(service, 'check').mockResolvedValue(health);

    const res = createMockRes();
    await controller.check(res);

    expect(res.status).toHaveBeenCalledWith(200);
    expect(res.json).toHaveBeenCalledWith(health);
  });

  it('returns 503 when a service is degraded', async () => {
    const health: HealthResponse = {
      status: 'degraded',
      database: 'connected',
      redis: 'disconnected',
      timestamp: new Date().toISOString(),
    };
    jest.spyOn(service, 'check').mockResolvedValue(health);

    const res = createMockRes();
    await controller.check(res);

    expect(res.status).toHaveBeenCalledWith(503);
    expect(res.json).toHaveBeenCalledWith(health);
  });
});

import { describe, it, expect } from 'vitest';
import { healthResponseSchema } from './health';

describe('healthResponseSchema', () => {
  it('parses a valid healthy response', () => {
    const result = healthResponseSchema.parse({
      status: 'ok',
      database: 'connected',
      redis: 'connected',
      timestamp: new Date().toISOString(),
    });
    expect(result.status).toBe('ok');
    expect(result.database).toBe('connected');
    expect(result.redis).toBe('connected');
  });

  it('parses a degraded response', () => {
    const result = healthResponseSchema.parse({
      status: 'degraded',
      database: 'connected',
      redis: 'disconnected',
      timestamp: new Date().toISOString(),
    });
    expect(result.status).toBe('degraded');
    expect(result.redis).toBe('disconnected');
  });

  it('rejects invalid status', () => {
    expect(() =>
      healthResponseSchema.parse({
        status: 'unknown',
        database: 'connected',
        redis: 'connected',
        timestamp: new Date().toISOString(),
      }),
    ).toThrow();
  });

  it('rejects missing fields', () => {
    expect(() => healthResponseSchema.parse({})).toThrow();
  });
});

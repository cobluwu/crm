import { describe, it, expect } from 'vitest';
import { dashboardSummaryQuerySchema } from './dashboard';

describe('dashboardSummaryQuerySchema', () => {
  it('accepts empty query (defaults to current UTC month in service)', () => {
    const parsed = dashboardSummaryQuerySchema.safeParse({});
    expect(parsed.success).toBe(true);
  });

  it('accepts valid pipeline_id and custom UTC date range', () => {
    const parsed = dashboardSummaryQuerySchema.safeParse({
      pipeline_id: '11111111-1111-4111-8111-111111111111',
      close_from: '2026-11-01',
      close_to: '2026-11-30',
    });
    expect(parsed.success).toBe(true);
  });

  it('rejects malformed calendar dates (e.g. Feb 30 or non-ISO format)', () => {
    expect(
      dashboardSummaryQuerySchema.safeParse({
        close_from: '2026-02-30',
        close_to: '2026-03-01',
      }).success,
    ).toBe(false);

    expect(
      dashboardSummaryQuerySchema.safeParse({
        close_from: '2026/11/01',
        close_to: '2026-11-30',
      }).success,
    ).toBe(false);
  });

  it('rejects partial date range and inverted date range', () => {
    expect(
      dashboardSummaryQuerySchema.safeParse({
        close_from: '2026-11-01',
      }).success,
    ).toBe(false);

    expect(
      dashboardSummaryQuerySchema.safeParse({
        close_from: '2026-11-15',
        close_to: '2026-11-01',
      }).success,
    ).toBe(false);
  });

  it('rejects invalid pipeline_id and unknown query keys', () => {
    expect(
      dashboardSummaryQuerySchema.safeParse({
        pipeline_id: 'not-a-uuid',
      }).success,
    ).toBe(false);

    expect(
      dashboardSummaryQuerySchema.safeParse({
        extra: 'bad',
      }).success,
    ).toBe(false);
  });
});

import { describe, it, expect } from 'vitest';
import {
  createPipelineSchema,
  updatePipelineSchema,
  createPipelineStageSchema,
  updatePipelineStageSchema,
  reorderPipelineStagesSchema,
  setDefaultPipelineSchema,
  deletePipelineSchema,
  deletePipelineStageSchema,
  createDealSchema,
  updateDealSchema,
  moveDealSchema,
  deleteDealSchema,
  bulkDeleteDealsSchema,
  listDealsQuerySchema,
  addDealPersonSchema,
  updateDealPersonSchema,
  normalizeMonetaryAmount,
  formatMonetaryAmountFromDecimal,
  getCurrencyDecimals,
  isoCurrencySchema,
  canonicalUuidSchema,
} from '../index';

describe('Milestone 2 Phase 2A Shared Schemas', () => {
  const validV4 = '550e8400-e29b-41d4-a716-446655440000';
  const validV7 = '018f6e80-8b1e-7b2c-8a3d-4e5f6a7b8c9d';
  const sampleTimestamp = '2026-11-25T02:00:00.000Z';

  describe('Canonical UUID Schema', () => {
    it('accepts UUIDv4 and UUIDv7 and rejects version 0/9 and invalid variants', () => {
      expect(canonicalUuidSchema.safeParse(validV4).success).toBe(true);
      expect(canonicalUuidSchema.safeParse(validV7).success).toBe(true);
      expect(
        canonicalUuidSchema.safeParse('00000000-0000-0000-8000-000000000000').success,
      ).toBe(false);
      expect(
        canonicalUuidSchema.safeParse('550e8400-e29b-91d4-a716-446655440000').success,
      ).toBe(false);
      expect(
        canonicalUuidSchema.safeParse('550e8400-e29b-41d4-4716-446655440000').success,
      ).toBe(false);
    });
  });

  describe('Currency & Financial Precision', () => {
    it('returns correct ISO 4217 decimal scales for 0, 2, and 3 decimal currencies', () => {
      expect(getCurrencyDecimals('JPY')).toBe(0);
      expect(getCurrencyDecimals('KRW')).toBe(0);
      expect(getCurrencyDecimals('USD')).toBe(2);
      expect(getCurrencyDecimals('EUR')).toBe(2);
      expect(getCurrencyDecimals('KWD')).toBe(3);
      expect(getCurrencyDecimals('BHD')).toBe(3);
    });

    it('normalizes valid amounts and rejects excess decimal precision or malformed amounts', () => {
      expect(normalizeMonetaryAmount('12500.5', 'USD')).toEqual({
        ok: true,
        value: '12500.50',
      });
      expect(normalizeMonetaryAmount(1000, 'JPY')).toEqual({
        ok: true,
        value: '1000',
      });
      expect(normalizeMonetaryAmount('45.125', 'KWD')).toEqual({
        ok: true,
        value: '45.125',
      });
      expect(normalizeMonetaryAmount('45.100', 'USD')).toEqual({
        ok: true,
        value: '45.10',
      });

      // Excess precision rejected
      expect(normalizeMonetaryAmount('100.5', 'JPY').ok).toBe(false);
      expect(normalizeMonetaryAmount('10.123', 'USD').ok).toBe(false);
      expect(normalizeMonetaryAmount('10.1234', 'KWD').ok).toBe(false);

      // Negative, NaN, scientific notation, and malformed strings rejected
      expect(normalizeMonetaryAmount(-10, 'USD').ok).toBe(false);
      expect(normalizeMonetaryAmount(Number.NaN, 'USD').ok).toBe(false);
      expect(normalizeMonetaryAmount(1e25, 'USD').ok).toBe(false);
      expect(normalizeMonetaryAmount('12.34.56', 'USD').ok).toBe(false);
      expect(normalizeMonetaryAmount('abc', 'USD').ok).toBe(false);
    });

    it('validates uppercase ISO 4217 currency codes and rejects unknown 3-letter codes', () => {
      expect(isoCurrencySchema.parse('usd')).toBe('USD');
      expect(isoCurrencySchema.parse('jpy')).toBe('JPY');
      expect(isoCurrencySchema.parse('kwd')).toBe('KWD');
      expect(isoCurrencySchema.safeParse('US').success).toBe(false);
      expect(isoCurrencySchema.safeParse('US1').success).toBe(false);
      expect(isoCurrencySchema.safeParse('ZZZ').success).toBe(false);
      expect(isoCurrencySchema.safeParse('ABC').success).toBe(false);
    });
  });

  describe('Pipeline & Stage Schemas', () => {
    it('enforces stage probability bounds and won/lost locks', () => {
      expect(
        createPipelineStageSchema.parse({ name: 'Won', stage_type: 'won' }).probability,
      ).toBe(100);
      expect(
        createPipelineStageSchema.parse({ name: 'Lost', stage_type: 'lost' }).probability,
      ).toBe(0);
      expect(
        createPipelineStageSchema.parse({
          name: 'Proposal',
          stage_type: 'open',
          probability: 50,
        }).probability,
      ).toBe(50);

      // Invalid probabilities
      expect(
        createPipelineStageSchema.safeParse({
          name: 'Won',
          stage_type: 'won',
          probability: 90,
        }).success,
      ).toBe(false);
      expect(
        createPipelineStageSchema.safeParse({
          name: 'Lost',
          stage_type: 'lost',
          probability: 10,
        }).success,
      ).toBe(false);
      expect(
        updatePipelineStageSchema.safeParse({
          probability: 101,
          expected_updated_at: sampleTimestamp,
        }).success,
      ).toBe(false);
      expect(
        updatePipelineStageSchema.safeParse({
          probability: -1,
          expected_updated_at: sampleTimestamp,
        }).success,
      ).toBe(false);
    });

    it('rejects server-controlled fields on pipeline creation', () => {
      expect(
        createPipelineSchema.safeParse({
          name: 'Enterprise',
          workspace_id: validV4,
        }).success,
      ).toBe(false);
    });

    it('rejects duplicate case-insensitive stage names on pipeline creation and duplicate stage IDs on reorder', () => {
      expect(
        createPipelineSchema.safeParse({
          name: 'Duplicate Stage Pipeline',
          stages: [
            { name: 'Lead', stage_type: 'open', probability: 10 },
            { name: ' lead ', stage_type: 'open', probability: 20 },
          ],
        }).success,
      ).toBe(false);

      expect(
        reorderPipelineStagesSchema.safeParse({
          ids: [validV4, validV4],
          expected_updated_at: sampleTimestamp,
        }).success,
      ).toBe(false);

      expect(setDefaultPipelineSchema.safeParse({}).success).toBe(true);
      expect(deletePipelineSchema.safeParse({}).success).toBe(true);
      expect(deletePipelineStageSchema.safeParse({}).success).toBe(true);
    });

    it('requires expected_updated_at on pipeline update, stage update, and stage reorder while supporting ISO offsets', () => {
      expect(updatePipelineSchema.safeParse({ name: 'New Name' }).success).toBe(false);
      expect(updatePipelineStageSchema.safeParse({ name: 'Stage' }).success).toBe(false);
      expect(reorderPipelineStagesSchema.safeParse({ ids: [validV4] }).success).toBe(false);

      expect(
        updatePipelineSchema.safeParse({
          name: 'New Name',
          expected_updated_at: '2026-11-25T07:30:00.123+05:30',
        }).success,
      ).toBe(true);
      expect(
        updatePipelineStageSchema.safeParse({
          name: 'Stage',
          expected_updated_at: '2026-11-25T02:00:00Z',
        }).success,
      ).toBe(true);
      expect(
        deletePipelineStageSchema.safeParse({
          reassign_to_stage_id: validV4,
          expected_updated_at: '2026-11-25T02:00:00+00:00',
        }).success,
      ).toBe(true);
      expect(
        updatePipelineSchema.safeParse({
          name: 'New Name',
          expected_updated_at: 'not-a-timestamp',
        }).success,
      ).toBe(false);
    });
  });

  describe('Deal & Association Schemas', () => {
    it('validates deal creation including currency precision, UUIDs, and strict payload rules', () => {
      const valid = createDealSchema.safeParse({
        name: 'Enterprise License',
        pipeline_id: validV4,
        stage_id: validV7,
        amount: '50000.25',
        currency: 'USD',
        expected_close_date: '2026-12-31',
        company_id: validV4,
        owner_id: validV7,
        person_ids: [validV4, validV7],
        primary_person_id: validV7,
      });
      expect(valid.success).toBe(true);

      // Invalid JPY decimal precision
      expect(
        createDealSchema.safeParse({
          name: 'Tokyo Deal',
          amount: '1000.5',
          currency: 'JPY',
        }).success,
      ).toBe(false);

      // Rejects invalid calendar date (Feb 30)
      expect(
        createDealSchema.safeParse({
          name: 'Bad Date Deal',
          expected_close_date: '2026-02-30',
        }).success,
      ).toBe(false);

      // Rejects stage_id without pipeline_id
      expect(
        createDealSchema.safeParse({
          name: 'Orphan Stage Deal',
          stage_id: validV4,
        }).success,
      ).toBe(false);

      // Rejects primary_person_id not in person_ids
      expect(
        createDealSchema.safeParse({
          name: 'Bad Primary Contact',
          person_ids: [validV4],
          primary_person_id: validV7,
        }).success,
      ).toBe(false);

      // Rejects server-controlled fields (workspace_id, created_by, deleted_at, version)
      expect(
        createDealSchema.safeParse({
          name: 'Spoofed',
          workspace_id: validV4,
        }).success,
      ).toBe(false);
      expect(
        updateDealSchema.safeParse({
          closed_at: new Date().toISOString(),
          expected_version: 1,
        }).success,
      ).toBe(false);

      // expected_version is mandatory on updateDealSchema and deleteDealSchema
      expect(
        updateDealSchema.safeParse({ name: 'Missing Version' }).success,
      ).toBe(false);
      expect(
        updateDealSchema.safeParse({
          name: 'With Version',
          expected_version: 1,
        }).success,
      ).toBe(true);
      expect(
        updateDealSchema.safeParse({
          amount: '10.1234',
          expected_version: 1,
        }).success,
      ).toBe(true);

      expect(deleteDealSchema.safeParse({}).success).toBe(false);
      expect(
        deleteDealSchema.safeParse({ expected_version: 2 }).success,
      ).toBe(true);

      // 4-decimal ISO 4217 currency (CLF)
      expect(getCurrencyDecimals('CLF')).toBe(4);
      expect(normalizeMonetaryAmount('10.1234', 'CLF')).toEqual({
        ok: true,
        value: '10.1234',
      });
      expect(normalizeMonetaryAmount('10.12345', 'CLF').ok).toBe(false);
      expect(formatMonetaryAmountFromDecimal('10.5000', 'CLF')).toBe('10.5000');
    });

    it('validates moveDealSchema, association schemas, list query, delete, and decimal formatting', () => {
      expect(
        moveDealSchema.safeParse({
          to_stage_id: validV7,
          expected_version: 1,
        }).success,
      ).toBe(true);

      expect(
        moveDealSchema.safeParse({
          to_stage_id: validV7,
          expected_version: 0,
        }).success,
      ).toBe(false);

      expect(
        addDealPersonSchema.safeParse({
          person_id: validV4,
          is_primary: true,
          role: 'Decision Maker',
        }).success,
      ).toBe(true);

      expect(
        updateDealPersonSchema.safeParse({
          is_primary: false,
          role: null,
        }).success,
      ).toBe(true);

      expect(
        deleteDealSchema.safeParse({ expected_version: 2 }).success,
      ).toBe(true);
      expect(
        bulkDeleteDealsSchema.safeParse({ ids: [validV4, validV7] }).success,
      ).toBe(true);

      expect(
        createDealSchema.safeParse({
          name: 'Orphan Primary',
          primary_person_id: validV4,
        }).success,
      ).toBe(false);

      expect(
        listDealsQuerySchema.safeParse({
          pipeline_id: validV4,
          stage_id: validV7,
          expected_close_from: '2026-01-01',
          expected_close_to: '2026-12-31',
          sort_by: 'amount',
          sort_order: 'desc',
        }).success,
      ).toBe(true);

      expect(
        listDealsQuerySchema.safeParse({ sort_by: 'hacked_col' }).success,
      ).toBe(false);
      expect(
        listDealsQuerySchema.safeParse({
          expected_close_from: '2026-12-31',
          expected_close_to: '2026-01-01',
        }).success,
      ).toBe(false);

      expect(formatMonetaryAmountFromDecimal('50000.2500', 'USD')).toBe('50000.25');
      expect(formatMonetaryAmountFromDecimal('500000.0000', 'JPY')).toBe('500000');
      expect(formatMonetaryAmountFromDecimal('45.1250', 'KWD')).toBe('45.125');
      expect(formatMonetaryAmountFromDecimal(null, 'USD')).toBeNull();
    });
  });
});

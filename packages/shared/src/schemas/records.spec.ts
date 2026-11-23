import { describe, it, expect } from 'vitest';
import {
  createCompanySchema,
  createPersonSchema,
  createFieldDefinitionSchema,
  listQuerySchema,
  bulkDeleteSchema,
  currencyValueSchema,
} from '../index';

describe('Shared Record Schemas', () => {
  describe('createFieldDefinitionSchema', () => {
    it('validates proper key regex', () => {
      expect(
        createFieldDefinitionSchema.safeParse({
          object: 'person',
          key: 'deal_score',
          label: 'Deal Score',
          type: 'number',
        }).success,
      ).toBe(true);

      // Rejects uppercase
      expect(
        createFieldDefinitionSchema.safeParse({
          object: 'person',
          key: 'DealScore',
          label: 'Deal Score',
          type: 'number',
        }).success,
      ).toBe(false);

      // Rejects hyphen
      expect(
        createFieldDefinitionSchema.safeParse({
          object: 'person',
          key: 'deal-score',
          label: 'Deal Score',
          type: 'number',
        }).success,
      ).toBe(false);

      // Rejects single letter
      expect(
        createFieldDefinitionSchema.safeParse({
          object: 'person',
          key: 'a',
          label: 'A',
          type: 'text',
        }).success,
      ).toBe(false);
    });

    it('requires non-empty options for select and multi_select', () => {
      expect(
        createFieldDefinitionSchema.safeParse({
          object: 'company',
          key: 'plan_tier',
          label: 'Plan Tier',
          type: 'select',
        }).success,
      ).toBe(false);

      expect(
        createFieldDefinitionSchema.safeParse({
          object: 'company',
          key: 'plan_tier',
          label: 'Plan Tier',
          type: 'select',
          options: ['Free', 'Pro'],
        }).success,
      ).toBe(true);
    });
  });

  describe('createCompanySchema & createPersonSchema', () => {
    it('validates company fields', () => {
      expect(
        createCompanySchema.safeParse({
          name: 'Acme Corp',
          domain: 'ACME.COM',
        }).success,
      ).toBe(true);

      expect(
        createCompanySchema.safeParse({
          name: '',
        }).success,
      ).toBe(false);
    });

    it('validates person email format', () => {
      expect(
        createPersonSchema.safeParse({
          first_name: 'Jane',
          email: 'jane@acme.com',
        }).success,
      ).toBe(true);

      expect(
        createPersonSchema.safeParse({
          first_name: 'Jane',
          email: 'not-an-email',
        }).success,
      ).toBe(false);
    });
  });

  describe('bulkDeleteSchema', () => {
    it('enforces 1 to 100 UUIDs', () => {
      expect(bulkDeleteSchema.safeParse({ ids: [] }).success).toBe(false);
      expect(
        bulkDeleteSchema.safeParse({
          ids: ['11111111-2222-3333-4444-555555555555'],
        }).success,
      ).toBe(true);
      expect(
        bulkDeleteSchema.safeParse({
          ids: Array(101).fill('11111111-2222-3333-4444-555555555555'),
        }).success,
      ).toBe(false);
    });
  });

  describe('currencyValueSchema', () => {
    it('requires finite amount and 3 uppercase ASCII letters', () => {
      expect(currencyValueSchema.safeParse({ amount: 99.5, currency: 'USD' }).success).toBe(true);
      expect(currencyValueSchema.safeParse({ amount: NaN, currency: 'USD' }).success).toBe(false);
      expect(currencyValueSchema.safeParse({ amount: 100, currency: 'usd' }).success).toBe(false);
      expect(currencyValueSchema.safeParse({ amount: 100, currency: 'US' }).success).toBe(false);
    });
  });

  describe('listQuerySchema', () => {
    it('clamps limit to 100 and parses numeric coerces', () => {
      const parsed = listQuerySchema.parse({
        limit: '50',
        offset: '10',
        sort_by: 'name',
        sort_order: 'asc',
      });
      expect(parsed.limit).toBe(50);
      expect(parsed.offset).toBe(10);
      expect(parsed.sort_by).toBe('name');
      expect(parsed.sort_order).toBe('asc');

      expect(listQuerySchema.safeParse({ limit: 101 }).success).toBe(false);
    });
  });
});

import { describe, expect, it } from 'vitest';
import {
  createSavedViewSchema,
  deleteSavedViewSchema,
  listSavedViewsQuerySchema,
  parseSavedViewConfigForObject,
  SAVED_VIEW_MAX_FILTERS,
  updateSavedViewSchema,
} from '../index';

const UUID_A = '11111111-1111-4111-8111-111111111111';

describe('Phase 2H.1 shared schemas (saved views)', () => {
  it('accepts valid configurations for person, company, and deal', () => {
    expect(
      createSavedViewSchema.safeParse({
        object_type: 'person',
        name: 'VIP Contacts',
        visibility: 'personal',
        config: {
          v: 1,
          search: 'alice',
          sort_by: 'first_name',
          sort_order: 'asc',
          filters: [
            { field: 'email', op: 'contains', value: '@acme.com' },
            { field: 'lead_score', op: 'gt', value: 80 },
          ],
          column_visibility: { phone: false, cf_lead_score: true },
        },
      }).success,
    ).toBe(true);

    expect(
      createSavedViewSchema.safeParse({
        object_type: 'company',
        name: 'Enterprise SaaS',
        visibility: 'workspace',
        config: {
          v: 1,
          sort_by: 'employees',
          sort_order: 'desc',
          filters: [
            { field: 'employees', op: 'gt', value: 500 },
            { field: 'industry', op: 'in', value: ['SaaS', 'Fintech'] },
          ],
        },
      }).success,
    ).toBe(true);

    expect(
      createSavedViewSchema.safeParse({
        object_type: 'deal',
        name: 'Q4 Closing',
        visibility: 'workspace',
        config: {
          v: 1,
          view_mode: 'table',
          pipeline_id: UUID_A,
          sort_by: 'expected_close_date',
          sort_order: 'asc',
          filters: [
            { field: 'amount', op: 'gt', value: '10000.00' },
            { field: 'expected_close_date', op: 'lt', value: '2026-12-31' },
            { field: 'owner_id', op: 'eq', value: UUID_A },
          ],
          column_visibility: { lossReason: false },
        },
      }).success,
    ).toBe(true);
  });

  it('rejects unknown properties at top-level, config, and filter item', () => {
    expect(
      createSavedViewSchema.safeParse({
        object_type: 'person',
        name: 'Default View',
        is_default: true,
        config: { v: 1 },
      }).success,
    ).toBe(false);

    expect(
      createSavedViewSchema.safeParse({
        object_type: 'person',
        name: 'Extra Config Key',
        config: { v: 1, view_mode: 'board' },
      }).success,
    ).toBe(false);

    expect(
      createSavedViewSchema.safeParse({
        object_type: 'deal',
        name: 'Extra Filter Key',
        config: {
          v: 1,
          filters: [{ field: 'name', op: 'contains', value: 'Acme', extra: 1 }],
        },
      }).success,
    ).toBe(false);
  });

  it('rejects unsupported operators and invalid value types', () => {
    // contains is not valid for uuid
    expect(
      parseSavedViewConfigForObject('deal', {
        v: 1,
        filters: [{ field: 'owner_id', op: 'contains', value: UUID_A }],
      }).success,
    ).toBe(false);

    // invalid UUID for owner_id
    expect(
      parseSavedViewConfigForObject('deal', {
        v: 1,
        filters: [{ field: 'owner_id', op: 'eq', value: 'not-a-uuid' }],
      }).success,
    ).toBe(false);

    // non-numeric value for employees
    expect(
      parseSavedViewConfigForObject('company', {
        v: 1,
        filters: [{ field: 'employees', op: 'gt', value: 'abc' }],
      }).success,
    ).toBe(false);

    // invalid decimal for deal amount
    expect(
      parseSavedViewConfigForObject('deal', {
        v: 1,
        filters: [{ field: 'amount', op: 'eq', value: '1e5' }],
      }).success,
    ).toBe(false);

    // unsupported operator
    expect(
      parseSavedViewConfigForObject('person', {
        v: 1,
        filters: [{ field: 'email', op: 'regex', value: '.*' }],
      }).success,
    ).toBe(false);
  });

  it('rejects more than 25 filters', () => {
    const tooManyFilters = Array.from({ length: SAVED_VIEW_MAX_FILTERS + 1 }, () => ({
      field: 'email',
      op: 'is_not_empty' as const,
    }));
    expect(
      parseSavedViewConfigForObject('person', {
        v: 1,
        filters: tooManyFilters,
      }).success,
    ).toBe(false);
  });

  it('rejects unsupported sort fields and deal custom fields', () => {
    expect(
      parseSavedViewConfigForObject('person', {
        v: 1,
        sort_by: 'INVALID-FIELD!',
      }).success,
    ).toBe(false);

    // Deal custom fields are out of scope in 2H
    expect(
      parseSavedViewConfigForObject('deal', {
        v: 1,
        sort_by: 'custom_deal_score',
      }).success,
    ).toBe(false);

    expect(
      parseSavedViewConfigForObject('deal', {
        v: 1,
        filters: [{ field: 'custom_deal_score', op: 'eq', value: '10' }],
      }).success,
    ).toBe(false);
  });

  it('validates update, delete, and list query schemas', () => {
    expect(
      updateSavedViewSchema.safeParse({ name: 'Renamed', expected_version: 1 }).success,
    ).toBe(true);
    expect(
      updateSavedViewSchema.safeParse({ name: 'Renamed', expected_version: 0 }).success,
    ).toBe(false);
    expect(deleteSavedViewSchema.safeParse({ expected_version: 1 }).success).toBe(true);
    expect(deleteSavedViewSchema.safeParse({}).success).toBe(false);
    expect(listSavedViewsQuerySchema.safeParse({ object_type: 'deal' }).success).toBe(true);
    expect(listSavedViewsQuerySchema.safeParse({ object_type: 'task' }).success).toBe(false);
  });
});

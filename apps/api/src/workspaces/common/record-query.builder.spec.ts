import { BadRequestException } from '@nestjs/common';
import { buildRecordQueries } from './record-query.builder';

describe('record-query.builder UUID validation', () => {
  const workspaceId = '550e8400-e29b-41d4-a716-446655440000';
  const validV1 = '6ba7b810-9dad-11d1-80b4-00c04fd430c8';
  const validV4 = '550e8400-e29b-41d4-a716-446655440001';
  const validV7 = '018f6e80-8b1e-7b2c-8a3d-4e5f6a7b8c9d';

  const baseOptions = {
    objectType: 'person' as const,
    workspaceId,
    limit: 25,
    offset: 0,
    sortBy: 'created_at',
    sortOrder: 'desc' as const,
    activeDefinitions: [],
  };

  it('builds parameterized queries for valid UUIDv1, UUIDv4, and UUIDv7 (upper/lower) on eq, neq, and in', () => {
    const eqQuery = buildRecordQueries({
      ...baseOptions,
      filters: [{ field: 'id', op: 'eq', value: validV7 }],
    });
    expect(eqQuery.itemsQuery.values).toContain(validV7);

    const neqQuery = buildRecordQueries({
      ...baseOptions,
      filters: [{ field: 'company_id', op: 'neq', value: validV1.toUpperCase() }],
    });
    expect(neqQuery.itemsQuery.values).toContain(validV1.toUpperCase());

    const inQuery = buildRecordQueries({
      ...baseOptions,
      filters: [
        {
          field: 'company_id',
          op: 'in',
          value: [validV4, validV7, validV1.toUpperCase()],
        },
      ],
    });
    expect(inQuery.itemsQuery.values).toContainEqual([
      validV4,
      validV7,
      validV1.toUpperCase(),
    ]);
  });

  it('rejects invalid UUID versions, bad variant bits, missing values, and malformed UUIDs with BadRequestException', () => {
    const invalidInputs: unknown[] = [
      '00000000-0000-0000-8000-000000000000', // version 0
      '550e8400-e29b-91d4-a716-446655440000', // version 9
      '550e8400-e29b-f1d4-a716-446655440000', // version f
      '550e8400-e29b-71d4-c716-446655440000', // invalid variant
      '550e8400-e29b-41d4-4716-446655440000', // invalid variant
      '',
      null,
      undefined,
      'not-a-uuid',
      12345,
    ];

    for (const badValue of invalidInputs) {
      expect(() =>
        buildRecordQueries({
          ...baseOptions,
          filters: [{ field: 'company_id', op: 'eq', value: badValue }],
        }),
      ).toThrow(BadRequestException);

      expect(() =>
        buildRecordQueries({
          ...baseOptions,
          filters: [{ field: 'id', op: 'in', value: [validV4, badValue] }],
        }),
      ).toThrow(BadRequestException);
    }
  });

  it('builds whitelisted deal queries cleanly and rejects non-whitelisted sort/filter fields', () => {
    const dealQuery = buildRecordQueries({
      objectType: 'deal',
      workspaceId,
      limit: 10,
      offset: 0,
      search: 'enterprise',
      sortBy: 'amount',
      sortOrder: 'desc',
      filters: [
        { field: 'pipeline_id', op: 'eq', value: validV7 },
        { field: 'expected_close_date', op: 'gte', value: '2026-01-01' },
        { field: 'amount', op: 'gt', value: '1000.50' },
      ],
      activeDefinitions: [],
    });
    expect(dealQuery.itemsQuery.values).toContain(validV7);
    expect(dealQuery.itemsQuery.values).toContain('2026-01-01');
    expect(dealQuery.itemsQuery.values).toContain('1000.50');

    expect(() =>
      buildRecordQueries({
        objectType: 'deal',
        workspaceId,
        limit: 10,
        offset: 0,
        sortBy: 'id; DROP TABLE deals; --',
        sortOrder: 'asc',
        activeDefinitions: [],
      }),
    ).toThrow(BadRequestException);

    expect(() =>
      buildRecordQueries({
        objectType: 'deal',
        workspaceId,
        limit: 10,
        offset: 0,
        sortBy: 'created_at',
        sortOrder: 'asc',
        filters: [{ field: 'expected_close_date', op: 'gte', value: '2026-02-30' }],
        activeDefinitions: [],
      }),
    ).toThrow(BadRequestException);

    // Rejects 'contains' on non-string core fields (decimal, number, date_only, date, uuid)
    for (const nonTextField of [
      'amount',
      'position',
      'expected_close_date',
      'created_at',
      'id',
    ]) {
      expect(() =>
        buildRecordQueries({
          objectType: 'deal',
          workspaceId,
          limit: 10,
          offset: 0,
          sortBy: 'created_at',
          sortOrder: 'asc',
          filters: [{ field: nonTextField, op: 'contains', value: '2026' }],
          activeDefinitions: [],
        }),
      ).toThrow(BadRequestException);
    }

    // Allows 'contains' on string core fields (name, currency)
    expect(() =>
      buildRecordQueries({
        objectType: 'deal',
        workspaceId,
        limit: 10,
        offset: 0,
        sortBy: 'created_at',
        sortOrder: 'asc',
        filters: [
          { field: 'name', op: 'contains', value: 'Acme' },
          { field: 'currency', op: 'contains', value: 'US' },
        ],
        activeDefinitions: [],
      }),
    ).not.toThrow();

    // Rejects impossible calendar rollover dates on timestamp fields while allowing valid timezone offsets
    for (const badTs of [
      '2026-02-30',
      '2026-02-30T10:00:00Z',
      '2025-02-29T00:00:00+05:30',
      '2026-04-31T12:00:00Z',
    ]) {
      expect(() =>
        buildRecordQueries({
          objectType: 'deal',
          workspaceId,
          limit: 10,
          offset: 0,
          sortBy: 'created_at',
          sortOrder: 'asc',
          filters: [{ field: 'created_at', op: 'gt', value: badTs }],
          activeDefinitions: [],
        }),
      ).toThrow(BadRequestException);
    }

    expect(() =>
      buildRecordQueries({
        objectType: 'deal',
        workspaceId,
        limit: 10,
        offset: 0,
        sortBy: 'created_at',
        sortOrder: 'asc',
        filters: [
          {
            field: 'created_at',
            op: 'gt',
            value: '2026-11-25T07:30:00.123+05:30',
          },
          { field: 'closed_at', op: 'lt', value: '2026-11-25T02:00:00Z' },
        ],
        activeDefinitions: [],
      }),
    ).not.toThrow();
  });
});

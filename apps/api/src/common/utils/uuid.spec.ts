import { isValidUuid, UUID_REGEX } from './uuid';

describe('UUID Validation Utility (canonical uuid.ts)', () => {
  const validV1Lower = '6ba7b810-9dad-11d1-80b4-00c04fd430c8';
  const validV4Lower = '550e8400-e29b-41d4-a716-446655440000';
  const validV7Lower = '018f6e80-8b1e-7b2c-8a3d-4e5f6a7b8c9d';
  const validV8Lower = '018f6e80-8b1e-8b2c-ba3d-4e5f6a7b8c9d';

  it('accepts valid UUID versions 1 through 8 (including v1, v4, v7, v8)', () => {
    expect(isValidUuid(validV1Lower)).toBe(true);
    expect(isValidUuid(validV4Lower)).toBe(true);
    expect(isValidUuid(validV7Lower)).toBe(true);
    expect(isValidUuid(validV8Lower)).toBe(true);
    expect(UUID_REGEX.test('550e8400-e29b-21d4-8716-446655440000')).toBe(true);
    expect(UUID_REGEX.test('550e8400-e29b-31d4-9716-446655440000')).toBe(true);
    expect(UUID_REGEX.test('550e8400-e29b-51d4-a716-446655440000')).toBe(true);
    expect(UUID_REGEX.test('550e8400-e29b-61d4-b716-446655440000')).toBe(true);
  });

  it('accepts both lowercase and uppercase hex representations', () => {
    expect(isValidUuid(validV4Lower.toUpperCase())).toBe(true);
    expect(isValidUuid(validV7Lower.toUpperCase())).toBe(true);
    expect(isValidUuid(validV1Lower.toUpperCase())).toBe(true);
    expect(isValidUuid('018F6E80-8b1e-7B2C-8a3d-4E5F6A7B8C9D')).toBe(true);
  });

  it('rejects invalid UUID versions (0, 9, a, f)', () => {
    expect(isValidUuid('00000000-0000-0000-8000-000000000000')).toBe(false);
    expect(isValidUuid('550e8400-e29b-01d4-a716-446655440000')).toBe(false);
    expect(isValidUuid('550e8400-e29b-91d4-a716-446655440000')).toBe(false);
    expect(isValidUuid('550e8400-e29b-a1d4-a716-446655440000')).toBe(false);
    expect(isValidUuid('550e8400-e29b-f1d4-a716-446655440000')).toBe(false);
  });

  it('rejects invalid RFC variant bits (must be 8, 9, a, or b)', () => {
    expect(isValidUuid('550e8400-e29b-41d4-0716-446655440000')).toBe(false);
    expect(isValidUuid('550e8400-e29b-41d4-4716-446655440000')).toBe(false);
    expect(isValidUuid('550e8400-e29b-71d4-7716-446655440000')).toBe(false);
    expect(isValidUuid('550e8400-e29b-71d4-c716-446655440000')).toBe(false);
    expect(isValidUuid('550e8400-e29b-41d4-f716-446655440000')).toBe(false);
  });

  it('rejects missing and non-string UUID values', () => {
    expect(isValidUuid(undefined)).toBe(false);
    expect(isValidUuid(null)).toBe(false);
    expect(isValidUuid('')).toBe(false);
    expect(isValidUuid('   ')).toBe(false);
    expect(isValidUuid(12345)).toBe(false);
    expect(isValidUuid({})).toBe(false);
  });

  it('rejects malformed UUID strings', () => {
    expect(isValidUuid('not-a-uuid')).toBe(false);
    expect(isValidUuid('550e8400e29b41d4a716446655440000')).toBe(false); // missing hyphens
    expect(isValidUuid('550e8400-e29b-41d4-a716-44665544000')).toBe(false); // too short
    expect(isValidUuid('550e8400-e29b-41d4-a716-4466554400000')).toBe(false); // too long
    expect(isValidUuid('550e8400-e29b-41d4-a716-44665544000g')).toBe(false); // non-hex
    expect(isValidUuid(` ${validV4Lower}`)).toBe(false); // leading whitespace
    expect(isValidUuid(`${validV4Lower} `)).toBe(false); // trailing whitespace
  });
});

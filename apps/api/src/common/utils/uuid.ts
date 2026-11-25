/**
 * Canonical RFC 4122 / RFC 9562 UUID regex supporting versions 1 through 8 (including UUIDv7)
 * with standard RFC variant bits (10xx -> 8, 9, a, b).
 */
export const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/**
 * Type-guard validating that a value is a canonical UUIDv1-v8 string.
 */
export function isValidUuid(val: unknown): val is string {
  return typeof val === 'string' && UUID_REGEX.test(val);
}

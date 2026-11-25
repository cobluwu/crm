import { z } from 'zod';

/**
 * Canonical RFC 4122 / RFC 9562 UUID validation (versions 1 through 8, including UUIDv7,
 * with standard RFC variant bits 8/9/a/b).
 */
export const CANONICAL_UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export const canonicalUuidSchema = z
  .string()
  .regex(CANONICAL_UUID_REGEX, 'Invalid UUID format');

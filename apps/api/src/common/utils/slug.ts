import * as crypto from 'crypto';

/**
 * Derives a clean URL-safe slug from a string, appending a short random hex suffix.
 * Example: "Acme Corp" -> "acme-corp-a1b2"
 */
export function generateSlug(name: string): string {
  const base = name
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 50);

  const cleanBase = base.length > 0 ? base : 'workspace';
  const suffix = crypto.randomBytes(2).toString('hex'); // 4 hex chars

  return `${cleanBase}-${suffix}`;
}

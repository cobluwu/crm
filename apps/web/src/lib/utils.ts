import { type ClassValue, clsx } from 'clsx';
import { twMerge } from 'tailwind-merge';

export function cn(...inputs: ClassValue[]): string {
  return twMerge(clsx(inputs));
}

/**
 * Validates and sanitizes a post-login/auth redirect target.
 * Only same-origin relative paths starting with a single '/' are accepted.
 * Rejects double slash ('//'), protocol schemes (full URLs), and backslashes ('\').
 */
export function sanitizeRedirectUrl(
  url: string | null | undefined,
  fallback: string,
): string {
  if (!url || typeof url !== 'string') {
    return fallback;
  }

  const trimmed = url.trim();

  // Must start with exactly one '/', not followed by another '/'
  if (!trimmed.startsWith('/') || trimmed.startsWith('//')) {
    return fallback;
  }

  // Reject any backslashes (Windows URL normalization bypass)
  if (trimmed.includes('\\')) {
    return fallback;
  }

  // Reject protocol attempts (e.g. /https: or full URLs disguised)
  if (/^\/[a-zA-Z][a-zA-Z0-9+.-]*:/.test(trimmed)) {
    return fallback;
  }

  return trimmed;
}

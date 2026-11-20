import { describe, it, expect } from 'vitest';
import { sanitizeRedirectUrl } from './utils';

describe('sanitizeRedirectUrl (Open Redirect Prevention)', () => {
  const fallback = '/w/default-workspace/people';

  it('accepts valid same-origin relative paths starting with a single slash', () => {
    expect(sanitizeRedirectUrl('/w/acme/settings', fallback)).toBe('/w/acme/settings');
    expect(sanitizeRedirectUrl('/w/acme/people', fallback)).toBe('/w/acme/people');
    expect(sanitizeRedirectUrl('/accept-invite?token=abc', fallback)).toBe('/accept-invite?token=abc');
  });

  it('rejects protocol-relative URLs starting with double slash //', () => {
    expect(sanitizeRedirectUrl('//evil.com', fallback)).toBe(fallback);
    expect(sanitizeRedirectUrl('//evil.com/phishing', fallback)).toBe(fallback);
    expect(sanitizeRedirectUrl('///evil.com', fallback)).toBe(fallback);
  });

  it('rejects absolute full URLs with scheme', () => {
    expect(sanitizeRedirectUrl('https://evil.com', fallback)).toBe(fallback);
    expect(sanitizeRedirectUrl('http://evil.com', fallback)).toBe(fallback);
    expect(sanitizeRedirectUrl('javascript:alert(1)', fallback)).toBe(fallback);
  });

  it('rejects URLs containing backslashes to prevent bypasses', () => {
    expect(sanitizeRedirectUrl('/\\evil.com', fallback)).toBe(fallback);
    expect(sanitizeRedirectUrl('\\evil.com', fallback)).toBe(fallback);
    expect(sanitizeRedirectUrl('/w\\evil', fallback)).toBe(fallback);
  });

  it('falls back when url is null, undefined, or empty', () => {
    expect(sanitizeRedirectUrl('', fallback)).toBe(fallback);
    expect(sanitizeRedirectUrl(null, fallback)).toBe(fallback);
    expect(sanitizeRedirectUrl(undefined, fallback)).toBe(fallback);
    expect(sanitizeRedirectUrl('   ', fallback)).toBe(fallback);
  });
});

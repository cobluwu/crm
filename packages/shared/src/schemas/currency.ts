import { z } from 'zod';

/**
 * Fallback ISO 4217 decimal precision overrides if Intl API is unavailable.
 */
export const ZERO_DECIMAL_CURRENCIES = new Set<string>([
  'BIF',
  'CLP',
  'DJF',
  'GNF',
  'ISK',
  'JPY',
  'KMF',
  'KRW',
  'PYG',
  'RWF',
  'UGX',
  'VND',
  'VUV',
  'XAF',
  'XOF',
  'XPF',
]);

export const THREE_DECIMAL_CURRENCIES = new Set<string>([
  'BHD',
  'IQD',
  'JOD',
  'KWD',
  'LYD',
  'OMR',
  'TND',
]);

export const FOUR_DECIMAL_CURRENCIES = new Set<string>([
  'CLF',
  'UYW',
]);

const SUPPORTED_ISO_CURRENCIES: Set<string> | null =
  typeof Intl !== 'undefined' && typeof Intl.supportedValuesOf === 'function'
    ? new Set([
        ...Intl.supportedValuesOf('currency').map((c) => c.toUpperCase()),
        ...FOUR_DECIMAL_CURRENCIES,
      ])
    : null;

export function isValidIsoCurrency(code: string): boolean {
  const normalized = code.trim().toUpperCase();
  if (!/^[A-Z]{3}$/.test(normalized)) {
    return false;
  }
  if (SUPPORTED_ISO_CURRENCIES) {
    return SUPPORTED_ISO_CURRENCIES.has(normalized);
  }
  return true;
}

export function getCurrencyDecimals(currencyCode: string): 0 | 2 | 3 | 4 {
  const normalized = currencyCode.trim().toUpperCase();
  if (typeof Intl !== 'undefined' && typeof Intl.NumberFormat === 'function') {
    try {
      const digits = new Intl.NumberFormat('en-US', {
        style: 'currency',
        currency: normalized,
      }).resolvedOptions().maximumFractionDigits;
      if (digits === 0 || digits === 2 || digits === 3 || digits === 4) {
        return digits;
      }
    } catch {
      // Fallback below if Intl rejects a code
    }
  }
  if (ZERO_DECIMAL_CURRENCIES.has(normalized)) return 0;
  if (THREE_DECIMAL_CURRENCIES.has(normalized)) return 3;
  if (FOUR_DECIMAL_CURRENCIES.has(normalized)) return 4;
  return 2;
}

export const isoCurrencySchema = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[A-Z]{3}$/, 'Currency must be a 3-letter uppercase ISO 4217 code')
  .refine(isValidIsoCurrency, 'Currency must be a valid ISO 4217 currency code');

const DECIMAL_STRING_REGEX = /^\d+(?:\.\d+)?$/;

/**
 * Parses and validates a non-negative monetary amount string or finite number against
 * NUMERIC(18, 4) bounds (max 14 integer digits) and currency-specific decimal scale.
 * Returns a canonical decimal string with exact scale for the given currency.
 */
export function normalizeMonetaryAmount(
  value: unknown,
  currencyCode: string,
): { ok: true; value: string } | { ok: false; message: string } {
  const maxDecimals = getCurrencyDecimals(currencyCode);

  let rawStr: string;
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) {
      return { ok: false, message: 'Amount must be a finite number' };
    }
    if (value < 0) {
      return { ok: false, message: 'Amount cannot be negative' };
    }
    rawStr = value.toString();
    if (/[eE]/.test(rawStr)) {
      return { ok: false, message: 'Amount format is not supported; pass a standard decimal string' };
    }
  } else if (typeof value === 'string') {
    rawStr = value.trim();
    if (rawStr.length === 0) {
      return { ok: false, message: 'Amount cannot be empty' };
    }
    if (rawStr.startsWith('-')) {
      return { ok: false, message: 'Amount cannot be negative' };
    }
  } else {
    return { ok: false, message: 'Amount must be a valid decimal number or string' };
  }

  if (!DECIMAL_STRING_REGEX.test(rawStr)) {
    return { ok: false, message: 'Amount must be a valid non-negative decimal number' };
  }

  const [intPartRaw, fracPartRaw = ''] = rawStr.split('.');
  const intPart = intPartRaw!.replace(/^0+(?=\d)/, '');

  if (intPart.length > 14) {
    return { ok: false, message: 'Amount exceeds maximum supported precision (14 integer digits)' };
  }

  // Reject excess non-zero decimal precision instead of silently truncating
  const trimmedFrac = fracPartRaw.replace(/0+$/, '');
  if (trimmedFrac.length > maxDecimals) {
    return {
      ok: false,
      message: `${currencyCode.toUpperCase()} supports at most ${maxDecimals} decimal places`,
    };
  }

  const normalized =
    maxDecimals === 0
      ? intPart
      : `${intPart}.${trimmedFrac.padEnd(maxDecimals, '0')}`;

  return { ok: true, value: normalized };
}

/**
 * Formats a NUMERIC(18,4) decimal string read from PostgreSQL using string manipulation
 * (never floating-point Number) to match the currency's ISO 4217 decimal scale while
 * preserving any extra non-zero fractional digits if present.
 */
export function formatMonetaryAmountFromDecimal(
  raw: string | { toString(): string } | null | undefined,
  currencyCode: string,
): string | null {
  if (raw === null || raw === undefined) return null;
  const str = typeof raw === 'string' ? raw.trim() : raw.toString().trim();
  if (str.length === 0) return null;

  const [intRaw, fracRaw = ''] = str.split('.');
  const intPart = (intRaw ?? '0').replace(/^0+(?=\d)/, '') || '0';
  const trimmedFrac = fracRaw.replace(/0+$/, '');
  const targetScale = getCurrencyDecimals(currencyCode);

  if (trimmedFrac.length > targetScale) {
    return `${intPart}.${trimmedFrac}`;
  }
  if (targetScale === 0) {
    return intPart;
  }
  return `${intPart}.${trimmedFrac.padEnd(targetScale, '0')}`;
}

export const monetaryAmountRawSchema = z.union([z.number(), z.string()]);

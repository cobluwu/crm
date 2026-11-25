import { getCurrencyDecimals } from '@crm/shared';

export const SUPPORTED_DEAL_CURRENCIES = [
  { code: 'USD', label: 'USD — US Dollar (2 decimals)' },
  { code: 'EUR', label: 'EUR — Euro (2 decimals)' },
  { code: 'GBP', label: 'GBP — British Pound (2 decimals)' },
  { code: 'JPY', label: 'JPY — Japanese Yen (0 decimals)' },
  { code: 'CAD', label: 'CAD — Canadian Dollar (2 decimals)' },
  { code: 'AUD', label: 'AUD — Australian Dollar (2 decimals)' },
  { code: 'INR', label: 'INR — Indian Rupee (2 decimals)' },
  { code: 'SGD', label: 'SGD — Singapore Dollar (2 decimals)' },
  { code: 'AED', label: 'AED — UAE Dirham (2 decimals)' },
  { code: 'BHD', label: 'BHD — Bahraini Dinar (3 decimals)' },
  { code: 'KWD', label: 'KWD — Kuwaiti Dinar (3 decimals)' },
  { code: 'CLF', label: 'CLF — Unidad de Fomento (4 decimals)' },
] as const;

const DECIMAL_STRING_PATTERN = /^(-)?(\d+)(?:\.(\d+))?$/;

/**
 * Formats an exact decimal string persisted in PostgreSQL NUMERIC(18, 4) for display
 * using string splitting and ES2020 BigInt integer grouping.
 *
 * Monetary values are NEVER coerced through JavaScript Number/parseFloat so
 * 14-integer-digit amounts (beyond Number.MAX_SAFE_INTEGER in minor units) and
 * 0/2/3/4-decimal ISO 4217 currencies render without floating-point precision loss.
 */
export function formatDealCurrency(
  amount: string | null | undefined,
  currency: string,
  locale = 'en-US',
): string {
  if (amount === null || amount === undefined) {
    return '—';
  }

  const trimmed = amount.trim();
  if (trimmed.length === 0) {
    return '—';
  }

  const normalizedCurrency = currency.trim().toUpperCase() || 'USD';
  const match = DECIMAL_STRING_PATTERN.exec(trimmed);
  if (!match) {
    return `${normalizedCurrency} ${trimmed}`;
  }

  const isNegative = Boolean(match[1]);
  const intStr = match[2]!.replace(/^0+(?=\d)/, '') || '0';
  const rawFrac = match[3] ?? '';
  const targetScale = getCurrencyDecimals(normalizedCurrency);

  // Trim extraneous trailing zeros beyond ISO currency precision while preserving
  // any significant fractional digits if stored with extra precision.
  const strippedFrac = rawFrac.replace(/0+$/, '');
  const fracOut =
    strippedFrac.length > targetScale
      ? strippedFrac
      : targetScale === 0
        ? ''
        : strippedFrac.padEnd(targetScale, '0');

  const isZeroValue = intStr === '0' && /^0*$/.test(fracOut);
  const effectiveNegative = isNegative && !isZeroValue;
  const intBig = BigInt(
    effectiveNegative && intStr !== '0' ? `-${intStr}` : intStr,
  );

  if (typeof Intl !== 'undefined' && typeof Intl.NumberFormat === 'function') {
    try {
      const formatter = new Intl.NumberFormat(locale, {
        style: 'currency',
        currency: normalizedCurrency,
        minimumFractionDigits: fracOut.length,
        maximumFractionDigits: fracOut.length,
      });

      if (typeof formatter.formatToParts === 'function') {
        const parts = formatter.formatToParts(intBig);
        const formatted = parts
          .map((part) => (part.type === 'fraction' ? fracOut : part.value))
          .join('');
        if (
          effectiveNegative &&
          intStr === '0' &&
          !parts.some((part) => part.type === 'minusSign')
        ) {
          return `-${formatted}`;
        }
        return formatted;
      }
    } catch {
      // Fall back to deterministic string grouping if Intl rejects currency/BigInt parts
    }
  }

  const groupedInt = intStr.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  const signPrefix = effectiveNegative ? '-' : '';
  const fractionSuffix = fracOut.length > 0 ? `.${fracOut}` : '';
  return `${normalizedCurrency} ${signPrefix}${groupedInt}${fractionSuffix}`;
}

/**
 * Formats an expected close YYYY-MM-DD calendar date in UTC without local-timezone day drift.
 */
export function formatExpectedCloseDate(
  ymd: string | null | undefined,
  locale = 'en-US',
): string | null {
  if (!ymd) return null;
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(ymd.trim());
  if (!match) return ymd;

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const utcDate = new Date(Date.UTC(year, month - 1, day));

  if (typeof Intl !== 'undefined' && typeof Intl.DateTimeFormat === 'function') {
    try {
      return new Intl.DateTimeFormat(locale, {
        month: 'short',
        day: 'numeric',
        year: 'numeric',
        timeZone: 'UTC',
      }).format(utcDate);
    } catch {
      return ymd;
    }
  }

  return ymd;
}

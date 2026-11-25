import { describe, expect, it, vi } from 'vitest';
import {
  formatDealCurrency,
  formatExpectedCloseDate,
} from './deal-formatters';

describe('deal-formatters', () => {
  it('handles null, undefined, and empty monetary amounts cleanly', () => {
    expect(formatDealCurrency(null, 'USD')).toBe('—');
    expect(formatDealCurrency(undefined, 'USD')).toBe('—');
    expect(formatDealCurrency('   ', 'USD')).toBe('—');
  });

  it('formats JPY (0), USD (2), BHD (3), and CLF (4) decimal currencies accurately', () => {
    expect(formatDealCurrency('125000', 'JPY')).toBe('¥125,000');
    expect(formatDealCurrency('12500.50', 'USD')).toBe('$12,500.50');
    expect(formatDealCurrency('1234.5', 'BHD')).toMatch(/1,234\.500/);
    expect(formatDealCurrency('9876.1234', 'CLF')).toMatch(/9,876\.1234/);
  });

  it('preserves 14-integer-digit amounts without IEEE-754 floating-point rounding errors', () => {
    // Number("99999999999999.99") loses a cent to 99999999999999.98 in JS float64;
    // string + BigInt formatting must keep .99 exact.
    const formattedUsd = formatDealCurrency('99999999999999.99', 'USD');
    expect(formattedUsd).toBe('$99,999,999,999,999.99');

    const formattedJpy = formatDealCurrency('99999999999999', 'JPY');
    expect(formattedJpy).toBe('¥99,999,999,999,999');

    const formattedBhd = formatDealCurrency('99999999999999.999', 'BHD');
    expect(formattedBhd).toContain('99,999,999,999,999.999');

    const formattedClf = formatDealCurrency('99999999999999.9999', 'CLF');
    expect(formattedClf).toContain('99,999,999,999,999.9999');
  });

  it('falls back deterministically without Number coercion if Intl.NumberFormat throws', () => {
    const originalNumberFormat = Intl.NumberFormat;
    vi.spyOn(Intl, 'NumberFormat').mockImplementation(() => {
      throw new RangeError('Unsupported locale/currency');
    });

    try {
      expect(formatDealCurrency('99999999999999.99', 'USD')).toBe(
        'USD 99,999,999,999,999.99',
      );
      expect(formatDealCurrency('1000', 'JPY')).toBe('JPY 1,000');
      expect(formatDealCurrency('42.5', 'BHD')).toBe('BHD 42.500');
      expect(formatDealCurrency('7.01', 'CLF')).toBe('CLF 7.0100');
    } finally {
      Intl.NumberFormat = originalNumberFormat;
    }
  });

  it('formats YYYY-MM-DD expected close dates in UTC without timezone shift', () => {
    expect(formatExpectedCloseDate('2026-12-31')).toBe('Dec 31, 2026');
    expect(formatExpectedCloseDate(null)).toBeNull();
  });
});

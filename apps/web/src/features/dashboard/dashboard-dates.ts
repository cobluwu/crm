import { isValidUtcCalendarDate } from '@crm/shared';

export type DashboardDatePreset =
  | 'this_month'
  | 'next_month'
  | 'this_quarter'
  | 'custom';

export interface UtcDateRange {
  closeFrom: string;
  closeTo: string;
}

export function getUtcPresetRange(
  preset: Exclude<DashboardDatePreset, 'custom'>,
  now: Date = new Date(),
): UtcDateRange {
  const year = now.getUTCFullYear();
  const month = now.getUTCMonth();

  if (preset === 'this_month') {
    return {
      closeFrom: new Date(Date.UTC(year, month, 1)).toISOString().slice(0, 10),
      closeTo: new Date(Date.UTC(year, month + 1, 0))
        .toISOString()
        .slice(0, 10),
    };
  }

  if (preset === 'next_month') {
    return {
      closeFrom: new Date(Date.UTC(year, month + 1, 1))
        .toISOString()
        .slice(0, 10),
      closeTo: new Date(Date.UTC(year, month + 2, 0))
        .toISOString()
        .slice(0, 10),
    };
  }

  const quarterStartMonth = Math.floor(month / 3) * 3;
  return {
    closeFrom: new Date(Date.UTC(year, quarterStartMonth, 1))
      .toISOString()
      .slice(0, 10),
    closeTo: new Date(Date.UTC(year, quarterStartMonth + 3, 0))
      .toISOString()
      .slice(0, 10),
  };
}

export function validateCustomDateRange(
  closeFrom: string,
  closeTo: string,
): { valid: true } | { valid: false; message: string } {
  const from = closeFrom.trim();
  const to = closeTo.trim();

  if (!from || !to) {
    return { valid: false, message: 'Select both start and end dates.' };
  }
  if (!isValidUtcCalendarDate(from) || !isValidUtcCalendarDate(to)) {
    return {
      valid: false,
      message: 'Dates must be valid YYYY-MM-DD calendar dates.',
    };
  }
  if (from > to) {
    return {
      valid: false,
      message: 'End date cannot be earlier than start date.',
    };
  }
  return { valid: true };
}

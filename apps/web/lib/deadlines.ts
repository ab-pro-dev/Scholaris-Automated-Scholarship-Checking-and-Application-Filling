import type { ScholarshipDTO } from '@scholaris/types';

export type DeadlineSource = Pick<ScholarshipDTO, 'deadline' | 'deadlinePrecision'>;
const dayMs = 86_400_000;

// Older API responses only carried a string. Midnight is ambiguous for those rows.
export function deadlineWindow(source?: DeadlineSource | string | null) {
  const value = typeof source === 'string' ? source : source?.deadline;
  const precision = typeof source === 'string' ? undefined : source?.deadlinePrecision;
  if (!value) return null;
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return null;
  const unconfirmed = precision == null && date.getTime() % dayMs === 0;
  const dateOnly = precision === 'DATE_ONLY' || unconfirmed;
  const year = dateOnly ? date.getUTCFullYear() : date.getFullYear();
  const month = dateOnly ? date.getUTCMonth() : date.getMonth();
  const day = dateOnly ? date.getUTCDate() : date.getDate();
  return {
    date, dateOnly, unconfirmed,
    // Local midnight can be 23 or 25 hours away on clock-change days.
    expires: dateOnly ? new Date(year, month, day + 1).getTime() : date.getTime(),
    calendarDay: Date.UTC(year, month, day) / dayMs,
  };
}

export function deadlineInfo(value: DeadlineSource | string | null | undefined, now: number) {
  const window = deadlineWindow(value);
  if (!window) return null;
  const { date, dateOnly, expires, calendarDay } = window;
  const current = new Date(now);
  const days = calendarDay - Date.UTC(current.getFullYear(), current.getMonth(), current.getDate()) / dayMs;
  const passed = now >= expires;
  const label = passed ? 'Deadline passed' : days === 0 ? 'Due today' : days === 1 ? 'Due tomorrow'
    : days <= 7 ? `Due in ${days} days` : 'Due';
  const formatted = dateOnly
    ? date.toLocaleDateString(undefined, { dateStyle: 'medium', timeZone: 'UTC' })
    : date.toLocaleString(undefined, {
        year: 'numeric', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZoneName: 'short',
      });
  return {
    passed, days, label, formatted, dateOnly, unconfirmed: window.unconfirmed,
    dateTime: dateOnly ? date.toISOString().slice(0, 10) : date.toISOString(),
  };
}

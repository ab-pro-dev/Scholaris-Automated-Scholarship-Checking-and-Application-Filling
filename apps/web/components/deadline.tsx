'use client';

import { useEffect, useReducer } from 'react';
import { deadlineInfo, deadlineWindow, type DeadlineSource } from '@/lib/deadlines';

// One timer per list, refreshed on return from a suspended/background tab.
export function useDeadlineClock(values: (DeadlineSource | null | undefined)[]) {
  const [, refresh] = useReducer(n => n + 1, 0);
  const now = Date.now();
  const tomorrow = new Date(now);
  tomorrow.setHours(24, 0, 0, 0);
  let next = tomorrow.getTime();
  for (const value of values) {
    const expires = deadlineWindow(value)?.expires;
    if (expires && expires > now) next = Math.min(next, expires);
  }
  useEffect(() => {
    const timer = window.setTimeout(refresh, Math.max(0, next - Date.now()));
    window.addEventListener('focus', refresh);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('focus', refresh);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [next]);
  return now;
}

export function DeadlineText({ info }: { info: NonNullable<ReturnType<typeof deadlineInfo>> }) {
  return (
    <time dateTime={info.dateTime} className={info.passed ? 'font-semibold text-amber-900 dark:text-amber-200' : undefined}>
      {info.label} · {info.formatted}
      {info.unconfirmed ? ' · Confirm time with sponsor' : info.dateOnly && ' · Time not listed'}
    </time>
  );
}

export function Deadline({ value }: { value: DeadlineSource }) {
  const now = useDeadlineClock([value]);
  const info = deadlineInfo(value, now);
  return info && <DeadlineText info={info} />;
}

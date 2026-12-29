'use client';

import { useContext, useEffect, useState } from 'react';
import Link from 'next/link';
import { ArrowRight, ArrowUpRight, FolderOpen, UserRound } from 'lucide-react';
import { DashboardAccount } from '@/components/dashboard-account';
import { fetchApplications, type DashboardApplicationItem } from '@/lib/auth-client';
import { applicationAction, compareDeadlines, needsAttention, nextApplication, statusLabel } from '@/lib/dashboard-actions';
import { deadlineInfo } from '@/lib/deadlines';
import { DeadlineText, useDeadlineClock } from '@/components/deadline';

function OrbitStar() {
  return (
    <svg aria-hidden="true" viewBox="0 0 210 200" className="absolute bottom-0 right-0 hidden w-[28%] sm:block">
      <g transform="translate(115 113) rotate(-25)" stroke="var(--ring)" opacity=".6" fill="none">
        {Array.from({ length: 10 }, (_, i) => <ellipse key={i} rx={38 + i * 12} ry={14 + i * 6} />)}
      </g>
      <path d="M111 49Q116 101 165 108Q116 114 111 168Q105 114 56 108Q105 101 111 49" fill="var(--accent)" />
      <path d="M167 26Q169 43 184 44Q169 46 167 62Q165 46 150 44Q165 43 167 26" fill="currentColor" />
    </svg>
  );
}

const reviewPath = (item: DashboardApplicationItem) => `/applications/${item.id}/review`;

function NextStep({ items, now }: { items: DashboardApplicationItem[]; now: number }) {
  const item = nextApplication(items, now);
  const action = item && applicationAction(item);
  const empty = !items.length;
  const submitted = items.every(entry => entry.status === 'SUBMITTED');
  return (
    <section className="relative isolate overflow-hidden rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-6 sm:p-8">
      <OrbitStar />
      <div className="relative sm:w-[73%]">
        <h2 className="text-2xl sm:text-3xl font-bold tracking-tight">
          {item ? item.scholarship?.title || 'Your application' : empty ? 'Start with a scholarship link' : submitted ? 'Applications submitted' : 'Application updates'}
        </h2>
        <p className="mt-3 leading-relaxed text-[var(--ink-2)]">
          {action?.description ?? (empty
            ? 'Check a public scholarship link for warning signs before you share any personal details.'
            : 'Open your application list to check the latest status of each scholarship.')}
        </p>
        <Link href={item ? reviewPath(item) : empty ? '/#verify' : '/applications'} prefetch={false}
          className="mt-6 inline-flex min-h-12 items-center gap-3 rounded-lg bg-[var(--accent)] px-5 font-bold text-[var(--on-accent)] hover:bg-[var(--accent-hover)]">
          {action?.button ?? (empty ? 'Check a link' : 'View applications')}
          <ArrowRight size={18} aria-hidden="true" />
        </Link>
      </div>
    </section>
  );
}

function RecentApplications({ items }: { items: DashboardApplicationItem[] }) {
  return (
    <section className="mt-9">
      <div className="flex items-center justify-between gap-3 pb-3">
        <h2 className="text-2xl font-bold tracking-tight">Applications</h2>
        <Link href="/applications" className="inline-flex min-h-11 items-center text-sm font-bold text-[var(--accent-ink)] hover:underline">View all ({items.length})</Link>
      </div>
      <ul>
        {items.slice(0, 5).map(item => {
          const percent = item.completionPercentage;
          const blocked = item.scholarship?.verificationStatus === 'SUSPICIOUS';
          return (
            <li key={item.id} className="border-t border-[var(--border)]">
              <Link href={reviewPath(item)} prefetch={false}
                className="group flex items-center justify-between gap-3 py-5">
                <div className="min-w-0">
                  <h3 className="font-bold group-hover:underline">{item.scholarship?.title || 'Scholarship application'}</h3>
                  <p className="mt-1 text-sm text-[var(--ink-muted)]">
                    {item.scholarship?.providerName || item.scholarship?.provider}
                  </p>
                  <p className="mt-1 text-sm text-[var(--ink-2)]">{statusLabel(item)}</p>
                </div>
                <div className="flex shrink-0 items-center gap-2 sm:gap-4">
                  {!blocked && typeof percent === 'number' && percent > 0 && percent <= 100 &&
                    !['SUBMITTED', 'SUBMITTING', 'SUBMISSION_FAILED'].includes(item.status) && (
                    <div className="w-20 sm:w-24 text-right">
                      <span className="text-xs tabular-nums text-[var(--ink-2)]">{percent}% matched</span>
                      <div aria-hidden="true" className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-[var(--border)]">
                        <div className="h-full bg-[var(--accent-ink)]" style={{ width: `${percent}%` }} />
                      </div>
                    </div>
                  )}
                  <ArrowRight size={18} className="text-[var(--accent-ink)]" aria-hidden="true" />
                </div>
              </Link>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

export default function DashboardPage() {
  const account = useContext(DashboardAccount);
  const [items, setItems] = useState<DashboardApplicationItem[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let active = true;
    fetchApplications().then(result => {
      if (!Array.isArray(result)) throw new Error('Invalid application list');
      if (active) setItems(result);
    }).catch(() => { if (active) setFailed(true); });
    return () => { active = false; };
  }, [attempt]);

  const name = account?.profile?.firstName?.trim();
  const now = useDeadlineClock(items?.map(item => item.scholarship?.deadline) ?? []);
  const active = items?.filter(item => needsAttention(item, now)) ?? [];
  const attention = active.length;
  const next = active.sort((a, b) => compareDeadlines(a, b, now))[0];
  const due = deadlineInfo(next?.scholarship?.deadline, now);
  const passed = (items?.filter(item => applicationAction(item)).length ?? 0) - attention;
  const nationality = account?.profile?.nationality;
  return (
    <div className="[overflow-wrap:anywhere]">
      <div className="mb-8 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-4xl sm:text-5xl lg:text-6xl font-bold tracking-[-.04em]">
            Welcome back{name && `, ${name}`}.
          </h1>
          {!!attention && <p className="mt-3 text-lg text-[var(--ink-2)]">
            {attention === 1 ? 'One application needs your attention.' : `${attention} applications need your attention.`}
          </p>}
        </div>
        {!!items?.length && <Link href="/#verify" className="inline-flex min-h-12 items-center gap-3 rounded-lg bg-[var(--primary)] px-5 font-bold text-[var(--on-primary)] hover:bg-[var(--primary-hover)]">
          Check a link <ArrowUpRight size={18} aria-hidden="true" />
        </Link>}
      </div>
      <div className="grid gap-10 lg:grid-cols-[minmax(0,2.1fr)_minmax(15rem,1fr)] lg:gap-[5%]">
        <div className="min-w-0">
          {failed ? (
            <div role="alert">
              <p>We couldn’t load your applications. Check your connection and try again.</p>
              <button type="button" className="orbit-link" onClick={() => { setFailed(false); setAttempt(n => n + 1); }}>Try again</button>
            </div>
          ) : items ? (
            <>
              <div role="status" className="space-y-2">
                {due && due.days <= 7 && <Link href={reviewPath(next)} prefetch={false}
                  className="block pb-3 font-semibold text-[var(--accent-ink)] hover:underline">
                  {next.scholarship?.title} · <DeadlineText info={due} />
                </Link>}
                {passed > 0 && <Link href="/applications" prefetch={false}
                  className="block pb-3 font-semibold text-amber-900 dark:text-amber-200 hover:underline">
                  {passed === 1 ? 'One deadline has passed' : `${passed} deadlines have passed`} · Check applications
                </Link>}
              </div>
              <NextStep items={items} now={now} />
              {!!items.length && <RecentApplications items={items} />}
            </>
          ) : <p role="status">Loading applications…</p>}
        </div>
        <aside aria-label="Application resources" className="space-y-9 border-t border-[var(--border)] pt-8 lg:border-l lg:border-t-0 lg:pl-[10%] lg:pt-1">
          <section>
            <h2 className="flex items-center gap-3 text-xl font-bold"><UserRound size={21} aria-hidden="true" />Student profile</h2>
            <p className="mt-3 leading-relaxed text-[var(--ink-2)]">{!nationality || nationality === 'Unknown'
              ? 'Add your nationality and education details to help assess eligibility.'
              : 'Keep your education and contact details up to date for your next draft.'}</p>
            <Link className="orbit-link" href="/profile">Edit profile <ArrowRight size={16} aria-hidden="true" /></Link>
          </section>
          <section>
            <h2 className="flex items-center gap-3 text-xl font-bold"><FolderOpen size={21} aria-hidden="true" />Documents</h2>
            <p className="mt-3 leading-relaxed text-[var(--ink-2)]">Keep your transcript and supporting files together for future applications.</p>
            <Link className="orbit-link" href="/documents">View documents <ArrowRight size={16} aria-hidden="true" /></Link>
          </section>
          <p className="border-t border-[var(--border)] pt-6 text-sm leading-relaxed text-[var(--ink-muted)]">
            Opening a draft never submits it. Submission requires your explicit approval.
          </p>
        </aside>
      </div>
    </div>
  );
}

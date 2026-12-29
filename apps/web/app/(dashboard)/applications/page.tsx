'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import {
  ArrowRight, CalendarDays, CheckCircle2, CircleAlert, Clock3, FilePenLine, Plus, RefreshCw,
  Search, ShieldAlert, ShieldCheck, ShieldQuestion,
} from 'lucide-react';
import type { DashboardApplicationItem as Application } from '@/lib/auth-client';
import { listApplications } from '@/lib/applications-client';
import {
  applicationAction, applicationStatuses, compareDeadlines, matchesStatus, statusLabel,
} from '@/lib/dashboard-actions';
import { DeadlineText, useDeadlineClock } from '@/components/deadline';
import { deadlineInfo, deadlineWindow } from '@/lib/deadlines';
import './tracker.css';

const groups = [
  ['ALL', 'All'], ['ACTIVE', 'In progress'], ['AWAITING_APPROVAL', 'Awaiting approval'], ['SUBMITTED', 'Submitted'],
] as const;

function DateInfo({ item, now }: { item: Application; now: number }) {
  if (item.status === 'SUBMITTED') {
    const date = new Date(item.updatedAt);
    return Number.isFinite(date.getTime()) ? <time dateTime={item.updatedAt}>
      Updated {date.toLocaleDateString(undefined, { dateStyle: 'medium' })}
    </time> : null;
  }
  const info = deadlineInfo(item.scholarship?.deadline, now);
  if (!info) return <span>No deadline listed</span>;
  return (
    <span className={`inline-flex items-center gap-1.5 ${info.days <= 7 ? 'text-[var(--accent-ink)]' : ''}`}>
      <CalendarDays size={15} aria-hidden="true" className="shrink-0" />
      <DeadlineText info={info} />
    </span>
  );
}

const guidance: Partial<Record<string, string>> = {
  SUBMISSION_FAILED: 'Confirm the outcome with the provider before trying again.',
  REQUIRES_MANUAL_ACTION: 'Follow the provider’s instructions to continue.',
  SUBMITTING: 'Wait for confirmation before taking further action.',
  PREPARING: 'Refresh later to check your draft.',
};

function ApplicationRow({ item, now }: { item: Application; now: number }) {
  const { scholarship, status, completionPercentage: percent, unresolvedMissingCount: missing } = item;
  const blocked = scholarship?.verificationStatus === 'SUSPICIOUS';
  const verified = scholarship?.verificationStatus === 'VERIFIED';
  const submitted = status === 'SUBMITTED';
  const action = applicationAction(item);
  const title = scholarship?.title || 'Scholarship application';
  const provider = scholarship?.providerName || scholarship?.provider;
  const failed = status === 'SUBMISSION_FAILED';
  const needsInput = status === 'WAITING_FOR_INPUT' || status === 'REQUIRES_MANUAL_ACTION';
  const StatusIcon = blocked ? ShieldAlert : submitted ? CheckCircle2 : failed || needsInput ? CircleAlert
    : action ? FilePenLine : Clock3;
  const color = blocked || failed ? 'text-red-800 dark:text-red-300'
    : submitted ? 'text-emerald-800 dark:text-emerald-300' : action ? 'text-[var(--accent-ink)]' : 'text-[var(--ink-2)]';
  const showMatch = action && !failed && typeof percent === 'number' && percent > 0 && percent <= 100;
  const passed = (deadlineWindow(scholarship?.deadline)?.expires ?? Infinity) <= now;
  const button = submitted ? 'View details' : passed ? 'View status' : action?.button ?? 'View status';
  return (
    <li className="tracker-row">
      <div className="min-w-0">
        <h2 className="text-xl font-bold tracking-tight">{title}</h2>
        {provider && <p className="mt-1 text-[var(--ink-2)]">{provider}</p>}
        {!blocked && <div className="tracker-meta">
          <DateInfo item={item} now={now} />
          <span className="inline-flex items-center gap-1.5">
            {verified ? <ShieldCheck size={16} aria-hidden="true" /> : <ShieldQuestion size={16} aria-hidden="true" />}
            {verified ? 'Source verified' : scholarship?.verificationStatus === 'UNCERTAIN' ? 'Source needs review' : 'Source not checked'}
          </span>
        </div>}
      </div>
      <div className="min-w-0">
        <p className={`font-bold flex items-center gap-2 ${color}`}><StatusIcon size={18} aria-hidden="true" />{statusLabel(item)}</p>
        {blocked ? (
          <p className="tracker-note">Application actions are blocked. Check the source before sharing information.</p>
        ) : (
          <>
            {Object.hasOwn(guidance, status) && <p className="tracker-note">{guidance[status]}</p>}
            {!submitted && !!missing && missing > 0 && (
              <p className="tracker-note">{missing} {missing === 1 ? 'missing item' : 'missing items'}</p>
            )}
            {showMatch && (
              <div className="tracker-match">
                <span aria-hidden="true"><span style={{ width: `${percent}%` }} /></span>
                {percent}% of fields matched
              </div>
            )}
          </>
        )}
      </div>
      <Link href={blocked ? '/scholarships' : `/applications/${encodeURIComponent(item.id)}/review`}
        prefetch={false} className="tracker-link">
        {blocked ? 'Check sources' : button}<span className="sr-only"> for {title}</span><ArrowRight size={17} aria-hidden="true" />
      </Link>
    </li>
  );
}

export default function ApplicationsTrackerPage() {
  const [items, setItems] = useState<Application[]>([]);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState('ALL');
  const [order, setOrder] = useState('recent');

  useEffect(() => {
    let active = true;
    setLoading(true);
    setFailed(false);
    listApplications().then(data => {
      if (!Array.isArray(data)) throw new Error('Invalid application list');
      if (active) setItems(data);
    }).catch(() => {
      if (active) setFailed(true);
    }).finally(() => {
      if (active) setLoading(false);
    });
    return () => { active = false; };
  }, [attempt]);

  const now = useDeadlineClock(items.map(item => item.scholarship?.deadline));
  const term = search.trim().toLowerCase();
  const visible = items.filter(item => {
    if (!matchesStatus(item, filter)) return false;
    const scholarship = item.scholarship;
    return !term || [scholarship?.title, scholarship?.providerName, scholarship?.provider]
      .some(value => value?.toLowerCase().includes(term));
  });
  if (order === 'deadline') visible.sort((a, b) => compareDeadlines(a, b, now));

  return (
    <div className="tracker">
      <header className="flex flex-wrap items-center justify-between gap-5">
        <div>
          <h1 className="text-4xl sm:text-5xl lg:text-6xl font-bold tracking-[-.04em]">Applications</h1>
          <p className="mt-3 sm:text-lg text-[var(--ink-2)]">Track deadlines, review drafts and see what needs your attention.</p>
        </div>
        <Link className="tracker-new" href="/scholarships" prefetch={false}><Plus size={19} aria-hidden="true" />New application</Link>
      </header>
      {loading ? <p role="status" className="mt-10">Loading applications…</p> : failed ? (
        <div role="alert" className="mt-10">
          <p>We couldn’t load your applications. Check your connection and try again.</p>
          <button className="tracker-control mt-4" onClick={() => setAttempt(n => n + 1)}>Try again</button>
        </div>
      ) : !items.length ? (
        <section className="mt-10 border-t border-[var(--border)] pt-8">
          <h2 className="text-2xl font-bold">No applications yet</h2>
          <p className="mt-2 text-[var(--ink-2)]">Check a scholarship source and start a draft. You’ll review it before any submission.</p>
          <Link className="orbit-link" href="/scholarships">Browse scholarships <ArrowRight size={18} /></Link>
        </section>
      ) : <>
        <div className="tracker-groups" role="group" aria-label="Application totals">
          {groups.map(([key, label]) => (
            <button key={key} aria-pressed={filter === key} onClick={() => setFilter(key)}>
              {label} <span>{items.filter(item => matchesStatus(item, key)).length}</span>
            </button>
          ))}
        </div>
        <div className="tracker-tools">
          <label className="tracker-control tracker-search">
            <Search size={18} aria-hidden="true" />
            <input type="search" aria-label="Search applications" placeholder="Scholarship or provider" value={search}
              onChange={event => setSearch(event.target.value)} />
          </label>
          <select className="tracker-control" aria-label="Filter by status" value={filter} onChange={e => setFilter(e.target.value)}>
            <option value="ALL">All statuses</option>
            <option value="ACTIVE">In progress</option>
            {applicationStatuses.map(({ value, label }) => <option key={value} value={value}>{label}</option>)}
            <option value="BLOCKED">Suspicious link</option>
          </select>
          <select className="tracker-control" aria-label="Sort applications" value={order} onChange={e => setOrder(e.target.value)}>
            <option value="recent">Recently updated</option>
            <option value="deadline">Next deadline</option>
          </select>
          <button className="tracker-control" aria-label="Refresh applications" onClick={() => setAttempt(n => n + 1)}>
            <RefreshCw size={18} aria-hidden="true" />
          </button>
        </div>
        <p role="status" className="sr-only">{visible.length} applications shown</p>
        {visible.length ? <ul>{visible.map(item => <ApplicationRow key={item.id} item={item} now={now} />)}</ul>
          : <div className="mt-8">
            <h2 className="text-xl font-bold">No matching applications</h2>
            <button className="orbit-link" onClick={() => { setSearch(''); setFilter('ALL'); }}>Clear filters</button>
          </div>}
      </>}
    </div>
  );
}

'use client';

import React, { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  ArrowRight,
  FileText,
  RefreshCw,
  Search,
  SearchCheck,
} from 'lucide-react';
import { DashboardApplicationItem } from '@/lib/auth-client';
import { listApplications } from '@/lib/applications-client';

function getStatusBadgeClass(status: string): string {
  switch (status) {
    case 'SUBMITTED':
      return 'border-emerald-600/35 bg-emerald-600/10 text-emerald-700 dark:text-emerald-300';
    case 'AWAITING_APPROVAL':
      return 'border-amber-600/35 bg-amber-600/10 text-amber-800 dark:text-amber-300';
    case 'FAILED':
      return 'border-red-600/35 bg-red-600/10 text-red-700 dark:text-red-300';
    default:
      return 'border-[var(--border)] bg-[var(--bg-subtle)] text-[var(--ink-2)]';
  }
}

export default function ApplicationsTrackerPage() {
  const [applications, setApplications] = useState<DashboardApplicationItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL');

  const loadApps = async () => {
    setLoading(true);
    try {
      const items = await listApplications();
      setApplications(Array.isArray(items) ? items : []);
      setErrorMessage('');
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Unable to load applications.'
      );
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadApps();
  }, []);

  const counts = useMemo(() => {
    const total = applications.length;
    const awaiting = applications.filter(
      (a) => a.status === 'AWAITING_APPROVAL'
    ).length;
    const submitted = applications.filter((a) => a.status === 'SUBMITTED').length;
    const active = total - submitted;
    return { total, active, awaiting, submitted };
  }, [applications]);

  const filtered = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return applications.filter((app) => {
      if (statusFilter !== 'ALL' && app.status !== statusFilter) {
        return false;
      }
      if (!q) return true;
      const title = app.scholarship?.title?.toLowerCase() || '';
      const provider = app.scholarship?.provider?.toLowerCase() || '';
      return title.includes(q) || provider.includes(q);
    });
  }, [applications, searchQuery, statusFilter]);

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-5 border-b border-[var(--border)]">
        <div className="space-y-1">
          <p className="font-mono text-xs font-semibold uppercase tracking-widest text-[var(--accent-ink)]">
            Auto-Fill & Submission Pipeline
          </p>
          <h1 className="font-serif text-3xl font-bold tracking-tight text-[var(--ink)]">
            Applications Tracker
          </h1>
          <p className="text-sm text-[var(--ink-2)]">
            Inspect mapped portal fields, resolve missing prompts, and sign explicit consent before any submission runs.
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => void loadApps()}
            className="inline-flex items-center gap-1.5 min-h-[40px] px-3.5 rounded-md border border-[var(--border)] bg-[var(--surface)] text-xs font-mono font-semibold text-[var(--ink-2)] hover:text-[var(--ink)] cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
            Refresh
          </button>
          <Link
            href="/scholarships"
            prefetch={false}
            style={{
              backgroundColor: 'var(--primary)',
              color: 'var(--on-primary)',
            }}
            className="inline-flex items-center gap-1.5 min-h-[40px] px-4 rounded-md text-xs font-bold hover:opacity-90"
          >
            <SearchCheck className="w-3.5 h-3.5" aria-hidden="true" />
            New Application
          </Link>
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        {[
          { label: 'TOTAL', value: counts.total },
          { label: 'IN PROGRESS', value: counts.active },
          { label: 'AWAITING CONSENT', value: counts.awaiting },
          { label: 'SUBMITTED', value: counts.submitted },
        ].map((kpi) => (
          <div
            key={kpi.label}
            style={{
              backgroundColor: 'var(--surface)',
              borderColor: 'var(--border)',
            }}
            className="rounded-lg border border-t-[3px] border-t-[var(--accent)] p-4 space-y-1"
          >
            <p className="text-[11px] font-mono font-semibold text-[var(--ink-muted)]">
              {kpi.label}
            </p>
            <p className="font-serif text-2xl font-bold text-[var(--ink)] tabular-nums">
              {loading ? '—' : kpi.value}
            </p>
          </div>
        ))}
      </div>

      {/* Filter Bar */}
      <div className="flex flex-col sm:flex-row gap-3">
        <div className="relative flex-1">
          <Search
            className="w-4 h-4 text-[var(--ink-muted)] absolute left-3.5 top-1/2 -translate-y-1/2"
            aria-hidden="true"
          />
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search by scholarship or provider…"
            aria-label="Search applications"
            style={{
              backgroundColor: 'var(--surface)',
              borderColor: 'var(--border)',
              color: 'var(--ink)',
            }}
            className="w-full min-h-[42px] pl-10 pr-4 rounded-md border text-sm placeholder:text-[var(--ink-muted)] focus:outline-none focus:ring-2 focus:ring-[var(--accent)]"
          />
        </div>

        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          aria-label="Filter by status"
          style={{
            backgroundColor: 'var(--surface)',
            borderColor: 'var(--border)',
            color: 'var(--ink)',
          }}
          className="min-h-[42px] px-3.5 rounded-md border text-sm font-semibold focus:outline-none focus:ring-2 focus:ring-[var(--accent)]"
        >
          <option value="ALL">All Statuses</option>
          <option value="DRAFT">Draft</option>
          <option value="AWAITING_APPROVAL">Awaiting Approval</option>
          <option value="SUBMITTED">Submitted</option>
        </select>
      </div>

      {errorMessage && (
        <p
          role="alert"
          className="rounded-md border border-red-600/40 bg-red-600/10 px-4 py-2.5 text-xs font-semibold text-red-700 dark:text-red-300"
        >
          {errorMessage}
        </p>
      )}

      {/* Applications Ledger */}
      <section
        style={{
          backgroundColor: 'var(--surface)',
          borderColor: 'var(--border)',
        }}
        className="rounded-lg border overflow-hidden"
      >
        {loading ? (
          <div className="p-8 text-center text-sm font-mono text-[var(--ink-muted)]">
            Loading applications…
          </div>
        ) : filtered.length === 0 ? (
          <div className="p-10 text-center space-y-3">
            <FileText className="w-8 h-8 mx-auto text-[var(--ink-muted)]" aria-hidden="true" />
            <p className="font-serif text-lg font-bold text-[var(--ink)]">
              No matching applications
            </p>
            <p className="text-sm text-[var(--ink-2)] max-w-md mx-auto">
              Analyze a scholarship URL in the Scholarships Workspace to start an automated application draft.
            </p>
            <Link
              href="/scholarships"
              prefetch={false}
              className="inline-flex items-center gap-1.5 min-h-[40px] px-4 rounded-md border border-[var(--border)] text-xs font-bold text-[var(--ink)] hover:border-[var(--ink)]"
            >
              Go to Scholarships
              <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
            </Link>
          </div>
        ) : (
          <div className="divide-y divide-[var(--border-subtle)]">
            {filtered.map((app) => (
              <div
                key={app.id}
                className="p-5 sm:p-6 flex flex-col md:flex-row md:items-center justify-between gap-4"
              >
                <div className="space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className={`px-2.5 py-0.5 rounded border text-[11px] font-mono font-bold ${getStatusBadgeClass(
                        app.status
                      )}`}
                    >
                      {app.status}
                    </span>
                    {typeof app.unresolvedMissingCount === 'number' &&
                      app.unresolvedMissingCount > 0 && (
                        <span className="px-2.5 py-0.5 rounded border border-amber-600/35 bg-amber-600/10 text-amber-800 dark:text-amber-300 text-[11px] font-mono font-bold">
                          {app.unresolvedMissingCount} Missing Info
                        </span>
                      )}
                  </div>

                  <h2 className="font-serif text-lg font-bold text-[var(--ink)]">
                    {app.scholarship?.title || 'Scholarship Application'}
                  </h2>

                  <p className="text-xs font-mono text-[var(--ink-muted)]">
                    {app.scholarship?.provider || 'External Portal'}
                    {typeof app.completionPercentage === 'number'
                      ? ` · ${app.completionPercentage}% complete`
                      : ''}
                  </p>
                </div>

                <Link
                  href={`/applications/${app.id}/review`}
                  prefetch={false}
                  style={{
                    backgroundColor: 'var(--primary)',
                    color: 'var(--on-primary)',
                  }}
                  className="inline-flex items-center justify-center gap-1.5 min-h-[40px] px-4 rounded-md text-xs font-bold hover:opacity-90 shrink-0"
                >
                  Review & Sign
                  <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                </Link>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}

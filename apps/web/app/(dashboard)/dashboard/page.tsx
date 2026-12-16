'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import {
  ArrowRight,
  CheckCircle2,
  FileText,
  Lock,
  SearchCheck,
  UserCircle2,
} from 'lucide-react';
import {
  DashboardApplicationItem,
  fetchApplications,
  fetchMe,
  getStoredUser,
  StoredAuthUser,
} from '@/lib/auth-client';

export default function DashboardPage() {
  const [authData, setAuthData] = useState<StoredAuthUser | null>(null);
  const [applications, setApplications] = useState<DashboardApplicationItem[]>([]);
  const [isLoadingApps, setIsLoadingApps] = useState(true);
  const [appsError, setAppsError] = useState('');

  useEffect(() => {
    const cached = getStoredUser();
    if (cached) {
      setAuthData(cached);
    }

    fetchMe()
      .then((me) => setAuthData(me))
      .catch(() => {
        // layout handles unauthorized redirect
      });

    fetchApplications()
      .then((items) => {
        setApplications(Array.isArray(items) ? items : []);
        setAppsError('');
      })
      .catch((err) => {
        if (err instanceof Error && err.message !== 'UNAUTHORIZED') {
          setAppsError(err.message);
        }
      })
      .finally(() => setIsLoadingApps(false));
  }, []);

  const firstName = authData?.profile?.firstName || 'Applicant';
  const profileComplete =
    Boolean(authData?.profile?.nationality) &&
    authData?.profile?.nationality !== 'Unknown';
  const awaitingApprovalCount = applications.filter(
    (app) => app.status === 'AWAITING_APPROVAL'
  ).length;

  return (
    <div className="space-y-8">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-6 border-b border-[var(--border)]">
        <div className="space-y-1.5">
          <p className="font-mono text-xs font-semibold uppercase tracking-widest text-[var(--accent-ink)]">
            Applicant Workspace
          </p>
          <h1 className="font-serif text-3xl sm:text-4xl font-bold tracking-tight text-[var(--ink)]">
            Welcome back, {firstName}
          </h1>
          <p className="text-sm text-[var(--ink-2)] max-w-2xl">
            Manage your reusable academic vault, inspect verified scholarship portals, and review AI-filled drafts before signing consent.
          </p>
        </div>

        <Link
          href="/#verify"
          style={{
            backgroundColor: 'var(--primary)',
            color: 'var(--on-primary)',
          }}
          className="inline-flex items-center justify-center gap-2 min-h-[44px] px-5 rounded-md text-sm font-bold shrink-0 hover:opacity-90 transition-opacity"
        >
          <SearchCheck className="w-4 h-4" aria-hidden="true" />
          Verify Scholarship URL
        </Link>
      </div>

      {/* 3-Column Summary Cards */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <article
          style={{
            backgroundColor: 'var(--surface)',
            borderColor: 'var(--border)',
          }}
          className="rounded-lg border border-t-[3px] border-t-[var(--accent)] p-5 space-y-2"
        >
          <div className="flex items-center justify-between text-xs font-mono text-[var(--ink-muted)]">
            <span>APPLICATIONS</span>
            <FileText className="w-4 h-4 text-[var(--accent-ink)]" aria-hidden="true" />
          </div>
          <p className="font-serif text-3xl font-bold text-[var(--ink)] tabular-nums">
            {isLoadingApps ? '—' : applications.length}
          </p>
          <p className="text-xs text-[var(--ink-2)]">
            {awaitingApprovalCount > 0
              ? `${awaitingApprovalCount} awaiting your approval signature`
              : 'No applications waiting for sign-off'}
          </p>
        </article>

        <Link
          href="/profile"
          prefetch={false}
          style={{
            backgroundColor: 'var(--surface)',
            borderColor: 'var(--border)',
          }}
          className="rounded-lg border border-t-[3px] border-t-[var(--accent)] p-5 space-y-2 block hover:border-[var(--ink)] transition-colors"
        >
          <div className="flex items-center justify-between text-xs font-mono text-[var(--ink-muted)]">
            <span>PROFILE VAULT</span>
            <UserCircle2 className="w-4 h-4 text-[var(--accent-ink)]" aria-hidden="true" />
          </div>
          <p className="font-serif text-xl font-bold text-[var(--ink)] flex items-center gap-2">
            {profileComplete ? (
              <>
                <CheckCircle2 className="w-5 h-5 text-emerald-600" aria-hidden="true" />
                Ready for Auto-Fill
              </>
            ) : (
              'Setup Needed'
            )}
          </p>
          <p className="text-xs text-[var(--ink-2)]">
            {profileComplete
              ? 'Nationality and core applicant identity recorded.'
              : 'Complete your nationality, GPA, and transcripts to enable AI auto-fill.'}
          </p>
        </Link>

        <article
          style={{
            backgroundColor: 'var(--surface)',
            borderColor: 'var(--border)',
          }}
          className="rounded-lg border border-t-[3px] border-t-[var(--accent)] p-5 space-y-2"
        >
          <div className="flex items-center justify-between text-xs font-mono text-[var(--ink-muted)]">
            <span>CONSENT LOCK</span>
            <Lock className="w-4 h-4 text-[var(--accent-ink)]" aria-hidden="true" />
          </div>
          <p className="font-serif text-xl font-bold text-[var(--ink)]">
            Human Sign-Off Active
          </p>
          <p className="text-xs text-[var(--ink-2)]">
            AI drafts and fills forms, then pauses cleanly until you explicitly authorize submission.
          </p>
        </article>
      </div>

      {/* Applications List */}
      <section
        style={{
          backgroundColor: 'var(--surface)',
          borderColor: 'var(--border)',
        }}
        className="rounded-lg border overflow-hidden"
      >
        <div className="px-6 py-4 border-b border-[var(--border-subtle)] flex items-center justify-between gap-4">
          <h2 className="font-serif text-xl font-bold text-[var(--ink)]">
            Recent Applications
          </h2>
          <Link
            href="/applications"
            prefetch={false}
            className="text-xs font-mono font-semibold text-[var(--accent-ink)] hover:underline inline-flex items-center gap-1"
          >
            View all
            <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
          </Link>
        </div>

        {appsError ? (
          <div className="p-6 text-sm text-red-700 dark:text-red-300">
            {appsError}
          </div>
        ) : isLoadingApps ? (
          <div className="p-6 text-sm font-mono text-[var(--ink-muted)]">
            Loading applications…
          </div>
        ) : applications.length === 0 ? (
          <div className="p-8 text-center space-y-3">
            <p className="font-serif text-lg font-bold text-[var(--ink)]">
              No scholarship applications started yet
            </p>
            <p className="text-sm text-[var(--ink-2)] max-w-md mx-auto">
              Verify a scholarship URL first, then start an automated application draft matched to your profile.
            </p>
            <div className="pt-1">
              <Link
                href="/#verify"
                style={{
                  borderColor: 'var(--border)',
                  color: 'var(--ink)',
                }}
                className="inline-flex items-center gap-2 min-h-[40px] px-4 rounded-md border text-xs font-bold hover:border-[var(--ink)] transition-colors"
              >
                Inspect a Scholarship Link
                <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
              </Link>
            </div>
          </div>
        ) : (
          <div className="divide-y divide-[var(--border-subtle)]">
            {applications.slice(0, 5).map((app) => (
              <div
                key={app.id}
                className="px-6 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
              >
                <div className="space-y-0.5">
                  <p className="font-serif text-base font-bold text-[var(--ink)]">
                    {app.scholarship?.title || 'Scholarship Application'}
                  </p>
                  <p className="text-xs font-mono text-[var(--ink-muted)]">
                    {app.scholarship?.provider || 'External Portal'} · Status: {app.status}
                  </p>
                </div>
                <div className="flex items-center gap-3">
                  {typeof app.completionPercentage === 'number' && (
                    <span className="text-xs font-mono font-semibold text-[var(--ink-2)] tabular-nums">
                      {app.completionPercentage}% ready
                    </span>
                  )}
                  <Link
                    href={`/applications/${app.id}/review`}
                    prefetch={false}
                    className="inline-flex items-center gap-1.5 min-h-[36px] px-3.5 rounded-md border border-[var(--border)] text-xs font-bold text-[var(--ink)] hover:border-[var(--ink)] transition-colors"
                  >
                    Open
                    <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                  </Link>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}

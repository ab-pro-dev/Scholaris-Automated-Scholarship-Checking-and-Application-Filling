'use client';

import React, { Suspense, useEffect, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  ExternalLink,
  ListChecks,
  Loader2,
  RefreshCw,
  SearchCheck,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import {
  analyzeScholarship,
  createApplication,
  EligibilityResultItem,
  evaluateEligibility,
  extractRequirements,
  getRequirements,
  listScholarships,
  ScholarshipItem,
  ScholarshipRequirementItem,
  VerificationStatus,
  verifyScholarship,
} from '@/lib/scholarships-client';

function getVerificationBadge(status: VerificationStatus) {
  switch (status) {
    case 'VERIFIED':
      return {
        label: 'Verified Portal',
        classes:
          'border-emerald-600/35 bg-emerald-600/10 text-emerald-700 dark:text-emerald-300',
        Icon: ShieldCheck,
      };
    case 'SUSPICIOUS':
      return {
        label: 'Suspicious · Blocked',
        classes:
          'border-red-600/40 bg-red-600/10 text-red-700 dark:text-red-300',
        Icon: ShieldAlert,
      };
    case 'UNVERIFIED':
      return {
        label: 'Unverified',
        classes:
          'border-amber-600/35 bg-amber-600/10 text-amber-800 dark:text-amber-300',
        Icon: AlertTriangle,
      };
    default:
      return {
        label: 'Pending Verification',
        classes:
          'border-[var(--border)] bg-[var(--bg-subtle)] text-[var(--ink-2)]',
        Icon: SearchCheck,
      };
  }
}

function ScholarshipsWorkspaceContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const initialUrl = searchParams.get('url') || '';

  const [urlInput, setUrlInput] = useState(initialUrl);
  const [titleInput, setTitleInput] = useState('');
  const [scholarships, setScholarships] = useState<ScholarshipItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [analyzing, setAnalyzing] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [requirementsById, setRequirementsById] = useState<
    Record<string, ScholarshipRequirementItem[]>
  >({});
  const [eligibilityById, setEligibilityById] = useState<
    Record<string, EligibilityResultItem>
  >({});
  const [statusMessage, setStatusMessage] = useState('');
  const [errorMessage, setErrorMessage] = useState('');

  useEffect(() => {
    if (initialUrl) {
      setUrlInput(initialUrl);
    }
  }, [initialUrl]);

  const loadScholarships = async () => {
    setLoading(true);
    try {
      const items = await listScholarships();
      setScholarships(Array.isArray(items) ? items : []);
      setErrorMessage('');
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Unable to load scholarships.'
      );
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadScholarships();
  }, []);

  const handleAnalyze = async (e: React.FormEvent) => {
    e.preventDefault();
    setStatusMessage('');
    setErrorMessage('');

    const trimmed = urlInput.trim();
    if (!trimmed) {
      setErrorMessage('Please enter a scholarship portal URL.');
      return;
    }

    setAnalyzing(true);
    try {
      const created = await analyzeScholarship({
        url: trimmed,
        title: titleInput.trim() || undefined,
      });
      setUrlInput('');
      setTitleInput('');
      await loadScholarships();
      const scholarship = created.scholarship;
      if (scholarship?.id) {
        setExpandedId(scholarship.id);
      }
      setStatusMessage(`Ingested "${scholarship?.title || trimmed}".`);
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Unable to analyze scholarship URL.'
      );
    } finally {
      setAnalyzing(false);
    }
  };

  const handleVerify = async (item: ScholarshipItem) => {
    setBusyId(item.id);
    setStatusMessage('');
    setErrorMessage('');
    try {
      const updated = await verifyScholarship(item.id);
      setScholarships((prev) =>
        prev.map((s) => (s.id === item.id ? { ...s, ...updated } : s))
      );
      setStatusMessage(
        `Authenticity check completed for "${item.title}": ${updated.verificationStatus}.`
      );
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Verification failed.'
      );
    } finally {
      setBusyId(null);
    }
  };

  const handleExtractRequirements = async (item: ScholarshipItem) => {
    setBusyId(item.id);
    setStatusMessage('');
    setErrorMessage('');
    try {
      const reqs = await extractRequirements(item.id);
      setRequirementsById((prev) => ({
        ...prev,
        [item.id]: Array.isArray(reqs) ? reqs : [],
      }));
      setExpandedId(item.id);
      setStatusMessage(`Extracted requirements for "${item.title}".`);
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Failed to extract requirements.'
      );
    } finally {
      setBusyId(null);
    }
  };

  const handleCheckEligibility = async (item: ScholarshipItem) => {
    setBusyId(item.id);
    setStatusMessage('');
    setErrorMessage('');
    try {
      const result = await evaluateEligibility(item.id);
      setEligibilityById((prev) => ({ ...prev, [item.id]: result }));
      setExpandedId(item.id);
      setStatusMessage(`Eligibility match evaluated for "${item.title}".`);
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Eligibility check failed.'
      );
    } finally {
      setBusyId(null);
    }
  };

  const handleToggleDetails = async (item: ScholarshipItem) => {
    if (expandedId === item.id) {
      setExpandedId(null);
      return;
    }
    setExpandedId(item.id);
    if (!requirementsById[item.id]) {
      try {
        const reqs = await getRequirements(item.id);
        setRequirementsById((prev) => ({
          ...prev,
          [item.id]: Array.isArray(reqs) ? reqs : [],
        }));
      } catch {
        // ignore if none extracted yet
      }
    }
  };

  const handleStartApplication = async (item: ScholarshipItem) => {
    if (item.verificationStatus === 'SUSPICIOUS') {
      setErrorMessage('Suspicious portals are blocked from application creation.');
      return;
    }
    setBusyId(item.id);
    setStatusMessage('');
    setErrorMessage('');
    try {
      const app = await createApplication(item.id);
      router.push(`/applications/${app.id}/review`);
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Unable to start application.'
      );
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-5 border-b border-[var(--border)]">
        <div className="space-y-1">
          <p className="font-mono text-xs font-semibold uppercase tracking-widest text-[var(--accent-ink)]">
            Portal Verification & Eligibility
          </p>
          <h1 className="font-serif text-3xl font-bold tracking-tight text-[var(--ink)]">
            Scholarships Workspace
          </h1>
          <p className="text-sm text-[var(--ink-2)]">
            Ingest any scholarship link, run AI authenticity and eligibility checks, and launch an auto-filled application draft.
          </p>
        </div>

        <button
          type="button"
          onClick={() => void loadScholarships()}
          className="inline-flex items-center gap-1.5 min-h-[40px] px-4 rounded-md border border-[var(--border)] bg-[var(--surface)] text-xs font-mono font-semibold text-[var(--ink-2)] hover:text-[var(--ink)] cursor-pointer shrink-0"
        >
          <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
          Refresh List
        </button>
      </div>

      {/* URL Ingestion Form */}
      <form
        onSubmit={handleAnalyze}
        style={{
          backgroundColor: 'var(--surface)',
          borderColor: 'var(--border)',
        }}
        className="rounded-lg border border-t-[3px] border-t-[var(--accent)] p-6 space-y-4"
      >
        <div className="grid grid-cols-1 lg:grid-cols-[1.6fr_1fr_auto] gap-3 items-end">
          <div className="space-y-1.5">
            <label
              htmlFor="sch-url"
              className="block text-xs font-mono font-semibold text-[var(--ink-2)]"
            >
              Scholarship Portal URL
            </label>
            <input
              id="sch-url"
              type="url"
              required
              value={urlInput}
              onChange={(e) => setUrlInput(e.target.value)}
              placeholder="https://scholarship.university.edu/apply"
              style={{
                backgroundColor: 'var(--bg)',
                borderColor: 'var(--border)',
                color: 'var(--ink)',
              }}
              className="w-full min-h-[44px] px-3.5 rounded-md border text-sm placeholder:text-[var(--ink-muted)] focus:outline-none focus:ring-2 focus:ring-[var(--accent)]"
            />
          </div>

          <div className="space-y-1.5">
            <label
              htmlFor="sch-title"
              className="block text-xs font-mono font-semibold text-[var(--ink-2)]"
            >
              Title (optional)
            </label>
            <input
              id="sch-title"
              type="text"
              value={titleInput}
              onChange={(e) => setTitleInput(e.target.value)}
              placeholder="Auto-detected if blank"
              style={{
                backgroundColor: 'var(--bg)',
                borderColor: 'var(--border)',
                color: 'var(--ink)',
              }}
              className="w-full min-h-[44px] px-3.5 rounded-md border text-sm placeholder:text-[var(--ink-muted)] focus:outline-none focus:ring-2 focus:ring-[var(--accent)]"
            />
          </div>

          <button
            type="submit"
            disabled={analyzing}
            style={{
              backgroundColor: 'var(--primary)',
              color: 'var(--on-primary)',
            }}
            className="inline-flex items-center justify-center gap-2 min-h-[44px] px-5 rounded-md text-sm font-bold cursor-pointer hover:opacity-90 disabled:opacity-60"
          >
            {analyzing ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                Analyzing…
              </>
            ) : (
              <>
                <SearchCheck className="w-4 h-4" aria-hidden="true" />
                Analyze Portal
              </>
            )}
          </button>
        </div>

        {statusMessage && (
          <p className="rounded-md border border-emerald-600/40 bg-emerald-600/10 px-4 py-2.5 text-xs font-semibold text-emerald-700 dark:text-emerald-300 flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
            {statusMessage}
          </p>
        )}

        {errorMessage && (
          <p
            role="alert"
            className="rounded-md border border-red-600/40 bg-red-600/10 px-4 py-2.5 text-xs font-semibold text-red-700 dark:text-red-300"
          >
            {errorMessage}
          </p>
        )}
      </form>

      {/* Scholarships List */}
      {loading ? (
        <div className="py-12 text-center text-sm font-mono text-[var(--ink-muted)]">
          Loading scholarships…
        </div>
      ) : scholarships.length === 0 ? (
        <div
          style={{
            backgroundColor: 'var(--surface)',
            borderColor: 'var(--border)',
          }}
          className="rounded-lg border p-10 text-center space-y-2"
        >
          <p className="font-serif text-xl font-bold text-[var(--ink)]">
            No scholarships analyzed yet
          </p>
          <p className="text-sm text-[var(--ink-2)] max-w-md mx-auto">
            Paste a scholarship URL above to inspect its authenticity, extract application requirements, and check your eligibility.
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {scholarships.map((item) => {
            const badge = getVerificationBadge(item.verificationStatus);
            const BadgeIcon = badge.Icon;
            const isBusy = busyId === item.id;
            const isExpanded = expandedId === item.id;
            const reqs = requirementsById[item.id];
            const eligibility = eligibilityById[item.id];
            const isSuspicious = item.verificationStatus === 'SUSPICIOUS';

            return (
              <article
                key={item.id}
                style={{
                  backgroundColor: 'var(--surface)',
                  borderColor: 'var(--border)',
                }}
                className="rounded-lg border p-5 sm:p-6 space-y-4"
              >
                <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-4">
                  <div className="space-y-1.5 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded border text-xs font-mono font-bold ${badge.classes}`}
                      >
                        <BadgeIcon className="w-3.5 h-3.5" aria-hidden="true" />
                        {badge.label}
                      </span>
                      {typeof item.authenticityScore === 'number' && (
                        <span className="px-2.5 py-0.5 rounded border border-[var(--border)] bg-[var(--bg-subtle)] text-xs font-mono font-semibold text-[var(--ink-2)] tabular-nums">
                          Score: {item.authenticityScore}/100
                        </span>
                      )}
                      {item.fundingType && (
                        <span className="px-2.5 py-0.5 rounded border border-[var(--border-subtle)] text-xs font-mono text-[var(--ink-muted)]">
                          {item.fundingType}
                        </span>
                      )}
                    </div>

                    <h2 className="font-serif text-xl font-bold text-[var(--ink)]">
                      {item.title}
                    </h2>

                    <div className="flex flex-wrap items-center gap-3 text-xs font-mono text-[var(--ink-muted)]">
                      <span>{item.providerName || 'External Provider'}</span>
                      <a
                        href={item.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 text-[var(--accent-ink)] hover:underline break-all"
                      >
                        {item.url}
                        <ExternalLink className="w-3 h-3 shrink-0" aria-hidden="true" />
                      </a>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => void handleVerify(item)}
                      className="inline-flex items-center gap-1.5 min-h-[38px] px-3 rounded-md border border-[var(--border)] text-xs font-bold text-[var(--ink)] hover:border-[var(--ink)] cursor-pointer disabled:opacity-50"
                    >
                      <ShieldCheck className="w-3.5 h-3.5" aria-hidden="true" />
                      Verify
                    </button>

                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => void handleExtractRequirements(item)}
                      className="inline-flex items-center gap-1.5 min-h-[38px] px-3 rounded-md border border-[var(--border)] text-xs font-bold text-[var(--ink)] hover:border-[var(--ink)] cursor-pointer disabled:opacity-50"
                    >
                      <ListChecks className="w-3.5 h-3.5" aria-hidden="true" />
                      Requirements
                    </button>

                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => void handleCheckEligibility(item)}
                      className="inline-flex items-center gap-1.5 min-h-[38px] px-3 rounded-md border border-[var(--border)] text-xs font-bold text-[var(--ink)] hover:border-[var(--ink)] cursor-pointer disabled:opacity-50"
                    >
                      <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
                      Eligibility
                    </button>

                    <button
                      type="button"
                      disabled={isBusy || isSuspicious}
                      onClick={() => void handleStartApplication(item)}
                      style={
                        isSuspicious
                          ? undefined
                          : {
                              backgroundColor: 'var(--primary)',
                              color: 'var(--on-primary)',
                            }
                      }
                      className={`inline-flex items-center gap-1.5 min-h-[38px] px-4 rounded-md text-xs font-bold transition-opacity ${
                        isSuspicious
                          ? 'border border-red-600/35 bg-red-600/10 text-red-700 dark:text-red-300 cursor-not-allowed'
                          : 'cursor-pointer hover:opacity-90 disabled:opacity-50'
                      }`}
                    >
                      {isSuspicious ? 'Blocked' : 'Start AI Application'}
                      {!isSuspicious && (
                        <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                      )}
                    </button>
                  </div>
                </div>

                <div className="pt-2 border-t border-[var(--border-subtle)] flex items-center justify-between">
                  <button
                    type="button"
                    onClick={() => void handleToggleDetails(item)}
                    className="text-xs font-mono font-semibold text-[var(--accent-ink)] hover:underline cursor-pointer"
                  >
                    {isExpanded ? 'Hide requirements & match details' : 'Show requirements & match details'}
                  </button>
                  {isBusy && (
                    <span className="inline-flex items-center gap-1.5 text-xs font-mono text-[var(--ink-muted)]">
                      <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                      Processing…
                    </span>
                  )}
                </div>

                {isExpanded && (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2">
                    <div className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-subtle)] p-4 space-y-2">
                      <p className="font-mono text-xs font-bold text-[var(--ink)]">
                        Extracted Requirements
                      </p>
                      {!reqs || reqs.length === 0 ? (
                        <p className="text-xs text-[var(--ink-muted)]">
                          Click &ldquo;Requirements&rdquo; above to extract portal criteria.
                        </p>
                      ) : (
                        <ul className="space-y-1.5 text-xs text-[var(--ink-2)]">
                          {reqs.map((r) => (
                            <li key={r.id}>
                              • <strong className="text-[var(--ink)]">{r.title}</strong>
                              {r.isMandatory ? ' (Mandatory)' : ''}
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>

                    <div className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-subtle)] p-4 space-y-2">
                      <p className="font-mono text-xs font-bold text-[var(--ink)]">
                        Eligibility Match
                      </p>
                      {!eligibility ? (
                        <p className="text-xs text-[var(--ink-muted)]">
                          Click &ldquo;Eligibility&rdquo; above to score this portal against your applicant profile.
                        </p>
                      ) : (
                        <div className="space-y-1.5 text-xs text-[var(--ink-2)]">
                          <p className="font-mono font-bold text-[var(--accent-ink)]">
                            Score: {eligibility.overallScore ?? '—'}% · {eligibility.status || 'EVALUATED'}
                          </p>
                          {eligibility.summary && <p>{eligibility.summary}</p>}
                        </div>
                      )}
                    </div>
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}

export default function ScholarshipsPage() {
  return (
    <Suspense
      fallback={
        <div className="py-12 text-center text-sm font-mono text-[var(--ink-muted)]">
          Loading scholarships workspace…
        </div>
      }
    >
      <ScholarshipsWorkspaceContent />
    </Suspense>
  );
}

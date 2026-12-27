'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { isSubmissionApprovalFresh, SUBMISSION_APPROVAL_MS } from '@scholaris/shared';
import Link from 'next/link';
import { PortalViewer } from '@/components/portal-viewer';
import { useParams } from 'next/navigation';
import {
  ArrowLeft,
  CheckCircle2,
  Loader2,
  Lock,
  Save,
  Send,
  Sparkles,
} from 'lucide-react';
import {
  ApplicationReviewData,
  approveApplicationSubmission,
  confirmFormRead,
  declineFormRead,
  draftApplicationEssay,
  getApplicationReview,
  getApplicationSubmissionStatus,
  matchApplicationFields,
  requestFormPreview,
  retryFormCheck,
  resolveMissingInfoItem,
  SubmissionStatusData,
  submitApprovedApplication,
  updateFieldMapping,
} from '@/lib/applications-client';

function getSourceBadgeClass(source?: string | null): string {
  switch (source) {
    case 'PROFILE':
      return 'border-emerald-600/35 bg-emerald-600/10 text-emerald-700 dark:text-emerald-300';
    case 'DOCUMENT':
      return 'border-sky-600/35 bg-sky-600/10 text-sky-700 dark:text-sky-300';
    case 'AI_DRAFT':
      return 'border-amber-600/35 bg-amber-600/10 text-amber-800 dark:text-amber-300';
    default:
      return 'border-[var(--border)] bg-[var(--bg-subtle)] text-[var(--ink-2)]';
  }
}

export default function ApplicationReviewPage() {
  const params = useParams<{ id: string }>();
  const applicationId = params?.id || '';

  const [review, setReview] = useState<ApplicationReviewData | null>(null);
  const [submissionStatus, setSubmissionStatus] =
    useState<SubmissionStatusData | null>(null);
  const [loading, setLoading] = useState(true);
  const [busyAction, setBusyAction] = useState('');
  const [statusMessage, setStatusMessage] = useState('');
  const [errorMessage, setErrorMessage] = useState('');

  // Inline edits
  const [fieldDrafts, setFieldDrafts] = useState<Record<string, string>>({});
  const [missingDrafts, setMissingDrafts] = useState<Record<string, string>>({});

  // Essay assistant
  const [essayPrompt, setEssayPrompt] = useState('');
  const [essayTone, setEssayTone] = useState<
    'ACADEMIC' | 'MOTIVATIONAL' | 'PROFESSIONAL' | 'PERSONAL'
  >('ACADEMIC');
  const [essayWordLimit, setEssayWordLimit] = useState('350');
  const [essayOutput, setEssayOutput] = useState('');

  // Consent gate
  const [consentChecked, setConsentChecked] = useState(false);
  const [consentSignature, setConsentSignature] = useState('');

  const loadReview = useCallback(async ({ preserveDrafts = false } = {}) => {
    if (!applicationId) return;
    setLoading(true);
    try {
      const data = await getApplicationReview(applicationId);
      setReview(data);

      const allFields = (data.sections || []).flatMap((s) => s.fields || []);
      const nextFieldDrafts: Record<string, string> = {};
      for (const f of allFields) {
        nextFieldDrafts[f.fieldId] = f.mappedValue || '';
      }
      if (!preserveDrafts) setFieldDrafts(nextFieldDrafts);

      const nextMissingDrafts: Record<string, string> = {};
      for (const m of data.unresolvedMissingItems || []) {
        nextMissingDrafts[m.id] = m.userResponse || '';
      }
      if (!preserveDrafts) setMissingDrafts(nextMissingDrafts);

      try {
        const sub = await getApplicationSubmissionStatus(applicationId);
        setSubmissionStatus(sub);
      } catch {
        // optional
      }

      setErrorMessage('');
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Unable to load application review.'
      );
    } finally {
      setLoading(false);
    }
  }, [applicationId]);

  useEffect(() => {
    void loadReview();
  }, [loadReview]);

  useEffect(() => {
    if (!review || review.applicationId !== applicationId ||
        (review.status !== 'PREPARING' && review.status !== 'SUBMITTING' && !review.matchingPending)) return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout>;
    let checks = 0;
    const poll = async () => {
      try {
        const current = await getApplicationReview(applicationId);
        if (cancelled) return;
        if (current.status !== review.status || current.matchingPending !== review.matchingPending ||
            current.fillStatus !== review.fillStatus) {
          await loadReview();
          return;
        }
        if (++checks >= 20) {
          setErrorMessage('This is taking longer than expected. Refresh to check again.');
          return;
        }
        timer = setTimeout(poll, 3000);
      } catch {
        if (!cancelled) setErrorMessage('Could not check application progress. Refresh to try again.');
      }
    };
    timer = setTimeout(poll, 3000);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [applicationId, review, loadReview]);

  const approvedAt = review?.userApprovedAt;
  const [expiredSignature, setExpiredSignature] = useState<string>();
  useEffect(() => {
    if (review?.status !== 'AWAITING_APPROVAL' || !approvedAt ||
        review.applicationId !== applicationId || busyAction || expiredSignature === approvedAt) return;
    const delay = Date.parse(approvedAt) + SUBMISSION_APPROVAL_MS - Date.now();
    if (!Number.isFinite(delay) || delay > SUBMISSION_APPROVAL_MS ||
        (delay <= 0 && review.summary.canAuthorizeSubmission)) return;
    const timer = window.setTimeout(() => {
      setExpiredSignature(approvedAt);
      // The server disables signing while approval is fresh. Recheck the
      // preview and eligibility instead of enabling consent from a timer.
      void loadReview({ preserveDrafts: true });
    }, delay + 1);
    return () => window.clearTimeout(timer);
  }, [applicationId, approvedAt, busyAction, expiredSignature, loadReview, review]);

  const handleRetryCheck = async () => {
    if (!review?.pausedSessionId || busyAction) return;
    setBusyAction('retry');
    setErrorMessage('');
    try {
      const result = await retryFormCheck(review.pausedSessionId);
      await loadReview();
      if (!result.dispatched) setStatusMessage(result.message);
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : 'Could not restart the form check.');
    } finally {
      setBusyAction('');
    }
  };

  const handleRunMatch = async () => {
    setBusyAction('match');
    setStatusMessage('');
    setErrorMessage('');
    try {
      await matchApplicationFields(applicationId);
      await loadReview();
      setStatusMessage('AI field matching completed.');
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Field matching failed.'
      );
    } finally {
      setBusyAction('');
    }
  };

  const handleSaveField = async (fieldId: string) => {
    setBusyAction(`field-${fieldId}`);
    setStatusMessage('');
    setErrorMessage('');
    try {
      await updateFieldMapping(applicationId, {
        fieldId,
        mappedValue: fieldDrafts[fieldId] ?? '',
      });
      await loadReview();
      setStatusMessage('Field value updated.');
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Failed to update field.'
      );
    } finally {
      setBusyAction('');
    }
  };

  const handleResolveMissing = async (infoId: string) => {
    const response = (missingDrafts[infoId] || '').trim();
    if (!response) {
      setErrorMessage('Please enter a response before saving.');
      return;
    }
    setBusyAction(`missing-${infoId}`);
    setStatusMessage('');
    setErrorMessage('');
    try {
      await resolveMissingInfoItem(applicationId, infoId, response);
      await loadReview();
      setStatusMessage('Missing information resolved.');
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Failed to resolve missing item.'
      );
    } finally {
      setBusyAction('');
    }
  };

  const handleDraftEssay = async (e: React.FormEvent) => {
    e.preventDefault();
    if (essayPrompt.trim().length < 5) {
      setErrorMessage('Please enter an essay prompt (at least 5 characters).');
      return;
    }
    setBusyAction('essay');
    setStatusMessage('');
    setErrorMessage('');
    try {
      const result = await draftApplicationEssay(applicationId, {
        prompt: essayPrompt.trim(),
        targetTone: essayTone,
        wordLimit: essayWordLimit ? Number(essayWordLimit) : undefined,
      });
      setEssayOutput(
        result.draft || result.content || result.essay || JSON.stringify(result)
      );
      setStatusMessage('AI essay draft generated from your verified profile.');
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Failed to generate essay draft.'
      );
    } finally {
      setBusyAction('');
    }
  };

  const handlePreview = async () => {
    setBusyAction('preview');
    setStatusMessage('');
    setErrorMessage('');
    try {
      await requestFormPreview(applicationId);
      setConsentChecked(false);
      setConsentSignature('');
      await loadReview();
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Could not prepare a preview. Please retry.');
    } finally {
      setBusyAction('');
    }
  };

  const handleApprove = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!consentChecked || consentSignature.trim().length < 3) {
      setErrorMessage(
        'Check the consent box and enter your full name signature to authorize.'
      );
      return;
    }
    setBusyAction('approve');
    setStatusMessage('');
    setErrorMessage('');
    try {
      if (!review?.previewJobId) throw new Error('Refresh your form preview before signing.');
      await approveApplicationSubmission(applicationId, consentSignature.trim(), review.previewJobId);
      setConsentChecked(false);
      setConsentSignature('');
      await loadReview();
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Authorization failed.'
      );
    } finally {
      setBusyAction('');
    }
  };

  const handleSubmit = async () => {
    setBusyAction('submit');
    setStatusMessage('');
    setErrorMessage('');
    try {
      await submitApprovedApplication(applicationId);
      await loadReview();
      setStatusMessage('');
    } catch (err) {
      await loadReview();
      setErrorMessage(
        err instanceof Error ? err.message : 'Submission failed.'
      );
    } finally {
      setBusyAction('');
    }
  };

  if (loading) {
    return (
      <div className="py-16 flex items-center justify-center gap-2 text-sm font-mono text-[var(--ink-muted)]">
        <Loader2 className="w-4 h-4 animate-spin text-[var(--accent)]" aria-hidden="true" />
        Loading application review…
      </div>
    );
  }

  if (!review) {
    return (
      <div className="space-y-4">
        <Link
          href="/applications"
          prefetch={false}
          className="inline-flex items-center gap-1.5 text-xs font-mono font-semibold text-[var(--ink-muted)] hover:text-[var(--ink)]"
        >
          <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
          Back to Applications
        </Link>
        <p className="rounded-md border border-red-600/40 bg-red-600/10 px-4 py-3 text-sm text-red-700 dark:text-red-300">
          {errorMessage || 'Application not found.'}
        </p>
      </div>
    );
  }

  if (review.handoff && review.applicationId === applicationId) {
    const handoff = review.handoff;
    return (
      <section className="max-w-xl space-y-4">
        <h1 className="font-serif text-3xl font-bold">Read the application form?</h1>
        <p className="break-words">{review.scholarship?.title} · {handoff.origin}</p>
        <p className="leading-relaxed text-[var(--ink-2)]">
          The private browser is paused. Scholaris can read the field names, types and requirements once,
          then close the browser. It won’t copy your answers, fill in fields or submit the application.
        </p>
        <div className="flex flex-wrap gap-3">
        {(['read', 'decline'] as const).map(action => (
        <button key={action} type="button" disabled={Boolean(busyAction)} onClick={async () => {
          setBusyAction(action);
          setErrorMessage('');
          try {
            if (action === 'read') await confirmFormRead(handoff);
            else await declineFormRead(handoff.id);
            await loadReview();
          } catch {
            setErrorMessage('We couldn’t confirm the result. Refresh the status before continuing.');
          } finally { setBusyAction(''); }
        }} className={`min-h-[44px] rounded-md px-4 font-semibold disabled:opacity-50 ${action === 'read'
          ? 'bg-[var(--primary)] text-[var(--on-primary)]' : 'border border-[var(--border)]'}`}>
          {action === 'read' ? (busyAction === 'read' ? 'Reading form…' : 'Read form fields once')
            : (busyAction === 'decline' ? 'Closing…' : 'Close without reading')}
        </button>
        ))}
        </div>
        {errorMessage && <p role="alert">{errorMessage}</p>}
        <button type="button" disabled={Boolean(busyAction)} onClick={() => void loadReview()}
          className="block min-h-[44px] underline">Refresh status</button>
      </section>
    );
  }

  if (review.matchingPending || review.status === 'PREPARING' ||
      (review.status === 'REQUIRES_MANUAL_ACTION' && review.summary.totalFieldsCount === 0)) {
    const preparing = review.status === 'PREPARING';
    return (
      <section className="max-w-2xl space-y-4">
        <Link href="/applications" className="inline-flex items-center gap-2 text-sm underline">
          <ArrowLeft className="h-4 w-4" aria-hidden="true" /> Back to Applications
        </Link>
        <h1 className="font-serif text-3xl font-bold">{review.scholarship?.title}</h1>
        <p role="status" className="text-sm leading-relaxed text-[var(--ink-2)]">
          {review.fillStatus === 'QUEUED'
            ? 'Your preview is queued. You can return later to check its progress.'
            : review.fillStatus === 'ACTIVE'
            ? 'Preparing a private preview with your saved answers. Nothing will be submitted.'
            : review.matchingPending
            ? 'Matching the form to your saved profile and checking which answers are missing. You can return later.'
            : preparing
            ? 'Checking the portal for application fields. We’ll check for updates for one minute. You can also return later.'
            : review.pausedSessionId
            ? 'The portal asked for verification, so Scholaris closed its browser. Sign in or complete verification directly on the portal. If the form requires a login, finish your application there.'
            : 'Scholaris could not read the form. Check the portal for a login prompt or other required steps.'}
        </p>
        {review.applicationId === applicationId && review.pausedSessionId && review.pilotViewer && (
          <PortalViewer key={review.pausedSessionId} origin={review.pilotViewer} applicationId={applicationId}
            pauseId={review.pausedSessionId} refresh={loadReview} />
        )}
        {review.portalUrl && (
          <div className="space-y-3">
            <a href={review.portalUrl} target="_blank" rel="noopener noreferrer"
              className="inline-flex min-h-[44px] items-center rounded-md bg-[var(--primary)] px-4 text-sm font-semibold text-[var(--on-primary)]">
              Open scholarship portal (new tab)
            </a>
            {review.pausedSessionId && (
              <>
                <p className="text-sm leading-relaxed text-[var(--ink-2)]">
                  Check again only if the form is now public. A new check cannot use your login, cookies or verification codes.
                </p>
                <button type="button" disabled={Boolean(busyAction)} onClick={() => void handleRetryCheck()}
                  className="min-h-[44px] rounded-md border border-[var(--border)] px-4 text-sm font-semibold disabled:opacity-50">
                  {busyAction === 'retry' ? 'Requesting check…' : 'Check form again'}
                </button>
              </>
            )}
          </div>
        )}
        {preparing && statusMessage && <p role="status">{statusMessage}</p>}
        {errorMessage && <p role="alert">{errorMessage}</p>}
        <button type="button" className="min-h-[44px] text-sm font-semibold underline" onClick={() => void loadReview()}>
          Refresh status
        </button>
      </section>
    );
  }

  const awaiting = review.status === 'AWAITING_APPROVAL';
  const isApproved = awaiting && review.previewJobId && approvedAt && expiredSignature !== approvedAt && isSubmissionApprovalFresh(approvedAt);
  const canRenew = awaiting && !isApproved && review.summary.unresolvedCount === 0;
  const isSubmitted = review.status === 'SUBMITTED';
  const screenshotUrl = review.fillStatus === 'COMPLETED' ? review.previewScreenshotUrl : null;
  const allMappedFields = (review.sections || []).flatMap((s) => s.fields || []);
  const unsaved = allMappedFields.some(field =>
    (fieldDrafts[field.fieldId] ?? '') !== (field.mappedValue ?? ''));
  const ready = (review.status === 'READY_FOR_REVIEW' || (awaiting && !review.previewJobId)) && !review.summary.unresolvedCount;
  const canPreview = ready && !unsaved && allMappedFields.some(field => field.mappedValue?.trim()) &&
    allMappedFields.every(field => !field.isRequired || field.mappedValue?.trim());

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-5 border-b border-[var(--border)]">
        <div className="space-y-2">
          <Link
            href="/applications"
            prefetch={false}
            className="inline-flex items-center gap-1.5 text-xs font-mono font-semibold text-[var(--ink-muted)] hover:text-[var(--ink)]"
          >
            <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
            Back to Applications
          </Link>
          <h1 className="font-serif text-3xl font-bold tracking-tight text-[var(--ink)]">
            {review.scholarship?.title || 'Application Review'}
          </h1>
          <p className="text-xs font-mono text-[var(--ink-muted)]">
            Status: {review.status} · Unresolved Mandatory Items: {review.summary?.unresolvedCount ?? 0}
          </p>
        </div>

        <button
          type="button"
          disabled={Boolean(busyAction) || !allMappedFields.length ||
            !['DRAFT', 'WAITING_FOR_INPUT', 'READY_FOR_REVIEW'].includes(review.status)}
          onClick={() => void handleRunMatch()}
          style={{
            backgroundColor: 'var(--primary)',
            color: 'var(--on-primary)',
          }}
          className="inline-flex items-center justify-center gap-2 min-h-[42px] px-4 rounded-md text-xs font-bold cursor-pointer hover:opacity-90 disabled:opacity-50 shrink-0"
        >
          {busyAction === 'match' ? (
            <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
          ) : (
            <Sparkles className="w-4 h-4" aria-hidden="true" />
          )}
          Run AI Field Match
        </button>
      </div>

      {review.status === 'SUBMITTING' && (
        <p role="status" className="text-sm text-[var(--ink-2)]">
          Checking your approved answers and documents. This page will update automatically.
        </p>
      )}
      {submissionStatus?.jobStatus === 'FAILED' && review.status === 'READY_FOR_REVIEW' && !errorMessage && (
        <p role="alert" className="rounded-md border border-amber-600/40 bg-amber-600/10 px-4 py-3 text-sm text-[var(--ink)]">
          Submission stopped before the final click. Check the portal and refresh your preview before signing again.
        </p>
      )}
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

      {/* Missing Information Queue */}
      {review.unresolvedMissingItems && review.unresolvedMissingItems.length > 0 && (
        <section
          style={{
            backgroundColor: 'var(--surface)',
            borderColor: 'var(--border)',
          }}
          className="rounded-lg border border-l-[3px] border-l-[var(--accent)] p-6 space-y-4"
        >
          <h2 className="font-serif text-xl font-bold text-[var(--ink)]">
            Missing Information Queue
          </h2>
          <div className="space-y-3">
            {review.unresolvedMissingItems.map((item) => (
              <div
                key={item.id}
                className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-subtle)] p-4 space-y-2"
              >
                <div className="flex items-center justify-between gap-2">
                  <p className="font-serif text-sm font-bold text-[var(--ink)]">
                    {item.prompt || item.fieldLabel || 'Additional Information'}
                  </p>
                  <span className="text-[11px] font-mono font-bold text-[var(--accent-ink)]">
                    {item.isResolved ? 'RESOLVED' : 'MANDATORY'}
                  </span>
                </div>
                <div className="flex flex-col sm:flex-row gap-2">
                  <input
                    type="text"
                    value={missingDrafts[item.id] || ''}
                    onChange={(e) =>
                      setMissingDrafts((prev) => ({
                        ...prev,
                        [item.id]: e.target.value,
                      }))
                    }
                    placeholder="Enter verified value…"
                    style={{
                      backgroundColor: 'var(--surface)',
                      borderColor: 'var(--border)',
                      color: 'var(--ink)',
                    }}
                    className="flex-1 min-h-[40px] px-3 rounded-md border text-sm"
                  />
                  <button
                    type="button"
                    disabled={Boolean(busyAction)}
                    onClick={() => void handleResolveMissing(item.id)}
                    className="inline-flex items-center justify-center gap-1.5 min-h-[40px] px-4 rounded-md border border-[var(--border)] bg-[var(--surface)] text-xs font-bold text-[var(--ink)] hover:border-[var(--ink)] cursor-pointer"
                  >
                    <Save className="w-3.5 h-3.5" aria-hidden="true" />
                    Save Answer
                  </button>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Mapped Fields & Provenance */}
      <section
        style={{
          backgroundColor: 'var(--surface)',
          borderColor: 'var(--border)',
        }}
        className="rounded-lg border overflow-hidden"
      >
        <div className="px-6 py-4 border-b border-[var(--border-subtle)]">
          <h2 className="font-serif text-xl font-bold text-[var(--ink)]">
            Mapped Portal Fields & Source Provenance
          </h2>
        </div>

        {allMappedFields.length === 0 ? (
          <div className="p-6 text-sm text-[var(--ink-2)]">
            No portal fields were saved. Start this application again from Scholarships to retry extraction.
          </div>
        ) : (
          <div className="divide-y divide-[var(--border-subtle)]">
            {allMappedFields.map((field) => (
              <div
                key={field.fieldId}
                className="p-5 flex flex-col lg:flex-row lg:items-center gap-3 justify-between"
              >
                <div className="space-y-1 min-w-[14rem]">
                  <div className="flex items-center gap-2">
                    <span
                      className={`px-2 py-0.5 rounded border text-[11px] font-mono font-bold ${getSourceBadgeClass(
                        field.sourceType
                      )}`}
                    >
                      {field.sourceType || 'USER_INPUT'}
                    </span>
                  </div>
                  <p className="font-serif text-sm font-bold text-[var(--ink)]">
                    {field.label || field.fieldKey || 'Portal Field'}
                  </p>
                </div>

                <div className="flex flex-1 gap-2">
                  <input
                    type="text"
                    aria-label={field.label || field.fieldKey || 'Portal field'}
                    value={fieldDrafts[field.fieldId] ?? ''}
                    onChange={(e) =>
                      setFieldDrafts((prev) => ({
                        ...prev,
                        [field.fieldId]: e.target.value,
                      }))
                    }
                    style={{
                      backgroundColor: 'var(--bg)',
                      borderColor: 'var(--border)',
                      color: 'var(--ink)',
                    }}
                    className="flex-1 min-h-[40px] px-3 rounded-md border text-sm"
                  />
                  <button
                    type="button"
                    disabled={Boolean(busyAction)}
                    onClick={() => void handleSaveField(field.fieldId)}
                    className="inline-flex items-center gap-1.5 min-h-[40px] px-3.5 rounded-md border border-[var(--border)] text-xs font-bold text-[var(--ink)] hover:border-[var(--ink)] cursor-pointer"
                  >
                    <Save className="w-3.5 h-3.5" aria-hidden="true" />
                    Save
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* AI Essay Drafting Assistant + Portal Snapshot */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <form
          onSubmit={handleDraftEssay}
          style={{
            backgroundColor: 'var(--surface)',
            borderColor: 'var(--border)',
          }}
          className="rounded-lg border p-6 space-y-4"
        >
          <h2 className="font-serif text-xl font-bold text-[var(--ink)]">
            AI Essay Drafting Assistant
          </h2>
          <div className="space-y-1.5">
            <label
              htmlFor="essay-prompt"
              className="block text-xs font-mono font-semibold text-[var(--ink-2)]"
            >
              Portal Essay Prompt
            </label>
            <textarea
              id="essay-prompt"
              rows={3}
              value={essayPrompt}
              onChange={(e) => setEssayPrompt(e.target.value)}
              placeholder="Paste the scholarship motivation or statement prompt…"
              style={{
                backgroundColor: 'var(--bg)',
                borderColor: 'var(--border)',
                color: 'var(--ink)',
              }}
              className="w-full p-3 rounded-md border text-sm"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label
                htmlFor="essay-tone"
                className="block text-xs font-mono font-semibold text-[var(--ink-2)] mb-1"
              >
                Tone
              </label>
              <select
                id="essay-tone"
                value={essayTone}
                onChange={(e) =>
                  setEssayTone(
                    e.target.value as
                      | 'ACADEMIC'
                      | 'MOTIVATIONAL'
                      | 'PROFESSIONAL'
                      | 'PERSONAL'
                  )
                }
                style={{
                  backgroundColor: 'var(--bg)',
                  borderColor: 'var(--border)',
                  color: 'var(--ink)',
                }}
                className="w-full min-h-[40px] px-3 rounded-md border text-sm"
              >
                <option value="ACADEMIC">Academic</option>
                <option value="MOTIVATIONAL">Motivational</option>
                <option value="PROFESSIONAL">Professional</option>
                <option value="PERSONAL">Personal</option>
              </select>
            </div>
            <div>
              <label
                htmlFor="essay-words"
                className="block text-xs font-mono font-semibold text-[var(--ink-2)] mb-1"
              >
                Word limit
              </label>
              <input
                id="essay-words"
                type="number"
                min={50}
                max={1500}
                value={essayWordLimit}
                onChange={(e) => setEssayWordLimit(e.target.value)}
                style={{
                  backgroundColor: 'var(--bg)',
                  borderColor: 'var(--border)',
                  color: 'var(--ink)',
                }}
                className="w-full min-h-[40px] px-3 rounded-md border text-sm"
              />
            </div>
          </div>

          <button
            type="submit"
            disabled={Boolean(busyAction)}
            style={{
              backgroundColor: 'var(--primary)',
              color: 'var(--on-primary)',
            }}
            className="inline-flex items-center gap-2 min-h-[40px] px-4 rounded-md text-xs font-bold cursor-pointer hover:opacity-90"
          >
            <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
            {busyAction === 'essay' ? 'Drafting…' : 'Generate AI Draft'}
          </button>

          {essayOutput && (
            <textarea
              rows={6}
              value={essayOutput}
              onChange={(e) => setEssayOutput(e.target.value)}
              aria-label="Generated essay draft"
              style={{
                backgroundColor: 'var(--bg-subtle)',
                borderColor: 'var(--border)',
                color: 'var(--ink)',
              }}
              className="w-full p-3 rounded-md border text-sm leading-relaxed"
            />
          )}
        </form>

        {(ready || screenshotUrl) && (
          <section className="space-y-4 rounded-lg border border-[var(--border)] bg-[var(--surface)] p-5">
            <h2 className="font-serif text-xl font-bold text-[var(--ink)]">Form preview</h2>
            <p className="text-sm leading-relaxed text-[var(--ink-2)]">
              Check how your saved answers look on the form. This private preview does not save or submit anything on the portal.
            </p>
            {ready && (
              <button type="button" onClick={() => void handlePreview()} disabled={!canPreview || Boolean(busyAction)}
                className="min-h-[44px] rounded-md bg-[var(--primary)] px-4 py-2 text-sm font-semibold text-[var(--on-primary)] disabled:opacity-50">
                {busyAction === 'preview' ? 'Requesting preview…' : review.fillStatus ? 'Refresh preview' : 'Preview filled form'}
              </button>
            )}
            <p role="status" className="text-sm text-[var(--ink-2)]">
              {unsaved ? 'Save your edits before previewing or signing.'
                : review.fillStatus === 'FAILED' ? 'Preview failed. Check your answers and the portal, then retry.'
                : review.fillStatus === 'STALE' ? 'This preview is out of date. Refresh it before signing.'
                : review.fillStatus === 'COMPLETED' && !screenshotUrl ? 'Preview unavailable. Try refreshing the preview.'
                : ready && !canPreview ? 'Save all required answers before previewing.' : ''}
            </p>
            {screenshotUrl && !unsaved && (
              <div className="max-h-[70vh] overflow-auto rounded-md border border-[var(--border)]" tabIndex={0} aria-label="Filled form preview">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={screenshotUrl} alt="Portal form with your saved answers" className="min-w-[720px] w-full" />
              </div>
            )}
          </section>
        )}

        {/* Mandatory Consent Gate */}
        <section
          style={{
            backgroundColor: 'var(--surface)',
            borderColor: 'var(--border)',
          }}
          className="rounded-lg border border-t-[3px] border-t-[var(--accent)] p-6 space-y-5"
        >
          <div className="space-y-1">
            <h2 className="font-serif text-xl font-bold text-[var(--ink)] flex items-center gap-2">
              <Lock className="w-4 h-4 text-[var(--accent-ink)]" aria-hidden="true" />
              Mandatory Consent & Submission Gate
            </h2>
            <p className="text-xs text-[var(--ink-2)]">
              Scholaris never submits externally without your explicit digital signature.
            </p>
          </div>

          {submissionStatus && (
            <div className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-subtle)] p-3 text-xs font-mono text-[var(--ink-2)] space-y-1">
              <p>Submission Status: {submissionStatus.status}</p>
              {submissionStatus.confirmationCode && (
                <p>Confirmation Code: {submissionStatus.confirmationCode}</p>
              )}
            </div>
          )}

          {review.status === 'REQUIRES_MANUAL_ACTION' ? (
            <p role="alert">Check the portal directly before trying again. Scholaris could not confirm the outcome.</p>
          ) : isSubmitted || review.status === 'SUBMITTING' ? (
            <p role="status" className="text-sm text-[var(--ink-2)]">
              {isSubmitted ? 'Application submitted.' : 'Submission in progress. Refresh to check the result.'}
            </p>
          ) : !isApproved ? (
            <form onSubmit={handleApprove} className="space-y-4">
              <p role="status" className="text-sm text-[var(--ink-2)]">
                {!review.previewJobId ? 'Prepare a current preview before signing. ' :
                  canRenew && 'Your approval is no longer valid. Review and sign again. '}
                Your signature authorizes submission for {SUBMISSION_APPROVAL_MS / 60000} minutes.
              </p>
              <label className="flex items-start gap-2.5 text-xs text-[var(--ink-2)] cursor-pointer">
                <input
                  type="checkbox"
                  checked={consentChecked}
                  onChange={(e) => setConsentChecked(e.target.checked)}
                  className="mt-0.5"
                />
                <span>
                  I reviewed this preview and its documents. I authorize Scholaris to submit these answers and files.
                </span>
              </label>

              <div>
                <label
                  htmlFor="consent-sig"
                  className="block text-xs font-mono font-semibold text-[var(--ink-2)] mb-1"
                >
                  Digital Signature (Full Name)
                </label>
                <input
                  id="consent-sig"
                  type="text"
                  value={consentSignature}
                  onChange={(e) => setConsentSignature(e.target.value)}
                  placeholder="Type your full legal name"
                  style={{
                    backgroundColor: 'var(--bg)',
                    borderColor: 'var(--border)',
                    color: 'var(--ink)',
                  }}
                  className="w-full min-h-[42px] px-3.5 rounded-md border text-sm"
                />
              </div>

              <button
                type="submit"
                disabled={unsaved || Boolean(busyAction) || !review.previewJobId || !review.summary.canAuthorizeSubmission}
                style={{
                  backgroundColor: 'var(--primary)',
                  color: 'var(--on-primary)',
                }}
                className="w-full min-h-[44px] px-5 rounded-md text-sm font-bold cursor-pointer hover:opacity-90 disabled:opacity-50"
              >
                {busyAction === 'approve'
                  ? 'Recording Consent…'
                  : 'Sign Digital Consent'}
              </button>
            </form>
          ) : (
            <div className="space-y-3">
              <p className="rounded-md border border-emerald-600/35 bg-emerald-600/10 px-3.5 py-2.5 text-xs font-semibold text-emerald-700 dark:text-emerald-300">
                Approval expires at {new Date(Date.parse(approvedAt) + SUBMISSION_APPROVAL_MS).toLocaleTimeString()}.
              </p>
              <button
                type="button"
                disabled={Boolean(busyAction) || unsaved || isSubmitted}
                onClick={() => void handleSubmit()}
                style={{
                  backgroundColor: 'var(--primary)',
                  color: 'var(--on-primary)',
                }}
                className="w-full min-h-[44px] px-5 rounded-md text-sm font-bold inline-flex items-center justify-center gap-2 cursor-pointer hover:opacity-90 disabled:opacity-50"
              >
                <Send className="w-4 h-4" aria-hidden="true" />
                Submit Approved Application
              </button>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}

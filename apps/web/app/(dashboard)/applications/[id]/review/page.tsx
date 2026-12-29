'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { isSubmissionApprovalFresh, SUBMISSION_APPROVAL_MS } from '@scholaris/shared';
import Link from 'next/link';
import { PortalViewer } from '@/components/portal-viewer';
import { useParams } from 'next/navigation';
import {
  ArrowLeft,
  Loader2,
  Lock,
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
  describeFieldMatch,
  requestFormPreview,
  retryFormCheck,
  resolveMissingInfoItem,
  SubmissionStatusData,
  submitApprovedApplication,
  updateFieldMapping,
} from '@/lib/applications-client';

import { statusLabel } from '@/lib/dashboard-actions';
import { Answer, DocumentList, useReviewFiles } from './answers';
import './review.css';

export default function ApplicationReviewPage() {
  const { id } = useParams<{ id: string }>();
  return <Review key={id} applicationId={id} />;
}

function Review({ applicationId }: { applicationId: string }) {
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
  const [essayOpen, setEssayOpen] = useState(false);

  // Consent gate
  const [consentChecked, setConsentChecked] = useState(false);
  const [consentSignature, setConsentSignature] = useState('');

  const [imageReady, setImageReady] = useState(false);
  const [imageFailed, setImageFailed] = useState(false);
  const [loadFailed, setLoadFailed] = useState(false);
  const fields = (review?.sections ?? []).flatMap(section => section.fields);
  const missing = review?.unresolvedMissingItems ?? [];
  const needsFiles = fields.some(f => f.fieldType === 'FILE') || missing.some(m => m.category === 'DOCUMENT_UPLOAD');
  const vault = useReviewFiles(needsFiles);

  const loadReview = useCallback(async () => {
    if (!applicationId) return;
    setLoading(true);
    try {
      const data = await getApplicationReview(applicationId);
      if (data.applicationId !== applicationId) throw new Error('Could not verify this application.');
      setReview(data);
      setLoadFailed(false);
      setConsentChecked(false);
      setConsentSignature('');
      setImageReady(false);
      setImageFailed(false);
      setSubmissionStatus(null);
      try {
        const sub = await getApplicationSubmissionStatus(applicationId);
        setSubmissionStatus(sub);
      } catch {
        // optional
      }

      setErrorMessage('');
    } catch (err) {
      setLoadFailed(true);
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
      void loadReview();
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

  useEffect(() => {
    if (errorMessage) document.getElementById('review-error')?.focus();
  }, [errorMessage]);

  const handleRunMatch = async () => {
    if (!editable || busy || unsaved) return;
    setBusyAction('match');
    setStatusMessage('');
    setErrorMessage('');
    try {
      const summary = await matchApplicationFields(applicationId);
      await loadReview();
      setStatusMessage(describeFieldMatch(summary));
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
      discard(setFieldDrafts, fieldId);
      await loadReview();
      setStatusMessage('Answer saved.');
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Failed to update field.'
      );
    } finally {
      setBusyAction('');
    }
  };

  const handleResolveMissing = async (infoId: string, value: string) => {
    const response = value.trim();
    if (!response) {
      setErrorMessage('Please enter a response before saving.');
      return;
    }
    setBusyAction(`missing-${infoId}`);
    setStatusMessage('');
    setErrorMessage('');
    try {
      await resolveMissingInfoItem(applicationId, infoId, response);
      discard(setMissingDrafts, infoId);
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
    if (essayOutput && !window.confirm('Replace your current essay draft? Any edits to it will be lost.')) return;
    setBusyAction('essay');
    setStatusMessage('');
    setErrorMessage('');
    try {
      const result = await draftApplicationEssay(applicationId, {
        prompt: essayPrompt.trim(),
        targetTone: essayTone,
        wordLimit: essayWordLimit ? Number(essayWordLimit) : undefined,
      });
      if (!result.essayDraft?.trim()) throw new Error('No draft returned. Try again.');
      setEssayOutput(result.essayDraft);
      setStatusMessage('Draft ready. Check the facts before using it.');
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Failed to generate essay draft.'
      );
    } finally {
      setBusyAction('');
    }
  };

  const handlePreview = async () => {
    if (!canPreview) return;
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
    if (!canSign) return;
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
    if (!canSubmit || !approvedAt || !isSubmissionApprovalFresh(approvedAt)) return;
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

  type Setter = React.Dispatch<React.SetStateAction<Record<string, string>>>;
  function discard(set: Setter, id: string) {
    set(current => {
      const next = { ...current };
      delete next[id];
      return next;
    });
  }

  if (loading) {
    return (
      <div role="status" className="py-16 flex items-center justify-center gap-2 text-sm text-[var(--ink-muted)]">
        <Loader2 className="w-4 h-4 animate-spin text-[var(--accent)]" aria-hidden="true" />
        Loading application review…
      </div>
    );
  }

  if (!review || loadFailed) {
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
        <p role="alert" className="rounded-md border border-red-600/40 bg-red-600/10 px-4 py-3 text-sm text-red-700 dark:text-red-300">
          {errorMessage || 'Application not found.'}
        </p>
        <button className="orbit-link" onClick={() => loadReview()}>Try again</button>
      </div>
    );
  }

  if (review.handoff && review.applicationId === applicationId) {
    const handoff = review.handoff;
    return (
      <section className="review-box max-w-xl mx-auto space-y-4">
        <h1 className="tracking-tight text-3xl font-bold">Read the application form?</h1>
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
          ? 'bg-[var(--accent)] text-[var(--on-accent)]' : 'border border-[var(--border)]'}`}>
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
      <section className="review-box max-w-2xl mx-auto space-y-4">
        <Link href="/applications" className="inline-flex items-center gap-2 text-sm underline">
          <ArrowLeft className="h-4 w-4" aria-hidden="true" /> Back to Applications
        </Link>
        <h1 className="tracking-tight text-3xl font-bold">{review.scholarship?.title}</h1>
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
              className="inline-flex min-h-[44px] items-center rounded-md bg-[var(--accent)] px-4 text-sm font-semibold text-[var(--on-accent)]">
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
  const canRenew = awaiting && approvedAt && !isApproved && review.summary.unresolvedCount === 0;
  const isSubmitted = review.status === 'SUBMITTED';
  const screenshotUrl = review.fillStatus === 'COMPLETED' ? review.previewScreenshotUrl : null;
  const editable = ['DRAFT', 'WAITING_FOR_INPUT', 'READY_FOR_REVIEW'].includes(review.status);
  const busy = Boolean(busyAction);
  const unresolved = Math.max(missing.length, review.summary.unresolvedCount);
  const unsaved = fields.some(f => (fieldDrafts[f.fieldId] ?? f.mappedValue ?? '') !== (f.mappedValue ?? ''))
    || missing.some(m => missingDrafts[m.id] !== undefined &&
      missingDrafts[m.id] !== (fields.find(f => f.fieldId === m.fieldId)?.mappedValue ?? ''));
  const documentIds = fields.filter(f => f.fieldType === 'FILE' && f.mappedValue).map(f => f.mappedValue);
  const selectedFiles = [...(review.attachedDocuments ?? []), ...vault.files.filter(f => documentIds.includes(f.id))];
  const documents = [...new Map(selectedFiles.map(f => [f.id, f])).values()];
  const fileUnavailable = documentIds.some(id => vault.state !== 'ready' || !vault.files.some(f => f.id === id));
  const ready = (review.status === 'READY_FOR_REVIEW' || (awaiting && !review.previewJobId)) && !unresolved;
  const saved = !busy && !unsaved && !unresolved && !fileUnavailable;
  const canPreview = ready && saved && fields.some(f => f.mappedValue?.trim()) &&
    fields.every(f => !f.isRequired || f.mappedValue?.trim());
  const currentPreview = !!review.previewJobId && !!screenshotUrl && imageReady && !imageFailed;
  const canSign = saved && currentPreview && !isApproved && (ready || awaiting) && review.summary.canAuthorizeSubmission;
  const canSubmit = saved && currentPreview && !!isApproved;
  const missingFields = new Set(missing.map(m => m.fieldId));
  const scholarship = review.scholarship;
  const total = review.summary.totalFieldsCount ?? fields.length;
  const filled = review.summary.filledFieldsCount ?? fields.filter(f => f.mappedValue).length;
  const deadline = scholarship?.deadline && new Date(scholarship.deadline);
  const summary = statusLabel(review);

  function edit(set: Setter, key: string, value: string) {
    set(current => ({ ...current, [key]: value }));
    setConsentChecked(false);
    setConsentSignature('');
    setStatusMessage('');
    setErrorMessage('');
  }

  return (
    <div className="review-workspace">
      <Link className="review-text" href="/applications"><ArrowLeft size={17} /> Back to applications</Link>
      <header className="review-header">
        <div className="min-w-0">
          <h1 className="text-3xl sm:text-5xl font-bold tracking-[-.035em]">{scholarship?.title || 'Application review'}</h1>
          <p className="mt-3 text-[var(--ink-2)]">{[scholarship?.providerName, deadline && Number.isFinite(deadline.getTime()) &&
            'Due ' + deadline.toLocaleDateString(undefined, { dateStyle: 'medium', timeZone: 'UTC' })].filter(Boolean).join(' · ')}</p>
        </div>
        <button className="review-button" disabled={busy} onClick={() => loadReview()}>Refresh status</button>
      </header>

      {statusMessage && <p role="status" className="review-accent mb-4">{statusMessage}</p>}
      {errorMessage && <p id="review-error" tabIndex={-1} role="alert" className="mb-4">{errorMessage}</p>}
      {submissionStatus?.jobStatus === 'FAILED' && review.status === 'READY_FOR_REVIEW' &&
        <p role="alert">Submission stopped before the final click. Check the portal and refresh your preview before signing again.</p>}
      <div className="review-layout">
        <aside className="space-y-6">
          <section className="review-box">
            <h2>Application status</h2>
            <p className="review-accent font-bold">{summary}</p>
            <p>{filled} of {total} fields filled</p>
            {total > 0 && <progress className="review-progress" aria-label="Fields filled" max={total} value={filled} />}
            {unresolved > 0 && <a className="review-text" href="#missing">{unresolved} {unresolved === 1 ? 'answer needed' : 'answers needed'} ↓</a>}
            {unsaved && <p role="status">Save or discard your edits before continuing.</p>}
            {editable && fields.length > 0 &&
              <button className="review-button" disabled={busy || unsaved} onClick={handleRunMatch}>
                <Sparkles size={17} />{busyAction === 'match' ? 'Matching…' : 'Run AI Field Match'}
              </button>}
            <a href="#decision" className="review-text">{isSubmitted ? 'Submission details' : 'Preview and approval'} ↓</a>
          </section>
          <DocumentList files={documents}>
            {needsFiles && <div>
              {vault.state === 'failed' && <p role="alert">Couldn’t load vault documents.</p>}
              {fileUnavailable && vault.state === 'ready' && <p role="alert">A selected document is unavailable. Check your vault before continuing.</p>}
              <button className="review-text" disabled={busy || vault.state === 'loading'} onClick={vault.retry}>
                {vault.state === 'loading' ? 'Loading vault files…' : 'Refresh vault files'}
              </button>
            </div>}
          </DocumentList>
        </aside>

        <div className="min-w-0 space-y-6">
          {unresolved > 0 && <section id="missing" className="review-box review-needed">
            <h2>Missing information</h2>
            <p>Save each answer before preparing your preview.</p>
            {missing.map(m => {
              const field = fields.find(f => f.fieldId === m.fieldId);
              const value = missingDrafts[m.id] ?? field?.mappedValue ?? '';
              return <Answer key={m.id} missing={m} field={field} files={vault.files}
                locked={!editable} busy={busy} value={value}
                change={next => edit(setMissingDrafts, m.id, next)} save={() => handleResolveMissing(m.id, value)}
                reset={() => discard(setMissingDrafts, m.id)} />;
            })}
          </section>}

          <section className="review-box">
            <h2>Application answers</h2>
            <p>{editable ? 'Check each answer and its source. Save changes one answer at a time.'
              : awaiting ? 'Saved answers are locked for approval. Local edits cannot be saved. Discard them to return to the preview.'
              : 'These are the saved answers for this application.'}</p>
            {!total && <p>No form fields were found. <Link className="review-text" href="/scholarships">Return to scholarships</Link></p>}
            {(review.sections ?? []).map((section, i) => {
              const answers = section.fields.filter(f => !missingFields.has(f.fieldId));
              if (!answers.length) return null;
              return <div key={section.pageNumber ?? i}>
                {section.name && <h3 className="mt-6 font-bold text-lg">{section.name}</h3>}
                {answers.map(f => <Answer key={f.fieldId} field={f} files={vault.files} busy={busy}
                  locked={!editable && !awaiting} canSave={editable}
                  value={fieldDrafts[f.fieldId] ?? f.mappedValue ?? ''}
                  change={value => edit(setFieldDrafts, f.fieldId, value)} save={() => handleSaveField(f.fieldId)}
                  reset={() => discard(setFieldDrafts, f.fieldId)} />)}
              </div>;
            })}
          </section>

          {editable && <details className="review-box" open={essayOpen} onToggle={e => setEssayOpen(e.currentTarget.open)}>
            <summary className="cursor-pointer font-bold text-xl">AI essay assistant</summary>
            <p>Draft a starting point using your profile. Check every claim and copy only what you want into your application.</p>
            <form onSubmit={handleDraftEssay} className="space-y-4 mt-4">
              <label>Essay prompt<textarea required minLength={5} maxLength={2000} rows={3} value={essayPrompt}
                onChange={e => setEssayPrompt(e.target.value)} /></label>
              <div className="grid sm:grid-cols-2 gap-4">
                <label>Tone<select value={essayTone} onChange={e => setEssayTone(e.target.value as typeof essayTone)}>
                  <option value="ACADEMIC">Academic</option><option value="MOTIVATIONAL">Motivational</option>
                  <option value="PROFESSIONAL">Professional</option><option value="PERSONAL">Personal</option>
                </select></label>
                <label>Word limit<input type="number" min={50} max={1500} value={essayWordLimit} onChange={e => setEssayWordLimit(e.target.value)} /></label>
              </div>
              <button className="review-button" disabled={busy}><Sparkles size={17} />{busyAction === 'essay' ? 'Drafting…' : 'Generate draft'}</button>
              {essayOutput && <label>AI draft · Review before using<textarea rows={8} disabled={busy} value={essayOutput} onChange={e => setEssayOutput(e.target.value)} />
                <span className="review-muted">{essayOutput.trim().split(/\s+/).filter(Boolean).length} words · Not saved to your application</span>
              </label>}
            </form>
          </details>}

          <section className="review-box" id="decision">
            <h2 className="flex gap-2 items-center"><Lock size={20} />{isSubmitted ? 'Submission details' : 'Preview and approval'}</h2>
            {submissionStatus?.confirmationCode && <p>Confirmation code <strong>{submissionStatus.confirmationCode}</strong></p>}
            {review.status === 'REQUIRES_MANUAL_ACTION' || review.status === 'SUBMISSION_FAILED' ?
              <p role="alert">Check the outcome directly with the provider before trying again.</p>
              : isSubmitted || review.status === 'SUBMITTING' ?
                <p role="status">{isSubmitted ? 'Application submitted.' : 'Submission in progress. This page will check for updates.'}</p>
              : !ready && !awaiting ? <p>Complete the required answers and field matching to unlock your form preview.</p> :
              <>
                <p>Check the saved answers and files on the provider’s form. Preparing a preview and signing consent are separate from submitting.</p>
                {ready && <button className="review-button review-primary" disabled={!canPreview} onClick={handlePreview}>
                  {busyAction === 'preview' ? 'Requesting preview…' : review.fillStatus ? 'Refresh preview' : 'Preview filled form'}
                </button>}
                {unsaved && <p>Save or discard your edits before previewing or signing.</p>}
                {review.fillStatus === 'FAILED' && <p role="alert">Preview failed. Check your answers and try again.</p>}
                {review.fillStatus === 'STALE' && <p>This preview is out of date. Refresh it before signing.</p>}
                {review.fillStatus === 'COMPLETED' && (!screenshotUrl || imageFailed) && <p role="alert">Preview unavailable. Refresh the status and try again.</p>}
                {ready && !canPreview && !busy && !unsaved && <p>Check all required answers and documents before previewing.</p>}
                {screenshotUrl && !unsaved && <div className="review-preview" tabIndex={0} role="region" aria-label="Filled form preview">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={screenshotUrl} alt="Portal form with your saved answers" referrerPolicy="no-referrer"
                    onLoad={() => { setImageReady(true); setImageFailed(false); }}
                    onError={() => { setImageReady(false); setImageFailed(true); }} />
                </div>}
                {review.previewJobId && (!isApproved ? (
                  <form className="space-y-4 mt-5" onSubmit={handleApprove}>
                    {canRenew && <p role="status">Your approval is no longer valid. Review and sign again.</p>}
                    <p>Your signature authorizes submission for {SUBMISSION_APPROVAL_MS / 60000} minutes. You’ll still need to select Submit Approved Application.</p>
                    <label className="review-consent"><input type="checkbox" checked={consentChecked} disabled={!canSign}
                      onChange={e => setConsentChecked(e.target.checked)} />
                      I reviewed this preview and its documents. I authorize Scholaris to submit these answers and files.
                    </label>
                    <label>Digital Signature (Full Name)<input type="text" autoComplete="off" disabled={!canSign}
                      value={consentSignature} onChange={e => setConsentSignature(e.target.value)} placeholder="Type your full legal name" /></label>
                    <button className="review-button review-primary" disabled={!canSign}>{busyAction === 'approve' ? 'Recording consent…' : 'Sign Digital Consent'}</button>
                  </form>
                ) : (
                  <div className="mt-5 space-y-4">
                    <p role="status">Approval expires at {new Date(Date.parse(approvedAt) + SUBMISSION_APPROVAL_MS).toLocaleTimeString()}.</p>
                    <button type="button" className="review-button review-primary" disabled={!canSubmit} onClick={handleSubmit}>
                      <Send size={17} /> Submit Approved Application
                    </button>
                  </div>
                ))}
              </>}
          </section>
        </div>
      </div>
    </div>
  );
}

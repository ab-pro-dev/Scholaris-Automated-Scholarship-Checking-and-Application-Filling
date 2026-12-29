'use client';

import React, { useRef, useState, useSyncExternalStore } from 'react';
import Link from 'next/link';
import { OrbitBook } from '@/components/orbit';
import { getStoredAccessToken, hasCookieSession, watchSessionChanges } from '@/lib/auth-client';
import { TurnstileWidget } from '@/components/security/turnstile-widget';
import {
  AlertTriangle,
  ArrowRight,
  Check,
  ClipboardPaste,
  Globe,
  Loader2,
  Lock,
  RotateCcw,
  Link2,
  ShieldAlert,
  ShieldCheck,
  X,
} from 'lucide-react';

interface PublicCheckResponseData {
  url: string;
  domain: string;
  title: string;
  status: 'VERIFIED' | 'UNCERTAIN' | 'SUSPICIOUS';
  confidenceScore: number;
  domainCategory: 'ACADEMIC' | 'GOVERNMENT' | 'VERIFIED_PROVIDER' | 'GENERAL';
  domainNotes: string;
  scamFlags: string[];
  checks: {
    https: boolean;
    ssrfSafe: true;
    pageFetched: boolean;
    aiAnalyzed?: boolean;
  };
  summary: string;
  canApply: boolean;
  requiresLoginToApply: true;
}

const API_BASE_URL =
  process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3001';

const DOMAIN_CATEGORY_LABELS: Record<PublicCheckResponseData['domainCategory'], string> = {
  ACADEMIC: 'Academic Institution',
  GOVERNMENT: 'Government / Ministry',
  VERIFIED_PROVIDER: 'Known Scholarship Provider',
  GENERAL: 'General Web',
};

const SCAM_FLAG_LABELS: Record<string, string> = {
  FEE_REQUIRED: 'Upfront Fee Prompt',
  CREDENTIAL_OR_BANKING_REQUEST: 'Banking or Login Request',
  UNOFFICIAL_CONTACT_EMAIL: 'Unofficial Contact Email',
  GUARANTEED_APPROVAL: 'Guaranteed Award Claim',
};

function formatScamFlag(flag: string): string {
  if (SCAM_FLAG_LABELS[flag]) return SCAM_FLAG_LABELS[flag];
  return flag
    .toLowerCase()
    .split('_')
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ');
}

function getVerdictTheme(status: PublicCheckResponseData['status']) {
  if (status === 'VERIFIED') {
    return {
      ringStroke: '#047857',
      borderClass: 'border-emerald-700/30 dark:border-emerald-400/35',
      badgeClass:
        'bg-emerald-700 text-white dark:bg-emerald-500/20 dark:text-emerald-300 dark:border dark:border-emerald-400/40',
      label: 'VERIFIED HOST',
    };
  }
  if (status === 'UNCERTAIN') {
    return {
      ringStroke: '#B45309',
      borderClass: 'border-amber-700/30 dark:border-amber-400/35',
      badgeClass:
        'bg-amber-700 text-white dark:bg-amber-500/20 dark:text-amber-200 dark:border dark:border-amber-400/40',
      label: 'UNCERTAIN · VERIFY SPONSOR',
    };
  }
  return {
    ringStroke: '#B91C1C',
    borderClass: 'border-red-700/35 dark:border-red-400/40',
    badgeClass:
      'bg-red-700 text-white dark:bg-red-500/20 dark:text-red-200 dark:border dark:border-red-400/40',
    label: 'SUSPICIOUS · BLOCKED',
  };
}

export function HeroChecker() {
  const [urlInput, setUrlInput] = useState('');
  const [result, setResult] = useState<PublicCheckResponseData | null>(null);
  const [completedChecks, setCompletedChecks] = useState(0);
  const [isChecking, setIsChecking] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [pasteSuccess, setPasteSuccess] = useState(false);
  const [turnstileToken, setTurnstileToken] = useState('');
  const [turnstileReset, setTurnstileReset] = useState(0);
  const [clipboardHint, setClipboardHint] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  const handleClearInput = () => {
    abortRef.current?.abort();
    setIsChecking(false);
    setUrlInput('');
    setErrorMessage(null);
    setClipboardHint(null);
    inputRef.current?.focus();
  };

  const handleResetDossier = () => {
    abortRef.current?.abort();
    setIsChecking(false);
    setResult(null);
    setErrorMessage(null);
    setClipboardHint(null);
    inputRef.current?.focus();
  };

  const handlePasteClick = async () => {
    setErrorMessage(null);
    setClipboardHint(null);
    try {
      if (navigator.clipboard?.readText) {
        const text = (await navigator.clipboard.readText()).trim();
        if (text) {
          setUrlInput(text);
          setPasteSuccess(true);
          setTimeout(() => setPasteSuccess(false), 1800);
          return;
        }
      }
      setClipboardHint('Press Ctrl+V (or ⌘V) in the URL box to paste your link.');
      inputRef.current?.focus();
    } catch {
      setClipboardHint('Clipboard access blocked — press Ctrl+V (or ⌘V) inside the URL box.');
      inputRef.current?.focus();
    }
  };

  const handleCheckUrl = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isChecking) return;

    setErrorMessage(null);
    setClipboardHint(null);

    const raw = urlInput.trim();
    if (!raw) {
      setErrorMessage('Paste a scholarship URL above to inspect its domain and scam signals.');
      inputRef.current?.focus();
      return;
    }

    const normalized = /^https?:\/\//i.test(raw) ? raw : `https://${raw}`;
    let parsed: URL;
    try {
      parsed = new URL(normalized);
    } catch {
      setErrorMessage('Enter a valid scholarship link starting with https:// or http://.');
      inputRef.current?.focus();
      return;
    }

    if (!parsed.hostname.includes('.') && !parsed.hostname.startsWith('[')) {
      setErrorMessage('Include a full domain name (for example, fellowships.stanford.edu).');
      inputRef.current?.focus();
      return;
    }

    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    setIsChecking(true);
    try {
      const response = await fetch(`${API_BASE_URL}/api/v1/scholarships/check-public`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          url: normalized,
          turnstileToken: turnstileToken || undefined,
        }),
        signal: controller.signal,
      });

      const payload = await response.json().catch(() => null);
      if (!response.ok || !payload?.success) {
        throw new Error(
          payload?.error?.message || `Verification service returned HTTP ${response.status}.`
        );
      }

      if (controller.signal.aborted) return;
      setResult(payload.data as PublicCheckResponseData);
      setCompletedChecks(count => count + 1);
    } catch (err: unknown) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        return;
      }
      setTurnstileToken('');
      setTurnstileReset((n) => n + 1);
      const message =
        err instanceof Error && err.message && err.message !== 'Failed to fetch'
          ? err.message
          : 'Could not reach the Scholaris verification service. Check your connection and try again.';
      setErrorMessage(message);
    } finally {
      setTurnstileToken('');
      setTurnstileReset((n) => n + 1);
      if (abortRef.current === controller) {
        abortRef.current = null;
        setIsChecking(false);
      }
    }
  };

  const verdict = result ? getVerdictTheme(result.status) : null;
  const isPageNotFound = Boolean(
    result && !result.checks.pageFetched && /\b404\b/i.test(result.summary)
  );

  const targetScholarshipPath = result
    ? `/scholarships?url=${encodeURIComponent(result.url)}`
    : '/scholarships';
  const isSignedIn = useSyncExternalStore(watchSessionChanges, () => hasCookieSession() || Boolean(getStoredAccessToken()), () => false);
  const applyHref = result
    ? isSignedIn
      ? targetScholarshipPath
      : `/register?redirect=${encodeURIComponent(targetScholarshipPath)}`
    : '/register';

  const renderCheckForm = (inputId: string) => (
    <form onSubmit={handleCheckUrl} className="space-y-3" aria-label="Verify scholarship URL">
      <label
        htmlFor={inputId}
        className="sr-only"
      >
        Scholarship Portal URL
      </label>

      <div className="orbit-check">
        <div className="flex items-center gap-2 flex-1 min-w-0 px-2.5">
          <Link2 className="w-5 h-5 text-[var(--ink-muted)] shrink-0" aria-hidden="true" />
          <input
            ref={inputRef}
            id={inputId}
            type="text"
            inputMode="url"
            autoComplete="off"
            spellCheck={false}
            value={urlInput}
            aria-invalid={Boolean(errorMessage)}
            aria-describedby={errorMessage ? 'hero-url-error' : undefined}
            onChange={(e) => setUrlInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape' && urlInput) {
                e.preventDefault();
                handleClearInput();
              }
            }}
            placeholder="Paste scholarship link"
            className="w-full min-w-0 min-h-[44px] bg-transparent text-base text-[var(--ink)] placeholder:text-[var(--ink-muted)] focus:outline-none"
          />
          {urlInput && (
            <button
              type="button"
              onClick={handleClearInput}
              aria-label="Clear entered URL"
              title="Clear URL"
              className="w-9 h-9 rounded-md inline-flex items-center justify-center text-[var(--ink-muted)] hover:text-[var(--ink)] cursor-pointer transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] shrink-0"
            >
              <X className="w-4 h-4" aria-hidden="true" />
            </button>
          )}
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={handlePasteClick}
            className="inline-flex items-center justify-center gap-1.5 min-h-[44px] min-w-[88px] px-3.5 rounded-md border border-[var(--border)] bg-[var(--surface)] text-[var(--ink)] text-xs sm:text-sm font-bold cursor-pointer hover:border-[var(--ink)] transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
            title="Paste link from clipboard"
          >
            {pasteSuccess ? (
              <>
                <Check className="w-4 h-4 text-emerald-600" aria-hidden="true" />
                Pasted
              </>
            ) : (
              <>
                <ClipboardPaste className="w-4 h-4" aria-hidden="true" />
                Paste
              </>
            )}
          </button>

          <button
            type="submit"
            aria-disabled={isChecking}
            className="flex-1 inline-flex items-center justify-center gap-2 min-h-[48px] px-4 rounded-lg bg-[var(--accent)] text-[var(--on-accent)] text-sm font-bold cursor-pointer hover:opacity-90 aria-disabled:opacity-60 transition-opacity duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)]"
          >
            {isChecking ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                Verifying...
              </>
            ) : (
              <>
                Verify Link
                <ArrowRight className="w-4 h-4" aria-hidden="true" />
              </>
            )}
          </button>
        </div>
      </div>

      {clipboardHint && (
        <p className="text-xs text-[var(--ink-muted)] px-1">{clipboardHint}</p>
      )}

      <TurnstileWidget
        onVerify={(token) => setTurnstileToken(token)}
        onExpire={() => setTurnstileToken('')}
        resetSignal={turnstileReset}
        className="flex justify-center"
      />

      {errorMessage && (
        <div
          id="hero-url-error"
          role="alert"
          className="rounded-md border border-red-600/30 bg-red-600/10 px-3.5 py-2.5 text-sm font-bold text-red-700 dark:text-red-300"
        >
          {errorMessage}
        </div>
      )}
    </form>
  );

  const renderDossierBlock = () => {
    if (!result) return null;
    return (
      <div
        className={`rounded-lg border border-[var(--border)] bg-[var(--surface)] p-5 sm:p-6 space-y-4 text-left transition-opacity duration-150 ${
          verdict?.borderClass ?? ''
        } ${isChecking ? 'opacity-60 pointer-events-none' : ''}`}
      >
        <div className="space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <span
              className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded text-xs font-mono font-bold ${verdict?.badgeClass}`}
            >
              {result.status === 'VERIFIED' && (
                <ShieldCheck className="w-3.5 h-3.5" aria-hidden="true" />
              )}
              {result.status === 'UNCERTAIN' && (
                <AlertTriangle className="w-3.5 h-3.5" aria-hidden="true" />
              )}
              {result.status === 'SUSPICIOUS' && (
                <ShieldAlert className="w-3.5 h-3.5" aria-hidden="true" />
              )}
              {verdict?.label}
            </span>
            {isPageNotFound && (
              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded border border-amber-600/40 bg-amber-600/10 text-amber-800 dark:text-amber-300 text-xs font-mono font-bold">
                HTTP 404 · Page Not Found
              </span>
            )}
            <span className="font-mono text-xs text-[var(--ink-muted)] truncate max-w-[320px]">
              {result.domain}
            </span>
          </div>

          <h2 className="font-serif text-xl font-bold text-[var(--ink)] leading-snug">
            {result.title}
              </h2>
              <p className="text-sm text-[var(--ink-2)] leading-relaxed max-w-[58ch] [text-wrap:pretty]">
                {result.summary}
              </p>

              {result.domainNotes && (
                <p className="text-xs text-[var(--ink-muted)] leading-relaxed max-w-[58ch]">
                  <strong className="text-[var(--ink)] font-semibold">Host check:</strong>{' '}
                  {result.domainNotes}
                </p>
              )}
            </div>

        {result.status === 'UNCERTAIN' && (
          <p className="rounded-md border border-amber-600/30 bg-amber-600/10 px-3.5 py-2 text-xs text-amber-800 dark:text-amber-200 leading-relaxed">
            Confirm the award, deadline and application link with the sponsor before sharing personal information.
          </p>
        )}

        {!result.checks.pageFetched && (
          <p className="rounded-md border border-[var(--border)] bg-[var(--bg-subtle)] px-3.5 py-2 text-xs text-[var(--ink-2)] leading-relaxed">
            Scholaris could not inspect the full page. A familiar domain alone cannot confirm the listing.
          </p>
        )}

        <div className="pt-4 border-t border-[var(--border-subtle)] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2 text-xs font-mono text-[var(--ink-2)]">
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded border border-[var(--border)] bg-[var(--bg-subtle)]">
              <Globe className="w-3.5 h-3.5" aria-hidden="true" />
              Domain: {DOMAIN_CATEGORY_LABELS[result.domainCategory]}
            </span>
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded border border-[var(--border)] bg-[var(--bg-subtle)]">
              HTTPS: {result.checks.https ? 'Yes' : 'No'}
            </span>
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded border border-[var(--border)] bg-[var(--bg-subtle)]">
              Page:{' '}
              {result.checks.pageFetched
                ? 'Live Page Scanned'
                : isPageNotFound
                ? '404 Not Found'
                : 'Unreadable'}
            </span>
            {result.checks.aiAnalyzed && (
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded border border-[var(--border)] bg-[var(--bg-subtle)]">
                AI analysis performed
              </span>
            )}
            {result.scamFlags.length === 0 ? (
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded border border-[var(--border)] bg-[var(--bg-subtle)]">
                {result.checks.pageFetched ? 'Scam phrases: None detected' : 'Scam phrases: Not assessed'}
              </span>
            ) : (
              result.scamFlags.map((flag) => (
                <span
                  key={flag}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-red-600/40 bg-red-600/10 text-red-700 dark:text-red-300 font-bold"
                >
                  Scam Phrase: {formatScamFlag(flag)}
                </span>
              ))
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleResetDossier}
              className="inline-flex items-center justify-center gap-1.5 min-h-[44px] px-4 rounded-md border border-[var(--border)] bg-[var(--surface)] text-[var(--ink)] text-xs sm:text-sm font-bold cursor-pointer hover:border-[var(--ink)] transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
            >
              <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
              Check Another Link
            </button>

            {result.canApply ? (
              <Link
                href={applyHref}
                prefetch={false}
                className="inline-flex items-center justify-center gap-2 min-h-[44px] px-5 rounded-md bg-[var(--primary)] text-[var(--on-primary)] text-sm font-bold hover:opacity-90 transition-opacity duration-150 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
              >
                Apply With Scholaris
                <ArrowRight className="w-4 h-4" aria-hidden="true" />
              </Link>
            ) : (
              <span className="inline-flex items-center gap-1.5 min-h-[44px] px-4 rounded-md border border-red-600/40 bg-red-600/10 text-red-700 dark:text-red-300 text-xs font-bold">
                <Lock className="w-3.5 h-3.5" aria-hidden="true" />
                Application Blocked (Suspicious Portal)
              </span>
            )}
          </div>
        </div>
      </div>
    );
  };

  return (
    <section id="verify" className="orbit-wrap scroll-mt-20">
      {/* Keep the live region mounted even when the empty report is display:none.
          The check number distinguishes consecutive identical verdicts. */}
      <div className="sr-only" aria-live="polite" aria-atomic="true">
        {result && <p key={completedChecks}>{`Check ${completedChecks}. ${result.domain}. ${result.status === 'SUSPICIOUS'
          ? 'Suspicious link. Application blocked.'
          : result.status === 'VERIFIED'
          ? 'Host verified. Review the scholarship details.'
          : 'Uncertain. Confirm the scholarship with the sponsor.'} ${result.checks.pageFetched
          ? 'Live page scanned.'
          : isPageNotFound ? 'Page not found.' : 'Page could not be read.'}`}</p>}
      </div>
      <div className={result ? 'orbit-result' : 'orbit-hero'}>
        <div className="min-w-0">
          <h1>Your next step<br />starts with <span>trust.</span></h1>
          <p className="orbit-intro">
            Found a scholarship? Check the source, spot possible scams and decide whether to apply.
          </p>
          {renderCheckForm('hero-scholarship-url')}
          <p className="mt-4 text-sm text-[var(--ink-2)]">Free to check &nbsp; · &nbsp; No account required</p>
        </div>
        {!result && <OrbitBook />}
        <div className="orbit-report">
          {isChecking && result && (
            <p className="mb-3 text-sm text-[var(--accent-ink)]">
              Checking the new link. The previous report is still visible.
            </p>
          )}
          {result && renderDossierBlock()}
        </div>
      </div>
    </section>
  );
}

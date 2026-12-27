'use client';

import React, { Suspense, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { ArrowRight, Loader2 } from 'lucide-react';
import { AuthShell } from '@/components/auth/auth-shell';
import { GoogleOAuthButton } from '@/components/auth/google-oauth-button';
import { TurnstileWidget } from '@/components/security/turnstile-widget';
import {
  AuthSessionPayload,
  loginWithEmail,
  logoutPending,
  retryLogout,
  saveAuthSession,
} from '@/lib/auth-client';

function getSafeRedirect(raw: string | null): string {
  if (!raw || !raw.startsWith('/') || raw.startsWith('//')) {
    return '/dashboard';
  }
  return raw;
}

function LoginFormContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const redirectTarget = getSafeRedirect(searchParams.get('redirect'));

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [turnstileToken, setTurnstileToken] = useState('');
  const [turnstileReset, setTurnstileReset] = useState(0);
  const [errorMessage, setErrorMessage] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [pending, setPending] = useState(false);
  React.useEffect(() => {
    const retry = () => { void retryLogout().then(done => setPending(!done)); };
    setPending(logoutPending());
    window.addEventListener('online', retry);
    return () => window.removeEventListener('online', retry);
  }, []);

  const handleAuthenticated = (session: AuthSessionPayload) => {
    saveAuthSession(session);
    router.push(redirectTarget);
  };

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setErrorMessage('');

    const trimmedEmail = email.trim().toLowerCase();
    if (!trimmedEmail || !password) {
      setErrorMessage('Please enter both your email address and password.');
      return;
    }

    setIsSubmitting(true);
    try {
      const session = await loginWithEmail({
        email: trimmedEmail,
        password,
        turnstileToken: turnstileToken || undefined,
      });
      handleAuthenticated(session);
    } catch (err) {
      setTurnstileToken('');
      setTurnstileReset((n) => n + 1);
      setErrorMessage(
        err instanceof Error ? err.message : 'Unable to sign in. Please try again.'
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="space-y-1">
        <h2 className="font-serif text-2xl font-bold text-[var(--ink)]">
          Sign in to Scholaris
        </h2>
        <p className="text-xs sm:text-sm text-[var(--ink-muted)]">
          Access your application vault and AI application drafts.
        </p>
      </div>

      {pending && (
        <p role="status" className="text-sm text-[var(--ink)]">
          Signed out locally. Server sign-out is unconfirmed.{' '}
          <button type="button" className="underline" onClick={() => void retryLogout().then(done => setPending(!done))}>
            Retry sign-out
          </button>
        </p>
      )}
      <GoogleOAuthButton
        mode="login"
        onSuccess={handleAuthenticated}
        onError={(msg) => setErrorMessage(msg)}
      />

      <div className="relative flex items-center py-1">
        <div className="flex-grow border-t border-[var(--border-subtle)]" />
        <span className="px-3 text-[11px] font-mono uppercase tracking-wider text-[var(--ink-muted)]">
          Or with email
        </span>
        <div className="flex-grow border-t border-[var(--border-subtle)]" />
      </div>

      <form onSubmit={handleSubmit} className="space-y-4" noValidate>
        <div className="space-y-1.5">
          <label
            htmlFor="login-email"
            className="block text-xs font-mono font-semibold text-[var(--ink-2)]"
          >
            Email address
          </label>
          <input
            id="login-email"
            type="email"
            autoComplete="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="you@example.com"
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
            htmlFor="login-password"
            className="block text-xs font-mono font-semibold text-[var(--ink-2)]"
          >
            Password
          </label>
          <input
            id="login-password"
            type="password"
            autoComplete="current-password"
            required
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="Enter your password"
            style={{
              backgroundColor: 'var(--bg)',
              borderColor: 'var(--border)',
              color: 'var(--ink)',
            }}
            className="w-full min-h-[44px] px-3.5 rounded-md border text-sm placeholder:text-[var(--ink-muted)] focus:outline-none focus:ring-2 focus:ring-[var(--accent)]"
          />
        </div>

        <TurnstileWidget
          onVerify={(token) => setTurnstileToken(token)}
          onExpire={() => setTurnstileToken('')}
          resetSignal={turnstileReset}
        />

        {errorMessage && (
          <p
            role="alert"
            className="rounded-md border border-red-600/40 bg-red-600/10 px-3.5 py-2.5 text-xs text-red-700 dark:text-red-300 leading-relaxed"
          >
            {errorMessage}
          </p>
        )}

        <button
          type="submit"
          disabled={isSubmitting}
          style={{
            backgroundColor: 'var(--primary)',
            color: 'var(--on-primary)',
          }}
          className="w-full min-h-[44px] px-5 rounded-md text-sm font-bold flex items-center justify-center gap-2 cursor-pointer hover:opacity-90 disabled:opacity-60 transition-opacity focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
        >
          {isSubmitting ? (
            <>
              <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
              Signing in…
            </>
          ) : (
            <>
              Sign In
              <ArrowRight className="w-4 h-4" aria-hidden="true" />
            </>
          )}
        </button>
      </form>

      <p className="text-xs text-center text-[var(--ink-muted)]">
        New to Scholaris?{' '}
        <Link
          href="/register"
          className="font-semibold text-[var(--accent-ink)] hover:underline"
        >
          Create an account
        </Link>
      </p>
    </div>
  );
}

export default function LoginPage() {
  return (
    <AuthShell
      eyebrow="Applicant Sign-In"
      title="Return to your verified scholarship applications."
      subtitle="Sign in with Google or your email to manage transcripts, review AI-filled portal drafts, and authorize submissions."
    >
      <Suspense fallback={<div className="h-64" />}>
        <LoginFormContent />
      </Suspense>
    </AuthShell>
  );
}

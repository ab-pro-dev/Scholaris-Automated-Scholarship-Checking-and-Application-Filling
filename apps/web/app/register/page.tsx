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
  registerWithEmail,
  saveAuthSession,
} from '@/lib/auth-client';

function getSafeRedirect(raw: string | null): string {
  if (!raw || !raw.startsWith('/') || raw.startsWith('//')) {
    return '/dashboard';
  }
  return raw;
}

function validatePasswordStrength(password: string): string | null {
  if (password.length < 8) {
    return 'Password must be at least 8 characters long.';
  }
  if (!/[A-Z]/.test(password) || !/[a-z]/.test(password) || !/[0-9]/.test(password)) {
    return 'Password must include uppercase, lowercase, and at least one number.';
  }
  return null;
}

function RegisterFormContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const redirectTarget = getSafeRedirect(searchParams.get('redirect'));

  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [turnstileToken, setTurnstileToken] = useState('');
  const [turnstileReset, setTurnstileReset] = useState(0);
  const [errorMessage, setErrorMessage] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  const handleAuthenticated = (session: AuthSessionPayload) => {
    saveAuthSession(session);
    router.push(redirectTarget);
  };

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setErrorMessage('');

    const cleanFirst = firstName.trim();
    const cleanLast = lastName.trim();
    const cleanEmail = email.trim().toLowerCase();

    if (!cleanFirst || !cleanLast) {
      setErrorMessage('First name and last name are required.');
      return;
    }
    if (!cleanEmail) {
      setErrorMessage('Please enter a valid email address.');
      return;
    }

    const passwordError = validatePasswordStrength(password);
    if (passwordError) {
      setErrorMessage(passwordError);
      return;
    }

    setIsSubmitting(true);
    try {
      const session = await registerWithEmail({
        firstName: cleanFirst,
        lastName: cleanLast,
        email: cleanEmail,
        password,
        turnstileToken: turnstileToken || undefined,
      });
      handleAuthenticated(session);
    } catch (err) {
      setTurnstileToken('');
      setTurnstileReset((n) => n + 1);
      setErrorMessage(
        err instanceof Error ? err.message : 'Unable to create account. Please try again.'
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="space-y-1">
        <h2 className="font-serif text-2xl font-bold text-[var(--ink)]">
          Create your account
        </h2>
        <p className="text-xs sm:text-sm text-[var(--ink-muted)]">
          Start your reusable profile for AI scholarship auto-fill.
        </p>
      </div>

      <GoogleOAuthButton
        mode="register"
        onSuccess={handleAuthenticated}
        onError={(msg) => setErrorMessage(msg)}
      />

      <div className="relative flex items-center py-1">
        <div className="flex-grow border-t border-[var(--border-subtle)]" />
        <span className="px-3 text-[11px] font-mono uppercase tracking-wider text-[var(--ink-muted)]">
          Or register with email
        </span>
        <div className="flex-grow border-t border-[var(--border-subtle)]" />
      </div>

      <form onSubmit={handleSubmit} className="space-y-4" noValidate>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div className="space-y-1.5">
            <label
              htmlFor="register-first-name"
              className="block text-xs font-mono font-semibold text-[var(--ink-2)]"
            >
              First name
            </label>
            <input
              id="register-first-name"
              type="text"
              autoComplete="given-name"
              required
              value={firstName}
              onChange={(e) => setFirstName(e.target.value)}
              placeholder="Amina"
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
              htmlFor="register-last-name"
              className="block text-xs font-mono font-semibold text-[var(--ink-2)]"
            >
              Last name
            </label>
            <input
              id="register-last-name"
              type="text"
              autoComplete="family-name"
              required
              value={lastName}
              onChange={(e) => setLastName(e.target.value)}
              placeholder="Bekele"
              style={{
                backgroundColor: 'var(--bg)',
                borderColor: 'var(--border)',
                color: 'var(--ink)',
              }}
              className="w-full min-h-[44px] px-3.5 rounded-md border text-sm placeholder:text-[var(--ink-muted)] focus:outline-none focus:ring-2 focus:ring-[var(--accent)]"
            />
          </div>
        </div>

        <div className="space-y-1.5">
          <label
            htmlFor="register-email"
            className="block text-xs font-mono font-semibold text-[var(--ink-2)]"
          >
            Email address
          </label>
          <input
            id="register-email"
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
            htmlFor="register-password"
            className="block text-xs font-mono font-semibold text-[var(--ink-2)]"
          >
            Password
          </label>
          <input
            id="register-password"
            type="password"
            autoComplete="new-password"
            required
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="8+ chars, upper, lower & number"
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
              Creating account…
            </>
          ) : (
            <>
              Create Account
              <ArrowRight className="w-4 h-4" aria-hidden="true" />
            </>
          )}
        </button>
      </form>

      <p className="text-xs text-center text-[var(--ink-muted)]">
        Already have an account?{' '}
        <Link
          href="/login"
          className="font-semibold text-[var(--accent-ink)] hover:underline"
        >
          Sign in
        </Link>
      </p>
    </div>
  );
}

export default function RegisterPage() {
  return (
    <AuthShell
      eyebrow="Create Application Vault"
      title="Set up your AI scholarship profile once."
      subtitle="Connect with Google or email to upload transcripts, match eligibility, and let Scholaris pre-fill verified applications."
    >
      <Suspense fallback={<div className="h-64" />}>
        <RegisterFormContent />
      </Suspense>
    </AuthShell>
  );
}

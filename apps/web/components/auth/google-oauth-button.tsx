'use client';

import React, { useEffect, useRef, useState } from 'react';
import {
  authenticateWithGoogleToken,
  AuthSessionPayload,
} from '@/lib/auth-client';

interface GoogleAccountsId {
  initialize: (config: {
    client_id: string;
    callback: (response: { credential?: string }) => void;
    auto_select?: boolean;
  }) => void;
  renderButton: (
    parent: HTMLElement,
    options: {
      theme?: 'outline' | 'filled_blue' | 'filled_black';
      size?: 'large' | 'medium' | 'small';
      width?: number;
      text?: 'signin_with' | 'signup_with' | 'continue_with';
      shape?: 'rectangular' | 'pill';
    }
  ) => void;
}

declare global {
  interface Window {
    google?: {
      accounts?: {
        id?: GoogleAccountsId;
      };
    };
  }
}

interface GoogleOAuthButtonProps {
  mode: 'login' | 'register';
  onSuccess: (session: AuthSessionPayload) => void;
  onError: (message: string) => void;
}

export function GoogleOAuthButton({
  mode,
  onSuccess,
  onError,
}: GoogleOAuthButtonProps) {
  const clientId = process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID?.trim() || '';
  const buttonContainerRef = useRef<HTMLDivElement | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [showSetupHint, setShowSetupHint] = useState(false);
  const [scriptReady, setScriptReady] = useState(false);

  const onSuccessRef = useRef(onSuccess);
  const onErrorRef = useRef(onError);
  onSuccessRef.current = onSuccess;
  onErrorRef.current = onError;

  useEffect(() => {
    if (!clientId) return;

    const initGoogleButton = () => {
      const gsi = window.google?.accounts?.id;
      const container = buttonContainerRef.current;
      if (!gsi || !container) return;

      gsi.initialize({
        client_id: clientId,
        callback: async (response) => {
          if (!response.credential) {
            onErrorRef.current('Google sign-in did not return a credential.');
            return;
          }
          setIsSubmitting(true);
          try {
            const session = await authenticateWithGoogleToken(response.credential);
            onSuccessRef.current(session);
          } catch (err) {
            onErrorRef.current(
              err instanceof Error ? err.message : 'Google authentication failed.'
            );
          } finally {
            setIsSubmitting(false);
          }
        },
      });

      container.innerHTML = '';
      gsi.renderButton(container, {
        theme: 'outline',
        size: 'large',
        width: Math.min(container.offsetWidth || 360, 400),
        text: mode === 'register' ? 'signup_with' : 'continue_with',
        shape: 'rectangular',
      });
      setScriptReady(true);
    };

    if (window.google?.accounts?.id) {
      initGoogleButton();
      return;
    }

    const existingScript = document.querySelector<HTMLScriptElement>(
      'script[src="https://accounts.google.com/gsi/client"]'
    );
    if (existingScript) {
      existingScript.addEventListener('load', initGoogleButton);
      return () => existingScript.removeEventListener('load', initGoogleButton);
    }

    const script = document.createElement('script');
    script.src = 'https://accounts.google.com/gsi/client';
    script.async = true;
    script.defer = true;
    script.addEventListener('load', initGoogleButton);
    document.head.appendChild(script);

    return () => {
      script.removeEventListener('load', initGoogleButton);
    };
  }, [clientId, mode]);

  if (clientId) {
    return (
      <div className="space-y-2">
        <div
          ref={buttonContainerRef}
          className="w-full min-h-[44px] flex items-center justify-center"
        />
        {!scriptReady && (
          <div className="h-[44px] rounded-md border border-[var(--border)] bg-[var(--bg-subtle)] flex items-center justify-center text-xs font-mono text-[var(--ink-muted)]">
            Loading Google Sign-In…
          </div>
        )}
        {isSubmitting && (
          <p className="text-xs font-mono text-[var(--accent-ink)] text-center">
            Verifying Google account with Scholaris…
          </p>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-2">
      <button
        type="button"
        onClick={() => setShowSetupHint((prev) => !prev)}
        style={{
          backgroundColor: 'var(--surface)',
          borderColor: 'var(--border)',
          color: 'var(--ink)',
        }}
        className="w-full min-h-[44px] px-4 rounded-md border text-sm font-semibold flex items-center justify-center gap-2.5 cursor-pointer hover:border-[var(--ink)] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
      >
        <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
          <path
            fill="#4285F4"
            d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z"
          />
          <path
            fill="#34A853"
            d="M12 24c3.3 0 6.08-1.09 8.1-2.96l-3.88-3.05c-1.1.74-2.51 1.18-4.22 1.18-3.24 0-5.99-2.19-6.97-5.13H1.03v3.14C3.04 21.17 7.21 24 12 24Z"
          />
          <path
            fill="#FBBC05"
            d="M5.03 14.04c-.25-.74-.39-1.54-.39-2.36 0-.82.14-1.62.39-2.36V6.18H1.03C.37 7.5 0 8.99 0 11.68s.37 4.18 1.03 5.5l4-3.14Z"
          />
          <path
            fill="#EA4335"
            d="M12 4.75c1.79 0 3.4.62 4.67 1.82l3.5-3.5C18.07 1.19 15.3 0 12 0 7.21 0 3.04 2.83 1.03 6.18l4 3.14C6.01 6.94 8.76 4.75 12 4.75Z"
          />
        </svg>
        <span>{mode === 'register' ? 'Sign up with Google' : 'Continue with Google'}</span>
      </button>

      {showSetupHint && (
        <p className="rounded-md border border-[var(--border)] bg-[var(--bg-subtle)] px-3 py-2 text-xs text-[var(--ink-2)] leading-relaxed">
          Google OAuth is wired and ready. Add your OAuth Client ID to{' '}
          <code className="font-mono text-[var(--ink)]">GOOGLE_CLIENT_ID</code> in{' '}
          <code className="font-mono text-[var(--ink)]">.env</code> and{' '}
          <code className="font-mono text-[var(--ink)]">NEXT_PUBLIC_GOOGLE_CLIENT_ID</code> in{' '}
          <code className="font-mono text-[var(--ink)]">apps/web/.env.local</code>, then restart the dev servers.
        </p>
      )}
    </div>
  );
}

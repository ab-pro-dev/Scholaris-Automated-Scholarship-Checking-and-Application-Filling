import React from 'react';
import Link from 'next/link';
import { ArrowLeft, ShieldCheck } from 'lucide-react';
import { LandingHeader } from '@/components/landing/landing-header';

interface AuthShellProps {
  eyebrow: string;
  title: string;
  subtitle: string;
  children: React.ReactNode;
}

export function AuthShell({ eyebrow, title, subtitle, children }: AuthShellProps) {
  return (
    <div className="min-h-screen flex flex-col">
      <LandingHeader />

      <main
        id="main-content"
        tabIndex={-1}
        className="flex-1 flex items-center py-10 sm:py-14 focus:outline-none"
      >
        <div className="max-w-5xl w-full mx-auto px-4 sm:px-6 grid grid-cols-1 lg:grid-cols-[1fr_26rem] gap-10 lg:gap-12 items-center">
          <div className="space-y-6">
            <Link
              href="/"
              className="inline-flex items-center gap-1.5 text-xs font-mono font-semibold text-[var(--ink-muted)] hover:text-[var(--ink)] transition-colors"
            >
              <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
              Back to public link verification
            </Link>

            <div className="space-y-3">
              <p className="font-mono text-xs font-semibold uppercase tracking-widest text-[var(--accent-ink)]">
                {eyebrow}
              </p>
              <h1 className="font-serif text-3xl sm:text-4xl font-bold tracking-tight leading-[1.12] text-[var(--ink)] [text-wrap:balance]">
                {title}
              </h1>
              <p className="text-base text-[var(--ink-2)] leading-relaxed max-w-lg [text-wrap:pretty]">
                {subtitle}
              </p>
            </div>

            <div
              style={{
                backgroundColor: 'var(--surface)',
                borderColor: 'var(--border)',
              }}
              className="rounded-lg border border-l-[3px] border-l-[var(--accent)] p-5 space-y-3 max-w-lg"
            >
              <div className="flex items-center gap-2 text-xs font-mono font-semibold text-[var(--accent-ink)]">
                <ShieldCheck className="w-4 h-4 shrink-0" aria-hidden="true" />
                Consent-Locked Application Vault
              </div>
              <ul className="space-y-1.5 text-xs sm:text-sm text-[var(--ink-2)] leading-relaxed">
                <li>• Build your academic profile and OCR transcript vault once.</li>
                <li>• Let Scholaris read verified portals and pre-fill application drafts.</li>
                <li>• Nothing is ever submitted without your explicit digital sign-off.</li>
              </ul>
            </div>
          </div>

          <section
            style={{
              backgroundColor: 'var(--surface)',
              borderColor: 'var(--border)',
            }}
            className="rounded-xl border border-t-[3px] border-t-[var(--accent)] p-6 sm:p-8 shadow-sm"
          >
            {children}
          </section>
        </div>
      </main>
    </div>
  );
}

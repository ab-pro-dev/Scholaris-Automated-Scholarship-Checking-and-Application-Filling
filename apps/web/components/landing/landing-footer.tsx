import React from 'react';
import Link from 'next/link';
import { Wordmark } from '@/components/orbit';

export function LandingFooter() {
  return (
    <footer
      style={{
        backgroundColor: 'var(--bg)',
        borderColor: 'var(--border)',
      }}
      className="border-t py-12"
    >
      <div className="orbit-wrap space-y-10">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-8">
          <div className="lg:col-span-5 space-y-3">
            <Link href="/" className="inline-flex items-center gap-2.5 cursor-pointer">
              <Wordmark />
            </Link>
            <p className="text-sm text-[var(--ink-2)] max-w-sm leading-relaxed">
              Check scholarship links, prepare your application and review every answer before you submit.
            </p>
          </div>

          <div className="lg:col-span-2 space-y-2.5">
            <h2 className="text-xs font-mono font-semibold uppercase tracking-wider text-[var(--ink-muted)]">
              Explore
            </h2>
            <ul className="space-y-2 text-sm text-[var(--ink-2)]">
              <li>
                <a href="#verify" className="hover:text-[var(--ink)] transition-colors">
                  Link Checker
                </a>
              </li>
              <li>
                <a href="#workflow" className="hover:text-[var(--ink)] transition-colors">
                  Workflow
                </a>
              </li>
              <li>
                <a href="#safeguards" className="hover:text-[var(--ink)] transition-colors">
                  Safeguards
                </a>
              </li>
              <li>
                <a href="#faq" className="hover:text-[var(--ink)] transition-colors">
                  FAQ
                </a>
              </li>
            </ul>
          </div>

          <div className="lg:col-span-3 space-y-2.5">
            <h2 className="text-xs font-mono font-semibold uppercase tracking-wider text-[var(--ink-muted)]">
              Safeguards
            </h2>
            <ul className="space-y-2 text-sm text-[var(--ink-2)]">
              <li>
                <a href="#faq-no-login-check" className="hover:text-[var(--ink)] transition-colors">
                  Free link checks
                </a>
              </li>
              <li>
                <a href="#faq-scam-blocking" className="hover:text-[var(--ink)] transition-colors">
                  Scam warnings
                </a>
              </li>
              <li>
                <a href="#faq-privacy-vault" className="hover:text-[var(--ink)] transition-colors">
                  Document privacy
                </a>
              </li>
              <li>
                <a href="#faq-mandatory-consent" className="hover:text-[var(--ink)] transition-colors">
                  Submission approval
                </a>
              </li>
            </ul>
          </div>

          <div className="lg:col-span-2 space-y-2.5">
            <h2 className="text-xs font-mono font-semibold uppercase tracking-wider text-[var(--ink-muted)]">
              Account
            </h2>
            <ul className="space-y-2 text-sm text-[var(--ink-2)]">
              <li>
                <Link
                  href="/register"
                  prefetch={false}
                  className="hover:text-[var(--ink)] transition-colors"
                >
                  Create Account
                </Link>
              </li>
              <li>
                <Link
                  href="/login"
                  prefetch={false}
                  className="hover:text-[var(--ink)] transition-colors"
                >
                  Sign In
                </Link>
              </li>
            </ul>
          </div>
        </div>

        <div
          style={{ borderColor: 'var(--border-subtle)' }}
          className="pt-6 border-t flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs text-[var(--ink-muted)]"
        >
          <p>© {new Date().getFullYear()} Scholaris.</p>
          <a href="#verify" className="hover:underline">Back to the link checker ↑</a>
        </div>
      </div>
    </footer>
  );
}

import React from 'react';
import Link from 'next/link';
import { GraduationCap } from 'lucide-react';

export function LandingFooter() {
  return (
    <footer
      style={{
        backgroundColor: 'var(--bg)',
        borderColor: 'var(--border)',
      }}
      className="border-t py-12"
    >
      <div className="max-w-6xl mx-auto px-4 sm:px-6 space-y-10">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-8">
          <div className="lg:col-span-5 space-y-3">
            <Link href="/" className="inline-flex items-center gap-2.5 cursor-pointer">
              <div
                style={{
                  backgroundColor: 'var(--primary)',
                  color: 'var(--on-primary)',
                }}
                className="w-8 h-8 rounded-md flex items-center justify-center"
              >
                <GraduationCap className="w-4 h-4" aria-hidden="true" />
              </div>
              <span className="font-serif text-lg font-bold tracking-tight text-[var(--ink)]">
                Scholaris
              </span>
            </Link>
            <p className="text-sm text-[var(--ink-2)] max-w-sm leading-relaxed">
              Academic link verification without sign-in, paired with a privacy-isolated, consent-gated workspace when you decide to apply.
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
                  Free Public URL Check
                </a>
              </li>
              <li>
                <a href="#faq-scam-blocking" className="hover:text-[var(--ink)] transition-colors">
                  Upfront-Fee Blocking
                </a>
              </li>
              <li>
                <a href="#faq-privacy-vault" className="hover:text-[var(--ink)] transition-colors">
                  Encrypted Vault Privacy
                </a>
              </li>
              <li>
                <a href="#faq-mandatory-consent" className="hover:text-[var(--ink)] transition-colors">
                  Signed Submission Gate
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
                  Create Student Account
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
          <p>© {new Date().getFullYear()} Scholaris. Verify first, apply with explicit consent.</p>
          <p className="font-mono">SSRF Network Firewall · Source-Tagged AI · Mandatory Consent Lock</p>
        </div>
      </div>
    </footer>
  );
}

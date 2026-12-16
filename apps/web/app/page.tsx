import React from 'react';
import Link from 'next/link';
import { ArrowRight } from 'lucide-react';
import { LandingHeader } from '@/components/landing/landing-header';
import { HeroChecker } from '@/components/landing/hero-checker';
import { FaqSection } from '@/components/landing/faq-section';
import { LandingFooter } from '@/components/landing/landing-footer';

const WORKFLOW_STEPS = [
  {
    index: '01',
    title: 'Verify Link Credibility Free',
    description:
      'Paste any scholarship URL on this page. Scholaris validates SSRF safety, classifies the domain tier, and screens for upfront-fee fraud before you create an account.',
    note: 'No login required',
  },
  {
    index: '02',
    title: 'Match Profile & Auto-Fill Forms',
    description:
      'Upload transcripts and build your student profile once. Scholaris analyzes the portal’s questions, extracts OCR facts, drafts tailored responses, and pre-fills the form automatically.',
    note: 'AI Auto-Fill Engine',
  },
  {
    index: '03',
    title: 'Review Provenance & Sign Consent',
    description:
      'Inspect every pre-filled field (PROFILE, DOCUMENT, USER_INPUT, AI_DRAFT) alongside a portal snapshot. Nothing is submitted until you sign explicit digital consent.',
    note: 'Human sign-off required',
  },
];

const SAFEGUARD_CELLS = [
  {
    code: 'GATE · 01',
    title: 'Mandatory Submission Lock',
    body: 'Playwright automations extract portal fields and pre-fill your application draft, then halt cleanly before external submission until an explicit student approval timestamp is recorded.',
  },
  {
    code: 'GATE · 02',
    title: 'Zero Fact Fabrication',
    body: 'When a portal asks for unconfirmed information, Scholaris flags a Missing Information item instead of inventing awards, dates, or GPA figures.',
  },
  {
    code: 'GATE · 03',
    title: 'CAPTCHA & External Login Handoff',
    body: 'Scholaris never stores your external portal passwords or attempts to bypass anti-bot challenges sessions pause cleanly (PAUSED_FOR_USER) for direct handoff.',
  },
  {
    code: 'GATE · 04',
    title: 'Tenant-Isolated Document Vault',
    body: 'Uploaded PDFs and DOCX certificates use expiring pre-signed S3 URLs, and encrypted passport identifiers are excluded from AI prompts and admin logs.',
  },
];

export default function HomePage() {
  return (
    <div className="min-h-screen flex flex-col">
      <LandingHeader />

      <main id="main-content" tabIndex={-1} className="flex-1 focus:outline-none">
        <HeroChecker />

        <section id="workflow" className="wf-v2 scroll-mt-16">
          <div className="max-w-6xl w-full mx-auto px-4 sm:px-6">
            <div className="wf2-split">
              <div className="space-y-5">
                <p className="font-mono text-xs font-semibold uppercase tracking-widest text-[var(--accent-ink)]">
                  How Scholaris Works
                </p>
                <h2 className="font-serif text-3xl sm:text-4xl lg:text-[2.75rem] font-bold tracking-tight leading-[1.12] text-[var(--ink)] [text-wrap:balance]">
                  From link verification to AI-filled applications in three steps
                </h2>
                <p className="text-base text-[var(--ink-2)] leading-relaxed [text-wrap:pretty]">
                  Check any portal for free first. Then let Scholaris read the form, match your records, and pre-fill your submission—without ever submitting behind your back.
                </p>
                <div className="pt-2 flex flex-wrap items-center gap-3">
                  <Link
                    href="/register"
                    prefetch={false}
                    style={{
                      backgroundColor: 'var(--primary)',
                      color: 'var(--on-primary)',
                    }}
                    className="wf-m3-cta inline-flex items-center gap-2 min-h-[44px] px-5 rounded-md text-sm font-bold hover:opacity-90 transition-opacity"
                  >
                    Start Your Student Vault
                    <ArrowRight className="w-4 h-4" aria-hidden="true" />
                  </Link>
                </div>
              </div>

              <div className="wf2-rail wf-m3-rail">
                {WORKFLOW_STEPS.map((step) => (
                  <article key={step.index} className="wf2-item wf-m3-card space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-xl font-bold text-[var(--accent-ink)] tabular-nums">
                        {step.index}
                      </span>
                      <span
                        style={{
                          backgroundColor: 'var(--bg-subtle)',
                          borderColor: 'var(--border-subtle)',
                        }}
                        className="px-2.5 py-0.5 rounded border font-mono text-xs font-semibold text-[var(--ink-muted)]"
                      >
                        {step.note}
                      </span>
                    </div>
                    <h3 className="font-serif text-xl font-bold text-[var(--ink)] leading-snug">
                      {step.title}
                    </h3>
                    <p className="text-sm text-[var(--ink-2)] leading-relaxed [text-wrap:pretty]">
                      {step.description}
                    </p>
                  </article>
                ))}
              </div>
            </div>
          </div>
        </section>

        {/* Swiss 2x2 Safeguard Architecture Matrix */}
        <section
          id="safeguards"
          style={{ borderColor: 'var(--border)' }}
          className="scroll-mt-16 border-t py-16 sm:py-20"
        >
          <div className="max-w-6xl mx-auto px-4 sm:px-6 space-y-10">
            <div className="max-w-2xl space-y-2.5">
              <h2 className="font-serif text-3xl sm:text-4xl font-bold tracking-tight text-[var(--ink)] [text-wrap:balance]">
                Strict boundaries enforced across API, worker, and UI
              </h2>
              <p className="text-base text-[var(--ink-2)] [text-wrap:pretty]">
                Built for international applicants who want AI speed with verifiable accuracy—never black-box auto-submissions.
              </p>
            </div>

            <div
              style={{
                backgroundColor: 'var(--surface)',
                borderColor: 'var(--border)',
              }}
              className="rounded-lg border grid grid-cols-1 md:grid-cols-2"
            >
              {SAFEGUARD_CELLS.map((cell, idx) => (
                <article
                  key={cell.code}
                  style={{ borderColor: 'var(--border-subtle)' }}
                  className={`p-6 sm:p-8 space-y-2.5 ${
                    idx < 2 ? 'border-b' : ''
                  } ${idx % 2 === 0 ? 'md:border-r' : ''} ${
                    idx === 2 ? 'border-b md:border-b-0' : ''
                  }`}
                >
                  <div className="font-mono text-xs font-bold text-[var(--accent-ink)]">
                    {cell.code}
                  </div>
                  <h3 className="font-serif text-xl font-bold text-[var(--ink)] [text-wrap:balance]">
                    {cell.title}
                  </h3>
                  <p className="text-sm text-[var(--ink-2)] leading-relaxed [text-wrap:pretty]">
                    {cell.body}
                  </p>
                </article>
              ))}
            </div>
          </div>
        </section>

        <FaqSection />

        {/* Closing Action Band */}
        <section
          style={{
            backgroundColor: 'var(--surface)',
            borderColor: 'var(--border)',
          }}
          className="border-t py-14 sm:py-16"
        >
          <div className="max-w-6xl mx-auto px-4 sm:px-6 flex flex-col lg:flex-row lg:items-center justify-between gap-6">
            <div className="space-y-2 max-w-2xl">
              <h2 className="font-serif text-2xl sm:text-3xl font-bold tracking-tight text-[var(--ink)] [text-wrap:balance]">
                Ready to let Scholaris verify and pre-fill your next scholarship?
              </h2>
              <p className="text-sm sm:text-base text-[var(--ink-2)] [text-wrap:pretty]">
                Public link checks stay open without signing in. Create a free student account to build your reusable document vault, auto-fill verified portals, and sign applications with full control.
              </p>
            </div>
            <div className="flex flex-wrap gap-3 shrink-0">
              <Link
                href="/register"
                prefetch={false}
                style={{
                  backgroundColor: 'var(--primary)',
                  color: 'var(--on-primary)',
                }}
                className="inline-flex items-center justify-center gap-2 min-h-[44px] px-6 rounded-md text-sm font-bold hover:opacity-90 transition-opacity duration-150 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
              >
                Create Student Account
                <ArrowRight className="w-4 h-4" aria-hidden="true" />
              </Link>
              <a
                href="#verify"
                style={{ borderColor: 'var(--border)', color: 'var(--ink)' }}
                className="inline-flex items-center justify-center min-h-[44px] px-5 rounded-md border text-sm font-bold hover:border-[var(--ink)] transition-colors duration-150 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
              >
                Verify Another URL
              </a>
            </div>
          </div>
        </section>
      </main>

      <LandingFooter />
    </div>
  );
}

'use client';

import React, { useEffect, useState } from 'react';
import { ChevronDown } from 'lucide-react';

const FAQS = [
  {
    id: 'ai-autofill',
    q: 'How does Scholaris automatically fill out scholarship applications?',
    a: 'Once a scholarship URL passes verification, Scholaris inspects the portal form, extracts required fields and essay prompts, matches them against your applicant profile and OCR-parsed transcripts, drafts editable responses, and pre-fills the form before pausing for your review.',
  },
  {
    id: 'no-login-check',
    q: 'Do I need an account just to check if a scholarship link is real or fake?',
    a: 'No. Paste any scholarship URL into the verification bar above to check domain credibility, HTTPS status, SSRF safety, and upfront-fee warning phrases without signing in. You only need an account to save scholarships, auto-fill forms from your profile, and sign applications.',
  },
  {
    id: 'mandatory-consent',
    q: 'Does Scholaris ever submit an application without my permission?',
    a: 'Never. Automations map and pre-fill verified form fields, then pause before any final submission button. Submitting requires you to inspect every field and portal snapshot on the Review page and sign explicit digital consent.',
  },
  {
    id: 'scam-blocking',
    q: 'What happens if Scholaris flags a scholarship as SUSPICIOUS?',
    a: 'Urls exhibiting upfront fee prompts, private-network SSRF targets, or credential-harvesting patterns are locked from browser auto-fill and application creation so your documents and identity stay protected.',
  },
  {
    id: 'source-provenance',
    q: 'How do I know AI essay drafts do not invent qualifications?',
    a: 'Every mapped value and draft is visibly tagged with its exact source—PROFILE, DOCUMENT (OCR), USER_INPUT, or editable AI_DRAFT. Unconfirmed facts always surface in a Missing Information queue for your input.',
  },
  {
    id: 'privacy-vault',
    q: 'How are transcripts, PDFs, and passport details isolated?',
    a: 'Uploaded PDFs and images reside in tenant-isolated S3 storage accessed through expiring pre-signed URLs. Passport numbers are stored encrypted and explicitly excluded from AI prompts, and Scholaris never stores external portal passwords.',
  },
];

export function FaqSection() {
  const [openId, setOpenId] = useState<string>(FAQS[0].id);

  useEffect(() => {
    const syncHash = () => {
      const hash = window.location.hash.replace('#', '');
      if (hash.startsWith('faq-')) {
        const target = hash.slice(4);
        if (FAQS.some((item) => item.id === target)) {
          setOpenId(target);
        }
      }
    };
    syncHash();
    window.addEventListener('hashchange', syncHash);
    return () => window.removeEventListener('hashchange', syncHash);
  }, []);

  const toggle = (id: string) => {
    setOpenId((prev) => (prev === id ? '' : id));
  };

  return (
    <section
      id="faq"
      style={{
        backgroundColor: 'var(--bg-subtle)',
        borderColor: 'var(--border)',
      }}
      className="scroll-mt-16 border-t py-16 sm:py-20"
    >
      <div className="max-w-3xl mx-auto px-4 sm:px-6 space-y-8">
        <div className="space-y-2 text-center">
          <h2 className="font-serif text-3xl sm:text-4xl font-bold tracking-tight text-[var(--ink)] [text-wrap:balance]">
            Frequently asked questions
          </h2>
          <p className="text-sm sm:text-base text-[var(--ink-muted)]">
            Clear rules covering AI form auto-filling, public link verification, vault privacy, and consent.
          </p>
        </div>

        <div
          style={{
            backgroundColor: 'var(--surface)',
            borderColor: 'var(--border)',
          }}
          className="rounded-lg border divide-y divide-[var(--border-subtle)] overflow-hidden"
        >
          {FAQS.map((item) => {
            const isOpen = openId === item.id;
            return (
              <div key={item.id} id={`faq-${item.id}`}>
                <h3>
                  <button
                    type="button"
                    onClick={() => toggle(item.id)}
                    aria-expanded={isOpen}
                    aria-controls={`faq-panel-${item.id}`}
                    className="w-full min-h-[52px] px-5 py-4 flex items-center justify-between gap-4 text-left text-sm sm:text-base font-bold text-[var(--ink)] cursor-pointer hover:bg-[var(--bg-subtle)] transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--accent)]"
                  >
                    <span>{item.q}</span>
                    <ChevronDown
                      className={`w-4 h-4 text-[var(--ink-muted)] shrink-0 transition-transform duration-200 ${
                        isOpen ? 'rotate-180 text-[var(--ink)]' : ''
                      }`}
                      aria-hidden="true"
                    />
                  </button>
                </h3>
                {isOpen && (
                  <div
                    id={`faq-panel-${item.id}`}
                    className="px-5 pb-5 text-sm text-[var(--ink-2)] leading-relaxed [text-wrap:pretty]"
                  >
                    <p className="max-w-[54ch]">{item.a}</p>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
}

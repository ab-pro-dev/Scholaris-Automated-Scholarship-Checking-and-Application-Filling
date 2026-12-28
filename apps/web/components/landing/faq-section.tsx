'use client';

import React, { useEffect, useState } from 'react';
import { ChevronDown } from 'lucide-react';

const FAQS = [
  {
    id: 'ai-autofill',
    q: 'How does Scholaris automatically fill out scholarship applications?',
    a: 'For supported forms, Scholaris matches questions to your profile and documents and suggests answers. You review and edit the draft before deciding whether to submit.',
  },
  {
    id: 'no-login-check',
    q: 'Do I need an account just to check if a scholarship link is real or fake?',
    a: 'No. Paste a public scholarship link to check the website and look for warning signs. You only need an account to save your work or prepare an application.',
  },
  {
    id: 'mandatory-consent',
    q: 'Does Scholaris ever submit an application without my permission?',
    a: 'No. You review the answers and give explicit approval before submission. Checking a link or opening a draft never submits it.',
  },
  {
    id: 'scam-blocking',
    q: 'What happens if Scholaris flags a scholarship as SUSPICIOUS?',
    a: 'Scholaris blocks application creation and form filling. Contact the institution through its official website before sharing documents or paying a fee.',
  },
  {
    id: 'source-provenance',
    q: 'How do I check the answers in a draft?',
    a: 'Check the source shown beside each answer. You can edit AI suggestions, correct mistakes and fill in missing information before you approve a draft.',
  },
  {
    id: 'privacy-vault',
    q: 'How are my documents protected?',
    a: 'Your files are private to your account. Document links expire, and passport numbers are excluded from AI prompts. Keep external portal passwords private.',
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
      className="scroll-mt-20 border-t py-16 sm:py-20"
    >
      <div className="max-w-3xl mx-auto px-4 sm:px-6 space-y-8">
        <div className="space-y-2 text-center">
          <h2 className="font-serif text-3xl sm:text-4xl font-bold tracking-tight text-[var(--ink)] [text-wrap:balance]">
            Frequently asked questions
          </h2>
          <p className="text-sm sm:text-base text-[var(--ink-muted)]">
            What happens to your information, from the first check to the final review.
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
              <div key={item.id} id={`faq-${item.id}`} className="scroll-mt-20">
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

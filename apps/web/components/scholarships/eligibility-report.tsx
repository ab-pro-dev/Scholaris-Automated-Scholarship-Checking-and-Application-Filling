import Link from 'next/link';
import { ArrowRight, CheckCircle2, CircleHelp, XCircle } from 'lucide-react';
import type { EligibilityRequirementDTO, EligibilityResultDTO } from '@scholaris/types';

const outcomes = {
  ELIGIBLE: 'Profile matches',
  INELIGIBLE: 'Requirements not met',
  INSUFFICIENT_INFO: 'More information needed',
};

export function readable(value: string) {
  if (value === 'EDUCATION_GPA') return 'GPA';
  if (value === 'EDUCATION_FIELD') return 'Field of study';
  const text = value.replaceAll('_', ' ').toLowerCase();
  return (text.charAt(0).toUpperCase() + text.slice(1))
    .replace(/\b(gpa|ielts|toefl)\b/gi, acronym => acronym.toUpperCase());
}

export function Requirements({ items }: { items: EligibilityRequirementDTO[] }) {
  const operators = { GTE: 'at least', LTE: 'at most', IN: 'one of', EQ: '' };
  return (
    <ol className="divide-y divide-[var(--border-subtle)]">
      {items.map(item => (
        <li key={item.id} className="py-4">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <strong>{readable(item.category)}</strong>
            <span className="text-sm text-[var(--ink-muted)]">{item.isMandatory ? 'Required' : 'Preferred'}</span>
          </div>
          <p className="mt-1 text-[var(--ink-2)]">
            {item.description || [operators[item.operator], item.requiredValue].filter(Boolean).join(' ')}
          </p>
        </li>
      ))}
    </ol>
  );
}

export function EligibilityReport({ result }: { result: EligibilityResultDTO }) {
  const { criteriaBreakdown: criteria, summary } = result;
  if (!criteria.length) {
    return <p role="status">No criteria were available to compare. Confirm the requirements with the provider.</p>;
  }
  const missing = summary?.missingProfileFields ?? [];
  return (
    <section aria-label="Eligibility result" className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h3 className="text-xl font-bold">{outcomes[result.status]}</h3>
        <span className="text-[var(--accent-ink)] font-bold tabular-nums">{result.score}% match</span>
      </div>
      <p className="text-sm leading-relaxed text-[var(--ink-2)]">
        {summary && summary.mandatoryTotal > 0 && `${summary.mandatorySatisfied} of ${summary.mandatoryTotal} required criteria met. `}
        The score gives partial credit for unconfirmed criteria. The provider makes the final decision.
      </p>
      {(missing.length > 0 || criteria.some(c => c.isMet === null)) && (
        <div className="border-l-2 border-[var(--accent-ink)] pl-4">
          {missing.length > 0 && <p>Missing details: {missing.map(readable).join(', ')}</p>}
          <Link href="/profile" className="inline-flex min-h-11 items-center gap-2 font-bold text-[var(--accent-ink)] hover:underline">
            Update profile <ArrowRight size={16} aria-hidden="true" />
          </Link>
        </div>
      )}
      <ul className="divide-y divide-[var(--border-subtle)]">
        {criteria.map(c => {
          const Icon = c.isMet === true ? CheckCircle2 : c.isMet === false ? XCircle : CircleHelp;
          const label = c.isMet === true ? 'Met' : c.isMet === false ? 'Not met' : 'Unconfirmed';
          const color = c.isMet === true ? 'text-emerald-800 dark:text-emerald-300'
            : c.isMet === false ? 'text-red-800 dark:text-red-300' : 'text-amber-900 dark:text-amber-200';
          return (
            <li key={c.requirementId} className="flex gap-3 py-4">
              <Icon className={`mt-0.5 size-5 shrink-0 ${color}`} aria-hidden="true" />
              <div className="min-w-0">
                <strong>{readable(c.category)}</strong>
                <span className={`text-sm font-semibold ${color}`}> · {label}</span>
                {c.isMandatory !== undefined && <span className="text-sm text-[var(--ink-muted)]"> · {c.isMandatory ? 'Required' : 'Preferred'}</span>}
                <p className="mt-1 text-sm text-[var(--ink-2)] leading-relaxed">{c.explanation}</p>
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

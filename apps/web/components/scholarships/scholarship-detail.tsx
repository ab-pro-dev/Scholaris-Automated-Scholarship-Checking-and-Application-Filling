import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { AlertTriangle, ArrowRight, ChevronDown, ExternalLink, Lock, ShieldCheck, ShieldQuestion } from 'lucide-react';
import type { EligibilityResultDTO, VerificationStatus } from '@scholaris/types';
import {
  createApplication, evaluateEligibility, extractRequirements, getRequirements, verifyScholarship,
  type ScholarshipItem, type VerificationResult,
} from '@/lib/scholarships-client';
import { EligibilityReport, readable, Requirements } from './eligibility-report';

const verdicts = {
  VERIFIED: ['Verified', 'text-emerald-800 dark:text-emerald-300', ShieldCheck],
  UNCERTAIN: ['Needs review', 'text-amber-900 dark:text-amber-200', ShieldQuestion],
  PENDING: ['Not checked', 'text-[var(--ink-muted)]', ShieldQuestion],
  SUSPICIOUS: ['Suspicious · Blocked', 'text-red-800 dark:text-red-300', AlertTriangle],
} as const;

export function Verdict({ status }: { status: VerificationStatus }) {
  const [label, color, Icon] = verdicts[status] ?? verdicts.UNCERTAIN;
  return <span className={`inline-flex items-center gap-1.5 text-sm font-semibold ${color}`}><Icon size={17} aria-hidden="true" />{label}</span>;
}

export type Listing = ScholarshipItem & { check?: VerificationResult; match?: EligibilityResultDTO };

function Source({ item }: { item: Listing }) {
  const pending = item.verificationStatus === 'PENDING';
  const blocked = item.verificationStatus === 'SUSPICIOUS';
  const source = item.check;
  const flags = source?.scamFlags ?? item.sources.flatMap(s =>
    Array.isArray(s.scamFlagsDetected) ? s.scamFlagsDetected.filter(flag => typeof flag === 'string') : []);
  const evidence = source ? [source] : item.sources;
  let website: URL | undefined;
  try { website = new URL(item.websiteUrl); } catch { /* Skip malformed provider links. */ }
  return (
    <div className="space-y-3">
      <Verdict status={item.verificationStatus} />
      <h2 className="text-2xl sm:text-3xl font-bold tracking-tight">{item.title}</h2>
      <div className="flex flex-wrap gap-x-4 gap-y-1 text-sm text-[var(--ink-muted)]">
        <span>{item.providerName}</span>
        {website && ['http:', 'https:'].includes(website.protocol) && !website.username && !website.password &&
          (blocked ? <span>{website.hostname}</span> :
            <a href={website.href} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 underline">
              {website.hostname} <ExternalLink size={14} aria-label="Opens in a new tab" />
            </a>)}
        {item.deadline && <span>Deadline {new Date(item.deadline).toLocaleDateString(undefined, { dateStyle: 'medium', timeZone: 'UTC' })}</span>}
      </div>
      {pending ? <p>Verify this source to check for warning signs before sharing your details.</p> :
        <p className="leading-relaxed text-[var(--ink-2)]">{item.verificationSummary}</p>}
      {item.verificationStatus === 'UNCERTAIN' &&
        <p className="text-amber-900 dark:text-amber-200">Confirm the listing and deadline directly with the provider before sharing personal information.</p>}
      {blocked && <p className="flex items-start gap-2 text-red-800 dark:text-red-300">
        <Lock size={18} className="shrink-0 mt-1" aria-hidden="true" />
        Requirements extraction, eligibility checks and applications are blocked. Contact the provider through a trusted channel.
      </p>}
      {flags.length > 0 && <ul className="list-disc pl-5 text-red-800 dark:text-red-300">
        {[...new Set(flags)].map(flag => <li key={flag}>{readable(flag)}</li>)}
      </ul>}
      {!pending && <details className="text-sm">
        <summary className="cursor-pointer font-bold py-3">Verification evidence</summary>
        <p>Verification confidence: {item.verificationScore}%</p>
        {evidence.map((entry, i) => (
          <div key={i} className="mt-2 text-[var(--ink-2)]">
            {'sourceDomain' in entry && <strong>{entry.sourceDomain} · </strong>}
            {entry.institutionMatch ? 'Institution matched' : 'Institution match unconfirmed'}
            {entry.evidenceNotes && <p className="mt-1">{entry.evidenceNotes}</p>}
          </div>
        ))}
      </details>}
    </div>
  );
}

type Operation = 'verify' | 'extract' | 'check' | 'draft';

export function ScholarshipDetail({ item, update, busy, setBusy }: {
  item: Listing;
  update: (value: Listing) => void;
  busy: boolean;
  setBusy: (value: boolean) => void;
}) {
  const router = useRouter();
  const [operation, setOperation] = useState<Operation | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const blocked = item.verificationStatus === 'SUSPICIOUS';
  const checked = item.verificationStatus !== 'PENDING';

  async function run(action: Operation) {
    if (busy || (blocked && action !== 'verify')) return;
    setBusy(true);
    setOperation(action);
    setError('');
    setNotice('');
    try {
      if (action === 'verify') {
        const check = await verifyScholarship(item.id);
        update({ ...item, check, verificationStatus: check.status, verificationScore: check.confidenceScore,
          verificationSummary: check.summary, match: undefined });
        setNotice(`Source checked. ${verdicts[check.status][0]}.`);
      } else if (action === 'extract') {
        const { requirements } = await extractRequirements(item.id);
        update({ ...item, requirements, match: undefined });
        setNotice(requirements.length ? 'Requirements updated. Run a new eligibility check.' : 'No criteria found. Confirm the requirements with the provider.');
      } else if (action === 'check') {
        const match = await evaluateEligibility(item.id);
        // The matcher can extract requirements automatically on the first check.
        let requirements = item.requirements;
        if (!requirements.length) {
          try {
            requirements = await getRequirements(item.id);
          } catch {
            setError('Could not reload the requirements. Your eligibility result is shown below.');
          }
        }
        update({ ...item, match, requirements });
        setNotice('Eligibility check complete.');
      } else {
        const application = await createApplication(item.id);
        router.push(`/applications/${application.id}/review`);
        return;
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to complete your request. Please try again.');
    }
    setBusy(false);
    setOperation(null);
  }

  return (
    <article className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-5 sm:p-8 [overflow-wrap:anywhere]">
      <Source item={item} />
      <div className="mt-4 flex flex-wrap gap-3">
        <button disabled={busy} className={checked ? 'sch-button' : 'sch-button sch-primary'} onClick={() => run('verify')}>
          {operation === 'verify' ? 'Verifying…' : checked ? 'Recheck source' : 'Verify source'}
        </button>
        {!blocked && <button disabled={busy} className={checked ? 'sch-button sch-primary' : 'sch-button'} onClick={() => run('check')}>
          {operation === 'check' ? 'Checking…' : item.match ? 'Recheck eligibility' : 'Check eligibility'}
        </button>}
      </div>
      <div role="status" className="mt-3 text-sm text-[var(--ink-2)]">{notice}</div>
      {error && <p role="alert" className="mt-3 text-red-800 dark:text-red-300">{error}</p>}
      {!blocked && <>
        <div className="mt-6 border-t border-[var(--border)] pt-6">
          {item.match ? <EligibilityReport result={item.match} /> :
            <p className="text-[var(--ink-2)]">Check eligibility to compare the criteria with your profile. If no criteria are listed, Scholaris will look for them first.</p>}
        </div>
        <details className="mt-4 border-y border-[var(--border)] group">
          <summary className="flex cursor-pointer items-center justify-between gap-3 py-5 font-bold">
            Requirements ({item.requirements.length}) <ChevronDown className="group-open:rotate-180" size={18} aria-hidden="true" />
          </summary>
          <Requirements items={item.requirements} />
          <button className="sch-button mb-5" disabled={busy} onClick={() => run('extract')}>
            {operation === 'extract' ? 'Finding requirements…' : item.requirements.length ? 'Refresh requirements' : 'Find requirements'}
          </button>
        </details>
        <div className="mt-6 flex flex-wrap items-center justify-between gap-4">
          <p className="text-sm text-[var(--ink-muted)]">A draft won’t submit your application.</p>
          <button className="sch-button" disabled={busy} onClick={() => run('draft')}>
            {operation === 'draft' ? 'Opening…' : 'Start application'} <ArrowRight size={16} aria-hidden="true" />
          </button>
        </div>
      </>}
    </article>
  );
}

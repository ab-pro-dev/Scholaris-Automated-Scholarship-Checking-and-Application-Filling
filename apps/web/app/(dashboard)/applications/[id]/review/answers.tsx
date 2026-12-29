import Link from 'next/link';
import { useEffect, useState } from 'react';
import type { ReviewFieldItem, ApplicationReviewDTO } from '@scholaris/types';
import { Download, FileText } from 'lucide-react';
import { downloadDocument, listDocuments, type DocumentItem } from '@/lib/vault-client';

type FileOption = Pick<DocumentItem, 'id' | 'name' | 'category' | 'sizeBytes'>;
type Missing = ApplicationReviewDTO['unresolvedMissingItems'][number];

export function useReviewFiles(needed: boolean) {
  const [files, setFiles] = useState<FileOption[]>([]);
  const [state, setState] = useState<'loading' | 'ready' | 'failed'>('loading');
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!needed) return;
    let active = true;
    setState('loading');
    listDocuments().then(items => {
      if (!active) return;
      setFiles(items.map(({ id, name, category, sizeBytes }) => ({ id, name, category, sizeBytes })));
      setState('ready');
    }).catch(() => { if (active) setState('failed'); });
    return () => { active = false; };
  }, [needed, attempt]);
  return { files, state, retry: () => setAttempt(n => n + 1) };
}

export function DocumentList({ files, children }: { files: FileOption[]; children: React.ReactNode }) {
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  async function download(file: FileOption) {
    setFailed(false);
    setBusy(true);
    try {
      await downloadDocument(file);
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }
  return <section className="review-box">
    <h2>Saved documents</h2>
    {files.length ? <ul>{files.map(file => <li key={file.id} className="review-doc">
      <FileText size={18} aria-hidden="true" />
      <div className="min-w-0 flex-1"><strong>{file.name}</strong>
        <p className="review-muted">{file.category.replaceAll('_', ' ').toLowerCase()} · {Math.ceil(file.sizeBytes / 1024)} KB</p>
      </div>
      <button className="review-button" aria-label={`Download ${file.name}`} disabled={busy} onClick={() => download(file)}><Download size={17} /></button>
    </li>)}</ul> : <p>No saved documents to display.</p>}
    {failed && <p role="alert">Couldn’t download this file. Try again.</p>}
    <Link href="/documents" target="_blank" rel="noopener noreferrer" className="orbit-link">Open vault in a new tab</Link>
    {children}
  </section>;
}

const sources = { USER_INPUT: 'Your answer', PROFILE: 'Profile', DOCUMENT: 'Document', AI_DRAFT: 'AI draft · Check facts' };

export function Answer({ field, missing, value, files, locked, canSave = true, busy, change, save, reset }: {
  field?: ReviewFieldItem;
  missing?: Missing;
  value: string;
  files: FileOption[];
  locked: boolean;
  canSave?: boolean;
  busy: boolean;
  change: (value: string) => void;
  save: () => void;
  reset: () => void;
}) {
  const label = field?.label || missing?.fieldLabel || field?.fieldKey || missing?.prompt || 'Additional information';
  const id = 'answer-' + (missing?.id || field?.fieldId);
  const file = field?.fieldType === 'FILE' || missing?.category === 'DOCUMENT_UPLOAD';
  const long = field?.fieldType === 'TEXTAREA' || missing?.category === 'ESSAY_RESPONSE' || field?.sourceType === 'AI_DRAFT';
  const required = !!missing || field?.isRequired;
  const dirty = value !== (field?.mappedValue ?? '');
  const source = field?.sourceType;
  const choices = field?.fieldType === 'CHECKBOX' ? ['Yes', 'No'] :
    ['SELECT', 'RADIO'].includes(field?.fieldType ?? '') && Array.isArray(field?.options)
      ? field.options.filter(option => typeof option === 'string') : [];
  const props = { id, value, disabled: busy || locked, required, onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => change(e.target.value) };
  return <div className="review-answer">
    <div className="review-caption">
      <label htmlFor={id}>{label}</label>
      <span className={source === 'AI_DRAFT' || dirty ? 'review-accent' : 'review-muted'}>
        {dirty ? 'Unsaved' : source && field?.mappedValue ? sources[source] : missing ? 'Required' : 'No source'}
        {required && (!missing || dirty || field?.mappedValue) && ' · Required'}
      </span>
    </div>
    {missing?.prompt && missing.prompt !== label && <p className="review-muted">{missing.prompt}</p>}
    <div className="review-input-row">
      {file ? <select {...props}>
        <option value="">Choose a vault document</option>
        {value && !files.some(f => f.id === value) && <option value={value} disabled>Document unavailable</option>}
        {files.map(f => <option key={f.id} value={f.id}>{f.name} · {f.category.toLowerCase().replaceAll('_', ' ')}</option>)}
      </select> : choices.length ? <select {...props}>
        <option value="">Choose an answer</option>
        {value && !choices.includes(value) && <option>{value}</option>}
        {choices.map((option, i) => <option key={i}>{option}</option>)}
      </select> : long ? <textarea {...props} rows={5} /> :
        <input {...props} type={field?.fieldType === 'DATE' && (!value || /^\d{4}-\d{2}-\d{2}$/.test(value)) ? 'date' : 'text'} />}
      {!locked && canSave && (dirty || missing) && <button type="button" className="review-button" disabled={busy || (!!required && !value.trim())}
        aria-label={`Save ${label}`} onClick={save}>Save</button>}
    </div>
    {dirty && <button type="button" className="review-text" disabled={busy} onClick={reset}>Discard edit</button>}
  </div>;
}

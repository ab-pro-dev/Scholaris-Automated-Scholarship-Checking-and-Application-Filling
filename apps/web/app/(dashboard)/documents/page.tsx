'use client';

import Link from 'next/link';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowRight, CheckCircle2, CircleAlert, Clock3, Download, FileText, RefreshCw, ScanLine, Search, Trash2 } from 'lucide-react';
import { deleteDocument, downloadDocument, listDocuments, reprocessDocument, type DocumentItem } from '@/lib/vault-client';
import { categories, size, UploadForm } from './upload';
import './vault.css';

const states = {
  PENDING: ['Queued', Clock3, 'text-[var(--ink-muted)]'],
  PROCESSING: ['Reading text', ScanLine, 'text-[var(--accent-ink)]'],
  FAILED: ['Text extraction failed', CircleAlert, 'text-red-800 dark:text-red-300'],
  COMPLETED: ['Text extracted', CheckCircle2, 'text-emerald-800 dark:text-emerald-300'],
} as const;

const pending = (doc: DocumentItem) => doc.ocrStatus === 'PENDING' || doc.ocrStatus === 'PROCESSING';

// Keep extracted content, storage keys and account identifiers out of the file list.
function metadata({ id, name, sizeBytes, category, createdAt, mimeType, ocrStatus }: DocumentItem) {
  return { id, name, sizeBytes, category, createdAt, mimeType, ocrStatus };
}

type Action = 'download' | 'retry' | 'delete';

export default function DocumentVaultPage() {
  const [files, setFiles] = useState<DocumentItem[]>([]);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [loadError, setLoadError] = useState('');
  const version = useRef(0);
  const checks = useRef(0);
  const refresh = useRef<HTMLButtonElement>(null);

  const load = useCallback(async (background = false) => {
    const request = ++version.current;
    if (!background) {
      checks.current = 0;
      setLoading(true);
      setError('');
      setNotice('');
    }
    try {
      const items = await listDocuments();
      if (request !== version.current) return;
      setFiles(items.map(metadata));
      setLoadError('');
    } catch {
      if (request === version.current) setLoadError('Couldn’t refresh your files. Check your connection and try again.');
    } finally {
      if (request === version.current) setLoading(false);
    }
  }, []);

  // Invalidate outstanding list responses on unmount and before file changes.
  const invalidateRequests = useCallback(() => { version.current++; }, []);
  useEffect(() => {
    void load();
    return invalidateRequests;
  }, [load, invalidateRequests]);

  const disabled = !!busy || loading;
  // The list endpoint also sends extracted text. Limit background requests and
  // schedule the next one only after the previous response has been handled.
  const processing = files.some(pending);
  useEffect(() => {
    if (disabled || loadError || !processing || checks.current >= 4) return;
    const timer = window.setInterval(() => {
      if (document.hidden) return;
      window.clearInterval(timer);
      checks.current++;
      void load(true);
    }, 15000);
    return () => window.clearInterval(timer);
  }, [files, disabled, loadError, load, processing]);

  function begin(operation: string) {
    invalidateRequests();
    setBusy(operation);
    setError('');
    setNotice('');
  }

  async function act(doc: DocumentItem, action: Action) {
    if (disabled) return;
    if (action === 'delete' && !window.confirm(`Delete “${doc.name}” from your vault? This cannot be undone.`)) return;
    begin(action + doc.id);
    try {
      if (action === 'delete') {
        await deleteDocument(doc.id);
        setFiles(prev => prev.filter(f => f.id !== doc.id));
        setNotice('Document deleted.');
        requestAnimationFrame(() => refresh.current?.focus({ preventScroll: true }));
      } else if (action === 'retry') {
        const updated = await reprocessDocument(doc.id);
        checks.current = 0;
        setFiles(prev => prev.map(f => f.id === doc.id ? metadata(updated) : f));
        setNotice('Text extraction queued.');
      } else {
        await downloadDocument(doc);
      }
    } catch {
      setError(action === 'retry' ? 'Couldn’t restart text extraction. Refresh your files and try again.'
        : `Couldn’t ${action} the file. Refresh your files and try again.`);
    } finally {
      setBusy('');
    }
  }

  const term = search.trim().toLowerCase();
  const visible = files.filter(f => [f.name, categories[f.category]].some(value => value.toLowerCase().includes(term)));
  return (
    <div className="vault">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-4xl sm:text-5xl lg:text-6xl font-bold tracking-[-.04em]">Document vault</h1>
          <p className="mt-3 sm:text-lg text-[var(--ink-2)]">Keep your transcripts, CV and supporting files ready for applications.</p>
        </div>
        <Link className="orbit-link" href="/profile">Edit profile <ArrowRight size={18} /></Link>
      </header>
      <div className="vault-layout">
        <UploadForm disabled={disabled} onStart={() => begin('upload')} onFinish={item => {
          setBusy('');
          if (!item) return;
          checks.current = 0;
          setSearch('');
          setFiles(prev => [metadata(item), ...prev.filter(f => f.id !== item.id)]);
          setNotice(`Uploaded “${item.name}”.`);
        }} />
        <section className="min-w-0" aria-labelledby="files-heading">
          <div className="flex flex-wrap justify-between items-center gap-3">
            <h2 id="files-heading">Your files{!loading && !loadError && <span className="vault-count">{files.length}</span>}</h2>
            <button disabled={disabled} ref={refresh} onClick={() => load()}>
              <RefreshCw size={16} className={loading ? 'animate-spin' : ''} /> Refresh
            </button>
          </div>
          <p className="vault-muted mt-2">Text extraction (OCR) runs after upload. You can download the original while you wait.</p>
          {files.length > 0 && <label className="vault-search">
            <Search size={19} aria-hidden="true" />
            <input type="search" aria-label="Search files" placeholder="Search by file name or category"
              value={search} onChange={e => setSearch(e.target.value)} />
          </label>}
          <p role="status" className="text-[var(--accent-ink)] empty:hidden mt-4">{loading ? 'Refreshing files…' : notice}</p>
          {processing && checks.current >= 4 && !loadError &&
            <p className="vault-muted mt-3">Still processing. Select Refresh to check again.</p>}
          {(error || loadError) && <p role="alert">{error || loadError}</p>}
          {!loading && !loadError && !visible.length && <div className="mt-6 py-6 border-t border-[var(--border)]">
            <h3 className="text-lg font-bold">{files.length ? 'No matching files' : 'No documents yet'}</h3>
            {files.length ? <button className="mt-3" onClick={() => setSearch('')}>Clear search</button>
              : <p className="vault-muted mt-2">Choose a category and a file, then select Upload document.</p>}
          </div>}
          <ul className="mt-4">
            {visible.map(doc => {
              const [label, Icon, color] = states[doc.ocrStatus];
              const failed = doc.ocrStatus === 'FAILED';
              return <li key={doc.id} className="vault-row">
                <FileText className="vault-file" size={23} aria-hidden="true" />
                <div className="min-w-0">
                  <h3 className="font-bold">{doc.name}</h3>
                  <p className="vault-muted mt-1">{categories[doc.category]} · {size(doc.sizeBytes)} · {new Date(doc.createdAt).toLocaleDateString(undefined, { dateStyle: 'medium' })}</p>
                  <span className={`flex items-center gap-1.5 mt-2 text-sm font-semibold ${color}`}><Icon size={16} />{label}</span>
                </div>
                <div className="vault-actions">
                  <button disabled={disabled} aria-label={`Download ${doc.name}`} onClick={() => act(doc, 'download')}>
                    <Download size={17} />{busy === 'download' + doc.id ? 'Preparing…' : 'Download'}
                  </button>
                  {!pending(doc) && <button disabled={disabled} aria-label={`Reprocess OCR for ${doc.name}`} onClick={() => act(doc, 'retry')}>
                    <RefreshCw size={16} />{failed ? 'Retry OCR' : 'Rerun OCR'}
                  </button>}
                  <button disabled={disabled} aria-label={`Delete ${doc.name}`} onClick={() => act(doc, 'delete')}>
                    <Trash2 size={17} />
                  </button>
                </div>
              </li>;
            })}
          </ul>
        </section>
      </div>
    </div>
  );
}

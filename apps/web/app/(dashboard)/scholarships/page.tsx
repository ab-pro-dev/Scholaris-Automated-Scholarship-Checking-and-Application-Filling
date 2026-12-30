'use client';

import { Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { ArrowRight, ChevronRight, Link2, Plus, RefreshCw, Search } from 'lucide-react';
import { analyzeScholarship, listScholarships, pageSize } from '@/lib/scholarships-client';
import { ScholarshipDetail, Verdict, type Listing } from '@/components/scholarships/scholarship-detail';
import './workspace.css';

function ScholarshipsWorkspace() {
  const initialUrl = useSearchParams().get('url') || '';
  const [url, setUrl] = useState(initialUrl);
  const [title, setTitle] = useState('');
  const [adding, setAdding] = useState(Boolean(initialUrl));
  const [items, setItems] = useState<Listing[]>([]);
  const [revision, setRevision] = useState(0);
  const [selected, setSelected] = useState('');
  const [search, setSearch] = useState('');
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(1);
  const [more, setMore] = useState(false);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [listError, setListError] = useState('');
  const [formError, setFormError] = useState('');
  const [notice, setNotice] = useState('');
  const detail = useRef<HTMLDivElement>(null);
  const current = items.find(item => item.id === selected) ?? items[0];
  const disabled = busy || loading || saving;

  useEffect(() => {
    if (initialUrl) {
      setUrl(initialUrl);
      setAdding(true);
    }
  }, [initialUrl]);

  const load = useCallback(async (term: string, { number = 1, append = false, resetSelection = false } = {}) => {
    setLoading(true);
    setListError('');
    setNotice('');
    try {
      const batch = await listScholarships(number, term);
      setItems(prev => {
        if (!append) return batch;
        const known = new Set(prev.map(item => item.id));
        return [...prev, ...batch.filter(item => !known.has(item.id))];
      });
      if (!append) setRevision(n => n + 1);
      if (resetSelection) setSelected('');
      setMore(batch.length === pageSize);
      setPage(number);
      setQuery(term);
    } catch {
      setListError('Could not load scholarships. Check your connection and try again.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void load(''); }, [load]);

  function select(id: string, message = '') {
    setNotice(message);
    setSelected(id);
    requestAnimationFrame(() => {
      detail.current?.focus({ preventScroll: true });
      detail.current?.scrollIntoView({ block: 'start' });
    });
  }

  async function add(event: React.FormEvent) {
    event.preventDefault();
    if (disabled) return;
    setFormError('');
    try {
      const value = new URL(url.trim());
      if (!['http:', 'https:'].includes(value.protocol) || value.username || value.password) throw new Error();
    } catch {
      setFormError('Enter a public link starting with https:// or http:// without login details.');
      return;
    }
    setSaving(true);
    try {
      const { scholarship, isExisting } = await analyzeScholarship({ url: url.trim(), title: title.trim() || undefined });
      setItems(prev => [scholarship, ...(query ? [] : prev.filter(item => item.id !== scholarship.id))]);
      if (query) { setPage(0); setMore(true); }
      setSearch('');
      setQuery('');
      setListError('');
      setAdding(false);
      setTitle('');
      setUrl('');
      setRevision(n => n + 1);
      select(scholarship.id, isExisting ? 'Opened the existing listing.' : 'Link added. Verify the source to see the evidence.');
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Could not add the link. Try again.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="sch-workspace">
      <div className="flex flex-wrap items-center justify-between gap-5">
        <div>
          <h1 className="text-4xl sm:text-5xl lg:text-6xl font-bold tracking-[-.04em]">Scholarships</h1>
          <p className="mt-3 text-[var(--ink-2)] sm:text-lg">Check a source, compare requirements and decide where to apply.</p>
        </div>
        <button className="sch-button sch-primary" onClick={() => setAdding(!adding)}
          aria-expanded={adding} aria-controls="add-scholarship" disabled={saving || busy}>
          {!adding && <Plus size={18} aria-hidden="true" />}{adding ? 'Cancel' : 'Add a link'}
        </button>
      </div>

      <form id="add-scholarship" hidden={!adding} onSubmit={add} className="mt-7 rounded-2xl bg-[var(--surface)] p-5 sm:p-7 border border-[var(--border)]">
        <div className="grid gap-4 lg:grid-cols-[1.5fr_1fr_auto] items-end">
          <label className="font-semibold" htmlFor="sch-url">Public scholarship link
            <span className="sch-field mt-2"><Link2 aria-hidden="true" size={18} />
              <input id="sch-url" type="url" required autoComplete="off" placeholder="https://university.edu/award"
                value={url} onChange={e => setUrl(e.target.value)} disabled={saving} />
            </span>
          </label>
          <label className="font-semibold" htmlFor="sch-title">Title <span className="font-normal text-[var(--ink-muted)]">(optional)</span>
            <span className="sch-field mt-2">
              <input id="sch-title" maxLength={255} placeholder="Use the page title" value={title} onChange={e => setTitle(e.target.value)} disabled={saving} />
            </span>
          </label>
          <button className="sch-button sch-primary" disabled={disabled}>{saving ? 'Adding…' : 'Add scholarship'} <ArrowRight size={17} aria-hidden="true" /></button>
        </div>
        <p className="mt-3 text-sm text-[var(--ink-muted)]">Listings are shared. Keep personal invitation links and private details out of the catalog.</p>
        {formError && <p role="alert" className="mt-3 text-red-800 dark:text-red-300">{formError}</p>}
      </form>

      <div className="mt-8 grid gap-7 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.85fr)] lg:gap-10">
        <section aria-label="Scholarship catalog" className="min-w-0">
          <div className="flex items-center gap-2">
            <form role="search" className="sch-field flex-1 min-w-0" onSubmit={e => { e.preventDefault(); if (!disabled) void load(search.trim(), { resetSelection: search.trim() !== query }); }}>
              <input type="search" aria-label="Search scholarships" placeholder="Title, provider or site" value={search} onChange={e => setSearch(e.target.value)} />
              <button type="submit" aria-label="Search catalog" className="size-11 grid place-items-center shrink-0" disabled={disabled}><Search size={19} /></button>
            </form>
            <button className="sch-button" aria-label="Refresh scholarships" disabled={disabled} onClick={() => load(query)}>
              <RefreshCw size={17} className={loading ? 'animate-spin' : ''} />
            </button>
          </div>
          {query && <button className="orbit-link !mt-1 text-sm" disabled={disabled} onClick={() => { setSearch(''); void load('', { resetSelection: true }); }}>Clear search</button>}
          {listError && <p role="alert" className="py-4 text-red-800 dark:text-red-300">{listError}</p>}
          {loading && <p role="status" className="py-4">Loading scholarships…</p>}
          {items.length > 0 && (
            <div className="mt-4 flex gap-2 overflow-x-auto snap-x p-1 lg:block lg:max-h-[65vh] lg:space-y-1 lg:overflow-y-auto">
              {items.map(item => (
                <button key={item.id} aria-pressed={item.id === current.id} disabled={disabled}
                  className="sch-selection" onClick={() => select(item.id)}>
                  <span className="min-w-0">
                    <Verdict status={item.verificationStatus} />
                    <span className="block font-bold my-1">{item.title}</span>
                    <span className="block text-sm text-[var(--ink-muted)]">{item.providerName}</span>
                  </span>
                  <ChevronRight aria-hidden="true" size={18} className="shrink-0" />
                </button>
              ))}
              {more && <button className="orbit-link shrink-0 snap-start" disabled={disabled} onClick={() => load(query, { number: page + 1, append: true })}>Load more scholarships</button>}
            </div>
          )}
        </section>
        <div ref={detail} tabIndex={-1} className="min-w-0 scroll-mt-24 rounded-2xl">
          {notice && <p role="status" className="mb-3 text-[var(--ink-2)]">{notice}</p>}
          {current ? <ScholarshipDetail key={revision + ':' + current.id} item={current} busy={disabled} setBusy={setBusy}
            update={value => { setNotice(''); setItems(prev => prev.map(item => item.id === value.id ? value : item)); }} /> :
            !loading && !listError && <div role="status" className="py-4">
              <h2 className="text-2xl font-bold">{query ? 'No matches found' : 'Start with a scholarship link'}</h2>
              <p className="mt-2 text-[var(--ink-2)]">{query ? 'Try another title or provider.' : 'Add a public listing to check its source and eligibility criteria.'}</p>
            </div>}
        </div>
      </div>
    </div>
  );
}

export default function ScholarshipsPage() {
  return <Suspense fallback={<p role="status">Loading scholarships…</p>}><ScholarshipsWorkspace /></Suspense>;
}

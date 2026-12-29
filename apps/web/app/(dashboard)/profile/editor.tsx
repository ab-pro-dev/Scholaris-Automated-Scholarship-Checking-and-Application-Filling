import { useRef, useState, type ComponentType, type FormEvent, type ReactNode } from 'react';
import { Pencil, Plus, Trash2 } from 'lucide-react';

export function values(form: HTMLFormElement) {
  const data = new FormData(form);
  const fields: Record<string, string | number | boolean | null> = {};
  for (const [name, value] of data.entries()) {
    const text = String(value).trim();
    fields[name] = !text ? null : ['gpa', 'maxGpa'].includes(name) ? Number(text) : text;
  }
  if (form.elements.namedItem('isCurrent')) {
    fields.isCurrent = data.has('isCurrent');
    if (fields.isCurrent) fields.endDate = null;
  }
  if (form.elements.namedItem('isNative')) {
    fields.isNative = data.has('isNative');
    if (fields.isNative) fields.testType = 'NONE';
    if (fields.testType === 'NONE') fields.testScore = null;
  }
  return fields;
}

export function formError(error: unknown, form: HTMLFormElement) {
  if (error instanceof Error && error.name === 'ZodError' && 'issues' in error && Array.isArray(error.issues)) {
    const field = form.elements.namedItem(error.issues[0]?.path[0]);
    if (field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement) {
      field.focus();
      const label = field.labels?.[0]?.firstChild?.textContent || 'This field';
      return `${label} needs a valid value. Check for extra spaces.`;
    }
  }
  return message(error);
}

export function message(error: unknown) {
  if (error instanceof Error && error.name !== 'ZodError') return error.message;
  return 'Check required fields and remove any extra spaces.';
}

export function RecordSection<T extends { id: string }>({
  title, singular, help, items, change, save, remove, Fields, name, summary,
}: {
  title: string;
  singular: string;
  help: string;
  items: T[];
  change: (items: T[]) => void;
  save: (input: unknown, id?: string) => Promise<T>;
  remove: (id: string) => Promise<unknown>;
  Fields: ComponentType<{ item?: T }>;
  name: (item: T) => string;
  summary: (item: T) => ReactNode;
}) {
  const [editing, setEditing] = useState<T | 'new' | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const heading = useRef<HTMLHeadingElement>(null);
  const editor = useRef<HTMLFormElement>(null);
  const selected = editing && editing !== 'new' ? editing : undefined;

  function open(item: typeof editing) {
    setEditing(item);
    setError('');
    setNotice('');
    requestAnimationFrame(() => {
      const target = item ? editor.current?.querySelector('input') : heading.current;
      target?.focus({ preventScroll: true });
      (item ? editor.current : heading.current)?.scrollIntoView({ block: 'start' });
    });
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    setBusy(true);
    setError('');
    try {
      const saved = await save(values(form), selected?.id);
      change(selected ? items.map(i => i.id === saved.id ? saved : i) : [saved, ...items]);
      open(null);
      setNotice('Saved changes.');
    } catch (err) {
      setError(formError(err, form));
    } finally {
      setBusy(false);
    }
  }

  async function confirmRemove(item: T) {
    if (!window.confirm(`Remove “${name(item)}” from your profile? This cannot be undone.`)) return;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      await remove(item.id);
      change(items.filter(i => i.id !== item.id));
      setNotice('Entry removed.');
      heading.current?.focus();
    } catch (err) {
      setError(message(err));
    } finally {
      setBusy(false);
    }
  }

  return <>
    <h2 ref={heading} tabIndex={-1}>{title}</h2>
    <p>{help}</p>
    <p role="status">{notice}</p>
    {editing ? (
      <form ref={editor} onSubmit={submit}>
        <h3>{selected ? 'Edit' : 'Add'} {singular}</h3>
        <p>* Required fields</p>
        <fieldset disabled={busy} className="profile-grid pairs"><Fields item={selected} /></fieldset>
        {error && <p role="alert">{error}</p>}
        <div className="profile-actions">
          <button disabled={busy} className="profile-primary">{busy ? 'Saving…' : 'Save changes'}</button>
          <button disabled={busy} type="button" onClick={() => open(null)}>Cancel</button>
        </div>
      </form>
    ) : <>
      {error && <p role="alert">{error}</p>}
      <ul>
        {items.map(item => (
          <li key={item.id} className="profile-row">
            <div><strong>{name(item)}</strong><p>{summary(item)}</p></div>
            <div className="flex gap-2">
              <button disabled={busy} onClick={() => open(item)} aria-label={`Edit ${name(item)}`}><Pencil size={16} /> Edit</button>
              <button disabled={busy} onClick={() => confirmRemove(item)} aria-label={`Remove ${name(item)}`}><Trash2 size={17} /></button>
            </div>
          </li>
        ))}
      </ul>
      <button disabled={busy} className="profile-primary mt-6" onClick={() => open('new')}><Plus size={18} /> Add {singular}</button>
    </>}
  </>;
}

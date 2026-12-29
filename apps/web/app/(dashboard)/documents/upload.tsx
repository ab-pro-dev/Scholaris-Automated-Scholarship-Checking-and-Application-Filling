import { useRef, useState, type FormEvent } from 'react';
import { FileText, UploadCloud, X } from 'lucide-react';
import { presignedUploadRequestSchema } from '@scholaris/validation';
import { storageUrl, confirmDocumentUpload, requestPresignedUpload, type DocumentCategory, type DocumentItem } from '@/lib/vault-client';

export const categories: Record<DocumentCategory, string> = {
  TRANSCRIPT: 'Academic transcript', CV: 'CV or résumé', RECOMMENDATION: 'Recommendation letter',
  MOTIVATION_LETTER: 'Motivation letter', CERTIFICATE: 'Certificate or award', PASSPORT: 'Passport or ID', OTHER: 'Other document',
};

export function size(bytes: number) {
  if (bytes < 1024) return bytes + ' B';
  return bytes < 1048576 ? (bytes / 1024).toFixed(1) + ' KB' : (bytes / 1048576).toFixed(2) + ' MB';
}

export function UploadForm({ disabled, onStart, onFinish }: {
  disabled: boolean;
  onStart: () => void;
  onFinish: (item?: DocumentItem) => void;
}) {
  const picker = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File>();
  const [category, setCategory] = useState('TRANSCRIPT');
  const [stage, setStage] = useState('');
  const [error, setError] = useState('');

  function choose(files: FileList) {
    if (!files.length || disabled) return;
    const next = files[0];
    setFile(undefined);
    if (files.length !== 1) return setError('Choose one file at a time.');
    if (!next.size) return setError('This file is empty. Choose another file.');
    if (next.size > 10 * 1024 * 1024) return setError('Choose a file of 10 MB or less.');
    if (next.name.length > 255) return setError('Shorten the file name to 255 characters or fewer.');
    if (!presignedUploadRequestSchema.shape.mimeType.safeParse(next.type).success) {
      return setError('Choose a PDF, DOCX, JPG or PNG file.');
    }
    setError('');
    setFile(next);
  }

  async function upload(event: FormEvent) {
    event.preventDefault();
    if (!file || disabled) return;
    onStart();
    setStage('Preparing upload…');
    setError('');
    let confirming = false;
    let result: DocumentItem | undefined;
    try {
      const input = presignedUploadRequestSchema.parse({
        filename: file.name, sizeBytes: file.size, mimeType: file.type, category,
      });
      const { uploadUrl, fileKey } = await requestPresignedUpload(input);
      setStage('Uploading file…');
      const response = await fetch(storageUrl(uploadUrl), {
        method: 'PUT', body: file, headers: { 'Content-Type': file.type },
        credentials: 'omit', redirect: 'error', referrerPolicy: 'no-referrer',
      });
      if (!response.ok) throw new Error('Upload failed');
      confirming = true;
      setStage('Saving document…');
      result = await confirmDocumentUpload({
        fileKey, name: file.name, category: input.category, mimeType: file.type, sizeBytes: file.size,
      });
      setFile(undefined);
    } catch {
      setError(confirming
        ? 'We couldn’t confirm this upload. Refresh your files before trying again to avoid a duplicate.'
        : 'Upload failed. Check your connection and try again.');
    } finally {
      setStage('');
      onFinish(result);
    }
  }

  return (
    <form onSubmit={upload} className="vault-upload" aria-labelledby="upload-heading">
      <h2 id="upload-heading">Add a document</h2>
      <label className="block mt-5 mb-2 font-semibold text-sm" htmlFor="doc-category">Document category</label>
      <select id="doc-category" value={category} disabled={disabled} onChange={e => setCategory(e.target.value)}>
        {Object.entries(categories).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
      </select>
      <input ref={picker} hidden type="file" accept=".pdf,.docx,.jpg,.jpeg,.png" disabled={disabled}
        onChange={e => { if (e.target.files) choose(e.target.files); e.target.value = ''; }} />
      <button className="vault-picker" type="button" disabled={disabled} onClick={() => picker.current?.click()}
        onDragOver={e => e.preventDefault()} onDrop={e => { e.preventDefault(); choose(e.dataTransfer.files); }}>
        {file ? <><FileText size={30} /><strong>{file.name}</strong><span>{size(file.size)} · Change file</span></>
          : <><UploadCloud size={32} /><strong>Choose a file</strong><span>or drop it here</span></>}
      </button>
      <p className="vault-muted mt-3">PDF, DOCX, JPG or PNG · Up to 10 MB</p>
      {error && <p role="alert">{error}</p>}
      {file && <div className="mt-5 flex gap-2">
        <button className="vault-primary flex-1" disabled={disabled}>{stage || 'Upload document'}</button>
        <button type="button" disabled={disabled} aria-label="Clear selected file" onClick={() => { setError(''); setFile(undefined); }}><X size={18} /></button>
      </div>}
      <span className="sr-only" role="status">{stage}</span>
    </form>
  );
}

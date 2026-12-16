'use client';

import React, { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import {
  ArrowRight,
  Download,
  FileText,
  Loader2,
  RefreshCw,
  Trash2,
  Upload,
} from 'lucide-react';
import {
  confirmDocumentUpload,
  deleteDocument,
  DocumentCategory,
  DocumentItem,
  getDocumentDownloadUrl,
  listDocuments,
  OCRStatus,
  reprocessDocument,
  requestPresignedUpload,
} from '@/lib/vault-client';

const CATEGORIES: Array<{ value: DocumentCategory; label: string }> = [
  { value: 'TRANSCRIPT', label: 'Academic Transcript' },
  { value: 'CV', label: 'CV / Resume' },
  { value: 'RECOMMENDATION', label: 'Recommendation Letter' },
  { value: 'MOTIVATION_LETTER', label: 'Motivation Letter' },
  { value: 'CERTIFICATE', label: 'Certificate / Award' },
  { value: 'PASSPORT', label: 'Passport / ID (Encrypted)' },
  { value: 'OTHER', label: 'Other Document' },
];

const ALLOWED_MIME_TYPES = new Set([
  'application/pdf',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'image/jpeg',
  'image/png',
]);

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function getOcrBadgeStyle(status: OCRStatus): string {
  switch (status) {
    case 'COMPLETED':
      return 'border-emerald-600/35 bg-emerald-600/10 text-emerald-700 dark:text-emerald-300';
    case 'FAILED':
      return 'border-red-600/35 bg-red-600/10 text-red-700 dark:text-red-300';
    default:
      return 'border-amber-600/35 bg-amber-600/10 text-amber-800 dark:text-amber-300';
  }
}

export default function DocumentVaultPage() {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [documents, setDocuments] = useState<DocumentItem[]>([]);
  const [category, setCategory] = useState<DocumentCategory>('TRANSCRIPT');
  const [loading, setLoading] = useState(true);
  const [uploading, setUploading] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState('');
  const [errorMessage, setErrorMessage] = useState('');

  const loadDocs = async () => {
    setLoading(true);
    try {
      const items = await listDocuments();
      setDocuments(Array.isArray(items) ? items : []);
      setErrorMessage('');
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Unable to load document vault.'
      );
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadDocs();
  }, []);

  const handleFileSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setStatusMessage('');
    setErrorMessage('');

    if (!ALLOWED_MIME_TYPES.has(file.type)) {
      setErrorMessage('Only PDF, DOCX, PNG, and JPG files are supported.');
      return;
    }
    if (file.size > 10 * 1024 * 1024) {
      setErrorMessage('File size must not exceed 10 MB.');
      return;
    }

    setUploading(true);
    try {
      const { uploadUrl, fileKey } = await requestPresignedUpload({
        filename: file.name,
        mimeType: file.type,
        sizeBytes: file.size,
        category,
      });

      const putRes = await fetch(uploadUrl, {
        method: 'PUT',
        headers: { 'Content-Type': file.type },
        body: file,
      });
      if (!putRes.ok) {
        throw new Error(`Storage upload failed (${putRes.status}).`);
      }

      await confirmDocumentUpload({
        fileKey,
        name: file.name,
        category,
        mimeType: file.type,
        sizeBytes: file.size,
      });

      await loadDocs();
      setStatusMessage(`Uploaded "${file.name}" and queued OCR extraction.`);
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Document upload failed.'
      );
    } finally {
      setUploading(false);
    }
  };

  const handleDownload = async (doc: DocumentItem) => {
    setBusyId(doc.id);
    setErrorMessage('');
    try {
      const { downloadUrl } = await getDocumentDownloadUrl(doc.id);
      window.open(downloadUrl, '_blank', 'noopener,noreferrer');
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Unable to generate download link.'
      );
    } finally {
      setBusyId(null);
    }
  };

  const handleReprocess = async (doc: DocumentItem) => {
    setBusyId(doc.id);
    setErrorMessage('');
    try {
      await reprocessDocument(doc.id);
      await loadDocs();
      setStatusMessage(`Re-queued OCR extraction for "${doc.name}".`);
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Unable to reprocess document.'
      );
    } finally {
      setBusyId(null);
    }
  };

  const handleDelete = async (doc: DocumentItem) => {
    setBusyId(doc.id);
    setErrorMessage('');
    try {
      await deleteDocument(doc.id);
      await loadDocs();
      setStatusMessage(`Deleted "${doc.name}".`);
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Unable to delete document.'
      );
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-5 border-b border-[var(--border)]">
        <div className="space-y-1">
          <p className="font-mono text-xs font-semibold uppercase tracking-widest text-[var(--accent-ink)]">
            Tenant-Isolated S3 Storage
          </p>
          <h1 className="font-serif text-3xl font-bold tracking-tight text-[var(--ink)]">
            Document Vault
          </h1>
          <p className="text-sm text-[var(--ink-2)]">
            Upload transcripts, CVs, and certificates for OCR extraction. Passport files stay encrypted and excluded from AI prompts.
          </p>
        </div>

        <Link
          href="/profile"
          prefetch={false}
          className="inline-flex items-center gap-2 min-h-[40px] px-4 rounded-md border border-[var(--border)] bg-[var(--surface)] text-xs font-bold text-[var(--ink)] hover:border-[var(--ink)] transition-colors shrink-0"
        >
          Edit Applicant Profile
          <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
        </Link>
      </div>

      {/* Upload Box */}
      <section
        style={{
          backgroundColor: 'var(--surface)',
          borderColor: 'var(--border)',
        }}
        className="rounded-lg border border-t-[3px] border-t-[var(--accent)] p-6 space-y-4"
      >
        <div className="flex flex-col sm:flex-row sm:items-end gap-4">
          <div className="flex-1 space-y-1.5">
            <label
              htmlFor="doc-category"
              className="block text-xs font-mono font-semibold text-[var(--ink-2)]"
            >
              Document category
            </label>
            <select
              id="doc-category"
              value={category}
              onChange={(e) => setCategory(e.target.value as DocumentCategory)}
              style={{
                backgroundColor: 'var(--bg)',
                borderColor: 'var(--border)',
                color: 'var(--ink)',
              }}
              className="w-full min-h-[44px] px-3.5 rounded-md border text-sm focus:outline-none focus:ring-2 focus:ring-[var(--accent)]"
            >
              {CATEGORIES.map((c) => (
                <option key={c.value} value={c.value}>
                  {c.label}
                </option>
              ))}
            </select>
          </div>

          <div>
            <input
              ref={fileInputRef}
              type="file"
              accept=".pdf,.docx,.png,.jpg,.jpeg"
              onChange={handleFileSelect}
              className="sr-only"
            />
            <button
              type="button"
              disabled={uploading}
              onClick={() => fileInputRef.current?.click()}
              style={{
                backgroundColor: 'var(--primary)',
                color: 'var(--on-primary)',
              }}
              className="inline-flex items-center justify-center gap-2 min-h-[44px] px-5 rounded-md text-sm font-bold cursor-pointer hover:opacity-90 disabled:opacity-60"
            >
              {uploading ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                  Uploading…
                </>
              ) : (
                <>
                  <Upload className="w-4 h-4" aria-hidden="true" />
                  Select File (PDF, DOCX, PNG, JPG)
                </>
              )}
            </button>
          </div>
        </div>

        {statusMessage && (
          <p className="rounded-md border border-emerald-600/40 bg-emerald-600/10 px-4 py-2.5 text-xs font-semibold text-emerald-700 dark:text-emerald-300">
            {statusMessage}
          </p>
        )}

        {errorMessage && (
          <p
            role="alert"
            className="rounded-md border border-red-600/40 bg-red-600/10 px-4 py-2.5 text-xs font-semibold text-red-700 dark:text-red-300"
          >
            {errorMessage}
          </p>
        )}
      </section>

      {/* Documents List */}
      <section
        style={{
          backgroundColor: 'var(--surface)',
          borderColor: 'var(--border)',
        }}
        className="rounded-lg border overflow-hidden"
      >
        <div className="px-6 py-4 border-b border-[var(--border-subtle)] flex items-center justify-between">
          <h2 className="font-serif text-xl font-bold text-[var(--ink)]">
            Stored Documents
          </h2>
          <button
            type="button"
            onClick={() => void loadDocs()}
            className="inline-flex items-center gap-1.5 text-xs font-mono font-semibold text-[var(--ink-muted)] hover:text-[var(--ink)] cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
            Refresh
          </button>
        </div>

        {loading ? (
          <div className="p-6 text-sm font-mono text-[var(--ink-muted)]">
            Loading documents…
          </div>
        ) : documents.length === 0 ? (
          <div className="p-8 text-center space-y-2">
            <FileText className="w-8 h-8 mx-auto text-[var(--ink-muted)]" aria-hidden="true" />
            <p className="font-serif text-lg font-bold text-[var(--ink)]">
              No documents uploaded yet
            </p>
            <p className="text-xs sm:text-sm text-[var(--ink-2)]">
              Upload your transcript or CV above so Scholaris can extract verified academic facts.
            </p>
          </div>
        ) : (
          <div className="divide-y divide-[var(--border-subtle)]">
            {documents.map((doc) => (
              <div
                key={doc.id}
                className="px-6 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
              >
                <div className="space-y-1">
                  <p className="font-serif text-base font-bold text-[var(--ink)]">
                    {doc.name}
                  </p>
                  <div className="flex flex-wrap items-center gap-2 text-xs font-mono text-[var(--ink-muted)]">
                    <span>{doc.category}</span>
                    <span>·</span>
                    <span>{formatBytes(doc.sizeBytes)}</span>
                    <span
                      className={`px-2 py-0.5 rounded border text-[11px] font-bold ${getOcrBadgeStyle(
                        doc.ocrStatus
                      )}`}
                    >
                      OCR: {doc.ocrStatus}
                    </span>
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    disabled={busyId === doc.id}
                    onClick={() => void handleDownload(doc)}
                    aria-label={`Download ${doc.name}`}
                    className="inline-flex items-center gap-1.5 min-h-[36px] px-3 rounded-md border border-[var(--border)] text-xs font-bold text-[var(--ink)] hover:border-[var(--ink)] cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" aria-hidden="true" />
                    Download
                  </button>
                  <button
                    type="button"
                    disabled={busyId === doc.id}
                    onClick={() => void handleReprocess(doc)}
                    aria-label={`Reprocess OCR for ${doc.name}`}
                    className="inline-flex items-center gap-1.5 min-h-[36px] px-3 rounded-md border border-[var(--border)] text-xs font-bold text-[var(--ink)] hover:border-[var(--ink)] cursor-pointer"
                  >
                    <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
                    OCR
                  </button>
                  <button
                    type="button"
                    disabled={busyId === doc.id}
                    onClick={() => void handleDelete(doc)}
                    aria-label={`Delete ${doc.name}`}
                    className="p-2 rounded-md border border-[var(--border)] text-[var(--ink-muted)] hover:text-red-600 cursor-pointer"
                  >
                    <Trash2 className="w-4 h-4" aria-hidden="true" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}

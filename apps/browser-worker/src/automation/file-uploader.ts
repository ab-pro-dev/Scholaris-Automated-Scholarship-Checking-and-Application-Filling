import { Readable } from 'node:stream';
import { MAX_FILE_SIZE_BYTES } from '@scholaris/shared';
import { Page } from 'playwright';
import { S3Client, GetObjectCommand } from '@aws-sdk/client-s3';
import { env } from '../config/env.js';

export interface DocumentPayload {
  id: string;
  name: string;
  mimeType: string;
  fileKey: string;
  buffer?: Buffer;
}

export interface UploadTargetOptions {
  selector?: string;
  fieldKey?: string;
  label?: string;
}

export type BufferLoaderFn = (doc: DocumentPayload) => Promise<Buffer>;

export class FileUploader {
  private s3Client?: S3Client;
  private customBufferLoader?: BufferLoaderFn;

  constructor(options?: {
    s3Client?: S3Client;
    customBufferLoader?: BufferLoaderFn;
  }) {
    if (options?.customBufferLoader) {
      this.customBufferLoader = options.customBufferLoader;
    }

    if (options?.s3Client) {
      this.s3Client = options.s3Client;
    } else if (env.S3_ACCESS_KEY && env.S3_SECRET_KEY) {
      this.s3Client = new S3Client({
        region: env.S3_REGION,
        endpoint: env.S3_ENDPOINT,
        credentials: {
          accessKeyId: env.S3_ACCESS_KEY,
          secretAccessKey: env.S3_SECRET_KEY,
        },
        forcePathStyle: env.S3_FORCE_PATH_STYLE,
      });
    }
  }

  /** Only the configured vault can supply remote documents. */
  async fetchDocumentBuffer(doc: DocumentPayload): Promise<Buffer> {
    if (doc.buffer?.length) return doc.buffer;
    if (this.customBufferLoader) return this.customBufferLoader(doc);

    if (!this.s3Client || !/^documents\/[a-zA-Z0-9_-]+\/[a-zA-Z0-9_-][a-zA-Z0-9._-]*$/.test(doc.fileKey)) {
      throw new Error('Invalid document storage key or unavailable vault.');
    }

    const abort = new AbortController();
    let stream: Readable | undefined;
    const timeout = setTimeout(() => {
      abort.abort();
      stream?.destroy(new Error('Vault read timed out.'));
    }, env.BROWSER_TIMEOUT_MS);
    try {
      const response = await this.s3Client.send(
        new GetObjectCommand({ Bucket: env.S3_BUCKET, Key: doc.fileKey }),
        { abortSignal: abort.signal }
      );
      if (!(response.Body instanceof Readable)) throw new Error('Missing object stream.');
      stream = response.Body;
      if (abort.signal.aborted || (response.ContentLength ?? 0) > MAX_FILE_SIZE_BYTES) {
        throw new Error('Missing or oversized object.');
      }
      const chunks: Buffer[] = [];
      let size = 0;
      for await (const chunk of stream) {
        size += chunk.byteLength;
        if (size > MAX_FILE_SIZE_BYTES) throw new Error('Oversized document.');
        chunks.push(Buffer.from(chunk));
      }
      if (!size || (response.ContentLength !== undefined && response.ContentLength !== size)) {
        throw new Error('Incomplete object.');
      }
      return Buffer.concat(chunks, size);
    } catch {
      abort.abort();
      // Storage errors may contain sensitive object names or signed URLs.
      throw new Error('Unable to retrieve a complete document from the vault.');
    } finally {
      clearTimeout(timeout);
      stream?.destroy();
    }
  }

  /**
   * Finds the target file input element on the page and uploads the document.
   */
  async uploadToPage(
    page: Page,
    target: UploadTargetOptions,
    doc: DocumentPayload
  ): Promise<{ success: boolean; selectorUsed: string; error?: string }> {
    const buffer = await this.fetchDocumentBuffer(doc);

    // Build candidate selectors
    const selectors: string[] = [];
    if (target.selector) {
      selectors.push(target.selector);
    }
    if (target.fieldKey) {
      selectors.push(
        `input[type="file"][name="${target.fieldKey}"]`,
        `input[type="file"]#${target.fieldKey}`,
        `input[type="file"][id*="${target.fieldKey}"]`,
        `input[type="file"][name*="${target.fieldKey}"]`
      );
    }
    if (target.label) {
      const cleanLabel = target.label.replace(/[^a-zA-Z0-9\s]/g, '').trim();
      selectors.push(
        `input[type="file"][aria-label*="${cleanLabel}"]`,
        `label:has-text("${cleanLabel}") input[type="file"]`
      );
    }
    // Generic fallback for single file input forms
    selectors.push('input[type="file"]');

    let matchedSelector: string | null = null;
    let fileInputLocator = null;

    for (const sel of selectors) {
      try {
        const loc = page.locator(sel).first();
        const count = await loc.count();
        if (count > 0) {
          matchedSelector = sel;
          fileInputLocator = loc;
          break;
        }
      } catch {
        continue;
      }
    }

    if (!fileInputLocator || !matchedSelector) {
      return {
        success: false,
        selectorUsed: '',
        error: `Could not locate file input element for '${target.label || target.fieldKey || 'file'}' on page.`,
      };
    }

    try {
      // Use Playwright's setInputFiles to attach the document safely
      await fileInputLocator.setInputFiles({
        name: doc.name || 'document.pdf',
        mimeType: doc.mimeType || 'application/pdf',
        buffer,
      });

      // Dispatch change and input events to trigger reactive framework handlers
      await fileInputLocator.dispatchEvent('change').catch(() => {});
      await fileInputLocator.dispatchEvent('input').catch(() => {});

      return {
        success: true,
        selectorUsed: matchedSelector,
      };
    } catch (err) {
      return {
        success: false,
        selectorUsed: matchedSelector,
        error: `Failed to attach file to input '${matchedSelector}': ${err instanceof Error ? err.message : 'Unknown error'}`,
      };
    }
  }
}

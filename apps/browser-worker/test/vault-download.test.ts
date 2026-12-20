import { Readable, PassThrough } from 'node:stream';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { S3Client } from '@aws-sdk/client-s3';
import { MAX_FILE_SIZE_BYTES } from '@scholaris/shared';
import { FileUploader } from '../src/automation/file-uploader.js';
import { env } from '../src/config/env.js';

const doc = {
  id: 'doc', name: 'Transcript', mimeType: 'application/pdf',
  fileKey: 'documents/student/unique-transcript.pdf',
  fileUrl: 'https://example.invalid/unused',
};

function vault() {
  const send = vi.fn();
  const uploader = new FileUploader({ s3Client: { send } as unknown as S3Client });
  return { send, uploader };
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe('Vault-only downloads (TASK-038A)', () => {
  it('reads a complete document from the configured bucket', async () => {
    const { send, uploader } = vault();
    send.mockResolvedValue({ Body: Readable.from([Buffer.from('abc'), Buffer.from('de')]), ContentLength: 5 });
    expect(await uploader.fetchDocumentBuffer(doc)).toEqual(Buffer.from('abcde'));
    expect(send.mock.calls[0][0].input).toEqual({ Bucket: env.S3_BUCKET, Key: doc.fileKey });
  });

  it('does not follow stored URLs or disclose storage errors', async () => {
    const fetch = vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('unexpected request'));
    const { send, uploader } = vault();
    send.mockRejectedValue(new Error('private document name'));
    await expect(uploader.fetchDocumentBuffer(doc)).rejects.toThrow(/^Unable to retrieve a complete document from the vault\.$/);
    expect(fetch).not.toHaveBeenCalled();
  });

  it.each(['', 'documents/student/../other', 'documents/student/%2e%2e', 'https://example.invalid/a'])(
    'rejects invalid keys before calling storage (%s)', async fileKey => {
      const { send, uploader } = vault();
      await expect(uploader.fetchDocumentBuffer({ ...doc, fileKey })).rejects.toThrow('Invalid document');
      expect(send).not.toHaveBeenCalled();
    }
  );

  it.each([
    [0, 0], [1, 2], [1, MAX_FILE_SIZE_BYTES + 1], [MAX_FILE_SIZE_BYTES + 1, undefined],
  ])('rejects invalid data length %s with declared size %s', async (actual, declared) => {
    const { send, uploader } = vault();
    const stream = Readable.from([Buffer.alloc(actual)]);
    send.mockResolvedValue({ Body: stream, ContentLength: declared });
    await expect(uploader.fetchDocumentBuffer(doc)).rejects.toThrow('vault');
    expect(stream.destroyed).toBe(true);
  });

  it('stops reading stalled downloads after the timeout', async () => {
    vi.useFakeTimers();
    const { send, uploader } = vault();
    const stream = new PassThrough();
    send.mockResolvedValue({ Body: stream });
    const result = expect(uploader.fetchDocumentBuffer(doc)).rejects.toThrow('vault');
    await vi.advanceTimersByTimeAsync(env.BROWSER_TIMEOUT_MS);
    await result;
    expect(stream.destroyed).toBe(true);
  });
});

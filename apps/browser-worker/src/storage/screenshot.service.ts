import { PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import fs from 'node:fs/promises';
import path from 'node:path';
import { env } from '../config/env.js';

export class ScreenshotService {
  private baseDir: string;

  constructor(customDir?: string) {
    this.baseDir = customDir || env.SCREENSHOTS_DIR;
  }

  /**
   * Store filled previews only in the private vault.
   */
  async savePreview(buffer: Buffer, userId: string, applicationId: string, jobId: string, digest: string) {
    if (buffer.length > 3 * 1024 * 1024) throw new Error('Preview exceeds the storage limit.');
    const client = new S3Client({
      region: env.S3_REGION, endpoint: env.S3_ENDPOINT, forcePathStyle: env.S3_FORCE_PATH_STYLE,
      credentials: { accessKeyId: env.S3_ACCESS_KEY, secretAccessKey: env.S3_SECRET_KEY },
    });
    const key = `previews/${userId}/${applicationId}/${jobId}-${digest}.jpg`;
    try {
      await client.send(new PutObjectCommand({
        Bucket: env.S3_BUCKET, Key: key, Body: buffer,
        ContentType: 'image/jpeg', CacheControl: 'private, no-store',
      }));
      return key;
    } finally {
      client.destroy();
    }
  }

  async ensureDirectory(): Promise<void> {
    try {
      await fs.mkdir(this.baseDir, { recursive: true });
    } catch (err) {
      console.warn(`Could not create screenshots directory '${this.baseDir}': ${err instanceof Error ? err.message : 'Unknown error'}`);
    }
  }

  /**
   * Saves a screenshot buffer to disk.
   */
  async saveScreenshot(
    buffer: Buffer,
    jobId: string,
    prefix: string = 'error'
  ): Promise<string> {
    await this.ensureDirectory();
    const timestamp = Date.now();
    const filename = `${prefix}_${jobId}_${timestamp}.png`;
    const filepath = path.join(this.baseDir, filename);

    await fs.writeFile(filepath, buffer);
    return filepath;
  }

  /**
   * Cleans up screenshots for a completed or deleted session.
   */
  async deleteScreenshot(filepath: string): Promise<void> {
    try {
      await fs.unlink(filepath);
    } catch {
      // Ignored if file does not exist
    }
  }
}

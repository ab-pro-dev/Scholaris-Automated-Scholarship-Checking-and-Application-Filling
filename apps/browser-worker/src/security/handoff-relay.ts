import type { JSHandle, Page } from 'playwright';
import { z } from 'zod';

const sequence = z.number().int().positive().safe();
const input = z.discriminatedUnion('type', [
  z.object({ type: z.literal('pointer'), sequence, x: z.number().int().min(0).max(1279),
    y: z.number().int().min(0).max(799) }).strict(),
  z.object({ type: z.literal('key'), sequence, key: z.union([
    z.enum(['Tab', 'Enter', 'Backspace']), z.string().length(1).regex(/^[a-z0-9-]$/),
  ]) }).strict(),
]);

type Authority = {
  authorize(assignment: string, operation?: 'view' | 'freeze' | 'heartbeat'): Promise<void>;
  end(assignment: string, reason: 'DISCONNECTED' | 'REVOKED' | 'CLOSED'): Promise<void>;
};
type Surface = 'challenge' | 'form' | 'deny';

// One instance per disposable assignment. Transport and portal policy stay
// outside the relay. Neither input nor frames are persisted or logged.
export class HandoffRelay {
  private next = 1;
  private stopped = false;
  private busy = false;
  private lastInput = performance.now();
  private lastFrame = -Infinity;
  private lease = performance.now() + 30_000;
  private renewing = false;
  private readonly heartbeat: ReturnType<typeof setInterval>;
  private closing?: Promise<void>;
  private frozen?: JSHandle<Document>;
  private readonly disconnected = () => { void this.stop('DISCONNECTED').catch(() => {}); };

  constructor(private readonly page: Page, private readonly assignment: string,
    private readonly authority: Authority, private readonly classify: () => Promise<Surface>,
    private readonly blank: () => Promise<void>) {
    this.heartbeat = setInterval(() => {
      if (performance.now() >= this.lease || performance.now() - this.lastInput >= 120_000) {
        void this.stop('CLOSED').catch(() => {});
      } else if (!this.renewing) {
        this.renewing = true;
        const started = performance.now();
        void this.authority.authorize(this.assignment, 'heartbeat')
          .then(() => { this.lease = started + 30_000; })
          .catch(() => this.stop('REVOKED')).catch(() => {})
          .finally(() => { this.renewing = false; });
      }
    }, 1000);
    this.heartbeat.unref();
    page.once('close', this.disconnected);
  }

  stop(reason: 'DISCONNECTED' | 'REVOKED' | 'CLOSED') {
    this.stopped = true;
    clearInterval(this.heartbeat);
    return this.closing ??= Promise.all([this.blank(), this.authority.end(this.assignment, reason)])
      .then(() => undefined).finally(() => this.page.context().close());
  }

  private async challenge() {
    await this.authority.authorize(this.assignment);
    const surface = await this.classify();
    if (this.stopped || performance.now() >= this.lease || surface === 'deny') throw new Error('Viewer unavailable');
    if (surface === 'form') {
      this.stopped = true;
      const pinned = await this.page.evaluateHandle(() => document);
      await this.blank();
      if (await this.classify() !== 'form') throw new Error('Viewer unavailable');
      this.frozen = pinned;
      await this.authority.authorize(this.assignment, 'freeze');
      return false;
    }
    return true;
  }

  // The trusted controller supplies the policy, never viewer input.
  // A navigation invalidates the document handle even at the same URL.
  async readOnce(assignment: string, expectedUrl: string) {
    const document = this.frozen;
    if (!document || this.busy || this.closing || assignment !== this.assignment ||
        performance.now() >= this.lease) throw new Error('Read unavailable');
    this.frozen = undefined;
    clearInterval(this.heartbeat);
    try {
      if (await this.classify() !== 'form') throw new Error('Read unavailable');
      const result = await document.evaluate((doc, expected) => {
        const input = doc.querySelector('form#application input[name="student_name"]');
        if (doc !== window.document || location.href !== expected || doc.forms.length !== 1 ||
            doc.querySelectorAll('input,textarea,select').length !== 1 ||
            !(input instanceof HTMLInputElement) || input.type !== 'text' || !input.required) {
          throw new Error('Unexpected form');
        }
        // Fixed schema for the only reviewed pilot form. Do not copy DOM strings.
        return { fieldKey: 'student_name', fieldType: 'TEXT', isRequired: true };
      }, expectedUrl);
      if (this.closing || performance.now() >= this.lease ||
          !await document.evaluate(pinned => pinned === window.document)) throw new Error('Read unavailable');
      return result;
    } finally {
      await document.dispose();
    }
  }

  async closeAfterRead(assignment: string) {
    if (assignment !== this.assignment) throw new Error('Wrong browser assignment');
    clearInterval(this.heartbeat);
    this.stopped = true;
    this.page.off('close', this.disconnected);
    await this.page.context().close();
  }

  async exchange(message?: unknown): Promise<Buffer | null> {
    if (this.stopped) throw new Error('Viewer unavailable');
    if (this.busy) {
      await this.stop('REVOKED');
      throw new Error('Viewer unavailable');
    }
    this.busy = true;
    try {
      if (!await this.challenge()) return null;
      if (message !== undefined) {
        const event = input.parse(message);
        if (event.sequence !== this.next++) throw new Error('Invalid input sequence');
        this.lastInput = performance.now();
        if (event.type === 'pointer') await this.page.mouse.click(event.x, event.y);
        if (event.type === 'key') await this.page.keyboard.press(event.key);
        if (!await this.challenge()) return null;
      }
      const wait = this.lastFrame + 100 - performance.now();
      if (wait > 0) await new Promise(resolve => setTimeout(resolve, wait));
      if (!await this.challenge()) return null;
      const frame = await this.page.screenshot({ type: 'jpeg', quality: 65, timeout: 2000 });
      if (frame.length > 1_048_576) throw new Error('Frame too large');
      this.lastFrame = performance.now();
      return await this.challenge() ? frame : null;
    } catch {
      await this.stop('REVOKED');
      throw new Error('Viewer unavailable');
    } finally {
      this.busy = false;
    }
  }
}

import { vi } from 'vitest';
import type { BrowserPool } from '../src/browser/browser-pool.js';

/** Fulfill the worker's initial HTTP navigation entirely inside Playwright. */
export function fixturePage(pool: BrowserPool, html: string): string {
  const url = 'https://93.184.216.34/fixture';
  const create = pool.createIsolatedContext.bind(pool);
  const spy = vi.spyOn(pool, 'createIsolatedContext').mockImplementationOnce(async () => {
    spy.mockRestore();
    const session = await create();
    await session.page.route('**/*', route => route.request().url() === url
      ? route.fulfill({ contentType: 'text/html', body: html })
      : route.abort());
    return session;
  });
  return url;
}

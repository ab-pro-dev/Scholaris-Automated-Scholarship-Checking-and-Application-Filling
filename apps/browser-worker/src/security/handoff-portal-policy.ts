import type { Page, Request } from 'playwright';
import { z } from 'zod';

// Trusted configuration only. No default sites or user-supplied destinations.
// This narrow profile supports a single main document and sequential form posts.
const path = z.string().regex(/^\/[a-zA-Z0-9_-]+(?:\/[a-zA-Z0-9_-]+)*$/);
const schema = z.object({
  version: z.string().regex(/^[a-z0-9-]{1,48}$/),
  origin: z.string().refine(value => {
    try {
      const url = new URL(value);
      return url.origin === value && url.protocol === 'https:' && !url.port &&
        /^[a-z][a-z0-9.-]*\.[a-z]+$/.test(url.hostname);
    } catch { return false; }
  }),
  form: path,
  steps: z.array(z.object({
    path, field: z.string().regex(/^[a-zA-Z][a-zA-Z0-9_-]{0,63}$/),
  }).strict()).min(1).max(4),
}).strict().refine(({ form, steps }) =>
  new Set([form, ...steps.map(step => step.path)]).size === steps.length + 1);

export function reviewPortal(config: unknown) {
  const { origin, version, form, steps } = schema.parse(config);
  const entry = origin + form;
  return {
    entry, version,
    bind(page: Page, assignment: { origin: string; policy: string }) {
      if (assignment.origin !== origin || assignment.policy !== version) throw new Error('Unreviewed portal');
      let stage = -1;
      let blocked = false;
      // Consume each allowed login action synchronously before yielding to the
      // transport. A failed attempt cannot be replayed on this assignment.
      function accepts(request: Request) {
        if (request.redirectedFrom() || !request.isNavigationRequest() ||
            request.resourceType() !== 'document' || request.frame() !== page.mainFrame()) return false;
        if (request.method() === 'GET') {
          if (request.url() !== entry || request.postDataBuffer() !== null) return false;
          if (stage === -1 && page.url() === 'about:blank') { stage = 0; return true; }
          return stage === steps.length;
        }
        const step = steps[stage];
        if (!step || request.method() !== 'POST' || request.url() !== origin + step.path ||
            page.url() !== (stage === 0 ? entry : origin + steps[stage - 1].path)) return false;
        const headers = request.headers();
        if (headers.origin !== origin || headers['content-type'] !== 'application/x-www-form-urlencoded') return false;
        const body = request.postDataBuffer();
        if (!body || body.length > 1024) return false;
        const encoded = body.toString('utf8');
        if (!encoded.startsWith(step.field + '=') || !/^[a-z0-9-]+$/.test(encoded.slice(step.field.length + 1))) return false;
        stage++;
        return true;
      }
      return {
        allow(request: Request) {
          if (blocked) return false;
          try { if (accepts(request)) return true; } catch { /* Missing frame or malformed request. */ }
          blocked = true;
          return false;
        },
        surface(url: string) {
          if (blocked || stage < 0) return 'deny';
          if (stage === steps.length && url === entry) return 'form';
          return url === (stage === 0 ? entry : origin + steps[stage - 1].path) ? 'challenge' : 'deny';
        },
      };
    },
  };
}

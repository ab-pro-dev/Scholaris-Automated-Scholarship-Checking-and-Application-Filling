import { UnauthorizedError } from '@scholaris/shared';
import { env } from '../config/env.js';

interface TurnstileVerifyResponse {
  success: boolean;
  'error-codes'?: string[];
}

/**
 * Verifies a Cloudflare Turnstile token when TURNSTILE_SECRET_KEY is configured.
 * No-ops in environments where Turnstile is not yet configured.
 */
export async function verifyTurnstileToken(
  token?: string,
  remoteIp?: string
): Promise<void> {
  if (!env.TURNSTILE_SECRET_KEY) {
    return;
  }

  if (!token || !token.trim()) {
    throw new UnauthorizedError(
      'Human verification (Cloudflare Turnstile) is required.'
    );
  }

  const form = new URLSearchParams();
  form.set('secret', env.TURNSTILE_SECRET_KEY);
  form.set('response', token.trim());
  if (remoteIp) {
    form.set('remoteip', remoteIp);
  }

  let data: TurnstileVerifyResponse;
  try {
    const res = await fetch(
      'https://challenges.cloudflare.com/turnstile/v0/siteverify',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: form.toString(),
      }
    );
    if (!res.ok) {
      throw new UnauthorizedError('Unable to verify security check.');
    }
    data = (await res.json()) as TurnstileVerifyResponse;
  } catch (err) {
    if (err instanceof UnauthorizedError) throw err;
    throw new UnauthorizedError('Security verification service unreachable.');
  }

  if (!data.success) {
    throw new UnauthorizedError(
      'Security verification failed. Please retry the check.'
    );
  }
}

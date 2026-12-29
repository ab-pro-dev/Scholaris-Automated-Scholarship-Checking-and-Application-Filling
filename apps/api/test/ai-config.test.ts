import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import dotenv from 'dotenv';

const keys = ['GEMINI_API_KEY', 'GEMINI_MODEL', 'OPENROUTER_API_KEY', 'OPENROUTER_MODEL'];

beforeEach(() => {
  vi.resetModules();
  for (const key of keys) vi.stubEnv(key, undefined);
  vi.spyOn(dotenv, 'config').mockReturnValue({ parsed: {} });
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

it('uses only workspace AI settings in development and respects overrides and explicit opt-out', async () => {
  vi.stubEnv('NODE_ENV', 'development');
  vi.stubEnv('GEMINI_MODEL', 'override');
  vi.stubEnv('OPENROUTER_API_KEY', '');
  vi.stubEnv('JWT_SECRET', undefined);
  vi.mocked(dotenv.config).mockImplementation(options => {
    if (!options?.processEnv) return {};
    return { parsed: {
      GEMINI_MODEL: 'root-model', GEMINI_API_KEY: 'fixture', OPENROUTER_API_KEY: 'ignored',
      OPENROUTER_MODEL: 'root-router', JWT_SECRET: 'unrelated',
    } };
  });
  const { env } = await import('../src/config/env.js');
  expect(env.GEMINI_MODEL).toBe('override');
  expect(env.GEMINI_API_KEY).toBe('fixture');
  expect(env.OPENROUTER_API_KEY).toBe('');
  expect(env.OPENROUTER_MODEL).toBe('root-router');
  expect(env.JWT_SECRET).not.toBe('unrelated');
  expect(process.env.GEMINI_API_KEY).toBeUndefined();
});

it.each(['test', 'production'])('does not import developer credentials in %s', async mode => {
  vi.stubEnv('NODE_ENV', mode);
  const { hasAIProvider } = await import('../src/config/ai.js');
  expect(hasAIProvider).toBe(false);
  expect(dotenv.config).not.toHaveBeenCalled();
});

it.each([
  ['custom-gemini', 'custom-router', 'custom-gemini', 'custom-router'],
  ['', '', 'gemini-3.5-flash-lite', 'meta-llama/llama-3.3-70b-instruct'],
])('routes requests through the configured models (%s, %s)', async (gemini, router, primary, secondary) => {
  vi.stubEnv('GEMINI_API_KEY', 'synthetic-gemini');
  vi.stubEnv('OPENROUTER_API_KEY', 'synthetic-router');
  vi.stubEnv('GEMINI_MODEL', gemini);
  vi.stubEnv('OPENROUTER_MODEL', router);
  const requests: string[] = [];
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    if (String(url).startsWith('https://generativelanguage.googleapis.com/')) {
      requests.push(new URL(url).pathname);
      return Response.json({ candidates: [{ content: { parts: [{ text: 'OK' }] } }] });
    }
    requests.push(JSON.parse(String(init.body)).model);
    return Response.json({ choices: [{ message: { content: 'OK' } }] });
  });
  const { aiService } = await import('../src/config/ai.js');
  for (const preferredProvider of ['GEMINI', 'OPENROUTER'] as const) {
    const result = await aiService.generateText({ preferredProvider, taskType: 'MATCHING', prompt: 'Test' });
    expect(result.provider).toBe(preferredProvider);
    expect(result.isFallback).toBe(false);
  }
  expect(requests).toEqual([expect.stringContaining('/models/' + primary + ':generateContent'), secondary]);
});

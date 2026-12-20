import { afterEach, describe, expect, it, vi } from 'vitest';
import { chromium, type Browser, type BrowserContext, type BrowserServer } from 'playwright';
import { BrowserPool } from '../src/browser/browser-pool.js';
import { launchBrowserServer } from '../src/browser/server.js';
import { env } from '../src/config/env.js';

const originalMode = env.NODE_ENV;
afterEach(() => {
  env.NODE_ENV = originalMode;
  vi.restoreAllMocks();
});

function connectedBrowser() {
  const isConnected = vi.fn().mockReturnValue(true);
  const close = vi.fn();
  const browser = { isConnected, close } as unknown as Browser;
  return { browser, isConnected, close };
}

describe('Private browser control (TASK-038B)', () => {
  it('binds a sandboxed browser server to the control alias with an explicit child environment', async () => {
    const launch = vi.spyOn(chromium, 'launchServer').mockResolvedValue({} as BrowserServer);
    await launchBrowserServer();
    expect(launch).toHaveBeenCalledWith({
      host: 'chromium-control', port: 3100, chromiumSandbox: true, headless: true,
      proxy: { server: 'http://browser-proxy:3128' },
      args: ['--disable-quic', '--force-webrtc-ip-handling-policy=disable_non_proxied_udp'],
      env: { HOME: '/home/node', LANG: 'C.UTF-8', PATH: '/usr/local/bin:/usr/bin:/bin' },
    });
  });

  it('shares one connection between concurrent jobs and reconnects after a disconnect', async () => {
    env.NODE_ENV = 'production';
    const first = connectedBrowser();
    const next = connectedBrowser();
    const connect = vi.spyOn(chromium, 'connect').mockResolvedValueOnce(first.browser).mockResolvedValueOnce(next.browser);
    const pool = new BrowserPool();
    const [one, two] = await Promise.all([pool.getBrowser(), pool.getBrowser()]);
    expect(one).toBe(first.browser);
    expect(two).toBe(first.browser);
    expect(connect).toHaveBeenCalledTimes(1);
    expect(connect).toHaveBeenCalledWith('http://chromium-control:3100', { timeout: env.BROWSER_TIMEOUT_MS });
    first.isConnected.mockReturnValue(false);
    expect(await pool.getBrowser()).toBe(next.browser);
    expect(connect).toHaveBeenCalledTimes(2);
    await pool.close();
    expect(next.close).toHaveBeenCalledOnce();
  });

  it('fails closed on connection failure and can retry for the next job', async () => {
    env.NODE_ENV = 'production';
    const launch = vi.spyOn(chromium, 'launch').mockRejectedValue(new Error('Unexpected local launch'));
    const remote = connectedBrowser();
    vi.spyOn(chromium, 'connect').mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce(remote.browser);
    const pool = new BrowserPool();
    await expect(pool.getBrowser()).rejects.toThrow('offline');
    expect(await pool.getBrowser()).toBe(remote.browser);
    expect(launch).not.toHaveBeenCalled();
    await pool.close();
  });

  it('cleans up a partially configured context when route installation fails', async () => {
    const pool = new BrowserPool();
    const close = vi.fn();
    const context = {
      setDefaultTimeout: vi.fn(), setDefaultNavigationTimeout: vi.fn(),
      route: vi.fn().mockRejectedValue(new Error('connection lost')), close,
    } as unknown as BrowserContext;
    vi.spyOn(pool, 'getBrowser').mockResolvedValue({ newContext: async () => context } as unknown as Browser);
    await expect(pool.createIsolatedContext()).rejects.toThrow('connection lost');
    expect(close).toHaveBeenCalledOnce();
  });

  it('keeps development and test runs local', async () => {
    env.NODE_ENV = 'test';
    const local = connectedBrowser();
    const launch = vi.spyOn(chromium, 'launch').mockResolvedValue(local.browser);
    const connect = vi.spyOn(chromium, 'connect').mockRejectedValue(new Error('Unexpected remote connection'));
    const pool = new BrowserPool();
    expect(await pool.getBrowser()).toBe(local.browser);
    expect(launch).toHaveBeenCalledOnce();
    expect(connect).not.toHaveBeenCalled();
    await pool.close();
  });
});

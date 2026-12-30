import { CONTROL_ENDPOINT } from './control.js';
import { chromium, Browser, BrowserContext, Page } from 'playwright';
import { env } from '../config/env.js';
import { handleFirewallRoute } from '../security/network-firewall.js';
import fs from 'node:fs';

export interface IsolatedSessionContext {
  context: BrowserContext;
  page: Page;
  blockedRequests: Array<{ url: string; reason: string }>;
  cleanup: () => Promise<void>;
}

export class BrowserPool {
  private browser: Browser | null = null;
  private connecting?: Promise<Browser>;
  private assigned = false;

  static forAssignment(browser: Browser) {
    const pool = new BrowserPool();
    pool.assigned = true;
    pool.browser = browser;
    return pool;
  }

  constructor(
    private readonly chromeExecutablePath: string = env.CHROME_PATH,
    private readonly isHeadless: boolean = env.BROWSER_HEADLESS
  ) {}

  async getBrowser(): Promise<Browser> {
    if (this.browser?.isConnected()) return this.browser;
    if (this.assigned) throw new Error('Assigned browser unavailable');
    if (!this.connecting) {
      this.connecting = this.openBrowser().then(browser => {
        this.browser = browser;
        return browser;
      }).finally(() => {
        this.connecting = undefined;
      });
    }
    return this.connecting;
  }

  private async openBrowser(): Promise<Browser> {
    if (env.NODE_ENV === 'production') {
      // Playwright discovers the current WebSocket path over the private link.
      // A connection failure must never launch Chromium alongside vault credentials.
      return chromium.connect(CONTROL_ENDPOINT, { timeout: env.BROWSER_TIMEOUT_MS });
    }

    return chromium.launch({
      headless: this.isHeadless,
      executablePath: fs.existsSync(this.chromeExecutablePath) ? this.chromeExecutablePath : undefined,
      args: ['--disable-dev-shm-usage', '--disable-background-networking'],
    });
  }

  /**
   * Creates an isolated, ephemeral browser context with network firewall rules attached.
   */
  async createIsolatedContext(timeoutMs: number = env.BROWSER_TIMEOUT_MS): Promise<IsolatedSessionContext> {
    const browser = await this.getBrowser();

    const blockedRequests: Array<{ url: string; reason: string }> = [];

    // Create incognito context with modern realistic browser fingerprint
    const context = await browser.newContext({
      viewport: { width: 1280, height: 800 },
      userAgent:
        'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36 Scholaris/1.0',
      locale: 'en-US',
      timezoneId: 'UTC',
      ignoreHTTPSErrors: false,
      serviceWorkers: 'block',
    });

    const cleanup = async () => {
      try {
        await context.close();
      } catch (err) {
        console.warn(`Context cleanup warning: ${err instanceof Error ? err.message : 'Unknown error'}`);
      }
    };

    try {
      context.setDefaultTimeout(timeoutMs);
      context.setDefaultNavigationTimeout(timeoutMs);

      // Attach SSRF Network Firewall to every request in this context
      await context.route('**/*', async (route, request) => {
        await handleFirewallRoute(route, request, (url, reason) => {
          blockedRequests.push({ url, reason });
        });
      });

      // WebSocket upgrades do not pass through the HTTP route handler.
      await context.routeWebSocket('**/*', async socket => {
        blockedRequests.push({ url: socket.url(), reason: 'DISALLOWED_PROTOCOL' });
        await socket.close({ code: 1008, reason: 'WebSocket connections disabled' });
      });

      const page = await context.newPage();

      return {
        context,
        page,
        blockedRequests,
        cleanup,
      };
    } catch (error) {
      await cleanup();
      throw error;
    }
  }

  /**
   * Disconnects the remote client or closes the local browser.
   */
  async close(): Promise<void> {
    await this.connecting?.catch(() => undefined);
    if (this.browser) {
      try {
        await this.browser.close();
      } catch {
        // Ignored
      }
      this.browser = null;
    }
  }
}

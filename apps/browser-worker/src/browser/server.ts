import { pathToFileURL } from 'node:url';
import { chromium } from 'playwright';
import { CONTROL_HOST, CONTROL_PORT, PROXY_ENDPOINT } from './control.js';

// This entry point is packaged without the controller, its configuration or Prisma.
export function launchBrowserServer() {
  return chromium.launchServer({
    host: CONTROL_HOST,
    port: CONTROL_PORT,
    headless: true,
    chromiumSandbox: true,
    proxy: { server: PROXY_ENDPOINT },
    args: ['--disable-quic', '--force-webrtc-ip-handling-policy=disable_non_proxied_udp'],
    env: { HOME: '/home/node', PATH: '/usr/local/bin:/usr/bin:/bin', LANG: 'C.UTF-8' },
  });
}

async function main() {
  const server = await launchBrowserServer();
  console.log('Chromium ready on the private control network.');
  let stopping = false;
  const shutdown = async () => {
    if (stopping) return;
    stopping = true;
    await server.close().catch(() => server.kill());
  };
  process.once('SIGTERM', shutdown);
  process.once('SIGINT', shutdown);
  server.once('close', () => {
    if (!stopping) process.exitCode = 1;
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch(error => {
    console.error('Sandboxed Chromium failed to start:', error);
    process.exitCode = 1;
  });
}

import { execFileSync } from 'node:child_process';
import { createHash, X509Certificate } from 'node:crypto';
import { once } from 'node:events';
import { readFileSync } from 'node:fs';
import { createServer } from 'node:https';
import { join } from 'node:path';
import { WebSocketServer, WebSocket } from 'ws';
import { z } from 'zod';
import type { HandoffRelay } from '../src/security/handoff-relay.js';

type Relay = Pick<HandoffRelay, 'exchange' | 'stop'>;
type Pending = {
  connectionId: string;
  close(): void;
  attach(grant: string, disconnect: () => void): Promise<Relay>;
};
const attach = z.object({ type: z.literal('attach'), grant: z.string().uuid() }).strict();
const input = z.object({ type: z.literal('input'), revision: z.literal(1), event: z.record(z.unknown()) }).strict();
const end = z.object({ type: z.literal('end') }).strict();

function serve(socket: WebSocket, pending: Pending) {
  let relay: Relay | undefined;
  let busy = false;
  let closed = false;
  let frozen = false;
  const timer = setTimeout(fail, 30_000);
  let lastPong = performance.now();
  socket.on('pong', () => { lastPong = performance.now(); });
  const heartbeat = setInterval(() => {
    if (performance.now() - lastPong >= 30_000 || socket.readyState !== WebSocket.OPEN) return fail();
    socket.ping();
  }, 10_000);
  function fail() {
    if (closed) return;
    closed = true;
    clearTimeout(timer);
    clearInterval(heartbeat);
    pending.close();
    if (!frozen) void relay?.stop('DISCONNECTED').catch(() => {});
    socket.terminate();
  }
  socket.on('error', fail);
  socket.on('close', fail);
  socket.send(JSON.stringify({ type: 'pending', connectionId: pending.connectionId }));
  socket.on('message', async (data, binary) => {
    if (closed || frozen || binary || busy || !Buffer.isBuffer(data) || socket.bufferedAmount) return fail();
    busy = true;
    try {
      if (!relay && data.length > 1024) return fail();
      const message: unknown = JSON.parse(data.toString());
      if (end.safeParse(message).success) return fail();
      let event: unknown;
      if (!relay) {
        relay = await pending.attach(attach.parse(message).grant, () => queueMicrotask(fail));
        clearTimeout(timer);
        if (closed) return await relay.stop('DISCONNECTED');
        if (socket.readyState !== WebSocket.OPEN) return fail();
      } else {
        event = input.parse(message).event;
      }
      const frame = await relay.exchange(event);
      if (closed || socket.readyState !== WebSocket.OPEN) return fail();
      if (!frame) {
        socket.send(JSON.stringify({ type: 'frozen' }), error => {
          if (error || closed) return fail();
          frozen = true;
          socket.close(1000);
        });
      } else {
        if (frame.length > 1_048_576) return fail();
        socket.send(frame, error => {
          if (error) return fail();
          busy = false;
        });
      }
    } catch { fail(); }
  });
}

// Synthetic tests only. The ephemeral certificate is trusted only by the test browser.
export async function startGateway(root: string) {
  if (process.env.NODE_ENV !== 'test') throw new Error('Test only');
  const key = join(root, 'gateway.pem');
  const cert = execFileSync('openssl', ['req', '-x509', '-newkey', 'ec', '-pkeyopt', 'ec_paramgen_curve:P-256',
    '-nodes', '-days', '1', '-subj', '/CN=localhost', '-addext', 'subjectAltName=DNS:localhost', '-keyout', key],
    { stdio: ['ignore', 'pipe', 'ignore'] });
  const pin = createHash('sha256').update(new X509Certificate(cert).publicKey.export({
    type: 'spki', format: 'der',
  })).digest('base64');
  const server = createServer({ key: readFileSync(key), cert, minVersion: 'TLSv1.3' }, (request, reply) => {
    const script = request.url === '/viewer.js';
    if (request.headers.host !== host || request.method !== 'GET' || (!script && request.url !== '/')) {
      return reply.writeHead(404).end();
    }
    reply.writeHead(200, {
      'Content-Type': script ? 'text/javascript' : 'text/html', 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer',
      'Content-Security-Policy': "default-src 'none'; script-src 'self'; style-src 'unsafe-inline'; frame-ancestors 'none'; img-src blob:; connect-src " + gateway.url,
    }).end(readFileSync(new URL(script ? './viewer.js' : './viewer.html', import.meta.url)));
  });
  server.maxConnections = 16;
  const sockets = new WebSocketServer({ noServer: true, perMessageDeflate: false, maxPayload: 4096 });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('Missing loopback listener');
  // A different port alone would still receive the API's host-only login cookie.
  const host = 'localhost:' + address.port;
  const gateway = {
    origin: 'https://' + host, url: 'wss://' + host + '/v1/viewer', pin, cert,
    open: undefined as ((origin: string) => Pending) | undefined,
    disconnectViewers() {
      for (const socket of sockets.clients) socket.terminate();
    },
    async close() {
      gateway.disconnectViewers();
      sockets.close();
      server.closeAllConnections();
      await new Promise<void>(resolve => server.close(() => resolve()));
    },
  };
  server.on('upgrade', (request, socket, head) => {
    const h = request.headers;
    if (request.url !== '/v1/viewer' || h.host !== host || h.origin !== gateway.origin ||
        h.cookie || h.authorization || h['sec-websocket-protocol'] || !gateway.open) return socket.destroy();
    sockets.handleUpgrade(request, socket, head, ws => {
      try { serve(ws, gateway.open!(gateway.origin)); }
      catch { ws.terminate(); }
    });
  });
  return gateway;
}
export type Gateway = Awaited<ReturnType<typeof startGateway>>;

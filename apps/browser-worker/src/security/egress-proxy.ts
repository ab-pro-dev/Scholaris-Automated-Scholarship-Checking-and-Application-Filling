import http, { type IncomingHttpHeaders } from 'node:http';
import net from 'node:net';
import { pathToFileURL } from 'node:url';
import { PROXY_HOST, PROXY_PORT } from '../browser/control.js';
import { evaluateRequestSafety } from './network-firewall.js';

const timeoutMs = 30_000;

// CONNECT carries only an authority. Plain HTTP uses the absolute request URI.
// Re-evaluate every new request or tunnel, including redirected destinations.
export async function resolveTarget(raw: string, tunnel: boolean) {
  if (tunnel && !/^(?:\[[\da-f:]+\]|[a-z\d.-]+):(443|8443)$/i.test(raw)) return null;
  if (!tunnel && !/^http:\/\//i.test(raw)) return null;
  let url: URL;
  try {
    url = new URL(tunnel ? `https://${raw}` : raw);
  } catch {
    return null;
  }
  if (url.hash || url.username || url.password) return null;
  const port = Number(url.port || (tunnel ? 443 : 80));
  if (!tunnel && port !== 80 && port !== 8080) return null;
  const decision = await evaluateRequestSafety(url.href, true);
  if (!decision.allowed || !decision.address || !net.isIP(decision.address)) return null;
  return { address: decision.address, port, host: url.host, path: url.pathname + url.search };
}

function forwardHeaders(headers: IncomingHttpHeaders): IncomingHttpHeaders {
  const copy = { ...headers };
  for (const key of [
    'connection', 'proxy-connection', 'proxy-authorization', 'proxy-authenticate',
    'keep-alive', 'transfer-encoding', 'upgrade', 'te', 'trailer',
    ...(headers.connection ?? '').toLowerCase().split(',').map(value => value.trim()),
  ]) delete copy[key];
  return copy;
}

export function createEgressProxy() {
  const server = http.createServer(async (request, response) => {
    const fail = (status: number) => {
      if (response.headersSent) response.destroy();
      else response.writeHead(status, { connection: 'close' }).end();
    };
    try {
      const target = await resolveTarget(request.url ?? '', false);
      if (!target) return fail(403);
      if (response.destroyed) return;
      const upstream = http.request({
        hostname: target.address, port: target.port, path: target.path,
        method: request.method, agent: false,
        headers: { ...forwardHeaders(request.headers), host: target.host },
      }, incoming => {
        incoming.on('error', () => response.destroy());
        response.writeHead(incoming.statusCode ?? 502, forwardHeaders(incoming.headers));
        incoming.pipe(response);
      });
      upstream.on('error', () => fail(502));
      upstream.setTimeout(timeoutMs, () => upstream.destroy());
      response.on('close', () => upstream.destroy());
      request.pipe(upstream);
    } catch {
      fail(502);
    }
  });

  server.on('connect', async (request, client, head) => {
    client.on('error', () => client.destroy());
    try {
      const target = await resolveTarget(request.url ?? '', true);
      if (!target) {
        client.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n');
        return;
      }
      if (client.destroyed) return;
      // Keep TLS end-to-end. Chromium validates the certificate for the original host.
      const upstream = net.connect({ host: target.address, port: target.port });
      upstream.setTimeout(timeoutMs, () => upstream.destroy());
      client.on('close', () => upstream.destroy());
      upstream.on('error', () => client.destroy());
      upstream.on('close', () => client.destroy());
      upstream.once('connect', () => {
        client.write('HTTP/1.1 200 Connection Established\r\n\r\n');
        if (head.length) upstream.write(head);
        client.pipe(upstream).pipe(client);
      });
    } catch {
      client.destroy();
    }
  });
  server.maxConnections = 256;
  server.setTimeout(timeoutMs);
  server.on('upgrade', (_, socket) => socket.destroy());
  return server;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  createEgressProxy().listen(PROXY_PORT, PROXY_HOST);
}

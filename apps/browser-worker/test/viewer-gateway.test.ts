import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { WebSocket } from 'ws';
import { startGateway, type Gateway } from './viewer-gateway.js';

let root: string;
let gateway: Gateway;
const stop = vi.fn(async () => {});
const exchange = vi.fn(async () => Buffer.from('synthetic'));
const attach = vi.fn(async () => ({ exchange, stop }));
const open = vi.fn(() => ({ connectionId: randomUUID(), close() {}, attach }));
const first = JSON.stringify({ type: 'attach', grant: randomUUID() });
beforeEach(() => { vi.clearAllMocks(); });

beforeAll(async () => {
  root = await mkdtemp(join(tmpdir(), 'viewer-transport-'));
  gateway = await startGateway(root);
  gateway.open = open;
});
afterAll(async () => {
  await gateway?.close();
  await rm(root, { recursive: true, force: true });
});

async function pending() {
  const client = new WebSocket(gateway.url, { ca: gateway.cert, origin: gateway.origin });
  const [data] = await once(client, 'message');
  expect(JSON.parse(data.toString())).toEqual({ type: 'pending', connectionId: expect.any(String) });
  expect(client.extensions).toBe('');
  return client;
}

it('refuses foreign origins, query parameters and ambient credentials before opening a handle', async () => {
  for (const [suffix, origin, cookie] of [['', 'https://foreign.invalid', ''], ['?x=1', gateway.origin, ''],
    ['', gateway.origin, 'session=fixture']]) {
    const client = new WebSocket(gateway.url + suffix, {
      ca: gateway.cert, origin, headers: cookie ? { Cookie: cookie } : {},
    });
    await once(client, 'error');
  }
  expect(open).not.toHaveBeenCalled();
});

it('rejects invalid first messages without attempting redemption', async () => {
  for (const message of ['{}', 'invalid', Buffer.from(first), ' '.repeat(1024) + first, 'x'.repeat(4097)]) {
    const client = await pending();
    const closed = once(client, 'close');
    client.send(message);
    await closed;
  }
  expect(attach).not.toHaveBeenCalled();
});

it('stops a late attachment after the viewer disconnects', async () => {
  let finish!: () => void;
  const gate = new Promise<void>(resolve => { finish = resolve; });
  attach.mockImplementationOnce(async () => { await gate; return { exchange, stop }; });
  const client = await pending();
  client.send(first);
  await vi.waitFor(() => expect(attach).toHaveBeenCalledTimes(1));
  const closed = once(client, 'close');
  client.close();
  await closed;
  finish();
  await vi.waitFor(() => expect(stop).toHaveBeenCalledTimes(1));
  expect(exchange).not.toHaveBeenCalled();
});

it('rejects a second attach and wrong viewport revision before forwarding input', async () => {
  for (const message of [first, JSON.stringify({ type: 'input', revision: 2, event: {} })]) {
    const client = await pending();
    const frame = once(client, 'message');
    client.send(first);
    expect((await frame)[1]).toBe(true);
    const closed = once(client, 'close');
    client.send(message);
    await closed;
  }
  expect(exchange).toHaveBeenCalledTimes(2);
});

it('ends the connection on pipelined input without buffering a second event', async () => {
  const client = await pending();
  let release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  exchange.mockImplementationOnce(async () => { await gate; return Buffer.from('late'); });
  const received = vi.fn();
  client.on('message', received);
  const closed = once(client, 'close');
  client.send(first);
  await vi.waitFor(() => expect(exchange).toHaveBeenCalledTimes(1));
  client.send(JSON.stringify({ type: 'input', revision: 1, event: {} }));
  await closed;
  release();
  expect(stop).toHaveBeenCalledTimes(1);
  expect(exchange).toHaveBeenCalledTimes(1);
  expect(received).not.toHaveBeenCalled();
});

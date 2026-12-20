import dns from 'node:dns/promises';
import http from 'node:http';
import net from 'node:net';
import { PassThrough, Readable, Writable, Duplex } from 'node:stream';
import { once } from 'node:events';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createEgressProxy, resolveTarget } from '../src/security/egress-proxy.js';

const publicIP = '93.184.216.34';
const publicAnswer = { address: publicIP, family: 4 };
const privateAnswer = { address: '10.1.2.3', family: 4 };
const resolver: { lookup: (name: string, options: { all: true }) => Promise<typeof publicAnswer[]> } = dns;
afterEach(() => { vi.restoreAllMocks(); });

describe('Browser egress (TASK-038C)', () => {
  it.each([
    ['http://api:3001/', false], ['http://minio:9000/', false], ['http://127.0.0.1/', false],
    ['http://169.254.169.254/', false], ['http://168.63.129.16/', false],
    ['http://[fd00::1]/', false], ['http://student:secret@school.example/', false],
    ['file:///fixture', false], ['/', false], ['http://', false], ['http://example.org:443/', false],
    ['postgres:5432', true], ['redis:6379', true], ['chromium-control:3100', true],
    ['localhost:443', true], ['[::1]:443', true], ['[::ffff:10.0.0.1]:443', true],
    ['example.org:80', true], ['example.org:443/path', true],
  ] as const)('refuses %s before DNS', async (target, tunnel) => {
    const lookup = vi.spyOn(resolver, 'lookup').mockResolvedValue([publicAnswer]);
    expect(await resolveTarget(target, tunnel)).toBeNull();
    expect(lookup).not.toHaveBeenCalled();
  });

  it.each([
    'HEAD http://169.254.169.254/',
    'CONNECT 10.0.0.1:443',
    'GET /',
  ])('returns HTTP 403 through the Node request parser for %s', async line => {
    const response: Buffer[] = [];
    const socket = Object.assign(new Duplex({
      read() {},
      write(chunk, _, next) {
        response.push(Buffer.from(chunk));
        next();
      },
    }), { setTimeout: vi.fn() });
    const done = once(socket, 'finish');
    createEgressProxy().emit('connection', socket);
    socket.push(`${line} HTTP/1.1\r\nHost: browser-proxy\r\nConnection: close\r\n\r\n`);
    await done;
    expect(Buffer.concat(response).toString()).toMatch(/^HTTP\/1\.1 403 Forbidden/);
    socket.destroy();
  });

  it('checks every new destination and rejects changed or mixed DNS answers', async () => {
    const lookup = vi.spyOn(resolver, 'lookup')
      .mockResolvedValueOnce([publicAnswer])
      .mockResolvedValueOnce([privateAnswer])
      .mockResolvedValueOnce([publicAnswer, privateAnswer]);
    const target = 'https-awards.example:443';
    expect(await resolveTarget(target, true)).toMatchObject({ address: publicIP, port: 443 });
    expect(await resolveTarget(target, true)).toBeNull();
    expect(await resolveTarget(target, true)).toBeNull();
    expect(lookup).toHaveBeenCalledTimes(3);
  });

  it('sends HTTP to the checked address, preserves the host and returns redirects to the browser', async () => {
    const lookup = vi.spyOn(resolver, 'lookup').mockResolvedValue([publicAnswer]);
    const origin = Object.assign(new PassThrough(), { setTimeout: vi.fn() });
    const send = vi.spyOn(http, 'request').mockReturnValue(origin as unknown as http.ClientRequest);
    const request = Object.assign(Readable.from([]), {
      url: 'http://awards.example:8080/apply?year=2026', method: 'GET',
      headers: { host: 'wrong.example', 'proxy-authorization': 'private', connection: 'close' },
    });
    const response = Object.assign(new PassThrough(), { writeHead: vi.fn() });
    const done = once(response, 'finish');
    createEgressProxy().emit('request', request, response);
    await vi.waitFor(() => expect(send).toHaveBeenCalledOnce());
    const [options, callback] = send.mock.calls[0] as unknown as [
      http.RequestOptions, (incoming: Readable) => void
    ];
    expect(options).toMatchObject({ hostname: publicIP, port: 8080, path: '/apply?year=2026', agent: false });
    expect(options.headers).toEqual({ host: 'awards.example:8080' });
    const headers = { location: 'http://127.0.0.1/' };
    callback(Object.assign(Readable.from([]), { statusCode: 302, headers }));
    await done;
    expect(response.writeHead).toHaveBeenCalledWith(302, headers);
    expect(await resolveTarget(headers.location, false)).toBeNull();
    expect(lookup).toHaveBeenCalledOnce();
    expect(send).toHaveBeenCalledOnce();
  });

  it('opens a TLS tunnel to the approved numeric address without resolving it again', async () => {
    const lookup = vi.spyOn(resolver, 'lookup').mockResolvedValue([publicAnswer]);
    const upstream = Object.assign(new Duplex({ read() {}, write(_chunk, _encoding, next) { next(); } }), {
      setTimeout: vi.fn(),
    });
    const connect = vi.spyOn(net, 'connect').mockReturnValue(upstream as unknown as net.Socket);
    const client = new Duplex({ read() {}, write(_chunk, _encoding, next) { next(); } });
    const write = vi.spyOn(client, 'write');
    createEgressProxy().emit('connect', { url: 'awards.example:443' }, client, Buffer.alloc(0));
    await vi.waitFor(() => expect(connect).toHaveBeenCalledWith({ host: publicIP, port: 443 }));
    expect(write).not.toHaveBeenCalled();
    upstream.emit('connect');
    expect(write).toHaveBeenCalledWith('HTTP/1.1 200 Connection Established\r\n\r\n');
    expect(lookup).toHaveBeenCalledOnce();
    client.destroy();
    upstream.destroy();
  });

  it('denies a blocked CONNECT without opening an outbound socket', async () => {
    const connect = vi.spyOn(net, 'connect').mockImplementation(() => { throw new Error('unexpected connection'); });
    const client = new Writable({ write(_chunk, _encoding, next) { next(); } });
    const end = vi.spyOn(client, 'end');
    const done = once(client, 'finish');
    createEgressProxy().emit('connect', { url: '169.254.169.254:443' }, client, Buffer.alloc(0));
    await done;
    expect(end).toHaveBeenCalledWith(expect.stringContaining('403 Forbidden'));
    expect(connect).not.toHaveBeenCalled();
  });
});

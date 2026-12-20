import dns from 'node:dns/promises';
import { describe, it, expect, afterEach, vi } from 'vitest';
import {
  evaluateRequestSafety,
  isBlockedHostOrIP,
  isPrivateOrReservedIPv4,
} from '../src/security/network-firewall.js';

describe('Browser Worker Network Firewall (TASK-021)', () => {
  it('identifies private, loopback, and cloud metadata IPv4 addresses', () => {
    // Loopback
    expect(isPrivateOrReservedIPv4('127.0.0.1')).toBe(true);
    expect(isPrivateOrReservedIPv4('127.255.255.255')).toBe(true);

    // Cloud Metadata (AWS/GCP/Azure)
    expect(isPrivateOrReservedIPv4('169.254.169.254')).toBe(true);
    expect(isPrivateOrReservedIPv4('169.254.1.1')).toBe(true);

    // RFC 1918 Private Ranges
    expect(isPrivateOrReservedIPv4('10.0.0.1')).toBe(true);
    expect(isPrivateOrReservedIPv4('10.255.255.255')).toBe(true);
    expect(isPrivateOrReservedIPv4('172.16.0.1')).toBe(true);
    expect(isPrivateOrReservedIPv4('172.31.255.255')).toBe(true);
    expect(isPrivateOrReservedIPv4('192.168.1.1')).toBe(true);

    // Public IPs should not be flagged as private
    expect(isPrivateOrReservedIPv4('8.8.8.8')).toBe(false);
    expect(isPrivateOrReservedIPv4('1.1.1.1')).toBe(false);
    expect(isPrivateOrReservedIPv4('129.67.1.1')).toBe(false); // Oxford University IP
  });

  it('blocks dangerous hostnames and private IPs', () => {
    expect(isBlockedHostOrIP('localhost')).toBe(true);
    expect(isBlockedHostOrIP('subdomain.localhost')).toBe(true);
    expect(isBlockedHostOrIP('app.local')).toBe(true);
    expect(isBlockedHostOrIP('service.internal')).toBe(true);
    expect(isBlockedHostOrIP('127.0.0.1')).toBe(true);
    expect(isBlockedHostOrIP('169.254.169.254')).toBe(true);
    expect(isBlockedHostOrIP('192.168.0.1')).toBe(true);

    expect(isBlockedHostOrIP('ox.ac.uk')).toBe(false);
    expect(isBlockedHostOrIP('daad.de')).toBe(false);
  });

  it('evaluates request safety: blocks non-web protocols, internal ports, and SSRF targets', async () => {
    // Disallowed Protocols
    const fileRes = await evaluateRequestSafety('file:///etc/passwd');
    expect(fileRes.allowed).toBe(false);
    expect(fileRes.reason).toContain('DISALLOWED_PROTOCOL');

    const ftpRes = await evaluateRequestSafety('ftp://files.org/data');
    expect(ftpRes.allowed).toBe(false);

    // Internal / Database Ports
    const postgresRes = await evaluateRequestSafety('http://example.com:5432/db');
    expect(postgresRes.allowed).toBe(false);
    expect(postgresRes.reason).toContain('DISALLOWED_PORT');

    const redisRes = await evaluateRequestSafety('http://example.com:6379');
    expect(redisRes.allowed).toBe(false);

    const minioRes = await evaluateRequestSafety('http://example.com:9000');
    expect(minioRes.allowed).toBe(false);

    const apiRes = await evaluateRequestSafety('http://example.com:3001');
    expect(apiRes.allowed).toBe(false);

    // Cloud Metadata endpoint
    const metadataRes = await evaluateRequestSafety('http://169.254.169.254/latest/meta-data');
    expect(metadataRes.allowed).toBe(false);
    expect(metadataRes.reason).toContain('BLOCKED_HOST_OR_IP');

    // Loopback
    const loopbackRes = await evaluateRequestSafety('http://127.0.0.1:8080');
    expect(loopbackRes.allowed).toBe(false);

    // Allowed inline data: URLs (e.g. inline images)
    const dataRes = await evaluateRequestSafety('data:image/png;base64,iVBORw0KGgo=');
    expect(dataRes.allowed).toBe(true);
  });
});

describe('Worker request policy (TASK-038A)', () => {
  afterEach(() => vi.restoreAllMocks());

  it.each([
    'http://api/', 'http://localhost./', 'http://service.internal./',
    'http://[::1]/', 'http://[fd01::1]/', 'http://[fe80::1]/',
    'http://[::ffff:127.0.0.1]/', 'http://[2001:db8::1]/', 'https://198.51.100.5/',
    'https://user:password@example.org/', 'data:text/html,hello', 'file:///fixture',
  ])('rejects disallowed destinations before DNS (%s)', async url => {
    const lookup = vi.spyOn(dns, 'lookup').mockRejectedValue(new Error('unexpected lookup'));
    expect((await evaluateRequestSafety(url)).allowed).toBe(false);
    expect(lookup).not.toHaveBeenCalled();
  });

  it('allows inline images only as resources', async () => {
    const image = 'data:image/png;base64,AA==';
    expect((await evaluateRequestSafety(image)).allowed).toBe(true);
    expect((await evaluateRequestSafety(image, true)).allowed).toBe(false);
  });

  it('accepts public dual-stack answers and rejects mixed, empty and failed lookups', async () => {
    const v4 = { family: 4, address: '93.184.216.34' };
    const v6 = { family: 6, address: '2606:4700:4700::1111' };
    // Select the all-addresses overload used by the firewall.
    const resolver: { lookup: (name: string, options: { all: true }) => Promise<typeof v4[]> } = dns;
    const lookup = vi.spyOn(resolver, 'lookup')
      .mockResolvedValueOnce([v4, v6])
      .mockResolvedValueOnce([v4, { family: 6, address: 'fd00::10' }])
      .mockResolvedValueOnce([v6, { family: 4, address: '10.0.0.4' }])
      .mockResolvedValueOnce([])
      .mockRejectedValueOnce(new Error('DNS unavailable'));
    const check = () => evaluateRequestSafety('https://awards.example.org/apply');
    expect((await check()).allowed).toBe(true);
    expect(lookup).toHaveBeenCalledWith('awards.example.org', { all: true });
    for (let i = 0; i < 4; i++) expect((await check()).allowed).toBe(false);
  });
});

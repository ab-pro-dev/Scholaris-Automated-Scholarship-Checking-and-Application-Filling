import dns from 'node:dns/promises';
import { BlockList, isIP } from 'node:net';
import type { Route, Request } from 'playwright';

const webPorts = new Set(['', '80', '443', '8080', '8443']);
const localSuffixes = ['localhost', 'local', 'internal', 'lan', 'localdomain', 'home', 'corp', 'home.arpa'];

const reserved = new BlockList();
for (const range of [
  '0.0.0.0/8', '10.0.0.0/8', '100.64.0.0/10', '127.0.0.0/8', '169.254.0.0/16',
  '168.63.129.16/32', '172.16.0.0/12', '192.0.0.0/24', '192.0.2.0/24', '192.88.99.0/24', '192.168.0.0/16',
  '198.18.0.0/15', '198.51.100.0/24', '203.0.113.0/24', '224.0.0.0/4', '240.0.0.0/4',
  '2001::/23', '2001:db8::/32', '2002::/16', '3fff::/20',
]) {
  const [address, prefix] = range.split('/');
  reserved.addSubnet(address, Number(prefix), address.includes(':') ? 'ipv6' : 'ipv4');
}

const globalV6 = new BlockList();
globalV6.addSubnet('2000::', 3, 'ipv6');

export function isPrivateOrReservedIPv4(ip: string): boolean {
  return isIP(ip) !== 4 || reserved.check(ip, 'ipv4');
}

function isRestrictedAddress(ip: string): boolean {
  if (isIP(ip) === 4) return isPrivateOrReservedIPv4(ip);
  // Only global unicast IPv6 is eligible. Reject mapped, scoped and transition addresses.
  return isIP(ip) !== 6 || ip.includes('%') || !globalV6.check(ip, 'ipv6') || reserved.check(ip, 'ipv6');
}

export function isBlockedHostOrIP(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/\.$/, '').replace(/^\[(.*)\]$/, '$1');
  if (isIP(host)) return isRestrictedAddress(host);
  return !host.includes('.') || host.includes(':') ||
    localSuffixes.some(suffix => host === suffix || host.endsWith(`.${suffix}`));
}

export interface FirewallDecision {
  allowed: boolean;
  reason?: string;
  address?: string;
}

export async function evaluateRequestSafety(urlStr: string, navigation = false): Promise<FirewallDecision> {
  let parsed: URL;
  try {
    parsed = new URL(urlStr);
  } catch {
    return { allowed: false, reason: 'MALFORMED_URL' };
  }

  if (!navigation && /^data:image\/(png|jpeg|gif|webp|avif);base64,/i.test(parsed.href)) {
    return { allowed: true };
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return { allowed: false, reason: 'DISALLOWED_PROTOCOL' };
  }
  if (parsed.username || parsed.password) return { allowed: false, reason: 'URL_CREDENTIALS' };
  if (!webPorts.has(parsed.port)) return { allowed: false, reason: 'DISALLOWED_PORT' };

  const host = parsed.hostname.replace(/^\[(.*)\]$/, '$1');
  if (isBlockedHostOrIP(host)) return { allowed: false, reason: 'BLOCKED_HOST_OR_IP' };
  if (isIP(host)) return { allowed: true, address: host };

  // The egress proxy connects to this numeric address, never the hostname.
  // Prefer IPv4 on Docker bridges that do not have IPv6 connectivity.
  try {
    const answers = await dns.lookup(host, { all: true });
    if (!answers.length || answers.some(({ address }) => isRestrictedAddress(address))) {
      return { allowed: false, reason: 'UNSAFE_DNS_ANSWER' };
    }
    const selected = answers.find(answer => answer.family === 4) ?? answers[0];
    return { allowed: true, address: selected.address };
  } catch {
    return { allowed: false, reason: 'DNS_RESOLUTION_FAILED' };
  }
}

export async function handleFirewallRoute(
  route: Route,
  request: Request,
  onBlocked?: (url: string, reason: string) => void
): Promise<void> {
  const url = request.url();
  const decision = await evaluateRequestSafety(url, request.isNavigationRequest());
  if (!decision.allowed) {
    onBlocked?.(url, decision.reason || 'SECURITY_POLICY_VIOLATION');
    return route.abort('blockedbyclient');
  }
  return route.continue();
}

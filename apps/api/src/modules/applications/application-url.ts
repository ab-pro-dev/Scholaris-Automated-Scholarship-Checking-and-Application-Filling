import { isIP } from 'node:net';
import { AppError, validateSafeExternalUrl } from '@scholaris/shared';
import { isPrivateOrReservedIp } from '../scholarships/ssrf-validator.js';

export function applicationUrl(scholarship: { applicationUrl: string | null; websiteUrl: string }) {
  const targetUrl = scholarship.applicationUrl || scholarship.websiteUrl;
  const { parsedUrl } = validateSafeExternalUrl(targetUrl);
  const host = parsedUrl?.hostname.replace(/^\[|\]$/g, '') ?? '';
  if (!parsedUrl || parsedUrl.username || parsedUrl.password ||
      !['', '80', '443', '8080', '8443'].includes(parsedUrl.port) ||
      (isIP(host) ? isPrivateOrReservedIp(host) : !host.includes('.'))) {
    throw new AppError('The scholarship has no safe application URL.', 400, 'INVALID_APPLICATION_URL');
  }

  return targetUrl;
}

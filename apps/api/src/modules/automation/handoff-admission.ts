import type { Prisma } from '@scholaris/database';
import { ForbiddenError } from '@scholaris/shared';
import { z } from 'zod';
import { applicationUrl } from '../applications/application-url.js';
import { requireHandoffLogin } from '../auth/login-session.service.js';

const requestSchema = z.object({
  applicationId: z.string().uuid(),
  pauseId: z.string().uuid(),
  consent: z.literal(true),
}).strict();
const unavailable = () => new ForbiddenError('Private browser unavailable');

// Preflight only: no browser, persisted grants, or job dispatch. A reservation
// must run this check in its own transaction, never reuse an earlier result.
export async function checkHandoffAdmission(
  tx: Prisma.TransactionClient,
  identity: { userId: string; sessionId: string },
  request: unknown,
  reviewedTargets: ReadonlyMap<string, string>,
  recent = true,
) {
  const { applicationId, pauseId } = requestSchema.parse(request);
  await requireHandoffLogin(tx, identity, recent);
  const [candidate] = await tx.$queryRaw<{ target: string | null; website: string; paused: Date; jobId: string }[]>`
    SELECT s."applicationUrl" AS target, s."websiteUrl" AS website, b."createdAt" AS paused, j.id AS "jobId"
    FROM applications a
    JOIN scholarships s ON s.id = a."scholarshipId"
    JOIN browser_sessions b ON b."applicationId" = a.id
    JOIN automation_jobs j ON j.id = b."jobId" AND j."applicationId" = a.id
    WHERE a.id = ${applicationId}::uuid AND a."userId" = ${identity.userId}::uuid
      AND a.status = 'REQUIRES_MANUAL_ACTION' AND a."submittedAt" IS NULL
      AND a."userApprovedAt" IS NULL AND s."verificationStatus" = 'VERIFIED'
      AND b.id = ${pauseId}::uuid AND b."sessionStatus" = 'PAUSED_FOR_USER'
      AND j.type = 'EXTRACT_FORM' AND j.status = 'ACTIVE'
    FOR UPDATE OF a, b, j, s`;
  if (!candidate) throw unavailable();
  const newer = await tx.browserSession.findFirst({
    where: { applicationId, id: { not: pauseId }, createdAt: { gte: candidate.paused } },
    select: { id: true },
  });
  if (newer || await tx.applicationField.count({ where: { applicationId } })) throw unavailable();
  const target = applicationUrl({ applicationUrl: candidate.target, websiteUrl: candidate.website });
  const policy = reviewedTargets.get(target);
  const url = new URL(target);
  if (!policy || url.protocol !== 'https:' || url.port || url.hash) throw unavailable();
  // Lock contention can outlast the five-minute interactive sign-in window.
  const { now, expiresAt } = await requireHandoffLogin(tx, identity, recent);
  return { origin: url.origin, policy, now, jobId: candidate.jobId,
    expiresAt: new Date(Math.min(expiresAt.getTime(), now.getTime() + 600_000)) };
}

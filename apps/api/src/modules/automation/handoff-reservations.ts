import { createHash, randomUUID, timingSafeEqual } from 'node:crypto';
import type { HandoffReservation, Prisma, PrismaClient } from '@scholaris/database';
import { ConflictError, ForbiddenError } from '@scholaris/shared';
import { z } from 'zod';
import { requireHandoffLogin } from '../auth/login-session.service.js';
import { checkHandoffAdmission } from './handoff-admission.js';

type Identity = { userId: string; sessionId: string };
type Tx = Prisma.TransactionClient;
type Reason = 'CANCELLED' | 'EXPIRED' | 'REVOKED' | 'DISCONNECTED' | 'CLOSED';
const uuid = z.string().uuid();
const verifier = (token: string) => createHash('sha256').update(token).digest();
const start = z.object({ applicationId: uuid, pauseId: uuid, requestId: uuid, consent: z.literal(true) }).strict();
const deny = () => new ForbiddenError('Private browser unavailable');
const busy = () => new ConflictError('Private browser already reserved');
export interface ReadSupervisor {
  read(assignment: string, policy: string): Promise<unknown>;
  // Resolve only after the assigned sandbox is demonstrably gone.
  destroy(assignment: string): Promise<void>;
}

const confirmation = z.object({ consent: z.literal(true), version: z.number().int().positive().safe() }).strict();
// Only reviewed field descriptors may leave the pilot. Never accept portal
// labels, values, selectors, screenshots or arbitrary option strings.
const descriptor = z.object({
  fieldKey: z.literal('student_name'), fieldType: z.literal('TEXT'), isRequired: z.literal(true),
}).strict();
function status(row: HandoffReservation) {
  const { id, state, version, origin, expiresAt, reason } = row;
  return { id, state, version, origin, expiresAt, reason };
}

// No browser has been assigned in RESERVED. Never reclaim an attached slot
// here, even on expiry or when the login has disappeared.
export async function releaseInactiveReservations(tx: Tx) {
  await tx.$executeRaw`UPDATE handoff_reservations h
    SET state = 'ENDED', "releasedAt" = clock_timestamp(), version = version + 1,
      reason = CASE WHEN "expiresAt" <= clock_timestamp() THEN 'EXPIRED' ELSE 'REVOKED' END
    WHERE state = 'RESERVED' AND ("expiresAt" <= clock_timestamp() OR NOT EXISTS (
      SELECT 1 FROM login_sessions s JOIN users u ON u.id = s."userId"
      WHERE s.id = h."sessionId" AND s."userId" = h."userId"
        AND u."disabledAt" IS NULL AND u."sessionEpoch" = s.epoch
        AND s."revokedAt" IS NULL AND s."expiresAt" > clock_timestamp()
    ))`;
}

export class HandoffReservations {
  // One gateway process for the single pilot slot. Restart discards unredeemed grants.
  private grant?: { digest: Buffer; connectionId: string; row: HandoffReservation; deadline: number };
  private readonly pending = new Map<string, number>();
  constructor(private readonly db: PrismaClient, private readonly policies: ReadonlyMap<string, string>,
    private readonly viewerOrigin: string) {}

  async reserve(identity: Identity, input: unknown) {
    const { requestId, ...request } = start.parse(input);
    try {
      return await this.db.$transaction(async tx => {
        const admission = await checkHandoffAdmission(tx, identity, request, this.policies);
        await releaseInactiveReservations(tx);
        const prior = await tx.handoffReservation.findUnique({
          where: { userId_requestId: { userId: identity.userId, requestId } },
        });
        if (prior) {
          if (prior.sessionId !== identity.sessionId || prior.applicationId !== request.applicationId ||
              prior.pauseId !== request.pauseId) throw deny();
          return status(prior);
        }
        if (await tx.handoffReservation.findFirst({ where: { releasedAt: null } })) throw busy();
        const { applicationId, pauseId } = request;
        const { origin, policy, expiresAt } = admission;
        return status(await tx.handoffReservation.create({
          data: { userId: identity.userId, sessionId: identity.sessionId, requestId,
            applicationId, pauseId, origin, policy, expiresAt },
        }));
      });
    } catch (error) {
      if (error instanceof Error && 'code' in error && error.code === 'P2002') throw busy();
      throw error;
    }
  }

  // A lost creation response leaves the dashboard with only its original request ID.
  // Serialize with admission and never reclaim a slot that has attached a browser.
  async cancelUnused(identity: Identity, applicationId: string, pauseId: string, requestId: string) {
    await this.db.$transaction(async tx => {
      await requireHandoffLogin(tx, identity, false);
      await tx.handoffReservation.updateMany({
        where: { userId: identity.userId, sessionId: identity.sessionId, applicationId, pauseId,
          requestId, state: 'RESERVED', releasedAt: null },
        data: { state: 'ENDED', reason: 'CANCELLED', releasedAt: new Date(), version: { increment: 1 } },
      });
    });
  }

  private async owned(tx: Tx, identity: Identity, id: string) {
    const row = await tx.handoffReservation.findFirst({ where: {
      id: uuid.parse(id), userId: identity.userId, sessionId: identity.sessionId,
    } });
    if (!row) throw deny();
    return row;
  }

  async get(identity: Identity, id: string) {
    return this.db.$transaction(async tx => {
      await releaseInactiveReservations(tx);
      return status(await this.owned(tx, identity, id));
    });
  }

  private async validate(tx: Tx, row: HandoffReservation, recent: boolean) {
    const { applicationId, pauseId, userId, sessionId } = row;
    const check = await checkHandoffAdmission(tx, { userId, sessionId },
      { applicationId, pauseId, consent: true }, this.policies, recent);
    if (row.origin !== check.origin || row.policy !== check.policy || row.expiresAt <= check.now) throw deny();
    return check;
  }

  // Internal gateway capability. Only the ID crosses the dashboard boundary.
  openConnection(origin: string) {
    if (origin !== this.viewerOrigin) throw deny();
    const now = performance.now();
    for (const [id, deadline] of this.pending) if (deadline <= now) this.pending.delete(id);
    if (this.pending.size >= 8) throw busy();
    const connectionId = randomUUID();
    this.pending.set(connectionId, now + 30_000);
    const close = () => {
      this.pending.delete(connectionId);
      if (this.grant?.connectionId === connectionId) this.grant = undefined;
    };
    return {
      connectionId, close,
      attach: async (token: string) => {
        const deadline = this.pending.get(connectionId);
        const grant = this.grant;
        close();
        if (!deadline || performance.now() >= deadline || !grant || grant.connectionId !== connectionId ||
            !uuid.safeParse(token).success || !timingSafeEqual(grant.digest, verifier(token))) throw deny();
        return this.redeem(grant.row, grant.deadline, deadline);
      },
    };
  }

  async issueGrant(identity: Identity, id: string, version: number, connectionId: string) {
    const pendingUntil = this.pending.get(connectionId);
    if (!pendingUntil || performance.now() >= pendingUntil) throw deny();
    const issued = await this.db.$transaction(async tx => {
      const row = await this.owned(tx, identity, id);
      if (row.state !== 'RESERVED' || row.version !== version) throw deny();
      const { now } = await this.validate(tx, row, true);
      const next = await tx.handoffReservation.updateMany({
        where: { id, version, state: 'RESERVED' }, data: { version: { increment: 1 } },
      });
      if (!next.count) throw deny();
      return { connectionId, row: { ...row, version: version + 1 },
        deadline: Math.min(row.expiresAt.getTime(), now.getTime() + 30_000) };
    });
    if (!this.pending.has(connectionId) || performance.now() >= pendingUntil) throw deny();
    const token = randomUUID();
    this.grant = { ...issued, digest: verifier(token) };
    return { grant: token, version: issued.row.version };
  }

  private async redeem(row: HandoffReservation, deadline: number, pendingUntil: number) {
    return this.db.$transaction(async tx => {
      if ((await this.validate(tx, row, true)).now.getTime() >= deadline ||
          performance.now() >= pendingUntil) throw deny();
      const claimed = await tx.handoffReservation.updateMany({
        where: { id: row.id, state: 'RESERVED', version: row.version, assignment: row.assignment },
        data: { state: 'INTERACTIVE', version: { increment: 1 } },
      });
      if (!claimed.count) throw deny();
      return { assignment: row.assignment, origin: row.origin, policy: row.policy };
    });
  }

  async authorize(assignment: string, operation: 'view' | 'freeze' | 'heartbeat' = 'view') {
    await this.db.$transaction(async tx => {
      const row = await tx.handoffReservation.findUnique({ where: { assignment } });
      if (!row || (row.state !== 'INTERACTIVE' && !(operation === 'heartbeat' &&
          ['FROZEN', 'READING'].includes(row.state)))) throw deny();
      await this.validate(tx, row, false);
      const current = await tx.handoffReservation.findFirst({
        where: { assignment, version: row.version, state: row.state },
      });
      if (!current) throw deny();
      if (operation === 'freeze') await tx.handoffReservation.update({
        where: { id: row.id, version: row.version, state: 'INTERACTIVE' },
        data: { state: 'FROZEN', version: { increment: 1 } },
      });
    });
  }

  async confirm(identity: Identity, id: string, input: unknown, supervisor: ReadSupervisor) {
    const { version } = confirmation.parse(input);
    const { row, jobId } = await this.db.$transaction(async tx => {
      const row = await this.owned(tx, identity, id);
      if (row.state !== 'FROZEN' || row.version !== version) throw deny();
      const { jobId } = await this.validate(tx, row, false);
      const claim = await tx.handoffReservation.updateMany({
        where: { id, version, state: 'FROZEN', releasedAt: null },
        data: { state: 'READING', version: { increment: 1 } },
      });
      if (!claim.count) throw deny();
      return { row, jobId };
    });
    const { assignment, applicationId, pauseId, userId } = row;
    let destroyed = false;
    try {
      let field: z.infer<typeof descriptor>;
      try {
        field = descriptor.parse(await supervisor.read(assignment, row.policy));
      } finally {
        await supervisor.destroy(assignment);
        destroyed = true;
      }
      return await this.db.$transaction(async tx => {
        const check = await this.validate(tx, row, false);
        if (check.jobId !== jobId) throw deny();
        const accepted = await tx.handoffReservation.updateMany({
          where: { id, assignment, applicationId, pauseId, userId, sessionId: row.sessionId,
            policy: row.policy, origin: row.origin, state: 'READING', version: version + 1,
            releasedAt: null, expiresAt: { gt: check.now } },
          data: { state: 'COMPLETE', releasedAt: check.now, version: { increment: 1 } },
        });
        if (!accepted.count) throw deny();
        await tx.application.update({
          where: { id: applicationId, userId, status: 'REQUIRES_MANUAL_ACTION',
            fields: { none: {} }, userApprovedAt: null, submittedAt: null },
          data: { status: 'DRAFT', fields: { create: { ...field, label: 'Name' } } },
        });
        await tx.browserSession.update({
          where: { id: pauseId, applicationId, jobId, sessionStatus: 'PAUSED_FOR_USER' },
          data: { sessionStatus: 'COMPLETED', errorMessage: null },
        });
        await tx.automationJob.update({
          where: { id: jobId, applicationId, type: 'EXTRACT_FORM', status: 'ACTIVE' },
          data: { status: 'COMPLETED', errorLog: null },
        });
        await tx.notification.updateMany({
          where: { userId, type: 'ACTION_REQUIRED', isRead: false,
            linkUrl: { in: [`/automation/sessions/${pauseId}`, `/applications/${applicationId}`,
              `/applications/${applicationId}/review`] } },
          data: { isRead: true },
        });
        return { state: 'COMPLETE', applicationId };
      });
    } catch {
      await this.end(assignment, 'REVOKED');
      if (destroyed) await this.destroyed(assignment);
      throw deny();
    }
  }

  async cancel(identity: Identity, id: string, supervisor?: ReadSupervisor) {
    const row = await this.owned(this.db, identity, id);
    if (supervisor && row.state === 'FROZEN') {
      const cancelled = await this.db.handoffReservation.updateMany({
        where: { id, state: 'FROZEN', version: row.version },
        data: { state: 'ENDED', reason: 'CANCELLED', version: { increment: 1 } },
      });
      if (cancelled.count) {
        await supervisor.destroy(row.assignment);
        await this.destroyed(row.assignment);
        return;
      }
    }
    await this.end(row.assignment, 'CANCELLED');
  }

  async end(assignment: string, reason: Reason) {
    await this.db.$transaction(async tx => {
      const released = await tx.handoffReservation.updateMany({
        where: { assignment, state: 'RESERVED' },
        data: { state: 'ENDED', reason, releasedAt: new Date(), version: { increment: 1 } },
      });
      if (!released.count) await tx.handoffReservation.updateMany({
        where: { assignment, state: { in: ['INTERACTIVE', 'FROZEN', 'READING'] } },
        data: { state: 'ENDED', reason, version: { increment: 1 } },
      });
    });
  }

  // Single-controller startup only, before accepting any new assignments.
  async recoverAbandoned(verifyExit: (assignment: string) => Promise<boolean>) {
    const row = await this.db.$transaction(async tx => {
      await releaseInactiveReservations(tx);
      return tx.handoffReservation.findFirst({
        where: { releasedAt: null, state: { in: ['INTERACTIVE', 'FROZEN', 'READING', 'ENDED'] } },
        select: { assignment: true },
      });
    });
    if (!row) return 'empty';
    await this.end(row.assignment, 'DISCONNECTED');
    if (!await verifyExit(row.assignment)) return 'quarantined';
    await this.destroyed(row.assignment);
    return 'released';
  }

  // Called by the trusted supervisor only after positive destruction evidence.
  async destroyed(assignment: string) {
    await this.db.handoffReservation.updateMany({
      where: { assignment, state: 'ENDED', releasedAt: null }, data: { releasedAt: new Date() },
    });
  }
}

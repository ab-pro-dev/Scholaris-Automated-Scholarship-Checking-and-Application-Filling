import type { FastifyInstance, FastifyRequest } from 'fastify';
import { ForbiddenError } from '@scholaris/shared';
import { z } from 'zod';
import { env } from '../../config/env.js';
import type { HandoffReservations, ReadSupervisor } from './handoff-reservations.js';

const params = z.object({ id: z.string().uuid() }).strict();
const body = z.object({ pauseId: z.string().uuid(), requestId: z.string().uuid(), consent: z.literal(true) }).strict();
const cancellation = body.omit({ consent: true });
const grantRequest = z.object({
  version: z.number().int().positive().safe(), connectionId: z.string().uuid(),
}).strict();

function owner(request: FastifyRequest) {
  if (!request.user.sid || request.user.purpose !== 'access') throw new ForbiddenError('Login required');
  return { userId: request.user.sub, sessionId: request.user.sid };
}

// Only mount with a supervised relay and a trusted portal policy. No default
// registration: public deployments keep manual completion and public retry.
export function handoffRoutes(reservations: HandoffReservations, supervisor: ReadSupervisor) {
  return async (server: FastifyInstance) => {
    if (env.AUTH_SESSION_MODE !== 'cookie') throw new Error('Session-bound authentication required');
    server.addHook('preHandler', server.authenticate);
    server.post('/api/v1/applications/:id/handoffs', async (request, reply) => {
      const applicationId = params.parse(request.params).id;
      const data = await reservations.reserve(owner(request), { applicationId, ...body.parse(request.body) });
      return reply.code(201).send({ success: true, data });
    });
    server.delete('/api/v1/applications/:id/handoffs', async request => {
      const { requestId, pauseId } = cancellation.parse(request.body);
      await reservations.cancelUnused(owner(request), params.parse(request.params).id, pauseId, requestId);
      // No disclosure of whether a matching reservation exists.
      return { success: true, data: { processed: true } };
    });
    server.get('/api/v1/handoffs/:id', async request => ({
      success: true, data: await reservations.get(owner(request), params.parse(request.params).id),
    }));
    server.post('/api/v1/handoffs/:id/grant', async (request, reply) => {
      reply.header('Cache-Control', 'no-store');
      const { version, connectionId } = grantRequest.parse(request.body);
      const data = await reservations.issueGrant(owner(request), params.parse(request.params).id, version, connectionId);
      return { success: true, data };
    });
    server.post('/api/v1/handoffs/:id/confirm', async request => ({
      success: true, data: await reservations.confirm(owner(request), params.parse(request.params).id,
        request.body, supervisor),
    }));
    server.delete('/api/v1/handoffs/:id', async request => {
      await reservations.cancel(owner(request), params.parse(request.params).id, supervisor);
      return { success: true, data: { closed: true } };
    });
  };
}

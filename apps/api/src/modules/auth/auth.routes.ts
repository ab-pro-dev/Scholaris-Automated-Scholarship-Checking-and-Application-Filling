import { FastifyPluginAsync } from 'fastify';
import { AuthController } from './auth.controller.js';
import { env } from '../../config/env.js';
import { ForbiddenError } from '@scholaris/shared';

export const authRoutes: FastifyPluginAsync = async (server) => {
  const controller = new AuthController();
  server.addHook('onRequest', async (request, reply) => {
    reply.header('cache-control', 'no-store');
    if (request.method !== 'POST') return;
    const cookie = env.AUTH_SESSION_MODE === 'cookie';
    if (cookie ? request.headers.origin !== env.CORS_ORIGIN ||
      request.headers['x-scholaris-session'] !== 'cookie' :
      request.headers['x-scholaris-session'] !== undefined) {
      throw new ForbiddenError('Invalid authentication origin or transport');
    }
  });
  if (env.AUTH_SESSION_MODE === 'cookie') server.post('/api/v1/auth/logout', controller.logout);

  // Authentication Endpoints
  server.post('/api/v1/auth/register', controller.register);
  server.post('/api/v1/auth/login', controller.login);
  server.post('/api/v1/auth/google', controller.googleAuth);
  server.post('/api/v1/auth/refresh', controller.refreshToken);

  // Protected Account Route
  server.get(
    '/api/v1/auth/me',
    { preHandler: [server.authenticate] },
    controller.getMe
  );
};

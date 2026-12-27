import fp from 'fastify-plugin';
import { FastifyPluginAsync, FastifyReply, FastifyRequest } from 'fastify';
import fastifyJwt from '@fastify/jwt';
import { JWTPayload } from '@scholaris/types';
import { UnauthorizedError, ForbiddenError } from '@scholaris/shared';
import { env } from '../config/env.js';
import { LoginSessionService } from '../modules/auth/login-session.service.js';

declare module 'fastify' {
  interface FastifyInstance {
    authenticate: (request: FastifyRequest, reply: FastifyReply) => Promise<void>;
    requireAdmin: (request: FastifyRequest, reply: FastifyReply) => Promise<void>;
  }
}

declare module '@fastify/jwt' {
  interface FastifyJWT {
    payload: JWTPayload;
    user: JWTPayload;
  }
}

const authPlugin: FastifyPluginAsync = async (server) => {
  await server.register(fastifyJwt, {
    secret: env.JWT_SECRET,
    sign: {
      expiresIn: '15m',
    },
  });

  const sessions = new LoginSessionService(server.prisma);
  server.decorate('authenticate', async (request: FastifyRequest, reply: FastifyReply) => {
    reply.header('cache-control', 'no-store');
    try {
      await request.jwtVerify();
    } catch {
      throw new UnauthorizedError('Invalid or expired authentication token');
    }
    if (env.AUTH_SESSION_MODE === 'cookie') {
      request.user = await sessions.authorize(request.user);
    } else if (request.user.sid || request.user.purpose) {
      throw new UnauthorizedError('Session transport mismatch');
    }
  });

  server.decorate('requireAdmin', async (request: FastifyRequest, _reply: FastifyReply) => {
    await server.authenticate(request, _reply);
    if (request.user?.role !== 'ADMIN') {
      throw new ForbiddenError('Administrator privileges required');
    }
  });
};

export default fp(authPlugin, { name: 'auth' });

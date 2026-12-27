import { FastifyReply, FastifyRequest } from 'fastify';
import {
  registerSchema,
  loginSchema,
  refreshTokenSchema,
  googleAuthSchema,
} from '@scholaris/validation';
import { AuthService } from './auth.service.js';
import { verifyTurnstileToken } from '../../lib/turnstile.js';
import { UnauthorizedError } from '@scholaris/shared';
import { z } from 'zod';
import { env } from '../../config/env.js';
import { LoginSessionService } from './login-session.service.js';
import type { AuthResult } from './auth.service.js';

const cookieName = '__Host-scholaris-refresh';
const sessionRequest = z.object({ sessionId: z.string().uuid() }).strict();
const cookieFlags = 'Path=/; HttpOnly; Secure; SameSite=Strict';

function readCookie(request: FastifyRequest) {
  const values = request.headers.cookie?.split(';').map(v => v.trim())
    .filter(v => v.startsWith(cookieName + '=')) ?? [];
  const value = values[0]?.slice(cookieName.length + 1);
  if (values.length > 1 || (value !== undefined && !/^[A-Za-z0-9_-]{43}$/.test(value))) {
    throw new UnauthorizedError('Invalid login cookie');
  }
  return value;
}

function browserTokens(reply: FastifyReply, tokens: AuthResult['tokens']) {
  if (env.AUTH_SESSION_MODE !== 'cookie') return tokens;
  const { accessToken, expiresIn, sessionId, refreshToken, expiresAt } = tokens;
  if (!sessionId || !expiresAt) throw new UnauthorizedError('Missing login session');
  reply.header('set-cookie', `${cookieName}=${refreshToken}; ${cookieFlags}; Expires=${expiresAt.toUTCString()}`);
  return { accessToken, expiresIn, sessionId };
}

export class AuthController {
  private getService(request: FastifyRequest): AuthService {
    return new AuthService(request.server.prisma, request.server.jwt,
      env.AUTH_SESSION_MODE === 'cookie' ? readCookie(request) : undefined);
  }

  register = async (request: FastifyRequest, reply: FastifyReply) => {
    const input = registerSchema.parse(request.body);
    await verifyTurnstileToken(input.turnstileToken, request.ip);
    const service = this.getService(request);
    const result = await service.register(input);
    return reply.status(201).send({
      success: true,
      data: { ...result, tokens: browserTokens(reply, result.tokens) },
    });
  };

  login = async (request: FastifyRequest, reply: FastifyReply) => {
    const input = loginSchema.parse(request.body);
    await verifyTurnstileToken(input.turnstileToken, request.ip);
    const service = this.getService(request);
    const result = await service.login(input);
    return reply.status(200).send({
      success: true,
      data: { ...result, tokens: browserTokens(reply, result.tokens) },
    });
  };

  googleAuth = async (request: FastifyRequest, reply: FastifyReply) => {
    const input = googleAuthSchema.parse(request.body);
    const service = this.getService(request);
    const result = await service.authenticateWithGoogle(input.idToken);
    return reply.status(200).send({
      success: true,
      data: { ...result, tokens: browserTokens(reply, result.tokens) },
    });
  };

  refreshToken = async (request: FastifyRequest, reply: FastifyReply) => {
    if (env.AUTH_SESSION_MODE === 'cookie') {
      const { sessionId } = sessionRequest.parse(request.body);
      const tokens = await this.getService(request).rotateCookie(readCookie(request) ?? '', sessionId);
      return reply.send({ success: true, data: browserTokens(reply, tokens) });
    }
    const input = refreshTokenSchema.parse(request.body);
    const service = this.getService(request);
    const result = await service.refreshToken(input.refreshToken);
    return reply.status(200).send({
      success: true,
      data: result,
    });
  };

  logout = async (request: FastifyRequest, reply: FastifyReply) => {
    const { sessionId } = sessionRequest.parse(request.body);
    await new LoginSessionService(request.server.prisma).logout(readCookie(request) ?? '', sessionId);
    reply.header('set-cookie', `${cookieName}=; ${cookieFlags}; Max-Age=0`);
    return reply.status(204).send();
  };

  getMe = async (request: FastifyRequest, reply: FastifyReply) => {
    const userId = request.user.sub;
    const service = this.getService(request);
    const result = await service.getMe(userId);
    return reply.status(200).send({
      success: true,
      data: result,
    });
  };
}

import { z } from 'zod';
import { FastifyReply, FastifyRequest } from 'fastify';
import {
  createApplicationSchema,
  updateFieldMappingSchema,
  resolveMissingInfoSchema,
  updateMissingInfoSchema,
  bulkUpdateMissingInfoSchema,
  draftEssaySchema,
  approveApplicationSchema,
  submitApplicationSchema,
} from '@scholaris/validation';
import { ApplicationService } from './application.service.js';
import { FieldMatcherService } from './field-matcher.service.js';
import { EssayDrafterService } from './essay-drafter.service.js';
import { AIAuditService } from '../ai/ai-audit.service.js';
import { AIService } from '@scholaris/ai';
import { env } from '../../config/env.js';

export class ApplicationController {
  private customAppService?: ApplicationService;
  private customMatcherService?: FieldMatcherService;
  private customEssayService?: EssayDrafterService;

  constructor(
    appService?: ApplicationService,
    matcherService?: FieldMatcherService,
    essayService?: EssayDrafterService
  ) {
    this.customAppService = appService;
    this.customMatcherService = matcherService;
    this.customEssayService = essayService;
  }

  private getAppService(request: FastifyRequest): ApplicationService {
    if (this.customAppService) return this.customAppService;
    return new ApplicationService(request.server.prisma);
  }

  private getMatcherService(request: FastifyRequest): FieldMatcherService {
    if (this.customMatcherService) return this.customMatcherService;
    const prisma = request.server.prisma;
    const aiAuditService =
      (request.server as any).aiAuditService ||
      new AIAuditService(
        prisma,
        new AIService({
          geminiApiKey: env.GEMINI_API_KEY,
          openRouterApiKey: env.OPENROUTER_API_KEY,
        })
      );
    return new FieldMatcherService(prisma, aiAuditService);
  }

  private getEssayService(request: FastifyRequest): EssayDrafterService {
    if (this.customEssayService) return this.customEssayService;
    const prisma = request.server.prisma;
    const aiAuditService =
      (request.server as any).aiAuditService ||
      new AIAuditService(
        prisma,
        new AIService({
          geminiApiKey: env.GEMINI_API_KEY,
          openRouterApiKey: env.OPENROUTER_API_KEY,
        })
      );
    return new EssayDrafterService(prisma, aiAuditService);
  }

  createApplication = async (
    request: FastifyRequest<{ Body: unknown }>,
    reply: FastifyReply
  ) => {
    const userId = request.user.sub;
    const input = createApplicationSchema.parse(request.body);
    const service = this.getAppService(request);

    const application = await service.createApplication(userId, input);
    return reply.status(201).send({
      success: true,
      data: application,
    });
  };

  getApplication = async (
    request: FastifyRequest<{ Params: { id: string } }>,
    reply: FastifyReply
  ) => {
    const userId = request.user.sub;
    const { id } = request.params;
    const service = this.getAppService(request);

    const application = await service.getApplication(userId, id);
    return reply.status(200).send({
      success: true,
      data: application,
    });
  };

  fillApplication = async (
    request: FastifyRequest<{ Params: { id: string }; Body: unknown }>,
    reply: FastifyReply
  ) => {
    const id = z.string().uuid().parse(request.params.id);
    z.object({}).strict().parse(request.body ?? {});
    const data = await this.getAppService(request).fillApplication(request.user.sub, id);
    return reply.status(202).send({ success: true, data });
  };

  getApplicationReview = async (
    request: FastifyRequest<{ Params: { id: string } }>,
    reply: FastifyReply
  ) => {
    const userId = request.user.sub;
    const { id } = request.params;
    const service = this.getAppService(request);

    const review = await service.getApplicationReview(userId, id);
    const handoff = review.pausedSessionId && request.user.sid &&
      request.server.hasRoute({ method: 'POST', url: '/api/v1/handoffs/:id/confirm' })
      ? await request.server.prisma.handoffReservation.findFirst({
          where: { applicationId: id, userId, sessionId: request.user.sid, pauseId: review.pausedSessionId,
            state: 'FROZEN', releasedAt: null, expiresAt: { gt: new Date() } },
          select: { id: true, version: true, origin: true },
        }) : null;
    const pilotViewer = process.env.NODE_ENV === 'test' && review.pausedSessionId && request.user.sid &&
      request.server.hasDecorator('pilotViewer') ? request.server.getDecorator<string>('pilotViewer') : undefined;
    reply.header('Cache-Control', 'private, no-store');
    return reply.status(200).send({
      success: true,
      data: handoff ? { ...review, handoff } : { ...review, pilotViewer },
    });
  };

  listApplications = async (request: FastifyRequest, reply: FastifyReply) => {
    const userId = request.user.sub;
    const service = this.getAppService(request);

    const applications = await service.listApplications(userId);
    return reply.status(200).send({
      success: true,
      data: applications,
    });
  };

  matchFields = async (
    request: FastifyRequest<{ Params: { id: string } }>,
    reply: FastifyReply
  ) => {
    const userId = request.user.sub;
    const { id } = request.params;
    const matcher = this.getMatcherService(request);

    const summary = await matcher.matchApplicationFields(id, userId);
    return reply.status(200).send({
      success: true,
      data: summary,
    });
  };

  getFieldMappings = async (
    request: FastifyRequest<{ Params: { id: string } }>,
    reply: FastifyReply
  ) => {
    const userId = request.user.sub;
    const { id } = request.params;
    const service = this.getAppService(request);

    const mappings = await service.getFieldMappings(userId, id);
    return reply.status(200).send({
      success: true,
      data: mappings,
    });
  };

  updateFieldMapping = async (
    request: FastifyRequest<{ Params: { id: string }; Body: unknown }>,
    reply: FastifyReply
  ) => {
    const userId = request.user.sub;
    const { id } = request.params;
    const input = updateFieldMappingSchema.parse(request.body);
    const service = this.getAppService(request);

    const updated = await service.updateFieldMapping(userId, id, input);
    return reply.status(200).send({
      success: true,
      data: updated,
    });
  };

  resolveMissingInfo = async (
    request: FastifyRequest<{ Params: { id: string }; Body: unknown }>,
    reply: FastifyReply
  ) => {
    const userId = request.user.sub;
    const { id } = request.params;
    const input = resolveMissingInfoSchema.parse(request.body);
    const service = this.getAppService(request);

    const result = await service.resolveMissingInfo(userId, id, input);
    return reply.status(200).send({
      success: true,
      data: result,
    });
  };

  getMissingInfo = async (
    request: FastifyRequest<{ Params: { id: string } }>,
    reply: FastifyReply
  ) => {
    const userId = request.user.sub;
    const { id } = request.params;
    const service = this.getAppService(request);

    const missingItems = await service.getMissingInfo(userId, id);
    return reply.status(200).send({
      success: true,
      data: missingItems,
    });
  };

  updateMissingInfo = async (
    request: FastifyRequest<{
      Params: { id: string; infoId?: string };
      Body: unknown;
    }>,
    reply: FastifyReply
  ) => {
    const userId = request.user.sub;
    const { id, infoId } = request.params;
    const service = this.getAppService(request);

    if (infoId) {
      const input = updateMissingInfoSchema.parse(request.body);
      const result = await service.updateMissingInfo(userId, id, infoId, input);
      return reply.status(200).send({
        success: true,
        data: result,
      });
    } else {
      const input = bulkUpdateMissingInfoSchema.parse(request.body);
      const result = await service.bulkUpdateMissingInfo(userId, id, input);
      return reply.status(200).send({
        success: true,
        data: result,
      });
    }
  };

  draftEssay = async (
    request: FastifyRequest<{ Params: { id: string }; Body: unknown }>,
    reply: FastifyReply
  ) => {
    const userId = request.user.sub;
    const { id } = request.params;
    const input = draftEssaySchema.parse(request.body);
    const essayService = this.getEssayService(request);

    const result = await essayService.draftEssay(userId, id, input);
    return reply.status(200).send({
      success: true,
      data: result,
    });
  };

  approveApplication = async (
    request: FastifyRequest<{ Params: { id: string }; Body: unknown }>,
    reply: FastifyReply
  ) => {
    const userId = request.user.sub;
    const { id } = request.params;
    const input = approveApplicationSchema.parse(request.body);
    const service = this.getAppService(request);

    const result = await service.approveApplication(userId, id, input);
    return reply.status(200).send({
      success: true,
      data: result,
    });
  };

  submitApplication = async (
    request: FastifyRequest<{ Params: { id: string }; Body?: unknown }>,
    reply: FastifyReply
  ) => {
    const userId = request.user.sub;
    const { id } = request.params;
    submitApplicationSchema.parse(request.body);
    const service = this.getAppService(request);

    const result = await service.submitApplication(userId, id);
    return reply.status(200).send({
      success: true,
      data: result,
    });
  };

  getSubmissionStatus = async (
    request: FastifyRequest<{ Params: { id: string } }>,
    reply: FastifyReply
  ) => {
    const userId = request.user.sub;
    const { id } = request.params;
    const service = this.getAppService(request);

    const result = await service.getSubmissionStatus(userId, id);
    return reply.status(200).send({
      success: true,
      data: result,
    });
  };
}

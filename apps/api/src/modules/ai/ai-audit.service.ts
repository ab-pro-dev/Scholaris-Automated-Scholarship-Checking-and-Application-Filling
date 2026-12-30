import { type Prisma, PrismaClient, AIProviderType, AITaskType, AIRequestStatus } from '@scholaris/database';
import { AIService, AIExecutionOptions, AIExecutionResult, AIProviderError, AISchemaValidationError } from '@scholaris/ai';
import { calculateAICost } from './pricing.js';
import { AIRateLimiter, AIRateLimitError, sharedAILimiter } from './ai-rate-limiter.js';

export interface LogAIRequestParams {
  userId?: string | null;
  provider: AIProviderType;
  model: string;
  taskType: AITaskType;
  promptTokens: number;
  completionTokens: number;
  latencyMs: number;
  status: AIRequestStatus;
  costEstimate?: number;
}

export interface GetAuditLogsQuery {
  userId?: string;
  provider?: AIProviderType;
  taskType?: AITaskType;
  status?: AIRequestStatus;
  page?: number;
  limit?: number;
  startDate?: string;
  endDate?: string;
}

export interface UserAIUsageSummary {
  userId: string;
  totalRequests: number;
  totalTokens: number;
  promptTokens: number;
  completionTokens: number;
  totalEstimatedCostUSD: number;
  byTaskType: Record<string, { requests: number; tokens: number; costUSD: number }>;
  byProvider: Record<string, { requests: number; tokens: number }>;
  quota: {
    maxRequestsPerMinute: number;
    maxTokensPerDay: number;
    tokensUsedToday: number;
    requestsInLastMinute: number;
  };
}

export class AIAuditService {
  constructor(
    private readonly prisma: PrismaClient,
    private readonly aiService: AIService,
    private readonly rateLimiter: AIRateLimiter = sharedAILimiter
  ) {}

  getRateLimiter(): AIRateLimiter {
    return this.rateLimiter;
  }

  getAIService(): AIService {
    return this.aiService;
  }

  /**
   * Logs a single AI execution record into PostgreSQL.
   */
  async logRequest(params: LogAIRequestParams) {
    const cost =
      params.costEstimate !== undefined
        ? params.costEstimate
        : calculateAICost(params.model, params.promptTokens, params.completionTokens);

    return this.prisma.aIRequest.create({
      data: {
        userId: params.userId || null,
        provider: params.provider,
        model: params.model,
        taskType: params.taskType,
        promptTokens: params.promptTokens,
        completionTokens: params.completionTokens,
        costEstimate: cost,
        latencyMs: params.latencyMs,
        status: params.status,
      },
    });
  }

  executeStructuredWithAudit<T>(options: AIExecutionOptions<T>): Promise<AIExecutionResult<T>> {
    return this.executeWithAudit(options, maxTokens => this.aiService.generateStructuredOutput({ ...options, maxTokens }));
  }

  executeTextWithAudit(options: AIExecutionOptions): Promise<AIExecutionResult<string>> {
    return this.executeWithAudit(options, maxTokens => this.aiService.generateText({ ...options, maxTokens }));
  }

  private async executeWithAudit<T>(
    options: AIExecutionOptions,
    generate: (maxTokens: number) => Promise<AIExecutionResult<T>>
  ): Promise<AIExecutionResult<T>> {
    const start = Date.now();
    let result: AIExecutionResult<T>;
    try {
      result = await this.rateLimiter.run(options.userId ?? 'system', options.maxTokens, generate);
    } catch (error) {
      if (error instanceof AIRateLimitError) throw error;
      const usage = error instanceof AISchemaValidationError || error instanceof AIProviderError
        ? error.usage : undefined;
      const provider = error instanceof AIProviderError ? error.provider : options.preferredProvider;
      try {
        await this.logRequest({
          userId: options.userId,
          provider: usage?.provider ?? provider ?? 'GEMINI',
          model: usage?.model ?? 'unknown',
          taskType: options.taskType,
          promptTokens: usage?.promptTokens ?? 0,
          completionTokens: usage?.completionTokens ?? 0,
          latencyMs: Date.now() - start,
          status: 'FAILED',
          costEstimate: usage?.reportedCost,
        });
      } catch {
        console.error('Failed to record AI execution failure.');
      }
      throw error;
    }

    // A persistence error is not a second, failed provider request.
    const costEstimate = result.reportedCost ?? calculateAICost(result.model, result.promptTokens, result.completionTokens);
    await this.logRequest({
      userId: options.userId,
      provider: result.provider,
      model: result.model,
      taskType: options.taskType,
      promptTokens: result.promptTokens,
      completionTokens: result.completionTokens,
      latencyMs: Date.now() - start,
      status: result.isFallback ? 'FALLBACK' : 'SUCCESS',
      costEstimate,
    });
    return { ...result, costEstimate };
  }

  /**
   * Retrieves aggregated usage and cost statistics for a student user.
   */
  async getUserUsageStats(userId: string): Promise<UserAIUsageSummary> {
    const requests = await this.prisma.aIRequest.findMany({
      where: { userId },
      orderBy: { createdAt: 'desc' },
    });

    let totalTokens = 0;
    let promptTokens = 0;
    let completionTokens = 0;
    let totalEstimatedCostUSD = 0;

    const byTaskType: Record<string, { requests: number; tokens: number; costUSD: number }> = {};
    const byProvider: Record<string, { requests: number; tokens: number }> = {};

    for (const req of requests) {
      const tokens = req.promptTokens + req.completionTokens;
      totalTokens += tokens;
      promptTokens += req.promptTokens;
      completionTokens += req.completionTokens;
      totalEstimatedCostUSD += req.costEstimate || 0;

      // Group by task type
      if (!byTaskType[req.taskType]) {
        byTaskType[req.taskType] = { requests: 0, tokens: 0, costUSD: 0 };
      }
      byTaskType[req.taskType].requests += 1;
      byTaskType[req.taskType].tokens += tokens;
      byTaskType[req.taskType].costUSD += req.costEstimate || 0;

      // Group by provider
      if (!byProvider[req.provider]) {
        byProvider[req.provider] = { requests: 0, tokens: 0 };
      }
      byProvider[req.provider].requests += 1;
      byProvider[req.provider].tokens += tokens;
    }

    const quotaStatus = await this.rateLimiter.getQuotaStatus(userId);

    return {
      userId,
      totalRequests: requests.length,
      totalTokens,
      promptTokens,
      completionTokens,
      totalEstimatedCostUSD: Math.round(totalEstimatedCostUSD * 1_000_000) / 1_000_000,
      byTaskType,
      byProvider,
      quota: {
        maxRequestsPerMinute: quotaStatus.maxRequestsPerMinute,
        maxTokensPerDay: quotaStatus.maxTokensPerDay,
        tokensUsedToday: quotaStatus.tokensUsedToday,
        requestsInLastMinute: quotaStatus.requestsInLastMinute,
      },
    };
  }

  /**
   * Queries paginated AI request audit records with optional filters.
   */
  async getAuditLogs(query: GetAuditLogsQuery = {}) {
    const page = Math.max(1, query.page || 1);
    const limit = Math.min(100, Math.max(1, query.limit || 20));
    const skip = (page - 1) * limit;

    const where: Prisma.AIRequestWhereInput = {};
    if (query.userId) where.userId = query.userId;
    if (query.provider) where.provider = query.provider;
    if (query.taskType) where.taskType = query.taskType;
    if (query.status) where.status = query.status;

    if (query.startDate || query.endDate) {
      where.createdAt = {};
      if (query.startDate) where.createdAt.gte = new Date(query.startDate);
      if (query.endDate) where.createdAt.lte = new Date(query.endDate);
    }

    const [total, items] = await Promise.all([
      this.prisma.aIRequest.count({ where }),
      this.prisma.aIRequest.findMany({
        where,
        skip,
        take: limit,
        orderBy: { createdAt: 'desc' },
      }),
    ]);

    return {
      items,
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit),
      },
    };
  }
}

import type * as DB from '@scholaris/database';
import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import { FastifyInstance } from 'fastify';
import { randomUUID } from 'crypto';
import { z } from 'zod';
import { buildApp } from '../src/app.js';
import { calculateAICost } from '../src/modules/ai/pricing.js';
import { AIRateLimiter, AIRateLimitError } from '../src/modules/ai/ai-rate-limiter.js';
import { AIAuditService } from '../src/modules/ai/ai-audit.service.js';
import { BaseAIProvider, AIService, RawAIResponse, AIExecutionOptions } from '@scholaris/ai';
import { PrismaClient } from '@scholaris/database';

// Mock AI Provider for deterministic testing
class MockAIProvider extends BaseAIProvider {
  constructor(
    readonly name: 'GEMINI' | 'OPENROUTER',
    readonly defaultModel: string,
    private mockResponse: string = '{}',
    private shouldFail: boolean = false
  ) {
    super();
  }

  isAvailable() {
    return true;
  }

  setMockResponse(text: string) {
    this.mockResponse = text;
  }

  setShouldFail(fail: boolean) {
    this.shouldFail = fail;
  }

  async generate(_options: AIExecutionOptions): Promise<RawAIResponse> {
    if (this.shouldFail) {
      throw new Error(`[${this.name}] Provider error`);
    }

    return {
      rawText: this.mockResponse,
      provider: this.name,
      model: this.defaultModel,
      promptTokens: 1000,
      completionTokens: 500,
      totalTokens: 1500,
    };
  }
}

describe('AI Token Usage & Cost Auditing (TASK-014)', () => {
  let app: FastifyInstance;

  // In-memory mock database
  const usersTable = new Map<string, Partial<DB.User> & { id: string }>();
  const profilesTable = new Map<string, Partial<DB.UserProfile>>();
  const aiRequestsTable = new Map<string, Partial<DB.AIRequest>>();

  const mockPrisma = {
    user: {
      findUnique: async ({ where }: { where: { email?: string; id?: string } }) => {
        if (where.id) return usersTable.get(where.id) || null;
        if (where.email) {
          return Array.from(usersTable.values()).find((u) => u.email === where.email) || null;
        }
        return null;
      },
      create: async ({ data }: { data: Partial<DB.User> }) => {
        const id = randomUUID();
        const user = { id, ...data, createdAt: new Date(), updatedAt: new Date() };
        usersTable.set(id, user);
        return user;
      },
    },
    userProfile: {
      create: async ({ data }: { data: Partial<DB.UserProfile> & { userId: string } }) => {
        const id = randomUUID();
        const profile = { id, ...data, createdAt: new Date(), updatedAt: new Date() };
        profilesTable.set(data.userId, profile);
        return profile;
      },
    },
    aIRequest: {
      create: async ({ data }: { data: Partial<DB.AIRequest> }) => {
        const id = randomUUID();
        const record = {
          id,
          ...data,
          createdAt: new Date(),
        };
        aiRequestsTable.set(id, record);
        return record;
      },
      findMany: async ({ where, skip = 0, take = 50 }: { where?: { provider?: string; status?: string; taskType?: string; userId?: string }; skip?: number; take?: number } = {}) => {
        let results = Array.from(aiRequestsTable.values());
        if (where?.userId) {
          results = results.filter((r) => r.userId === where.userId);
        }
        if (where?.provider) {
          results = results.filter((r) => r.provider === where.provider);
        }
        if (where?.taskType) {
          results = results.filter((r) => r.taskType === where.taskType);
        }
        if (where?.status) {
          results = results.filter((r) => r.status === where.status);
        }
        return results.slice(skip, skip + take);
      },
      count: async ({ where }: { where?: { userId?: string } } = {}) => {
        let results = Array.from(aiRequestsTable.values());
        if (where?.userId) {
          results = results.filter((r) => r.userId === where.userId);
        }
        return results.length;
      },
    },
    $transaction: async <T>(callback: (tx: DB.PrismaClient) => Promise<T>) => {
      return callback(mockPrisma);
    },
    $disconnect: async () => {},
  } as unknown as PrismaClient;

  let testUserToken: string;
  let testUserId: string;

  beforeAll(async () => {
    app = await buildApp();
    app.prisma = mockPrisma;

    // Create a student user
    const userRes = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/register',
      payload: {
        email: 'ai.student@oxford.edu',
        password: 'Password123!',
        firstName: 'Alan',
        lastName: 'Turing',
      },
    });

    const userBody = JSON.parse(userRes.body);
    testUserId = userBody.data.user.id;
    testUserToken = userBody.data.tokens.accessToken;
  });

  afterAll(async () => {
    await app.close();
  });

  describe('Model Pricing & Cost Calculation', () => {
    it('calculates Gemini 1.5 Flash costs accurately', () => {
      // Prompt: $0.075 / 1M, Completion: $0.30 / 1M
      // 1,000,000 prompt tokens = $0.075
      // 1,000,000 completion tokens = $0.30
      const cost = calculateAICost('gemini-1.5-flash', 1_000_000, 1_000_000);
      expect(cost).toBe(0.375);

      // 10,000 prompt tokens = $0.00075, 2,000 completion = $0.0006
      const smallCost = calculateAICost('gemini-1.5-flash', 10_000, 2_000);
      expect(smallCost).toBe(0.00135);
    });

    it('calculates OpenRouter Llama 3.3 70B costs accurately', () => {
      expect(calculateAICost('meta-llama/llama-3.3-70b-instruct', 1_000_000, 0)).toBe(0.10);
      expect(calculateAICost('meta-llama/llama-3.3-70b-instruct', 0, 1_000_000)).toBe(0.32);
    });

    it('prices Gemini text and recognizes free routes before model lookup', () => {
      expect(calculateAICost('gemini-3.5-flash-lite', 1000, 2000)).toBe(0.0053);
      expect(calculateAICost('openrouter/free', 1000, 2000)).toBe(0);
      expect(calculateAICost('meta-llama/llama-3.3-70b-instruct:free', 1000, 2000)).toBe(0);
    });

    it('falls back to default pricing for unrecognized models', () => {
      const cost = calculateAICost('custom-experimental-model', 1_000_000, 1_000_000);
      // Default: $0.10 prompt + $0.30 completion = $0.40
      expect(cost).toBe(0.4);
    });
  });

  describe('AIRateLimiter & Quota Controls', () => {
    const usage = (totalTokens: number) => async () => ({
      provider: 'GEMINI' as const, model: 'fixture', totalTokens, promptTokens: 0, completionTokens: totalTokens,
    });

    it('shares per-student counters across new audit services without mixing accounts', async () => {
      const userId = randomUUID();
      const client = new AIService({}, new MockAIProvider('GEMINI', 'fixture', 'OK'));
      await new AIAuditService(mockPrisma, client).executeTextWithAudit({ userId, taskType: 'MATCHING', prompt: 'test' });
      const next = new AIAuditService(mockPrisma, client);
      expect((await next.getUserUsageStats(userId)).quota).toMatchObject({ requestsInLastMinute: 1, tokensUsedToday: 1500 });
      expect((await next.getUserUsageStats(randomUUID())).quota.tokensUsedToday).toBe(0);
    });

    it('reserves output during concurrent requests and releases unused capacity after failure', async () => {
      const limiter = new AIRateLimiter({ maxTokensPerDay: 10 });
      const first = limiter.run('a', 100, async limit => {
        expect(limit).toBe(10);
        throw new Error('outage');
      });
      const second = limiter.run('a', 1, usage(1));
      await expect(first).rejects.toThrow('outage');
      await expect(second).rejects.toMatchObject({ limitType: 'DAILY_TOKENS' });
      await limiter.run('a', 2, usage(2));
      expect(await limiter.getQuotaStatus('a')).toMatchObject({ tokensUsedToday: 2, requestsInLastMinute: 2 });
    });

    it('resets tokens at midnight UTC without resetting the sliding minute', async () => {
      vi.useFakeTimers();
      try {
        vi.setSystemTime(new Date('2026-12-29T23:59:59Z'));
        const limiter = new AIRateLimiter({ maxTokensPerDay: 10 });
        await limiter.run('a', 10, usage(10));
        expect((await limiter.getQuotaStatus('a')).retryAfterSeconds).toBe(1);
        vi.advanceTimersByTime(1000);
        expect(await limiter.getQuotaStatus('a')).toMatchObject({ isAllowed: true, tokensUsedToday: 0, requestsInLastMinute: 1 });
        vi.advanceTimersByTime(59000);
        expect((await limiter.getQuotaStatus('a')).requestsInLastMinute).toBe(0);
      } finally {
        vi.useRealTimers();
      }
    });

    it('permits requests within limits and throws AIRateLimitError when RPM is breached', async () => {
      const limiter = new AIRateLimiter({ maxRequestsPerMinute: 3, maxTokensPerDay: 50_000 });
      const userId = 'user-rpm-test';

      const requests = Array.from({ length: 4 }, () => limiter.run(userId, 100, usage(100)));
      await expect(requests[3]).rejects.toThrow(AIRateLimitError);
      await Promise.all(requests.slice(0, 3));
    });

    it('throws AIRateLimitError when daily token limit is reached', async () => {
      const limiter = new AIRateLimiter({ maxRequestsPerMinute: 10, maxTokensPerDay: 5_000 });
      const userId = 'user-daily-tokens-test';

      // Record 5,000 tokens
      await limiter.run(userId, 5000, usage(5000));

      // Next check must fail due to DAILY_TOKENS
      await expect(limiter.run(userId, 1, usage(1))).rejects.toThrow(
        /Daily AI token quota reached/
      );
    });

    it('returns accurate AIQuotaStatus', async () => {
      const limiter = new AIRateLimiter({ maxRequestsPerMinute: 5, maxTokensPerDay: 20_000 });
      const userId = 'user-quota-status-test';

      await limiter.run(userId, 1500, usage(1500));
      await limiter.run(userId, 2500, usage(2500));

      const status = await limiter.getQuotaStatus(userId);
      expect(status.requestsInLastMinute).toBe(2);
      expect(status.tokensUsedToday).toBe(4000);
      expect(status.maxRequestsPerMinute).toBe(5);
      expect(status.maxTokensPerDay).toBe(20000);
      expect(status.isAllowed).toBe(true);
    });
  });

  describe('AIAuditService Execution & Persistence', () => {
    it('logs successful structured AI task into database with cost estimate and token counts', async () => {
      const validJson = JSON.stringify({ isVerified: true, score: 95 });
      const primary = new MockAIProvider('GEMINI', 'gemini-1.5-flash', validJson);
      const aiService = new AIService({}, primary);
      const auditService = new AIAuditService(mockPrisma, aiService);

      const testSchema = z.object({
        isVerified: z.boolean(),
        score: z.number(),
      });

      const result = await auditService.executeStructuredWithAudit({
        userId: testUserId,
        taskType: 'VERIFICATION',
        prompt: 'Verify scholarship',
        schema: testSchema,
      });

      expect(result.data.isVerified).toBe(true);
      expect(result.costEstimate).toBeGreaterThan(0);

      // Check record in mock database
      const logs = await mockPrisma.aIRequest.findMany({ where: { userId: testUserId } });
      const latest = logs[logs.length - 1];
      expect(latest.userId).toBe(testUserId);
      expect(latest.provider).toBe('GEMINI');
      expect(latest.model).toBe('gemini-1.5-flash');
      expect(latest.taskType).toBe('VERIFICATION');
      expect(latest.status).toBe('SUCCESS');
      expect(latest.promptTokens).toBe(1000);
      expect(latest.completionTokens).toBe(500);
      expect(latest.costEstimate).toBeGreaterThan(0);
    });

    it.each(['valid', 'wrong type', 'malformed', 'empty'])('accounts for the configured fallback: %s JSON', async scenario => {
      const valid = scenario === 'valid';
      const userId = randomUUID();
      const calls: string[] = [];
      vi.resetModules();
      vi.stubEnv('GEMINI_API_KEY', 'synthetic-primary');
      vi.stubEnv('GEMINI_MODEL', 'test-primary');
      vi.stubEnv('OPENROUTER_API_KEY', 'synthetic-secondary');
      vi.stubEnv('OPENROUTER_MODEL', 'test-router');
      vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
        const endpoint = new URL(url);
        if (endpoint.hostname === 'generativelanguage.googleapis.com') {
          calls.push(endpoint.pathname);
          return Response.json({ error: { message: 'Synthetic outage' } }, { status: 503 });
        }
        calls.push(endpoint.hostname + '/' + JSON.parse(String(init.body)).model);
        return Response.json({
          model: 'fixture/model',
          choices: scenario === 'empty' ? [] : [{ message: { content: scenario === 'malformed' ? 'private invalid response'
            : JSON.stringify({ minimumGpa: valid ? 3.2 : 'invalid' }) } }],
          usage: { prompt_tokens: 12, completion_tokens: 6, total_tokens: 18, cost: valid ? 0 : 0.000007 },
        });
      });
      try {
        const { aiService } = await import('../src/config/ai.js');
        const { AIAuditService: ConfiguredAudit } = await import('../src/modules/ai/ai-audit.service.js');
        const audit = new ConfiguredAudit(mockPrisma, aiService);
        const request = audit.executeStructuredWithAudit({
          userId, taskType: 'MATCHING', prompt: 'Synthetic GPA requirement',
          schema: z.object({ minimumGpa: z.number() }),
        });
        if (valid) {
          await expect(request).resolves.toMatchObject({
            data: { minimumGpa: 3.2 }, provider: 'OPENROUTER', model: 'fixture/model', isFallback: true, totalTokens: 18,
          });
        } else {
          await expect(request).rejects.toMatchObject({
            name: scenario === 'empty' ? 'AIProviderError' : 'AISchemaValidationError',
          });
          await expect(request).rejects.not.toThrow('private invalid response');
        }
        expect(calls).toEqual([expect.stringContaining('/models/test-primary:generateContent'), 'openrouter.ai/test-router']);
        const rows = await mockPrisma.aIRequest.findMany({ where: { userId } });
        expect(rows).toHaveLength(1);
        expect(rows[0]).toMatchObject({
          status: valid ? 'FALLBACK' : 'FAILED', provider: 'OPENROUTER', model: 'fixture/model',
          promptTokens: 12, completionTokens: 6, costEstimate: valid ? 0 : 0.000007,
        });
        expect(await audit.getRateLimiter().getQuotaStatus(userId)).toMatchObject({
          tokensUsedToday: 18, requestsInLastMinute: 1,
        });
      } finally {
        vi.unstubAllGlobals();
        vi.unstubAllEnvs();
        vi.resetModules();
      }
    });

    it('does not report a second provider failure when audit persistence fails', async () => {
      const primary = new MockAIProvider('GEMINI', 'fixture', 'Draft');
      const audit = new AIAuditService(mockPrisma, new AIService({}, primary));
      const log = vi.spyOn(audit, 'logRequest').mockRejectedValue(new Error('storage unavailable'));
      await expect(audit.executeTextWithAudit({
        userId: randomUUID(), taskType: 'MATCHING', prompt: 'Synthetic text',
      })).rejects.toThrow('storage unavailable');
      expect(log).toHaveBeenCalledTimes(1);
      expect(log).toHaveBeenCalledWith(expect.objectContaining({ status: 'SUCCESS' }));
    });

    it('records status FALLBACK when primary provider fails and fallback succeeds', async () => {
      const primary = new MockAIProvider('GEMINI', 'gemini-1.5-flash', '{}', true); // primary fails
      const fallbackJson = JSON.stringify({ isVerified: false, score: 30 });
      const fallback = new MockAIProvider('OPENROUTER', 'llama-3.3-70b', fallbackJson);

      const aiService = new AIService({}, primary, fallback);
      const auditService = new AIAuditService(mockPrisma, aiService);

      const testSchema = z.object({
        isVerified: z.boolean(),
        score: z.number(),
      });

      const result = await auditService.executeStructuredWithAudit({
        userId: testUserId,
        taskType: 'VERIFICATION',
        prompt: 'Verify scholarship with fallback',
        schema: testSchema,
      });

      expect(result.isFallback).toBe(true);
      expect(result.provider).toBe('OPENROUTER');

      const logs = await mockPrisma.aIRequest.findMany({ where: { userId: testUserId } });
      const latest = logs[logs.length - 1];
      expect(latest.status).toBe('FALLBACK');
      expect(latest.provider).toBe('OPENROUTER');
    });

    it('logs FAILED status in database when AI execution encounters an error', async () => {
      const primary = new MockAIProvider('GEMINI', 'gemini-1.5-flash', '{}', true);
      const fallback = new MockAIProvider('OPENROUTER', 'llama-3.3-70b', '{}', true);
      const aiService = new AIService({}, primary, fallback);
      const auditService = new AIAuditService(mockPrisma, aiService);

      const testSchema = z.object({ ok: z.boolean() });

      await expect(
        auditService.executeStructuredWithAudit({
          userId: testUserId,
          taskType: 'VERIFICATION',
          prompt: 'Failing prompt',
          schema: testSchema,
        })
      ).rejects.toThrow();

      const logs = await mockPrisma.aIRequest.findMany({ where: { userId: testUserId } });
      const latest = logs[logs.length - 1];
      expect(latest.status).toBe('FAILED');
      expect(latest.provider).toBe('OPENROUTER');
    });

    it('getUserUsageStats returns aggregated metrics and grouped breakdowns', async () => {
      const primary = new MockAIProvider('GEMINI', 'gemini-1.5-flash', 'Draft essay output');
      const aiService = new AIService({}, primary);
      const auditService = new AIAuditService(mockPrisma, aiService);

      await auditService.executeTextWithAudit({
        userId: testUserId,
        taskType: 'ESSAY_DRAFT',
        prompt: 'Draft essay',
      });

      const stats = await auditService.getUserUsageStats(testUserId);
      expect(stats.userId).toBe(testUserId);
      expect(stats.totalRequests).toBeGreaterThanOrEqual(2);
      expect(stats.totalTokens).toBeGreaterThan(0);
      expect(stats.totalEstimatedCostUSD).toBeGreaterThan(0);
      expect(stats.byTaskType).toHaveProperty('VERIFICATION');
      expect(stats.byTaskType).toHaveProperty('ESSAY_DRAFT');
      expect(stats.quota).toBeDefined();
    });
  });

  describe('HTTP Endpoints (/api/v1/ai)', () => {
    it('GET /api/v1/ai/usage returns 401 Unauthorized without JWT', async () => {
      const res = await app.inject({
        method: 'GET',
        url: '/api/v1/ai/usage',
      });
      expect(res.statusCode).toBe(401);
    });

    it('GET /api/v1/ai/usage returns 200 OK with usage statistics for authenticated user', async () => {
      const res = await app.inject({
        method: 'GET',
        url: '/api/v1/ai/usage',
        headers: {
          authorization: `Bearer ${testUserToken}`,
        },
      });

      expect(res.statusCode).toBe(200);
      const body = JSON.parse(res.body);
      expect(body.success).toBe(true);
      expect(body.data.userId).toBe(testUserId);
      expect(body.data.quota).toBeDefined();
    });

    it('GET /api/v1/ai/audit returns 200 OK with paginated logs and tenant isolation', async () => {
      const res = await app.inject({
        method: 'GET',
        url: '/api/v1/ai/audit?page=1&limit=10',
        headers: {
          authorization: `Bearer ${testUserToken}`,
        },
      });

      expect(res.statusCode).toBe(200);
      const body = JSON.parse(res.body);
      expect(body.success).toBe(true);
      expect(Array.isArray(body.data)).toBe(true);
      expect(body.pagination).toBeDefined();
      expect(body.pagination.page).toBe(1);

      // Verify all returned logs belong strictly to testUserId
      for (const item of body.data) {
        expect(item.userId).toBe(testUserId);
      }
    });
  });
});

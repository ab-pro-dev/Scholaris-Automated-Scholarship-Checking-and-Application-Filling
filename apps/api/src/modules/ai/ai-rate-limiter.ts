import { AIProviderError, AISchemaValidationError, type AIUsage } from '@scholaris/ai';
import { env } from '../../config/env.js';

/**
 * AI Request & Token Rate Limiter
 * Guards against accidental runaway loops and LLM billing spikes.
 * Supports sliding-window request-per-minute limits and daily token quotas per user.
 */

export interface AIQuotaStatus {
  requestsInLastMinute: number;
  maxRequestsPerMinute: number;
  tokensUsedToday: number;
  maxTokensPerDay: number;
  isAllowed: boolean;
  retryAfterSeconds?: number;
}

export class AIRateLimitError extends Error {
  constructor(
    message: string,
    public readonly retryAfterSeconds: number = 60,
    public readonly limitType: 'RPM' | 'DAILY_TOKENS' = 'RPM'
  ) {
    super(message);
    this.name = 'AIRateLimitError';
  }
}

export interface AIRateLimiterConfig {
  maxRequestsPerMinute?: number;
  maxTokensPerDay?: number;
}

export class AIRateLimiter {
  private readonly maxRPM: number;
  private readonly maxDailyTokens: number;

  private readonly counters = new Map<string, {
    timestamps: number[]; used: number; reserved: number; day: number;
  }>();
  private nextCleanup = 0;

  constructor(config: AIRateLimiterConfig = {}) {
    this.maxRPM = config.maxRequestsPerMinute ?? 20;
    this.maxDailyTokens = config.maxTokensPerDay ?? 100_000;
  }

  private current(userId: string, now: number) {
    const day = Math.floor(now / 86_400_000);
    if (now >= this.nextCleanup) {
      for (const [id, entry] of this.counters) {
        if (entry.day !== day && !entry.reserved && !entry.timestamps.some(t => t > now - 60_000)) {
          this.counters.delete(id);
        }
      }
      this.nextCleanup = now + 60_000;
    }
    const entry = this.counters.get(userId) ?? { timestamps: [], used: 0, reserved: 0, day };
    entry.timestamps = entry.timestamps.filter(t => t > now - 60_000);
    if (entry.day !== day) {
      entry.day = day;
      entry.used = 0;
    }
    return entry;
  }

  private available(userId: string, now: number) {
    const entry = this.current(userId, now);
    if (entry.timestamps.length >= this.maxRPM) {
      const retry = Math.ceil(((entry.timestamps[0] ?? now) + 60_000 - now) / 1000);
      throw new AIRateLimitError('AI rate limit exceeded. Please try again later.', retry, 'RPM');
    }
    if (entry.used + entry.reserved >= this.maxDailyTokens) {
      const retry = entry.reserved ? 1 : Math.ceil((86_400_000 - now % 86_400_000) / 1000);
      throw new AIRateLimitError('Daily AI token quota reached. Try again later.', retry, 'DAILY_TOKENS');
    }
    return entry;
  }

  /** Reserve before the first await. A failed attempt still consumes its RPM slot. */
  async run<T extends AIUsage>(userId: string, maxTokens: number | undefined,
    generate: (limit: number) => Promise<T>): Promise<T> {
    if (maxTokens !== undefined && (!Number.isSafeInteger(maxTokens) || maxTokens <= 0)) {
      throw new RangeError('AI output limit must be a positive integer.');
    }
    const now = Date.now();
    const entry = this.available(userId, now);
    const limit = Math.min(maxTokens ?? 4096, this.maxDailyTokens - entry.used - entry.reserved);
    entry.timestamps.push(now);
    entry.reserved += limit;
    this.counters.set(userId, entry);
    let tokens = 0;
    try {
      const result = await generate(limit);
      tokens = result.totalTokens;
      return result;
    } catch (error) {
      if (error instanceof AISchemaValidationError || error instanceof AIProviderError) {
        tokens = error.usage?.totalTokens ?? 0;
      }
      throw error;
    } finally {
      entry.reserved -= limit;
      if (entry.day === Math.floor(now / 86_400_000)) entry.used += tokens;
    }
  }

  async getQuotaStatus(userId: string): Promise<AIQuotaStatus> {
    const now = Date.now();
    const entry = this.current(userId, now);
    let retryAfterSeconds: number | undefined;
    try {
      this.available(userId, now);
    } catch (error) {
      if (!(error instanceof AIRateLimitError)) throw error;
      retryAfterSeconds = error.retryAfterSeconds;
    }
    return {
      requestsInLastMinute: entry.timestamps.length,
      maxRequestsPerMinute: this.maxRPM,
      tokensUsedToday: entry.used,
      maxTokensPerDay: this.maxDailyTokens,
      isAllowed: retryAfterSeconds === undefined,
      retryAfterSeconds,
    };
  }

  reset(): void {
    this.counters.clear();
  }
}

// The API constructs audit services per request; their quota must outlive each instance.
export const sharedAILimiter = new AIRateLimiter({
  maxRequestsPerMinute: env.AI_RATE_LIMIT_PER_MINUTE,
  maxTokensPerDay: env.AI_DAILY_TOKEN_LIMIT,
});

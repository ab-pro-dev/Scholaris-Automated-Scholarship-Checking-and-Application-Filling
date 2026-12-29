import { z } from 'zod';
import { AIProviderType, AITaskType } from '@scholaris/types';

export interface AIServiceConfig {
  geminiApiKey?: string;
  geminiModel?: string;
  openRouterApiKey?: string;
  openRouterModel?: string;
  timeoutMs?: number; // Default: 30000ms
}

export interface PromptMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export interface AIExecutionOptions<T = unknown> {
  taskType: AITaskType;
  prompt: string;
  systemPrompt?: string;
  messages?: PromptMessage[];
  schema?: z.ZodSchema<T>;
  temperature?: number;
  maxTokens?: number;
  userId?: string;
  preferredProvider?: AIProviderType;
  /**
   * @deprecated Masking is always enabled, including history and system prompts.
   */
  anonymize?: boolean;
  /** Only for trusted output destinations; disabled by default. */
  restorePII?: boolean;
  /**
   * Optional custom replacement map for anonymization (e.g. { "Abebe Bikila": "[STUDENT_NAME]" })
   */
  customPIIReplacements?: Record<string, string>;
}

export interface AIUsage {
  /** Provider-reported USD cost, when available. Zero is a valid charge. */
  reportedCost?: number;
  provider: AIProviderType;
  model: string;
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
}

export interface RawAIResponse extends AIUsage {
  rawText: string;
}

export interface AIExecutionResult<T = unknown> extends RawAIResponse {
  data: T;
  taskType: AITaskType;
  latencyMs: number;
  isFallback: boolean;
  costEstimate?: number;
}

export class AIProviderError extends Error {
  constructor(
    public readonly provider: AIProviderType,
    message: string,
    public readonly statusCode?: number,
    public readonly isRetryable: boolean = true,
    public readonly originalError?: unknown,
    public readonly usage?: AIUsage
  ) {
    super(`[${provider}] ${message}`);
    this.name = 'AIProviderError';
  }
}

export class AISchemaValidationError extends Error {
  constructor(message: string, public readonly zodErrors?: unknown, public readonly usage?: AIUsage) {
    super(`AI Output Schema Validation Failed: ${message}`);
    this.name = 'AISchemaValidationError';
  }
}

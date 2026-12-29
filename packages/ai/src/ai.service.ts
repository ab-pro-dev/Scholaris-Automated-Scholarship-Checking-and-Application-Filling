import { z } from 'zod';
import { AIProviderType } from '@scholaris/types';
import { BaseAIProvider } from './providers/base.provider.js';
import { GeminiProvider } from './providers/gemini.provider.js';
import { OpenRouterProvider } from './providers/openrouter.provider.js';
import { createPromptMasker } from './anonymizer.js';
import {
  AIServiceConfig,
  AIExecutionOptions,
  AIExecutionResult,
  AIUsage,
  RawAIResponse,
  AIProviderError,
  AISchemaValidationError,
} from './types.js';

function prepareRequest(options: AIExecutionOptions) {
  const { prompt, systemPrompt, messages, customPIIReplacements, userId: _userId, restorePII, ...rest } = options;
  const masker = createPromptMasker([prompt, systemPrompt ?? '', ...(messages ?? []).map(m => m.content)],
    { customReplacements: customPIIReplacements });
  const request = {
    ...rest,
    prompt: masker.mask(prompt),
    systemPrompt: systemPrompt && masker.mask(systemPrompt),
    messages: messages?.map(({ role, content }) => ({ role, content: masker.mask(content) })),
  };
  return { request, restore: restorePII ? masker.restore : (text: string) => text };
}

export class AIService {
  private primaryProvider: BaseAIProvider;
  private fallbackProvider: BaseAIProvider;

  constructor(
    config: AIServiceConfig = {},
    customPrimary?: BaseAIProvider,
    customFallback?: BaseAIProvider
  ) {
    this.primaryProvider =
      customPrimary ||
      new GeminiProvider(config.geminiApiKey, config.geminiModel);

    this.fallbackProvider =
      customFallback ||
      new OpenRouterProvider(config.openRouterApiKey, config.openRouterModel);
  }

  /**
   * Generates type-safe structured data validated against a Zod schema.
   * Seamlessly handles primary -> fallback provider failover.
   */
  async generateStructuredOutput<T>(
    options: AIExecutionOptions<T>
  ): Promise<AIExecutionResult<T>> {
    if (!options.schema) {
      throw new Error('generateStructuredOutput requires a valid Zod schema in options.schema');
    }

    const { request, restore } = prepareRequest(options);
    request.systemPrompt = `${request.systemPrompt || ''}\nIMPORTANT: You must respond ONLY with a raw valid JSON object matching the requested schema. Do not enclose in markdown blocks.`.trim();

    const startTime = Date.now();
    const { rawResponse, isFallback } = await this.executeWithFailover(request);
    const latencyMs = Date.now() - startTime;

    const processedRawText = rawResponse.rawText;

    // Parse and validate against Zod schema
    const { provider, model, promptTokens, completionTokens, totalTokens } = rawResponse;
    const parsedData = this.parseAndValidateSchema(processedRawText, options.schema, {
      provider, model, promptTokens, completionTokens, totalTokens, reportedCost: rawResponse.reportedCost,
    }, restore);

    return {
      data: parsedData,
      reportedCost: rawResponse.reportedCost,
      rawText: options.restorePII ? JSON.stringify(parsedData) : processedRawText,
      provider: rawResponse.provider,
      model: rawResponse.model,
      taskType: options.taskType,
      latencyMs,
      promptTokens: rawResponse.promptTokens,
      completionTokens: rawResponse.completionTokens,
      totalTokens: rawResponse.totalTokens,
      isFallback,
    };
  }

  /**
   * Generates free-form plain text responses with failover support.
   */
  async generateText(
    options: AIExecutionOptions
  ): Promise<AIExecutionResult<string>> {
    const { request, restore } = prepareRequest(options);

    const startTime = Date.now();
    const { rawResponse, isFallback } = await this.executeWithFailover(request);
    const latencyMs = Date.now() - startTime;

    const processedRawText = restore(rawResponse.rawText);

    return {
      data: processedRawText,
      reportedCost: rawResponse.reportedCost,
      rawText: processedRawText,
      provider: rawResponse.provider,
      model: rawResponse.model,
      taskType: options.taskType,
      latencyMs,
      promptTokens: rawResponse.promptTokens,
      completionTokens: rawResponse.completionTokens,
      totalTokens: rawResponse.totalTokens,
      isFallback,
    };
  }

  /**
   * Internal failover executor: Tries primary provider, falls back to secondary on failure.
   */
  private async executeWithFailover(
    options: AIExecutionOptions
  ): Promise<{ rawResponse: RawAIResponse; isFallback: boolean }> {
    const primary =
      options.preferredProvider === 'OPENROUTER'
        ? this.fallbackProvider
        : this.primaryProvider;

    const fallback =
      options.preferredProvider === 'OPENROUTER'
        ? this.primaryProvider
        : this.fallbackProvider;

    // Attempt Primary Provider
    if (primary.isAvailable()) {
      try {
        const rawResponse = await primary.generate(options);
        return { rawResponse, isFallback: false };
      } catch (err) {
        if (!fallback.isAvailable()) {
          const failure = err instanceof AIProviderError ? err : undefined;
          throw new AIProviderError(primary.name, 'Primary AI provider failed; no fallback configured.',
            failure?.statusCode, false, undefined, failure?.usage);
        }
        console.warn(`Primary AI provider [${primary.name}] failed. Trying [${fallback.name}].`);
      }
    } else {
      console.warn(
        `Primary AI provider [${primary.name}] is not configured. Falling back to [${fallback.name}].`
      );
    }

    // Attempt Fallback Provider
    if (fallback.isAvailable()) {
      try {
        const rawResponse = await fallback.generate(options);
        return { rawResponse, isFallback: true };
      } catch (err) {
        const failure = err instanceof AIProviderError ? err : undefined;
        throw new AIProviderError(
          fallback.name,
          'Fallback AI provider failed.',
          failure?.statusCode,
          false,
          undefined,
          failure?.usage
        );
      }
    }

    throw new AIProviderError(
      primary.name,
      'No AI providers are available or configured with valid API keys.',
      503,
      false
    );
  }

  /**
   * Cleans potential markdown fencing and parses JSON against the given Zod schema.
   */
  private parseAndValidateSchema<T>(rawText: string, schema: z.ZodSchema<T>, usage: AIUsage,
    restore: (value: string) => string): T {
    let cleanJson = rawText.trim();

    // Strip markdown JSON fencing if present
    if (cleanJson.startsWith('```json')) {
      cleanJson = cleanJson.replace(/^```json\s*/i, '').replace(/\s*```$/, '');
    } else if (cleanJson.startsWith('```')) {
      cleanJson = cleanJson.replace(/^```\s*/, '').replace(/\s*```$/, '');
    }

    cleanJson = cleanJson.trim();

    let parsed: unknown;
    try {
      parsed = JSON.parse(cleanJson, (_, value) => typeof value === 'string' ? restore(value) : value);
    } catch {
      throw new AISchemaValidationError('Response could not be parsed as JSON.', undefined, usage);
    }

    const validation = schema.safeParse(parsed);
    if (!validation.success) {
      throw new AISchemaValidationError('Response did not match the expected schema.', undefined, usage);
    }

    return validation.data;
  }
}

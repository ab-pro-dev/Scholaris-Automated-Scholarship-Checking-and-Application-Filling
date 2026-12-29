import { AIProviderType } from '@scholaris/types';
import { AIExecutionOptions, AIUsage, RawAIResponse } from '../types.js';

export abstract class BaseAIProvider {
  abstract readonly name: AIProviderType;
  abstract readonly defaultModel: string;

  abstract isAvailable(): boolean;

  protected responseUsage(configured: string, reported: unknown, input?: number, output?: number, total?: number): AIUsage {
    // Provider responses are external input. The audit model column holds 100 characters.
    const model = typeof reported === 'string' && /^[a-zA-Z0-9._:/@-]{1,100}$/.test(reported)
      ? reported : configured;
    const count = (n = 0) => Number.isSafeInteger(n) && n >= 0 && n <= 2_147_483_647 ? n : 0;
    const promptTokens = count(input);
    const completionTokens = count(output);
    return {
      provider: this.name, model, promptTokens, completionTokens,
      totalTokens: Math.max(count(total), promptTokens + completionTokens),
    };
  }

  abstract generate(options: AIExecutionOptions): Promise<RawAIResponse>;
}

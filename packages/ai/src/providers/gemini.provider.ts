import { GoogleGenerativeAI } from '@google/generative-ai';
import { AIProviderType } from '@scholaris/types';
import { BaseAIProvider } from './base.provider.js';
import { AIExecutionOptions, RawAIResponse, AIProviderError } from '../types.js';

export class GeminiProvider extends BaseAIProvider {
  readonly name: AIProviderType = 'GEMINI';
  readonly defaultModel = 'gemini-3.5-flash-lite';

  private genAI: GoogleGenerativeAI | null = null;
  private readonly modelName: string;

  constructor(apiKey?: string, modelName?: string) {
    super();
    this.modelName = modelName || this.defaultModel;
    if (apiKey) {
      this.genAI = new GoogleGenerativeAI(apiKey);
    }
  }

  isAvailable(): boolean {
    return !!this.genAI;
  }

  async generate(options: AIExecutionOptions): Promise<RawAIResponse> {
    if (!this.genAI) {
      throw new AIProviderError(
        'GEMINI',
        'Google Gemini API key not configured',
        401,
        false
      );
    }

    try {
      const model = this.genAI.getGenerativeModel({
        model: this.modelName,
        systemInstruction: options.systemPrompt,
        generationConfig: {
          temperature: options.temperature ?? 0.2,
          maxOutputTokens: options.maxTokens ?? 4096,
          responseMimeType: options.schema ? 'application/json' : undefined,
        },
      });

      const contents = options.messages
        ? options.messages.map((m) => ({
            role: m.role === 'assistant' ? 'model' : 'user',
            parts: [{ text: m.content }],
          }))
        : [{ role: 'user', parts: [{ text: options.prompt }] }];

      const response = await model.generateContent({ contents });
      const metadata = response.response.usageMetadata;
      const usage = this.responseUsage(this.modelName,
        'modelVersion' in response.response ? response.response.modelVersion : undefined,
        metadata?.promptTokenCount, metadata?.candidatesTokenCount, metadata?.totalTokenCount);
      // Gemini includes thinking tokens in the total but not the visible candidates.
      if (metadata?.promptTokenCount !== undefined) {
        usage.completionTokens = usage.totalTokens - usage.promptTokens;
      }
      try {
        return { rawText: response.response.text(), ...usage };
      } catch {
        throw new AIProviderError('GEMINI', 'Gemini returned no usable text.', 500, false, undefined, usage);
      }
    } catch (err) {
      if (err instanceof AIProviderError) throw err;
      const details = err && typeof err === 'object' ? err : {};
      const statusCode = 'status' in details && typeof details.status === 'number' ? details.status
        : 'statusCode' in details && typeof details.statusCode === 'number' ? details.statusCode
        : err instanceof Error && err.message.includes('429') ? 429 : 500;
      const isRetryable = statusCode === 429 || statusCode >= 500;

      throw new AIProviderError(
        'GEMINI',
        'Gemini content generation failed',
        statusCode,
        isRetryable
      );
    }
  }
}

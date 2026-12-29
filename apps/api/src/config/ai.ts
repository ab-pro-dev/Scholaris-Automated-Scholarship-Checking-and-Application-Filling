import { AIService } from '@scholaris/ai';
import { env } from './env.js';

// Share only stateless provider configuration. Auditing and student data stay request-scoped.
export const aiService = new AIService({
  geminiApiKey: env.GEMINI_API_KEY,
  geminiModel: env.GEMINI_MODEL,
  openRouterApiKey: env.OPENROUTER_API_KEY,
  openRouterModel: env.OPENROUTER_MODEL,
});

export const hasAIProvider = Boolean(env.GEMINI_API_KEY || env.OPENROUTER_API_KEY);

import { z } from 'zod';
import dotenv from 'dotenv';

// Keep developer credentials out of tests and production. Explicit environment
// variables win over apps/api/.env, including an empty key to disable a provider.
if (!process.env.NODE_ENV || process.env.NODE_ENV === 'development') {
  dotenv.config({ path: new URL('../../.env', import.meta.url) });
}

function workspaceAISettings() {
  if (process.env.NODE_ENV && process.env.NODE_ENV !== 'development') return {};
  const { parsed = {} } = dotenv.config({
    path: new URL('../../../../.env', import.meta.url),
    processEnv: {},
  });
  return {
    GEMINI_API_KEY: parsed.GEMINI_API_KEY,
    GEMINI_MODEL: parsed.GEMINI_MODEL,
    OPENROUTER_API_KEY: parsed.OPENROUTER_API_KEY,
    OPENROUTER_MODEL: parsed.OPENROUTER_MODEL,
  };
}

const envSchema = z.object({
  PORT: z.coerce.number().default(3001),
  HOST: z.string().default('0.0.0.0'),
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  DATABASE_URL: z.string().default('postgresql://scholaris:scholaris@localhost:5432/scholaris?schema=public'),
  REDIS_URL: z.string().default('redis://localhost:6379'),
  JWT_SECRET: z.string().default('scholaris-dev-jwt-secret-key-32-bytes-secure!!'),
  JWT_REFRESH_SECRET: z.string().default('scholaris-dev-refresh-secret-key-32-bytes!!'),
  GOOGLE_CLIENT_ID: z.string().optional(),
  TURNSTILE_SECRET_KEY: z.string().optional(),
  CORS_ORIGIN: z.string().default('http://localhost:3000'),
  AUTH_SESSION_MODE: z.enum(['legacy', 'cookie']).default('legacy'),
  S3_ENDPOINT: z.string().default('http://localhost:9000'),
  S3_BUCKET: z.string().default('scholaris-documents'),
  S3_ACCESS_KEY: z.string().default('minioadmin'),
  S3_SECRET_KEY: z.string().default('minioadmin'),
  S3_REGION: z.string().default('us-east-1'),
  S3_FORCE_PATH_STYLE: z.preprocess((val) => val === 'true' || val === true || val === undefined, z.boolean()).default(true),
  // AI Service Configuration
  GEMINI_API_KEY: z.string().trim().optional(),
  GEMINI_MODEL: z.string().trim().optional(),
  OPENROUTER_API_KEY: z.string().trim().optional(),
  OPENROUTER_MODEL: z.string().trim().optional(),
  AI_RATE_LIMIT_PER_MINUTE: z.coerce.number().int().nonnegative().default(20),
  AI_DAILY_TOKEN_LIMIT: z.coerce.number().int().nonnegative().default(100000),
});

export const env = envSchema.parse({ ...workspaceAISettings(), ...process.env });

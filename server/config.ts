import path from 'node:path';
import dotenv from 'dotenv';
import { modelOr, type Model, type BudgetConfig } from './ai/budget';
import type { TtsConfig } from './tts/service';

export interface AiConfig {
  apiKey?: string;
  vision: Model;
  deep: Model;
  recap: Model;
  timeoutMs: number;
  budget: BudgetConfig;
}

const integer = (value: string | undefined, fallback: number, min: number, max: number) => {
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed >= min && parsed <= max ? parsed : fallback;
};

export function loadEnvironment(cwd = process.cwd()): void {
  dotenv.config({
    path: [path.join(cwd, '.env.local'), path.join(cwd, '.env')],
    override: false,
    quiet: true,
  });
}

export function readServerConfig(env: NodeJS.ProcessEnv = process.env) {
  const apiKey = env.OPENAI_API_KEY?.trim();
  const unsplashAccessKey = env.UNSPLASH_ACCESS_KEY?.trim();
  const budget = Number(env.OPENAI_MONTHLY_BUDGET_USD ?? 90);
  if (!Number.isFinite(budget) || budget < 0 || budget > 100000) throw new Error('Invalid OpenAI budget');
  const ai: AiConfig = {
    apiKey,
    vision: modelOr(env.OPENAI_VISION_MODEL, 'gpt-6.1-terra'),
    deep: modelOr(env.OPENAI_DEEP_MODEL, 'gpt-6.2-sol'),
    recap: modelOr(env.OPENAI_RECAP_MODEL, 'gpt-6-luna'),
    timeoutMs: integer(env.AI_TIMEOUT_MS, 90000, 1000, 120000),
    budget: {
      usd: budget,
      resetDay: integer(env.OPENAI_RESET_DAY_UTC, 2, 1, 28),
      directory: env.OPENAI_USAGE_DIR || '.usage',
    },
  };
  // A legacy provider key alone never opts an installation into cloud narration.
  const region = env.AZURE_SPEECH_REGION?.trim().toLowerCase();
  const tts: TtsConfig = {
    mimoKey: env.MIMO_TTS_ENABLED === 'true' ? env.MIMO_API_KEY?.trim() : undefined,
    azure: env.AZURE_SPEECH_F0_ENABLED === 'true' && env.AZURE_SPEECH_KEY?.trim() && region && /^[a-z0-9]{2,40}$/.test(region)
      ? { key: env.AZURE_SPEECH_KEY.trim(), region } : undefined,
    timeoutMs: integer(env.TTS_TIMEOUT_MS, 45000, 1000, 120000),
  };
  return {
    port: integer(env.PORT, 3000, 1, 65535),
    host: env.HOST || (env.NODE_ENV === 'production' ? '0.0.0.0' : '127.0.0.1'),
    nodeEnv: env.NODE_ENV || 'development',
    trustProxyHops: integer(env.TRUST_PROXY_HOPS, 0, 0, 10),
    rateLimits: {
      apiPerMinute: integer(env.API_RATE_LIMIT_PER_MINUTE, 120, 1, 10000),
      aiPerDay: integer(env.AI_RATE_LIMIT_PER_DAY, 30, 1, 10000),
      ttsPerDay: integer(env.TTS_RATE_LIMIT_PER_DAY, 100, 1, 100000),
    },
    ai, tts,
    unsplashAccessKey,
    geocoderProxy: env.NOMINATIM_PROXY?.trim() || undefined,
    ipLocationUrl: env.IP_LOCATION_URL,
    capabilities: {
      vision: Boolean(apiKey), text: Boolean(apiKey),
      tts: Boolean(tts.mimoKey || tts.azure),
      mimo: Boolean(tts.mimoKey), azure: Boolean(tts.azure),
      background: Boolean(unsplashAccessKey),
      ipLocation: Boolean(env.IP_LOCATION_URL),
    },
  };
}

export type ServerConfig = ReturnType<typeof readServerConfig>;

export function loadServerConfig(cwd = process.cwd()): ServerConfig {
  loadEnvironment(cwd);
  return readServerConfig(process.env);
}

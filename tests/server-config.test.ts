import { describe, expect, test } from 'vitest';
import { readServerConfig } from '../server/config';

describe('server config', () => {
  test('ignores retired providers, binds locally and keeps cloud voices opt-in', () => {
    const config = readServerConfig({
      PORT: '4312', VISION_PROVIDER: 'gemini', TEXT_PROVIDER: 'deepseek',
      GEMINI_API_KEY: 'old', DEEPSEEK_API_KEY: 'old', QWEN_API_KEY: 'old', MIMO_API_KEY: 'old',
      AZURE_SPEECH_KEY: 'key', AZURE_SPEECH_REGION: 'eastus',
    });
    expect(config).toMatchObject({ port: 4312, host: '127.0.0.1',
      capabilities: { vision: false, text: false, tts: false, mimo: false, azure: false } });
    expect(config.ai.budget).toMatchObject({ usd: 90, resetDay: 2 });
  });
  test('allows independent model and voice choices', () => {
    const config = readServerConfig({
      OPENAI_API_KEY: '  key ', OPENAI_VISION_MODEL: 'gpt-6.2-sol', OPENAI_MONTHLY_BUDGET_USD: '85',
      MIMO_TTS_ENABLED: 'true', MIMO_API_KEY: 'mimo', AZURE_SPEECH_F0_ENABLED: 'true',
      AZURE_SPEECH_KEY: 'azure', AZURE_SPEECH_REGION: 'EastUS', NODE_ENV: 'production',
    });
    expect(config.ai).toMatchObject({ apiKey: 'key', vision: 'gpt-6.2-sol', budget: { usd: 85 } });
    expect(config.capabilities).toMatchObject({ vision: true, text: true, tts: true, mimo: true, azure: true });
    expect(config.tts.azure?.region).toBe('eastus');
    expect(config.host).toBe('0.0.0.0');
  });
  test('rejects unknown prices, invalid budgets and malformed regions', () => {
    expect(() => readServerConfig({ OPENAI_DEEP_MODEL: 'unknown' })).toThrow('Unknown model');
    expect(() => readServerConfig({ OPENAI_MONTHLY_BUDGET_USD: '-1' })).toThrow('budget');
    expect(readServerConfig({ AZURE_SPEECH_F0_ENABLED: 'true', AZURE_SPEECH_REGION: 'bad.invalid/', AZURE_SPEECH_KEY: 'key' }).capabilities.azure).toBe(false);
  });
  test('reads proxy and rate limits from the environment', () => {
    const config = readServerConfig({ TRUST_PROXY_HOPS: '1', API_RATE_LIMIT_PER_MINUTE: '110',
      AI_RATE_LIMIT_PER_DAY: '26', TTS_RATE_LIMIT_PER_DAY: '56' });
    expect(config.trustProxyHops).toBe(1);
    expect(config.rateLimits).toEqual({ apiPerMinute: 110, aiPerDay: 26, ttsPerDay: 56 });
  });
});

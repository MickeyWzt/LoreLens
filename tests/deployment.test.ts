import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, test } from 'vitest';

describe('Render deployment blueprint', () => {
  test('builds the full-stack app and keeps provider keys secret', () => {
    const blueprint = fs.readFileSync(path.join(process.cwd(), 'render.yaml'), 'utf8');

    expect(blueprint).toContain('buildCommand: npm ci --include=dev && npm run build');
    expect(blueprint).toContain('startCommand: npm start');
    expect(blueprint).toContain('healthCheckPath: /api/health');
    expect(blueprint).toContain('TRUST_PROXY_HOPS');
    expect(blueprint).toMatch(/key: AI_TIMEOUT_MS\s+value: 90000/);
    expect(blueprint).toMatch(/key: OPENAI_MONTHLY_BUDGET_USD\s+value: 90\b/);
    expect(blueprint).toMatch(/key: OPENAI_VISION_MODEL\s+value: gpt-6\.1-terra/);
    expect(blueprint).toMatch(/key: OPENAI_DEEP_MODEL\s+value: gpt-6\.2-sol/);
    expect(blueprint).toMatch(/key: OPENAI_RECAP_MODEL\s+value: gpt-6-luna/);
    expect(blueprint).toMatch(/key: MIMO_TTS_ENABLED\s+value: "true"/);
    for (const key of ['OPENAI_API_KEY', 'MIMO_API_KEY', 'AZURE_SPEECH_KEY', 'UNSPLASH_ACCESS_KEY']) {
      expect(blueprint).toMatch(new RegExp(`key: ${key}\\s+sync: false`));
    }
    expect(blueprint).not.toMatch(/sk-[A-Za-z0-9._-]{20,}/);
  });
});

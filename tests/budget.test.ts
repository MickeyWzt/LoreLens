import { mkdtempSync, readFileSync, unlinkSync, rmdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, test } from 'vitest';
import { createBudget, cycleKey } from '../server/ai/budget';

describe('local usage estimates', () => {
  const model = 'gpt-6.1-terra';
  const config = { usd: 0.001, resetDay: 2 };
  test('rolls over in UTC across year boundaries', () => {
    expect(cycleKey(new Date('2027-01-01T23:59:59Z'), 2)).toBe('2026-12-02');
    expect(cycleKey(new Date('2027-01-02T00:00:00Z'), 2)).toBe('2027-01-02');
  });
  test('reserves all in-flight costs before awaiting and settles once', () => {
    const reserve = createBudget(config);
    const settle = reserve(model, 500, 100);
    expect(() => reserve(model, 1, 0)).toThrow('BUDGET_EXHAUSTED');
    settle({ input_tokens: 100, output_tokens: 20 });
    settle({ input_tokens: 0, output_tokens: 0 });
    reserve(model, 300, 100);
    expect(() => reserve(model, 1, 0)).toThrow('BUDGET_EXHAUSTED');
  });
  test('keeps unknown usage and settles against the original billing period', () => {
    let now = new Date('2026-12-13T00:00:00Z');
    const reserve = createBudget(config, () => now);
    reserve(model, 500, 0)(null);
    const old = reserve(model, 500, 0);
    expect(() => reserve(model, 1, 0)).toThrow();
    now = new Date('2027-01-02T00:00:00Z');
    old({ input_tokens: 5, output_tokens: 0 });
    reserve('gpt-6-luna', 5000, 1000);
    expect(() => reserve(model, 1, 0)).toThrow();
  });
  test('persists only aggregate costs and applies them after restart', () => {
    const directory = mkdtempSync(join(tmpdir(), 'lorelens-usage-'));
    const file = join(directory, '2026-12-02.json');
    const boot = () => createBudget({ ...config, directory }, () => new Date('2026-12-05T00:00:00Z'));
    try {
      boot()('gpt-6.2-sol', 300, 40)({ input_tokens: 200, output_tokens: 20 });
      expect(JSON.parse(readFileSync(file, 'utf8'))).toEqual({ spent: 600 });
      expect(() => boot()(model, 410, 0)).toThrow('BUDGET_EXHAUSTED');
    } finally {
      unlinkSync(file);
      rmdirSync(directory);
    }
  });
});

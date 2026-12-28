import fs from 'node:fs';
import path from 'node:path';
import { z } from 'zod';

// USD per million standard, short-context tokens. Keep usage in integer microdollars.
// Disregard cache discounts. Unknown models require an explicit price before use.
const prices = {
  'gpt-6-luna': [0.10, 0.50],
  'gpt-6.1-terra': [1, 5],
  'gpt-6.2-sol': [2, 10],
} as const;
export type Model = keyof typeof prices;
export function modelOr(name: string | undefined, fallback: Model): Model {
  if (!name?.trim()) return fallback;
  if (!Object.hasOwn(prices, name.trim())) throw new Error('Unknown model. Check the OpenAI rate table.');
  return name.trim() as Model;
}

export type BudgetConfig = { usd: number; resetDay: number; directory?: string };
const usageSchema = z.object({
  input_tokens: z.number().int().nonnegative(),
  output_tokens: z.number().int().nonnegative(),
});
const ledgerSchema = z.object({ spent: z.number().int().nonnegative() });

export function cycleKey(date: Date, resetDay: number) {
  const month = date.getUTCMonth() - (date.getUTCDate() < resetDay ? 1 : 0);
  return new Date(Date.UTC(date.getUTCFullYear(), month, resetDay)).toISOString().slice(0, 10);
}

export const aiError = (status: number, code: string) => Object.assign(new Error(code), { status, code });

// Single-process admission control. A process crash leaves the reservation in place.
// Every reservation is recorded before the first await, including concurrent scans.
export function createBudget(config: BudgetConfig, now = () => new Date()) {
  const totals = new Map<string, number>();
  const adjust = (cycle: string, delta: number, checkLimit = false) => {
    const file = config.directory && path.join(config.directory, cycle + '.json');
    let spent = totals.get(cycle);
    if (spent === undefined) {
      spent = file && fs.existsSync(file)
        ? ledgerSchema.parse(JSON.parse(fs.readFileSync(file, 'utf8'))).spent : 0;
    }
    const next = spent + delta;
    if (checkLimit && next > Math.floor(config.usd * 1e6)) throw aiError(429, 'BUDGET_EXHAUSTED');
    if (file) {
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file + '.tmp', JSON.stringify({ spent: next }), { mode: 0o600 });
      fs.renameSync(file + '.tmp', file);
    }
    totals.set(cycle, next);
  };
  return (model: Model, estimatedInputs: number, maxOutputs: number) => {
    const cycle = cycleKey(now(), config.resetDay);
    const [input, output] = prices[model];
    const reservation = Math.ceil(estimatedInputs * input + maxOutputs * output);
    adjust(cycle, reservation, true);
    let settled = false;
    return (usage: unknown) => {
      if (settled) return;
      settled = true;
      // Explicit HTTP rejections have no generated tokens. Keep the reservation if usage
      // is unavailable (disconnect, timeout or invalid success envelope).
      const parsed = usageSchema.safeParse(usage);
      if (!parsed.success) return;
      const actual = Math.ceil(parsed.data.input_tokens * input + parsed.data.output_tokens * output);
      adjust(cycle, actual - reservation);
    };
  };
}

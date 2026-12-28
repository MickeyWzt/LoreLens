import { describe, expect, test } from 'vitest';

async function loadProviderErrors() {
  return import('../server/ai/errors').catch(() => null);
}

describe('provider error display', () => {
  test.each([408, 429, 500, 502, 503, 504])('allows a user retry for HTTP %s', async (status) => {
    const errors = await loadProviderErrors();
    expect(errors).not.toBeNull();
    if (!errors) return;
    expect(errors.isRetryableProviderError({ status })).toBe(true);
  });

  test.each(['AI_NOT_CONFIGURED', 'CREDIT_EXHAUSTED', 'BUDGET_EXHAUSTED', 'MODEL_REFUSAL'])('no automatic retry for %s', async code => {
    expect((await loadProviderErrors())?.isRetryableProviderError({ status: 429, code })).toBe(false);
  });

  test.each([400, 401, 403, 404, 422])('does not encourage retries for HTTP %s', async (status) => {
    const errors = await loadProviderErrors();
    expect(errors).not.toBeNull();
    if (!errors) return;
    expect(errors.isRetryableProviderError({ status })).toBe(false);
  });
});

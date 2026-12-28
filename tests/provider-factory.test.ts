import { describe, expect, test, vi } from 'vitest';
import { readServerConfig } from '../server/config';
import { createAiService } from '../server/ai/providers';
import { appLanguageSchema, type AppLanguage } from '../domain/model';

const photo = { language: 'zh', base64Image: 'data:image/jpeg;base64,YQ==' } as const;
const gps = { source: 'gps', approximate: false, lat: 39.88, lng: 116.41, capturedAt: 1 } as const;
const reading = {
  title: '祈年殿', essence: '匾额', mirrorInsight: '春联写五谷丰登，蓝匾写祈年。', philosophy: '祭祀', quickAction: '看檐角',
  clues: [{ label: '匾额', detail: '蓝底金字', x: 48, y: 38 }], certainty: 'identified', caveat: '', locationMatches: true,
};
const result = (data: unknown) => ({
  status: 'completed',
  output: [{ type: 'reasoning' }, { type: 'message', content: [{ type: 'output_text', text: JSON.stringify(data) }] }],
  usage: { input_tokens: 1024, output_tokens: 200 },
});
function fixture(payload: unknown = result(reading), status = 200) {
  const config = readServerConfig({ OPENAI_API_KEY: 'test-fixture' }).ai;
  config.budget.directory = undefined;
  const upstream = vi.fn(async (_url: string | URL | Request, _init?: RequestInit) => Response.json(payload, { status }));
  const ai = createAiService(config, upstream);
  const body = () => JSON.parse(String(upstream.mock.calls[0][1]?.body));
  return { ai, upstream, body };
}

describe('OpenAI Responses adapter', () => {
  const cues: Record<AppLanguage, string> = {
    zh: '春联', en: 'harvest supper', ja: '絵馬', ko: '설날', es: 'vendimia', fr: 'carte de vœux',
    de: 'Erntekrone', it: 'Capodanno', pt: 'azulejos', ru: 'наличник', ar: 'سوق',
  };
  test.each(appLanguageSchema.options)('selects a cultural reference for %s without changing photo evidence', async language => {
    const { ai, upstream, body } = fixture();
    await ai.decipher({ ...photo, language, location: { ...gps, label: 'User-supplied location' } });
    const payload = body();
    expect(payload.instructions).toContain('cross-cultural analogy');
    expect(payload.instructions).toContain('Never assume the reader');
    expect(payload.instructions).toContain('what is visible');
    expect(payload.instructions).not.toContain('User-supplied location');
    for (const [locale, cue] of Object.entries(cues)) {
      expect(payload.instructions.includes(cue)).toBe(language === locale);
    }
    expect(JSON.parse(payload.input[0].content[0].text).photoLocation).toMatchObject(gps);
    expect(upstream).toHaveBeenCalledOnce();
  });

  test.each([
    ['standard', 'gpt-6.1-terra', 2200],
    ['deep', 'gpt-6.2-sol', 3800],
  ] as const)('%s uses the selected vision model and a strict non-stored request', async (mode, model, limit) => {
    const { ai, upstream, body } = fixture();
    const data = await ai.decipher({ ...photo, mode, location: gps, locationLabel: 'untrusted label' });
    expect(data).toMatchObject({ title: reading.title, clues: reading.clues, mapUri: 'https://www.google.com/maps/search/?api=1&query=39.88,116.41' });
    expect(data).not.toHaveProperty('locationMatches');
    expect(upstream).toHaveBeenCalledExactlyOnceWith('https://api.openai.com/v1/responses', expect.objectContaining({
      method: 'POST', redirect: 'error', headers: expect.objectContaining({ Authorization: 'Bearer test-fixture' }),
      signal: expect.any(AbortSignal),
    }));
    const request = body();
    expect(request).toMatchObject({ model, store: false, max_output_tokens: limit, reasoning: { effort: mode === 'deep' ? 'medium' : 'low' } });
    expect(request.instructions).toContain('Simplified Chinese');
    expect(request.instructions).toContain('春联');
    expect(request.instructions).not.toContain('untrusted label');
    expect(request.input[0].content[1]).toEqual({ type: 'input_image', detail: 'high', image_url: photo.base64Image });
    const { format } = request.text;
    expect(format).toMatchObject({ strict: true, type: 'json_schema', name: 'photo_guide', schema: { additionalProperties: false } });
    expect(format.schema.required.sort()).toEqual(Object.keys(reading).sort());
    expect(format.schema.properties.clues.items.additionalProperties).toBe(false);
    expect(format.schema.properties).not.toHaveProperty('mapUri');
    expect(JSON.stringify(request)).not.toContain('test-fixture');
  });

  test.each([
    undefined, { ...gps, source: 'ip' }, { ...gps, source: 'cache' }, { ...gps, approximate: true },
    { ...gps, accuracy: 501 }, { ...gps, lat: undefined },
  ] as const)('requires accurate GPS or EXIF for a map link (%j)', async location => {
    const { ai } = fixture();
    expect((await ai.decipher({ ...photo, location })).mapUri).toBeUndefined();
  });

  test.each([{ locationMatches: false }, { certainty: 'tentative' }, { certainty: 'unclear' }])(
    'withholds map link on incomplete or conflicting evidence %j', async fields => {
      const { ai } = fixture(result({ ...reading, ...fields }));
      expect((await ai.decipher({ ...photo, location: gps })).mapUri).toBeUndefined();
    },
  );

  test('sends a compact text-only journal without identifiers, image, coordinates or invented scores', async () => {
    const journal = { journal: 'An inscription', archetype: 'Blue', philosophicalTake: 'Look up?', tags: ['architecture'] };
    const { ai, body } = fixture(result(journal));
    const record = { ...reading, certainty: 'tentative' as const, location: gps, thumbnail: photo.base64Image, id: 'user-data' };
    expect(await ai.recap({ records: [record], language: 'en' })).toEqual(journal);
    const request = body();
    expect(request.model).toBe('gpt-6-luna');
    expect(request.text.format.schema.required.sort()).toEqual(Object.keys(journal).sort());
    expect(request.input[0].content).toHaveLength(1);
    expect(JSON.parse(request.input[0].content[0].text)).toEqual({
      observations: [{ title: '祈年殿', certainty: 'tentative', observation: '匾额', analogy: reading.mirrorInsight }],
    });
    expect(request.instructions).toContain('never evidence of places visited');
  });

  test.each([
    [429, 'insufficient_quota', 'CREDIT_EXHAUSTED'], [429, 'rate_limit_exceeded', 'RATE_LIMITED'],
    [400, 'invalid_image_format', 'INVALID_IMAGE'], [401, 'invalid_api_key', 'AI_NOT_CONFIGURED'],
    [404, 'model_not_found', 'AI_NOT_CONFIGURED'], [500, '', 'UPSTREAM_UNAVAILABLE'],
  ] as const)('sanitizes HTTP %i %s without a second request', async (status, code, expected) => {
    const { ai, upstream } = fixture({ error: { code, message: 'private diagnostics' } }, status);
    await expect(ai.decipher(photo)).rejects.toMatchObject({ code: expected, message: expected });
    expect(upstream).toHaveBeenCalledOnce();
  });

  test.each([
    [{ status: 'incomplete', output: [] }, 'INCOMPLETE_RESPONSE'],
    [{ status: 'completed', output: [] }, 'INVALID_PROVIDER_RESPONSE'],
    [{ status: 'completed', output: [{ type: 'message', content: [{ type: 'refusal' }] }] }, 'MODEL_REFUSAL'],
  ] as const)('rejects unusable output', async (payload, code) => {
    const { ai } = fixture(payload);
    await expect(ai.decipher(photo)).rejects.toMatchObject({ code });
  });

  test.each([{ clues: [{ ...reading.clues[0], x: 101 }] }, { mapUri: 'https://example.com' }, { certainty: 'sure' }])(
    'rejects a schema violation %j', async fields => {
      const { ai } = fixture(result({ ...reading, ...fields }));
      await expect(ai.decipher(photo)).rejects.toMatchObject({ name: 'ZodError' });
    },
  );

  test('fails before the network on missing key, disabled budget or cancellation', async () => {
    const { ai, upstream } = fixture();
    await expect(ai.decipher(photo, AbortSignal.abort())).rejects.toHaveProperty('name', 'AbortError');
    await expect(createAiService(readServerConfig({}).ai, upstream).decipher(photo)).rejects.toMatchObject({ code: 'AI_NOT_CONFIGURED' });
    const config = readServerConfig({ OPENAI_API_KEY: 'test', OPENAI_MONTHLY_BUDGET_USD: '0' }).ai;
    config.budget.directory = undefined;
    await expect(createAiService(config, upstream).decipher(photo)).rejects.toMatchObject({ code: 'BUDGET_EXHAUSTED' });
    expect(upstream).not.toHaveBeenCalled();
  });
});

import { describe, expect, test, vi } from 'vitest';
import { createTtsService } from '../server/tts/service';
import { cloudVoices } from '../domain/voices';
import { appLanguageSchema } from '../domain/model';

const wav = Buffer.alloc(80);
wav.write('RIFF');
wav.write('WAVE', 8);
const mimo = { mimoKey: 'fixture', timeoutMs: 5000 };
const azure = { azure: { key: 'azure', region: 'eastus' }, timeoutMs: 5000 };
const jsonAudio = (data: string) => Response.json({ choices: [{ message: { audio: { data } } }] });
const stub = (response: Response) => vi.fn(async (_url: string | URL | Request, _init?: RequestInit) => response);

describe('voice synthesis', () => {
  test.each([['zh', undefined, '茉莉'], ['zh', 'mimo:白桦', '白桦'], ['en', undefined, 'Mia']] as const)(
    'requests MiMo %s %s for just the narration', async (lang, voice, expected) => {
      const upstream = stub(jsonAudio(wav.toString('base64')));
      const audio = await createTtsService(mimo, upstream).synthesize('test', lang, voice);
      expect(audio).toEqual({ audio: wav, contentType: 'audio/wav' });
      const [url, init] = upstream.mock.calls[0];
      expect(url).toBe('https://api.xiaomimimo.com/v1/chat/completions');
      expect(init).toMatchObject({ method: 'POST', redirect: 'error', headers: { 'api-key': 'fixture' } });
      expect(JSON.parse(String(init?.body))).toMatchObject({
        model: 'mimo-v2.5-tts', stream: false, audio: { format: 'wav', voice: expected },
        messages: [{ role: 'user', content: expect.any(String) }, { role: 'assistant', content: 'test' }],
      });
    },
  );

  test.each(appLanguageSchema.options)('has two opt-in Azure voices for %s and escapes SSML', async language => {
    const voices = cloudVoices(language, { azure: true });
    expect(voices).toHaveLength(2);
    const upstream = stub(new Response(new Uint8Array(wav)));
    await createTtsService({ ...mimo, ...azure }, upstream).synthesize('A & <break/>', language, voices[1].id);
    const [url, init] = upstream.mock.calls[0];
    expect(url).toBe('https://eastus.tts.speech.microsoft.com/cognitiveservices/v1');
    expect(init?.body).toContain(voices[1].name + 'Neural');
    expect(init?.body).toContain('A &amp; &lt;break/&gt;');
    expect(init?.headers).toMatchObject({ 'Ocp-Apim-Subscription-Key': 'azure' });
  });

  test.each([['zh', 'mimo:Mia'], ['it', undefined], ['en', 'azure:Jenny'], ['en', 'mimo:<custom>']] as const)(
    'rejects unavailable or mismatched voices %s %s locally', async (language, voice) => {
      const upstream = vi.fn();
      await expect(createTtsService(mimo, upstream).synthesize('test', language, voice)).rejects.toMatchObject({ status: 422 });
      expect(upstream).not.toHaveBeenCalled();
    },
  );
  test.each(['not-base64!', 'YWJj', Buffer.alloc(80).toString('base64')])('rejects corrupt audio', async data => {
    await expect(createTtsService(mimo, stub(jsonAudio(data))).synthesize('test', 'zh')).rejects.toMatchObject({ code: 'INVALID_TTS_RESPONSE' });
  });
  test('does not spend another provider’s quota on failure', async () => {
    const upstream = stub(new Response('', { status: 429 }));
    await expect(createTtsService({ ...mimo, ...azure }, upstream).synthesize('test', 'en')).rejects.toMatchObject({ status: 429 });
    expect(upstream).toHaveBeenCalledOnce();
  });
});

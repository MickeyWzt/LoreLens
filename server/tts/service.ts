import { cloudVoices, locales } from '../../domain/voices';
import type { AppLanguage } from '../../domain/model';

export interface TtsConfig {
  mimoKey?: string;
  azure?: { key: string; region: string };
  timeoutMs: number;
}
export interface SpeechAudio {
  audio: Buffer;
  contentType: 'audio/wav';
}
export interface TtsService {
  synthesize(text: string, language: AppLanguage, voice?: string, signal?: AbortSignal): Promise<SpeechAudio>;
}

const failure = (status: number, code: string) => Object.assign(new Error(code), { status, code });
const escapeXml = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

export function createTtsService(config: TtsConfig, fetchImpl: typeof fetch = fetch): TtsService {
  return {
    async synthesize(text, language, voice, callerSignal) {
      const voices = cloudVoices(language, { mimo: !!config.mimoKey, azure: !!config.azure });
      const selected = voice && voice !== 'auto' ? voices.find(item => item.id === voice) : voices[0];
      if (!selected) throw failure(422, 'TTS_LANGUAGE_UNSUPPORTED');
      const timeout = AbortSignal.timeout(config.timeoutMs);
      const init: RequestInit = {
        method: 'POST', redirect: 'error',
        signal: callerSignal ? AbortSignal.any([timeout, callerSignal]) : timeout,
      };
      try {
        let response: Response;
        if (selected.provider === 'mimo' && config.mimoKey) {
          const style = language === 'zh'
            ? '像与身边的朋友一起看这张照片，轻松、温暖地讲解，语速自然。细节之间留一点停顿，读清地名，避免播音腔和夸张的语气。'
            : 'Talk as if you and a friend are looking at the photograph together. Warm conversational voice, small pauses between observations, no announcer tone.';
          response = await fetchImpl('https://api.xiaomimimo.com/v1/chat/completions', {
            ...init, headers: { 'api-key': config.mimoKey, 'content-type': 'application/json' },
            body: JSON.stringify({
              model: 'mimo-v2.5-tts', stream: false,
              messages: [{ role: 'user', content: style }, { role: 'assistant', content: text }],
              audio: { format: 'wav', voice: selected.name },
            }),
          });
        } else if (selected.provider === 'azure' && config.azure) {
          const { region, key } = config.azure;
          const locale = locales[language];
          response = await fetchImpl(`https://${region}.tts.speech.microsoft.com/cognitiveservices/v1`, {
            ...init,
            headers: {
              'Ocp-Apim-Subscription-Key': key, 'Content-Type': 'application/ssml+xml',
              'X-Microsoft-OutputFormat': 'riff-24khz-16bit-mono-pcm', 'User-Agent': 'LoreLens',
            },
            body: `<speak version="1.0" xmlns="http://www.w3.org/2001/10/synthesis" xml:lang="${locale}"><voice name="${locale}-${selected.name}Neural">${escapeXml(text)}</voice></speak>`,
          });
        } else throw failure(503, 'TTS_NOT_CONFIGURED');
        if (!response.ok) throw failure(response.status === 429 ? 429 : 502, 'TTS_UPSTREAM_ERROR');
        let audio: Buffer;
        if (selected.provider === 'mimo') {
          const encoded = (await response.json())?.choices?.[0]?.message?.audio?.data;
          if (typeof encoded !== 'string' || encoded.length > 16 * 1024 * 1024 || !/^[A-Za-z0-9+/]+={0,2}$/.test(encoded)) {
            throw failure(502, 'INVALID_TTS_RESPONSE');
          }
          audio = Buffer.from(encoded, 'base64');
        } else {
          audio = Buffer.from(await response.arrayBuffer());
        }
        if (audio.length <= 44 || audio.length > 12 * 1024 * 1024 ||
          audio.toString('ascii', 0, 4) !== 'RIFF' || audio.toString('ascii', 8, 12) !== 'WAVE') {
          throw failure(502, 'INVALID_TTS_RESPONSE');
        }
        return { audio, contentType: 'audio/wav' };
      } catch (error) {
        if (callerSignal?.aborted) throw failure(499, 'CANCELLED');
        if (timeout.aborted) throw failure(504, 'TTS_TIMEOUT');
        if (error instanceof SyntaxError) throw failure(502, 'INVALID_TTS_RESPONSE');
        if (error instanceof TypeError) throw failure(502, 'TTS_UPSTREAM_ERROR');
        throw error;
      }
    },
  };
}

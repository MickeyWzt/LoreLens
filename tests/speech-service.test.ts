// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

class MockUtterance {
  text: string;
  lang = '';
  voice: SpeechSynthesisVoice | null = null;
  onend: (() => void) | null = null;
  onerror: ((event: { error: string }) => void) | null = null;

  constructor(text: string) {
    this.text = text;
  }
}

describe('speech service', () => {
  const browserSpeak = vi.fn((utterance: MockUtterance) => queueMicrotask(() => utterance.onend?.()));

  beforeEach(() => {
    vi.resetModules();
    vi.stubGlobal('SpeechSynthesisUtterance', MockUtterance);
    vi.stubGlobal('Audio', class {
      onended: (() => void) | null = null;
      onerror: (() => void) | null = null;
      pause = vi.fn();
      load = vi.fn();
      removeAttribute = vi.fn();
      play = vi.fn(async () => undefined);
    });
    Object.defineProperty(window, 'speechSynthesis', {
      configurable: true,
      value: { cancel: vi.fn(), getVoices: vi.fn(() => []), speak: browserSpeak },
    });
    Object.defineProperty(navigator, 'onLine', { configurable: true, value: true });
    Object.defineProperty(URL, 'createObjectURL', { configurable: true, value: vi.fn(() => 'blob:mimo') });
    Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, value: vi.fn() });
    browserSpeak.mockClear();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  test('auto mode switches to a matching device voice after eight seconds of silence', async () => {
    vi.useFakeTimers();
    vi.mocked(window.speechSynthesis.getVoices).mockReturnValue([{ lang: 'zh-CN', name: '自然' } as SpeechSynthesisVoice]);
    vi.stubGlobal('fetch', vi.fn((_url, opts) => new Promise((_resolve, reject) => {
      opts.signal.addEventListener('abort', () => reject(new DOMException('Cancelled', 'AbortError')));
    })));
    const { speakText } = await import('../services/speechService');
    const pending = speakText(guide, 'zh');
    await vi.advanceTimersByTimeAsync(7999);
    expect(browserSpeak).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    await pending;
    expect(browserSpeak.mock.calls[0][0].text).toBe(guide);
  });

  test('while playing, slow clips switch to device after three seconds without repeating the lead', async () => {
    autoPlay();
    vi.useFakeTimers();
    vi.mocked(window.speechSynthesis.getVoices).mockReturnValue([{ lang: 'zh-CN', name: '自然' } as SpeechSynthesisVoice]);
    vi.stubGlobal('fetch', vi.fn((_url, opts) => new Promise((_resolve, reject) => {
      opts.signal.addEventListener('abort', () => reject(new DOMException('Cancelled', 'AbortError')));
    })).mockResolvedValueOnce({ ok: true, blob: async () => new Blob(['first']) }));
    const { speakText, speechPhrases } = await import('../services/speechService');
    const pending = speakText(guide, 'zh');
    await vi.advanceTimersByTimeAsync(3000);
    await pending;
    expect(browserSpeak.mock.calls[0][0].text).toBe(speechPhrases(guide, 'zh').slice(1).join(''));
  });

  test.each([[504, 2], [429, 1]])('without a local voice, status %i uses at most %i requests', async (status, count) => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false, status }));
    const { speakText } = await import('../services/speechService');
    await speakText('蓝瓦与金字。', 'zh');
    expect(fetch).toHaveBeenCalledTimes(count);
  });

  const guide = '祈年殿。\n看三层蓝瓦屋檐，像叠在一起的圆伞。' +
    '抬头再看看匾额上的字，古人会在这里祈求五谷丰登。\n' +
    '沿着台阶走，换个角度看看屋顶。你能数清每层檐下有几种颜色吗？';

  function autoPlay() {
    vi.stubGlobal('Audio', class {
      onended: (() => void) | null = null;
      pause() {}
      load() {}
      async play() { queueMicrotask(() => this.onended?.()); }
    });
  }

  test('splits on sentence boundaries and keeps the original text including emoji', async () => {
    const { speechPhrases } = await import('../services/speechService');
    const parts = speechPhrases(guide, 'zh');
    expect(parts[0]).toBe('祈年殿。\n看三层蓝瓦屋檐，像叠在一起的圆伞。');
    expect(parts.join('')).toBe(guide);
    expect(parts.every(part => Array.from(part.trim()).length <= 38)).toBe(true);
    expect(speechPhrases('👣'.repeat(80), 'zh')[0]).toBe('👣'.repeat(26));
  });

  test('plays each phrase once and reuses the clips at a different rate', async () => {
    autoPlay();
    const requests: string[] = [];
    vi.stubGlobal('fetch', vi.fn(async (_path, opts) => {
      requests.push(JSON.parse(opts.body).text);
      return { ok: true, blob: async () => new Blob(['audio']) };
    }));
    const { speakText, speechPhrases } = await import('../services/speechService');
    await speakText(guide, 'zh');
    await speakText(guide, 'zh', { rate: 1.1 });
    expect(requests).toEqual(speechPhrases(guide, 'zh').map(s => s.trim()));
    expect(browserSpeak).not.toHaveBeenCalled();
  });

  test('when a later clip fails, device speech skips completed phrases', async () => {
    autoPlay();
    vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce({ ok: true, blob: async () => new Blob(['clip']) })
      .mockResolvedValue({ ok: false }));
    const { speakText, speechPhrases } = await import('../services/speechService');
    await speakText(guide, 'zh');
    expect(browserSpeak).toHaveBeenCalledOnce();
    expect(browserSpeak.mock.calls[0][0].text).toBe(speechPhrases(guide, 'zh').slice(1).join(''));
  });

  test('stop cancels the entire bounded queue before another phrase plays', async () => {
    const signals: AbortSignal[] = [];
    vi.stubGlobal('fetch', vi.fn((_url, opts) => new Promise((_resolve, reject) => {
      signals.push(opts.signal);
      opts.signal.addEventListener('abort', () => reject(new DOMException('Cancelled', 'AbortError')));
    })));
    const { speakText, cancelSpeech } = await import('../services/speechService');
    const pending = speakText(guide, 'zh');
    await vi.waitFor(() => expect(signals).toHaveLength(2));
    cancelSpeech();
    await pending;
    expect(signals.every(signal => signal.aborted)).toBe(true);
    expect(browserSpeak).not.toHaveBeenCalled();
  });

  test('plays MiMo audio for English without invoking browser TTS', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
      ok: true,
      blob: vi.fn().mockResolvedValue(new Blob(['RIFF'], { type: 'audio/wav' })),
    }));
    class MockAudio {
      onended: (() => void) | null = null;
      onerror: (() => void) | null = null;
      pause = vi.fn();
      load = vi.fn();
      removeAttribute = vi.fn();
      play = vi.fn(async () => queueMicrotask(() => this.onended?.()));
    }
    vi.stubGlobal('Audio', MockAudio);

    const { speakText } = await import('../services/speechService');
    await speakText('Welcome to the old city.', 'en');

    expect(fetch).toHaveBeenCalledWith('/api/tts/speech', expect.objectContaining({ method: 'POST' }));
    await speakText('Welcome to the old city.', 'en', { rate: 1.2 });
    expect(fetch).toHaveBeenCalledOnce();
    expect(browserSpeak).not.toHaveBeenCalled();
  });

  test('unlocks one audio element before waiting for cloud speech on iOS', async () => {
    const events: string[] = [];
    vi.stubGlobal('fetch', vi.fn(async () => {
      events.push('fetch');
      return {
        ok: true,
        blob: vi.fn().mockResolvedValue(new Blob(['RIFF'], { type: 'audio/wav' })),
      };
    }));
    const instances: MockAudio[] = [];
    class MockAudio {
      onended: (() => void) | null = null;
      onerror: (() => void) | null = null;
      pause = vi.fn();
      load = vi.fn();
      removeAttribute = vi.fn();
      play = vi.fn(async () => {
        const phase = events.includes('fetch') ? 'cloud-play' : 'unlock-play';
        events.push(phase);
        if (phase === 'cloud-play') queueMicrotask(() => this.onended?.());
      });

      constructor() {
        instances.push(this);
      }
    }
    vi.stubGlobal('Audio', MockAudio);

    const { speakText } = await import('../services/speechService');
    await speakText('欢迎来到海淀。', 'zh');

    expect(events.slice(0, 2)).toEqual(['unlock-play', 'fetch']);
    expect(instances).toHaveLength(1);
    expect(instances[0].play).toHaveBeenCalledTimes(2);
    expect(browserSpeak).not.toHaveBeenCalled();
  });

  test('uses browser TTS directly when selected explicitly', async () => {
    vi.stubGlobal('fetch', vi.fn());
    const { speakText } = await import('../services/speechService');

    await speakText('مرحبًا بكم في المدينة القديمة.', 'ar', { voice: 'device:auto' });

    expect(fetch).not.toHaveBeenCalled();
    expect(browserSpeak).toHaveBeenCalledOnce();
  });

  test('tries cloud TTS for German before device playback', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false, status: 503 }));
    const { speakText } = await import('../services/speechService');

    await speakText('Willkommen in der Altstadt.', 'de');

    expect(fetch).toHaveBeenCalledOnce();
    expect(browserSpeak).toHaveBeenCalledOnce();
  });

  test('cancelling a pending cloud request also prevents late device speech', async () => {
    vi.stubGlobal('fetch', vi.fn((_url, request) => new Promise((_resolve, reject) => {
      request.signal.addEventListener('abort', () => reject(new DOMException('Cancelled', 'AbortError')));
    })));
    const { speakText, cancelSpeech } = await import('../services/speechService');
    const playback = speakText('An old city', 'en');
    await vi.waitFor(() => expect(fetch).toHaveBeenCalledOnce());
    cancelSpeech();
    await playback;
    expect(browserSpeak).not.toHaveBeenCalled();
  });

  test('falls back to browser TTS when the cloud request fails', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false, status: 503 }));
    const { speakText } = await import('../services/speechService');

    await speakText('Welcome back.', 'en');

    expect(fetch).toHaveBeenCalledOnce();
    expect(browserSpeak).toHaveBeenCalledOnce();
  });
});

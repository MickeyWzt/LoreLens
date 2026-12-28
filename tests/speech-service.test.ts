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

  afterEach(() => vi.unstubAllGlobals());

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

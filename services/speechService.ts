import type { AppLanguage } from '../types';

import { locales } from '../domain/voices';

export function deviceVoices(language: AppLanguage) {
  const locale = locales[language].toLowerCase();
  const rank = (v: SpeechSynthesisVoice) => (
    (v.lang.toLowerCase().replace('_', '-') === locale ? 20 : 0)
    + (/natural|neural|premium|enhanced|晓晓|云希|自然/i.test(v.name) ? 10 : 0)
    + (v.default ? 1 : 0)
  );
  return (window.speechSynthesis?.getVoices() || [])
    .filter(v => v.lang.toLowerCase().split(/[-_]/)[0] === language)
    .sort((a, b) => rank(b) - rank(a));
}

export interface SpeechOptions {
  voice?: string;
  rate?: number;
  onStart?: (source: 'device' | 'cloud') => void;
}
let generation = 0;
let replay: { key: string; clips: Blob[] } | undefined;
export function clearSpeechCache() { replay = undefined; }

let activeAudio: HTMLAudioElement | null = null;
let activeRequest: AbortController | null = null;
let activeObjectUrl: string | null = null;
let settleCancellation: (() => void) | null = null;

function createSilentWavBlob(): Blob {
  const sampleRate = 8_000;
  const sampleCount = 80;
  const bytes = new Uint8Array(44 + sampleCount);
  const view = new DataView(bytes.buffer);
  const writeAscii = (offset: number, value: string) => {
    for (let index = 0; index < value.length; index += 1) {
      bytes[offset + index] = value.charCodeAt(index);
    }
  };

  writeAscii(0, 'RIFF');
  view.setUint32(4, 36 + sampleCount, true);
  writeAscii(8, 'WAVE');
  writeAscii(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate, true);
  view.setUint16(32, 1, true);
  view.setUint16(34, 8, true);
  writeAscii(36, 'data');
  view.setUint32(40, sampleCount, true);
  bytes.fill(128, 44);
  return new Blob([bytes], { type: 'audio/wav' });
}

function replaceActiveObjectUrl(blob: Blob): string {
  if (activeObjectUrl) URL.revokeObjectURL(activeObjectUrl);
  activeObjectUrl = URL.createObjectURL(blob);
  return activeObjectUrl;
}

function releaseCloudAudio(): void {
  activeAudio = null;
  activeRequest = null;
  settleCancellation = null;
  if (activeObjectUrl) {
    URL.revokeObjectURL(activeObjectUrl);
    activeObjectUrl = null;
  }
}

export function cancelSpeech(): void {
  generation++;
  const finishCancellation = settleCancellation;
  settleCancellation = null;
  activeRequest?.abort();
  activeRequest = null;
  if (activeAudio) {
    activeAudio.pause();
    activeAudio.removeAttribute('src');
    activeAudio.load();
  }
  releaseCloudAudio();
  finishCancellation?.();
  if ('speechSynthesis' in window) window.speechSynthesis.cancel();
}

function speakWithBrowser(text: string, language: AppLanguage, options: SpeechOptions): Promise<void> {
  if (!('speechSynthesis' in window) || !('SpeechSynthesisUtterance' in window)) {
    return Promise.reject(new Error('Speech synthesis is unavailable'));
  }

  const utterance = new SpeechSynthesisUtterance(text);
  utterance.lang = locales[language];
  const voices = deviceVoices(language).filter(v => navigator.onLine !== false || v.localService);
  const voice = voices.find(v => 'device:' + v.voiceURI === options.voice) || voices[0];
  if (voice) utterance.voice = voice;
  utterance.rate = options.rate || 1;
  options.onStart?.('device');

  return new Promise((resolve, reject) => {
    let settled = false;
    const finish = (error?: Error) => {
      if (settled) return;
      settled = true;
      settleCancellation = null;
      if (error) reject(error);
      else resolve();
    };
    settleCancellation = () => finish();
    utterance.onend = () => finish();
    utterance.onerror = (event) => finish(new Error(event.error || 'Speech synthesis failed'));
    window.speechSynthesis.speak(utterance);
  });
}

// Keep the first phrase short. Prefer a complete sentence, then a clause or
// word boundary. Keep separators so device fallback can resume losslessly.
export function speechPhrases(text: string, language: AppLanguage): string[] {
  const compact = language === 'zh' || language === 'ja';
  const phrases: string[] = [];
  const chars = Array.from(text);
  for (let from = 0; from < chars.length;) {
    const size = compact ? (from ? 38 : 26) : (from ? 126 : 84);
    let end = Math.min(chars.length, from + size);
    if (end < chars.length) {
      const floor = from + Math.floor(size * 0.38);
      for (const separator of [/[。！？.!?؟\n]/, /[，、,;；:：\s]/]) {
        let cut = end;
        while (cut > floor && !separator.test(chars[cut - 1])) cut--;
        if (cut > floor) { end = cut; break; }
      }
    }
    while (end < chars.length && /[\s”’」』]/.test(chars[end])) end++;
    phrases.push(chars.slice(from, end).join(''));
    from = end;
  }
  return phrases;
}

function playClip(audio: HTMLAudioElement, blob: Blob, options: SpeechOptions) {
  audio.src = replaceActiveObjectUrl(blob);
  audio.load();
  audio.playbackRate = options.rate || 1;
  return new Promise<void>((resolve, reject) => {
    let settled = false;
    const finish = (error?: Error) => {
      if (settled) return;
      settled = true;
      audio.onended = audio.onerror = null;
      settleCancellation = null;
      if (error) reject(error);
      else resolve();
    };
    settleCancellation = () => finish();
    audio.onended = () => finish();
    audio.onerror = () => finish(new Error('Cloud audio playback failed'));
    void audio.play().then(() => { if (activeAudio === audio) options.onStart?.('cloud'); }).catch((error: unknown) => {
      finish(error instanceof Error ? error : new Error('Cloud audio playback failed'));
    });
  });
}

async function speakWithCloud(phrases: string[], language: AppLanguage, options: SpeechOptions, task: number) {
  const audio = new Audio();
  activeAudio = audio;
  audio.preload = 'auto';
  audio.src = replaceActiveObjectUrl(createSilentWavBlob());
  await audio.play();
  if (task !== generation) return;
  audio.pause();

  const key = JSON.stringify({ phrases, language, voice: options.voice });
  if (replay?.key !== key) replay = { key, clips: [] };
  const { clips } = replay;
  const controller = new AbortController();
  activeRequest = controller;
  const automatic = !options.voice || options.voice === 'auto';
  let retryAvailable = true;
  const hasDevice = () => 'SpeechSynthesisUtterance' in window && deviceVoices(language).length > 0;
  async function prepare(index: number, text: string): Promise<Blob | null> {
    if (clips[index]) return clips[index];
    try {
      const requestClip = () => fetch('/api/tts/speech', {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ text: text.trim(), language, voice: options.voice }), signal: controller.signal,
      });
      let response = await requestClip();
      // A transient synthesizer timeout should not discard the rest of the
      // guide on a device with no matching voice. Never retry quota errors.
      if (response.status === 504 && !controller.signal.aborted && retryAvailable && !hasDevice()) {
        retryAvailable = false;
        response = await requestClip();
      }
      if (!response.ok) return null;
      const blob = await response.blob();
      if (!blob.size || controller.signal.aborted) return null;
      clips[index] = blob;
      return blob;
    } catch {
      // A prefetched clip may fail before the current one finishes playing.
      return null;
    }
  }

  // Reuse the element unlocked by the user's tap. Bound MiMo to two pending
  // clips so the second can start synthesizing before the first starts playing.
  try {
    const lookahead = (language === 'zh' || language === 'en') && !options.voice?.startsWith('azure:') ? 2 : 1;
    const queue = phrases.slice(0, lookahead).map((part, index) => prepare(index, part));
    for (let index = 0; phrases.length; index++) {
      // Time only the silence the listener actually encounters. Prefetch time
      // during playback does not count. Keep explicit cloud voice selections.
      const deadline = automatic ? window.setTimeout(() => {
        if (task === generation && hasDevice()) controller.abort();
      }, index === 0 ? 8000 : 3000) : undefined;
      let clip: Blob | null | undefined;
      try { clip = await queue.shift(); }
      finally { window.clearTimeout(deadline); }
      if (task !== generation) return;
      if (!clip) throw new Error('Cloud speech unavailable');
      if (phrases.length > lookahead) queue.push(prepare(index + lookahead, phrases[lookahead]));
      await playClip(audio, clip, index ? { rate: options.rate } : options);
      if (task !== generation) return;
      phrases.shift();
    }
  } finally {
    controller.abort();
    if (task === generation) releaseCloudAudio();
  }
}

export async function speakText(text: string, language: AppLanguage, options: SpeechOptions = {}): Promise<void> {
  cancelSpeech();
  const task = generation;
  if (!text.trim()) return;
  if (!options.voice?.startsWith('device:') && navigator.onLine !== false && text.length <= 3000) {
    const remaining = speechPhrases(text, language);
    try {
      await speakWithCloud(remaining, language, options, task);
      return;
    } catch {
      if (task !== generation) return;
      releaseCloudAudio();
      text = remaining.join('').trim();
    }
  }
  if (task === generation) await speakWithBrowser(text, language, options);
}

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
let replay: { key: string; blob: Blob } | undefined;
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

async function speakWithCloud(text: string, language: AppLanguage, options: SpeechOptions): Promise<void> {
  const audio = new Audio();
  activeAudio = audio;
  audio.preload = 'auto';
  audio.src = replaceActiveObjectUrl(createSilentWavBlob());
  await audio.play();
  if (activeAudio !== audio) throw new DOMException('Speech was cancelled', 'AbortError');
  audio.pause();

  const key = JSON.stringify({ text, language, voice: options.voice });
  if (!replay || replay.key !== key) {
    const controller = new AbortController();
    activeRequest = controller;
    const response = await fetch('/api/tts/speech', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: key, signal: controller.signal,
    });
    if (!response.ok) throw new Error('Cloud speech unavailable');
    const blob = await response.blob();
    if (!blob.size) throw new Error('Empty audio');
    if (activeAudio !== audio) throw new DOMException('Speech was cancelled', 'AbortError');
    activeRequest = null;
    replay = { key, blob };
  }
  audio.src = replaceActiveObjectUrl(replay.blob);
  audio.load();
  audio.playbackRate = options.rate || 1;
  await new Promise<void>((resolve, reject) => {
    let settled = false;
    const finish = (error?: Error) => {
      if (settled) return;
      settled = true;
      releaseCloudAudio();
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

export async function speakText(text: string, language: AppLanguage, options: SpeechOptions = {}): Promise<void> {
  cancelSpeech();
  const task = generation;
  if (!options.voice?.startsWith('device:') && navigator.onLine !== false && text.length <= 3000) {
    try {
      await speakWithCloud(text, language, options);
      return;
    } catch {
      if (task !== generation) return;
      releaseCloudAudio();
    }
  }
  if (task === generation) await speakWithBrowser(text, language, options);
}

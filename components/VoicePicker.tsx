import React, { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { cloudVoices, type VoiceProviders } from '../domain/voices';
import { cancelSpeech, deviceVoices, speakText } from '../services/speechService';
import { useSettingsStore } from '../store/useSettingsStore';
import { IconSpeaker } from './Icons';

export function VoicePicker() {
  const { t } = useTranslation();
  const { language, voices, setVoice, speechRate, setSpeechRate } = useSettingsStore();
  const [providers, setProviders] = useState<VoiceProviders>({});
  const [available, setAvailable] = useState<SpeechSynthesisVoice[]>([]);
  const [playing, setPlaying] = useState(false);
  const [message, setMessage] = useState('');
  const generation = useRef(0);
  const voice = voices[language] || 'auto';
  const cloud = cloudVoices(language, providers);
  const selected = voice === 'auto' || cloud.some(item => item.id === voice)
    || available.some(item => 'device:' + item.voiceURI === voice) ? voice : 'device:auto';

  useEffect(() => {
    const update = () => setAvailable(deviceVoices(language));
    update();
    window.speechSynthesis?.addEventListener?.('voiceschanged', update);
    const controller = new AbortController();
    fetch('/api/health', { signal: controller.signal }).then(r => r.json())
      .then(r => setProviders(r.capabilities || {})).catch(() => {});
    return () => {
      controller.abort();
      window.speechSynthesis?.removeEventListener?.('voiceschanged', update);
    };
  }, [language]);

  useEffect(() => {
    setPlaying(false);
    setMessage('');
    return () => { generation.current++; cancelSpeech(); };
  }, [language, voice, speechRate]);

  async function preview() {
    const id = ++generation.current;
    setMessage('');
    if (playing) { cancelSpeech(); setPlaying(false); return; }
    setPlaying(true);
    try {
      await speakText(t('field.sampleText'), language, {
        voice, rate: speechRate,
        onStart: source => { if (id === generation.current) setMessage(t('field.' + source)); },
      });
    } catch {
      if (id === generation.current) setMessage(t('field.noVoice'));
    } finally {
      if (id === generation.current) setPlaying(false);
    }
  }
  return (
    <div className="space-y-3 border-b border-[var(--ll-border)] py-4">
      <div className="flex flex-wrap gap-2">
        <select className="ll-select min-w-0 flex-1" aria-label={t('field.voice')} value={selected}
          onChange={event => setVoice(language, event.target.value)}>
          <option value="auto">{t('field.auto')} · {cloud[0]?.name || t('field.device')}</option>
          {cloud.map(item => <option value={item.id} key={item.id}>{item.name} · {t('field.cloud')}</option>)}
          <option value="device:auto">{t('field.device')}</option>
          {available.map(item => <option key={item.voiceURI} value={'device:' + item.voiceURI}>{item.name}</option>)}
        </select>
        <button type="button" onClick={preview} className="ll-pressable flex items-center gap-2 rounded-xl bg-[var(--ll-accent-soft)] px-4 py-2 text-sm font-semibold text-[var(--ll-accent)]">
          <IconSpeaker className="size-4" /> {playing ? t('field.stop') : t('field.preview')}
        </button>
      </div>
      <label className="flex items-center gap-3 text-sm">
        {t('field.rate')}
        <input type="range" min="0.75" max="1.35" step="0.05" value={speechRate}
          onChange={event => setSpeechRate(Number(event.target.value))} className="min-w-0 flex-1 accent-[var(--ll-accent)]" />
        <span dir="ltr" className="font-mono text-xs">{speechRate.toFixed(2)}×</span>
      </label>
      <p className="text-xs leading-relaxed text-[var(--ll-text-sub)]">{t('field.voiceNotice')}</p>
      {message && <p role="status" className="text-xs text-[var(--ll-accent)]">{message}</p>}
    </div>
  );
}

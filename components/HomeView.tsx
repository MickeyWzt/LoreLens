import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { IconCamera, IconHistory, IconSettings, IconPhoto } from './Icons';
import { useAppContextStore } from '../store/useAppContextStore';
import { useHistoryStore } from '../store/useHistoryStore';
import { useSettingsStore } from '../store/useSettingsStore';
import { trackBackgroundDownload } from '../services/backgroundService';
import { unsplashLink } from '../domain/background';
import { useBackground } from './useBackground';
import { LocationControl } from './LocationControl';
import { Lens } from './PhotoLoupe';
import { guide } from './Guide';
import { triggerHaptic } from '../utils';

interface HomeViewProps {
  active: boolean;
  onScanStart: (keyboard: boolean) => void;
  onOpenHistory: () => void;
  onOpenSettings: () => void;
  onUpload: (file?: File) => void;
  onOpenMap: () => void;
  onExample: (index: number) => void;
}

export const HomeView: React.FC<HomeViewProps> = ({
  active,
  onScanStart,
  onOpenHistory,
  onOpenSettings, onUpload, onOpenMap, onExample,
}) => {
  const { t } = useTranslation();
  const { reduceMotion, locationEnabled, cover, setCover } = useSettingsStore();
  const { records } = useHistoryStore();
  const { location, locationStatus } = useAppContextStore();
  const background = useBackground(
    active && (!cover || cover === 'original'),
    locationEnabled ? location?.coverArea : undefined,
    locationEnabled && locationStatus !== 'ready',
  );
  const [loaded, setLoaded] = useState<string>();
  const [failed, setFailed] = useState<typeof background>();
  const [saving, setSaving] = useState(false);
  const [dragging, setDragging] = useState(false);
  const remote = background?.photo.imageUrl === loaded ? background?.photo : undefined;
  const sample = cover === 'original' || (!cover && remote)
    ? undefined : guide.find(item => item.key === cover) || guide[0];
  const index = sample ? guide.indexOf(sample) : guide.length;
  const today = new Date().setHours(0, 0, 0, 0);
  const completed = records.filter((record) => record.status === 'complete');
  const todayCount = completed.filter((record) => record.createdAt >= today).length;

  const greetingKey = new Date().getHours() < 12
    ? 'greeting.morning'
    : new Date().getHours() < 18
      ? 'greeting.afternoon'
      : 'greeting.evening';

  const saveBackground = async () => {
    if (!remote || saving) return;
    setSaving(true);
    triggerHaptic();
    void trackBackgroundDownload(remote.downloadLocation);
    try {
      const response = await fetch(remote.imageUrl, { signal: AbortSignal.timeout(12000) });
      if (!response.ok) throw new Error('Cover download failed');
      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = `LoreLens-${Date.now()}.${blob.type.split('/')[1] || 'jpg'}`;
      anchor.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch {
      window.open(remote.imageUrl, '_blank', 'noopener,noreferrer');
    } finally {
      setSaving(false);
    }
  };

  return (
    <main className="ll-grain relative h-full overflow-hidden bg-[#0b0b0a] text-white"
      onDragOver={event => {
        if (event.dataTransfer.types.includes('Files')) { event.preventDefault(); setDragging(true); }
      }}
      onDragLeave={event => {
        if (!(event.relatedTarget instanceof Node) || !event.currentTarget.contains(event.relatedTarget)) setDragging(false);
      }}
      onDrop={event => {
        event.preventDefault(); setDragging(false);
        if (event.dataTransfer.files[0]) onUpload(event.dataTransfer.files[0]);
      }}>
      <div className="absolute inset-0" style={{ backgroundImage: 'var(--ll-home-fallback)' }} />
      <div key={sample?.key || 'original'} className={'ll-negative ll-' + (sample?.key || 'fallback')}>
        <img alt="" src={sample?.image || guide[0].image} />
      </div>
      {background && background !== failed && (
        <img
          key={background.photo.imageUrl} data-daily-photo alt="" referrerPolicy="no-referrer"
          src={background.photo.imageUrl} onLoad={() => setLoaded(background.photo.imageUrl)}
          onError={() => { setLoaded(undefined); setFailed(background); }}
          className={`absolute inset-0 h-full w-full object-cover object-[50%_37%] ${remote ? 'opacity-100' : 'opacity-0'} ${reduceMotion ? '' : 'transition-opacity duration-500'}`}
        />
      )}
      <div className="absolute inset-0 bg-[linear-gradient(180deg,rgba(4,4,3,0.18)_0%,rgba(4,4,3,0.2)_30%,rgba(4,4,3,0.82)_76%,rgba(4,4,3,0.98)_100%)]" />
      <div className="absolute inset-0 shadow-[inset_0_0_120px_rgba(0,0,0,0.42)]" />

      <div className="ll-cover-layout relative z-10 mx-auto flex h-full w-full max-w-lg flex-col overflow-y-auto no-scrollbar px-5 pb-[max(1.1rem,env(safe-area-inset-bottom))] pt-[max(1.25rem,env(safe-area-inset-top))] sm:px-7">
        <header className="flex items-center justify-between">
          <LocationControl onOpenMap={onOpenMap} />
          <div className="flex gap-2">
            <button
              type="button"
              aria-label={t('history.title')}
              onClick={onOpenHistory}
              className="ll-icon-button h-11 w-11 rounded-2xl text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
            >
              <IconHistory className="h-5 w-5" />
            </button>
            <button
              type="button"
              aria-label={t('settings.title')}
              onClick={onOpenSettings}
              className="ll-icon-button h-11 w-11 rounded-2xl text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
            >
              <IconSettings className="h-5 w-5" />
            </button>
          </div>
        </header>

        <div className="ll-optics">
          {sample && <button key={sample.key} className="ll-finder" data-plate={sample.key} type="button"
            aria-label={t('field.example') + ' · ' + t(sample.key + '.title')}
            onClick={() => { triggerHaptic(); onExample(guide.indexOf(sample)); }}>
            <Lens image={sample.image} point={{ x: sample.points[0][0], y: sample.points[0][1] }}
              zoom={1.7} width={sample.key === 'hall' ? 'max(100vw, 150.24dvh)' : 'max(100vw, 149.77dvh)'} />
            <span className="ll-finder-label">{t('field.example')} <span aria-hidden="true">↗</span></span>
          </button>}
        </div>
        <section className="mt-auto text-white">
          <div className="mb-4 flex items-center gap-3">
            <span className="h-px w-8 bg-white/55" aria-hidden="true" />
            <p className="font-mono text-[10px] uppercase tracking-[0.2em] text-white/80">{sample ? t(sample.key + '.place') : t(remote ? 'home.daily' : 'home.localInsight')}</p>
            <button type="button" className="ll-plates" aria-label={t('field.next')} onClick={() => setCover(guide[(index + 1) % (guide.length + 1)]?.key || 'original')}>
              {Array.from({ length: guide.length + 1 }, (_, i) => <i key={i} data-current={i === index}/>)}
            </button>
          </div>
          <h1 className="max-w-sm font-serif text-[clamp(2.65rem,12vw,4.4rem)] font-normal leading-[0.92] tracking-[-0.045em] text-[#f4f0e6]">
            {t(greetingKey)}
          </h1>
          <p className="mt-4 max-w-sm text-[15px] font-medium leading-relaxed text-white/72">{t('home.subtitle')}</p>

          <blockquote className="mt-5 max-w-sm border-s border-white/28 ps-4 font-serif text-[15px] italic leading-relaxed text-white/72">
            {sample ? t(sample.key + '.look') : remote && background ? t('home.' + background.slot) : t('home.insight')}
          </blockquote>

          <div className="ll-photo-material mt-6 overflow-hidden rounded-[1.65rem] p-2">
            <div className="flex items-center px-3 pb-2.5 pt-1.5">
              <div className="flex flex-1 items-baseline gap-2 border-e border-white/14 pe-4">
                <p className="font-mono text-xl font-medium text-[#f4f0e6]">{completed.length}</p>
                <p className="text-[9px] font-semibold uppercase tracking-[0.13em] text-white/48">{t('home.totalDiscoveries')}</p>
              </div>
              <div className="flex flex-1 items-baseline gap-2 ps-4">
                <p className="font-mono text-xl font-medium text-[#f4f0e6]">{todayCount}</p>
                <p className="text-[9px] font-semibold uppercase tracking-[0.13em] text-white/48">{t('home.today')}</p>
              </div>
              <button type="button" className="ll-pressable -my-2 -me-2 grid size-11 place-items-center text-white/85"
                aria-label={t('scan.choosePhoto')} onClick={() => onUpload()}><IconPhoto className="size-5"/></button>
            </div>

            <button
              type="button"
              data-home-scan
              onClick={(event) => { triggerHaptic(); onScanStart(event.detail === 0); }}
              className="ll-primary-action ll-photo-primary-action flex w-full items-center justify-between rounded-[1.2rem] py-2.5 pe-4 ps-2.5"
            >
              <span data-home-lens className="flex h-11 w-11 items-center justify-center rounded-[0.9rem] bg-[var(--ll-accent)] text-[var(--ll-on-accent)]">
                <IconCamera className="h-5 w-5" />
              </span>
              <span className="text-[15px] font-bold tracking-[-0.01em]">{t('home.scan')}</span>
              <span className="font-mono text-sm text-[#171714]/38" aria-hidden="true">↗</span>
            </button>
          </div>

          {sample?.key === 'pagoda' && (
            <div className="mt-2 text-center text-[10px] text-white/75">
              <a href="https://commons.wikimedia.org/wiki/File:Beihai_Park_65402.jpg" target="_blank" rel="noreferrer">© Xiquinho Silva</a>
              {' · '}<a href="https://creativecommons.org/licenses/by/2.0/" target="_blank" rel="noreferrer">CC BY 2.0</a>
            </div>
          )}
          {remote && !sample && (
            <div className="mt-2 flex items-center justify-between gap-3 px-1 text-[11px] leading-snug text-white/80">
              <span className="min-w-0 [overflow-wrap:anywhere]">
                {t('home.photoBy')}{' '}
                <a className="underline underline-offset-2" href={remote.photographerUrl} target="_blank" rel="noreferrer"><bdi>{remote.photographer}</bdi></a>
                {' '}{t('home.on')}{' '}<a className="underline underline-offset-2" href={unsplashLink()} target="_blank" rel="noreferrer">Unsplash</a>
              </span>
              <button type="button" disabled={saving} onClick={() => void saveBackground()} className="min-h-8 shrink-0 px-1 underline underline-offset-2 disabled:opacity-50">{t('common.save')}</button>
            </div>
          )}
        </section>
      </div>
      {dragging && <div className="ll-photo-material pointer-events-none absolute inset-5 z-20 grid place-items-center rounded-[2rem] text-xl">{t('scan.choosePhoto')}</div>}
    </main>
  );
};


import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { animate, useMotionValue } from 'motion/react';
import { dialogKeys, finishScene, motionTime, useSystemReducedMotion } from '../utils/viewMotion';
import { useTranslation } from 'react-i18next';
import { PhotoLoupe } from './PhotoLoupe';
import type { AppLanguage, DecipherResult } from '../types';
import { triggerHaptic } from '../utils';
import { IconChevronDown, IconShare, IconSpeaker } from './Icons';
import { cancelSpeech, speakText } from '../services/speechService';
import { useSettingsStore } from '../store/useSettingsStore';

interface ResultDrawerProps {
  result: DecipherResult | null;
  image?: string;
  source?: string;
  resultLanguage?: AppLanguage;
  isOpen: boolean;
  onClose: () => void;
  onOpen?: () => void;
  canReopen?: boolean;
  resetControl?: React.ReactNode;
  fromHistory?: boolean;
  onShowNotification?: (msg: string) => void;
}

const projectMomentum = (velocity: number, decelerationRate = 0.99) => (
  (velocity / 1000) * decelerationRate / (1 - decelerationRate)
);

export const shouldDismissResultDrawer = ({
  offsetY,
  velocityY,
  drawerHeight,
}: {
  offsetY: number;
  velocityY: number;
  drawerHeight: number;
}) => {
  if (offsetY <= 0 && velocityY <= 0) return false;
  const projectedY = Math.max(0, offsetY) + Math.max(0, projectMomentum(velocityY));
  const threshold = Math.min(160, Math.max(96, drawerHeight * 0.18));
  return projectedY >= threshold;
};

export const ResultDrawer = (props: ResultDrawerProps) => props.result
  ? <ResultPanel {...props} result={props.result} />
  : null;

function ResultPanel({ result, image, source, resultLanguage, isOpen, onClose, onOpen, canReopen, fromHistory, resetControl, onShowNotification }:
  ResultDrawerProps & { result: DecipherResult }) {
  const { t } = useTranslation();
  const { readAloudEnabled: showAudioPlayer, language, reduceMotion, voices, speechRate } = useSettingsStore();
  const prefersReducedMotion = useSystemReducedMotion();
  const quiet = Boolean(reduceMotion || prefersReducedMotion);
  const [isPlaying, setIsPlaying] = useState(false);
  const [isLoadingAudio, setIsLoadingAudio] = useState(false);
  const [inspect, setInspect] = useState<number | null>(null);
  const audioId = useRef(0);
  const clues = result.clues || [];
  const mapUrl = result.mapUri?.startsWith('https://') ? result.mapUri : undefined;
  const reopen = () => { setInspect(null); onOpen?.(); };
  const frame = useRef<HTMLDivElement>(null);
  const shell = useRef<HTMLDivElement>(null);
  const content = useRef<HTMLDivElement>(null);
  const openedAnchor = useRef<HTMLSpanElement>(null);
  const closedAnchor = useRef<HTMLSpanElement>(null);
  const toggle = useRef<HTMLButtonElement>(null);
  const toggleSkin = useRef<HTMLSpanElement>(null);
  const progress = useMotionValue(fromHistory && isOpen ? 1 : 0);
  const travel = useRef(1);
  const wasOpen = useRef(false);
  const keyboard = useRef(false);
  const release = useRef(0);
  const drag = useRef<{ pointer: number; y: number; lastY: number; time: number; velocity: number; start: number } | null>(null);

  const stopAudio = () => {
    audioId.current++;
    cancelSpeech();
    setIsPlaying(false);
    setIsLoadingAudio(false);
  };
  useEffect(() => {
    if (isOpen) triggerHaptic(50);
    else stopAudio();
    return () => { audioId.current++; cancelSpeech(); };
  }, [isOpen]);

  // Both anchors stay in layout. The button hit target is already at its final position.
  useLayoutEffect(() => {
    const host = frame.current, sheet = shell.current, skin = toggleSkin.current;
    if (!host || !sheet || !openedAnchor.current || !closedAnchor.current) return;
    let distance = 0, width = 0, height = 0, small = 0, large = 0;
    function draw(value: number) {
      const p = Math.max(0, Math.min(1, value));
      const rest = 1 - p;
      const moving = !quiet && p < 1 && (p > 0 || isOpen);
      sheet!.style.visibility = p <= 0 && !isOpen ? 'hidden' : '';
      sheet!.style.opacity = quiet ? String(p) : '';
      sheet!.style.transform = moving ? `translateY(${rest * travel.current}px)` : '';
      sheet!.style.clipPath = moving
        ? `inset(0 ${rest * Math.max(0, width - small) / 2}px ${rest * Math.max(0, height - small)}px round ${16 + 16 * p}px ${16 + 16 * p}px ${16 * rest}px ${16 * rest}px)`
        : '';
      sheet!.style.backgroundColor = moving ? 'var(--ll-surface-solid)' : '';
      if (content.current) content.current.style.opacity = moving ? String(Math.min(1, Math.max(0, (p - 0.48) / 0.52))) : '';
      if (!skin) return;
      const scale = (small + (large - small) * p) / (isOpen ? large : small);
      const dy = (isOpen ? rest : -p) * distance;
      skin.style.transform = quiet ? '' : `translateY(${dy}px) scale(${scale || 1})`;
      skin.style.opacity = quiet ? String(0.55 + 0.45 * Math.abs(2 * p - 1)) : '';
      const chevron = skin.firstElementChild as SVGElement | null;
      if (chevron) chevron.style.transform = `rotate(${180 * (quiet ? (isOpen ? 0 : 1) : rest)}deg)`;
    }
    function measure() {
      const top = openedAnchor.current!.getBoundingClientRect();
      const bottom = closedAnchor.current!.getBoundingClientRect();
      const box = host!.getBoundingClientRect();
      large = top.height || 44;
      small = bottom.height || 54;
      height = box.height;
      width = box.width;
      travel.current = Math.max(1, bottom.top - box.top);
      distance = bottom.top + small / 2 - top.top - large / 2;
      draw(progress.get());
    }
    measure();
    const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(measure) : null;
    observer?.observe(host);
    const unsubscribe = progress.on('change', draw);
    const resize = () => {
      drag.current = null;
      progress.stop();
      progress.set(isOpen ? 1 : 0);
      measure();
    };
    window.addEventListener('resize', resize);
    return () => { window.removeEventListener('resize', resize); observer?.disconnect(); unsubscribe(); };
  }, [progress, quiet, isOpen]);

  const settle = (open: boolean, velocity = 0) => {
    progress.stop();
    const duration = motionTime(400, 260, keyboard.current) / 1000;
    keyboard.current = false;
    animate(progress, open ? 1 : 0, quiet
      ? { duration: 0.14, ease: 'linear' }
      : { type: 'spring', duration, bounce: 0, velocity });
  };
  useLayoutEffect(() => {
    settle(isOpen, release.current);
    release.current = 0;
    if (isOpen && !wasOpen.current) frame.current?.querySelector<HTMLElement>('h2')?.focus({ preventScroll: true });
    else if (!isOpen && wasOpen.current && inspect === null) {
      const target = canReopen ? toggle.current : document.querySelector<HTMLElement>('[data-shutter]');
      target?.focus({ preventScroll: true });
    }
    wasOpen.current = isOpen;
    return () => progress.stop();
  }, [isOpen, quiet]);

  const close = (byKeyboard: boolean, velocity = 0) => {
    finishScene();
    keyboard.current = byKeyboard;
    release.current = velocity;
    triggerHaptic(24);
    onClose();
  };
  const endDrag = (event: React.PointerEvent<HTMLDivElement>, cancelled = false) => {
    const gesture = drag.current;
    if (!gesture || event.pointerId !== gesture.pointer) return;
    drag.current = null;
    const offsetY = event.clientY - gesture.y;
    const velocity = performance.now() - gesture.time < 85 ? gesture.velocity : 0;
    const drawerHeight = frame.current?.offsetHeight || window.innerHeight;
    const projected = -velocity / travel.current;
    if (!cancelled && shouldDismissResultDrawer({ offsetY, velocityY: velocity, drawerHeight })) close(false, projected);
    else settle(isOpen, cancelled ? 0 : projected);
  };

  const handlePlayAudio = async () => {
    if (!result) return;
    if (isPlaying || isLoadingAudio) {
      stopAudio();
      return;
    }

    const id = ++audioId.current;
    const lang = resultLanguage || language;
    setIsLoadingAudio(true);
    try {
      const text = [result.title, result.essence, result.caveat, ...clues.map(item => item.detail),
        result.mirrorInsight, result.philosophy, result.quickAction].filter(Boolean).join('\n');
      await speakText(text, lang, {
        voice: voices[lang], rate: speechRate,
        onStart() {
          if (id !== audioId.current) return;
          setIsLoadingAudio(false);
          setIsPlaying(true);
        },
      });
    } catch {
      if (id === audioId.current) onShowNotification?.(t('field.noVoice'));
    } finally {
      if (id === audioId.current) { setIsPlaying(false); setIsLoadingAudio(false); }
    }
  };

  const handleShare = async () => {
    if (!result) return;
    const text = `${result.title}\n\n${result.essence}\n\n"${result.mirrorInsight}"\n\n- via LoreLens`;
    const url = window.location.origin;
    const shareData = { title: `LoreLens: ${result.title}`, text: text, url: url };

    if (navigator.share) {
        try {
            await navigator.share(shareData);
            return;
        } catch (e) {
            if ((e as Error).name === 'AbortError') return;
        }
    }
    try {
        await navigator.clipboard.writeText(`${text}\n${url}`);
        onShowNotification?.(t('result.share'));
    } catch (e) {
        onShowNotification?.(t('result.shareError'));
    }
  };

  // Dynamic Styles
  const cardBg = 'bg-[var(--ll-surface-strong)] border-[var(--ll-border)]';
  const textMain = 'text-[var(--ll-text)]';
  const textSub = 'text-[var(--ll-text-sub)]';
  const textMuted = 'text-[var(--ll-text-muted)]';
  const iconBtn = 'border-[var(--ll-border)] bg-[var(--ll-surface-soft)] text-[var(--ll-text)]';
  
  // Section Styles
  const mirrorBg = 'bg-[var(--ll-text)] border-[var(--ll-text)]';
  const mirrorText = 'text-[var(--ll-canvas)]';
  const actionBg = 'bg-[var(--ll-accent-soft)] border-[var(--ll-accent-border)]';
  const actionText = 'text-[var(--ll-accent)]';

  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-0 z-40"
      role={isOpen ? 'dialog' : undefined} aria-modal={isOpen || undefined}
      aria-labelledby={isOpen ? 'lorelens-result-title' : undefined}
      onKeyDown={event => { if (isOpen) dialogKeys(event, () => close(true)); }}>
      {isOpen && resetControl}
      {!isOpen && inspect !== null && image && clues.length > 0 && (
        <PhotoLoupe image={image} clues={clues} initial={inspect} onDismiss={reopen} />
      )}
      <div ref={frame} className="relative mx-auto h-[min(88dvh,calc(100dvh-4.6rem))] w-full max-w-lg">
        <span ref={openedAnchor} aria-hidden="true" className="invisible absolute -top-14 h-11 w-11" />
        <span ref={closedAnchor} aria-hidden="true" className="invisible absolute bottom-10 h-[calc(3.25rem+2px)] w-[calc(3.25rem+2px)]" />
        {(isOpen || canReopen) && (
          <div data-inspecting={!isOpen && inspect !== null} className={`absolute inset-x-0 z-10 flex justify-center ${isOpen ? '-top-14' : 'bottom-10'}`}>
            <button ref={toggle} type="button" aria-label={t(isOpen ? 'aria.close' : 'result.essence')}
              aria-expanded={isOpen} aria-controls="lorelens-result-sheet"
              className={`pointer-events-auto relative rounded-2xl ${isOpen ? 'h-11 w-11' : 'h-[calc(3.25rem+2px)] w-[calc(3.25rem+2px)]'}`}
              onClick={event => {
                keyboard.current = event.detail === 0;
                if (isOpen) close(keyboard.current);
                else reopen();
              }}>
              <span ref={toggleSkin} className="ll-icon-button absolute inset-0 rounded-2xl text-white">
                <IconChevronDown className="h-6 w-6" />
              </span>
            </button>
          </div>
        )}
        <div id="lorelens-result-sheet" ref={shell} inert={!isOpen} aria-hidden={!isOpen}
          className={`ll-sheet-material relative h-full overflow-hidden rounded-t-[2rem] border-t ${isOpen ? 'pointer-events-auto' : ''} ${cardBg}`}>
            <div data-result-drawer-handle aria-hidden="true"
              className="ll-drag-handle absolute inset-x-0 top-0 z-10 flex h-9 cursor-grab items-center justify-center active:cursor-grabbing"
              onPointerDown={event => {
                if (quiet || !event.isPrimary || event.button !== 0) return;
                progress.stop();
                drag.current = { pointer: event.pointerId, y: event.clientY, lastY: event.clientY, time: performance.now(), velocity: 0, start: progress.get() };
                event.currentTarget.setPointerCapture(event.pointerId);
              }}
              onPointerMove={event => {
                const g = drag.current;
                if (!g || event.pointerId !== g.pointer) return;
                const now = performance.now();
                if (now > g.time) g.velocity = (event.clientY - g.lastY) * 1000 / Math.max(8, now - g.time);
                g.lastY = event.clientY;
                g.time = now;
                progress.set(Math.max(0, Math.min(1, g.start - (event.clientY - g.y) / travel.current)));
              }}
              onPointerUp={event => endDrag(event)} onPointerCancel={event => endDrag(event, true)}
              onLostPointerCapture={event => endDrag(event, true)}>
              <div className="h-1 w-10 rounded-full bg-[var(--ll-border-strong)]" />
            </div>
            <div ref={content} className="no-scrollbar h-full overflow-y-auto overflow-x-hidden overscroll-contain">
              <div className="relative space-y-7 px-6 pb-[max(3rem,env(safe-area-inset-bottom))] pt-10 sm:px-8">
                
                {/* Header: Title & Actions */}
                <div className="flex items-start justify-between gap-5">
                    <div className="min-w-0">
                        <p className={`mb-3 font-mono text-[9px] uppercase tracking-[0.22em] ${textMuted}`}>01 · {source ? t('field.explore') : result.certainty ? t('field.' + result.certainty) : t('result.essence')}</p>
                        <h2 id="lorelens-result-title" tabIndex={-1} className={`outline-none font-serif text-[clamp(2.65rem,11vw,4rem)] font-normal leading-[0.94] tracking-[-0.04em] [overflow-wrap:anywhere] ${textMain}`}>
                            {result.title}
                        </h2>
                    </div>
                    <div className="mt-1 flex shrink-0 gap-2">
                        {showAudioPlayer && (
                            <button 
                                aria-label={isLoadingAudio || isPlaying ? t('field.stop') : t('aria.readAloud')}
                                onClick={handlePlayAudio}
                                title={t("field.voiceNotice")}
                                className={`ll-pressable flex h-10 w-10 items-center justify-center rounded-xl border transition-[transform,background-color] duration-150 ${
                                    isPlaying ? 'border-[var(--ll-accent)] bg-[var(--ll-accent)] text-[var(--ll-on-accent)]' :
                                    isLoadingAudio ? 'border-[var(--ll-accent-border)] bg-[var(--ll-accent-soft)] text-[var(--ll-accent)]' :
                                    iconBtn
                                }`}
                            >
                                {isLoadingAudio ? (
                                    <div className="w-5 h-5 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                                ) : (
                                    isPlaying ? <span className="size-3 rounded-sm bg-current" /> : <IconSpeaker className="size-5" />
                                )}
                            </button>
                        )}
                        <button 
                            aria-label={t('aria.share')}
                            onClick={handleShare}
                            className={`ll-pressable flex h-10 w-10 items-center justify-center rounded-xl border transition-transform duration-150 ${iconBtn}`}
                        >
                            <IconShare className="w-5 h-5" />
                        </button>
                    </div>
                </div>

                {/* The Essence */}
                <div className="border-y border-[var(--ll-border)] py-5">
                    <p className={`text-[19px] font-semibold leading-relaxed tracking-[-0.015em] ${textMain}`}>
                        {result.essence}
                    </p>
                    {result.caveat && <p className="mt-3 border-s-2 border-[var(--ll-secondary)] ps-3 text-sm leading-relaxed text-[var(--ll-text-sub)]">{result.caveat}</p>}
                    {clues.length > 0 && image && <div className="ll-details" aria-label={t('field.clues')}>
                      {clues.map((clue, index) => <button type="button" key={index} className="ll-pressable max-w-full [overflow-wrap:anywhere]"
                        onClick={event => { setInspect(index); close(event.detail === 0); }}>
                        <span className="ll-focus-chip" aria-hidden="true">
                          <img draggable={false} alt="" src={image} style={{ transform: 'translate(-' + clue.x + '%, -' + clue.y + '%)' }}/>
                        </span>
                        {clue.label}
                        <svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="1.7" fill="none"><circle cx="10" cy="10" r="7"/><path d="m16 16 5 5M6 10h8m-4-4v8"/></svg>
                      </button>)}
                    </div>}
                </div>

                {/* Mirror Insight (Feature Highlight) */}
                <div className={`relative overflow-hidden rounded-[1.7rem] border p-6 ${mirrorBg}`}>
                    <div className="relative z-10">
                        <h3 className={`mb-5 flex items-center gap-3 font-mono text-[9px] font-medium uppercase tracking-[0.22em] ${mirrorText}`}>
                            <span className="h-px w-7 bg-current opacity-45"></span>
                            02 · {t('result.mirror')}
                        </h3>
                        <blockquote lang={resultLanguage || language} dir="auto"
                          className={`font-serif text-[1.45rem] italic leading-[1.38] tracking-[-0.02em] [text-wrap:pretty] [overflow-wrap:anywhere] ${mirrorText}`}>
                            “{result.mirrorInsight}”
                        </blockquote>
                    </div>
                </div>

                {/* Philosophy */}
                <div className="grid grid-cols-[2.6rem_1fr] gap-3">
                    <p className={`pt-1 font-mono text-[9px] tracking-[0.16em] ${textMuted}`}>03</p>
                    <div>
                    <h3 className={`mb-2 text-[11px] font-bold uppercase tracking-[0.16em] ${textMuted}`}>{t('result.philosophy')}</h3>
                    <p className={`text-[15px] leading-relaxed ${textSub}`}>
                        {result.philosophy}
                    </p>
                    </div>
                </div>

                {/* Quick Action */}
                <div className={`mt-8 flex items-start gap-4 rounded-[1.45rem] border p-5 ${actionBg}`}>
                    <div className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-current/20">
                         <svg className="w-3.5 h-3.5" fill="currentColor" viewBox="0 0 24 24"><path d="M8 5v14l11-7z"/></svg>
                    </div>
                    <div>
                        <h3 className={`mb-1 font-mono text-[9px] font-semibold uppercase tracking-[0.18em] opacity-70 ${actionText}`}>04 · {t('result.action')}</h3>
                        <p className={`text-[15px] font-semibold leading-relaxed ${actionText}`}>{result.quickAction}</p>
                        {mapUrl && (
                            <a 
                                href={mapUrl}
                                target="_blank" 
                                rel="noopener noreferrer"
                                className={`inline-block mt-3 text-sm font-medium underline underline-offset-4 ${actionText} hover:opacity-80`}
                            >
                                {t('map.openMaps')}
                            </a>
                        )}
                    </div>
                </div>
                <p className="text-xs leading-relaxed text-[var(--ll-text-sub)]">
                  {source ? t('field.sampleNote') : t('field.aiNote')}{' '}
                  {source && <a href={source} target="_blank" rel="noopener noreferrer" className="underline">{t('field.source')} ↗</a>}
                </p>
              </div>
            </div>
        </div>
      </div>
    </div>
  );
}

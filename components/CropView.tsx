import React, { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { cropToPixels, DEFAULT_CROP, updateCrop, type CropHandle } from '../domain/crop';

import type { ScanMode } from '../domain/model';
import type { PhotoOrigin } from '../utils/viewMotion';

interface CropViewProps {
  mode: ScanMode;
  onMode: (mode: ScanMode) => void;
  imageSrc: string;
  onConfirm: (croppedImage: string, origin?: PhotoOrigin) => void;
  onCancel: () => void;
}

interface RenderedImageRect {
  left: number;
  top: number;
  width: number;
  height: number;
}

export const CropView: React.FC<CropViewProps> = ({ imageSrc, onConfirm, onCancel, mode, onMode }) => {
  const { t } = useTranslation();
  const [crop, setCrop] = useState(DEFAULT_CROP);
  const [imageRect, setImageRect] = useState<RenderedImageRect>();
  const containerRef = useRef<HTMLDivElement>(null);
  const imageRef = useRef<HTMLImageElement>(null);
  const selectionRef = useRef<HTMLDivElement>(null);
  const drag = useRef<{ handle: CropHandle; x: number; y: number }>();

  const measure = () => {
    const container = containerRef.current;
    const image = imageRef.current;
    if (!container || !image?.naturalWidth || !image.naturalHeight) return;
    const bounds = container.getBoundingClientRect();
    const scale = Math.min(bounds.width / image.naturalWidth, bounds.height / image.naturalHeight);
    const width = image.naturalWidth * scale;
    const height = image.naturalHeight * scale;
    setImageRect({
      left: (bounds.width - width) / 2,
      top: (bounds.height - height) / 2,
      width,
      height,
    });
  };

  useEffect(() => {
    const observer = new ResizeObserver(measure);
    if (containerRef.current) observer.observe(containerRef.current);
    return () => observer.disconnect();
  }, []);

  const startDrag = (event: React.PointerEvent, handle: CropHandle) => {
    event.preventDefault();
    event.stopPropagation();
    event.currentTarget.setPointerCapture(event.pointerId);
    drag.current = { handle, x: event.clientX, y: event.clientY };
  };

  const moveDrag = (event: React.PointerEvent) => {
    if (!drag.current || !imageRect) return;
    event.preventDefault();
    const deltaX = (event.clientX - drag.current.x) / imageRect.width * 100;
    const deltaY = (event.clientY - drag.current.y) / imageRect.height * 100;
    const handle = drag.current.handle;
    setCrop((current) => updateCrop(current, handle, deltaX, deltaY));
    drag.current = { ...drag.current, x: event.clientX, y: event.clientY };
  };

  const stopDrag = () => { drag.current = undefined; };

  const useFullImage = (event: React.MouseEvent<HTMLButtonElement>) => {
    const image = imageRef.current;
    const container = containerRef.current;
    if (!imageRect || !container || !image?.naturalHeight) return onConfirm(imageSrc);
    const bounds = container.getBoundingClientRect();
    onConfirm(imageSrc, {
      box: new DOMRect(bounds.left + imageRect.left, bounds.top + imageRect.top, imageRect.width, imageRect.height),
      aspect: image.naturalWidth / image.naturalHeight,
      keyboard: event.detail === 0,
      backdrop: event.currentTarget.closest('section')?.cloneNode(true) as HTMLElement | undefined,
    });
  };

  const performCrop = (event: React.MouseEvent<HTMLButtonElement>) => {
    const image = imageRef.current;
    if (!image?.naturalWidth) return;
    const pixels = cropToPixels(crop, image.naturalWidth, image.naturalHeight);
    const canvas = document.createElement('canvas');
    canvas.width = pixels.width;
    canvas.height = pixels.height;
    const context = canvas.getContext('2d');
    if (!context) return;
    context.drawImage(
      image,
      pixels.x,
      pixels.y,
      pixels.width,
      pixels.height,
      0,
      0,
      pixels.width,
      pixels.height,
    );
    const box = selectionRef.current?.getBoundingClientRect();
    onConfirm(canvas.toDataURL('image/jpeg', 0.88), box && {
      box, aspect: pixels.width / pixels.height, keyboard: event.detail === 0,
      backdrop: event.currentTarget.closest('section')?.cloneNode(true) as HTMLElement | undefined,
    });
  };

  const nudge = (event: React.KeyboardEvent, handle: CropHandle) => {
    const directions: Record<string, [number, number]> = { ArrowLeft: [-1,0], ArrowRight: [1,0], ArrowUp: [0,-1], ArrowDown: [0,1] };
    const delta = directions[event.key];
    if (!delta) return;
    event.preventDefault();
    event.stopPropagation();
    setCrop(current => updateCrop(current, handle, ...delta));
  };

  const handles: Array<{ handle: CropHandle; className: string }> = [
    { handle: 'tl', className: '-left-4 -top-4' },
    { handle: 'tr', className: '-right-4 -top-4' },
    { handle: 'bl', className: '-bottom-4 -left-4' },
    { handle: 'br', className: '-bottom-4 -right-4' },
  ];

  return (
    <section className="ll-crop-layout absolute inset-0 z-50 flex flex-col bg-[#0b0b0a] text-white">
      <header className="flex shrink-0 items-center justify-between gap-2 px-4 pb-4 pt-[max(1rem,env(safe-area-inset-top))]">
        <button type="button" onClick={onCancel} className="ll-icon-button ll-pressable rounded-xl px-4 py-2.5 text-sm font-semibold">
          {t('common.back')}
        </button>
        <h2 className="font-mono text-[10px] font-medium uppercase tracking-[0.2em]">{t('crop.title')}</h2>
        <span className="w-16" />
      </header>

      <div
        ref={containerRef}
        className="relative min-h-0 flex-1 overflow-hidden touch-none"
        onPointerMove={moveDrag}
        onPointerUp={stopDrag}
        onPointerCancel={stopDrag}
      >
        <img
          ref={imageRef}
          src={imageSrc}
          alt={t('crop.sourceAlt')}
          onLoad={measure}
          className="h-full w-full select-none object-contain opacity-45"
          draggable={false}
        />

        {imageRect && (
          <div
            className="absolute"
            style={{ left: imageRect.left, top: imageRect.top, width: imageRect.width, height: imageRect.height }}
          >
            <div
              tabIndex={0}
              aria-label={t('crop.hint')}
              onKeyDown={event => nudge(event, 'move')}
              className="absolute cursor-move touch-none border border-[#f2efe6] shadow-[0_0_0_9999px_rgba(0,0,0,0.58)]"
              style={{ left: `${crop.x}%`, top: `${crop.y}%`, width: `${crop.width}%`, height: `${crop.height}%` }}
              onPointerDown={(event) => startDrag(event, 'move')}
            >
              <div ref={selectionRef} className="pointer-events-none absolute inset-0 overflow-hidden">
                <img
                  src={imageSrc}
                  alt=""
                  draggable={false}
                  className="absolute max-w-none select-none"
                  style={{
                    left: `-${crop.x / crop.width * 100}%`,
                    top: `-${crop.y / crop.height * 100}%`,
                    width: `${100 / crop.width * 100}%`,
                    height: `${100 / crop.height * 100}%`,
                  }}
                />
              </div>
              <div className="pointer-events-none absolute inset-0 grid grid-cols-3 grid-rows-3 opacity-35 [&>*]:border-white/70">
                <span className="border-e" /><span className="border-e" /><span />
                <span className="border-e border-t" /><span className="border-e border-t" /><span className="border-t" />
                <span className="border-e border-t" /><span className="border-e border-t" /><span className="border-t" />
              </div>
              {handles.map(({ handle, className }) => (
                <button
                  key={handle}
                  type="button"
                  aria-label={t('crop.resizeHandle')}
                  onKeyDown={event => nudge(event, handle)}
                  onPointerDown={(event) => startDrag(event, handle)}
                  className={`absolute z-10 h-9 w-9 touch-none rounded-full border-[9px] border-transparent bg-white bg-clip-padding shadow-lg ${className}`}
                />
              ))}
            </div>
          </div>
        )}
      </div>

      <footer className="mx-auto w-full max-w-xl shrink-0 px-4 pb-[max(1.2rem,env(safe-area-inset-bottom))] pt-3 text-center">
        <p className="mb-3 text-xs text-white/70">{t('crop.hint')}</p>
        <div className="mb-3 grid grid-cols-2 rounded-2xl bg-white/10 p-1">
          {(['standard', 'deep'] as const).map(option =>
            <button key={option} type="button" aria-pressed={mode === option} onClick={() => onMode(option)}
              className="rounded-xl px-1 py-2 text-sm font-medium text-white/70 aria-pressed:bg-white aria-pressed:text-black">
              {t('field.' + option)}
            </button>)}
        </div>
        <p className="mb-3 text-xs text-white/70">{t('field.' + mode + 'Hint')}</p>
        <div className="grid grid-cols-2 gap-3">
          <button type="button" disabled={!imageRect} onClick={useFullImage} className="ll-pressable rounded-2xl border border-white/40 px-2 py-3 font-medium">
            {t('crop.useFullImage')}
          </button>
          <button type="button" disabled={!imageRect} onClick={performCrop} className="ll-primary-action rounded-2xl bg-[var(--ll-accent)] px-2 py-3 font-semibold text-[var(--ll-on-accent)]">
            {t('crop.analyze')}
          </button>
        </div>
      </footer>
    </section>
  );
};

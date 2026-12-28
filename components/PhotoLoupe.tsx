import React, { useLayoutEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { DecipherResult } from '../types';

interface Point { x: number; y: number }
const bound = (n: number, min: number, max: number) => Math.max(min, Math.min(max, n));

// Both the viewfinder and the movable lens sample the same photo. Position the
// original pixels at the center of the lens independent of cover/contain cropping.
export function Lens({ image, point, zoom, width }: { image: string; point: Point; zoom: number; width: string }) {
  return <span className="ll-glass" aria-hidden="true">
    <img src={image} draggable={false} alt="" style={{
      width: `calc(${width} * ${zoom})`,
      transform: `translate(${-point.x}%, ${-point.y}%)`,
    }} />
    <i/><i/><i/><i/>
  </span>;
}

export function PhotoLoupe({ image, clues, initial, onDismiss }: {
  image: string;
  clues: NonNullable<DecipherResult['clues']>;
  initial: number;
  onDismiss: () => void;
}) {
  const { t } = useTranslation();
  const [selected, setSelected] = useState(initial);
  const [point, setPoint] = useState<Point>(clues[initial]);
  const [aspect, setAspect] = useState(1.5);
  const [dragging, setDragging] = useState(false);
  const glass = useRef<HTMLButtonElement>(null);
  const drag = useRef<{ id: number; dx: number; dy: number } | null>(null);
  const choose = (index: number) => {
    setSelected(index);
    setPoint(clues[index]);
  };
  useLayoutEffect(() => { glass.current?.focus({ preventScroll: true }); }, []);
  const move = (x: number, y: number) => setPoint({ x: bound(x, 0, 100), y: bound(y, 0, 100) });

  return (
    <div className="ll-loupe" onKeyDown={event => {
      if (event.key === 'Escape') { event.preventDefault(); onDismiss(); }
    }}>
      <img src={image} className="ll-loupe-ambient" aria-hidden="true" alt="" />
      <div className="ll-inspect">
        <div className="ll-frame" dir="ltr" style={{ aspectRatio: aspect, width: `min(100cqw, ${aspect * 100}cqh)` }}
          onPointerDown={event => {
            if (!event.isPrimary || event.button !== 0) return;
            const rect = event.currentTarget.getBoundingClientRect();
            const onGlass = glass.current?.contains(event.target as Node);
            const dx = onGlass ? event.clientX - rect.x - rect.width * point.x / 100 : 0;
            const dy = onGlass ? event.clientY - rect.y - rect.height * point.y / 100 : 0;
            if (!onGlass) move((event.clientX - rect.x) / rect.width * 100, (event.clientY - rect.y) / rect.height * 100);
            event.currentTarget.setPointerCapture(event.pointerId);
            drag.current = { id: event.pointerId, dx, dy };
            setDragging(true);
          }}
          onPointerMove={event => {
            if (drag.current?.id !== event.pointerId) return;
            const rect = event.currentTarget.getBoundingClientRect();
            move((event.clientX - rect.x - drag.current.dx) / rect.width * 100,
              (event.clientY - rect.y - drag.current.dy) / rect.height * 100);
          }}
          onLostPointerCapture={() => { setDragging(false); drag.current = null; }}>
          <img alt={clues[selected].label} draggable={false} src={image}
            onLoad={event => setAspect(event.currentTarget.naturalWidth / event.currentTarget.naturalHeight)} />
          <button type="button" ref={glass} className="ll-loupe-control" aria-label={t('field.clues')}
            data-dragging={dragging}
            onKeyDown={event => {
              const dir = { ArrowUp: [0,-1], ArrowDown: [0,1], ArrowLeft: [-1,0], ArrowRight: [1,0] }[event.key];
              if (!dir) return;
              event.preventDefault();
              move(point.x + 2 * dir[0], point.y + 2 * dir[1]);
            }}
            onClick={event => { if (event.detail === 0) choose(selected); }}
            style={{ left: `clamp(0% + var(--ll-radius), ${point.x}%, 100% - var(--ll-radius))`,
              top: `clamp(0% + var(--ll-radius), ${point.y}%, 100% - var(--ll-radius))` }}>
            <Lens image={image} point={point} zoom={3} width="100cqw" />
          </button>
        </div>
      </div>
      <div className="ll-photo-material ll-detail-card">
        <div className="ll-clue-list">
          {clues.map((clue, i) => <button type="button" key={i} aria-pressed={selected === i}
            onClick={() => choose(i)}><span>0{i+1}</span> {clue.label}</button>)}
        </div>
        <p key={selected} aria-live="polite" className="ll-panel-enter">{clues[selected].detail}</p>
      </div>
    </div>
  );
}

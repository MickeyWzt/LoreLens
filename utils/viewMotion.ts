import type React from 'react';
import { useSyncExternalStore } from 'react';
import { flushSync } from 'react-dom';

const motionQuery = '(prefers-reduced-motion: reduce)';
const systemReduced = () => Boolean(window.matchMedia?.(motionQuery).matches);

function observeSystemMotion(notify: () => void) {
  const media = window.matchMedia?.(motionQuery);
  media?.addEventListener?.('change', notify);
  return () => media?.removeEventListener?.('change', notify);
}

export function useSystemReducedMotion() {
  return useSyncExternalStore(observeSystemMotion, systemReduced, () => false);
}

export function reducedMotion() {
  return document.documentElement.classList.contains('reduce-motion') || systemReduced();
}

export function motionTime(phone: number, desktop: number, keyboard = false) {
  const touch = window.matchMedia?.('(pointer: coarse), (max-width: 639px)').matches;
  return reducedMotion() ? 140 : Math.round((touch ? phone : desktop) * (keyboard ? 0.65 : 1));
}

export function animateOpacity(element: Element | null, duration: number, late = false) {
  return element?.animate?.(
    late ? [{ opacity: 0 }, { opacity: 0, offset: 0.48 }, { opacity: 1 }] : [{ opacity: 0 }, { opacity: 1 }],
    { duration, easing: 'linear' },
  );
}

export interface PhotoOrigin {
  box: DOMRect;
  aspect: number;
  keyboard: boolean;
  backdrop?: HTMLElement;
}

// The moving bitmap is always uniformly scaled; the frame clips a different portion at each end.
export function revealCrop(frame: HTMLElement, image: HTMLImageElement, origin: PhotoOrigin) {
  const end = frame.getBoundingClientRect();
  if (!origin.box.width || !end.width || !end.height || !image.animate) return;
  const duration = motionTime(360, 240, origin.keyboard);
  const backdrop = origin.backdrop;
  if (backdrop) {
    backdrop.inert = true;
    backdrop.setAttribute('aria-hidden', 'true');
    backdrop.style.pointerEvents = 'none';
    backdrop.style.zIndex = '0';
    frame.before(backdrop);
    const exit = backdrop.animate([{ opacity: 1 }, { opacity: 0 }], {
      duration: reducedMotion() ? duration : duration * 0.32, fill: 'forwards',
    });
    exit.onfinish = () => backdrop.remove();
  }
  if (reducedMotion()) {
    const fade = animateOpacity(image, duration);
    return () => { fade?.cancel(); backdrop?.remove(); };
  }

  const start = origin.box;
  const width = Math.max(end.width, end.height * origin.aspect);
  const height = width / origin.aspect;
  const scale = Math.max(start.width / width, start.height / height);
  const dx = start.left - end.left + (start.width - end.width) / 2;
  const dy = start.top - end.top + (start.height - end.height) / 2;
  const inset = [start.top - end.top, end.right - start.right, end.bottom - start.bottom, start.left - end.left];
  const timing = { duration, easing: getComputedStyle(frame).getPropertyValue('--ll-ease-out').trim() };

  // Both fixed dimensions describe the *uncropped* end bitmap. Only transform and clip animate.
  image.style.width = width + 'px';
  image.style.height = height + 'px';
  const zoom = image.animate([{ transform: `translate(${dx}px, ${dy}px) scale(${scale})` }, { transform: 'none' }], timing);
  const mask = frame.animate([{ clipPath: 'inset(' + inset.map(n => n + 'px').join(' ') + ')' }, { clipPath: 'inset(0px)' }], timing);
  function clear() {
    zoom.cancel();
    mask.cancel();
    backdrop?.remove();
    image.style.removeProperty('width');
    image.style.removeProperty('height');
    window.removeEventListener('resize', clear);
  }
  window.addEventListener('resize', clear, { once: true });
  zoom.onfinish = clear;
  return clear;
}

type SharedElements = Record<string, Element | null | undefined>;
type Scene = 'camera' | 'record' | 'recap' | 'list';
let interruptScene: (() => void) | undefined;

export function finishScene() {
  interruptScene?.();
}

// Assign names just for the two snapshots. A repeated action commits pending React state in order.
export function changeScene(kind: Scene, update: () => void, before: SharedElements, after: () => SharedElements, keyboard = false) {
  const root = document.documentElement;
  // The UA normally starts at the previous layout's endpoint. On a reversal, start at the
  // position that is actually on screen, including a partly expanded capsule or list row.
  const interrupted = new Map<string, Keyframe>();
  if (interruptScene && !reducedMotion()) {
    for (const [key, node] of Object.entries(before)) {
      if (!node) continue;
      const pseudo = '::view-transition-group(ll-' + key + ')';
      const { transform, width, height } = getComputedStyle(root, pseudo);
      if (transform !== 'none' && parseFloat(width) > 0) interrupted.set(pseudo, { transform, width, height });
    }
  }
  interruptScene?.();
  if (typeof document.startViewTransition !== 'function') {
    flushSync(update);
    after();
    return;
  }

  const named = new Set<HTMLElement | SVGElement>();
  const opacityOnly = reducedMotion();
  const cornerVariables: string[] = [];
  function name(elements: SharedElements, endpoint: 'from' | 'to') {
    if (opacityOnly) return;
    for (const [key, node] of Object.entries(elements)) {
      if (!(node instanceof HTMLElement || node instanceof SVGElement)) continue;
      if (['photo', 'lens', 'ring', 'sheet'].includes(key)) {
        const css = getComputedStyle(node);
        const box = node.getBoundingClientRect();
        const limit = Math.min(box.width, box.height) / 2;
        const corners = [css.borderTopLeftRadius, css.borderTopRightRadius, css.borderBottomRightRadius, css.borderBottomLeftRadius]
          .map(radius => Math.min(limit, radius.endsWith('%') ? limit * parseFloat(radius) / 50 : parseFloat(radius) || 0) + 'px');
        const prop = '--ll-' + key + '-' + endpoint;
        root.style.setProperty(prop, corners.join(' '));
        cornerVariables.push(prop);
      }
      node.style.viewTransitionName = 'll-' + key;
      named.add(node);
    }
  }
  function unname() {
    for (const node of named) node.style.removeProperty('view-transition-name');
    named.clear();
  }
  const firstTitle = before.title?.getBoundingClientRect();
  const firstTitleSize = before.title ? parseFloat(getComputedStyle(before.title).fontSize) : 0;
  root.dataset.llScene = kind;
  if (opacityOnly) root.dataset.llQuiet = '';
  const duration = kind === 'record' ? motionTime(480, 320, keyboard)
    : kind === 'recap' ? motionTime(450, 300, keyboard)
    : kind === 'list' ? motionTime(230, 150, keyboard) : motionTime(360, 240, keyboard);
  root.style.setProperty('--ll-scene-time', duration + 'ms');
  name(before, 'from');
  let applied = false;
  const commit = () => {
    if (applied) return;
    applied = true;
    unname();
    flushSync(update);
    const next = after();
    name(next, 'to');
    if (firstTitle && next.title) {
      const last = next.title.getBoundingClientRect();
      const scale = firstTitleSize / parseFloat(getComputedStyle(next.title).fontSize);
      // Use the destination glyphs once. Cropping at the source preserves a single-line row.
      root.style.setProperty('--ll-title-from', `translate(${firstTitle.x}px, ${firstTitle.y}px) scale(${scale})`);
      root.style.setProperty('--ll-title-to', `translate(${last.x}px, ${last.y}px)`);
      root.style.setProperty('--ll-title-clip', `inset(0 0 ${Math.max(0, last.height - firstTitle.height / scale)}px 0)`);
    }
  };
  const transition = document.startViewTransition(commit);
  const clear = () => {
    if (interruptScene !== stop) return;
    unname();
    delete root.dataset.llScene;
    delete root.dataset.llQuiet;
    for (const prop of [...cornerVariables, '--ll-title-from', '--ll-title-to', '--ll-title-clip']) root.style.removeProperty(prop);
    root.style.removeProperty('--ll-scene-time');
    window.removeEventListener('resize', stop);
    interruptScene = undefined;
  };
  function stop() {
    commit();
    transition.skipTransition();
    clear();
  }
  interruptScene = stop;
  window.addEventListener('resize', stop, { once: true });
  void transition.ready.then(() => {
    if (!interrupted.size || interruptScene !== stop) return;
    for (const animation of document.getAnimations()) {
      const effect = animation.effect;
      if (!(effect instanceof KeyframeEffect)) continue;
      const first = interrupted.get(effect.pseudoElement || '');
      if (!first) continue;
      const frames = effect.getKeyframes();
      if (frames.length) {
        Object.assign(frames[0], first);
        effect.setKeyframes(frames);
      }
    }
  }).catch(() => {}); // Skipping an in-flight transition rejects ready.
  void transition.finished.then(clear, clear);
}

// Keep keyboard navigation inside a modal, including when focus starts on a programmatically focused heading.
export function dialogKeys(event: React.KeyboardEvent<HTMLElement>, close: () => void) {
  if (event.key === 'Escape') {
    event.preventDefault();
    close();
    return;
  }
  if (event.key !== 'Tab') return;
  const controls = Array.from<HTMLElement>(event.currentTarget.querySelectorAll<HTMLElement>(
    'button:not(:disabled), a[href], [tabindex="0"]',
  )).filter(el => !el.closest('[inert], [hidden], [aria-hidden="true"]'));
  if (!controls.length) return;
  if (event.shiftKey && (document.activeElement === controls[0] || !controls.includes(document.activeElement as HTMLElement))) {
    event.preventDefault();
    controls[controls.length - 1].focus();
  } else if (!event.shiftKey && document.activeElement === controls[controls.length - 1]) {
    event.preventDefault();
    controls[0].focus();
  }
}

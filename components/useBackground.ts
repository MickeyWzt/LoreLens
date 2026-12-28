import { useEffect, useState } from 'react';
import type { BackgroundPhoto, BackgroundQuery } from '../domain/background';
import { coverSchedule, getBackground } from '../services/backgroundService';

interface Cover {
  photo: BackgroundPhoto;
  slot: BackgroundQuery['timeBucket'];
  area?: string;
}

export function useBackground(enabled: boolean, area?: string, locating = false) {
  const [cover, setCover] = useState<Cover>();
  useEffect(() => {
    if (!enabled) return;
    const landscape = window.matchMedia?.('(orientation: landscape)');
    let timer: ReturnType<typeof setTimeout>;
    let revision = 0;
    const refresh = async () => {
      const current = ++revision;
      clearTimeout(timer);
      if (document.hidden) return;
      const now = new Date();
      const { request, next } = coverSchedule(now, landscape?.matches ?? false, area);
      timer = setTimeout(refresh, next.getTime() - now.getTime() + 50);
      const photo = await getBackground(request);
      if (current !== revision) return;
      setCover(photo ? { photo, slot: request.timeBucket, area } : undefined);
    };
    const resume = () => {
      clearTimeout(timer);
      // Allow a quick fix to avoid a duplicate global request, but never block on a permission prompt.
      if (locating && !area) timer = setTimeout(refresh, 1800);
      else void refresh();
    };
    landscape?.addEventListener?.('change', resume);
    window.addEventListener('online', resume);
    window.addEventListener('pageshow', resume);
    document.addEventListener('visibilitychange', resume);
    resume();
    return () => {
      ++revision;
      clearTimeout(timer);
      landscape?.removeEventListener?.('change', resume);
      window.removeEventListener('online', resume);
      window.removeEventListener('pageshow', resume);
      document.removeEventListener('visibilitychange', resume);
    };
  }, [enabled, area, locating]);
  return enabled && cover?.area === area ? cover : undefined;
}

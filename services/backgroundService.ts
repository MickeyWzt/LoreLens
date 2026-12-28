import { areaName, backgroundPhoto, type BackgroundPhoto, type BackgroundQuery } from '../domain/background';

const pending = new Map<string, Promise<BackgroundPhoto | null>>();
const cacheName = (request: BackgroundQuery) => 'lorelens_cover_v3:' + request.orientation;

export function coverSchedule(now: Date, landscape: boolean, area?: string) {
  // Use the viewer's clock, including local midnight and daylight saving changes.
  const hour = now.getHours();
  const next = new Date(now);
  next.setHours([5, 12, 17, 20, 24].find(h => h > hour)!, 0, 0, 0);
  const request: BackgroundQuery = {
    query: areaName.safeParse(area).data || 'world',
    timeBucket: hour < 5 || hour >= 20 ? 'night' : hour < 12 ? 'morning' : hour < 17 ? 'afternoon' : 'evening',
    orientation: landscape ? 'landscape' : 'portrait',
    day: [now.getFullYear(), now.getMonth() + 1, now.getDate()].map(n => String(n).padStart(2, '0')).join('-'),
  };
  return { request, next };
}

export function getBackground(request: BackgroundQuery, fetchImpl: typeof fetch = fetch): Promise<BackgroundPhoto | null> {
  const key = new URLSearchParams(request).toString();
  const slot = cacheName(request);
  // One URL and its credits per orientation for this tab. Never proxy or persist photo bytes.
  try {
    const cached = JSON.parse(sessionStorage.getItem(slot) || 'null');
    if (cached?.key === key) {
      const photo = backgroundPhoto.safeParse(cached.photo);
      if (photo.success) return Promise.resolve(photo.data);
    }
  } catch { /* Storage is optional. */ }
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return Promise.resolve(null);
  const hit = pending.get(key);
  if (hit) return hit;
  const task = (async () => {
    try {
      const response = await fetchImpl('/api/background?' + key, { signal: AbortSignal.timeout(10_000) });
      if (!response.ok || response.status === 204) return null;
      const photo = backgroundPhoto.safeParse((await response.json()).data);
      if (!photo.success) return null;
      try { sessionStorage.setItem(slot, JSON.stringify({ key, photo: photo.data })); } catch { /* optional */ }
      return photo.data;
    } catch {
      return null;
    }
  })().finally(() => pending.delete(key));
  pending.set(key, task);
  return task;
}

export async function trackBackgroundDownload(location: string, fetchImpl: typeof fetch = fetch): Promise<void> {
  await fetchImpl('/api/background/download', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ downloadLocation: location }),
    keepalive: true,
  }).catch(() => undefined);
}

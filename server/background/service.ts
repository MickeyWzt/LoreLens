import {
  backgroundPhoto, downloadLocation, unsplashLink, type BackgroundPhoto, type BackgroundQuery,
} from '../../domain/background';

interface BackgroundServiceOptions {
  accessKey?: string;
  fetchImpl?: typeof fetch;
  now?: () => number;
}

interface SearchResult {
  description?: string;
  alt_description?: string;
  urls?: { regular?: string; raw?: string };
  links?: { download_location?: string };
  user?: { name?: string; links?: { html?: string } };
}

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
const light: Record<BackgroundQuery['timeBucket'], [string, string]> = {
  morning: ['sunrise', 'old town sunrise'],
  afternoon: ['architecture', 'historic architecture'],
  evening: ['sunset', 'city skyline sunset'],
  night: ['night cityscape', 'city blue hour'],
};

// Rank only the captions already returned by search. Never send photos to a model.
const scene = /\b(city|cityscape|building|bridge|skyline|tower|skyscraper|street|architecture|temple|rooftop|village|town|river|harbor|lake|canal|mountain)s?\b/i;
const mood = {
  morning: /sunrise|morning|dawn|mist|first light/i,
  afternoon: /daytime|sunny|sunlight|blue sky|afternoon|daylight/i,
  evening: /evening|sunset|golden hour|dusk/i,
  night: /night|illuminated|blue hour|twilight|dusk|city lights/i,
};

function candidates(results: SearchResult[], { timeBucket, orientation }: BackgroundQuery) {
  const ranked = results.flatMap(item => {
    const text = [item?.alt_description, item?.description].join(' ');
    const score = Number(scene.test(text)) + Number(mood[timeBucket].test(text));
    return asPhoto(item, orientation).map(photo => ({ photo, score }));
  });
  const best = ranked.filter(p => p.score === 2);
  const relevant = ranked.filter(p => p.score > 0);
  return (best.length >= 3 ? best : relevant.length >= 2 ? relevant : ranked).map(p => p.photo);
}

function asPhoto(photo: SearchResult, orientation: BackgroundQuery['orientation']) {
  const valid = backgroundPhoto.safeParse({
    imageUrl: photo?.urls?.raw || photo?.urls?.regular,
    downloadLocation: photo?.links?.download_location,
    photographer: photo?.user?.name,
    photographerUrl: photo?.user?.links?.html,
  });
  if (!valid.success) return [];
  const data = valid.data;
  // Preserve Unsplash's ixid and other attribution parameters on the original CDN URL.
  if (photo.urls?.raw) {
    const url = new URL(data.imageUrl);
    url.searchParams.set('w', orientation === 'landscape' ? '2048' : '1080');
    url.searchParams.set('fit', 'max');
    url.searchParams.set('q', '82');
    url.searchParams.set('auto', 'format');
    data.imageUrl = url.href;
  }
  data.photographerUrl = unsplashLink(data.photographerUrl);
  return [data];
}

export function createBackgroundService({
  accessKey, fetchImpl = fetch, now = Date.now,
}: BackgroundServiceOptions = {}) {
  // Cache only photo metadata. Many users can share one set regardless of their local date.
  const cache = new Map<string, { photos: BackgroundPhoto[]; expires: number }>();
  const pending = new Map<string, Promise<BackgroundPhoto[]>>();
  let pauseSearchUntil = 0;
  let pauseAllUntil = 0;

  async function request(url: URL) {
    const response = await fetchImpl(url, {
      headers: { Authorization: `Client-ID ${accessKey}`, 'Accept-Version': 'v1' },
      redirect: 'error',
      signal: AbortSignal.timeout(4500),
    });
    const limit = Number(response.headers.get('x-ratelimit-limit'));
    const left = response.headers.get('x-ratelimit-remaining');
    if (left !== null && limit > 0 && Number(left) <= Math.ceil(limit * 0.05)) {
      pauseSearchUntil = Math.max(pauseSearchUntil, now() + 10 * MINUTE);
    }
    if ([401, 403, 429].includes(response.status) || (left !== null && Number(left) === 0)) {
      const retry = response.headers.get('retry-after');
      const until = retry && /^\d+$/.test(retry) ? now() + Number(retry) * 1000 : Date.parse(retry || '');
      pauseAllUntil = Math.max(pauseAllUntil, until > now() ? until : now() + 15 * MINUTE);
    }
    return response;
  }

  async function search(terms: string, selection: BackgroundQuery) {
    const url = new URL('https://api.unsplash.com/search/photos');
    url.search = new URLSearchParams({
      query: terms, orientation: selection.orientation, per_page: '12', content_filter: 'high',
    }).toString();
    const response = await request(url);
    if (!response.ok) throw new Error('Photo search unavailable');
    const { results } = await response.json() as { results: SearchResult[] };
    return candidates(results, selection);
  }

  async function pool(terms: string, selection: BackgroundQuery) {
    const key = selection.orientation + ':' + terms;
    const hit = cache.get(key);
    if (hit && hit.expires > now()) {
      cache.delete(key);
      cache.set(key, hit);
      return hit.photos;
    }
    const existing = pending.get(key);
    if (existing) return existing;
    const recent = hit && hit.expires + DAY > now() ? hit.photos : [];
    if (now() < Math.max(pauseSearchUntil, pauseAllUntil) || pending.size >= 6) return recent;

    const task = search(terms, selection).then(photos => {
      cache.delete(key);
      cache.set(key, { photos, expires: now() + (photos.length ? DAY : 30 * MINUTE) });
      if (cache.size > 256) cache.delete(cache.keys().next().value!);
      return photos;
    }).catch(() => {
      // Avoid an outage causing each visitor to start a new search.
      pauseSearchUntil = Math.max(pauseSearchUntil, now() + MINUTE);
      return recent;
    }).finally(() => pending.delete(key));
    pending.set(key, task);
    return task;
  }

  return {
    async getBackground(selection: BackgroundQuery): Promise<BackgroundPhoto | null> {
      if (!accessKey) return null;
      const { query, timeBucket, day } = selection;
      const area = query.trim().toLowerCase().replace(/\s+/g, ' ');
      const [localLight, globalTheme] = light[timeBucket];
      let photos = area === 'world' ? [] : await pool(area + ' ' + localLight, selection);
      if (!photos.length) photos = await pool(globalTheme, selection);
      if (!photos.length) return null;
      const dayNumber = Math.floor(Date.parse(day) / DAY);
      return photos[((dayNumber % photos.length) + photos.length) % photos.length];
    },

    async trackDownload(location: string): Promise<void> {
      if (!downloadLocation.safeParse(location).success) {
        throw Object.assign(new Error('Invalid Unsplash download URL'), { status: 400 });
      }
      if (!accessKey || now() < pauseAllUntil) return;
      const response = await request(new URL(location));
      await response.body?.cancel();
      if (!response.ok) throw Object.assign(new Error('Download tracking unavailable'), { status: 502 });
    },
  };
}

export type BackgroundService = ReturnType<typeof createBackgroundService>;

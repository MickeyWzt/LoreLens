import { locationSnapshotSchema, type LocationSnapshot } from '../../domain/model';
import { areaName } from '../../domain/background';
import { ProxyAgent } from 'undici';
import { nearbyCity } from './nearby';

interface LocationServiceOptions {
  ipLocationUrl?: string;
  geocoderProxy?: string;
  fetchImpl?: typeof fetch;
  now?: () => number;
}

interface ReverseResult {
  label?: string;
  nearbyCity?: string;
  coverArea?: string;
}

// Never derive the search from a street address, POI, GPS pair or EXIF label.
const firstArea = (...values: unknown[]) => values.map(v => areaName.safeParse(v).data).find(Boolean);

const CHINA_MUNICIPALITIES: Record<string, { en: string; zh: string }> = {
  'CN-BJ': { en: 'Beijing', zh: '北京' },
  'CN-SH': { en: 'Shanghai', zh: '上海' },
  'CN-TJ': { en: 'Tianjin', zh: '天津' },
  'CN-CQ': { en: 'Chongqing', zh: '重庆' },
};

export function createLocationService({
  ipLocationUrl,
  geocoderProxy,
  fetchImpl = fetch,
  now = Date.now,
}: LocationServiceOptions = {}) {
  const reverseCache = new Map<string, Promise<ReverseResult>>();
  const dispatcher = geocoderProxy ? new ProxyAgent(geocoderProxy) : undefined;
  let nextRequest = 0;
  let cooldown = 0;

  return {
    reverse(lat: number, lng: number, language: string): Promise<ReverseResult> {
      const key = `${lat.toFixed(4)},${lng.toFixed(4)},${language}`;
      const existing = reverseCache.get(key);
      if (existing) return existing;

      // The public Nominatim endpoint allows one request per second per application.
      const at = now();
      const delay = Math.max(0, nextRequest - at);
      if (delay > 2000 || at < cooldown) return Promise.resolve(nearbyCity(lat, lng, language));
      nextRequest = at + delay + 1050;
      const pending = (async () => {
        if (delay > 0) await new Promise(resolve => setTimeout(resolve, delay));
        const url = new URL('https://nominatim.openstreetmap.org/reverse');
        url.search = new URLSearchParams({
          format: 'json',
          lat: String(lat),
          lon: String(lng),
          zoom: '18',
          addressdetails: '1',
          'accept-language': language,
        }).toString();
        const response = await fetchImpl(url, {
          headers: { 'User-Agent': 'LoreLens/8.0 (https://github.com/MickeyWzt/LoreLens)' },
          ...(dispatcher && { dispatcher }),
          signal: AbortSignal.timeout(5_000),
        });
        if (!response.ok) {
          throw Object.assign(new Error(`Reverse geocoding failed: ${response.status}`), {
            status: response.status,
          });
        }
        const payload = await response.json() as {
          display_name?: string;
          name?: string;
          address?: Record<string, string>;
        };
        const address = payload.address || {};
        const city = address.city || address.town || address.village || address.county;
        const municipality = CHINA_MUNICIPALITIES[(address['ISO3166-2-lvl4'] || '').toUpperCase()];
        const region = address.state || address.region || (municipality
          ? (language.toLowerCase().startsWith('zh') ? municipality.zh : municipality.en)
          : undefined);
        const country = address.country;
        const label = [...new Set([payload.name, city, region, country].filter(Boolean))].join(', ')
          || payload.display_name;
        if (!label) throw Object.assign(new Error('Reverse geocoding returned no label'), { status: 502 });
        return { label, coverArea: firstArea(municipality?.en, address.city, address.town, region, country) };
      })().catch((error) => {
        reverseCache.delete(key);
        cooldown = now() + (error?.status === 429 ? 60_000 : 15_000);
        if (process.env.NODE_ENV !== 'test') {
          const reason = error?.cause?.code || error?.status || error?.name;
          console.warn(JSON.stringify({ event: 'geocoder_fallback', reason }));
        }
        return nearbyCity(lat, lng, language);
      });

      reverseCache.set(key, pending);
      if (reverseCache.size > 500) reverseCache.delete(reverseCache.keys().next().value!);
      return pending;
    },

    async locateIp(): Promise<LocationSnapshot | null> {
      if (!ipLocationUrl) return null;
      const response = await fetchImpl(ipLocationUrl, { signal: AbortSignal.timeout(5_000) });
      if (!response.ok) {
        throw Object.assign(new Error(`IP location failed: ${response.status}`), { status: response.status });
      }
      const payload = await response.json() as Record<string, unknown>;
      const lat = Number(payload.lat ?? payload.latitude);
      const lng = Number(payload.lng ?? payload.lon ?? payload.longitude);
      if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
      const label = [payload.city, payload.regionName ?? payload.region, payload.country]
        .filter((value) => typeof value === 'string' && value.trim())
        .join(', ');
      return locationSnapshotSchema.parse({
        lat,
        lng,
        label: label || undefined,
        coverArea: firstArea(payload.city, payload.regionName, payload.region, payload.country),
        source: 'ip',
        approximate: true,
        capturedAt: now(),
      });
    },
  };
}

export type LocationService = ReturnType<typeof createLocationService>;

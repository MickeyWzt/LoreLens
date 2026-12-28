import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { areaName } from '../../domain/background';

type Place = [latitude: number, longitude: number, km: number, name: string, translations: Record<string, string>];
let places: Place[] | undefined;

// Natural Earth 1:10m, v5.1.2. No user data or additional network request is needed.
// This is a proximity hint. Never treat a city center as the person's address.
export function nearbyCity(latitude: number, longitude: number, language: string) {
  places ??= JSON.parse(gunzipSync(readFileSync('server/location/places.json.gz')).toString()) as Place[];
  const east = 111.32 * Math.cos(latitude * Math.PI / 180);
  let closest: Place | undefined;
  let distance = Infinity;
  for (const place of places) {
    const [lat, lon, radius] = place;
    const dy = (lat - latitude) * 111.32;
    if (Math.abs(dy) > radius) continue;
    const delta = Math.abs(longitude - lon);
    const km = Math.hypot(dy, Math.min(delta, 360 - delta) * east);
    if (km <= radius && km < distance) {
      closest = place;
      distance = km;
    }
  }
  if (!closest) return {};
  const [, , , name, translations] = closest;
  return { nearbyCity: translations[language] || name, coverArea: areaName.safeParse(name).data };
}

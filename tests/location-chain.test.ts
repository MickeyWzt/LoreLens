import { describe, expect, test, vi } from 'vitest';

async function loadLocation() {
  return import('../services/locationService').catch(() => null);
}

const denied = { code: 1, message: 'denied' };

describe('location fallback chain', () => {
  test('never labels an imported photo with a nearby city', async () => {
    const { addLocationLabel } = await import('../services/locationService');
    const reverse = vi.fn().mockImplementation(async () => Response.json({ data: { nearbyCity: '北京', coverArea: 'Beijing' } }));
    const fix = { lat: 39.88, lng: 116.4, capturedAt: Date.now(), approximate: false, source: 'gps' } as const;
    expect(await addLocationLabel(fix, 'zh', reverse)).toMatchObject({ ...fix, nearbyCity: '北京' });
    const exif = { ...fix, source: 'exif' } as const;
    expect(await addLocationLabel(exif, 'zh', reverse)).toEqual(exif);
  });
  test('does not bypass an explicit denial with an old position or IP lookup', async () => {
    const { resolveLocation, createMemoryStorage, LOCATION_CACHE_KEY } = await import('../services/locationService');
    const storage = createMemoryStorage();
    storage.setItem(LOCATION_CACHE_KEY, JSON.stringify({ source: 'gps', lat: 1, lng: 1, approximate: false, capturedAt: Date.now() }));
    const getCurrentPosition = vi.fn((_success, failure) => failure(denied));
    const fetchImpl = vi.fn();
    const result = await resolveLocation({ geolocation: { getCurrentPosition }, storage, fetchImpl });
    expect(result).toMatchObject({ source: 'none', issue: 'denied' });
    expect(getCurrentPosition).toHaveBeenCalledOnce();
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  test('rejects an old cache entry and reports a timeout', async () => {
    const { resolveLocation, createMemoryStorage, LOCATION_CACHE_KEY } = await import('../services/locationService');
    const storage = createMemoryStorage();
    storage.setItem(LOCATION_CACHE_KEY, JSON.stringify({ source: 'gps', lat: 12, lng: 3, approximate: false, capturedAt: 1000 }));
    const location = await resolveLocation({
      storage, isOnline: false, geolocation: { getCurrentPosition: (_, fail) => fail({ code: 3 } as GeolocationPositionError) },
    });
    expect(location).toMatchObject({ issue: 'timeout', source: 'none' });
  });

  test('keeps a fix when storage is blocked and the place-name lookup fails', async () => {
    const { resolveLocation, createMemoryStorage, addLocationLabel } = await import('../services/locationService');
    const fix = await resolveLocation({
      geolocation: { getCurrentPosition: ok => ok({ coords: { latitude: 0, longitude: 0, accuracy: 20 } } as GeolocationPosition) },
      storage: { ...createMemoryStorage(), setItem() { throw new Error('Blocked'); } },
    });
    const labeled = await addLocationLabel(fix, 'en', vi.fn().mockRejectedValue(new Error('timeout')));
    expect(labeled).toMatchObject({ source: 'gps', lat: 0, lng: 0 });
  });

  test('retries with low accuracy after a high-accuracy failure', async () => {
    const module = await loadLocation();
    expect(module).not.toBeNull();
    if (!module) return;

    const getCurrentPosition = vi.fn()
      .mockImplementationOnce((_success, failure) => failure({ code: 3 }))
      .mockImplementationOnce((success) => success({
        coords: { latitude: 35.68, longitude: 139.76, accuracy: 1200 },
      }));
    const result = await module.resolveLocation({
      geolocation: { getCurrentPosition },
      storage: module.createMemoryStorage(),
      fetchImpl: vi.fn(),
      now: () => 1_000,
    });

    expect(getCurrentPosition).toHaveBeenCalledTimes(2);
    expect(result).toMatchObject({ source: 'gps', approximate: true, lat: 35.68, lng: 139.76 });
  });

  test('uses the last valid location before an IP lookup', async () => {
    const module = await loadLocation();
    expect(module).not.toBeNull();
    if (!module) return;

    const storage = module.createMemoryStorage();
    storage.setItem(module.LOCATION_CACHE_KEY, JSON.stringify({
      lat: 48.85,
      lng: 2.35,
      label: 'Paris',
      accuracy: 30,
      source: 'gps',
      approximate: false,
      capturedAt: 900,
    }));
    const fetchImpl = vi.fn();
    const result = await module.resolveLocation({
      geolocation: { getCurrentPosition: (_success, failure) => failure({ code: 2 }) },
      storage,
      fetchImpl,
      now: () => 1_000,
    });

    expect(result).toMatchObject({ source: 'cache', label: 'Paris' });
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  test('returns an explicit unavailable snapshot instead of Beijing', async () => {
    const module = await loadLocation();
    expect(module).not.toBeNull();
    if (!module) return;

    const result = await module.resolveLocation({
      geolocation: undefined,
      storage: module.createMemoryStorage(),
      fetchImpl: vi.fn().mockResolvedValue({ status: 204, ok: true }),
      now: () => 2_000,
    });

    expect(result).toEqual({ source: 'none', approximate: true, capturedAt: 2_000 });
  });

  test('does not start an IP request while the browser is offline', async () => {
    const module = await loadLocation();
    expect(module).not.toBeNull();
    if (!module) return;

    const fetchImpl = vi.fn();
    const result = await module.resolveLocation({
      geolocation: undefined,
      storage: module.createMemoryStorage(),
      fetchImpl,
      isOnline: false,
      now: () => 3_000,
    });

    expect(fetchImpl).not.toHaveBeenCalled();
    expect(result.source).toBe('none');
  });
});

import { describe, expect, test, vi } from 'vitest';

async function loadServerLocation() {
  return import('../server/location/service').catch(() => null);
}

describe('server location service', () => {
  test('sends no extra request on an outage, distinguishes nearby cities from address evidence', async () => {
    const { createLocationService } = await import('../server/location/service');
    const fetchImpl = vi.fn().mockRejectedValue(new Error('unavailable'));
    const service = createLocationService({ fetchImpl });
    expect(await service.reverse(39.8822, 116.4066, 'zh')).toEqual({ nearbyCity: '北京', coverArea: 'Beijing' });
    expect(await service.reverse(48.8583, 2.2945, 'fr')).toEqual({ nearbyCity: 'Paris', coverArea: 'Paris' });
    expect(await service.reverse(0, 0, 'en')).toEqual({});
    expect(fetchImpl).toHaveBeenCalledOnce();
  });

  test('caches reverse geocoding and returns a readable label', async () => {
    const module = await loadServerLocation();
    expect(module).not.toBeNull();
    if (!module) return;

    const fetchImpl = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ display_name: 'Le Marais, Paris, France' }),
    });
    const service = module.createLocationService({ fetchImpl });
    const first = await service.reverse(48.86, 2.35, 'fr');
    const second = await service.reverse(48.86, 2.35, 'fr');

    expect(first.label).toContain('Paris');
    expect(second).toEqual(first);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  test('does not make an IP request unless an endpoint is configured', async () => {
    const module = await loadServerLocation();
    expect(module).not.toBeNull();
    if (!module) return;

    const fetchImpl = vi.fn();
    const service = module.createLocationService({ fetchImpl });
    await expect(service.locateIp()).resolves.toBeNull();
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  test('keeps a nearby landmark name in the reverse-geocoded label', async () => {
    const module = await loadServerLocation();
    expect(module).not.toBeNull();
    if (!module) return;

    const fetchImpl = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        name: 'Eiffel Tower Experience',
        address: {
          city: 'Las Vegas',
          state: 'Nevada',
          country: 'United States',
        },
      }),
    });
    const service = module.createLocationService({ fetchImpl });

    await expect(service.reverse(36.1126, -115.1727, 'en')).resolves.toEqual({
      label: 'Eiffel Tower Experience, Las Vegas, Nevada, United States', coverArea: 'Las Vegas',
    });
    const requestedUrl = new URL(String(fetchImpl.mock.calls[0][0]));
    expect(requestedUrl.searchParams.get('zoom')).toBe('18');
  });

  test('expands a Chinese municipality ISO code into the city label', async () => {
    const module = await loadServerLocation();
    expect(module).not.toBeNull();
    if (!module) return;

    const fetchImpl = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        name: 'Yuzhi East Road',
        address: {
          city: 'Changping District',
          'ISO3166-2-lvl4': 'CN-BJ',
          country: 'China',
        },
      }),
    });
    const service = module.createLocationService({ fetchImpl });

    await expect(service.reverse(40.07, 116.33, 'en')).resolves.toEqual({
      label: 'Yuzhi East Road, Changping District, Beijing, China', coverArea: 'Beijing',
    });
  });
});

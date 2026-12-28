// @vitest-environment jsdom
import { beforeEach, describe, expect, test, vi } from 'vitest';
import { coverSchedule, getBackground, trackBackgroundDownload } from '../services/backgroundService';

const data = {
  imageUrl: 'https://images.unsplash.com/photo-main',
  downloadLocation: 'https://api.unsplash.com/photos/123/download?ixid=app',
  photographer: 'Photo', photographerUrl: 'https://unsplash.com/@photo',
};

describe('cover scheduling', () => {
  beforeEach(() => sessionStorage.clear());

  test.each([[0, 'night', 5], [5, 'morning', 12], [12, 'afternoon', 17], [19, 'evening', 20], [20, 'night', 0]] as const)(
    'uses the local hour %i until the next boundary', (hour, timeBucket, nextHour) => {
      const { request, next } = coverSchedule(new Date(2026, 11, 31, hour, 40), true, 'Paris');
      expect(request).toEqual({ timeBucket, day: '2026-12-31', orientation: 'landscape', query: 'Paris' });
      expect(next.getHours()).toBe(nextHour);
      if (hour === 20) expect(next.getFullYear()).toBe(2027);
    });

  test.each([undefined, '39.85, 110.64', '昌平区，北京，中国', '5 Oxford St', 'a'.repeat(71)])(
    'never sends a raw address, coordinates or missing area (%s)', area => {
      expect(coverSchedule(new Date(), false, area).request.query).toBe('world');
    });

  test('shares the same request across mounts and uses a new photo slot on rotation and tomorrow', async () => {
    const request = coverSchedule(new Date(2026, 11, 31, 21), false, 'Beijing').request;
    const client = vi.fn().mockImplementation(async () => Response.json({ data }));
    const both = await Promise.all([getBackground(request, client), getBackground(request, client)]);
    expect(both).toEqual([data, data]);
    expect(await getBackground(request, client)).toEqual(data);
    expect(client).toHaveBeenCalledTimes(1);
    await getBackground({ ...request, orientation: 'landscape' }, client);
    await getBackground({ ...request, day: '2027-01-01' }, client);
    expect(client).toHaveBeenCalledTimes(3);
    expect(client.mock.calls.every(([url]) => !url.includes('download'))).toBe(true);
    await trackBackgroundDownload(data.downloadLocation, client);
    expect(client).toHaveBeenLastCalledWith('/api/background/download', expect.objectContaining({
      method: 'POST', body: JSON.stringify({ downloadLocation: data.downloadLocation }),
    }));
  });

  test('an empty or failed search does not poison the next visit', async () => {
    const { request } = coverSchedule(new Date(), true);
    const client = vi.fn().mockResolvedValueOnce({ status: 204, ok: true })
      .mockRejectedValueOnce(Error('offline')).mockResolvedValueOnce(Response.json({ data }));
    expect(await getBackground(request, client)).toBeNull();
    expect(await getBackground(request, client)).toBeNull();
    expect(await getBackground(request, client)).toEqual(data);
  });
});

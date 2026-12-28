import { describe, expect, test, vi } from 'vitest';
import { createBackgroundService } from '../server/background/service';
import { backgroundQuery } from '../domain/background';

const request = backgroundQuery.parse({ query: 'Paris', timeBucket: 'evening', day: '2026-12-28' });
const photo = (id: string) => ({
  urls: { raw: `https://images.unsplash.com/photo-${id}?ixid=source` },
  links: { download_location: `https://api.unsplash.com/photos/${id}/download?ixid=app` },
  user: { name: 'Photographer', links: { html: 'https://unsplash.com/@photo' } },
});
const json = (ids: string[], headers?: HeadersInit) => Response.json({ results: ids.map(photo) }, { headers });
const fixture = () => {
  let time = 0;
  const fetchImpl = vi.fn().mockImplementation(async () => json(['a', 'b', 'c']));
  const service = createBackgroundService({ accessKey: 'test-key', fetchImpl, now: () => time });
  return { ...service, fetchImpl, advance: (seconds: number) => { time += seconds * 1000; } };
};

describe('Unsplash scheduling', () => {
  test('coalesces parallel lookups, rotates daily, preserves CDN parameters and credits', async () => {
    const { fetchImpl, getBackground } = fixture();
    const calls = Array.from({ length: 30 }, () => getBackground(request));
    const responses = await Promise.all(calls);
    expect(responses.every(photo => photo === responses[0])).toBe(true);
    expect(responses[0]?.imageUrl).toContain('ixid=source');
    expect(responses[0]?.photographerUrl).toContain('utm_source=lorelens&utm_medium=referral');
    const tomorrow = await getBackground({ ...request, query: ' PARIS ', day: '2026-12-29' });
    expect(tomorrow?.imageUrl).not.toBe(responses[0]?.imageUrl);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    const [url, init] = fetchImpl.mock.calls[0];
    expect(url.searchParams.get('query')).toBe('paris sunset');
    expect(url.searchParams.get('content_filter')).toBe('high');
    expect(url.href).not.toContain('test-key');
    expect(init.headers.Authorization).toBe('Client-ID test-key');
    expect(init.redirect).toBe('error');
  });

  test('separates orientation, time of day and region and expires results', async () => {
    const { fetchImpl, getBackground, advance } = fixture();
    await getBackground(request);
    const wide = await getBackground({ ...request, orientation: 'landscape' });
    expect(wide?.imageUrl).toContain('w=2048');
    await getBackground({ ...request, timeBucket: 'night' });
    await getBackground({ ...request, query: 'Kyoto' });
    advance(86400);
    await getBackground(request);
    expect(fetchImpl).toHaveBeenCalledTimes(5);
  });

  test('one empty city search falls back once, with separate negative caching', async () => {
    const { fetchImpl, getBackground, advance } = fixture();
    fetchImpl.mockResolvedValueOnce(json([]));
    await getBackground(request);
    await getBackground(request);
    expect(fetchImpl).toHaveBeenCalledTimes(2);
    expect(fetchImpl.mock.calls[1][0].searchParams.get('query')).toBe('city skyline sunset');
    advance(1801);
    await getBackground(request);
    expect(fetchImpl).toHaveBeenCalledTimes(3);
  });

  test('selects a night scene over unrelated daylight subjects from the same page', async () => {
    const { fetchImpl, getBackground } = fixture();
    fetchImpl.mockResolvedValueOnce(Response.json({ results: [
      { ...photo('wrong'), alt_description: 'a flag during daytime' },
      ...['a','b','c'].map(id => ({ ...photo(id), alt_description: 'City skyline at night' })),
    ] }));
    for (const day of ['2026-12-26', '2026-12-27', '2026-12-28', '2026-12-29']) {
      const result = await getBackground({ ...request, day, timeBucket: 'night' });
      expect(result?.imageUrl).toMatch(/photo-[abc]\?/);
    }
    expect(fetchImpl).toHaveBeenCalledOnce();
  });

  test('keeps the last five percent for saving and serves existing metadata', async () => {
    const { fetchImpl, getBackground, trackDownload } = fixture();
    fetchImpl.mockResolvedValueOnce(json(['a'], { 'x-ratelimit-limit': '5000', 'x-ratelimit-remaining': '250' }));
    const result = await getBackground(request);
    expect(await getBackground({ ...request, query: 'Rome' })).toBeNull();
    expect(await getBackground(request)).toBe(result);
    expect(fetchImpl).toHaveBeenCalledOnce();
    await trackDownload(result!.downloadLocation);
    expect(fetchImpl.mock.calls[1][0].href).toBe(photo('a').links.download_location);
  });

  test('respects a rate-limit cooldown without starting a fallback search', async () => {
    const { fetchImpl, getBackground, advance } = fixture();
    fetchImpl.mockResolvedValueOnce(new Response(null, { status: 429, headers: { 'retry-after': '120' } }));
    expect(await getBackground(request)).toBeNull();
    advance(101);
    expect(await getBackground(request)).toBeNull();
    expect(fetchImpl).toHaveBeenCalledOnce();
    advance(20);
    expect(await getBackground(request)).not.toBeNull();
  });

  test('only uses recent metadata during an outage, then recovers', async () => {
    const { fetchImpl, getBackground, advance } = fixture();
    const first = await getBackground(request);
    advance(86410);
    fetchImpl.mockRejectedValueOnce(Error('network'));
    expect(await getBackground(request)).toEqual(first);
    advance(61);
    fetchImpl.mockResolvedValueOnce(json(['new']));
    expect((await getBackground(request))?.imageUrl).toContain('photo-new');
  });

  test('rejects malformed downloads and invalid image links before exposing them', async () => {
    const { fetchImpl, getBackground, trackDownload } = fixture();
    for (const url of ['http://api.unsplash.com/photos/a/download','https://api.unsplash.com/search/photos',
      'https://api.unsplash.com/photos/../download', 'https://api.unsplash.com.evil.invalid/photos/a/download']) {
      await expect(trackDownload(url)).rejects.toMatchObject({ status: 400 });
    }
    expect(fetchImpl).not.toHaveBeenCalled();
    fetchImpl.mockResolvedValueOnce(Response.json({ results: [
      { ...photo('a'), urls: { raw: 'https://example.org/not-unsplash' } }, photo('b'),
    ] }));
    expect((await getBackground(request))?.imageUrl).toContain('photo-b');
  });

  test('skips all API traffic when unconfigured', async () => {
    const fetchImpl = vi.fn();
    const service = createBackgroundService({ fetchImpl });
    expect(await service.getBackground(request)).toBeNull();
    expect(fetchImpl).not.toHaveBeenCalled();
  });
});

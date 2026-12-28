import { z } from 'zod';

// The only geographic input to photo search is a structured, coarse place name.
export const areaName = z.string().trim().min(1).max(70)
  .regex(/^[\p{L}\p{M}.'’ -]+$/u);
export const backgroundQuery = z.object({
  query: areaName,
  timeBucket: z.enum(['morning', 'afternoon', 'evening', 'night']),
  orientation: z.enum(['portrait', 'landscape']).default('portrait'),
  day: z.iso.date().default(() => new Date().toISOString().slice(0, 10)),
});
export type BackgroundQuery = z.infer<typeof backgroundQuery>;

export const downloadLocation = z.string().max(2048)
  .regex(/^https:\/\/api\.unsplash\.com\/photos\/[\w-]+\/download(?:\?[^#\s]*)?$/);
export const backgroundPhoto = z.object({
  imageUrl: z.string().url().regex(/^https:\/\/images\.unsplash\.com\//),
  photographerUrl: z.string().url().regex(/^https:\/\/unsplash\.com\/@/),
  photographer: z.string().trim().min(1).max(150),
  downloadLocation,
});
export type BackgroundPhoto = z.infer<typeof backgroundPhoto>;

export const unsplashLink = (link = 'https://unsplash.com/') => {
  const url = new URL(link);
  url.searchParams.set('utm_source', 'lorelens');
  url.searchParams.set('utm_medium', 'referral');
  return url.href;
};

import { randomUUID } from 'node:crypto';
import express, { type NextFunction, type Request, type Response } from 'express';
import rateLimit from 'express-rate-limit';
import helmet from 'helmet';
import { z } from 'zod';
import {
  appLanguageSchema,
  locationSnapshotSchema,
  scanModeSchema,
  parseDailyRecap,
  parseDecipherResult,
  type DailyRecapResult,
  type DecipherResult,
} from '../domain/model';
import { observationSchema } from './ai/providers';
import { isRetryableProviderError } from './ai/errors';
import type { BackgroundService } from './background/service';
import { backgroundQuery, downloadLocation } from '../domain/background';
import type { LocationService } from './location/service';
import type { TtsService } from './tts/service';

const decipherRequestSchema = z.object({
  base64Image: z.string().max(10 * 1024 * 1024).regex(/^data:image\/(?:jpeg|png|webp);base64,[A-Za-z0-9+/]+={0,2}$/),
  mode: scanModeSchema.optional(),
  language: appLanguageSchema,
  locationLabel: z.string().trim().max(200).optional(),
  location: locationSnapshotSchema.extend({ label: z.string().trim().max(200).optional() }).optional(),
});

const recapRequestSchema = z.object({
  language: appLanguageSchema,
  records: z.array(observationSchema).min(1).max(100),
});

const speechRequestSchema = z.object({
  text: z.string().trim().min(1).max(3000),
  voice: z.string().trim().max(100).optional(),
  language: appLanguageSchema,
});

interface ApiDependencies {
  ai: {
    decipher(input: z.infer<typeof decipherRequestSchema>, signal?: AbortSignal): Promise<DecipherResult>;
    recap(input: z.infer<typeof recapRequestSchema>, signal?: AbortSignal): Promise<DailyRecapResult>;
  };
  background: BackgroundService;
  location?: LocationService;
  tts?: TtsService;
  capabilities: {
    vision: boolean;
    text: boolean;
    tts?: boolean;
    mimo?: boolean;
    azure?: boolean;
    background: boolean;
    ipLocation?: boolean;
  };
  trustProxyHops?: number;
  rateLimits?: {
    apiPerMinute: number;
    aiPerDay: number;
    ttsPerDay: number;
  };
  developmentMode?: boolean;
}

type AsyncHandler = (request: Request, response: Response, next: NextFunction) => Promise<void>;
const asyncRoute = (handler: AsyncHandler) => (
  request: Request,
  response: Response,
  next: NextFunction,
) => void handler(request, response, next).catch(next);

function clientSignal(response: Response) {
  const controller = new AbortController();
  response.once('close', () => {
    if (!response.writableEnded) controller.abort();
  });
  response.setHeader('cache-control', 'no-store');
  return controller.signal;
}

function sendError(
  response: Response,
  status: number,
  code: string,
  message: string,
  retryable: boolean,
) {
  response.status(status).json({
    error: {
      code,
      message,
      retryable,
      requestId: response.locals.requestId,
    },
  });
}

export function createApiApp(dependencies: ApiDependencies) {
  const app = express();
  app.disable('x-powered-by');
  if (dependencies.trustProxyHops && dependencies.trustProxyHops > 0) {
    app.set('trust proxy', dependencies.trustProxyHops);
  }
  app.use(helmet({
    crossOriginResourcePolicy: { policy: 'cross-origin' },
    contentSecurityPolicy: dependencies.developmentMode ? false : {
      directives: {
        connectSrc: [
          "'self'",
          'https://images.unsplash.com',
          'https://tile.openstreetmap.org',
        ],
        imgSrc: [
          "'self'",
          'data:',
          'blob:',
          'https://images.unsplash.com',
          'https://tile.openstreetmap.org',
        ],
        mediaSrc: ["'self'", 'blob:'],
      },
    },
  }));
  app.use((request, response, next) => {
    const requestId = String(request.header('x-request-id') || randomUUID()).slice(0, 128);
    response.locals.requestId = requestId;
    response.setHeader('x-request-id', requestId);
    next();
  });
  app.use((request, response, next) => {
    if (process.env.NODE_ENV !== 'test') {
      const startedAt = performance.now();
      response.once('finish', () => {
        console.info(JSON.stringify({
          level: 'info',
          event: 'request_completed',
          requestId: response.locals.requestId,
          method: request.method,
          path: request.path,
          status: response.statusCode,
          durationMs: Math.round(performance.now() - startedAt),
        }));
      });
    }
    next();
  });
  app.use(express.json({ limit: '10mb' }));
  const rateLimits = dependencies.rateLimits || {
    apiPerMinute: 120,
    aiPerDay: 30,
    ttsPerDay: 100,
  };
  const limited = (message: string) => (_request: Request, response: Response) => {
    sendError(response, 429, 'RATE_LIMITED', message, true);
  };
  app.use('/api', rateLimit({
    windowMs: 60_000,
    limit: rateLimits.apiPerMinute,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    handler: limited('Too many requests. Please try again shortly.'),
  }));
  app.use('/api/ai', rateLimit({
    windowMs: 24 * 60 * 60 * 1_000,
    limit: rateLimits.aiPerDay,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    handler: limited('The public beta daily analysis limit has been reached.'),
  }));
  app.use('/api/tts', rateLimit({
    windowMs: 24 * 60 * 60 * 1_000,
    limit: rateLimits.ttsPerDay,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    handler: limited('The public beta daily narration limit has been reached.'),
  }));

  app.get('/api/health', (_request, response) => {
    response.setHeader('cache-control', 'no-store');
    response.json({ ok: true, capabilities: dependencies.capabilities });
  });

  app.post('/api/ai/decipher', asyncRoute(async (request, response) => {
    const parsed = decipherRequestSchema.safeParse(request.body);
    if (!parsed.success) {
      sendError(response, 400, 'VALIDATION_ERROR', 'The image or language is invalid.', false);
      return;
    }
    if (!dependencies.capabilities.vision) {
      sendError(response, 503, 'VISION_NOT_CONFIGURED', 'Image analysis is not configured.', false);
      return;
    }
    const result = parseDecipherResult(await dependencies.ai.decipher(parsed.data, clientSignal(response)));
    response.json({ data: result, requestId: response.locals.requestId });
  }));

  app.post('/api/ai/recap', asyncRoute(async (request, response) => {
    const parsed = recapRequestSchema.safeParse(request.body);
    if (!parsed.success) {
      sendError(response, 400, 'VALIDATION_ERROR', 'The recap request is invalid.', false);
      return;
    }
    if (!dependencies.capabilities.text) {
      sendError(response, 503, 'TEXT_NOT_CONFIGURED', 'Text summaries are not configured.', false);
      return;
    }
    const result = parseDailyRecap(await dependencies.ai.recap(parsed.data, clientSignal(response)));
    response.json({ data: result, requestId: response.locals.requestId });
  }));

  app.post('/api/tts/speech', asyncRoute(async (request, response) => {
    const parsed = speechRequestSchema.safeParse(request.body);
    if (!parsed.success) {
      sendError(response, 400, 'VALIDATION_ERROR', 'The speech request is invalid.', false);
      return;
    }
    if (!dependencies.tts || !dependencies.capabilities.tts) {
      sendError(response, 503, 'TTS_NOT_CONFIGURED', 'Cloud read aloud is not configured.', false);
      return;
    }
    const result = await dependencies.tts.synthesize(parsed.data.text, parsed.data.language, parsed.data.voice, clientSignal(response));
    response.setHeader('cache-control', 'no-store');
    response.type(result.contentType).send(result.audio);
  }));

  app.use('/api/background', rateLimit({
    windowMs: 60_000, limit: 24, standardHeaders: 'draft-8', legacyHeaders: false,
    handler: limited('Please wait before requesting another cover.'),
  }));
  app.get('/api/background', asyncRoute(async (request, response) => {
    response.setHeader('cache-control', 'private, no-store');
    const parsed = backgroundQuery.safeParse(request.query);
    if (!parsed.success) {
      sendError(response, 400, 'VALIDATION_ERROR', 'Invalid cover parameters.', false);
      return;
    }
    const result = await dependencies.background.getBackground(parsed.data);
    if (!result) {
      response.status(204).end();
      return;
    }
    response.json({ data: result, requestId: response.locals.requestId });
  }));

  app.post('/api/background/download', asyncRoute(async (request, response) => {
    const parsed = z.object({ downloadLocation }).safeParse(request.body);
    if (!parsed.success) {
      sendError(response, 400, 'VALIDATION_ERROR', 'The download location is invalid.', false);
      return;
    }
    await dependencies.background.trackDownload(parsed.data.downloadLocation);
    response.status(204).end();
  }));

  app.get('/api/location/reverse', asyncRoute(async (request, response) => {
    response.setHeader('cache-control', 'private, no-store');
    const lat = Number(request.query.lat);
    const lng = Number(request.query.lng);
    const language = typeof request.query.language === 'string' ? request.query.language : 'en';
    if (!dependencies.location || !Number.isFinite(lat) || !Number.isFinite(lng)
      || Math.abs(lat) > 90 || Math.abs(lng) > 180 || !appLanguageSchema.safeParse(language).success) {
      sendError(response, 400, 'VALIDATION_ERROR', 'Valid coordinates are required.', false);
      return;
    }
    const result = await dependencies.location.reverse(lat, lng, language);
    if (!result.label && !result.nearbyCity) {
      response.status(204).end();
      return;
    }
    response.json({ data: result, requestId: response.locals.requestId });
  }));

  app.get('/api/location/ip', asyncRoute(async (_request, response) => {
    if (!dependencies.location || !dependencies.capabilities.ipLocation) {
      response.status(204).end();
      return;
    }
    const result = await dependencies.location.locateIp();
    if (!result) {
      response.status(204).end();
      return;
    }
    response.json({ data: result, requestId: response.locals.requestId });
  }));

  app.use((error: unknown, _request: Request, response: Response, _next: NextFunction) => {
    if (response.destroyed) return;
    if (error instanceof z.ZodError) {
      sendError(response, 502, 'INVALID_PROVIDER_RESPONSE', 'The AI response was invalid.', true);
      return;
    }
    const candidate = error as { status?: number; code?: string };
    const status = candidate.status && candidate.status >= 400 && candidate.status < 600
      ? candidate.status
      : 500;
    const retryable = isRetryableProviderError(error);
    if (process.env.NODE_ENV !== 'test') {
      console.error(JSON.stringify({
        level: 'error',
        event: 'request_failed',
        requestId: response.locals.requestId,
        code: candidate.code || (retryable ? 'UPSTREAM_UNAVAILABLE' : 'INTERNAL_ERROR'),
        status,
        retryable,
      }));
    }
    sendError(
      response,
      status,
      candidate.code || (retryable ? 'UPSTREAM_UNAVAILABLE' : 'INTERNAL_ERROR'),
      retryable ? 'The service is temporarily unavailable.' : 'The request could not be completed.',
      retryable,
    );
  });

  return app;
}

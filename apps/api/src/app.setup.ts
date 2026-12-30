import { ValidationPipe } from '@nestjs/common';
import type { INestApplication } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { createHash, timingSafeEqual } from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import cookieParser from 'cookie-parser';
import helmet from 'helmet';
import { HttpExceptionFilter } from './common/filters/http-exception.filter';
import { validationExceptionFactory } from './common/validation';

/** Maximum accepted JSON/urlencoded request body (V2 invariant: 512 KB).
 * Larger payloads are rejected with 413 by the body parser before any
 * handler or validation runs. */
export const BODY_LIMIT = '512kb';

/**
 * F-I1: resolve the credentialed CORS origin allowlist.
 * - `WEB_ORIGIN` (comma-separated) always wins when set.
 * - In production there is NO fallback: without an explicit WEB_ORIGIN the
 *   result is [] (CORS disabled) instead of trusting APP_URL (whose default
 *   is http://localhost:3000) as a credentialed origin. Same-origin
 *   deployments (web -> /api rewrite) need no CORS at all.
 * - Outside production we keep the local-checkout convenience of falling
 *   back to APP_URL.
 */
export function resolveAllowedCorsOrigins(env: NodeJS.ProcessEnv = process.env): string[] {
  const webOrigin = env.WEB_ORIGIN?.trim();
  if (webOrigin) {
    return webOrigin
      .split(',')
      .map((value) => value.trim())
      .filter(Boolean);
  }
  if (env.NODE_ENV === 'production') return [];
  return (env.APP_URL ?? '')
    .split(',')
    .map((value) => value.trim())
    .filter(Boolean);
}

/** Shared by main.ts and tests so both run the exact same HTTP pipeline. */
export function configureApp(app: INestApplication) {
  app.setGlobalPrefix('api');
  const expressApp = app as NestExpressApplication;
  expressApp.useBodyParser('json', { limit: BODY_LIMIT });
  expressApp.useBodyParser('urlencoded', { extended: true, limit: BODY_LIMIT });
  app.use(helmet());
  app.use(cookieParser());
  // Desktop installs: the API is spawned by Electron on a loopback port and
  // reached only through its reverse proxy, which presents a per-session
  // token. When LOCAL_API_TOKEN is set every request must present it; the
  // hosted deployment leaves it unset and is unaffected.
  const localToken = process.env.LOCAL_API_TOKEN;
  if (localToken) {
    const expected = createHash('sha256').update(localToken).digest();
    expressApp.use((req: Request, res: Response, next: NextFunction) => {
      const presented = req.headers['x-myday-local-token'];
      const presentedHash = createHash('sha256')
        .update(typeof presented === 'string' ? presented : '')
        .digest();
      if (!timingSafeEqual(expected, presentedHash)) {
        res.status(401).json({ success: false, message: 'Local session token required' });
        return;
      }
      next();
    });
  }
  // F-I1: explicit WEB_ORIGIN only in production (see resolveAllowedCorsOrigins);
  // the APP_URL fallback is a non-production local-checkout convenience.
  const allowedOrigins = resolveAllowedCorsOrigins();
  app.enableCors({ origin: allowedOrigins.length ? allowedOrigins : false, credentials: true });
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
      transformOptions: { enableImplicitConversion: false },
      exceptionFactory: validationExceptionFactory,
    }),
  );
  app.useGlobalFilters(new HttpExceptionFilter());
}

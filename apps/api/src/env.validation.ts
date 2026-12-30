import * as Joi from 'joi';
import { MAX_TRUST_PROXY_HOPS, parseTrustProxy } from './common/trust-proxy';

/**
 * Environment validation schema (Joi), kept in its own module with no
 * NestJS @Module / ConfigModule code so it is unit-testable without
 * booting the application or requiring DATABASE_URL/CSRF_SECRET to be
 * present in the environment (CI runs the suite with a clean env).
 * AppModule imports it for ConfigModule.forRoot({ validationSchema }).
 */
export const envValidationSchema = Joi.object({
  NODE_ENV: Joi.string().valid('development', 'production', 'test').default('development'),
  API_PORT: Joi.number().default(3001),
  DATABASE_URL: Joi.string().uri().required(),
  // Sessions are opaque http-only cookies, so no signing key is required; the
  // CSRF cookie is the only one that needs a secret.
  CSRF_SECRET: Joi.string().min(32).required(),
  // F-T2: when set it must be strong (>=32 chars) or startup fails; unset
  // simply disables 2FA (totpKey() then fails closed with 503).
  TWO_FACTOR_ENCRYPTION_KEY: Joi.string().min(32).allow('').optional(),
  APP_URL: Joi.string().uri().default('http://localhost:3000'),
  // Browser origin allowed by CORS. In production this must be set
  // explicitly (F-I1) — otherwise CORS is disabled rather than falling back
  // to APP_URL. Outside production APP_URL is the fallback.
  WEB_ORIGIN: Joi.string().uri().allow(''),
  // Optional integrations: unset means the provider is simply not configured.
  GOOGLE_CLIENT_ID: Joi.string().allow(''),
  GOOGLE_CLIENT_SECRET: Joi.string().allow(''),
  EMAIL_FROM: Joi.string().email({ tlds: { allow: false } }).default('noreply@myday.local'),
  SMTP_HOST: Joi.string().hostname().allow(''),
  SMTP_PORT: Joi.number().default(587),
  SMTP_USER: Joi.string().allow(''),
  SMTP_PASSWORD: Joi.string().allow(''),
  // Reverse-proxy trust: false (default), a hop count (preferred, e.g. 1), or
  // a single IP/CIDR. Validated by parseTrustProxy so malformed values fail
  // at startup instead of being passed untouched to Express.
  TRUST_PROXY: Joi.alternatives()
    .try(
      Joi.boolean(),
      Joi.number().integer().min(0).max(MAX_TRUST_PROXY_HOPS),
      Joi.string().custom((value: string, helpers: Joi.CustomHelpers) => {
        try {
          return parseTrustProxy(value);
        } catch {
          return helpers.error('any.invalid');
        }
      }),
    )
    .default(false),
  // Force Secure cookies. Defaults to true outside development (see AuthService).
  COOKIE_SECURE: Joi.boolean().allow('').optional(),
  // When set, GET /api/health/metrics requires it (Bearer or X-Metrics-Token
  // header). Unset disables the endpoint entirely (V2-13).
  METRICS_TOKEN: Joi.string().allow('').optional(),
  // Web Push (V2-06): unset disables push entirely (503 on the public-key
  // endpoint, no sends from the reminders worker).
  VAPID_PUBLIC_KEY: Joi.string().allow('').optional(),
  VAPID_PRIVATE_KEY: Joi.string().allow('').optional(),
  VAPID_SUBJECT: Joi.string().allow('').optional(),
  OPENAI_API_KEY: Joi.string().allow(''),
  OPENAI_COMPATIBLE_BASE_URL: Joi.string().uri().allow(''),
  AI_MODEL: Joi.string().allow(''),
  AI_TEMPERATURE: Joi.number().min(0).max(2).optional(),
  AI_MAX_TOKENS: Joi.number().integer().positive().optional(),
  // Desktop-only per-session token presented by the Electron reverse proxy.
  LOCAL_API_TOKEN: Joi.string().allow('').optional(),
}).unknown();

import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { ThrottlerModule } from '@nestjs/throttler';
import { APP_GUARD, APP_INTERCEPTOR } from '@nestjs/core';
import * as Joi from 'joi';
import { AppThrottlerGuard, accountThrottlerOptions } from './common/guards/app-throttler.guard';
import { MetricsInterceptor } from './common/metrics/metrics.interceptor';
import { DatabaseThrottlerStorage } from './common/throttler/database-throttler-storage';
import { PrismaService } from './prisma/prisma.service';
import { PrismaModule } from './prisma/prisma.module';
import { AuthModule } from './auth/auth.module';
import { BriefingModule } from './briefing/briefing.module';
import { UsersModule } from './users/users.module';
import { TasksModule } from './tasks/tasks.module';
import { ProjectsModule } from './projects/projects.module';
import { RemindersModule } from './reminders/reminders.module';
import { CalendarModule } from './calendar/calendar.module';
import { NotesModule } from './notes/notes.module';
import { SearchModule } from './search/search.module';
import { NotificationsModule } from './notifications/notifications.module';
import { ActivityModule } from './activity/activity.module';
import { AiModule } from './ai/ai.module';
import { AnalyticsModule } from './analytics/analytics.module';
import { HabitsModule } from './habits/habits.module';
import { HealthModule } from './health/health.module';
import { IntegrationsModule } from './integrations/integrations.module';
import { TagsModule } from './tags/tags.module';
import { EmailsModule } from './emails/emails.module';
import { MessagesModule } from './messages/messages.module';
import { TimeEntriesModule } from './time-entries/time-entries.module';
import { CommonModule } from './common/common.module';
import { PushModule } from './push/push.module';
import { MAX_TRUST_PROXY_HOPS, parseTrustProxy } from './common/trust-proxy';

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

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true, validationSchema: envValidationSchema }),
    // Rate limits live in PostgreSQL (V2-03) instead of per-process memory,
    // so the login/forgot-password buckets are shared across API instances
    // and survive restarts. The ThrottlerStorage interface is unchanged.
    ThrottlerModule.forRootAsync({
      inject: [PrismaService],
      useFactory: (prisma: PrismaService) => ({
        // `default` tracks ip (or ip:email on credential routes) via
        // AppThrottlerGuard.getTracker. `account` additionally caps attempts
        // per targeted email across all IPs (20 / 15 min) — see
        // accountThrottlerOptions in app-throttler.guard.ts.
        throttlers: [{ name: 'default', ttl: 60_000, limit: 100 }, accountThrottlerOptions()],
        storage: new DatabaseThrottlerStorage(prisma, undefined, { sqlite: prisma.isSqlite }),
      }),
    }),
    PrismaModule,
    ActivityModule,
    AiModule,
    AnalyticsModule,
    AuthModule,
    HabitsModule,
    BriefingModule,
    EmailsModule,
    HealthModule,
    IntegrationsModule,
    MessagesModule,
    TagsModule,
    TimeEntriesModule,
    UsersModule,
    TasksModule,
    ProjectsModule,
    RemindersModule,
    CalendarModule,
    NotesModule,
    NotificationsModule,
    SearchModule,
    PushModule,
    CommonModule,
  ],
  providers: [
    { provide: APP_GUARD, useClass: AppThrottlerGuard },
    { provide: APP_INTERCEPTOR, useClass: MetricsInterceptor },
  ],
})
export class AppModule {}

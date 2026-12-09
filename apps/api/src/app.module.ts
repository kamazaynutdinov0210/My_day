import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { ThrottlerModule } from '@nestjs/throttler';
import { APP_GUARD } from '@nestjs/core';
import * as Joi from 'joi';
import { AppThrottlerGuard } from './common/guards/app-throttler.guard';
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

const envValidationSchema = Joi.object({
  NODE_ENV: Joi.string().valid('development', 'production', 'test').default('development'),
  API_PORT: Joi.number().default(3001),
  DATABASE_URL: Joi.string().uri().required(),
  // Sessions are opaque http-only cookies, so no signing key is required; the
  // CSRF cookie is the only one that needs a secret.
  CSRF_SECRET: Joi.string().min(32).required(),
  APP_URL: Joi.string().uri().default('http://localhost:3000'),
  // Browser origin allowed by CORS; defaults to APP_URL when unset.
  WEB_ORIGIN: Joi.string().uri().allow(''),
  // Optional integrations: unset means the provider is simply not configured.
  GOOGLE_CLIENT_ID: Joi.string().allow(''),
  GOOGLE_CLIENT_SECRET: Joi.string().allow(''),
  EMAIL_FROM: Joi.string().email({ tlds: { allow: false } }).default('noreply@myday.local'),
  SMTP_HOST: Joi.string().hostname().allow(''),
  SMTP_PORT: Joi.number().default(587),
  SMTP_USER: Joi.string().allow(''),
  SMTP_PASSWORD: Joi.string().allow(''),
  // Reverse-proxy trust: false (default), a hop count, or a CIDR string.
  TRUST_PROXY: Joi.alternatives().try(Joi.boolean(), Joi.number().integer().min(0), Joi.string()).default(false),
  // Force Secure cookies. Defaults to true outside development (see AuthService).
  COOKIE_SECURE: Joi.boolean().allow('').optional(),
  OPENAI_API_KEY: Joi.string().allow(''),
  OPENAI_COMPATIBLE_BASE_URL: Joi.string().uri().allow(''),
  AI_MODEL: Joi.string().allow(''),
}).unknown();

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true, validationSchema: envValidationSchema }),
    ThrottlerModule.forRoot([{ name: 'default', ttl: 60_000, limit: 100 }]),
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
    CommonModule,
  ],
  providers: [{ provide: APP_GUARD, useClass: AppThrottlerGuard }],
})
export class AppModule {}

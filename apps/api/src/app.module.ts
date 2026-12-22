import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { ThrottlerModule, ThrottlerStorageService } from '@nestjs/throttler';
import { APP_GUARD, APP_INTERCEPTOR } from '@nestjs/core';
import { envValidationSchema } from './env.validation';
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

export { envValidationSchema } from './env.validation';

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
        // Desktop (SQLite) is a single local process: keep rate-limit counters
        // in memory instead of doing a read + write on every API request.
        storage: prisma.isSqlite
          ? new ThrottlerStorageService()
          : new DatabaseThrottlerStorage(prisma, undefined, { sqlite: prisma.isSqlite }),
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

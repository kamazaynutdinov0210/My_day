import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { PrismaModule } from '../prisma/prisma.module';
import { NotificationsModule } from '../notifications/notifications.module';
import { HabitRemindersService } from './habit-reminders.service';
import { HabitsController } from './habits.controller';
import { HabitsService } from './habits.service';

@Module({
  imports: [AuthModule, PrismaModule, NotificationsModule],
  controllers: [HabitsController],
  providers: [HabitsService, HabitRemindersService],
  exports: [HabitsService],
})
export class HabitsModule {}

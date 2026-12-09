import { Body, Controller, Delete, Get, Param, Patch, Post, Put, Query, UseGuards } from '@nestjs/common';
import type { ReorderHabitsDto } from './dto/reorder-habits.dto';
import type { SetHabitLogDto } from './dto/set-habit-log.dto';
import type { UpdateHabitDto } from './dto/update-habit.dto';
import type { CreateHabitDto } from './dto/create-habit.dto';
import type { ListHabitsQuery } from './dto/list-habits.query';
import type { MonthQueryDto } from './dto/month-query.dto';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import type { AuthenticatedRequest } from '../common/decorators/current-user.decorator';
import { CsrfGuard } from '../common/guards/csrf.guard';
import { SessionAuthGuard } from '../common/guards/session-auth.guard';
import { HabitsService } from './habits.service';

@Controller('habits')
@UseGuards(SessionAuthGuard)
export class HabitsController {
  constructor(private readonly habits: HabitsService) {}

  @Get()
  async list(@CurrentUser() user: AuthenticatedRequest['user'], @Query() query: ListHabitsQuery) {
    const data = await this.habits.list(user.id, query.includeArchived ?? false);
    return { success: true, data };
  }

  @Post()
  @UseGuards(CsrfGuard)
  async create(@CurrentUser() user: AuthenticatedRequest['user'], @Body() dto: CreateHabitDto) {
    return { success: true, data: await this.habits.create(user.id, dto) };
  }

  @Patch('reorder')
  @UseGuards(CsrfGuard)
  async reorder(@CurrentUser() user: AuthenticatedRequest['user'], @Body() dto: ReorderHabitsDto) {
    const data = await this.habits.reorder(user.id, dto);
    return { success: true, data };
  }

  @Patch(':id')
  @UseGuards(CsrfGuard)
  async update(@CurrentUser() user: AuthenticatedRequest['user'], @Param('id') id: string, @Body() dto: UpdateHabitDto) {
    return { success: true, data: await this.habits.update(user.id, id, dto) };
  }

  @Delete(':id')
  @UseGuards(CsrfGuard)
  async remove(@CurrentUser() user: AuthenticatedRequest['user'], @Param('id') id: string) {
    await this.habits.remove(user.id, id);
    return { success: true, data: null };
  }

  @Put(':id/logs/:date')
  @UseGuards(CsrfGuard)
  async setLog(@CurrentUser() user: AuthenticatedRequest['user'], @Param('id') id: string, @Param('date') date: string, @Body() dto: SetHabitLogDto) {
    const data = await this.habits.setLog(user.id, id, date, dto);
    return { success: true, data };
  }

  @Delete(':id/logs/:date')
  @UseGuards(CsrfGuard)
  async clearLog(@CurrentUser() user: AuthenticatedRequest['user'], @Param('id') id: string, @Param('date') date: string) {
    const data = await this.habits.clearLog(user.id, id, date);
    return { success: true, data };
  }

  @Get('matrix')
  async matrix(@CurrentUser() user: AuthenticatedRequest['user'], @Query() query: MonthQueryDto) {
    const data = await this.habits.matrix(user.id, query.month);
    return { success: true, data };
  }

  @Get('stats')
  async stats(@CurrentUser() user: AuthenticatedRequest['user'], @Query() query: MonthQueryDto) {
    const data = await this.habits.stats(user.id, query.month);
    return { success: true, data };
  }
}

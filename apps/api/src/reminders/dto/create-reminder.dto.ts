import { IsCuid } from '../../common/validators/is-cuid';
import { IsDateString, IsEnum, IsOptional, IsString, MaxLength } from 'class-validator';
import { ReminderChannel } from '@prisma/client';

export class CreateReminderDto {
  @IsString()
  @MaxLength(200)
  title!: string;

  @IsDateString()
  remindAt!: string;

  @IsOptional()
  @IsEnum(ReminderChannel)
  channel?: ReminderChannel;

  @IsOptional()
  @IsCuid()
  taskId?: string;

  @IsOptional()
  @IsCuid()
  eventId?: string;
}
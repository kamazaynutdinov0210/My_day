import { IsDateString, IsEnum, IsOptional, IsString, MaxLength } from 'class-validator';
import {ReminderChannel, ReminderStatus} from '../../common/enums';

export class UpdateReminderDto {
  @IsOptional()
  @IsString()
  @MaxLength(200)
  title?: string;

  @IsOptional()
  @IsDateString()
  remindAt?: string;

  @IsOptional()
  @IsEnum(ReminderChannel)
  channel?: ReminderChannel;

  @IsOptional()
  @IsEnum(ReminderStatus)
  status?: ReminderStatus;
}
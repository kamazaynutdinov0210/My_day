import { IsCuid } from '../../common/validators/is-cuid';
import { IsDateString, IsEnum, IsOptional, IsString, MaxLength } from 'class-validator';
import {TimeEntrySource} from '../../common/enums';

export class CreateTimeEntryDto {
  @IsOptional()
  @IsCuid()
  taskId?: string;

  @IsDateString()
  startedAt!: string;

  @IsOptional()
  @IsDateString()
  endedAt?: string;

  @IsOptional()
  @IsEnum(TimeEntrySource)
  source?: TimeEntrySource;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  note?: string;
}
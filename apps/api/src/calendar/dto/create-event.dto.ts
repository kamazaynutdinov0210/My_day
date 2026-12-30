import {EventCategory, EventStatus, RecurrenceFrequency, TaskPriority} from '../../common/enums';
import { IsDateString, IsEnum, IsOptional, IsString, Length, MaxLength } from 'class-validator';
import { IsCuid } from '../../common/validators/is-cuid';
import { IsIanaTimezone } from '../../common/validators/is-iana-timezone';

export class CreateEventDto {
  @IsString() @Length(1, 300) title!: string;
  @IsOptional() @IsString() description?: string;
  @IsDateString() startAt!: string;
  @IsDateString() endAt!: string;
  @IsOptional() @IsIanaTimezone() timezone?: string;
  @IsOptional() @IsString() @MaxLength(500) location?: string;
  @IsOptional() @IsEnum(EventCategory) category?: EventCategory;
  @IsOptional() @IsEnum(TaskPriority) priority?: TaskPriority;
  @IsOptional() @IsEnum(EventStatus) status?: EventStatus;
  @IsOptional() @IsEnum(RecurrenceFrequency) recurrenceFreq?: RecurrenceFrequency;
  @IsOptional() @IsString() recurrenceRule?: string;
  @IsOptional() @IsCuid() projectId?: string;
}

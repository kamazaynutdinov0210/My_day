import {HabitLogStatus} from '../../common/enums';
import { IsEnum, IsOptional, IsString, MaxLength } from 'class-validator';

export class SetHabitLogDto {
  @IsEnum(HabitLogStatus) status!: HabitLogStatus;
  @IsOptional() @IsString() @MaxLength(1000) note?: string;
}

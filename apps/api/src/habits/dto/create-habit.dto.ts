import { ArrayMaxSize, IsArray, IsDateString, IsInt, IsNotEmpty, IsOptional, IsString, Length, Matches, Max, MaxLength, Min } from 'class-validator';

export class CreateHabitDto {
  @IsString() @IsNotEmpty() @Length(1, 80) name!: string;
  @IsOptional() @IsString() @MaxLength(64) icon?: string;
  @IsOptional() @IsString() @MaxLength(32) color?: string;
  @IsOptional() @IsArray() @ArrayMaxSize(7) @IsInt({ each: true }) @Min(0, { each: true }) @Max(6, { each: true }) scheduleDays?: number[];
  @IsOptional() @IsString() @Matches(/^([01]\d|2[0-3]):[0-5]\d$/, { message: 'reminderTime must be HH:mm' }) reminderTime?: string;
  @IsOptional() @IsInt() @Min(0) position?: number;
  @IsOptional() @IsDateString() startDate?: string;
}

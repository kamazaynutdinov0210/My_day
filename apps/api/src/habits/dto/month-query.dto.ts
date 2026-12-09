import { IsString, Matches } from 'class-validator';

/** Query contract: month key "YYYY-MM" (e.g. "2026-12"). */
export class MonthQueryDto {
  @IsString()
  @Matches(/^\d{4}-(0[1-9]|1[0-2])$/, { message: 'month must be in YYYY-MM format' })
  month!: string;
}

import { IsBoolean, IsDateString, IsOptional, IsString, Length, MaxLength } from 'class-validator';

/**
 * Per-occurrence exception for a recurring series (V2-08).
 * `{ cancelled: true }` skips that single occurrence; providing times/title
 * moves or renames just that occurrence. The occurrence itself is addressed
 * by its ORIGINAL start instant in the path.
 */
export class OverrideOccurrenceDto {
  @IsOptional()
  @IsBoolean()
  cancelled?: boolean;

  @IsOptional()
  @IsString()
  @Length(1, 300)
  title?: string;

  @IsOptional()
  @IsString()
  description?: string;

  @IsOptional()
  @IsDateString()
  startAt?: string;

  @IsOptional()
  @IsDateString()
  endAt?: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  location?: string;
}

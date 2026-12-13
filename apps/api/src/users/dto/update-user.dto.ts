import { IsIn, IsOptional, IsString, MaxLength } from 'class-validator';
import { IsIanaTimezone } from '../../common/validators/is-iana-timezone';

export class UpdateUserDto {
  @IsOptional()
  @IsString()
  @MaxLength(120)
  name?: string;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  @IsIanaTimezone()
  timezone?: string;

  @IsOptional()
  @IsString()
  @IsIn(['ru', 'en', 'uz'])
  locale?: string;

  @IsOptional()
  @IsString()
  @IsIn(['dark', 'light', 'system'])
  themePreference?: string;
}

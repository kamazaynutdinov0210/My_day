import { IsOptional, IsString, Length } from 'class-validator';

export class TotpDisableDto {
  @IsString()
  @Length(6, 32)
  code!: string;

  /** Required for password accounts; ignored for Google-only accounts. */
  @IsOptional()
  @IsString()
  @Length(1, 128)
  password?: string;
}

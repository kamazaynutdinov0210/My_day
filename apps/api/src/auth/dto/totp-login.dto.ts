import { IsString, Length } from 'class-validator';

export class TotpLoginDto {
  @IsString()
  @Length(1, 64)
  challengeId!: string;

  @IsString()
  @Length(32, 128)
  challengeToken!: string;

  /** 6-digit TOTP code or a one-time backup code (with or without dashes). */
  @IsString()
  @Length(6, 32)
  code!: string;
}

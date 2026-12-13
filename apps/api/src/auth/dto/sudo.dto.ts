import { IsOptional, IsString, Length, MaxLength } from 'class-validator';

/**
 * Step-up ("sudo", V2-09) proof for the current session. Exactly one factor
 * is expected; the service tries them in a fixed order and rejects the call
 * when none verifies:
 * - `password` — password accounts;
 * - `code` — TOTP authenticator code or a one-time backup code (2FA accounts);
 * - `credential` — a fresh Google ID token bound to this user's Google account.
 */
export class SudoDto {
  @IsOptional()
  @IsString()
  @Length(1, 128)
  password?: string;

  @IsOptional()
  @IsString()
  @Length(6, 64)
  code?: string;

  @IsOptional()
  @IsString()
  @MaxLength(4096)
  credential?: string;
}

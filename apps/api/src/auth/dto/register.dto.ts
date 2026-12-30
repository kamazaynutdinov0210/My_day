import { IsEmail, IsOptional, IsString, Length, MaxLength } from 'class-validator';
import { IsIanaTimezone } from '../../common/validators/is-iana-timezone';

export class RegisterDto {
  @IsEmail()
  email!: string;

  @IsString()
  @Length(10, 128)
  password!: string;

  @IsString()
  @Length(1, 120)
  name!: string;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  @IsIanaTimezone()
  timezone?: string;
}

import { IsIn, IsOptional, IsString, MaxLength } from 'class-validator';

export class DeleteAccountDto {
  /** Required for password accounts. */
  @IsOptional()
  @IsString()
  @MaxLength(128)
  password?: string;

  /** Google-only accounts confirm by typing DELETE. */
  @IsOptional()
  @IsIn(['DELETE'])
  confirm?: string;
}

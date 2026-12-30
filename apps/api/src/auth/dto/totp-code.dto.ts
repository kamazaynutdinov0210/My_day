import { IsString, Length } from 'class-validator';

export class TotpCodeDto {
  @IsString()
  @Length(6, 32)
  code!: string;
}

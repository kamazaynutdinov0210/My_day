import { Type } from 'class-transformer';
import { IsString, IsUrl, Length, MaxLength, ValidateNested } from 'class-validator';

export class PushKeysDto {
  @IsString()
  @Length(16, 256)
  p256dh!: string;

  @IsString()
  @Length(8, 128)
  auth!: string;
}

/** One browser Web Push subscription (V2-06), as produced by PushManager. */
export class PushSubscribeDto {
  @IsString()
  @MaxLength(2048)
  @IsUrl()
  endpoint!: string;

  @Type(() => PushKeysDto)
  @ValidateNested()
  keys!: PushKeysDto;
}

import { Type } from 'class-transformer';
import { IsString, IsUrl, Length, MaxLength, ValidateNested } from 'class-validator';
import { IsAllowedPushEndpoint } from '../push-endpoint';

export class PushKeysDto {
  @IsString()
  @Length(16, 256)
  p256dh!: string;

  @IsString()
  @Length(8, 128)
  auth!: string;
}

/**
 * One browser Web Push subscription (V2-06), as produced by PushManager.
 *
 * The endpoint is later called by the reminders worker, so it must be an
 * HTTPS URL on a known browser push service — HTTP, private/loopback/
 * link-local addresses, and non-allowlisted hosts are rejected here
 * (before storage) and again in the worker before sending.
 */
export class PushSubscribeDto {
  @IsString()
  @MaxLength(2048)
  @IsUrl({ require_protocol: true, protocols: ['https'] })
  @IsAllowedPushEndpoint()
  endpoint!: string;

  @Type(() => PushKeysDto)
  @ValidateNested()
  keys!: PushKeysDto;
}

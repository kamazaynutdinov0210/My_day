import 'reflect-metadata';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { describe, expect, it } from 'vitest';
import { PushSubscribeDto } from './push-subscribe.dto';

const keys = { p256dh: 'B' + 'A'.repeat(86), auth: 'A'.repeat(22) };

async function endpointErrors(endpoint: string): Promise<string[]> {
  const dto = plainToInstance(PushSubscribeDto, { endpoint, keys });
  const errors = await validate(dto);
  return errors.flatMap((error) => Object.values(error.constraints ?? {}));
}

describe('PushSubscribeDto endpoint hardening', () => {
  it.each([
    'https://fcm.googleapis.com/fcm/send/abc123',
    'https://updates.push.services.mozilla.com/wpush/v2/gAAAA',
    'https://web.push.apple.com/QWxhK2x',
    'https://wns2-db5.notify.windows.com/w/?token=AwYAA',
  ])('accepts allowlisted HTTPS push endpoint: %s', async (endpoint) => {
    expect(await endpointErrors(endpoint)).toEqual([]);
  });

  it.each([
    'http://fcm.googleapis.com/fcm/send/abc123', // HTTP, even on an allowlisted host
    'https://127.0.0.1/push',
    'https://[::1]/push',
    'https://192.168.1.10/push',
    'https://169.254.169.254/latest/meta-data/',
    'https://push.example.com/abc', // HTTPS but not a browser push service
    'https://fcm.googleapis.com.evil.example/fcm/send/abc',
  ])('rejects endpoint: %s', async (endpoint) => {
    const messages = await endpointErrors(endpoint);
    expect(messages.length).toBeGreaterThan(0);
    expect(messages.join(' ')).toMatch(/endpoint/);
  });
});

import { describe, expect, it } from 'vitest';
import { plainToInstance } from 'class-transformer';
import { validateOrReject } from 'class-validator';
import { CreateReminderDto } from './create-reminder.dto';
import {ReminderChannel} from '../../common/enums';

describe('CreateReminderDto', () => {
  it('accepts a valid channel', async () => {
    const dto = plainToInstance(CreateReminderDto, {
      title: 'Stand up',
      remindAt: '2026-12-05T09:00:00.000Z',
      channel: ReminderChannel.BROWSER,
    });
    await expect(validateOrReject(dto)).resolves.toBeUndefined();
  });

  it('R4 inverted: rejects an invalid channel string', async () => {
    const dto = plainToInstance(CreateReminderDto, {
      title: 'Stand up',
      remindAt: '2026-12-05T09:00:00.000Z',
      channel: 'NOT_A_CHANNEL' as never,
    });
    await expect(validateOrReject(dto)).rejects.toBeDefined();
  });

  it('requires title and remindAt', async () => {
    const dto = plainToInstance(CreateReminderDto, {});
    await expect(validateOrReject(dto)).rejects.toBeDefined();
  });
});

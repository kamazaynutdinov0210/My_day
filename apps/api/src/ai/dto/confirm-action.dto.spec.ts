import 'reflect-metadata';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { describe, expect, it } from 'vitest';
import { ConfirmActionDto } from './confirm-action.dto';

const errorsOf = (type: string) => validate(plainToInstance(ConfirmActionDto, { action: { type, input: {} }, confirmed: true }));

describe('ConfirmActionDto', () => {
  it.each(['create_task', 'create_calendar_event', 'create_reminder', 'create_habit'])('lets %s through', async (type) => {
    expect(await errorsOf(type)).toEqual([]);
  });

  it('refuses everything else', async () => {
    expect(await errorsOf('drop_tables')).toHaveLength(1);
  });
});

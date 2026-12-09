import { Type } from 'class-transformer';
import { IsBoolean, IsIn, IsObject, ValidateNested } from 'class-validator';

export class ProposedActionDto {
  @IsIn(['create_task', 'create_calendar_event', 'create_reminder'])
  type!: 'create_task' | 'create_calendar_event' | 'create_reminder';

  @IsObject()
  input!: Record<string, unknown>;
}

export class ConfirmActionDto {
  @ValidateNested()
  @Type(() => ProposedActionDto)
  action!: ProposedActionDto;

  @IsBoolean()
  confirmed!: boolean;
}

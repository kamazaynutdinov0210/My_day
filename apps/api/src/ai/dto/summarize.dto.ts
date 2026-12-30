import { IsIn } from 'class-validator';
import { IsCuid } from '../../common/validators/is-cuid';

export class SummarizeDto {
  @IsIn(['note', 'message', 'email_message'])
  entityType!: 'note' | 'message' | 'email_message';

  @IsCuid()
  entityId!: string;
}

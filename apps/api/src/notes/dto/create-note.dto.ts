import {NoteType} from '../../common/enums';
import { IsEnum, IsOptional, IsString, Length } from 'class-validator';
import { IsCuid } from '../../common/validators/is-cuid';

export class CreateNoteDto {
  /** Chosen by the client: a second request with the same id brings that note up to date. */
  @IsOptional() @IsCuid() id?: string;
  @IsString() @Length(1, 500) title!: string;
  @IsString() content!: string;
  @IsOptional() @IsEnum(NoteType) type?: NoteType;
  @IsOptional() @IsCuid() projectId?: string;
  @IsOptional() @IsCuid() taskId?: string;
  @IsOptional() @IsCuid() eventId?: string;
  @IsOptional() @IsCuid({ each: true }) tagIds?: string[];
}

import { Transform, Type } from 'class-transformer';
import { IsInt, IsOptional, IsString, Max, MaxLength, Min } from 'class-validator';
import { DEFAULT_PAGE_SIZE } from '../../common/api-response';
import { toArray } from '../../common/transforms';
import { IsCuid } from '../../common/validators/is-cuid';

/** Query contract: packages/types NoteFilterParams plus pagination. */
export class ListNotesQuery {
  @IsOptional() @Transform(toArray) @IsCuid({ each: true }) tagIds?: string[];
  @IsOptional() @IsString() @MaxLength(200) search?: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) page = 1;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(100) pageSize = DEFAULT_PAGE_SIZE;
}

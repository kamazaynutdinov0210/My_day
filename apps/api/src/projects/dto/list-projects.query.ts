import { ProjectStatus, TaskPriority } from '../../common/enums';
import { Transform } from 'class-transformer';
import { IsEnum, IsOptional, IsString, MaxLength } from 'class-validator';
import { toArray } from '../../common/transforms';

/** Query contract: packages/types ProjectFilterParams plus pagination (clamped by parsePaging). */
export class ListProjectsQuery {
  @IsOptional() @Transform(toArray) @IsEnum(ProjectStatus, { each: true }) status?: ProjectStatus[];
  @IsOptional() @Transform(toArray) @IsEnum(TaskPriority, { each: true }) priority?: TaskPriority[];
  @IsOptional() @IsString() @MaxLength(200) search?: string;
  @IsOptional() @IsString() page?: string;
  @IsOptional() @IsString() pageSize?: string;
}

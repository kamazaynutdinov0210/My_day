import { IsBoolean, IsOptional } from 'class-validator';
import { Transform } from 'class-transformer';

/** Query contract for listing habits. */
export class ListHabitsQuery {
  @IsOptional()
  @Transform(({ value }) => (typeof value === 'string' ? value === 'true' : Boolean(value)))
  @IsBoolean()
  includeArchived?: boolean;
}

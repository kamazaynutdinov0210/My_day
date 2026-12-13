import { ArrayNotEmpty, ArrayMaxSize, IsArray } from 'class-validator';
import { IsCuid } from '../../common/validators/is-cuid';

export class ReorderHabitsDto {
  @IsArray()
  @ArrayNotEmpty()
  @ArrayMaxSize(50)
  @IsCuid({ each: true })
  orderedIds!: string[];
}

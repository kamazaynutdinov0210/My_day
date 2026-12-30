import { IsString, Length, IsOptional } from 'class-validator';

export class ChatDto {
  @IsString()
  @Length(1, 2000)
  message!: string;

  @IsOptional()
  @IsString()
  conversationId?: string;
}

import { IsOptional, IsString } from 'class-validator';
import { ApiPropertyOptional } from '@nestjs/swagger';

export class UpdateProfileDto {
  @ApiPropertyOptional({
    example: 'Adeola Johnson',
    description: 'Creator display name',
  })
  @IsOptional()
  @IsString()
  creatorName?: string;

  @ApiPropertyOptional({
    example: 'Fashion designer in Lagos creating everyday inspiration.',
    description: 'Creator bio / about text (max 160 characters)',
  })
  @IsOptional()
  @IsString()
  bio?: string;

  @ApiPropertyOptional({
    example: 'adeola',
    description:
      'Page handle, the part after buymeayard.com/. Changing it changes the page link. 3-30 letters, numbers, hyphens or underscores. 409 if another creator has it.',
  })
  @IsOptional()
  @IsString()
  slug?: string;
}

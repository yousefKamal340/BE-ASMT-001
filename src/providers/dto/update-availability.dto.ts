import { ApiProperty } from '@nestjs/swagger';
import { ProviderAvailability } from '@prisma/client';
import { IsEnum } from 'class-validator';

export class UpdateAvailabilityDto {
  @ApiProperty({ enum: ProviderAvailability, example: ProviderAvailability.AVAILABLE })
  @IsEnum(ProviderAvailability)
  availability!: ProviderAvailability;
}

import { Body, Controller, Get, Patch, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { UserRole } from '@prisma/client';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { Roles } from '../common/decorators/roles.decorator';
import { AuthenticatedUser } from '../common/types/authenticated-user';
import { NearbyProvidersQueryDto } from './dto/nearby-providers-query.dto';
import { UpdateAvailabilityDto } from './dto/update-availability.dto';
import { UpdateLocationDto } from './dto/update-location.dto';
import { ProvidersService } from './providers.service';

@ApiTags('providers')
@ApiBearerAuth()
@Controller('providers')
export class ProvidersController {
  constructor(private readonly providersService: ProvidersService) {}

  @Patch('me/availability')
  @Roles(UserRole.SERVICE_PROVIDER)
  @ApiOperation({ summary: 'Set the authenticated provider availability' })
  updateAvailability(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: UpdateAvailabilityDto,
  ) {
    return this.providersService.updateAvailability(user.id, dto);
  }

  @Patch('me/location')
  @Roles(UserRole.SERVICE_PROVIDER)
  @ApiOperation({ summary: 'Update the authenticated provider coordinates' })
  updateLocation(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: UpdateLocationDto,
  ) {
    return this.providersService.updateLocation(user.id, dto);
  }

  @Get('nearby')
  @Roles(UserRole.CUSTOMER)
  @ApiOperation({
    summary: 'Discover available providers near a pickup coordinate',
  })
  findNearby(@Query() query: NearbyProvidersQueryDto) {
    return this.providersService.findNearby(query);
  }
}

import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { UserRole } from '@prisma/client';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { Roles } from '../common/decorators/roles.decorator';
import { AuthenticatedUser } from '../common/types/authenticated-user';
import { CreateRequestDto } from './dto/create-request.dto';
import { RequestsService } from './requests.service';

@ApiTags('requests')
@ApiBearerAuth()
@Controller('requests')
export class RequestsController {
  constructor(private readonly requestsService: RequestsService) {}

  @Post()
  @Roles(UserRole.CUSTOMER)
  @ApiOperation({ summary: 'Create a pending service request' })
  create(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: CreateRequestDto,
  ) {
    return this.requestsService.create(user.id, dto);
  }

  @Get()
  @ApiOperation({
    summary: 'List requests visible to the authenticated user',
  })
  list(@CurrentUser() user: AuthenticatedUser) {
    return this.requestsService.listForUser(user);
  }

  @Post(':id/accept')
  @Roles(UserRole.SERVICE_PROVIDER)
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Accept a pending request as an available provider' })
  accept(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.requestsService.accept(id, user);
  }

  @Post(':id/complete')
  @Roles(UserRole.SERVICE_PROVIDER)
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Complete an accepted request' })
  complete(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.requestsService.complete(id, user);
  }

  @Post(':id/cancel')
  @Roles(UserRole.CUSTOMER)
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Cancel a pending request owned by the customer' })
  cancel(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.requestsService.cancel(id, user);
  }
}

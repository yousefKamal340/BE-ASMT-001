import { Controller, Get } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { CacheService } from '../cache/cache.service';
import { Public } from '../common/decorators/public.decorator';

@ApiTags('health')
@Controller('health')
export class HealthController {
  constructor(private readonly cache: CacheService) {}

  @Public()
  @Get()
  @ApiOperation({ summary: 'Liveness check' })
  check() {
    return {
      status: 'ok',
      redis: this.cache.isReady() ? 'up' : 'disabled',
    };
  }
}

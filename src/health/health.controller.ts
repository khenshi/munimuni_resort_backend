import { Controller, Get } from '@nestjs/common';
import { SkipThrottle } from '@nestjs/throttler';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { ZodResponse } from 'nestjs-zod';
import { Public } from '../auth/decorators/auth.decorators';
import { ApiServiceUnavailableError } from '../common/http/swagger-error.decorators';
import { HealthService } from './health.service';
import { LivenessDto, ReadinessDto } from './health.dto';

@ApiTags('Health')
@Public()
@SkipThrottle()
@Controller('health')
export class HealthController {
  constructor(private readonly healthService: HealthService) {}

  @Get('live')
  @ApiOperation({ summary: 'Check whether the API process is running' })
  @ZodResponse({ type: LivenessDto })
  getLiveness(): LivenessDto {
    return this.healthService.getLiveness();
  }

  @Get('ready')
  @ApiOperation({ summary: 'Check whether required services are available' })
  @ApiServiceUnavailableError('Database is unavailable')
  @ZodResponse({ type: ReadinessDto })
  getReadiness(): Promise<ReadinessDto> {
    return this.healthService.getReadiness();
  }
}

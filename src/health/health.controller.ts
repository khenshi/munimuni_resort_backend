import { Controller, Get, HttpStatus } from '@nestjs/common';
import { SkipThrottle } from '@nestjs/throttler';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { ZodResponse } from 'nestjs-zod';
import { Public } from '../auth/decorators/auth.decorators';
import { ApiServiceUnavailableError } from '../common/http/swagger-error.decorators';
import { ApiSuccessExample } from '../common/http/swagger-success.decorators';
import {
  LIVENESS_EXAMPLE,
  READINESS_EXAMPLE,
} from '../common/http/swagger-success.examples';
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
  @ApiSuccessExample(LivenessDto, LIVENESS_EXAMPLE)
  @ZodResponse({ status: HttpStatus.OK, type: LivenessDto })
  getLiveness(): LivenessDto {
    return this.healthService.getLiveness();
  }

  @Get('ready')
  @ApiOperation({ summary: 'Check whether required services are available' })
  @ApiServiceUnavailableError('Database is unavailable')
  @ApiSuccessExample(ReadinessDto, READINESS_EXAMPLE)
  @ZodResponse({ status: HttpStatus.OK, type: ReadinessDto })
  getReadiness(): Promise<ReadinessDto> {
    return this.healthService.getReadiness();
  }
}

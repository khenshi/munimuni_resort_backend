import { Injectable, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Environment } from '../config/environment.schema';
import { PrismaService } from '../prisma/prisma.service';
import { LivenessDto, ReadinessDto } from './health.dto';

@Injectable()
export class HealthService {
  constructor(
    private readonly config: ConfigService<Environment, true>,
    private readonly prisma: PrismaService,
  ) {}

  getLiveness(): LivenessDto {
    return {
      status: 'ok',
      service: this.config.getOrThrow('APP_NAME', { infer: true }),
      timestamp: new Date().toISOString(),
      uptime: process.uptime(),
    };
  }

  async getReadiness(): Promise<ReadinessDto> {
    try {
      await this.prisma.$queryRaw`SELECT 1`;
    } catch {
      throw new ServiceUnavailableException('Database is unavailable');
    }

    return { ...this.getLiveness(), checks: { database: 'up' } };
  }
}

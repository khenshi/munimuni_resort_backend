import { Injectable, OnModuleDestroy } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Environment } from '../config/environment.schema';
import { PrismaClient } from '../generated/prisma/client';
import { createDatabaseAdapter } from './database-adapter';

@Injectable()
export class PrismaService extends PrismaClient implements OnModuleDestroy {
  constructor(config: ConfigService<Environment, true>) {
    const adapter = createDatabaseAdapter(
      config.getOrThrow('DATABASE_URL', { infer: true }),
      config.get('DATABASE_PROVIDER', { infer: true }),
    );

    super({ adapter });
  }

  async onModuleDestroy(): Promise<void> {
    await this.$disconnect();
  }
}

import { ConfigService } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import { Logger } from 'nestjs-pino';
import { AppModule } from './app.module';
import { configureApp } from './app.setup';
import { Environment } from './config/environment.schema';

async function bootstrap() {
  const app = await NestFactory.create(AppModule, { bufferLogs: true });
  app.useLogger(app.get(Logger));

  const config = app.get<ConfigService<Environment, true>>(ConfigService);
  configureApp(app, config);
  app.enableShutdownHooks();

  await app.listen(
    config.getOrThrow('PORT', { infer: true }),
    config.getOrThrow('HOST', { infer: true }),
  );
}

void bootstrap();

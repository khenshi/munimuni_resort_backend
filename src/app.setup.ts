import { INestApplication } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import cookieParser from 'cookie-parser';
import helmet from 'helmet';
import { cleanupOpenApiDoc } from 'nestjs-zod';
import { Environment } from './config/environment.schema';

export function configureApp(
  app: INestApplication,
  config: ConfigService<Environment, true>,
): void {
  const apiPrefix = config.getOrThrow('API_PREFIX', { infer: true });

  app.use(helmet());
  app.use(cookieParser());
  app.enableCors({
    origin: config.getOrThrow('CORS_ORIGINS', { infer: true }),
    credentials: true,
  });
  app.setGlobalPrefix(apiPrefix);

  if (config.getOrThrow('SWAGGER_ENABLED', { infer: true })) {
    const swaggerConfig = new DocumentBuilder()
      .setTitle('MuniMuni Resort Management API')
      .setDescription('REST API for resort operations')
      .setVersion('1.0')
      .addBearerAuth()
      .build();
    const document = SwaggerModule.createDocument(app, swaggerConfig);

    SwaggerModule.setup(`${apiPrefix}/docs`, app, cleanupOpenApiDoc(document), {
      swaggerOptions: {
        persistAuthorization: true,
      },
    });
  }
}

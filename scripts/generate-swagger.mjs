import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { ConfigService } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { cleanupOpenApiDoc } from 'nestjs-zod';

const documentationEnvironment = {
  NODE_ENV: 'test',
  CORS_ORIGINS: 'http://localhost:3000',
  DATABASE_URL: 'postgresql://swagger:swagger@localhost:5432/swagger',
  JWT_ACCESS_SECRET: 'swagger-access-secret-with-32-characters',
  JWT_REFRESH_SECRET: 'swagger-refresh-secret-with-32-characters',
  CLOUDINARY_CLOUD_NAME: 'swagger-cloud',
  CLOUDINARY_API_KEY: 'swagger-api-key',
  CLOUDINARY_API_SECRET: 'swagger-api-secret',
};

for (const [key, value] of Object.entries(documentationEnvironment)) {
  if (!process.env[key]) process.env[key] = value;
}

const { AppModule } = await import('../dist/app.module.js');
const app = await NestFactory.create(AppModule, { logger: ['error'] });

try {
  const config = app.get(ConfigService);
  const apiPrefix = config.getOrThrow('API_PREFIX');
  app.setGlobalPrefix(apiPrefix);

  const swaggerConfig = new DocumentBuilder()
    .setTitle('MuniMuni Resort Management API')
    .setDescription('REST API for resort operations')
    .setVersion('1.0')
    .addBearerAuth()
    .build();
  const document = cleanupOpenApiDoc(
    SwaggerModule.createDocument(app, swaggerConfig),
  );
  const outputDirectory = resolve('.temp');
  const outputPath = resolve(outputDirectory, 'openapi.json');

  await mkdir(outputDirectory, { recursive: true });
  await writeFile(outputPath, `${JSON.stringify(document, null, 2)}\n`, 'utf8');
  process.stdout.write(`Swagger document generated at ${outputPath}\n`);
} finally {
  await app.close();
}

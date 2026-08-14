import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Request } from 'express';
import { Environment } from '../../config/environment.schema';

@Injectable()
export class TrustedOriginGuard implements CanActivate {
  constructor(private readonly config: ConfigService<Environment, true>) {}

  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest<Request>();
    const origin = request.headers.origin;
    const allowedOrigins = this.config.getOrThrow('CORS_ORIGINS', {
      infer: true,
    });

    if (!origin || !allowedOrigins.includes(origin)) {
      throw new ForbiddenException('Request origin is not allowed');
    }

    return true;
  }
}

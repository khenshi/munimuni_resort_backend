import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Request, Response } from 'express';
import { Environment } from '../../config/environment.schema';

@Injectable()
export class AuthCookieService {
  constructor(private readonly config: ConfigService<Environment, true>) {}

  read(request: Request): string | undefined {
    const cookies = request.cookies as Record<string, unknown> | undefined;
    const value = cookies?.[this.name];
    return typeof value === 'string' ? value : undefined;
  }

  set(response: Response, refreshToken: string): void {
    response.cookie(this.name, refreshToken, {
      ...this.options,
      maxAge:
        this.config.getOrThrow('JWT_REFRESH_TTL_SECONDS', { infer: true }) *
        1_000,
    });
  }

  clear(response: Response): void {
    response.clearCookie(this.name, this.options);
  }

  private get name(): string {
    return this.config.getOrThrow('AUTH_COOKIE_NAME', { infer: true });
  }

  private get options() {
    const prefix = this.config.getOrThrow('API_PREFIX', { infer: true });

    return {
      httpOnly: true,
      secure: this.config.getOrThrow('AUTH_COOKIE_SECURE', { infer: true }),
      sameSite: this.config.getOrThrow('AUTH_COOKIE_SAME_SITE', {
        infer: true,
      }),
      path: `/${prefix}/auth`,
    } as const;
  }
}

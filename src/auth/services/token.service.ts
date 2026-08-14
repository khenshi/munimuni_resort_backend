import { createHash, randomUUID } from 'node:crypto';
import { Injectable, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { z } from 'zod';
import { Environment } from '../../config/environment.schema';
import { AccessTokenPayload, RefreshTokenPayload } from '../auth.types';

const accessTokenSchema = z.object({
  sub: z.uuid(),
  sid: z.uuid(),
  type: z.literal('access'),
  role: z.string(),
  permissions: z.array(z.string()),
  mustChangePassword: z.boolean(),
});

const refreshTokenSchema = z.object({
  sub: z.uuid(),
  sid: z.uuid(),
  type: z.literal('refresh'),
});

@Injectable()
export class TokenService {
  constructor(
    private readonly jwt: JwtService,
    private readonly config: ConfigService<Environment, true>,
  ) {}

  signAccessToken(payload: AccessTokenPayload): Promise<string> {
    return this.jwt.signAsync(payload, {
      secret: this.config.getOrThrow('JWT_ACCESS_SECRET', { infer: true }),
      expiresIn: this.accessTokenTtl,
      issuer: this.issuer,
      audience: this.audience,
    });
  }

  signRefreshToken(payload: RefreshTokenPayload): Promise<string> {
    return this.jwt.signAsync(payload, {
      secret: this.config.getOrThrow('JWT_REFRESH_SECRET', { infer: true }),
      expiresIn: this.refreshTokenTtl,
      issuer: this.issuer,
      audience: this.audience,
      jwtid: randomUUID(),
    });
  }

  async verifyAccessToken(token: string): Promise<AccessTokenPayload> {
    try {
      const payload = await this.jwt.verifyAsync<Record<string, unknown>>(
        token,
        {
          secret: this.config.getOrThrow('JWT_ACCESS_SECRET', { infer: true }),
          issuer: this.issuer,
          audience: this.audience,
        },
      );
      return accessTokenSchema.parse(payload);
    } catch {
      throw new UnauthorizedException('Invalid or expired access token');
    }
  }

  async verifyRefreshToken(token: string): Promise<RefreshTokenPayload> {
    try {
      const payload = await this.jwt.verifyAsync<Record<string, unknown>>(
        token,
        {
          secret: this.config.getOrThrow('JWT_REFRESH_SECRET', { infer: true }),
          issuer: this.issuer,
          audience: this.audience,
        },
      );
      return refreshTokenSchema.parse(payload);
    } catch {
      throw new UnauthorizedException('Invalid or expired refresh token');
    }
  }

  hashRefreshToken(token: string): string {
    return createHash('sha256').update(token).digest('hex');
  }

  get accessTokenTtl(): number {
    return this.config.getOrThrow('JWT_ACCESS_TTL_SECONDS', { infer: true });
  }

  get refreshTokenTtl(): number {
    return this.config.getOrThrow('JWT_REFRESH_TTL_SECONDS', { infer: true });
  }

  private get issuer(): string {
    return this.config.getOrThrow('JWT_ISSUER', { infer: true });
  }

  private get audience(): string {
    return this.config.getOrThrow('JWT_AUDIENCE', { infer: true });
  }
}

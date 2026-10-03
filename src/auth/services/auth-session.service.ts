import { Injectable, UnauthorizedException } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import type { AccessTokenPayload } from '../auth.types';

@Injectable()
export class AuthSessionService {
  constructor(private readonly prisma: PrismaService) {}

  async validate(payload: AccessTokenPayload): Promise<void> {
    const session = await this.prisma.authSession.findUnique({
      where: { id: payload.sid },
      select: {
        userId: true,
        revokedAt: true,
        expiresAt: true,
        user: { select: { status: true } },
      },
    });
    if (
      !session ||
      session.userId !== payload.sub ||
      session.revokedAt ||
      session.expiresAt <= new Date() ||
      session.user.status !== 'ACTIVE'
    ) {
      throw new UnauthorizedException('Session is invalid or expired');
    }
  }
}

import {
  createHash,
  createHmac,
  randomBytes,
  randomInt,
  randomUUID,
  timingSafeEqual,
} from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import {
  BadRequestException,
  Injectable,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { AuditService } from '../../audit/audit.service';
import { Environment } from '../../config/environment.schema';
import { PrismaService } from '../../prisma/prisma.service';
import type { SessionContext } from '../auth.types';
import type {
  ForgotPasswordDto,
  PasswordResetTokenResponseDto,
  ResetPasswordDto,
  VerifyPasswordResetOtpDto,
} from '../dto/auth.dto';
import { lockAccount, replaceAccountPassword } from './account-security';
import { PasswordService } from './password.service';
import { ResendEmailService } from './resend-email.service';

const HOUR = 3_600_000;
export const RECOVERY_MESSAGE =
  'If this account is eligible, a password recovery code will be sent to its email address.';
const INVALID_CREDENTIAL = 'Password recovery credential is invalid or expired';

@Injectable()
export class PasswordRecoveryService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService<Environment, true>,
    private readonly email: ResendEmailService,
    private readonly passwords: PasswordService,
    private readonly audit: AuditService,
  ) {}

  async request(dto: ForgotPasswordDto): Promise<{ message: string }> {
    this.assertEnabled();
    const started = performance.now();
    try {
      const candidate = await this.prisma.user.findUnique({
        where: { email: dto.email },
        select: { id: true },
      });
      if (!candidate) return { message: RECOVERY_MESSAGE };
      const challenge = await this.prisma.$transaction(async (tx) => {
        await lockAccount(tx, candidate.id);
        const user = await tx.user.findUnique({
          where: { id: candidate.id },
          select: { email: true, status: true },
        });
        if (!user || user.email !== dto.email || user.status !== 'ACTIVE')
          return null;
        const now = new Date();
        const previous = await tx.passwordRecovery.findUnique({
          where: { userId: candidate.id },
        });
        const sameWindow =
          previous && now.getTime() - previous.windowStartedAt.getTime() < HOUR;
        if (
          previous &&
          (now.getTime() - previous.lastSentAt.getTime() < 60_000 ||
            (sameWindow &&
              (previous.sendCount >= 5 || previous.failedAttempts >= 5)))
        )
          return null;
        const challengeId = randomUUID();
        const otp = randomInt(0, 1_000_000).toString().padStart(6, '0');
        const data = {
          challengeId,
          otpHash: this.hashOtp(challengeId, otp),
          otpExpiresAt: new Date(now.getTime() + 600_000),
          deliveredAt: null,
          resetTokenHash: null,
          resetExpiresAt: null,
          lastSentAt: now,
          windowStartedAt: sameWindow ? previous.windowStartedAt : now,
          sendCount: sameWindow ? previous.sendCount + 1 : 1,
          failedAttempts: sameWindow ? previous.failedAttempts : 0,
        };
        await tx.passwordRecovery.upsert({
          where: { userId: candidate.id },
          create: { userId: candidate.id, ...data },
          update: data,
        });
        return { challengeId, otp, userId: candidate.id };
      });
      if (challenge) {
        const delivered = await this.email.sendPasswordOtp(
          dto.email,
          challenge.otp,
          challenge.challengeId,
        );
        await this.prisma.$transaction(async (tx) => {
          await lockAccount(tx, challenge.userId);
          await tx.passwordRecovery.updateMany({
            where: {
              userId: challenge.userId,
              challengeId: challenge.challengeId,
              otpHash: { not: null },
            },
            data: delivered
              ? { deliveredAt: new Date() }
              : { otpHash: null, otpExpiresAt: null, deliveredAt: null },
          });
        });
      }
      return { message: RECOVERY_MESSAGE };
    } finally {
      await delay(Math.max(0, 3000 - (performance.now() - started)));
    }
  }

  async verify(
    dto: VerifyPasswordResetOtpDto,
  ): Promise<PasswordResetTokenResponseDto> {
    this.assertEnabled();
    const candidate = await this.prisma.user.findUnique({
      where: { email: dto.email },
      select: { id: true },
    });
    if (!candidate) throw new BadRequestException(INVALID_CREDENTIAL);
    const result = await this.prisma.$transaction(async (tx) => {
      await lockAccount(tx, candidate.id);
      const user = await tx.user.findUnique({
        where: { id: candidate.id },
        select: { email: true, status: true },
      });
      const recovery = await tx.passwordRecovery.findUnique({
        where: { userId: candidate.id },
      });
      const now = new Date();
      if (
        !user ||
        user.email !== dto.email ||
        user.status !== 'ACTIVE' ||
        !recovery?.otpHash ||
        !recovery.deliveredAt ||
        !recovery.otpExpiresAt ||
        recovery.otpExpiresAt <= now ||
        recovery.failedAttempts >= 5
      )
        return null;
      const valid = timingSafeEqual(
        Buffer.from(recovery.otpHash, 'hex'),
        Buffer.from(this.hashOtp(recovery.challengeId, dto.otp), 'hex'),
      );
      if (!valid) {
        await tx.passwordRecovery.update({
          where: { userId: candidate.id },
          data: { failedAttempts: { increment: 1 } },
        });
        return null;
      }
      const resetToken = randomBytes(32).toString('hex');
      const expiresAt = new Date(now.getTime() + 300_000);
      await tx.passwordRecovery.update({
        where: { userId: candidate.id },
        data: {
          otpHash: null,
          otpExpiresAt: null,
          deliveredAt: null,
          resetTokenHash: this.hashToken(resetToken),
          resetExpiresAt: expiresAt,
        },
      });
      return { resetToken, expiresAt: expiresAt.toISOString() };
    });
    if (!result) throw new BadRequestException(INVALID_CREDENTIAL);
    return result;
  }

  async reset(dto: ResetPasswordDto, context: SessionContext): Promise<void> {
    this.assertEnabled();
    const resetTokenHash = this.hashToken(dto.resetToken);
    const candidate = await this.prisma.passwordRecovery.findUnique({
      where: { resetTokenHash },
    });
    if (!candidate?.resetExpiresAt || candidate.resetExpiresAt <= new Date())
      throw new BadRequestException(INVALID_CREDENTIAL);
    const passwordHash = await this.passwords.hash(dto.newPassword);
    await this.prisma.$transaction(
      async (tx) => {
        await lockAccount(tx, candidate.userId);
        const user = await tx.user.findUnique({
          where: { id: candidate.userId },
          select: { status: true, passwordHash: true },
        });
        const recovery = await tx.passwordRecovery.findUnique({
          where: { userId: candidate.userId },
        });
        const now = new Date();
        if (
          !user ||
          user.status !== 'ACTIVE' ||
          recovery?.resetTokenHash !== resetTokenHash ||
          !recovery.resetExpiresAt ||
          recovery.resetExpiresAt <= now
        )
          throw new BadRequestException(INVALID_CREDENTIAL);
        if (await this.passwords.verify(user.passwordHash, dto.newPassword))
          throw new BadRequestException(
            'New password must be different from the current password',
          );
        if (recovery.resetExpiresAt <= new Date())
          throw new BadRequestException(INVALID_CREDENTIAL);
        await replaceAccountPassword(
          tx,
          candidate.userId,
          passwordHash,
          false,
          new Date(),
        );
        await this.audit.record(
          {
            actorUserId: candidate.userId,
            action: 'AUTH_PASSWORD_RECOVERED',
            targetType: 'USER',
            targetId: candidate.userId,
            details: { sessionsRevoked: true, mustChangePassword: false },
            context,
          },
          tx,
        );
      },
      { timeout: 10_000 },
    );
  }

  private assertEnabled(): void {
    if (
      !this.config.getOrThrow('PASSWORD_RECOVERY_ENABLED', { infer: true }) ||
      this.config.getOrThrow('EMAIL_PROVIDER', { infer: true }) === 'disabled'
    )
      throw new ServiceUnavailableException('Password recovery is unavailable');
  }

  private hashOtp(challengeId: string, otp: string): string {
    return createHmac(
      'sha256',
      this.config.getOrThrow('PASSWORD_RECOVERY_SECRET', { infer: true }),
    )
      .update(`${challengeId}:${otp}`)
      .digest('hex');
  }

  private hashToken(token: string): string {
    return createHash('sha256').update(token).digest('hex');
  }
}

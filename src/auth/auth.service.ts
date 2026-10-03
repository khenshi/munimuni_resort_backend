import { randomUUID } from 'node:crypto';
import {
  BadRequestException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { AuditService } from '../audit/audit.service';
import { Prisma } from '../generated/prisma/client';
import { UserStatus } from '../generated/prisma/enums';
import { PrismaService } from '../prisma/prisma.service';
import {
  AuthResponseDto,
  ChangePasswordDto,
  CurrentUserDto,
  LoginDto,
  UpdateOwnProfileDto,
} from './dto/auth.dto';
import { SessionContext } from './auth.types';
import {
  replaceAccountPassword,
  lockAccount,
} from './services/account-security';
import { PasswordService } from './services/password.service';
import { TokenService } from './services/token.service';

const userWithAuthorization = {
  id: true,
  email: true,
  passwordHash: true,
  firstName: true,
  lastName: true,
  status: true,
  mustChangePassword: true,
  role: {
    select: {
      key: true,
      rolePermissions: { select: { permission: { select: { key: true } } } },
    },
  },
} satisfies Prisma.UserSelect;

const DUMMY_PASSWORD_HASH =
  '$argon2id$v=19$m=65536,p=4,t=3$v2fRpY0BBAM4602Hs5Jqyg$/a2nGg2NQ4W+z1ICVtVZVyAiMqaT/4bv2YzVXp2cEUQ';

type AuthorizedUser = Prisma.UserGetPayload<{
  select: typeof userWithAuthorization;
}>;

@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly passwords: PasswordService,
    private readonly tokens: TokenService,
    private readonly audit: AuditService,
  ) {}

  async login(
    dto: LoginDto,
    context: SessionContext,
  ): Promise<{ response: AuthResponseDto; refreshToken: string }> {
    const user = await this.prisma.user.findUnique({
      where: { email: dto.email },
      select: userWithAuthorization,
    });

    const passwordIsValid = await this.passwords.verify(
      user?.passwordHash ?? DUMMY_PASSWORD_HASH,
      dto.password,
    );

    if (!user || user.status !== UserStatus.ACTIVE || !passwordIsValid) {
      await this.recordFailedLogin(dto.email, context);
      throw new UnauthorizedException('Invalid email or password');
    }

    const sessionId = randomUUID();
    const refreshToken = await this.tokens.signRefreshToken({
      sub: user.id,
      sid: sessionId,
      type: 'refresh',
    });
    const now = new Date();

    const authorizedUser = await this.prisma.$transaction(
      async (transaction) => {
        await lockAccount(transaction, user.id);
        const current = await transaction.user.findUnique({
          where: { id: user.id },
          select: userWithAuthorization,
        });
        if (
          !current ||
          current.status !== UserStatus.ACTIVE ||
          current.passwordHash !== user.passwordHash ||
          current.email !== user.email
        ) {
          throw new UnauthorizedException('Invalid email or password');
        }
        await transaction.authSession.create({
          data: {
            id: sessionId,
            userId: user.id,
            refreshTokenHash: this.tokens.hashRefreshToken(refreshToken),
            expiresAt: this.refreshExpiresAt(now),
            ipAddress: context.ipAddress,
            userAgent: context.userAgent,
          },
        });
        await transaction.user.update({
          where: { id: user.id },
          data: { lastLoginAt: now },
        });
        await this.audit.record(
          {
            actorUserId: user.id,
            action: 'AUTH_LOGIN_SUCCEEDED',
            targetType: 'AUTH_SESSION',
            targetId: sessionId,
            context,
          },
          transaction,
        );
        return current;
      },
    );

    return {
      response: await this.createAuthResponse(authorizedUser, sessionId),
      refreshToken,
    };
  }

  async refresh(
    refreshToken: string | undefined,
  ): Promise<{ response: AuthResponseDto; refreshToken: string }> {
    if (!refreshToken) {
      throw new UnauthorizedException('Refresh token is required');
    }

    const payload = await this.tokens.verifyRefreshToken(refreshToken);
    const replacement = await this.tokens.signRefreshToken(payload);
    const now = new Date();
    const presentedHash = this.tokens.hashRefreshToken(refreshToken);
    const replacementHash = this.tokens.hashRefreshToken(replacement);

    const user = await this.prisma.$transaction(async (transaction) => {
      await lockAccount(transaction, payload.sub);
      const account = await transaction.user.findUnique({
        where: { id: payload.sub },
        select: userWithAuthorization,
      });

      if (!account || account.status !== UserStatus.ACTIVE) {
        await transaction.authSession.updateMany({
          where: { id: payload.sid, userId: payload.sub, revokedAt: null },
          data: { revokedAt: now },
        });
        return null;
      }

      const rotated = await transaction.authSession.updateMany({
        where: {
          id: payload.sid,
          userId: payload.sub,
          refreshTokenHash: presentedHash,
          revokedAt: null,
          expiresAt: { gt: now },
        },
        data: {
          refreshTokenHash: replacementHash,
          expiresAt: this.refreshExpiresAt(now),
          lastUsedAt: now,
        },
      });

      if (rotated.count !== 1) {
        await transaction.authSession.updateMany({
          where: { id: payload.sid, userId: payload.sub, revokedAt: null },
          data: { revokedAt: now },
        });
        return null;
      }

      return account;
    });

    if (!user) {
      throw new UnauthorizedException('Refresh session is invalid');
    }

    return {
      response: await this.createAuthResponse(user, payload.sid),
      refreshToken: replacement,
    };
  }

  async logout(
    refreshToken: string | undefined,
    context: SessionContext,
  ): Promise<void> {
    if (!refreshToken) return;

    try {
      const payload = await this.tokens.verifyRefreshToken(refreshToken);
      await this.prisma.$transaction(async (transaction) => {
        await lockAccount(transaction, payload.sub);
        const revoked = await transaction.authSession.updateMany({
          where: {
            id: payload.sid,
            userId: payload.sub,
            refreshTokenHash: this.tokens.hashRefreshToken(refreshToken),
            revokedAt: null,
          },
          data: { revokedAt: new Date() },
        });
        if (revoked.count === 1) {
          await this.audit.record(
            {
              actorUserId: payload.sub,
              action: 'AUTH_LOGOUT',
              targetType: 'AUTH_SESSION',
              targetId: payload.sid,
              context,
            },
            transaction,
          );
        }
      });
    } catch {
      // Logout stays idempotent and the controller always clears the cookie.
    }
  }

  async logoutAll(userId: string, context: SessionContext): Promise<void> {
    await this.prisma.$transaction(async (transaction) => {
      await lockAccount(transaction, userId);
      const revoked = await transaction.authSession.updateMany({
        where: { userId, revokedAt: null },
        data: { revokedAt: new Date() },
      });
      await this.audit.record(
        {
          actorUserId: userId,
          action: 'AUTH_LOGOUT_ALL',
          targetType: 'USER',
          targetId: userId,
          details: { sessionsRevoked: revoked.count },
          context,
        },
        transaction,
      );
    });
  }

  async changePassword(
    userId: string,
    dto: ChangePasswordDto,
    context: SessionContext,
  ): Promise<void> {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { passwordHash: true, status: true },
    });

    if (
      !user ||
      user.status !== UserStatus.ACTIVE ||
      !(await this.passwords.verify(user.passwordHash, dto.currentPassword))
    ) {
      throw new UnauthorizedException('Current password is incorrect');
    }

    if (await this.passwords.verify(user.passwordHash, dto.newPassword)) {
      throw new BadRequestException(
        'New password must be different from the current password',
      );
    }

    const passwordHash = await this.passwords.hash(dto.newPassword);
    const now = new Date();

    await this.prisma.$transaction(async (transaction) => {
      await lockAccount(transaction, userId);
      const current = await transaction.user.findUnique({
        where: { id: userId },
        select: { status: true, passwordHash: true },
      });
      if (
        !current ||
        current.status !== UserStatus.ACTIVE ||
        current.passwordHash !== user.passwordHash
      )
        throw new UnauthorizedException('Current password is incorrect');
      await replaceAccountPassword(
        transaction,
        userId,
        passwordHash,
        false,
        now,
      );
      await this.audit.record(
        {
          actorUserId: userId,
          action: 'AUTH_PASSWORD_CHANGED',
          targetType: 'USER',
          targetId: userId,
          details: { mustChangePassword: false, sessionsRevoked: true },
          context,
        },
        transaction,
      );
    });
  }

  async getCurrentUser(userId: string): Promise<CurrentUserDto> {
    const user = await this.findAuthorizedUserById(userId);

    if (!user || user.status !== UserStatus.ACTIVE) {
      throw new UnauthorizedException('Account is unavailable');
    }

    return this.toCurrentUser(user);
  }

  async updateOwnProfile(
    userId: string,
    dto: UpdateOwnProfileDto,
    context: SessionContext,
  ): Promise<CurrentUserDto> {
    const user = await this.prisma.$transaction(async (transaction) => {
      const account = await transaction.user.findUnique({
        where: { id: userId },
        select: { status: true },
      });

      if (!account || account.status !== UserStatus.ACTIVE) {
        throw new UnauthorizedException('Account is unavailable');
      }

      const updated = await transaction.user.update({
        where: { id: userId },
        data: {
          firstName: dto.firstName,
          lastName: dto.lastName,
        },
        select: userWithAuthorization,
      });
      await this.audit.record(
        {
          actorUserId: userId,
          action: 'USER_PROFILE_UPDATED',
          targetType: 'USER',
          targetId: userId,
          details: {
            fieldsUpdated: Object.keys(dto),
          },
          context,
        },
        transaction,
      );

      return updated;
    });

    return this.toCurrentUser(user);
  }

  private findAuthorizedUserById(userId: string) {
    return this.prisma.user.findUnique({
      where: { id: userId },
      select: userWithAuthorization,
    });
  }

  private async createAuthResponse(
    user: NonNullable<AuthorizedUser>,
    sessionId: string,
  ): Promise<AuthResponseDto> {
    const currentUser = this.toCurrentUser(user);
    const accessToken = await this.tokens.signAccessToken({
      sub: user.id,
      sid: sessionId,
      type: 'access',
      role: currentUser.role,
      permissions: currentUser.permissions,
      mustChangePassword: user.mustChangePassword,
    });

    return {
      accessToken,
      tokenType: 'Bearer',
      expiresIn: this.tokens.accessTokenTtl,
      user: currentUser,
    };
  }

  private toCurrentUser(user: NonNullable<AuthorizedUser>): CurrentUserDto {
    return {
      id: user.id,
      email: user.email,
      firstName: user.firstName,
      lastName: user.lastName,
      role: user.role.key,
      permissions: user.role.rolePermissions.map(
        ({ permission }) => permission.key,
      ),
      mustChangePassword: user.mustChangePassword,
    };
  }

  private refreshExpiresAt(from: Date): Date {
    return new Date(from.getTime() + this.tokens.refreshTokenTtl * 1_000);
  }

  private async recordFailedLogin(
    email: string,
    context: SessionContext,
  ): Promise<void> {
    try {
      await this.audit.record({
        action: 'AUTH_LOGIN_FAILED',
        targetType: 'USER',
        details: { email },
        context,
      });
    } catch {
      // Audit availability must not change the generic authentication failure.
    }
  }
}

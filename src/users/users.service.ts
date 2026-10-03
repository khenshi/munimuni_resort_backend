import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '../generated/prisma/client';
import { UserStatus } from '../generated/prisma/enums';
import type { AccessTokenPayload } from '../auth/auth.types';
import type { SessionContext } from '../auth/auth.types';
import {
  invalidatePasswordRecovery,
  lockAccount,
  replaceAccountPassword,
} from '../auth/services/account-security';
import { PasswordService } from '../auth/services/password.service';
import { AuditService } from '../audit/audit.service';
import { PrismaService } from '../prisma/prisma.service';
import {
  CreateUserDto,
  ListUsersQueryDto,
  ResetUserPasswordDto,
  UpdateUserDto,
  UpdateUserStatusDto,
  UserListResponseDto,
  UserResponseDto,
} from './dto/users.dto';

const ADMIN_ASSIGNABLE_ROLES = [
  'MANAGER',
  'FRONT_DESK',
  'HOUSEKEEPING',
  'HR',
  'STAFF',
] as const;
const ALL_ROLES = [
  'SUPERADMIN',
  'ADMIN',
  'MANAGER',
  'FRONT_DESK',
  'HOUSEKEEPING',
  'HR',
  'STAFF',
] as const;

const userSelect = {
  id: true,
  email: true,
  firstName: true,
  lastName: true,
  status: true,
  mustChangePassword: true,
  role: { select: { key: true } },
  lastLoginAt: true,
  createdAt: true,
  updatedAt: true,
} satisfies Prisma.UserSelect;

type ManagedUser = Prisma.UserGetPayload<{ select: typeof userSelect }>;
type RoleKey = (typeof ALL_ROLES)[number];

@Injectable()
export class UsersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly passwords: PasswordService,
    private readonly audit: AuditService,
  ) {}

  async create(
    actor: AccessTokenPayload,
    dto: CreateUserDto,
    context: SessionContext,
  ): Promise<UserResponseDto> {
    this.assertRoleAssignable(actor, dto.role);

    const role = await this.prisma.role.findUnique({
      where: { key: dto.role },
      select: { id: true },
    });

    if (!role) throw new BadRequestException('Role does not exist');

    const passwordHash = await this.passwords.hash(dto.temporaryPassword);

    try {
      return await this.prisma.$transaction(async (transaction) => {
        const user = await transaction.user.create({
          data: {
            email: dto.email,
            firstName: dto.firstName,
            lastName: dto.lastName,
            passwordHash,
            roleId: role.id,
            mustChangePassword: true,
          },
          select: userSelect,
        });
        await this.audit.record(
          {
            actorUserId: actor.sub,
            action: 'USER_CREATED',
            targetType: 'USER',
            targetId: user.id,
            details: { after: this.auditSnapshot(user) },
            context,
          },
          transaction,
        );
        return this.toResponse(user);
      });
    } catch (error: unknown) {
      this.throwIfDuplicateEmail(error);
      throw error;
    }
  }

  async findAll(
    actor: AccessTokenPayload,
    query: ListUsersQueryDto,
  ): Promise<UserListResponseDto> {
    const where: Prisma.UserWhereInput = {
      role: { key: { in: this.visibleRoles(actor) } },
      status: query.status,
    };

    if (query.role) {
      where.role = {
        key: {
          in: this.visibleRoles(actor).filter((role) => role === query.role),
        },
      };
    }

    if (query.search) {
      where.OR = [
        { email: { contains: query.search, mode: 'insensitive' } },
        { firstName: { contains: query.search, mode: 'insensitive' } },
        { lastName: { contains: query.search, mode: 'insensitive' } },
      ];
    }

    const skip = (query.page - 1) * query.limit;
    const [users, total] = await this.prisma.$transaction([
      this.prisma.user.findMany({
        where,
        select: userSelect,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        skip,
        take: query.limit,
      }),
      this.prisma.user.count({ where }),
    ]);

    return {
      data: users.map((user) => this.toResponse(user)),
      pagination: {
        page: query.page,
        limit: query.limit,
        total,
        totalPages: Math.ceil(total / query.limit),
      },
    };
  }

  async findOne(
    actor: AccessTokenPayload,
    userId: string,
  ): Promise<UserResponseDto> {
    const user = await this.findVisibleUser(actor, userId);
    return this.toResponse(user);
  }

  async update(
    actor: AccessTokenPayload,
    userId: string,
    dto: UpdateUserDto,
    context: SessionContext,
  ): Promise<UserResponseDto> {
    try {
      return await this.prisma.$transaction(async (transaction) => {
        if (dto.role) await this.acquireSuperadminLifecycleLock(transaction);

        const target = await this.findVisibleUser(actor, userId, transaction);
        const roleChanged =
          dto.role !== undefined && dto.role !== target.role.key;

        if (roleChanged && actor.sub === target.id) {
          throw new BadRequestException('You cannot change your own role');
        }

        let roleId: string | undefined;
        if (roleChanged && dto.role) {
          this.assertRoleAssignable(actor, dto.role);
          await this.assertNotFinalSuperadmin(transaction, target);
          const role = await transaction.role.findUnique({
            where: { key: dto.role },
            select: { id: true },
          });
          if (!role) throw new BadRequestException('Role does not exist');
          roleId = role.id;
        }

        const updated = await transaction.user.update({
          where: { id: target.id },
          data: {
            email: dto.email,
            firstName: dto.firstName,
            lastName: dto.lastName,
            roleId,
          },
          select: userSelect,
        });

        if (dto.email !== undefined && dto.email !== target.email)
          await invalidatePasswordRecovery(transaction, target.id);
        if (roleChanged) {
          await transaction.authSession.updateMany({
            where: { userId: target.id, revokedAt: null },
            data: { revokedAt: new Date() },
          });
        }

        await this.audit.record(
          {
            actorUserId: actor.sub,
            action: 'USER_UPDATED',
            targetType: 'USER',
            targetId: target.id,
            details: {
              before: this.auditSnapshot(target),
              after: this.auditSnapshot(updated),
            },
            context,
          },
          transaction,
        );

        return this.toResponse(updated);
      });
    } catch (error: unknown) {
      this.throwIfDuplicateEmail(error);
      throw error;
    }
  }

  async updateStatus(
    actor: AccessTokenPayload,
    userId: string,
    dto: UpdateUserStatusDto,
    context: SessionContext,
  ): Promise<UserResponseDto> {
    return this.prisma.$transaction(async (transaction) => {
      await this.acquireSuperadminLifecycleLock(transaction);
      const target = await this.findVisibleUser(actor, userId, transaction);

      if (actor.sub === target.id) {
        throw new BadRequestException('You cannot change your own status');
      }

      if (
        dto.status === UserStatus.SUSPENDED &&
        target.status === UserStatus.ACTIVE
      ) {
        await this.assertNotFinalSuperadmin(transaction, target);
      }

      if (dto.status === UserStatus.ACTIVE) {
        const employment = await transaction.staffProfile.findUnique({
          where: { userId: target.id },
        });
        if (employment?.status === 'ENDED')
          throw new ConflictException(
            'Rehire the linked employee before reactivating the account',
          );
      }

      if (target.status === dto.status) return this.toResponse(target);

      const updated = await transaction.user.update({
        where: { id: target.id },
        data: { status: dto.status },
        select: userSelect,
      });

      if (dto.status === UserStatus.SUSPENDED) {
        await invalidatePasswordRecovery(transaction, target.id);
        await transaction.authSession.updateMany({
          where: { userId: target.id, revokedAt: null },
          data: { revokedAt: new Date() },
        });
      }

      await this.audit.record(
        {
          actorUserId: actor.sub,
          action: 'USER_STATUS_CHANGED',
          targetType: 'USER',
          targetId: target.id,
          details: {
            before: { status: target.status },
            after: { status: updated.status },
          },
          context,
        },
        transaction,
      );

      return this.toResponse(updated);
    });
  }

  async resetPassword(
    actor: AccessTokenPayload,
    userId: string,
    dto: ResetUserPasswordDto,
    context: SessionContext,
  ): Promise<void> {
    const passwordHash = await this.passwords.hash(dto.temporaryPassword);

    await this.prisma.$transaction(async (transaction) => {
      await lockAccount(transaction, userId);
      const target = await this.findVisibleUser(actor, userId, transaction);

      if (actor.sub === target.id) {
        throw new BadRequestException(
          'Use the authenticated password-change route for your own account',
        );
      }

      await replaceAccountPassword(transaction, target.id, passwordHash, true);
      await this.audit.record(
        {
          actorUserId: actor.sub,
          action: 'USER_PASSWORD_RESET',
          targetType: 'USER',
          targetId: target.id,
          details: { mustChangePassword: true, sessionsRevoked: true },
          context,
        },
        transaction,
      );
    });
  }

  private visibleRoles(actor: AccessTokenPayload): RoleKey[] {
    return actor.role === 'SUPERADMIN'
      ? [...ALL_ROLES]
      : [...ADMIN_ASSIGNABLE_ROLES];
  }

  private assertRoleAssignable(
    actor: AccessTokenPayload,
    role: string,
  ): asserts role is RoleKey {
    if (!this.visibleRoles(actor).includes(role as RoleKey)) {
      throw new ForbiddenException('You cannot assign this role');
    }
  }

  private async findVisibleUser(
    actor: AccessTokenPayload,
    userId: string,
    database: PrismaService | Prisma.TransactionClient = this.prisma,
  ): Promise<ManagedUser> {
    const user = await database.user.findFirst({
      where: {
        id: userId,
        role: { key: { in: this.visibleRoles(actor) } },
      },
      select: userSelect,
    });

    if (!user) throw new NotFoundException('User not found');
    return user;
  }

  private async assertNotFinalSuperadmin(
    transaction: Prisma.TransactionClient,
    target: ManagedUser,
  ): Promise<void> {
    if (
      target.role.key !== 'SUPERADMIN' ||
      target.status !== UserStatus.ACTIVE
    ) {
      return;
    }

    const activeSuperadmins = await transaction.user.count({
      where: { status: UserStatus.ACTIVE, role: { key: 'SUPERADMIN' } },
    });

    if (activeSuperadmins <= 1) {
      throw new ConflictException(
        'The final active superadmin must remain active',
      );
    }
  }

  private async acquireSuperadminLifecycleLock(
    transaction: Prisma.TransactionClient,
  ): Promise<void> {
    await transaction.$queryRaw`SELECT pg_advisory_xact_lock(20260814)::text AS lock`;
  }

  private throwIfDuplicateEmail(error: unknown): void {
    if (
      typeof error === 'object' &&
      error !== null &&
      'code' in error &&
      error.code === 'P2002'
    ) {
      throw new ConflictException('Email is already in use');
    }
  }

  private toResponse(user: ManagedUser): UserResponseDto {
    return {
      id: user.id,
      email: user.email,
      firstName: user.firstName,
      lastName: user.lastName,
      status: user.status,
      mustChangePassword: user.mustChangePassword,
      role: user.role.key as RoleKey,
      lastLoginAt: user.lastLoginAt?.toISOString() ?? null,
      createdAt: user.createdAt.toISOString(),
      updatedAt: user.updatedAt.toISOString(),
    };
  }

  private auditSnapshot(user: ManagedUser): Prisma.InputJsonObject {
    return {
      email: user.email,
      firstName: user.firstName,
      lastName: user.lastName,
      role: user.role.key,
      status: user.status,
      mustChangePassword: user.mustChangePassword,
    };
  }
}

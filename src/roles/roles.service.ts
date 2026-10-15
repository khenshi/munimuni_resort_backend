import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { AccessTokenPayload, SessionContext } from '../auth/auth.types';
import { AuditService } from '../audit/audit.service';
import { PrismaService } from '../prisma/prisma.service';
import type {
  RoleListResponseDto,
  RoleResponseDto,
  UpdateRolePermissionsDto,
} from './dto/roles.dto';

const ADMIN_VISIBLE_ROLES = [
  'MANAGER',
  'FRONT_DESK',
  'HOUSEKEEPING',
  'HR',
  'STAFF',
] as const;

@Injectable()
export class RolesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async findAll(actor: AccessTokenPayload): Promise<RoleListResponseDto> {
    const roles = await this.prisma.role.findMany({
      where:
        actor.role === 'SUPERADMIN'
          ? undefined
          : { key: { in: [...ADMIN_VISIBLE_ROLES] } },
      select: {
        key: true,
        name: true,
        description: true,
        rolePermissions: {
          select: { permission: { select: { key: true } } },
          orderBy: { permission: { key: 'asc' } },
        },
      },
      orderBy: { name: 'asc' },
    });

    return roles.map((role) => this.toResponse(role));
  }

  async updatePermissions(
    actor: AccessTokenPayload,
    roleKey:
      | 'ADMIN'
      | 'MANAGER'
      | 'FRONT_DESK'
      | 'HOUSEKEEPING'
      | 'HR'
      | 'FINANCE'
      | 'STAFF',
    dto: UpdateRolePermissionsDto,
    context: SessionContext,
  ): Promise<RoleResponseDto> {
    if (actor.role !== 'SUPERADMIN') {
      throw new ForbiddenException(
        'Only superadmins can assign role permissions',
      );
    }

    return this.prisma.$transaction(async (transaction) => {
      const role = await transaction.role.findUnique({
        where: { key: roleKey },
        select: {
          id: true,
          key: true,
          name: true,
          description: true,
          rolePermissions: {
            select: { permission: { select: { key: true } } },
            orderBy: { permission: { key: 'asc' } },
          },
        },
      });
      if (!role) throw new NotFoundException('Role not found');

      const requestedKeys = [...dto.permissions].sort();
      const permissionRecords = await transaction.permission.findMany({
        where: { key: { in: requestedKeys } },
        select: { id: true, key: true },
      });
      if (permissionRecords.length !== requestedKeys.length) {
        const foundKeys = new Set(permissionRecords.map(({ key }) => key));
        const unknownKeys = requestedKeys.filter((key) => !foundKeys.has(key));
        throw new BadRequestException(
          `Unknown permission keys: ${unknownKeys.join(', ')}`,
        );
      }

      const currentKeys = role.rolePermissions.map(
        ({ permission }) => permission.key,
      );
      if (this.samePermissions(currentKeys, requestedKeys)) {
        return this.toResponse(role);
      }

      await transaction.rolePermission.deleteMany({
        where: { roleId: role.id },
      });
      if (permissionRecords.length > 0) {
        await transaction.rolePermission.createMany({
          data: permissionRecords.map(({ id }) => ({
            roleId: role.id,
            permissionId: id,
          })),
        });
      }

      const revoked = await transaction.authSession.updateMany({
        where: { user: { roleId: role.id }, revokedAt: null },
        data: { revokedAt: new Date() },
      });
      await this.audit.record(
        {
          actorUserId: actor.sub,
          action: 'ROLE_PERMISSIONS_UPDATED',
          targetType: 'ROLE',
          targetId: role.id,
          details: {
            before: currentKeys,
            after: requestedKeys,
            sessionsRevoked: revoked.count,
          },
          context,
        },
        transaction,
      );

      return {
        key: role.key as RoleResponseDto['key'],
        name: role.name,
        description: role.description,
        permissions: requestedKeys,
      };
    });
  }

  private samePermissions(current: string[], requested: string[]): boolean {
    return (
      current.length === requested.length &&
      current.every((permission, index) => permission === requested[index])
    );
  }

  private toResponse(role: {
    key: string;
    name: string;
    description: string | null;
    rolePermissions: { permission: { key: string } }[];
  }): RoleResponseDto {
    return {
      key: role.key as RoleResponseDto['key'],
      name: role.name,
      description: role.description,
      permissions: role.rolePermissions.map(({ permission }) => permission.key),
    };
  }
}

import { Injectable } from '@nestjs/common';
import type { AccessTokenPayload } from '../auth/auth.types';
import { PrismaService } from '../prisma/prisma.service';
import type { RoleListResponseDto } from './dto/roles.dto';

const ADMIN_VISIBLE_ROLES = ['MANAGER', 'FRONT_DESK'] as const;

@Injectable()
export class RolesService {
  constructor(private readonly prisma: PrismaService) {}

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

    return roles.map((role) => ({
      key: role.key as RoleListResponseDto[number]['key'],
      name: role.name,
      description: role.description,
      permissions: role.rolePermissions.map(({ permission }) => permission.key),
    }));
  }
}

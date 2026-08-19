import { ForbiddenException, Injectable } from '@nestjs/common';
import type { AccessTokenPayload } from '../auth/auth.types';
import { PrismaService } from '../prisma/prisma.service';
import type { PermissionListResponseDto } from './dto/permissions.dto';

@Injectable()
export class PermissionsService {
  constructor(private readonly prisma: PrismaService) {}

  async findAll(actor: AccessTokenPayload): Promise<PermissionListResponseDto> {
    if (actor.role !== 'SUPERADMIN') {
      throw new ForbiddenException(
        'Only superadmins can view the permission catalog',
      );
    }

    return this.prisma.permission.findMany({
      select: { key: true, description: true },
      orderBy: { key: 'asc' },
    });
  }
}

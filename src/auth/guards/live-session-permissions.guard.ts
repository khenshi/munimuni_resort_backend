import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { PrismaService } from '../../prisma/prisma.service';
import { AuthenticatedRequest } from '../auth.types';
import { REQUIRED_PERMISSIONS_KEY } from '../auth.constants';

@Injectable()
export class LiveSessionPermissionsGuard implements CanActivate {
  constructor(
    private readonly prisma: PrismaService,
    private readonly reflector: Reflector,
  ) {}

  async canActivate(context: ExecutionContext) {
    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const session = await this.prisma.authSession.findUnique({
      where: { id: request.user.sid },
      include: {
        user: {
          include: {
            role: {
              include: { rolePermissions: { include: { permission: true } } },
            },
          },
        },
      },
    });
    if (
      !session ||
      session.userId !== request.user.sub ||
      session.revokedAt ||
      session.expiresAt <= new Date() ||
      session.user.status !== 'ACTIVE'
    )
      throw new UnauthorizedException(
        'This operation requires an active account and session',
      );
    if (session.user.mustChangePassword)
      throw new ForbiddenException('Password change is required');
    const permissions = session.user.role.rolePermissions.map(
      (p) => p.permission.key,
    );
    const required =
      this.reflector.getAllAndOverride<string[]>(REQUIRED_PERMISSIONS_KEY, [
        context.getHandler(),
        context.getClass(),
      ]) ?? [];
    if (required.some((p) => !permissions.includes(p)))
      throw new ForbiddenException('Insufficient permissions');
    request.user = {
      ...request.user,
      role: session.user.role.key,
      permissions,
    };
    return true;
  }
}

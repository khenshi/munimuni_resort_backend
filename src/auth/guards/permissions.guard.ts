import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import {
  ALLOW_FORCED_PASSWORD_CHANGE_KEY,
  PUBLIC_ROUTE_KEY,
  REQUIRED_PERMISSIONS_KEY,
} from '../auth.constants';
import { AuthenticatedRequest } from '../auth.types';

@Injectable()
export class PermissionsGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const targets = [context.getHandler(), context.getClass()];
    const isPublic = this.reflector.getAllAndOverride<boolean>(
      PUBLIC_ROUTE_KEY,
      targets,
    );

    if (isPublic) {
      return true;
    }

    const user = context.switchToHttp().getRequest<AuthenticatedRequest>().user;
    const allowForcedPasswordChange = this.reflector.getAllAndOverride<boolean>(
      ALLOW_FORCED_PASSWORD_CHANGE_KEY,
      targets,
    );

    if (user.mustChangePassword && !allowForcedPasswordChange) {
      throw new ForbiddenException('Password change is required');
    }

    const requiredPermissions =
      this.reflector.getAllAndOverride<string[]>(
        REQUIRED_PERMISSIONS_KEY,
        targets,
      ) ?? [];
    const grantedPermissions = new Set(user.permissions);

    if (
      requiredPermissions.some(
        (permission) => !grantedPermissions.has(permission),
      )
    ) {
      throw new ForbiddenException('Insufficient permissions');
    }

    return true;
  }
}

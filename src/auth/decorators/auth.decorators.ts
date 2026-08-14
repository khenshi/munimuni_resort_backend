import {
  createParamDecorator,
  ExecutionContext,
  SetMetadata,
} from '@nestjs/common';
import {
  ALLOW_FORCED_PASSWORD_CHANGE_KEY,
  PUBLIC_ROUTE_KEY,
  REQUIRED_PERMISSIONS_KEY,
} from '../auth.constants';
import { AccessTokenPayload, AuthenticatedRequest } from '../auth.types';

export const Public = () => SetMetadata(PUBLIC_ROUTE_KEY, true);

export const RequirePermissions = (...permissions: string[]) =>
  SetMetadata(REQUIRED_PERMISSIONS_KEY, permissions);

export const AllowForcedPasswordChange = () =>
  SetMetadata(ALLOW_FORCED_PASSWORD_CHANGE_KEY, true);

export const CurrentUser = createParamDecorator(
  (_data: unknown, context: ExecutionContext): AccessTokenPayload => {
    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    return request.user;
  },
);

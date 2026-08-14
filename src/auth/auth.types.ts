import { Request } from 'express';

export interface AccessTokenPayload {
  sub: string;
  sid: string;
  type: 'access';
  role: string;
  permissions: string[];
  mustChangePassword: boolean;
}

export interface RefreshTokenPayload {
  sub: string;
  sid: string;
  type: 'refresh';
}

export interface AuthenticatedRequest extends Request {
  user: AccessTokenPayload;
}

export interface SessionContext {
  ipAddress?: string;
  userAgent?: string;
}

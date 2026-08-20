export const AUDIT_ACTIONS = [
  'AUTH_LOGIN_SUCCEEDED',
  'AUTH_LOGIN_FAILED',
  'AUTH_LOGOUT',
  'AUTH_LOGOUT_ALL',
  'AUTH_PASSWORD_CHANGED',
  'USER_CREATED',
  'USER_PROFILE_UPDATED',
  'USER_UPDATED',
  'USER_STATUS_CHANGED',
  'USER_PASSWORD_RESET',
  'ROLE_PERMISSIONS_UPDATED',
] as const;

export const AUDIT_TARGET_TYPES = ['AUTH_SESSION', 'ROLE', 'USER'] as const;

export type AuditAction = (typeof AUDIT_ACTIONS)[number];
export type AuditTargetType = (typeof AUDIT_TARGET_TYPES)[number];

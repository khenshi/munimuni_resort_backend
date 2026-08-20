export const permissions = [
  {
    key: 'users:read',
    description: 'View user accounts',
  },
  {
    key: 'users:create',
    description: 'Create user accounts',
  },
  {
    key: 'users:update',
    description: 'Update user accounts',
  },
  {
    key: 'users:suspend',
    description: 'Suspend and reactivate user accounts',
  },
  {
    key: 'users:reset-password',
    description: 'Assign temporary passwords to user accounts',
  },
  {
    key: 'roles:read',
    description: 'View roles and their permissions',
  },
  {
    key: 'roles:update',
    description: 'Assign permissions to roles',
  },
  {
    key: 'permissions:read',
    description: 'View the permission catalog',
  },
  {
    key: 'audit:read',
    description: 'View security and administrative audit logs',
  },
  {
    key: 'accommodations:read',
    description: 'View accommodation types, units, and amenities',
  },
  {
    key: 'accommodations:create',
    description: 'Create accommodation types, units, and amenities',
  },
  {
    key: 'accommodations:update',
    description: 'Update accommodation types, units, and amenities',
  },
] as const;

export const roles = [
  {
    key: 'SUPERADMIN',
    name: 'Superadmin',
    description: 'Unrestricted system administration',
    permissions: permissions.map(({ key }) => key),
  },
  {
    key: 'ADMIN',
    name: 'Admin',
    description: 'Operational account administration',
    permissions: [
      'users:read',
      'users:create',
      'users:update',
      'users:suspend',
      'users:reset-password',
      'roles:read',
      'accommodations:read',
      'accommodations:create',
      'accommodations:update',
    ],
  },
  {
    key: 'MANAGER',
    name: 'Manager',
    description: 'Resort management operations',
    permissions: [
      'accommodations:read',
      'accommodations:create',
      'accommodations:update',
    ],
  },
  {
    key: 'FRONT_DESK',
    name: 'Front Desk',
    description: 'Front desk operations',
    permissions: ['accommodations:read'],
  },
] as const;

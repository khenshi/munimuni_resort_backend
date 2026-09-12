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
    key: 'settings:read',
    description: 'View resort operational settings',
  },
  {
    key: 'settings:update',
    description: 'Update resort operational settings',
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
  {
    key: 'packages:read',
    description: 'View resort packages',
  },
  {
    key: 'packages:create',
    description: 'Create resort packages',
  },
  {
    key: 'packages:update',
    description: 'Update resort packages',
  },
  {
    key: 'equipment:read',
    description: 'View equipment categories, profiles, and inventory',
  },
  {
    key: 'equipment:create',
    description: 'Create equipment categories, profiles, and assets',
  },
  {
    key: 'equipment:update',
    description: 'Update equipment profiles, assets, and stock quantities',
  },
  {
    key: 'reservations:create',
    description: 'Create customer reservations on behalf of guests',
  },
  {
    key: 'reservations:read',
    description: 'View customer reservations',
  },
  {
    key: 'reservations:update',
    description: 'Update reservation statuses and internal notes',
  },
  {
    key: 'reservations:check-in',
    description: 'Record guest arrival for a confirmed reservation',
  },
  {
    key: 'reservations:check-out',
    description: 'Record departure for an active reservation',
  },
  {
    key: 'reservations:assign',
    description: 'Assign physical accommodation units to reservations',
  },
  {
    key: 'guests:read',
    description: 'View guest profiles, history, and occupant lists',
  },
  {
    key: 'guests:update',
    description: 'Update guest profiles and reservation occupant lists',
  },
  {
    key: 'payments:read',
    description: 'View reservation balances and payment history',
  },
  {
    key: 'payments:create',
    description: 'Record reservation payments',
  },
  {
    key: 'payments:void',
    description: 'Void incorrect payment and refund records',
  },
  {
    key: 'payments:refund',
    description: 'Record reservation payment refunds',
  },
  {
    key: 'payments:review',
    description: 'Review private customer payment submissions',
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
      'settings:read',
      'settings:update',
      'accommodations:read',
      'accommodations:create',
      'accommodations:update',
      'packages:read',
      'packages:create',
      'packages:update',
      'equipment:read',
      'equipment:create',
      'equipment:update',
      'reservations:create',
      'reservations:read',
      'reservations:update',
      'reservations:assign',
      'reservations:check-in',
      'reservations:check-out',
      'guests:read',
      'guests:update',
      'payments:read',
      'payments:create',
      'payments:void',
      'payments:refund',
      'payments:review',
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
      'packages:read',
      'packages:create',
      'packages:update',
      'equipment:read',
      'equipment:create',
      'equipment:update',
      'reservations:create',
      'reservations:read',
      'reservations:update',
      'reservations:assign',
      'reservations:check-in',
      'reservations:check-out',
      'guests:read',
      'guests:update',
      'payments:read',
      'payments:create',
      'payments:void',
      'payments:refund',
      'payments:review',
    ],
  },
  {
    key: 'FRONT_DESK',
    name: 'Front Desk',
    description: 'Front desk operations',
    permissions: [
      'accommodations:read',
      'packages:read',
      'equipment:read',
      'reservations:create',
      'reservations:read',
      'reservations:update',
      'reservations:assign',
      'reservations:check-in',
      'reservations:check-out',
      'guests:read',
      'guests:update',
      'payments:read',
      'payments:create',
    ],
  },
] as const;

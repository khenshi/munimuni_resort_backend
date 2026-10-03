export const CURRENT_USER_EXAMPLE = {
  id: 'a397bdf8-32ec-4d98-a6a8-48d93564934c',
  email: 'owner@example.com',
  firstName: 'Resort',
  lastName: 'Owner',
  role: 'SUPERADMIN',
  permissions: [
    'audit:read',
    'permissions:read',
    'roles:read',
    'roles:update',
    'users:create',
    'users:read',
    'users:reset-password',
    'users:suspend',
    'users:update',
  ],
  mustChangePassword: false,
};

export const AUTH_RESPONSE_EXAMPLE = {
  accessToken: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.example-signature',
  tokenType: 'Bearer',
  expiresIn: 900,
  user: CURRENT_USER_EXAMPLE,
};

export const USER_EXAMPLE = {
  id: '86d38a39-43c0-4214-a936-74c80377af1a',
  email: 'manager@example.com',
  firstName: 'Maria',
  lastName: 'Santos',
  status: 'ACTIVE',
  mustChangePassword: true,
  role: 'MANAGER',
  lastLoginAt: null,
  createdAt: '2026-08-20T08:30:00.000Z',
  updatedAt: '2026-08-20T08:30:00.000Z',
};

export const USER_LIST_EXAMPLE = {
  data: [USER_EXAMPLE],
  pagination: {
    page: 1,
    limit: 20,
    total: 1,
    totalPages: 1,
  },
};

export const GUEST_PROFILE_EXAMPLE = {
  id: '8fec9ab6-14e6-4b1a-8192-bd797693369e',
  firstName: 'Maria',
  lastName: 'Santos',
  email: 'maria@example.com',
  phone: '+639171234567',
  address: 'San Pablo City, Laguna',
  reservationCount: 2,
  lastReservationAt: '2026-08-27T08:00:00.000Z',
  createdAt: '2026-08-25T08:00:00.000Z',
  updatedAt: '2026-08-27T08:00:00.000Z',
};

export const GUEST_PROFILE_LIST_EXAMPLE = {
  data: [GUEST_PROFILE_EXAMPLE],
  pagination: { page: 1, limit: 20, total: 1, totalPages: 1 },
};

export const GUEST_PROFILE_DETAIL_EXAMPLE = {
  ...GUEST_PROFILE_EXAMPLE,
  reservations: [
    {
      id: 'ae453ebd-aec4-46bb-8329-b8d1b8b7fa80',
      bookingType: 'ADVANCE_RESERVATION',
      bookingReference: 'MUNI-ABCD1234EF567890',
      packageName: 'Family Overnight Package',
      startDate: '2026-09-05',
      endDate: '2026-09-07',
      guestCount: 4,
      status: 'CONFIRMED',
      totalAmount: '5000.00',
      createdAt: '2026-08-27T08:00:00.000Z',
    },
  ],
};

export const ROLE_EXAMPLE = {
  key: 'MANAGER',
  name: 'Manager',
  description: 'Resort management operations',
  permissions: ['roles:read', 'users:read'],
};

export const ROLE_LIST_EXAMPLE = [
  {
    key: 'FRONT_DESK',
    name: 'Front Desk',
    description: 'Front desk operations',
    permissions: ['users:read'],
  },
  ROLE_EXAMPLE,
];

export const PERMISSION_LIST_EXAMPLE = [
  {
    key: 'roles:read',
    description: 'View roles and their permissions',
  },
  {
    key: 'users:read',
    description: 'View user accounts',
  },
];

export const AUDIT_LOG_LIST_EXAMPLE = {
  data: [
    {
      id: '5acaf02e-6d79-43ad-be2e-73438ec81da7',
      actor: {
        id: 'a397bdf8-32ec-4d98-a6a8-48d93564934c',
        email: 'owner@example.com',
        firstName: 'Resort',
        lastName: 'Owner',
      },
      action: 'ROLE_PERMISSIONS_UPDATED',
      targetType: 'ROLE',
      targetId: 'c0cc0389-4b87-481a-a769-1d8244906d52',
      details: {
        before: ['users:read'],
        after: ['roles:read', 'users:read'],
        sessionsRevoked: 2,
      },
      ipAddress: '127.0.0.1',
      userAgent: 'Mozilla/5.0',
      createdAt: '2026-08-20T08:45:00.000Z',
    },
  ],
  pagination: {
    page: 1,
    limit: 20,
    total: 1,
    totalPages: 1,
  },
};

export const LIVENESS_EXAMPLE = {
  status: 'ok',
  service: 'munimuni-backend',
  timestamp: '2026-08-20T08:00:00.000Z',
  uptime: 3600.25,
};

export const READINESS_EXAMPLE = {
  ...LIVENESS_EXAMPLE,
  checks: { database: 'up' },
};

export const AMENITY_EXAMPLE = {
  id: 'bb5ff2f7-6e16-47c4-9d13-a0184a551b22',
  name: 'Air conditioning',
  description: 'Air-conditioned accommodation',
  isActive: true,
  createdAt: '2026-08-20T08:00:00.000Z',
  updatedAt: '2026-08-20T08:00:00.000Z',
};

export const ACCOMMODATION_TYPE_IMAGE_EXAMPLE = {
  id: 'd7236e2e-9f0f-4536-97d2-7dcde7312d33',
  url: 'https://res.cloudinary.com/munimuni/image/upload/deluxe-room.jpg',
  width: 1600,
  height: 1200,
  format: 'jpg',
  altText: 'Deluxe room facing the swimming pool',
  position: 0,
  isCover: true,
};

export const ACCOMMODATION_TYPE_IMAGE_LIST_EXAMPLE = {
  images: [
    ACCOMMODATION_TYPE_IMAGE_EXAMPLE,
    {
      id: '713902c9-7d0f-4969-892f-4526fe26077e',
      url: 'https://res.cloudinary.com/munimuni/image/upload/deluxe-room-patio.jpg',
      width: 1600,
      height: 1200,
      format: 'jpg',
      altText: 'Private patio outside the deluxe room',
      position: 1,
      isCover: false,
    },
  ],
};

export const ACCOMMODATION_TYPE_EXAMPLE = {
  id: 'ce56cc18-9272-490c-900a-c459db55fef5',
  name: 'Deluxe Room',
  description: 'Room for couples and small families',
  maxGuests: 4,
  status: 'ACTIVE',
  amenities: [AMENITY_EXAMPLE],
  images: ACCOMMODATION_TYPE_IMAGE_LIST_EXAMPLE.images,
  unitCount: 3,
  activeUnitCount: 2,
  createdAt: '2026-08-20T08:00:00.000Z',
  updatedAt: '2026-08-20T08:00:00.000Z',
};

export const CREATE_ACCOMMODATION_TYPE_EXAMPLE = {
  ...ACCOMMODATION_TYPE_EXAMPLE,
  generatedUnits: [
    {
      id: '88c9c5ef-d0ec-45dd-94eb-ac36d8eb0b43',
      code: 'DLX-01',
      name: 'Deluxe Room 1',
      status: 'ACTIVE',
    },
  ],
};

export const UPDATE_ACCOMMODATION_TYPE_EXAMPLE = {
  ...ACCOMMODATION_TYPE_EXAMPLE,
  unitCount: 5,
  activeUnitCount: 4,
  generatedUnits: [
    {
      id: '58e1a402-4fcb-4c98-b145-a4ac8456b204',
      code: 'DLX-04',
      name: 'Deluxe Room 4',
      status: 'ACTIVE',
    },
    {
      id: 'bd10e152-13d8-45db-97c2-9c9616be7fd8',
      code: 'DLX-05',
      name: 'Deluxe Room 5',
      status: 'ACTIVE',
    },
  ],
};

export const ACCOMMODATION_UNIT_EXAMPLE = {
  id: '88c9c5ef-d0ec-45dd-94eb-ac36d8eb0b43',
  code: 'D-01',
  name: 'Deluxe Room 1',
  description: 'Ground-floor room near the pool',
  status: 'ACTIVE',
  housekeepingStatus: 'CLEAN',
  housekeepingTask: null,
  accommodationType: {
    id: ACCOMMODATION_TYPE_EXAMPLE.id,
    name: ACCOMMODATION_TYPE_EXAMPLE.name,
    maxGuests: ACCOMMODATION_TYPE_EXAMPLE.maxGuests,
    status: ACCOMMODATION_TYPE_EXAMPLE.status,
  },
  images: ACCOMMODATION_TYPE_EXAMPLE.images,
  createdAt: '2026-08-20T08:00:00.000Z',
  updatedAt: '2026-08-20T08:00:00.000Z',
};

export const AMENITY_LIST_EXAMPLE = {
  data: [AMENITY_EXAMPLE],
  pagination: { page: 1, limit: 20, total: 1, totalPages: 1 },
};

export const ACCOMMODATION_TYPE_LIST_EXAMPLE = {
  data: [ACCOMMODATION_TYPE_EXAMPLE],
  pagination: { page: 1, limit: 20, total: 1, totalPages: 1 },
};

export const PUBLIC_ACCOMMODATION_TYPE_LIST_EXAMPLE = {
  data: [ACCOMMODATION_TYPE_EXAMPLE],
};

export const ACCOMMODATION_UNIT_LIST_EXAMPLE = {
  data: [ACCOMMODATION_UNIT_EXAMPLE],
  pagination: { page: 1, limit: 20, total: 1, totalPages: 1 },
};

export const PACKAGE_IMAGE_EXAMPLE = {
  id: '37d80af8-0542-45c8-a8c3-ea4bcba47725',
  url: 'https://res.cloudinary.com/munimuni/image/upload/package-family.jpg',
  width: 1600,
  height: 1200,
  format: 'jpg',
  altText: 'Family enjoying the resort swimming pool',
  position: 0,
  isCover: true,
};

export const PACKAGE_IMAGE_LIST_EXAMPLE = {
  images: [
    PACKAGE_IMAGE_EXAMPLE,
    {
      id: '6779035d-8964-4920-8577-89c78495963c',
      url: 'https://res.cloudinary.com/munimuni/image/upload/package-villa.jpg',
      width: 1600,
      height: 1200,
      format: 'jpg',
      altText: 'Villa included in the family overnight package',
      position: 1,
      isCover: false,
    },
  ],
};

export const PACKAGE_EXAMPLE = {
  id: 'a909eb13-c9a5-40b3-9d59-e6ef42c1ef38',
  name: 'Family Overnight Package',
  slug: 'family-overnight-package',
  shortDescription: 'An overnight package for families',
  description:
    'Includes two deluxe rooms and resort entrance for eight guests.',
  type: 'OVERNIGHT',
  pricingMode: 'FIXED',
  basePrice: '12500.00',
  weekdayPricePerGuest: null,
  weekendPricePerGuest: null,
  includedGuests: null,
  maxGuests: 8,
  status: 'DRAFT',
  requirements: [
    {
      accommodationType: {
        id: ACCOMMODATION_TYPE_EXAMPLE.id,
        name: ACCOMMODATION_TYPE_EXAMPLE.name,
        maxGuests: ACCOMMODATION_TYPE_EXAMPLE.maxGuests,
        status: ACCOMMODATION_TYPE_EXAMPLE.status,
        images: ACCOMMODATION_TYPE_EXAMPLE.images,
      },
      quantity: 2,
    },
  ],
  inclusions: ['Entrance for 8 guests', 'Swimming pool access'],
  images: PACKAGE_IMAGE_LIST_EXAMPLE.images,
  createdAt: '2026-08-21T08:00:00.000Z',
  updatedAt: '2026-08-21T08:00:00.000Z',
};

export const PACKAGE_LIST_EXAMPLE = {
  data: [PACKAGE_EXAMPLE],
  pagination: { page: 1, limit: 20, total: 1, totalPages: 1 },
};

export const PUBLIC_PACKAGE_EXAMPLE = {
  id: PACKAGE_EXAMPLE.id,
  name: PACKAGE_EXAMPLE.name,
  slug: PACKAGE_EXAMPLE.slug,
  shortDescription: PACKAGE_EXAMPLE.shortDescription,
  description: PACKAGE_EXAMPLE.description,
  type: PACKAGE_EXAMPLE.type,
  pricingMode: PACKAGE_EXAMPLE.pricingMode,
  basePrice: PACKAGE_EXAMPLE.basePrice,
  weekdayPricePerGuest: PACKAGE_EXAMPLE.weekdayPricePerGuest,
  weekendPricePerGuest: PACKAGE_EXAMPLE.weekendPricePerGuest,
  includedGuests: PACKAGE_EXAMPLE.includedGuests,
  maxGuests: PACKAGE_EXAMPLE.maxGuests,
  requirements: PACKAGE_EXAMPLE.requirements.map(
    ({ accommodationType, quantity }) => ({
      accommodationType: {
        id: accommodationType.id,
        name: accommodationType.name,
        maxGuests: accommodationType.maxGuests,
        images: accommodationType.images,
      },
      quantity,
    }),
  ),
  inclusions: PACKAGE_EXAMPLE.inclusions,
  images: PACKAGE_EXAMPLE.images,
};

export const PUBLIC_PACKAGE_LIST_EXAMPLE = {
  data: [PUBLIC_PACKAGE_EXAMPLE],
  pagination: { page: 1, limit: 20, total: 1, totalPages: 1 },
};

export const EQUIPMENT_CATEGORY_EXAMPLE = {
  id: 'e6734efe-802d-4c48-85cc-b8ee524c23c4',
  name: 'Water Sports',
  description: 'Equipment intended for water activities',
  isActive: true,
  typeCount: 1,
  createdAt: '2026-08-21T08:00:00.000Z',
  updatedAt: '2026-08-21T08:00:00.000Z',
};

export const EQUIPMENT_CATEGORY_LIST_EXAMPLE = {
  data: [EQUIPMENT_CATEGORY_EXAMPLE],
  pagination: { page: 1, limit: 20, total: 1, totalPages: 1 },
};

export const EQUIPMENT_TYPE_IMAGE_EXAMPLE = {
  id: '9f64d38c-1f42-4c52-b5d0-485ce642bf80',
  url: 'https://res.cloudinary.com/munimuni/image/upload/single-kayak.jpg',
  width: 1600,
  height: 1200,
  format: 'jpg',
  altText: 'Single kayak beside the resort lagoon',
  position: 0,
  isCover: true,
};

export const EQUIPMENT_TYPE_IMAGE_LIST_EXAMPLE = {
  images: [
    EQUIPMENT_TYPE_IMAGE_EXAMPLE,
    {
      id: '90430d6e-cd51-4634-b2cc-e37b47fc5dcb',
      url: 'https://res.cloudinary.com/munimuni/image/upload/kayak-seat.jpg',
      width: 1600,
      height: 1200,
      format: 'jpg',
      altText: 'Seat and paddle supplied with the single kayak',
      position: 1,
      isCover: false,
    },
  ],
};

export const EQUIPMENT_TYPE_EXAMPLE = {
  id: '6e5a64b5-7e6e-48bc-b13c-4b29a0245d52',
  category: {
    id: EQUIPMENT_CATEGORY_EXAMPLE.id,
    name: EQUIPMENT_CATEGORY_EXAMPLE.name,
    isActive: true,
  },
  name: 'Single Kayak',
  description: 'One-person recreational kayak',
  trackingMode: 'INDIVIDUAL',
  capacity: 1,
  isRentable: true,
  rentalIntervalMinutes: null,
  rentalPrice: '350.00',
  pricingMode: 'PER_HOUR',
  status: 'INACTIVE',
  images: EQUIPMENT_TYPE_IMAGE_LIST_EXAMPLE.images,
  stock: { rented: 0, total: 0, unavailable: 0, available: 0 },
  createdAt: '2026-08-21T08:00:00.000Z',
  updatedAt: '2026-08-21T08:00:00.000Z',
};

export const EQUIPMENT_TYPE_LIST_EXAMPLE = {
  data: [EQUIPMENT_TYPE_EXAMPLE],
  pagination: { page: 1, limit: 20, total: 1, totalPages: 1 },
};

export const EQUIPMENT_ASSET_EXAMPLE = {
  id: '61532103-f237-4b09-883f-04c20d969e27',
  equipmentType: {
    id: EQUIPMENT_TYPE_EXAMPLE.id,
    name: EQUIPMENT_TYPE_EXAMPLE.name,
    trackingMode: EQUIPMENT_TYPE_EXAMPLE.trackingMode,
    status: EQUIPMENT_TYPE_EXAMPLE.status,
  },
  code: 'KAYAK-001',
  condition: 'GOOD',
  status: 'AVAILABLE',
  notes: null,
  images: EQUIPMENT_TYPE_EXAMPLE.images,
  createdAt: '2026-08-21T08:00:00.000Z',
  updatedAt: '2026-08-21T08:00:00.000Z',
};

export const EQUIPMENT_ASSET_LIST_EXAMPLE = {
  data: [EQUIPMENT_ASSET_EXAMPLE],
  pagination: { page: 1, limit: 20, total: 1, totalPages: 1 },
};

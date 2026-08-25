export const PACKAGE_AVAILABILITY_EXAMPLE = {
  package: {
    id: 'a909eb13-c9a5-40b3-9d59-e6ef42c1ef38',
    slug: 'basic-day-tour',
    type: 'DAY_TOUR',
  },
  startDate: '2026-09-05',
  endDate: '2026-09-06',
  requestedGuests: 4,
  available: true,
  unavailableReasons: [],
  dayTourCapacity: {
    limit: 100,
    reserved: 36,
    remaining: 64,
  },
  accommodationCapacity: [],
};

export const PUBLIC_RESERVATION_EXAMPLE = {
  bookingReference: 'MUNI-A1B2C3D4E5F60708',
  status: 'PENDING',
  package: {
    id: 'a909eb13-c9a5-40b3-9d59-e6ef42c1ef38',
    name: 'Basic Day Tour',
    type: 'DAY_TOUR',
    pricingMode: 'PER_PERSON',
    basePrice: null,
    entrancePricePerGuest: '300.00',
    includedGuests: null,
    inclusions: [],
    accommodationRequirements: [],
  },
  stay: {
    startDate: '2026-09-05',
    endDate: '2026-09-06',
    guestCount: 4,
  },
  contact: {
    firstName: 'Maria',
    lastName: 'Santos',
    email: 'maria@example.com',
    phone: '+63 917 123 4567',
  },
  specialRequests: null,
  pricing: {
    chargedEntranceGuestCount: 4,
    packageSubtotal: '0.00',
    entranceSubtotal: '1200.00',
    totalAmount: '1200.00',
  },
  createdAt: '2026-08-25T08:00:00.000Z',
};

export const STAFF_RESERVATION_EXAMPLE = {
  id: 'ae453ebd-aec4-46bb-8329-b8d1b8b7fa80',
  ...PUBLIC_RESERVATION_EXAMPLE,
  internalNotes: 'Guest will arrive around 9 AM.',
  unitAssignments: [],
  updatedAt: '2026-08-25T08:15:00.000Z',
};

export const STAFF_RESERVATION_LIST_EXAMPLE = {
  data: [STAFF_RESERVATION_EXAMPLE],
  pagination: { page: 1, limit: 20, total: 1, totalPages: 1 },
};

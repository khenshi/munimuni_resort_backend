import { toStaySchedule } from './stay-schedule';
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
  bookingDateBlock: null,
  dayTourCapacity: {
    limit: 100,
    reserved: 36,
    remaining: 64,
  },
  accommodationCapacity: [],
};

export const PUBLIC_RESERVATION_QUOTE_EXAMPLE = {
  package: {
    id: 'a909eb13-c9a5-40b3-9d59-e6ef42c1ef38',
    name: 'Family Overnight Escape',
    type: 'OVERNIGHT',
    pricingMode: 'FIXED',
    additionalGuestPrice: '750.00',
    includedGuests: 4,
    maxGuests: 8,
  },
  stay: {
    startDate: '2026-09-10',
    endDate: '2026-09-13',
    guestCount: 8,
    numberOfNights: 3,
  },
  availability: {
    available: true,
    unavailableReasons: [],
    bookingDateBlock: null,
    dayTourCapacity: null,
    accommodationCapacity: [],
  },
  pricing: {
    basePricePerNight: '12500.00',
    breakdown: [
      ...['2026-09-10', '2026-09-11', '2026-09-12'].map((date) => ({
        date,
        sourcePackageId: 'a909eb13-c9a5-40b3-9d59-e6ef42c1ef38',
        sourcePackageName: 'Family Overnight Escape',
        ruleId: null,
        ruleKind: 'BASE',
        rateName: 'Regular price',
        unit: 'PER_NIGHT',
        chargeType: 'PACKAGE',
        unitPrice: '12500.00',
        quantity: 1,
        subtotal: '12500.00',
      })),
      ...['2026-09-10', '2026-09-11', '2026-09-12'].map((date) => ({
        date,
        sourcePackageId: 'a909eb13-c9a5-40b3-9d59-e6ef42c1ef38',
        sourcePackageName: 'Family Overnight Escape',
        ruleId: null,
        ruleKind: 'BASE',
        rateName: 'Additional guest rate',
        unit: 'PER_GUEST',
        chargeType: 'ADDITIONAL_GUEST',
        unitPrice: '750.00',
        quantity: 4,
        subtotal: '3000.00',
      })),
    ],
    chargedEntranceGuestCount: 0,
    chargedAdditionalGuestCount: 4,
    packageSubtotal: '46500.00',
    entranceSubtotal: '0.00',
    additionalGuestSubtotal: '9000.00',
    extrasSubtotal: '500.00',
    voucher: null,
    discountAmount: '0.00',
    discountAllocations: [],
    totalAmount: '47000.00',
  },
  extras: [
    {
      id: 'b9271c63-36dc-4c1e-adc6-27d58b019ba8',
      name: 'Early Check-in',
      pricingMode: 'FLAT',
      unitPrice: '500.00',
      quantity: 1,
      subtotal: '500.00',
      effect: 'EARLY_CHECK_IN',
      earlyCheckInTime: '10:00',
    },
  ],
  schedule: toStaySchedule('OVERNIGHT', '2026-09-10', '2026-09-13', {
    checkInTime: '10:00',
    checkOutTime: '12:00',
  }),
  payment: {
    fullPaymentRequired: true,
    requiredAmount: '47000.00',
  },
};

export const PUBLIC_RESERVATION_EXAMPLE = {
  bookingType: 'ADVANCE_RESERVATION',
  bookingReference: 'MUNI-A1B2C3D4E5F60708',
  status: 'CONFIRMED',
  package: {
    id: 'a909eb13-c9a5-40b3-9d59-e6ef42c1ef38',
    name: 'Basic Day Tour',
    type: 'DAY_TOUR',
    pricingMode: 'PER_PERSON',
    basePrice: null,
    additionalGuestPrice: null,
    entrancePricePerGuest: '300.00',
    includedGuests: null,
    inclusions: [],
    accommodationRequirements: [],
  },
  stay: {
    startDate: '2026-09-05',
    endDate: '2026-09-06',
    guestCount: 4,
    numberOfNights: 0,
  },
  schedule: toStaySchedule('DAY_TOUR', '2026-09-05', '2026-09-06', {
    checkInTime: '08:00',
    checkOutTime: '17:00',
  }),
  lifecycle: { checkedInAt: null, checkedOutAt: null },
  contact: {
    firstName: 'Maria',
    lastName: 'Santos',
    email: 'maria@example.com',
    phone: '+63 917 123 4567',
  },
  specialRequests: null,
  extras: [],
  occupantRegistration: {
    expectedCount: 4,
    registeredCount: 2,
    complete: false,
  },
  pricing: {
    breakdown: [
      {
        date: '2026-09-05',
        sourcePackageId: 'a909eb13-c9a5-40b3-9d59-e6ef42c1ef38',
        sourcePackageName: 'Basic Day Tour',
        ruleId: null,
        ruleKind: 'BASE',
        rateName: 'Regular price',
        unit: 'PER_GUEST',
        chargeType: 'ENTRANCE',
        unitPrice: '300.00',
        quantity: 4,
        subtotal: '1200.00',
      },
    ],
    chargedEntranceGuestCount: 4,
    chargedAdditionalGuestCount: 0,
    packageSubtotal: '0.00',
    entranceSubtotal: '1200.00',
    additionalGuestSubtotal: '0.00',
    extrasSubtotal: '0.00',
    voucher: null,
    discountAmount: '0.00',
    discountAllocations: [],
    totalAmount: '1200.00',
  },
  paymentSummary: {
    paidAmount: '0.00',
    refundedAmount: '0.00',
    netPaidAmount: '0.00',
    balanceDue: '1200.00',
    state: 'UNPAID',
  },
  deposit: {
    percentage: 50,
    requiredAmount: '600.00',
    satisfied: false,
  },
  createdAt: '2026-08-25T08:00:00.000Z',
};

export const STAFF_RESERVATION_EXAMPLE = {
  id: 'ae453ebd-aec4-46bb-8329-b8d1b8b7fa80',
  ...PUBLIC_RESERVATION_EXAMPLE,
  lifecycle: {
    ...PUBLIC_RESERVATION_EXAMPLE.lifecycle,
    checkedInByUserId: null,
    checkedOutByUserId: null,
  },
  internalNotes: 'Guest will arrive around 9 AM.',
  unitAssignments: [],
  updatedAt: '2026-08-25T08:15:00.000Z',
};

export const WALK_IN_RESERVATION_EXAMPLE = {
  ...STAFF_RESERVATION_EXAMPLE,
  bookingType: 'WALK_IN',
  status: 'CONFIRMED',
  stay: {
    ...STAFF_RESERVATION_EXAMPLE.stay,
    startDate: '2026-10-03',
    endDate: '2026-10-04',
  },
  schedule: toStaySchedule('DAY_TOUR', '2026-10-03', '2026-10-04', {
    checkInTime: '08:00',
    checkOutTime: '17:00',
  }),
  contact: { ...STAFF_RESERVATION_EXAMPLE.contact, email: null },
  occupantRegistration: {
    expectedCount: 4,
    registeredCount: 0,
    complete: false,
  },
  paymentSummary: {
    paidAmount: '1200.00',
    refundedAmount: '0.00',
    netPaidAmount: '1200.00',
    balanceDue: '0.00',
    state: 'PAID',
  },
  deposit: {
    percentage: 100,
    requiredAmount: '1200.00',
    satisfied: true,
  },
  internalNotes: null,
  createdAt: '2026-10-03T00:05:00.000Z',
  updatedAt: '2026-10-03T00:05:00.000Z',
};

export const STAFF_RESERVATION_LIST_EXAMPLE = {
  data: [STAFF_RESERVATION_EXAMPLE],
  pagination: { page: 1, limit: 20, total: 1, totalPages: 1 },
};

export const OCCUPANT_REGISTRATION_EXAMPLE = {
  bookingReference: 'MUNI-A1B2C3D4E5F60708',
  expectedCount: 4,
  registeredCount: 2,
  complete: false,
  occupants: [
    {
      id: '0cbf350d-edcf-49d0-b596-6e42a45be829',
      firstName: 'Maria',
      lastName: 'Santos',
      category: 'ADULT',
      dateOfBirth: '1990-04-12',
      email: 'maria@example.com',
      phone: '+639171234567',
    },
    {
      id: 'f752bec3-0aac-4efb-96a0-f9980a649531',
      firstName: 'Ana',
      lastName: 'Santos',
      category: 'MINOR',
      dateOfBirth: '2015-04-12',
      email: null,
      phone: null,
    },
  ],
};

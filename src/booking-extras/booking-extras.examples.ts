export const BOOKING_EXTRA_EXAMPLE = {
  id: 'b9271c63-36dc-4c1e-adc6-27d58b019ba8',
  name: 'Early Check-in',
  slug: 'early-check-in',
  description:
    'Arrive from 10:00 instead of the standard overnight check-in time.',
  status: 'ACTIVE',
  applicablePackageTypes: ['OVERNIGHT'],
  pricingMode: 'FLAT',
  price: '500.00',
  maxQuantity: null,
  effect: 'EARLY_CHECK_IN',
  earlyCheckInTime: '10:00',
  createdAt: '2026-09-20T00:00:00.000Z',
  updatedAt: '2026-09-20T00:00:00.000Z',
};
export const BOOKING_EXTRA_LIST_EXAMPLE = {
  data: [BOOKING_EXTRA_EXAMPLE],
  pagination: { page: 1, limit: 20, total: 1, totalPages: 1 },
};
export const PUBLIC_BOOKING_EXTRA_LIST_EXAMPLE = {
  data: [
    {
      id: BOOKING_EXTRA_EXAMPLE.id,
      name: BOOKING_EXTRA_EXAMPLE.name,
      slug: BOOKING_EXTRA_EXAMPLE.slug,
      description: BOOKING_EXTRA_EXAMPLE.description,
      applicablePackageTypes: BOOKING_EXTRA_EXAMPLE.applicablePackageTypes,
      pricingMode: BOOKING_EXTRA_EXAMPLE.pricingMode,
      price: BOOKING_EXTRA_EXAMPLE.price,
      maxQuantity: null,
      effect: BOOKING_EXTRA_EXAMPLE.effect,
      earlyCheckInTime: BOOKING_EXTRA_EXAMPLE.earlyCheckInTime,
    },
  ],
};

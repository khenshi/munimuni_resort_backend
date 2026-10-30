export const bookingIdentityExample = {
  bookingReference: 'MUNI-A1B2C3D4E5F60708',
  email: 'guest@example.com',
};
export const bookingPreviewExample = {
  kind: 'AMENDMENT',
  paymentOption: 'DOWNPAYMENT',
  refundTiming: 'CHECK_IN_DAY',
  details: {
    packageId: 'a397bdf8-32ec-4d98-a6a8-48d93564934c',
    startDate: '2030-01-15',
    endDate: '2030-01-17',
    guestCount: 4,
    firstName: 'Guest',
    lastName: 'Person',
    email: 'guest@example.com',
    phone: '+639171234567',
    specialRequests: null,
    selectedExtras: [],
    voucherCode: null,
  },
};
export const bookingRequestExample = {
  previewToken: 'a'.repeat(64),
  acknowledgeFees: true,
  reason: 'We would like to move our stay.',
  idempotencyKey: 'd629857b-f83f-4a26-83c4-8da9ca947dc2',
};
export const bookingDecisionExample = {
  internalReason: 'External agreement confirmed with the contact person.',
  guestMessage:
    'Your booking has been updated. Contact resort staff to arrange the recorded refund.',
  agreedRefundAmount: '500.00',
  idempotencyKey: 'd629857b-f83f-4a26-83c4-8da9ca947dc2',
};
export const bookingDirectAmendmentExample = {
  ...bookingDecisionExample,
  refundTiming: 'CHECK_IN_DAY',
  previewToken: 'a'.repeat(64),
};
export const guestBookingChangeExample = {
  id: 'abcbdf84-93bf-4bf5-ae55-3aa21e4650b8',
  reservationId: 'a397bdf8-32ec-4d98-a6a8-48d93564934c',
  kind: 'CANCELLATION',
  status: 'APPROVED',
  source: 'GUEST',
  bookingVersion: 0,
  paymentOption: null,
  refundTiming: null,
  paymentRequiredAmount: null,
  paymentFullAmount: null,
  paymentDueAt: null,
  cutoffDays: 0,
  cutoffAt: null,
  approvedAt: null,
  proposal: null,
  guestReason: 'Plans changed.',
  guestMessage:
    'Your cancellation was approved. The refund is awaiting manual payout.',
  createdAt: '2026-10-04T00:00:00.000Z',
  decidedAt: '2026-10-04T01:00:00.000Z',
  settlement: {
    id: 'd629857b-f83f-4a26-83c4-8da9ca947dc2',
    agreedAmount: '500.00',
    retainedFee: '200.00',
    refundTiming: null,
    refundDueAt: null,
    refundedAmount: '0.00',
    remainingAmount: '500.00',
  },
};

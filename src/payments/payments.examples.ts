export const PAYMENT_SUMMARY_EXAMPLE = {
  paidAmount: '2000.00',
  refundedAmount: '0.00',
  netPaidAmount: '2000.00',
  balanceDue: '3600.00',
  state: 'PARTIALLY_PAID',
};

export const PAYMENT_EXAMPLE = {
  id: '9bd846a6-13e0-47d3-8fd8-f79bfa2215bc',
  reference: 'PAY-A1B2C3D4E5F60708',
  amount: '2000.00',
  method: 'E_WALLET',
  externalReference: 'GCASH-123456789',
  note: null,
  receivedAt: '2026-08-28T01:30:00.000Z',
  recordedBy: {
    id: 'a397bdf8-32ec-4d98-a6a8-48d93564934c',
    firstName: 'Andrea',
    lastName: 'Manager',
    email: 'manager@example.com',
  },
  voidedAt: null,
  voidReason: null,
  voidedBy: null,
  refunds: [],
  createdAt: '2026-08-28T01:31:00.000Z',
};

export const RECORD_PAYMENT_EXAMPLE = {
  payment: PAYMENT_EXAMPLE,
  paymentSummary: PAYMENT_SUMMARY_EXAMPLE,
};

export const PAYMENT_HISTORY_EXAMPLE = {
  reservation: {
    id: 'ae453ebd-aec4-46bb-8329-b8d1b8b7fa80',
    bookingReference: 'MUNI-A1B2C3D4E5F60708',
    totalAmount: '5600.00',
  },
  paymentSummary: PAYMENT_SUMMARY_EXAMPLE,
  payments: [PAYMENT_EXAMPLE],
};

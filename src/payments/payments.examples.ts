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
  receivingAccountId: 'a397bdf8-32ec-4d98-a6a8-48d93564934c',
  receivingAccountSnapshot: {
    institution: 'GCash',
    method: 'E_WALLET',
    accountName: 'MuniMuni Resort',
    accountNumber: '09171234567',
  },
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

export const BOOKING_CHANGE_PAYMENT_EXAMPLE = {
  amount: '300.00',
  method: 'CASH',
  note: 'Received at front desk',
  receivedAt: '2026-08-28T01:30:00.000Z',
  idempotencyKey: 'd629857b-f83f-4a26-83c4-8da9ca947dc2',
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

export const REFUND_EXAMPLE = {
  ...PAYMENT_EXAMPLE,
  refunds: [
    {
      id: '4337e393-0511-430b-b4cf-e9a290e00471',
      reference: 'REF-B1C2D3E4F5A60718',
      amount: '500.00',
      method: 'E_WALLET',
      payoutAccountId: 'a397bdf8-32ec-4d98-a6a8-48d93564934c',
      payoutAccountSnapshot: {
        institution: 'GCash',
        method: 'E_WALLET',
        accountName: 'MuniMuni Resort',
        accountNumber: '09171234567',
      },
      externalReference: 'GCASH-REFUND-123456789',
      reason: 'Guest-count adjustment',
      refundedAt: '2026-08-28T03:00:00.000Z',
      recordedBy: PAYMENT_EXAMPLE.recordedBy,
      voidedAt: null,
      voidReason: null,
      voidedBy: null,
      createdAt: '2026-08-28T03:01:00.000Z',
    },
  ],
};

export const REFUND_MUTATION_EXAMPLE = {
  payment: REFUND_EXAMPLE,
  paymentSummary: {
    paidAmount: '2000.00',
    refundedAmount: '500.00',
    netPaidAmount: '1500.00',
    balanceDue: '4100.00',
    state: 'PARTIALLY_PAID',
  },
};

export const VOID_PAYMENT_EXAMPLE = {
  payment: {
    ...PAYMENT_EXAMPLE,
    voidedAt: '2026-08-28T04:00:00.000Z',
    voidReason: 'Duplicate entry',
    voidedBy: PAYMENT_EXAMPLE.recordedBy,
  },
  paymentSummary: {
    paidAmount: '0.00',
    refundedAmount: '0.00',
    netPaidAmount: '0.00',
    balanceDue: '5600.00',
    state: 'UNPAID',
  },
};

export const VOID_REFUND_EXAMPLE = {
  payment: {
    ...REFUND_EXAMPLE,
    refunds: [
      {
        ...REFUND_EXAMPLE.refunds[0],
        voidedAt: '2026-08-28T04:30:00.000Z',
        voidReason: 'Incorrect refund entry',
        voidedBy: PAYMENT_EXAMPLE.recordedBy,
      },
    ],
  },
  paymentSummary: PAYMENT_SUMMARY_EXAMPLE,
};

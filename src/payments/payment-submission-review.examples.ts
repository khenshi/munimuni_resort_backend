export const PAYMENT_SUBMISSION_REVIEW_EXAMPLE = {
  id: '5de96d08-acde-49c1-9656-c585871da645',
  amount: '2500.00',
  method: null,
  externalReference: 'GCASH-123456',
  status: 'PENDING',
  submittedAt: '2026-08-28T02:00:00.000Z',
  reviewedAt: null,
  rejectionReason: null,
  proof: {
    url: 'https://res.cloudinary.com/example/authenticated/proof.png?token=signed',
    expiresAt: '2026-08-28T02:05:00.000Z',
  },
  reservation: {
    id: '375bd208-e833-4e87-a858-021af6fe93d4',
    bookingReference: 'MUNI-A1B2C3D4E5F60708',
    contactName: 'Maria Santos',
    contactEmail: 'maria@example.com',
    totalAmount: '5000.00',
    requiredDepositAmount: '2500.00',
    paymentDeadline: '2026-08-29T01:30:00.000Z',
  },
  reviewedBy: null,
  paymentId: null,
  receivingAccountId: null,
  receivingAccountSnapshot: null,
};

export const PAYMENT_SUBMISSION_QUEUE_EXAMPLE = {
  data: [PAYMENT_SUBMISSION_REVIEW_EXAMPLE],
  pagination: { page: 1, limit: 20, total: 1, totalPages: 1 },
};

export const APPROVED_PAYMENT_SUBMISSION_EXAMPLE = {
  ...PAYMENT_SUBMISSION_REVIEW_EXAMPLE,
  status: 'APPROVED',
  method: 'E_WALLET',
  receivingAccountId: '6f4341e9-66bf-4e6a-b49f-579c2d4d0368',
  receivingAccountSnapshot: {
    institution: 'Example Wallet',
    method: 'E_WALLET',
    accountName: 'Example Resort',
    accountNumber: 'EXAMPLE-ONLY',
  },
  reviewedAt: '2026-08-28T02:03:00.000Z',
  reviewedBy: {
    id: 'a397bdf8-32ec-4d98-a6a8-48d93564934c',
    firstName: 'Ana',
    lastName: 'Reyes',
    email: 'ana@example.com',
  },
  paymentId: '7aa3c7f0-a75e-4e53-bd35-c4d45aa7b62a',
};

export const REJECTED_PAYMENT_SUBMISSION_EXAMPLE = {
  ...PAYMENT_SUBMISSION_REVIEW_EXAMPLE,
  status: 'REJECTED',
  reviewedAt: '2026-08-28T02:03:00.000Z',
  rejectionReason: 'Payment reference does not match the submitted proof',
  reviewedBy: {
    id: 'a397bdf8-32ec-4d98-a6a8-48d93564934c',
    firstName: 'Ana',
    lastName: 'Reyes',
    email: 'ana@example.com',
  },
};

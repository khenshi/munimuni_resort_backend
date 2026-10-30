export const PAYMENT_SUBMISSION_EXAMPLE = {
  id: '24fd28c6-cb3f-42f3-a5cc-40a565d139b2',
  bookingChangeId: null,
  amount: '600.00',
  method: null,
  externalReference: 'GCASH-123456789',
  status: 'PENDING',
  submittedAt: '2026-08-28T10:00:00.000Z',
  reviewedAt: null,
  rejectionReason: null,
  proof: {
    url: 'https://api.cloudinary.com/v1_1/example/image/download?token=signed',
    expiresAt: '2026-08-28T10:05:00.000Z',
  },
};

export const PAYMENT_SUBMISSION_LIST_EXAMPLE = {
  submissions: [PAYMENT_SUBMISSION_EXAMPLE],
};

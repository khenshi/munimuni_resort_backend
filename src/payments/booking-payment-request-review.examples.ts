import {
  BOOKING_PAYMENT_REQUEST_EXAMPLE,
  BOOKING_PAYMENT_RECONCILIATION_EXAMPLE,
} from './booking-payment-requests.examples';
import type {
  StaffBookingPaymentRequestListResponseDto,
  StaffBookingPaymentRequestResponseDto,
} from './dto/booking-payment-requests.dto';

const reviewer = {
  id: 'a397bdf8-32ec-4d98-a6a8-48d93564934c',
  firstName: 'Ana',
  lastName: 'Reyes',
  email: 'ana@example.com',
};
export const BOOKING_PAYMENT_REVIEW_EXAMPLE: StaffBookingPaymentRequestResponseDto =
  {
    ...BOOKING_PAYMENT_REQUEST_EXAMPLE,
    id: 'ae453ebd-aec4-46bb-8329-b8d1b8b7fa80',
    externalReference: 'GCASH-123456789',
    reservationId: null,
    paymentId: null,
    receivingAccountId: null,
    receivingAccountSnapshot: null,
    reviewedBy: null,
    heldUnits: [],
  };
export const BOOKING_PAYMENT_APPROVED_EXAMPLE: StaffBookingPaymentRequestResponseDto =
  {
    ...BOOKING_PAYMENT_REVIEW_EXAMPLE,
    status: 'APPROVED',
    method: 'E_WALLET',
    receivingAccountId: '6f4341e9-66bf-4e6a-b49f-579c2d4d0368',
    receivingAccountSnapshot: {
      institution: 'Example Wallet',
      method: 'E_WALLET',
      accountName: 'Example Resort',
      accountNumber: 'EXAMPLE-ONLY',
    },
    inventoryHeld: false,
    reviewedAt: '2026-09-12T02:30:00.000Z',
    reviewedBy: reviewer,
    reservationId: 'f20da8e0-24b0-4379-a13f-fdb3ac7fe607',
    bookingReference: 'MUNI-A1B2C3D4E5F60708',
    paymentId: '7aa3c7f0-a75e-4e53-bd35-c4d45aa7b62a',
  };
export const BOOKING_PAYMENT_REJECTED_EXAMPLE: StaffBookingPaymentRequestResponseDto =
  {
    ...BOOKING_PAYMENT_REVIEW_EXAMPLE,
    status: 'REJECTED',
    inventoryHeld: false,
    reviewedAt: '2026-09-12T02:30:00.000Z',
    reviewedBy: reviewer,
    rejectionReason: 'Payment reference does not match the received transfer',
  };
export const BOOKING_PAYMENT_RECONCILIATION_REVIEW_EXAMPLE: StaffBookingPaymentRequestResponseDto =
  {
    ...BOOKING_PAYMENT_REVIEW_EXAMPLE,
    ...BOOKING_PAYMENT_RECONCILIATION_EXAMPLE,
  };
export const BOOKING_PAYMENT_REVIEW_QUEUE_EXAMPLE: StaffBookingPaymentRequestListResponseDto =
  {
    data: [BOOKING_PAYMENT_REVIEW_EXAMPLE],
    pagination: { page: 1, limit: 20, total: 1, totalPages: 1 },
  };

import { BOOKING_PAYMENT_REQUEST_EXAMPLE } from './booking-payment-requests.examples';
import { RECORD_PAYMENT_EXAMPLE } from './payments.examples';
import { STAFF_RESERVATION_EXAMPLE } from '../reservations/reservations.examples';

export const STAFF_CHECKOUT_HOLD_EXAMPLE = {
  reference: 'STAFF-HOLD-A1B2C3D4E5F60708',
  status: 'ACTIVE',
  expiresAt: '2026-10-16T04:10:00.000Z',
  totalAmount: '1200.00',
  paymentOption: 'FULL',
  downpaymentPercentage: 50,
  requiredInitialAmount: '1200.00',
  inventoryHeld: true,
  booking: BOOKING_PAYMENT_REQUEST_EXAMPLE.booking,
};

export const STAFF_CHECKOUT_COMPLETION_EXAMPLE = {
  reservation: STAFF_RESERVATION_EXAMPLE,
  payment: RECORD_PAYMENT_EXAMPLE,
};

import { toStaySchedule } from '../reservations/stay-schedule';
import type { BookingPaymentRequestResponseDto } from './dto/booking-payment-requests.dto';

export const BOOKING_PAYMENT_REQUEST_EXAMPLE: BookingPaymentRequestResponseDto =
  {
    reference: 'PAYREQ-A1B2C3D4E5F60708',
    status: 'PENDING_REVIEW',
    rejectionCode: null,
    inventoryHeld: true,
    quotedTotalAmount: '1200.00',
    totalAmount: '1200.00',
    paymentOption: 'FULL',
    downpaymentPercentage: 50,
    requiredInitialAmount: '1200.00',
    amount: '1200.00',
    booking: {
      package: {
        id: '0cbf350d-edcf-49d0-b596-6e42a45be829',
        name: 'Basic Day Tour',
        type: 'DAY_TOUR',
        pricingMode: 'PER_PERSON',
        basePrice: null,
        entrancePricePerGuest: '600.00',
        includedGuests: null,
        inclusions: [],
        accommodationRequirements: [],
      },
      stay: {
        startDate: '2026-10-01',
        endDate: '2026-10-02',
        guestCount: 2,
        numberOfNights: 0,
      },
      schedule: toStaySchedule('DAY_TOUR', '2026-10-01', '2026-10-02', {
        checkInTime: '08:00',
        checkOutTime: '17:00',
      }),
      contact: {
        firstName: 'Maria',
        lastName: 'Santos',
        email: 'maria@example.com',
        phone: '+639171234567',
      },
      specialRequests: null,
      extras: [],
      pricing: {
        chargedEntranceGuestCount: 2,
        packageSubtotal: '0.00',
        entranceSubtotal: '1200.00',
        extrasSubtotal: '0.00',
        voucher: null,
        discountAmount: '0.00',
        discountAllocations: [],
        totalAmount: '1200.00',
      },
    },
    submittedAt: '2026-09-12T02:00:00.000Z',
    reviewedAt: null,
    rejectionReason: null,
    bookingReference: null,
    proof: {
      url: 'https://example.com/signed-private-proof',
      expiresAt: '2026-09-12T02:05:00.000Z',
    },
  };

export const BOOKING_PAYMENT_REJECTED_LATE_EXAMPLE: BookingPaymentRequestResponseDto =
  {
    ...BOOKING_PAYMENT_REQUEST_EXAMPLE,
    status: 'REJECTED',
    rejectionCode: 'PAYMENT_WINDOW_EXPIRED',
    inventoryHeld: false,
  };

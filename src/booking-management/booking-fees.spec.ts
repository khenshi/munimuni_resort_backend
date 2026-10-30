import { Prisma } from '../generated/prisma/client';
import { quoteBookingFee } from './booking-fees';
import {
  SubmitBookingChangeDto,
  BookingDecisionDto,
} from './dto/booking-management.dto';
const d = (v: string) => new Prisma.Decimal(v);
describe('Guest fee calculations and acknowledgement', () => {
  it.each([
    ['CANCELLATION', '500', '5000', '0', '500', '4500.00', '0.00'],
    ['CANCELLATION', '500', '300', '0', '300', '0.00', '0.00'],
    ['CANCELLATION', '500', '0', '0', '0', '0.00', '0.00'],
    ['AMENDMENT', '200', '5000', '4000', '200', '800.00', '0.00'],
    ['AMENDMENT', '200', '5000', '5000', '200', '0.00', '200.00'],
    ['AMENDMENT', '200', '5000', '6000', '200', '0.00', '1200.00'],
    ['AMENDMENT', '0', '5000', '4000', '0', '1000.00', '0.00'],
    ['AMENDMENT', '0.01', '0.30', '0.10', '0.01', '0.19', '0.00'],
  ])(
    '%s quotes fee %s on payments %s and revised charges %s',
    (kind, fee, paid, charges, applied, refund, balance) => {
      const quote = quoteBookingFee(kind, d(fee), d(paid), d(charges));
      expect(quote).toMatchObject({
        appliedFee: d(applied).toFixed(2),
        netRefund: refund,
        balanceDue: balance,
      });
    },
  );
  it('requires an affirmative acknowledgement with the preview token', () => {
    const input = {
      previewToken: 'a'.repeat(64),
      reason: 'Plans changed',
      idempotencyKey: 'd629857b-f83f-4a26-83c4-8da9ca947dc2',
    };
    expect(SubmitBookingChangeDto.schema.safeParse(input).success).toBe(false);
    expect(
      SubmitBookingChangeDto.schema.safeParse({
        ...input,
        acknowledgeFees: false,
      }).success,
    ).toBe(false);
    expect(
      SubmitBookingChangeDto.schema.safeParse({
        ...input,
        acknowledgeFees: true,
      }).success,
    ).toBe(true);
  });
  it('uses the selected payment option and saved deposit percentage', () => {
    const downpayment = quoteBookingFee(
      'AMENDMENT',
      d('100.00'),
      d('400.00'),
      d('1000.00'),
      'DOWNPAYMENT',
      50,
    );
    expect(downpayment).toMatchObject({
      paymentOption: 'DOWNPAYMENT',
      depositPercentage: 50,
      proposedDownpayment: '500.00',
      requiredPayment: '600.00',
      paymentShortfall: '200.00',
      fullPaymentAmount: '700.00',
      acceptedPaymentAmounts: ['200.00', '700.00'],
    });

    const full = quoteBookingFee(
      'AMENDMENT',
      d('100.00'),
      d('400.00'),
      d('1000.00'),
      'FULL',
      50,
    );
    expect(full).toMatchObject({
      paymentOption: 'FULL',
      proposedDownpayment: '1000.00',
      requiredPayment: '1100.00',
      paymentShortfall: '700.00',
      fullPaymentAmount: '700.00',
      acceptedPaymentAmounts: ['700.00'],
    });
  });
  it('rejects a blank waiver reason', () => {
    expect(
      BookingDecisionDto.schema.safeParse({
        internalReason: 'Approved',
        guestMessage: 'Approved',
        agreedRefundAmount: '0.00',
        waiveFee: true,
        waiverReason: ' ',
        idempotencyKey: 'd629857b-f83f-4a26-83c4-8da9ca947dc2',
      }).success,
    ).toBe(false);
  });
});

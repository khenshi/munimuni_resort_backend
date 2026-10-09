import {
  LookupBookingPaymentRequestDto,
  SubmitBookingPaymentRequestDto,
} from './booking-payment-requests.dto';

const checkout = {
  packageId: '0cbf350d-edcf-49d0-b596-6e42a45be829',
  startDate: '2026-10-01',
  endDate: '2026-10-02',
  guestCount: '2',
  firstName: ' Maria ',
  lastName: ' Santos ',
  email: 'MARIA@EXAMPLE.COM',
  phone: '+63 917 123 4567',
  quotedTotalAmount: '1200.00',
  amount: '1200.00',
  externalReference: 'GCASH-123',
  idempotencyKey: '7df3616b-17ce-453b-8754-405011f62f5e',
};

describe('combined booking/payment request DTOs', () => {
  it('accepts multipart booking/payment fields without a reservation reference', () => {
    expect(
      SubmitBookingPaymentRequestDto.schema.parse({
        ...checkout,
        externalReference: checkout.externalReference,
      }),
    ).toEqual({
      ...checkout,
      guestCount: 2,
      firstName: 'Maria',
      lastName: 'Santos',
      email: 'maria@example.com',
      phone: '+639171234567',
      selectedExtras: [],
      externalReference: 'GCASH-123',
    });
  });

  it('parses selected extras from multipart JSON text', () => {
    const extraId = 'b9271c63-36dc-4c1e-adc6-27d58b019ba8';
    expect(
      SubmitBookingPaymentRequestDto.schema.parse({
        ...checkout,
        selectedExtras: JSON.stringify([{ extraId, quantity: 2 }]),
      }).selectedExtras,
    ).toEqual([{ extraId, quantity: 2 }]);
  });

  it.each([
    { endDate: '2026-10-01' },
    { guestCount: '2.5' },
    { guestCount: '' },
    { amount: 1200 },
    { amount: '0.00' },
    { quotedTotalAmount: '1200.001' },
    { idempotencyKey: undefined },
    { firstName: ' ' },
    { method: 'invalid' },
    { bookingReference: 'MUNI-A1B2C3D4E5F60708' },
  ])('rejects invalid combined submission fields %j', (changes) => {
    expect(
      SubmitBookingPaymentRequestDto.schema.safeParse({
        ...checkout,
        ...changes,
      }).success,
    ).toBe(false);
  });

  it('retains differing claimed and quoted amounts for service reconciliation', () => {
    expect(
      SubmitBookingPaymentRequestDto.schema.parse({
        ...checkout,
        amount: '600.00',
      }).amount,
    ).toBe('600.00');
  });

  it('normalizes request lookup credentials and rejects booking references', () => {
    expect(
      LookupBookingPaymentRequestDto.schema.parse({
        reference: ' payreq-a1b2c3d4e5f60708 ',
      }),
    ).toEqual({
      reference: 'PAYREQ-A1B2C3D4E5F60708',
    });
    expect(
      LookupBookingPaymentRequestDto.schema.safeParse({
        reference: 'MUNI-A1B2C3D4E5F60708',
      }).success,
    ).toBe(false);
  });
  it.each([undefined, null, '', '   '])(
    'requires an online transaction reference: %j',
    (externalReference) => {
      expect(
        SubmitBookingPaymentRequestDto.schema.safeParse({
          ...checkout,
          externalReference,
        }).success,
      ).toBe(false);
    },
  );

  it('rejects guest method and destination selection', () => {
    expect(
      SubmitBookingPaymentRequestDto.schema.safeParse({
        ...checkout,
        method: 'CASH',
      }).success,
    ).toBe(false);
    expect(
      SubmitBookingPaymentRequestDto.schema.safeParse({
        ...checkout,
        paymentAccountId: '6f4341e9-66bf-4e6a-b49f-579c2d4d0368',
      }).success,
    ).toBe(false);
  });
});

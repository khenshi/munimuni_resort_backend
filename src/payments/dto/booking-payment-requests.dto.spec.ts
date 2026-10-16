import {
  LookupBookingPaymentRequestDto,
  SubmitBookingPaymentRequestDto,
} from './booking-payment-requests.dto';

const proof = {
  holdReference: 'hold-0123456789abcdef',
  amount: '1200.00',
  externalReference: 'GCASH-123',
  idempotencyKey: '7df3616b-17ce-453b-8754-405011f62f5e',
};

describe('booking payment request DTOs', () => {
  it('normalizes the hold reference for multipart proof submission', () => {
    expect(SubmitBookingPaymentRequestDto.schema.parse(proof)).toEqual({
      ...proof,
      holdReference: 'HOLD-0123456789ABCDEF',
    });
  });

  it.each([
    { holdReference: 'MUNI-A1B2C3D4E5F60708' },
    { amount: '0.00' },
    { amount: 1200 },
    { externalReference: ' ' },
    { idempotencyKey: undefined },
    { packageId: '0cbf350d-edcf-49d0-b596-6e42a45be829' },
    { paymentAccountId: '6f4341e9-66bf-4e6a-b49f-579c2d4d0368' },
  ])('rejects invalid or legacy submission fields %j', (changes) => {
    expect(
      SubmitBookingPaymentRequestDto.schema.safeParse({
        ...proof,
        ...changes,
      }).success,
    ).toBe(false);
  });

  it('normalizes request lookup credentials and rejects booking references', () => {
    expect(
      LookupBookingPaymentRequestDto.schema.parse({
        reference: ' payreq-a1b2c3d4e5f60708 ',
      }),
    ).toEqual({ reference: 'PAYREQ-A1B2C3D4E5F60708' });
    expect(
      LookupBookingPaymentRequestDto.schema.safeParse({
        reference: 'MUNI-A1B2C3D4E5F60708',
      }).success,
    ).toBe(false);
  });
});

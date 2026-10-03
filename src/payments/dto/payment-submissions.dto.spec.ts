import {
  LookupPaymentSubmissionsDto,
  SubmitPaymentProofDto,
} from './payment-submissions.dto';

describe('payment submission DTOs', () => {
  it('accepts a reference-only lookup', () => {
    expect(
      LookupPaymentSubmissionsDto.schema.parse({
        bookingReference: ' muni-a1b2c3d4e5f60708 ',
      }),
    ).toEqual({ bookingReference: 'MUNI-A1B2C3D4E5F60708' });
  });
  it('normalizes public proof credentials and online reference', () => {
    expect(
      SubmitPaymentProofDto.schema.parse({
        bookingReference: ' muni-a1b2c3d4e5f60708 ',
        email: 'MARIA@EXAMPLE.COM',
        amount: '600.00',
        method: 'E_WALLET',
        externalReference: 'GCASH-123',
      }),
    ).toEqual({
      bookingReference: 'MUNI-A1B2C3D4E5F60708',
      email: 'maria@example.com',
      amount: '600.00',
      method: 'E_WALLET',
      externalReference: 'GCASH-123',
    });
  });

  it('rejects malformed lookup credentials and floating-point amounts', () => {
    expect(() =>
      LookupPaymentSubmissionsDto.schema.parse({
        bookingReference: 'invalid',
        email: 'invalid',
      }),
    ).toThrow();
    expect(() =>
      SubmitPaymentProofDto.schema.parse({
        bookingReference: 'MUNI-A1B2C3D4E5F60708',
        email: 'maria@example.com',
        amount: 600,
        method: 'E_WALLET',
      }),
    ).toThrow();
  });
});

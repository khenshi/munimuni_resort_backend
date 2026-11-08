import { StaffCheckoutHoldCompletionDto } from './checkout-holds.dto';

describe('staff checkout hold payment DTO', () => {
  const base = {
    amount: '1200.00',
    idempotencyKey: '7df3616b-17ce-453b-8754-405011f62f5e',
  };
  const accountId = 'ce56cc18-9272-490c-900a-c459db55fef5';

  it('allows cash without account, reference, or proof fields', () => {
    expect(
      StaffCheckoutHoldCompletionDto.schema.safeParse({
        ...base,
        method: 'CASH',
      }).success,
    ).toBe(true);
  });

  it.each(['BANK_TRANSFER', 'E_WALLET', 'CARD', 'OTHER'])(
    'requires a reference for %s',
    (method) => {
      expect(
        StaffCheckoutHoldCompletionDto.schema.safeParse({
          ...base,
          method,
        }).success,
      ).toBe(false);
    },
  );

  it('requires a matching account for bank and wallet payments only', () => {
    expect(
      StaffCheckoutHoldCompletionDto.schema.safeParse({
        ...base,
        method: 'E_WALLET',
        externalReference: 'TX-1',
      }).success,
    ).toBe(false);
    expect(
      StaffCheckoutHoldCompletionDto.schema.safeParse({
        ...base,
        method: 'E_WALLET',
        paymentAccountId: accountId,
        externalReference: 'TX-1',
      }).success,
    ).toBe(true);
    expect(
      StaffCheckoutHoldCompletionDto.schema.safeParse({
        ...base,
        method: 'CARD',
        externalReference: 'CARD-1',
        paymentAccountId: accountId,
      }).success,
    ).toBe(false);
  });
});

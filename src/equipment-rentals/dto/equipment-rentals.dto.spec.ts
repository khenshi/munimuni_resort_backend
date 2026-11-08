import {
  IssueEquipmentRentalDto,
  RecordEquipmentRentalPaymentDto,
} from './equipment-rentals.dto';

const accountId = 'ce56cc18-9272-490c-900a-c459db55fef5';
const idempotencyKey = '7df3616b-17ce-453b-8754-405011f62f5e';

describe('equipment rental payment DTOs', () => {
  it('requires a reference and account for wallet payments', () => {
    expect(
      RecordEquipmentRentalPaymentDto.schema.safeParse({
        amount: '50.00',
        method: 'E_WALLET',
        idempotencyKey,
      }).success,
    ).toBe(false);
    expect(
      RecordEquipmentRentalPaymentDto.schema.safeParse({
        amount: '50.00',
        method: 'E_WALLET',
        idempotencyKey,
        externalReference: 'RENT-1',
      }).success,
    ).toBe(false);
    expect(
      RecordEquipmentRentalPaymentDto.schema.safeParse({
        amount: '50.00',
        method: 'E_WALLET',
        idempotencyKey,
        paymentAccountId: accountId,
        externalReference: 'RENT-1',
      }).success,
    ).toBe(true);
  });

  it('keeps cash account-free and requires references for card payments', () => {
    expect(
      RecordEquipmentRentalPaymentDto.schema.safeParse({
        amount: '50.00',
        method: 'CASH',
        idempotencyKey,
      }).success,
    ).toBe(true);
    expect(
      RecordEquipmentRentalPaymentDto.schema.safeParse({
        amount: '50.00',
        method: 'CARD',
        idempotencyKey,
      }).success,
    ).toBe(false);
    expect(
      RecordEquipmentRentalPaymentDto.schema.safeParse({
        amount: '50.00',
        method: 'CARD',
        idempotencyKey,
        externalReference: 'CARD-1',
        paymentAccountId: accountId,
      }).success,
    ).toBe(false);
  });

  it('applies the same rules to initial issuance payment', () => {
    const input = {
      reservationId: 'a397bdf8-32ec-4d98-a6a8-48d93564934c',
      equipmentTypeId: 'a909eb13-c9a5-40b3-9d59-e6ef42c1ef38',
      quantity: 1,
      expectedRate: {
        pricingMode: 'PER_INTERVAL',
        price: '50.00',
        intervalMinutes: 3,
      },
      idempotencyKey: '7df3616b-17ce-453b-8754-405011f62f5e',
    };
    expect(
      IssueEquipmentRentalDto.schema.safeParse({
        ...input,
        payment: { amount: '50.00', method: 'BANK_TRANSFER' },
      }).success,
    ).toBe(false);
    expect(
      IssueEquipmentRentalDto.schema.safeParse({
        ...input,
        payment: {
          amount: '50.00',
          method: 'BANK_TRANSFER',
          paymentAccountId: accountId,
          externalReference: 'BANK-1',
        },
      }).success,
    ).toBe(true);
  });
});

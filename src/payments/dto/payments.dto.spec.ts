import {
  RecordBookingChangePaymentDto,
  RecordPaymentDto,
  RecordRefundDto,
  VoidFinancialRecordDto,
} from './payments.dto';

describe('payment DTOs', () => {
  it('applies the existing payment rules to booking-change payments', () => {
    expect(
      RecordBookingChangePaymentDto.schema.safeParse({
        amount: '300.00',
        method: 'CASH',
        receivedAt: '2026-01-02T01:30:00.000Z',
      }).success,
    ).toBe(true);
    expect(
      RecordBookingChangePaymentDto.schema.safeParse({
        amount: '300.00',
        method: 'E_WALLET',
        receivedAt: '2026-01-02T01:30:00.000Z',
        externalReference: 'TX-1',
      }).success,
    ).toBe(false);
  });

  it('normalizes timestamps and optional text', () => {
    expect(
      RecordPaymentDto.schema.parse({
        amount: '2000.00',
        method: 'E_WALLET',
        paymentAccountId: 'ce56cc18-9272-490c-900a-c459db55fef5',
        externalReference: ' GCASH-123 ',
        note: '   ',
        receivedAt: '2026-01-02T09:30:00+08:00',
      }),
    ).toEqual({
      amount: '2000.00',
      method: 'E_WALLET',
      paymentAccountId: 'ce56cc18-9272-490c-900a-c459db55fef5',
      externalReference: 'GCASH-123',
      note: null,
      receivedAt: '2026-01-02T01:30:00.000Z',
    });
  });

  it.each(['0.00', '000.00', '10', '10.999', '-1.00'])(
    'rejects invalid amount %s',
    (amount) => {
      expect(() =>
        RecordPaymentDto.schema.parse({
          amount,
          method: 'CASH',
          receivedAt: '2026-01-02T01:30:00.000Z',
        }),
      ).toThrow();
    },
  );

  it('rejects transaction times beyond the clock-skew allowance', () => {
    expect(() =>
      RecordPaymentDto.schema.parse({
        amount: '100.00',
        method: 'CASH',
        receivedAt: '2999-01-01T00:00:00.000Z',
      }),
    ).toThrow(
      'Transaction time cannot be more than five minutes in the future',
    );
  });

  it('normalizes refund input and requires void reasons', () => {
    expect(
      RecordRefundDto.schema.parse({
        amount: '500.00',
        method: 'CASH',
        externalReference: '  ',
        reason: ' Guest-count adjustment ',
        refundedAt: '2026-01-03T09:30:00+08:00',
      }),
    ).toEqual({
      amount: '500.00',
      method: 'CASH',
      externalReference: null,
      reason: 'Guest-count adjustment',
      refundedAt: '2026-01-03T01:30:00.000Z',
    });
    expect(() =>
      VoidFinancialRecordDto.schema.parse({ reason: '   ' }),
    ).toThrow();
  });

  it('enforces the payment account and reference matrix', () => {
    const paymentBase = {
      amount: '100.00',
      receivedAt: '2026-01-02T01:30:00.000Z',
    };
    expect(
      RecordPaymentDto.schema.safeParse({ ...paymentBase, method: 'CASH' })
        .success,
    ).toBe(true);
    for (const method of ['BANK_TRANSFER', 'E_WALLET'] as const) {
      expect(
        RecordPaymentDto.schema.safeParse({ ...paymentBase, method }).success,
      ).toBe(false);
      expect(
        RecordPaymentDto.schema.safeParse({
          ...paymentBase,
          method,
          externalReference: 'TX-1',
        }).success,
      ).toBe(false);
      expect(
        RecordPaymentDto.schema.safeParse({
          ...paymentBase,
          method,
          paymentAccountId: 'ce56cc18-9272-490c-900a-c459db55fef5',
          externalReference: 'TX-1',
        }).success,
      ).toBe(true);
    }
    for (const method of ['CARD', 'OTHER'] as const) {
      expect(
        RecordPaymentDto.schema.safeParse({ ...paymentBase, method }).success,
      ).toBe(false);
      expect(
        RecordPaymentDto.schema.safeParse({
          ...paymentBase,
          method,
          externalReference: 'TX-1',
        }).success,
      ).toBe(true);
    }
  });

  it('applies the same account matrix to refunds', () => {
    const refundBase = {
      amount: '100.00',
      reason: 'Correction',
      refundedAt: '2026-01-03T01:30:00.000Z',
    };
    expect(
      RecordRefundDto.schema.safeParse({ ...refundBase, method: 'CASH' })
        .success,
    ).toBe(true);
    expect(
      RecordRefundDto.schema.safeParse({
        ...refundBase,
        method: 'E_WALLET',
        externalReference: 'REF-1',
      }).success,
    ).toBe(false);
    expect(
      RecordRefundDto.schema.safeParse({
        ...refundBase,
        method: 'E_WALLET',
        paymentAccountId: 'ce56cc18-9272-490c-900a-c459db55fef5',
        externalReference: 'REF-1',
      }).success,
    ).toBe(true);
    expect(
      RecordRefundDto.schema.safeParse({
        ...refundBase,
        method: 'CARD',
        externalReference: 'REF-1',
        paymentAccountId: 'ce56cc18-9272-490c-900a-c459db55fef5',
      }).success,
    ).toBe(false);
  });
});

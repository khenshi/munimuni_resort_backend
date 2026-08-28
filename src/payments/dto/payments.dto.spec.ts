import {
  RecordPaymentDto,
  RecordRefundDto,
  VoidFinancialRecordDto,
} from './payments.dto';

describe('payment DTOs', () => {
  it('normalizes timestamps and optional text', () => {
    expect(
      RecordPaymentDto.schema.parse({
        amount: '2000.00',
        method: 'E_WALLET',
        externalReference: ' GCASH-123 ',
        note: '   ',
        receivedAt: '2026-01-02T09:30:00+08:00',
      }),
    ).toEqual({
      amount: '2000.00',
      method: 'E_WALLET',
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
});

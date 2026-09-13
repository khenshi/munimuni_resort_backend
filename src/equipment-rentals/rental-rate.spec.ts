import {
  calculateRentalPurchase,
  rentalRateSnapshotSchema,
} from './rental-rate';
const base = {
  issuedAt: new Date('2026-09-13T08:00:00Z'),
  openingTime: '06:00',
  cutoffTime: '17:00',
  pricingMode: 'PER_INTERVAL' as const,
  intervalMinutes: 3,
  price: '50.00',
  blocks: 2,
  quantity: 1,
};
describe('Rental purchased rates', () => {
  it.each([
    [3, '50.00', '100.00', '08:06'],
    [10, '20.00', '40.00', '08:20'],
    [60, '40.00', '80.00', '08:00'],
  ])('calculates %i-minute blocks', (minutes, price, amount, due) => {
    const input = {
      ...base,
      intervalMinutes: minutes,
      price,
      issuedAt: new Date(
        minutes === 60 ? '2026-09-13T06:00:00Z' : base.issuedAt,
      ),
    };
    expect(calculateRentalPurchase(input)).toMatchObject({
      amount,
      dueAt: `2026-09-13T${due}:00.000Z`,
      intervalMinutes: minutes,
      serviceDate: '2026-09-13',
    });
  });
  it.each([
    { version: 2 },
    { amount: '1.00' },
    { dueAt: '2026-09-13T10:00:00.000Z' },
    { intervalMinutes: null },
    { serviceDate: '2026-09-14' },
  ])('rejects inconsistent saved rates %j', (edit) => {
    expect(
      rentalRateSnapshotSchema.safeParse({
        ...calculateRentalPurchase(base),
        ...edit,
      }).success,
    ).toBe(false);
  });
  it('uses decimal arithmetic and charges each item', () => {
    expect(
      calculateRentalPurchase({
        ...base,
        price: '0.10',
        blocks: 3,
        quantity: 3,
      }).amount,
    ).toBe('0.90');
  });
  it('preserves a purchased snapshot after editing the input price', () => {
    const input = { ...base };
    const saved = calculateRentalPurchase(input);
    input.price = '20.00';
    expect(saved.price).toBe('50.00');
    expect(calculateRentalPurchase(input).price).toBe('20.00');
  });
  it.each(['PER_DAY', 'PER_USE'] as const)(
    'ends %s at same-day closing',
    (pricingMode) => {
      expect(
        calculateRentalPurchase({
          ...base,
          pricingMode,
          intervalMinutes: null,
          blocks: 1,
        }),
      ).toMatchObject({ amount: '50.00', dueAt: '2026-09-13T09:00:00.000Z' });
    },
  );
  it('keeps legacy hourly pricing at sixty minutes', () => {
    expect(
      calculateRentalPurchase({
        ...base,
        pricingMode: 'PER_HOUR',
        intervalMinutes: null,
        blocks: 1,
      }),
    ).toMatchObject({ intervalMinutes: 60, dueAt: '2026-09-13T09:00:00.000Z' });
  });
  it.each(['2026-09-12T21:59:59Z', '2026-09-13T09:00:00Z'])(
    'rejects issuance outside hours at %s',
    (instant) => {
      expect(() =>
        calculateRentalPurchase({ ...base, issuedAt: new Date(instant) }),
      ).toThrow('Outside rental operating hours');
    },
  );
  it('allows opening exactly, rejects blocks crossing closing, and honors edited clocks', () => {
    expect(
      calculateRentalPurchase({
        ...base,
        issuedAt: new Date('2026-09-12T22:00:00Z'),
      }).serviceDate,
    ).toBe('2026-09-13');
    expect(() =>
      calculateRentalPurchase({
        ...base,
        issuedAt: new Date('2026-09-13T08:58:00Z'),
        blocks: 1,
      }),
    ).toThrow('Purchased time exceeds cutoff');
    expect(
      calculateRentalPurchase({
        ...base,
        cutoffTime: '18:00',
        issuedAt: new Date('2026-09-13T09:00:00Z'),
      }).dueAt,
    ).toBe('2026-09-13T09:06:00.000Z');
  });
  it.each([
    { blocks: 0 },
    { intervalMinutes: 0 },
    { quantity: -1 },
    { price: '0.00' },
    { price: '1.005' },
    { openingTime: '18:00' },
  ])('rejects invalid purchase %j', (edit) => {
    expect(() => calculateRentalPurchase({ ...base, ...edit })).toThrow();
  });
  it('rejects aggregate amounts beyond decimal storage capacity', () => {
    expect(() =>
      calculateRentalPurchase({ ...base, price: '9999999999.99', quantity: 2 }),
    ).toThrow('Rental amount exceeds supported limit');
  });
});

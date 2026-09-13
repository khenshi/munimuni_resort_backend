import {
  CreateEquipmentTypeDto,
  UpdateEquipmentTypeDto,
} from './equipment.dto';
const base = {
  categoryId: 'a909eb13-c9a5-40b3-9d59-e6ef42c1ef38',
  name: 'Kayak',
  trackingMode: 'INDIVIDUAL',
  isRentable: true,
  pricingMode: 'PER_INTERVAL',
};
describe('Equipment interval pricing DTO', () => {
  it.each([
    [3, '50.00'],
    [10, '20.00'],
    [60, '40.00'],
  ])('accepts %i minutes at %s', (minutes, price) => {
    expect(
      CreateEquipmentTypeDto.schema.parse({
        ...base,
        rentalPrice: price,
        rentalIntervalMinutes: minutes,
      }),
    ).toMatchObject({ rentalIntervalMinutes: minutes, rentalPrice: price });
  });
  it.each([undefined, null, 0, -3, 1.5, 1441])(
    'rejects invalid interval %s',
    (minutes) => {
      expect(
        CreateEquipmentTypeDto.schema.safeParse({
          ...base,
          rentalPrice: '50.00',
          rentalIntervalMinutes: minutes,
        }).success,
      ).toBe(false);
    },
  );
  it('rejects intervals on per-use prices and accepts partial interval edits', () => {
    expect(
      CreateEquipmentTypeDto.schema.safeParse({
        ...base,
        pricingMode: 'PER_USE',
        rentalPrice: '50.00',
        rentalIntervalMinutes: 3,
      }).success,
    ).toBe(false);
    expect(
      UpdateEquipmentTypeDto.schema.parse({ rentalIntervalMinutes: 10 }),
    ).toEqual({ rentalIntervalMinutes: 10 });
  });
});

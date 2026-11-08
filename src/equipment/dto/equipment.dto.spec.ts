import {
  CreateEquipmentTypeDto,
  ListEquipmentTypesQueryDto,
  UpdateEquipmentTypeDto,
} from './equipment.dto';
const base = {
  name: 'Kayak',
  trackingMode: 'INDIVIDUAL',
  pricingMode: 'PER_INTERVAL',
};
describe('Equipment interval pricing DTO', () => {
  it.each(['a909eb13-c9a5-40b3-9d59-e6ef42c1ef38', null])(
    'rejects removed categoryId %s on create, update and list',
    (categoryId) => {
      expect(
        CreateEquipmentTypeDto.schema.safeParse({
          ...base,
          rentalPrice: '50.00',
          rentalIntervalMinutes: 3,
          categoryId,
        }).success,
      ).toBe(false);
      expect(
        UpdateEquipmentTypeDto.schema.safeParse({ name: 'Kayak', categoryId })
          .success,
      ).toBe(false);
      expect(
        ListEquipmentTypesQueryDto.schema.safeParse({ categoryId }).success,
      ).toBe(false);
    },
  );
  it.each([undefined, null, '0', '-1', '1.001'])(
    'requires a positive rental price: %s',
    (rentalPrice) => {
      expect(
        CreateEquipmentTypeDto.schema.safeParse({
          ...base,
          rentalPrice,
          rentalIntervalMinutes: 3,
        }).success,
      ).toBe(false);
    },
  );
  it.each([undefined, null])('requires a pricing mode: %s', (pricingMode) => {
    expect(
      CreateEquipmentTypeDto.schema.safeParse({
        ...base,
        pricingMode,
        rentalPrice: '50.00',
        rentalIntervalMinutes: 3,
      }).success,
    ).toBe(false);
  });
  it.each([true, false, null])(
    'rejects the removed rental toggle: %s',
    (isRentable) => {
      expect(
        CreateEquipmentTypeDto.schema.safeParse({
          ...base,
          rentalPrice: '50.00',
          rentalIntervalMinutes: 3,
          isRentable,
        }).success,
      ).toBe(false);
      expect(
        UpdateEquipmentTypeDto.schema.safeParse({
          status: 'INACTIVE',
          isRentable,
        }).success,
      ).toBe(false);
    },
  );
  it('rejects null pricing edits while retaining unrelated unknown-field behavior', () => {
    expect(
      UpdateEquipmentTypeDto.schema.safeParse({ rentalPrice: null }).success,
    ).toBe(false);
    expect(
      UpdateEquipmentTypeDto.schema.safeParse({ pricingMode: null }).success,
    ).toBe(false);
    expect(
      UpdateEquipmentTypeDto.schema.parse({ name: 'Kayak', unknown: true }),
    ).toEqual({ name: 'Kayak' });
  });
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

  it('accepts initial quantity stock and normalizes generated asset prefixes', () => {
    expect(
      CreateEquipmentTypeDto.schema.parse({
        name: 'Life Vest',
        trackingMode: 'QUANTITY',
        rentalPrice: '50.00',
        pricingMode: 'PER_USE',
        initialStock: { totalQuantity: 10 },
      }),
    ).toMatchObject({
      initialStock: { totalQuantity: 10, unavailableQuantity: 0 },
    });
    expect(
      CreateEquipmentTypeDto.schema.parse({
        ...base,
        pricingMode: 'PER_USE',
        rentalPrice: '50.00',
        assetGeneration: { count: 2, codePrefix: ' kayak ' },
      }),
    ).toMatchObject({
      assetGeneration: { count: 2, codePrefix: 'KAYAK' },
    });
  });

  it('rejects provisioning that does not match the tracking mode', () => {
    expect(
      CreateEquipmentTypeDto.schema.safeParse({
        ...base,
        rentalPrice: '50.00',
        initialStock: { totalQuantity: 2 },
      }).success,
    ).toBe(false);
    expect(
      CreateEquipmentTypeDto.schema.safeParse({
        name: 'Life Vest',
        trackingMode: 'QUANTITY',
        rentalPrice: '50.00',
        pricingMode: 'PER_USE',
        assetGeneration: { count: 2, codePrefix: 'VEST' },
      }).success,
    ).toBe(false);
  });
});

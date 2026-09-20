import { CreateBookingExtraDto } from './booking-extras.dto';

describe('booking extra DTOs', () => {
  it('accepts the approved early check-in definition', () => {
    expect(
      CreateBookingExtraDto.schema.parse({
        name: 'Early Check-in',
        slug: 'early-check-in',
        applicablePackageTypes: ['OVERNIGHT'],
        pricingMode: 'FLAT',
        price: '500.00',
        effect: 'EARLY_CHECK_IN',
        earlyCheckInTime: '10:00',
      }),
    ).toMatchObject({ status: 'INACTIVE', effect: 'EARLY_CHECK_IN' });
  });

  it('accepts quantity corkage with a bounded quantity', () => {
    expect(
      CreateBookingExtraDto.schema.parse({
        name: 'Corkage',
        slug: 'corkage',
        applicablePackageTypes: ['DAY_TOUR', 'OVERNIGHT'],
        pricingMode: 'PER_QUANTITY',
        price: '500',
        maxQuantity: 10,
      }),
    ).toMatchObject({ effect: 'NONE', maxQuantity: 10 });
  });

  it.each([
    {
      applicablePackageTypes: ['DAY_TOUR'],
      pricingMode: 'FLAT',
      effect: 'EARLY_CHECK_IN',
      earlyCheckInTime: '10:00',
    },
    {
      applicablePackageTypes: ['OVERNIGHT'],
      pricingMode: 'PER_QUANTITY',
      effect: 'NONE',
    },
  ])('rejects incompatible catalog rules', (configuration) => {
    expect(() =>
      CreateBookingExtraDto.schema.parse({
        name: 'Invalid extra',
        slug: 'invalid-extra',
        price: '500.00',
        ...configuration,
      }),
    ).toThrow();
  });
});

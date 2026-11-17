import {
  LookupPublicOccupantsDto,
  ReplaceReservationOccupantsDto,
} from './occupants.dto';

describe('Occupant DTOs', () => {
  it('normalizes optional contact details', () => {
    const result = ReplaceReservationOccupantsDto.schema.parse({
      occupants: [
        {
          firstName: ' Maria ',
          lastName: ' Santos ',
          category: 'ADULT',
          dateOfBirth: '2000-09-05',
          email: 'MARIA@EXAMPLE.COM',
          phone: '+63 917 123 4567',
        },
      ],
    });

    expect(result.occupants[0]).toEqual({
      firstName: 'Maria',
      lastName: 'Santos',
      dateOfBirth: '2000-09-05',
      email: 'maria@example.com',
      phone: '+639171234567',
    });
    expect(result.occupants[0]).not.toHaveProperty('category');
  });

  it('requires a birth date for every occupant', () => {
    expect(() =>
      ReplaceReservationOccupantsDto.schema.parse({
        occupants: [{ firstName: 'Missing', lastName: 'Date' }],
      }),
    ).toThrow();
  });

  it('rejects a future birth date', () => {
    expect(() =>
      ReplaceReservationOccupantsDto.schema.parse({
        occupants: [
          {
            firstName: 'Future',
            lastName: 'Guest',
            dateOfBirth: '2999-01-01',
          },
        ],
      }),
    ).toThrow('Date of birth cannot be in the future');
  });

  it('normalizes public reservation proof', () => {
    expect(
      LookupPublicOccupantsDto.schema.parse({
        bookingReference: ' muni-a1b2c3d4e5f60708 ',
      }),
    ).toEqual({
      bookingReference: 'MUNI-A1B2C3D4E5F60708',
    });
  });
});

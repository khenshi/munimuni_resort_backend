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
          email: 'MARIA@EXAMPLE.COM',
          phone: '+63 917 123 4567',
        },
      ],
    });

    expect(result.occupants[0]).toEqual({
      firstName: 'Maria',
      lastName: 'Santos',
      category: 'ADULT',
      email: 'maria@example.com',
      phone: '+639171234567',
    });
  });

  it('rejects a future birth date', () => {
    expect(() =>
      ReplaceReservationOccupantsDto.schema.parse({
        occupants: [
          {
            firstName: 'Future',
            lastName: 'Guest',
            category: 'MINOR',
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
        email: 'MARIA@EXAMPLE.COM',
      }),
    ).toEqual({
      bookingReference: 'MUNI-A1B2C3D4E5F60708',
      email: 'maria@example.com',
    });
  });
});

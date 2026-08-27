import { ReplaceReservationOccupantsDto } from './occupants.dto';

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
});

import {
  CreatePublicReservationDto,
  LookupPublicReservationDto,
} from './reservations.dto';

describe('Reservation DTOs', () => {
  it('normalizes public reservation contact details', () => {
    const result = CreatePublicReservationDto.schema.parse({
      packageId: 'a909eb13-c9a5-40b3-9d59-e6ef42c1ef38',
      startDate: '2026-09-05',
      guestCount: 4,
      firstName: ' Maria ',
      lastName: ' Santos ',
      email: 'MARIA@EXAMPLE.COM',
      phone: '+63 917 123 4567',
    });

    expect(result).toEqual(
      expect.objectContaining({
        firstName: 'Maria',
        lastName: 'Santos',
        email: 'maria@example.com',
      }),
    );
  });

  it('rejects an end date that is not after the start date', () => {
    expect(() =>
      CreatePublicReservationDto.schema.parse({
        packageId: 'a909eb13-c9a5-40b3-9d59-e6ef42c1ef38',
        startDate: '2026-09-05',
        endDate: '2026-09-05',
        guestCount: 4,
        firstName: 'Maria',
        lastName: 'Santos',
        email: 'maria@example.com',
        phone: '+63 917 123 4567',
      }),
    ).toThrow('End date must be after start date');
  });

  it('normalizes lookup credentials', () => {
    const result = LookupPublicReservationDto.schema.parse({
      bookingReference: ' muni-abcd1234ef567890 ',
      email: 'MARIA@EXAMPLE.COM',
    });

    expect(result).toEqual({
      bookingReference: 'MUNI-ABCD1234EF567890',
      email: 'maria@example.com',
    });
  });
});

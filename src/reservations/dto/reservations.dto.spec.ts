import {
  CreatePublicReservationDto,
  ListReservationsQueryDto,
  UpdateReservationStatusDto,
  LookupPublicReservationDto,
  PublicReservationResponseDto,
  ReplaceReservationAssignmentsDto,
} from './reservations.dto';
import { PUBLIC_RESERVATION_EXAMPLE } from '../reservations.examples';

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
        phone: '+639171234567',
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

  it('keeps public financial output limited to the payment summary', () => {
    const result = PublicReservationResponseDto.schema.parse({
      ...PUBLIC_RESERVATION_EXAMPLE,
      payments: [{ externalReference: 'PRIVATE-REFERENCE' }],
    });

    expect(result.paymentSummary).toEqual(
      PUBLIC_RESERVATION_EXAMPLE.paymentSummary,
    );
    expect(result).not.toHaveProperty('payments');
  });

  it('rejects assigning the same physical unit more than once', () => {
    const unitId = '7df3616b-17ce-453b-8754-405011f62f5e';

    expect(() =>
      ReplaceReservationAssignmentsDto.schema.parse({
        assignments: [
          {
            accommodationTypeId: 'ce56cc18-9272-490c-900a-c459db55fef5',
            unitIds: [unitId],
          },
          {
            accommodationTypeId: 'eef037f1-6a45-456d-9df3-7c097f7304ad',
            unitIds: [unitId],
          },
        ],
      }),
    ).toThrow('Each physical unit may be assigned only once');
  });
  it.each(['CHECKED_IN', 'CHECKED_OUT'])(
    'accepts lifecycle state %s for read/filter but not generic mutation',
    (status) => {
      expect(ListReservationsQueryDto.schema.parse({ status }).status).toBe(
        status,
      );
      expect(
        UpdateReservationStatusDto.schema.safeParse({ status }).success,
      ).toBe(false);
      const lifecycle = {
        checkedInAt: '2026-09-05T00:00:00.000Z',
        checkedOutAt:
          status === 'CHECKED_OUT' ? '2026-09-05T09:00:00.000Z' : null,
        checkedInByUserId: 'a397bdf8-32ec-4d98-a6a8-48d93564934c',
        checkedOutByUserId: null,
      };
      const response = PublicReservationResponseDto.schema.parse({
        ...PUBLIC_RESERVATION_EXAMPLE,
        status,
        lifecycle,
      });
      expect(response.lifecycle).toEqual({
        checkedInAt: lifecycle.checkedInAt,
        checkedOutAt: lifecycle.checkedOutAt,
      });
      expect(response.lifecycle).not.toHaveProperty('checkedInByUserId');
    },
  );
});

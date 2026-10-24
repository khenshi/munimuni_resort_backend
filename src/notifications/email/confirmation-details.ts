import type { Prisma } from '../../generated/prisma/client';
import type { EmailView } from './email-layout';
import { formatPeso } from './email-layout';
import {
  bookingFinancialSelect,
  calculatePaymentSummary,
  paymentSummaryPaymentsSelect,
} from '../../payments/payment-summary';

export const confirmationReservationSelect = {
  contactFirstName: true,
  contactLastName: true,
  packageName: true,
  packageType: true,
  startDate: true,
  endDate: true,
  accommodationRequirements: {
    orderBy: { accommodationTypeId: 'asc' },
    select: {
      accommodationTypeName: true,
      quantity: true,
      unitAssignments: {
        orderBy: { accommodationUnitId: 'asc' },
        select: { accommodationUnit: { select: { name: true, code: true } } },
      },
    },
  },
} satisfies Prisma.ReservationSelect;

export const confirmationVisitReservationSelect = {
  ...confirmationReservationSelect,
  guestCount: true,
  checkInTime: true,
  checkOutTime: true,
  totalAmount: true,
  payments: { select: paymentSummaryPaymentsSelect },
  ...bookingFinancialSelect,
} satisfies Prisma.ReservationSelect;

type ConfirmationVisit = Prisma.ReservationGetPayload<{
  select: typeof confirmationVisitReservationSelect;
}>;

function clockLabel(value?: string): string {
  if (!value || !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value)) return '';
  const [hour, minute] = value.split(':').map(Number);
  return `${hour % 12 || 12}:${String(minute).padStart(2, '0')} ${hour < 12 ? 'AM' : 'PM'}`;
}

export function confirmationVisitDetails(
  reservation: ConfirmationVisit,
): NonNullable<EmailView['details']> {
  const base = confirmationDetails(reservation, false);
  const accommodation = base.find((row) => row.label === 'Accommodation');
  const rows = base
    .filter(
      (row) =>
        row.label !== 'Accommodation' &&
        !(accommodation && row.label === 'Package'),
    )
    .map((row) => {
      if (row.label === 'Visit date') {
        const arrival = clockLabel(reservation.checkInTime);
        const departure = clockLabel(reservation.checkOutTime);
        const hours =
          arrival && departure
            ? `${arrival}–${departure}`
            : arrival
              ? `Arrival ${arrival}`
              : departure
                ? `Departure ${departure}`
                : '';
        return {
          label: row.label,
          value: `${row.value}${hours ? ` · ${hours}` : ''}`,
        };
      }
      const clock =
        row.label === 'Check-in date'
          ? clockLabel(reservation.checkInTime)
          : row.label === 'Check-out date'
            ? clockLabel(reservation.checkOutTime)
            : '';
      return {
        label: row.label,
        value: `${row.value}${clock ? ` · ${clock}` : ''}`,
      };
    });
  if (reservation.guestCount > 0)
    rows.push({ label: 'Guests', value: String(reservation.guestCount) });
  // Missing historical/fixture data must never become an invented zero balance.
  if (reservation.totalAmount && Array.isArray(reservation.payments)) {
    const summary = calculatePaymentSummary(reservation);
    rows.push(
      {
        label: 'Payment recorded',
        value: formatPeso(summary.paidAmount.toFixed(2)),
      },
      {
        label: 'Balance due',
        value: formatPeso(summary.balanceDue.toFixed(2)),
      },
    );
  }
  // Keep essential schedule/payment fields ahead of potentially lengthy room lists
  // in the stored snapshot; presentation groups the room details with the stay.
  if (accommodation) rows.push(accommodation);
  return rows;
}

type ConfirmationReservation = Prisma.ReservationGetPayload<{
  select: typeof confirmationReservationSelect;
}>;

function dateLabel(value?: Date): string {
  if (!value || !Number.isFinite(value.getTime())) return '';
  return new Intl.DateTimeFormat('en-PH', {
    timeZone: 'Asia/Manila',
    year: 'numeric',
    month: 'long',
    day: 'numeric',
  }).format(value);
}

export function confirmationDetails(
  reservation: ConfirmationReservation,
  includeAssignedUnits = true,
): NonNullable<EmailView['details']> {
  const accommodations = (reservation.accommodationRequirements ?? []).map(
    (requirement) => {
      const units = (
        includeAssignedUnits ? (requirement.unitAssignments ?? []) : []
      ).map(({ accommodationUnit: unit }) =>
        unit.name === unit.code ? unit.name : `${unit.name} (${unit.code})`,
      );
      return `${requirement.accommodationTypeName} × ${requirement.quantity}${units.length ? ` — ${units.join(', ')}` : ''}`;
    },
  );
  return [
    {
      label: 'Guest name',
      value: [reservation.contactFirstName, reservation.contactLastName]
        .filter(Boolean)
        .join(' '),
    },
    {
      label:
        reservation.packageType === 'DAY_TOUR' ? 'Visit date' : 'Check-in date',
      value: dateLabel(reservation.startDate),
    },
    ...(reservation.packageType === 'OVERNIGHT'
      ? [{ label: 'Check-out date', value: dateLabel(reservation.endDate) }]
      : []),
    { label: 'Package', value: reservation.packageName ?? '' },
    { label: 'Accommodation', value: accommodations.join('; ') },
  ].filter((row) => row.value.trim());
}

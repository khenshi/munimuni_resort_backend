export type BookingCutoffKind = 'AMENDMENT' | 'CANCELLATION';

export type BookingSubmissionEligibility = {
  canSubmit: boolean;
  reason: 'OPEN' | 'CUTOFF_PASSED';
  cutoffAt: string | null;
  serverNow: string;
};

export function scheduledCheckInAt(
  startDate: Date | string,
  checkInTime: string,
) {
  const date =
    typeof startDate === 'string'
      ? startDate
      : startDate.toISOString().slice(0, 10);
  return new Date(`${date}T${checkInTime}:00+08:00`);
}

export function bookingSubmissionEligibility(input: {
  kind: BookingCutoffKind;
  cutoffDays: number;
  currentCheckInAt: Date;
  proposedCheckInAt?: Date;
  now?: Date;
}): BookingSubmissionEligibility {
  const now = input.now ?? new Date();
  const checkInAt = input.proposedCheckInAt
    ? new Date(
        Math.min(
          input.currentCheckInAt.getTime(),
          input.proposedCheckInAt.getTime(),
        ),
      )
    : input.currentCheckInAt;
  const cutoffAt =
    input.cutoffDays > 0
      ? new Date(checkInAt.getTime() - input.cutoffDays * 86_400_000)
      : null;
  const canSubmit = cutoffAt === null || now.getTime() < cutoffAt.getTime();

  return {
    canSubmit,
    reason: canSubmit ? 'OPEN' : 'CUTOFF_PASSED',
    cutoffAt: cutoffAt?.toISOString() ?? null,
    serverNow: now.toISOString(),
  };
}

import {
  bookingSubmissionEligibility,
  scheduledCheckInAt,
} from './booking-cutoffs';

describe('booking submission cutoffs', () => {
  const checkInAt = scheduledCheckInAt('2030-01-10', '14:00');

  it('uses the saved Manila check-in time and opens the window before cutoff', () => {
    const result = bookingSubmissionEligibility({
      kind: 'AMENDMENT',
      cutoffDays: 3,
      currentCheckInAt: checkInAt,
      now: new Date('2030-01-07T05:59:59.999Z'),
    });

    expect(result).toEqual({
      canSubmit: true,
      reason: 'OPEN',
      cutoffAt: '2030-01-07T06:00:00.000Z',
      serverNow: '2030-01-07T05:59:59.999Z',
    });
  });

  it('closes the window at the exact cutoff', () => {
    expect(
      bookingSubmissionEligibility({
        kind: 'CANCELLATION',
        cutoffDays: 3,
        currentCheckInAt: checkInAt,
        now: new Date('2030-01-07T06:00:00.000Z'),
      }),
    ).toMatchObject({ canSubmit: false, reason: 'CUTOFF_PASSED' });
  });

  it('uses the earlier date for a date-changing amendment', () => {
    const result = bookingSubmissionEligibility({
      kind: 'AMENDMENT',
      cutoffDays: 1,
      currentCheckInAt: checkInAt,
      proposedCheckInAt: scheduledCheckInAt('2030-01-05', '14:00'),
      now: new Date('2030-01-04T06:00:00.000Z'),
    });

    expect(result.cutoffAt).toBe('2030-01-04T06:00:00.000Z');
    expect(result.canSubmit).toBe(false);
  });

  it('keeps the existing window open when the cutoff is disabled', () => {
    expect(
      bookingSubmissionEligibility({
        kind: 'AMENDMENT',
        cutoffDays: 0,
        currentCheckInAt: checkInAt,
        now: new Date('2030-01-09T00:00:00.000Z'),
      }),
    ).toEqual({
      canSubmit: true,
      reason: 'OPEN',
      cutoffAt: null,
      serverNow: '2030-01-09T00:00:00.000Z',
    });
  });
});

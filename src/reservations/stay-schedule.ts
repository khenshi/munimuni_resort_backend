import { z } from 'zod';

export const stayTimeSchema = z
  .string()
  .regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/, 'Use 24-hour HH:mm');
export const stayTimePolicySchema = z.object({
  checkInTime: stayTimeSchema,
  checkOutTime: stayTimeSchema,
});
export const stayScheduleSchema = stayTimePolicySchema.extend({
  timezone: z.literal('Asia/Manila'),
  scheduledCheckInAt: z.iso.datetime(),
  scheduledCheckOutAt: z.iso.datetime(),
});
export type StayTimePolicy = z.infer<typeof stayTimePolicySchema>;
type PackageKind = 'DAY_TOUR' | 'OVERNIGHT';

// Fixed rollout defaults for historical reservations and version 1 requests.
// Never consult mutable settings when reading or converting historical records.
export function legacyStayTimes(type: PackageKind): StayTimePolicy {
  return type === 'OVERNIGHT'
    ? { checkInTime: '14:00', checkOutTime: '12:00' }
    : { checkInTime: '08:00', checkOutTime: '17:00' };
}

export function toStaySchedule(
  type: PackageKind,
  startDate: string,
  endDate: string,
  times: StayTimePolicy,
) {
  return {
    ...times,
    timezone: 'Asia/Manila' as const,
    scheduledCheckInAt: new Date(
      `${startDate}T${times.checkInTime}:00+08:00`,
    ).toISOString(),
    scheduledCheckOutAt: new Date(
      `${type === 'DAY_TOUR' ? startDate : endDate}T${times.checkOutTime}:00+08:00`,
    ).toISOString(),
  };
}

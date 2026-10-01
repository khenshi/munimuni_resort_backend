import { BadRequestException } from '@nestjs/common';
import type { z } from 'zod';
import { attendanceSchema } from './dto/hris.dto';

export function dateOnly(value: Date): string {
  return value.toISOString().slice(0, 10);
}
export function manilaDate(value: Date): string {
  return dateOnly(new Date(value.getTime() + 8 * 3600000));
}
export function nextDate(value: string, days = 1): string {
  return dateOnly(new Date(Date.parse(value) + days * 86400000));
}
export function metrics(
  input: z.infer<typeof attendanceSchema>,
  startsAt: Date,
  endsAt: Date,
) {
  const start = input.actualStart ? new Date(input.actualStart) : null;
  const end = input.actualEnd ? new Date(input.actualEnd) : null;
  if (start && end && end.getTime() - start.getTime() > 48 * 3600000)
    throw new BadRequestException('Attendance duration cannot exceed 48 hours');
  return {
    outcome: input.outcome,
    actualStart: start,
    actualEnd: end,
    breakMinutes: input.breakMinutes,
    workedMinutes:
      input.outcome === 'PRESENT' && start && end
        ? Math.max(
            0,
            Math.floor((end.getTime() - start.getTime()) / 60000) -
              input.breakMinutes,
          )
        : 0,
    lateMinutes:
      input.outcome === 'PRESENT' && start
        ? Math.max(
            0,
            Math.floor((start.getTime() - startsAt.getTime()) / 60000),
          )
        : 0,
    undertimeMinutes:
      input.outcome === 'PRESENT' && end
        ? Math.max(0, Math.floor((endsAt.getTime() - end.getTime()) / 60000))
        : 0,
  };
}

import { BadRequestException } from '@nestjs/common';
import {
  attendanceSchema,
  AttendanceDto,
  LeaveDto,
  RangeQueryDto,
  ReviewDto,
  templateSchema,
} from './dto/hris.dto';
import { metrics, manilaDate, nextDate } from './hris.rules';

describe('HRIS time and validation rules', () => {
  const start = new Date('2026-09-28T14:00:00Z');
  const end = new Date('2026-09-28T22:00:00Z');
  it('calculates overnight net work, lateness and undertime without pay', () => {
    expect(
      metrics(
        {
          outcome: 'PRESENT',
          actualStart: '2026-09-28T14:15:00Z',
          actualEnd: '2026-09-28T21:30:00Z',
          breakMinutes: 30,
        },
        start,
        end,
      ),
    ).toEqual(
      expect.objectContaining({
        workedMinutes: 405,
        lateMinutes: 15,
        undertimeMinutes: 30,
      }),
    );
  });
  it('attributes an overnight start to Manila and crosses month boundaries', () => {
    expect(manilaDate(new Date('2026-09-30T18:00:00Z'))).toBe('2026-10-01');
    expect(nextDate('2026-09-30')).toBe('2026-10-01');
  });
  it('keeps incomplete attendance at zero net work', () => {
    expect(
      metrics(
        {
          outcome: 'PRESENT',
          actualStart: start.toISOString(),
          actualEnd: null,
          breakMinutes: 0,
        },
        start,
        end,
      ).workedMinutes,
    ).toBe(0);
  });
  it.each([
    {
      outcome: 'ABSENT',
      actualStart: start.toISOString(),
      actualEnd: null,
      breakMinutes: 0,
    },
    {
      outcome: 'PRESENT',
      actualStart: start.toISOString(),
      actualEnd: end.toISOString(),
      breakMinutes: 481,
    },
    {
      outcome: 'PRESENT',
      actualStart: end.toISOString(),
      actualEnd: start.toISOString(),
      breakMinutes: 0,
    },
    {
      outcome: 'PRESENT',
      actualStart: null,
      actualEnd: null,
      breakMinutes: 30,
    },
  ])('rejects inconsistent attendance %j', (input) => {
    expect(attendanceSchema.safeParse(input).success).toBe(false);
  });
  it('rejects implausible attendance lasting more than 48 hours', () => {
    expect(() =>
      metrics(
        {
          outcome: 'PRESENT',
          actualStart: '2026-09-25T00:00:00Z',
          actualEnd: end.toISOString(),
          breakMinutes: 0,
        },
        start,
        end,
      ),
    ).toThrow(BadRequestException);
  });
  it('requires correct template overnight semantics', () => {
    expect(
      templateSchema.safeParse({
        name: 'Night',
        startTime: '22:00',
        endTime: '06:00',
        overnight: true,
      }).success,
    ).toBe(true);
    expect(
      templateSchema.safeParse({
        name: 'Night',
        startTime: '22:00',
        endTime: '06:00',
        overnight: false,
      }).success,
    ).toBe(false);
  });
  it('limits read ranges and rejects reversed leave dates', () => {
    expect(
      RangeQueryDto.schema.safeParse({ from: '2026-01-01', to: '2026-12-31' })
        .success,
    ).toBe(false);
    expect(
      LeaveDto.schema.safeParse({
        from: '2026-10-02',
        to: '2026-10-01',
        reason: 'Personal',
      }).success,
    ).toBe(false);
  });
  it('accepts reasonless attendance and approvals but requires rejection reasons', () => {
    expect(
      AttendanceDto.schema.safeParse({
        outcome: 'ABSENT',
        actualStart: null,
        actualEnd: null,
        breakMinutes: 0,
      }).success,
    ).toBe(true);
    expect(ReviewDto.schema.safeParse({ decision: 'APPROVED' }).success).toBe(
      true,
    );
    expect(ReviewDto.schema.safeParse({ decision: 'REJECTED' }).success).toBe(
      false,
    );
  });
});

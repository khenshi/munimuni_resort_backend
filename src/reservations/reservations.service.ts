import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  AccommodationUnitStatus,
  PackageStatus,
  PackageType,
  ReservationStatus,
} from '../generated/prisma/enums';
import { PrismaService } from '../prisma/prisma.service';
import {
  CheckPackageAvailabilityQueryDto,
  PackageAvailabilityResponseDto,
} from './dto/reservations.dto';

const DAY_TOUR_DAILY_CAPACITY = 100;
const BLOCKING_STATUSES = [
  ReservationStatus.PENDING,
  ReservationStatus.CONFIRMED,
];

@Injectable()
export class ReservationsService {
  constructor(private readonly prisma: PrismaService) {}

  async checkPackageAvailability(
    slug: string,
    query: CheckPackageAvailabilityQueryDto,
  ): Promise<PackageAvailabilityResponseDto> {
    const packageRecord = await this.prisma.package.findFirst({
      where: { slug, status: PackageStatus.ACTIVE },
      select: {
        id: true,
        slug: true,
        type: true,
        maxGuests: true,
        requirements: {
          select: {
            quantity: true,
            accommodationType: {
              select: {
                id: true,
                name: true,
                _count: {
                  select: {
                    units: {
                      where: { status: AccommodationUnitStatus.ACTIVE },
                    },
                  },
                },
              },
            },
          },
        },
      },
    });
    if (!packageRecord) throw new NotFoundException('Package not found');

    const startDate = this.toDatabaseDate(query.startDate);
    if (packageRecord.type === PackageType.DAY_TOUR) {
      if (query.endDate) {
        throw new BadRequestException('Day tours use one service date');
      }
      return this.checkDayTourAvailability(
        packageRecord,
        startDate,
        query.guestCount,
      );
    }

    if (!query.endDate) {
      throw new BadRequestException('Overnight packages require an end date');
    }
    return this.checkOvernightAvailability(
      packageRecord,
      startDate,
      this.toDatabaseDate(query.endDate),
      query.guestCount,
    );
  }

  private async checkDayTourAvailability(
    packageRecord: { id: string; slug: string; type: PackageType },
    startDate: Date,
    guestCount: number,
  ): Promise<PackageAvailabilityResponseDto> {
    const totals = await this.prisma.reservation.aggregate({
      where: {
        packageType: PackageType.DAY_TOUR,
        startDate,
        status: { in: BLOCKING_STATUSES },
      },
      _sum: { guestCount: true },
    });
    const reserved = totals._sum.guestCount ?? 0;
    const remaining = Math.max(DAY_TOUR_DAILY_CAPACITY - reserved, 0);
    const available = guestCount <= remaining;

    return {
      package: packageRecord,
      startDate: this.toDateString(startDate),
      endDate: this.toDateString(this.addDays(startDate, 1)),
      requestedGuests: guestCount,
      available,
      unavailableReasons: available ? [] : ['DAY_TOUR_CAPACITY_EXCEEDED'],
      dayTourCapacity: {
        limit: DAY_TOUR_DAILY_CAPACITY,
        reserved,
        remaining,
      },
      accommodationCapacity: [],
    };
  }

  private async checkOvernightAvailability(
    packageRecord: {
      id: string;
      slug: string;
      type: PackageType;
      maxGuests: number | null;
      requirements: Array<{
        quantity: number;
        accommodationType: {
          id: string;
          name: string;
          _count: { units: number };
        };
      }>;
    },
    startDate: Date,
    endDate: Date,
    guestCount: number,
  ): Promise<PackageAvailabilityResponseDto> {
    const requirementTotals =
      await this.prisma.reservationAccommodationRequirement.groupBy({
        by: ['accommodationTypeId'],
        where: {
          accommodationTypeId: {
            in: packageRecord.requirements.map(
              ({ accommodationType }) => accommodationType.id,
            ),
          },
          reservation: {
            status: { in: BLOCKING_STATUSES },
            startDate: { lt: endDate },
            endDate: { gt: startDate },
          },
        },
        _sum: { quantity: true },
      });

    const accommodationCapacity = packageRecord.requirements.map(
      ({ accommodationType, quantity }) => {
        const reservedUnits =
          requirementTotals.find(
            ({ accommodationTypeId }) =>
              accommodationTypeId === accommodationType.id,
          )?._sum.quantity ?? 0;
        return {
          accommodationTypeId: accommodationType.id,
          accommodationTypeName: accommodationType.name,
          requiredUnits: quantity,
          activeUnits: accommodationType._count.units,
          reservedUnits,
          availableUnits: Math.max(
            accommodationType._count.units - reservedUnits,
            0,
          ),
        };
      },
    );
    const unavailableReasons: Array<
      'GUEST_LIMIT_EXCEEDED' | 'ACCOMMODATION_UNAVAILABLE'
    > = [];
    if (
      packageRecord.maxGuests === null ||
      guestCount > packageRecord.maxGuests
    ) {
      unavailableReasons.push('GUEST_LIMIT_EXCEEDED');
    }
    if (
      accommodationCapacity.some(
        ({ requiredUnits, availableUnits }) => availableUnits < requiredUnits,
      )
    ) {
      unavailableReasons.push('ACCOMMODATION_UNAVAILABLE');
    }

    return {
      package: {
        id: packageRecord.id,
        slug: packageRecord.slug,
        type: packageRecord.type,
      },
      startDate: this.toDateString(startDate),
      endDate: this.toDateString(endDate),
      requestedGuests: guestCount,
      available: unavailableReasons.length === 0,
      unavailableReasons,
      dayTourCapacity: null,
      accommodationCapacity,
    };
  }

  private toDatabaseDate(value: string): Date {
    return new Date(`${value}T00:00:00.000Z`);
  }

  private addDays(value: Date, days: number): Date {
    const result = new Date(value);
    result.setUTCDate(result.getUTCDate() + days);
    return result;
  }

  private toDateString(value: Date): string {
    return value.toISOString().slice(0, 10);
  }
}

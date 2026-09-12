import { argon2id, hash } from 'argon2';
import { createHash } from 'node:crypto';
import {
  AccommodationTypeStatus,
  AccommodationUnitStatus,
  EquipmentAssetCondition,
  EquipmentAssetStatus,
  EquipmentPricingMode,
  EquipmentTrackingMode,
  EquipmentTypeStatus,
  PackagePricingMode,
  PackageStatus,
  PackageType,
  PaymentMethod,
  PaymentSubmissionStatus,
  Prisma,
  PrismaClient,
  ReservationOccupantCategory,
  ReservationStatus,
} from '../src/generated/prisma/client';

export const DEMO_PASSWORD = 'MuniMuni-Test-2026!';

const image = (key: string, position = 0) => ({
  providerAssetId: `demo-${key}`,
  publicId: `munimuni/demo/${key}`,
  secureUrl: `https://res.cloudinary.com/demo/image/upload/${key}.jpg`,
  format: 'jpg',
  mimeType: 'image/jpeg',
  width: 1600,
  height: 1000,
  sizeBytes: 250_000,
  altText: `${key.replaceAll('-', ' ')} demo image`,
  position,
  isCover: position === 0,
});

export async function seedDemoData(prisma: PrismaClient): Promise<void> {
  const existingDemoAccount = await prisma.user.findUnique({
    where: { email: 'superadmin@test.munimuni.local' },
    select: { id: true },
  });
  if (existingDemoAccount) return;

  const passwordHash = await hash(DEMO_PASSWORD, { type: argon2id });
  const roleRecords = await prisma.role.findMany({
    select: { id: true, key: true },
  });
  const roleId = (key: string) => {
    const role = roleRecords.find((record) => record.key === key);
    if (!role) throw new Error(`Demo seed role is missing: ${key}`);
    return role.id;
  };

  const staff = await Promise.all(
    [
      ['superadmin@test.munimuni.local', 'Demo', 'Superadmin', 'SUPERADMIN'],
      ['admin@test.munimuni.local', 'Demo', 'Admin', 'ADMIN'],
      ['manager@test.munimuni.local', 'Demo', 'Manager', 'MANAGER'],
      ['frontdesk@test.munimuni.local', 'Demo', 'Front Desk', 'FRONT_DESK'],
    ].map(([email, firstName, lastName, role]) =>
      prisma.user.create({
        data: {
          email,
          passwordHash,
          firstName,
          lastName,
          roleId: roleId(role),
          mustChangePassword: false,
        },
      }),
    ),
  );
  const [superadmin, admin, manager, frontDesk] = staff;

  await prisma.authSession.create({
    data: {
      userId: admin.id,
      refreshTokenHash: createHash('sha256')
        .update('expired-demo-refresh-token')
        .digest('hex'),
      userAgent: 'Demo expired session',
      ipAddress: '127.0.0.1',
      expiresAt: new Date('2026-01-01T00:00:00.000Z'),
      revokedAt: new Date('2026-01-01T00:00:00.000Z'),
    },
  });

  const amenities = await Promise.all(
    [
      ['Swimming Pool', 'Access to the main resort swimming pool'],
      ['Air Conditioning', 'Air-conditioned accommodation'],
      ['Private Bathroom', 'Private bathroom and shower'],
      ['Grill Area', 'Dedicated outdoor grilling area'],
    ].map(([name, description]) =>
      prisma.amenity.create({ data: { name, description } }),
    ),
  );

  const cottage = await prisma.accommodationType.create({
    data: {
      name: 'Poolside Cottage',
      description: 'Open-air cottage intended for day use',
      maxGuests: 10,
      status: AccommodationTypeStatus.ACTIVE,
      amenities: {
        create: [amenities[0], amenities[3]].map(({ id }) => ({
          amenityId: id,
        })),
      },
      images: { create: image('poolside-cottage') },
      units: {
        create: [1, 2, 3].map((number) => ({
          code: `COTTAGE-${String(number).padStart(2, '0')}`,
          name: `Poolside Cottage ${number}`,
          status: AccommodationUnitStatus.ACTIVE,
        })),
      },
    },
    include: { units: true },
  });
  const room = await prisma.accommodationType.create({
    data: {
      name: 'Family Room',
      description: 'Air-conditioned overnight room for four guests',
      maxGuests: 4,
      status: AccommodationTypeStatus.ACTIVE,
      amenities: {
        create: [amenities[0], amenities[1], amenities[2]].map(({ id }) => ({
          amenityId: id,
        })),
      },
      images: { create: image('family-room') },
      units: {
        create: [1, 2, 3, 4].map((number) => ({
          code: `ROOM-${String(number).padStart(2, '0')}`,
          name: `Family Room ${number}`,
          status:
            number === 4
              ? AccommodationUnitStatus.MAINTENANCE
              : AccommodationUnitStatus.ACTIVE,
        })),
      },
    },
    include: { units: true },
  });

  const basicDayTour = await prisma.package.create({
    data: {
      name: 'Basic Day Tour',
      slug: 'basic-day-tour',
      shortDescription: 'Entrance-only day access',
      type: PackageType.DAY_TOUR,
      pricingMode: PackagePricingMode.PER_PERSON,
      weekdayPricePerGuest: new Prisma.Decimal('250.00'),
      weekendPricePerGuest: new Prisma.Decimal('300.00'),
      status: PackageStatus.ACTIVE,
      inclusions: { create: [{ text: 'Swimming pool access', position: 0 }] },
      images: { create: image('basic-day-tour') },
    },
  });
  const cottageDayTour = await prisma.package.create({
    data: {
      name: 'Family Cottage Day Tour',
      slug: 'family-cottage-day-tour',
      shortDescription: 'Day access with one poolside cottage',
      type: PackageType.DAY_TOUR,
      pricingMode: PackagePricingMode.FIXED,
      basePrice: new Prisma.Decimal('3500.00'),
      includedGuests: 10,
      status: PackageStatus.ACTIVE,
      requirements: {
        create: [{ accommodationTypeId: cottage.id, quantity: 1 }],
      },
      inclusions: {
        create: [
          { text: 'Use of one poolside cottage', position: 0 },
          { text: 'Swimming pool access', position: 1 },
        ],
      },
      images: { create: image('family-cottage-day-tour') },
    },
  });
  const overnight = await prisma.package.create({
    data: {
      name: 'Family Overnight Escape',
      slug: 'family-overnight-escape',
      shortDescription: 'Two family rooms for an overnight group',
      type: PackageType.OVERNIGHT,
      pricingMode: PackagePricingMode.FIXED,
      basePrice: new Prisma.Decimal('12500.00'),
      maxGuests: 8,
      status: PackageStatus.ACTIVE,
      requirements: {
        create: [{ accommodationTypeId: room.id, quantity: 2 }],
      },
      inclusions: {
        create: [
          { text: 'Two family rooms', position: 0 },
          { text: 'Swimming pool access', position: 1 },
        ],
      },
      images: { create: image('family-overnight-escape') },
    },
  });
  await prisma.package.create({
    data: {
      name: 'Draft Team Retreat',
      slug: 'draft-team-retreat',
      type: PackageType.OVERNIGHT,
      pricingMode: PackagePricingMode.FIXED,
      basePrice: new Prisma.Decimal('18000.00'),
      maxGuests: 8,
      status: PackageStatus.DRAFT,
      requirements: {
        create: [{ accommodationTypeId: room.id, quantity: 2 }],
      },
    },
  });

  const waterSports = await prisma.equipmentCategory.create({
    data: { name: 'Water Sports', description: 'Water activity equipment' },
  });
  const safetyGear = await prisma.equipmentCategory.create({
    data: { name: 'Safety Gear', description: 'Shared guest safety equipment' },
  });
  await prisma.equipmentType.create({
    data: {
      categoryId: waterSports.id,
      name: 'Single Kayak',
      description: 'One-person recreational kayak',
      trackingMode: EquipmentTrackingMode.INDIVIDUAL,
      capacity: 1,
      isRentable: true,
      rentalPrice: new Prisma.Decimal('350.00'),
      pricingMode: EquipmentPricingMode.PER_HOUR,
      status: EquipmentTypeStatus.ACTIVE,
      images: { create: image('single-kayak') },
      assets: {
        create: [
          { code: 'KAYAK-001', condition: EquipmentAssetCondition.GOOD },
          {
            code: 'KAYAK-002',
            condition: EquipmentAssetCondition.FAIR,
            status: EquipmentAssetStatus.MAINTENANCE,
          },
        ],
      },
    },
  });
  await prisma.equipmentType.create({
    data: {
      categoryId: safetyGear.id,
      name: 'Adult Life Vest',
      trackingMode: EquipmentTrackingMode.QUANTITY,
      isRentable: false,
      totalQuantity: 30,
      unavailableQuantity: 4,
      status: EquipmentTypeStatus.ACTIVE,
      images: { create: image('adult-life-vest') },
    },
  });

  const guests = await Promise.all(
    [
      ['Maria', 'Santos', 'maria.santos@example.com', '+639171111111'],
      ['Jose', 'Reyes', 'jose.reyes@example.com', '+639172222222'],
      ['Ana', 'Cruz', 'ana.cruz@example.com', '+639173333333'],
    ].map(([firstName, lastName, email, phone]) =>
      prisma.guestProfile.create({
        data: { firstName, lastName, email, phone, address: 'Quezon Province' },
      }),
    ),
  );
  const [maria, jose, ana] = guests;

  const pendingBasic = await prisma.reservation.create({
    data: reservationData({
      reference: 'MUNI-1000000000000001',
      guest: maria,
      packageRecord: basicDayTour,
      startDate: '2026-09-20',
      endDate: '2026-09-21',
      guestCount: 4,
      entrancePrice: '300.00',
      chargedGuests: 4,
      packageSubtotal: '0.00',
      entranceSubtotal: '1200.00',
      total: '1200.00',
      deposit: '600.00',
      inclusions: ['Swimming pool access'],
    }),
  });
  const pendingCottage = await prisma.reservation.create({
    data: reservationData({
      reference: 'MUNI-1000000000000002',
      guest: jose,
      packageRecord: cottageDayTour,
      startDate: '2026-09-21',
      endDate: '2026-09-22',
      guestCount: 12,
      basePrice: '3500.00',
      entrancePrice: '300.00',
      includedGuests: 10,
      chargedGuests: 2,
      packageSubtotal: '3500.00',
      entranceSubtotal: '600.00',
      total: '4100.00',
      deposit: '2050.00',
      inclusions: ['Use of one poolside cottage', 'Swimming pool access'],
      requirement: { type: cottage, quantity: 1 },
    }),
  });
  const confirmedOvernight = await prisma.reservation.create({
    data: reservationData({
      reference: 'MUNI-1000000000000003',
      guest: ana,
      packageRecord: overnight,
      startDate: '2026-09-24',
      endDate: '2026-09-25',
      guestCount: 6,
      basePrice: '12500.00',
      packageSubtotal: '12500.00',
      entranceSubtotal: '0.00',
      total: '12500.00',
      deposit: '6250.00',
      status: ReservationStatus.CONFIRMED,
      inclusions: ['Two family rooms', 'Swimming pool access'],
      requirement: { type: room, quantity: 2 },
      occupants: true,
    }),
    include: { accommodationRequirements: true },
  });
  await prisma.reservationUnitAssignment.createMany({
    data: confirmedOvernight.accommodationRequirements.flatMap((requirement) =>
      room.units.slice(0, 2).map((unit) => ({
        reservationRequirementId: requirement.id,
        accommodationUnitId: unit.id,
        startDate: new Date('2026-09-24T00:00:00.000Z'),
        endDate: new Date('2026-09-25T00:00:00.000Z'),
      })),
    ),
  });

  const verifiedPayment = await prisma.payment.create({
    data: {
      reference: 'PAY-DEMO-0001',
      reservationId: confirmedOvernight.id,
      amount: new Prisma.Decimal('6250.00'),
      method: PaymentMethod.E_WALLET,
      externalReference: 'GCASH-DEMO-0001',
      receivedAt: new Date('2026-09-10T09:00:00.000Z'),
      recordedByUserId: frontDesk.id,
    },
  });
  await prisma.paymentRefund.create({
    data: {
      reference: 'REF-DEMO-0001',
      paymentId: verifiedPayment.id,
      amount: new Prisma.Decimal('500.00'),
      method: PaymentMethod.CASH,
      reason: 'Demo partial refund',
      refundedAt: new Date('2026-09-11T09:00:00.000Z'),
      recordedByUserId: manager.id,
    },
  });
  await prisma.paymentSubmission.createMany({
    data: [
      proofSubmission(
        pendingBasic.id,
        'pending',
        PaymentSubmissionStatus.PENDING,
      ),
      {
        ...proofSubmission(
          pendingCottage.id,
          'rejected',
          PaymentSubmissionStatus.REJECTED,
        ),
        reviewedAt: new Date('2026-09-12T10:00:00.000Z'),
        reviewedByUserId: admin.id,
        rejectionReason: 'Amount does not match the submitted receipt',
      },
    ],
  });

  await prisma.auditLog.createMany({
    data: [
      {
        actorUserId: superadmin.id,
        action: 'DEMO_DATA_SEEDED',
        targetType: 'SYSTEM',
        details: { purpose: 'Frontend and API testing' },
      },
      {
        actorUserId: admin.id,
        action: 'RESORT_SETTINGS_UPDATED',
        targetType: 'RESORT_SETTINGS',
        targetId: null,
        details: { dayTourDailyCapacity: 100 },
      },
    ],
  });
}

type DemoGuest = {
  id: string;
  firstName: string;
  lastName: string;
  email: string;
  phone: string;
};
type DemoPackage = {
  id: string;
  name: string;
  type: PackageType;
  pricingMode: PackagePricingMode;
};

function reservationData(input: {
  reference: string;
  guest: DemoGuest;
  packageRecord: DemoPackage;
  startDate: string;
  endDate: string;
  guestCount: number;
  basePrice?: string;
  entrancePrice?: string;
  includedGuests?: number;
  chargedGuests?: number;
  packageSubtotal: string;
  entranceSubtotal: string;
  total: string;
  deposit: string;
  status?: ReservationStatus;
  inclusions: string[];
  requirement?: {
    type: { id: string; name: string; maxGuests: number };
    quantity: number;
  };
  occupants?: boolean;
}): Prisma.ReservationCreateInput {
  return {
    bookingReference: input.reference,
    guestProfile: { connect: { id: input.guest.id } },
    package: { connect: { id: input.packageRecord.id } },
    packageName: input.packageRecord.name,
    packageType: input.packageRecord.type,
    pricingMode: input.packageRecord.pricingMode,
    startDate: new Date(`${input.startDate}T00:00:00.000Z`),
    endDate: new Date(`${input.endDate}T00:00:00.000Z`),
    guestCount: input.guestCount,
    contactFirstName: input.guest.firstName,
    contactLastName: input.guest.lastName,
    contactEmail: input.guest.email,
    contactPhone: input.guest.phone,
    packageBasePrice: input.basePrice
      ? new Prisma.Decimal(input.basePrice)
      : null,
    entrancePricePerGuest: input.entrancePrice
      ? new Prisma.Decimal(input.entrancePrice)
      : null,
    includedGuests: input.includedGuests ?? null,
    chargedEntranceGuestCount: input.chargedGuests ?? 0,
    packageSubtotal: new Prisma.Decimal(input.packageSubtotal),
    entranceSubtotal: new Prisma.Decimal(input.entranceSubtotal),
    totalAmount: new Prisma.Decimal(input.total),
    checkInTime:
      input.packageRecord.type === PackageType.OVERNIGHT ? '14:00' : '08:00',
    checkOutTime:
      input.packageRecord.type === PackageType.OVERNIGHT ? '12:00' : '17:00',
    depositPercentage: 50,
    requiredDepositAmount: new Prisma.Decimal(input.deposit),
    paymentDeadline: new Date('2026-09-15T12:00:00.000Z'),
    confirmedAt:
      input.status === ReservationStatus.CONFIRMED
        ? new Date('2026-09-10T09:00:00.000Z')
        : null,
    status: input.status ?? ReservationStatus.PENDING,
    inclusions: {
      create: input.inclusions.map((text, position) => ({ text, position })),
    },
    accommodationRequirements: input.requirement
      ? {
          create: [
            {
              accommodationTypeId: input.requirement.type.id,
              accommodationTypeName: input.requirement.type.name,
              maxGuestsPerUnit: input.requirement.type.maxGuests,
              quantity: input.requirement.quantity,
            },
          ],
        }
      : undefined,
    occupants: input.occupants
      ? {
          create: [
            {
              firstName: input.guest.firstName,
              lastName: input.guest.lastName,
              category: ReservationOccupantCategory.ADULT,
              email: input.guest.email,
              phone: input.guest.phone,
              position: 0,
            },
            {
              firstName: 'Sample',
              lastName: 'Guest',
              category: ReservationOccupantCategory.ADULT,
              position: 1,
            },
          ],
        }
      : undefined,
  };
}

function proofSubmission(
  reservationId: string,
  key: string,
  status: PaymentSubmissionStatus,
) {
  return {
    reservationId,
    amount: new Prisma.Decimal('600.00'),
    method: PaymentMethod.E_WALLET,
    externalReference: `DEMO-${key.toUpperCase()}`,
    proofProviderAssetId: `demo-proof-${key}`,
    proofPublicId: `munimuni/demo/proof-${key}`,
    proofFormat: 'jpg',
    proofMimeType: 'image/jpeg',
    proofWidth: 1080,
    proofHeight: 1920,
    proofSizeBytes: 180_000,
    status,
  };
}

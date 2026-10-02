import { argon2id, hash } from 'argon2';
import { createHash, randomUUID } from 'node:crypto';
import {
  AccommodationTypeStatus,
  AccommodationUnitStatus,
  BookingExtraEffect,
  BookingExtraPricingMode,
  BookingExtraStatus,
  BookingPaymentRequestConflict,
  BookingPaymentRequestStatus,
  EquipmentAssetCondition,
  EquipmentAssetStatus,
  EquipmentPricingMode,
  EquipmentRentalChargeKind,
  EquipmentRentalStatus,
  EquipmentTrackingMode,
  EquipmentTypeStatus,
  PackagePricingMode,
  PackageStatus,
  PackageType,
  PaymentMethod,
  PaymentSubmissionStatus,
  Prisma,
  ReservationOccupantCategory,
  ReservationStatus,
  UserStatus,
} from '../src/generated/prisma/client';

export const DEMO_PASSWORD = 'MuniMuni-Test-2026!';

const DAY_MS = 24 * 60 * 60 * 1000;
const MONEY_ZERO = new Prisma.Decimal('0.00');

type ImageSource = {
  url: string;
  format: 'jpg' | 'png' | 'webp';
  width: number;
  height: number;
  sizeBytes: number;
};

// These are the public gallery URLs that existed immediately before the
// 2026-09-20 development reset. Only their public delivery URLs are reused.
// Seed-safe provider IDs prevent deleting the original Cloudinary assets when a
// demo gallery row is removed through the API.
const IMAGE = {
  basicDayTour: {
    url: 'https://res.cloudinary.com/zjydvevn/image/upload/v1788184580/munimuni/production/packages/9848f995-c9c8-41b2-b89a-1a54d785fc59/c85ea902-e9a1-4fce-ad63-10913e1ba261.jpg',
    format: 'jpg',
    width: 612,
    height: 408,
    sizeBytes: 38_679,
  },
  cottageDayTour: {
    url: 'https://res.cloudinary.com/zjydvevn/image/upload/v1788184632/munimuni/production/packages/01359b01-17c1-4915-b745-3d16cd4aa2d0/3e5b98bc-5bc6-4e27-830c-12328ff6c1ec.jpg',
    format: 'jpg',
    width: 835,
    height: 525,
    sizeBytes: 72_833,
  },
  overnight: {
    url: 'https://res.cloudinary.com/zjydvevn/image/upload/v1788184029/munimuni/production/packages/94c6cd2f-4016-42f0-80d4-6eeb88709c99/1664e943-d270-4e9a-85ac-a4e6ff12c959.jpg',
    format: 'jpg',
    width: 739,
    height: 415,
    sizeBytes: 68_131,
  },
  coupleDayTour: {
    url: 'https://res.cloudinary.com/zjydvevn/image/upload/v1788184842/munimuni/production/packages/0ef8c3cd-811a-49f0-aabb-ea66120ea386/8247e79d-f60a-47a6-92bd-a453375d2b21.jpg',
    format: 'jpg',
    width: 612,
    height: 360,
    sizeBytes: 27_853,
  },
  presidentialCover: {
    url: 'https://res.cloudinary.com/zjydvevn/image/upload/v1788183245/munimuni/production/packages/2ea41416-46b9-4dcd-adf2-c6d8412fc825/caeb724f-04ec-4073-9579-276958808130.jpg',
    format: 'jpg',
    width: 2160,
    height: 1440,
    sizeBytes: 314_327,
  },
  presidentialGallery: {
    url: 'https://res.cloudinary.com/zjydvevn/image/upload/v1788685108/munimuni/production/packages/2ea41416-46b9-4dcd-adf2-c6d8412fc825/a987ae28-1069-4e8a-aece-f6101d51d292.png',
    format: 'png',
    width: 1920,
    height: 1080,
    sizeBytes: 1_886_037,
  },
  poolsideCottage: {
    url: 'https://res.cloudinary.com/zjydvevn/image/upload/v1788183840/munimuni/production/accommodation-types/ec0b8220-4d08-4d0c-9117-b1a433cdd037/721a873e-a91f-4e6c-a2ac-297856dad486.jpg',
    format: 'jpg',
    width: 1024,
    height: 683,
    sizeBytes: 142_507,
  },
  familyRoomCover: {
    url: 'https://res.cloudinary.com/zjydvevn/image/upload/v1788183655/munimuni/production/accommodation-types/87d2206f-fe29-4534-9411-2f36c9be9c3d/889158aa-13e3-4b55-8d4b-5a516711a44e.jpg',
    format: 'jpg',
    width: 844,
    height: 363,
    sizeBytes: 63_517,
  },
  familyRoomGallery: {
    url: 'https://res.cloudinary.com/zjydvevn/image/upload/v1788746698/munimuni/production/accommodation-types/87d2206f-fe29-4534-9411-2f36c9be9c3d/f0152f1d-9360-43c2-93fa-08221afa8e23.jpg',
    format: 'jpg',
    width: 3024,
    height: 4032,
    sizeBytes: 948_962,
  },
  lifeVest: {
    url: 'https://res.cloudinary.com/zjydvevn/image/upload/v1788113399/munimuni/production/equipment-types/ae76c25c-e184-4e9a-85b0-72cb7a607fa2/42b6e96b-72f1-4321-b24e-89b96beddd0f.webp',
    format: 'webp',
    width: 1024,
    height: 819,
    sizeBytes: 29_566,
  },
} satisfies Record<string, ImageSource>;

function image(
  key: string,
  source: ImageSource,
  position = 0,
  isCover = position === 0,
) {
  return {
    providerAssetId: `demo-reused-${key}-${position}`,
    publicId: `munimuni/demo-reused/${key}-${position}`,
    secureUrl: source.url,
    format: source.format,
    mimeType: `image/${source.format === 'jpg' ? 'jpeg' : source.format}`,
    width: source.width,
    height: source.height,
    sizeBytes: source.sizeBytes,
    altText: `${key.replaceAll('-', ' ')} demo image`,
    position,
    isCover,
  };
}

export async function seedDemoData(
  prisma: Prisma.TransactionClient,
): Promise<void> {
  const existingDemoAccount = await prisma.user.findUnique({
    where: { email: 'superadmin@test.munimuni.local' },
    select: { id: true },
  });
  if (existingDemoAccount) {
    const housekeepingRole = await prisma.role.findUniqueOrThrow({
      where: { key: 'HOUSEKEEPING' },
    });
    await prisma.user.upsert({
      where: { email: 'housekeeping@test.munimuni.local' },
      update: {},
      create: {
        email: 'housekeeping@test.munimuni.local',
        passwordHash: await hash(DEMO_PASSWORD, { type: argon2id }),
        firstName: 'Demo',
        lastName: 'Housekeeping',
        roleId: housekeepingRole.id,
        mustChangePassword: false,
      },
    });
    return;
  }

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
      [
        'housekeeping@test.munimuni.local',
        'Demo',
        'Housekeeping',
        'HOUSEKEEPING',
      ],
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

  await prisma.user.create({
    data: {
      email: 'suspended@test.munimuni.local',
      passwordHash,
      firstName: 'Suspended',
      lastName: 'Staff',
      roleId: roleId('FRONT_DESK'),
      status: UserStatus.SUSPENDED,
      mustChangePassword: false,
    },
  });

  await prisma.authSession.create({
    data: {
      userId: admin.id,
      refreshTokenHash: createHash('sha256')
        .update('expired-demo-refresh-token')
        .digest('hex'),
      userAgent: 'Demo expired session',
      ipAddress: '127.0.0.1',
      expiresAt: instant(-30, '00:00'),
      revokedAt: instant(-30, '00:00'),
    },
  });

  await prisma.resortSetting.update({
    where: { id: 1 },
    data: {
      dayTourDailyCapacity: 100,
      overnightCheckInTime: '14:00',
      overnightCheckOutTime: '12:00',
      dayTourCheckInTime: '08:00',
      dayTourCheckOutTime: '17:00',
      rentalOpeningTime: '06:00',
      rentalCutoffTime: '17:00',
    },
  });

  const amenities = await Promise.all(
    [
      ['Swimming Pool', 'Access to the main resort swimming pool', true],
      ['Air Conditioning', 'Air-conditioned accommodation', true],
      ['Private Bathroom', 'Private bathroom and shower', true],
      ['Grill Area', 'Dedicated outdoor grilling area', true],
      ['Karaoke', 'Legacy amenity retained for inactive-state testing', false],
    ].map(([name, description, isActive]) =>
      prisma.amenity.create({
        data: {
          name: String(name),
          description: String(description),
          isActive: Boolean(isActive),
        },
      }),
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
      images: { create: image('poolside-cottage', IMAGE.poolsideCottage) },
      units: {
        create: [
          { code: 'COTTAGE-01', name: 'Poolside Cottage 1' },
          { code: 'COTTAGE-02', name: 'Poolside Cottage 2' },
          { code: 'COTTAGE-03', name: 'Poolside Cottage 3' },
          {
            code: 'COTTAGE-04',
            name: 'Poolside Cottage 4',
            status: AccommodationUnitStatus.INACTIVE,
          },
        ],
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
      images: {
        create: [
          image('family-room', IMAGE.familyRoomCover),
          image('family-room', IMAGE.familyRoomGallery, 1, false),
        ],
      },
      units: {
        create: [
          { code: 'ROOM-01', name: 'Family Room 1' },
          { code: 'ROOM-02', name: 'Family Room 2' },
          { code: 'ROOM-03', name: 'Family Room 3' },
          { code: 'ROOM-04', name: 'Family Room 4' },
          {
            code: 'ROOM-05',
            name: 'Family Room 5',
            status: AccommodationUnitStatus.MAINTENANCE,
          },
        ],
      },
    },
    include: { units: true },
  });
  await prisma.accommodationType.create({
    data: {
      name: 'Garden Villa (Inactive)',
      description: 'Inactive accommodation profile for admin filtering',
      maxGuests: 6,
      status: AccommodationTypeStatus.INACTIVE,
      units: {
        create: [
          {
            code: 'VILLA-01',
            name: 'Garden Villa 1',
            status: AccommodationUnitStatus.INACTIVE,
          },
        ],
      },
    },
  });

  const basicDayTour = await prisma.package.create({
    data: {
      name: 'Basic Day Tour',
      slug: 'basic-day-tour',
      shortDescription: 'Entrance-only day access',
      type: PackageType.DAY_TOUR,
      pricingMode: PackagePricingMode.PER_PERSON,
      weekdayPricePerGuest: decimal('250.00'),
      weekendPricePerGuest: decimal('300.00'),
      status: PackageStatus.ACTIVE,
      inclusions: { create: [{ text: 'Swimming pool access', position: 0 }] },
      images: { create: image('basic-day-tour', IMAGE.basicDayTour) },
    },
  });
  const cottageDayTour = await prisma.package.create({
    data: {
      name: 'Family Cottage Day Tour',
      slug: 'family-cottage-day-tour',
      shortDescription: 'Day access with one poolside cottage',
      type: PackageType.DAY_TOUR,
      pricingMode: PackagePricingMode.FIXED,
      basePrice: decimal('3500.00'),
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
      images: {
        create: image('family-cottage-day-tour', IMAGE.cottageDayTour),
      },
    },
  });
  const overnight = await prisma.package.create({
    data: {
      name: 'Family Overnight Escape',
      slug: 'family-overnight-escape',
      shortDescription: 'Two family rooms for an overnight group',
      type: PackageType.OVERNIGHT,
      pricingMode: PackagePricingMode.FIXED,
      basePrice: decimal('12500.00'),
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
      images: { create: image('family-overnight-escape', IMAGE.overnight) },
    },
  });
  await prisma.package.create({
    data: {
      name: 'Draft Presidential Retreat',
      slug: 'draft-presidential-retreat',
      shortDescription: 'Draft package for admin workflow testing',
      type: PackageType.OVERNIGHT,
      pricingMode: PackagePricingMode.FIXED,
      basePrice: decimal('18000.00'),
      maxGuests: 8,
      status: PackageStatus.DRAFT,
      requirements: {
        create: [{ accommodationTypeId: room.id, quantity: 2 }],
      },
      images: {
        create: [
          image('draft-presidential-retreat', IMAGE.presidentialCover),
          image(
            'draft-presidential-retreat',
            IMAGE.presidentialGallery,
            1,
            false,
          ),
        ],
      },
    },
  });
  await prisma.package.create({
    data: {
      name: 'Inactive Couples Day Tour',
      slug: 'inactive-couples-day-tour',
      shortDescription: 'Inactive package for admin filtering',
      type: PackageType.DAY_TOUR,
      pricingMode: PackagePricingMode.FIXED,
      basePrice: decimal('1800.00'),
      includedGuests: 2,
      status: PackageStatus.INACTIVE,
      inclusions: { create: [{ text: 'Pool access for two', position: 0 }] },
      images: {
        create: image('inactive-couples-day-tour', IMAGE.coupleDayTour),
      },
    },
  });

  const earlyCheckInData = {
    name: 'Early Check-in',
    description:
      'Arrive from 10:00 instead of the standard overnight check-in time.',
    status: BookingExtraStatus.ACTIVE,
    applicablePackageTypes: [PackageType.OVERNIGHT],
    pricingMode: BookingExtraPricingMode.FLAT,
    price: decimal('500.00'),
    maxQuantity: null,
    effect: BookingExtraEffect.EARLY_CHECK_IN,
    earlyCheckInTime: '10:00',
  };
  const earlyCheckIn = await prisma.bookingExtra.upsert({
    where: { slug: 'early-check-in' },
    update: earlyCheckInData,
    create: { slug: 'early-check-in', ...earlyCheckInData },
  });
  const corkageData = {
    name: 'Corkage',
    description: 'Bring outside food or beverages, charged per quantity.',
    status: BookingExtraStatus.ACTIVE,
    applicablePackageTypes: [PackageType.DAY_TOUR, PackageType.OVERNIGHT],
    pricingMode: BookingExtraPricingMode.PER_QUANTITY,
    price: decimal('500.00'),
    maxQuantity: 10,
    effect: BookingExtraEffect.NONE,
    earlyCheckInTime: null,
  };
  const corkage = await prisma.bookingExtra.upsert({
    where: { slug: 'corkage' },
    update: corkageData,
    create: { slug: 'corkage', ...corkageData },
  });
  await prisma.bookingExtra.createMany({
    data: [
      {
        name: 'Breakfast Tray',
        slug: 'breakfast-tray',
        description: 'Breakfast charged per guest.',
        status: BookingExtraStatus.ACTIVE,
        applicablePackageTypes: [PackageType.OVERNIGHT],
        pricingMode: BookingExtraPricingMode.PER_GUEST,
        price: decimal('250.00'),
        effect: BookingExtraEffect.NONE,
      },
      {
        name: 'Nightly Parking',
        slug: 'nightly-parking',
        description: 'Parking charged for every booked night.',
        status: BookingExtraStatus.ACTIVE,
        applicablePackageTypes: [PackageType.OVERNIGHT],
        pricingMode: BookingExtraPricingMode.PER_NIGHT,
        price: decimal('200.00'),
        effect: BookingExtraEffect.NONE,
      },
      {
        name: 'Retired Picnic Setup',
        slug: 'retired-picnic-setup',
        description: 'Inactive catalog item for admin filtering.',
        status: BookingExtraStatus.INACTIVE,
        applicablePackageTypes: [PackageType.DAY_TOUR],
        pricingMode: BookingExtraPricingMode.FLAT,
        price: decimal('750.00'),
        effect: BookingExtraEffect.NONE,
      },
    ],
  });

  const waterSports = await prisma.equipmentCategory.create({
    data: { name: 'Water Sports', description: 'Water activity equipment' },
  });
  const safetyGear = await prisma.equipmentCategory.create({
    data: { name: 'Safety Gear', description: 'Shared guest safety equipment' },
  });
  await prisma.equipmentCategory.create({
    data: {
      name: 'Retired Activities',
      description: 'Inactive category for filters',
      isActive: false,
    },
  });
  const kayak = await prisma.equipmentType.create({
    data: {
      categoryId: waterSports.id,
      name: 'Single Kayak',
      description: 'One-person recreational kayak',
      trackingMode: EquipmentTrackingMode.INDIVIDUAL,
      capacity: 1,
      isRentable: true,
      rentalPrice: decimal('350.00'),
      pricingMode: EquipmentPricingMode.PER_HOUR,
      status: EquipmentTypeStatus.ACTIVE,
      assets: {
        create: [
          {
            code: 'KAYAK-001',
            condition: EquipmentAssetCondition.NEW,
          },
          {
            code: 'KAYAK-002',
            condition: EquipmentAssetCondition.GOOD,
          },
          {
            code: 'KAYAK-003',
            condition: EquipmentAssetCondition.FAIR,
            status: EquipmentAssetStatus.MAINTENANCE,
          },
          {
            code: 'KAYAK-004',
            condition: EquipmentAssetCondition.DAMAGED,
            status: EquipmentAssetStatus.RETIRED,
          },
        ],
      },
    },
    include: { assets: true },
  });
  const lifeVest = await prisma.equipmentType.create({
    data: {
      categoryId: safetyGear.id,
      name: 'Adult Life Vest',
      description: 'Quantity-tracked guest safety equipment',
      trackingMode: EquipmentTrackingMode.QUANTITY,
      isRentable: true,
      rentalPrice: decimal('50.00'),
      pricingMode: EquipmentPricingMode.PER_USE,
      totalQuantity: 30,
      unavailableQuantity: 4,
      status: EquipmentTypeStatus.ACTIVE,
      images: { create: image('adult-life-vest', IMAGE.lifeVest) },
    },
  });
  await prisma.equipmentType.create({
    data: {
      categoryId: waterSports.id,
      name: 'Retired Paddle Board',
      description: 'Inactive equipment type for admin filtering',
      trackingMode: EquipmentTrackingMode.QUANTITY,
      isRentable: false,
      totalQuantity: 0,
      unavailableQuantity: 0,
      status: EquipmentTypeStatus.INACTIVE,
    },
  });

  const guestRows = await Promise.all(
    [
      ['Maria', 'Santos', 'maria.santos@example.com', '+639171111111'],
      ['Jose', 'Reyes', 'jose.reyes@example.com', '+639172222222'],
      ['Ana', 'Cruz', 'ana.cruz@example.com', '+639173333333'],
      ['Carlo', 'Mendoza', 'carlo.mendoza@example.com', '+639174444444'],
      ['Liza', 'Garcia', 'liza.garcia@example.com', '+639175555555'],
      ['Nico', 'Flores', 'nico.flores@example.com', '+639176666666'],
      ['Bea', 'Ramos', 'bea.ramos@example.com', '+639177777777'],
      ['Paolo', 'Lim', 'paolo.lim@example.com', '+639178888888'],
    ].map(([firstName, lastName, email, phone]) =>
      prisma.guestProfile.create({
        data: { firstName, lastName, email, phone, address: 'Quezon Province' },
      }),
    ),
  );
  const [maria, jose, ana, carlo, liza, nico, bea, paolo] = guestRows;

  const pending = await createReservation(prisma, {
    reference: 'MUNI-1000000000000001',
    guest: maria,
    packageRecord: basicDayTour,
    startOffset: 5,
    endOffset: 6,
    guestCount: 4,
    entrancePrice: '300.00',
    chargedGuests: 4,
    entranceSubtotal: '1200.00',
    total: '1200.00',
    status: ReservationStatus.PENDING,
    createdOffset: -2,
    paymentDeadlineOffset: 2,
    inclusions: ['Swimming pool access'],
  });
  const confirmed = await createReservation(prisma, {
    reference: 'MUNI-1000000000000002',
    guest: jose,
    packageRecord: overnight,
    startOffset: 3,
    endOffset: 4,
    guestCount: 6,
    basePrice: '12500.00',
    packageSubtotal: '12500.00',
    extrasSubtotal: '1000.00',
    total: '13500.00',
    status: ReservationStatus.CONFIRMED,
    createdOffset: -4,
    fullPayment: true,
    checkInTime: '10:00',
    inclusions: ['Two family rooms', 'Swimming pool access'],
    requirement: { type: room, quantity: 2 },
    extras: [extraLine(earlyCheckIn, 1, 0), extraLine(corkage, 1, 1)],
    occupants: 6,
  });
  const checkedIn = await createReservation(prisma, {
    reference: 'MUNI-1000000000000003',
    guest: ana,
    packageRecord: overnight,
    startOffset: 0,
    endOffset: 1,
    guestCount: 4,
    basePrice: '12500.00',
    packageSubtotal: '12500.00',
    extrasSubtotal: '1000.00',
    total: '13500.00',
    status: ReservationStatus.CHECKED_IN,
    createdOffset: -5,
    fullPayment: true,
    inclusions: ['Two family rooms', 'Swimming pool access'],
    requirement: { type: room, quantity: 2 },
    extras: [extraLine(corkage, 2, 0)],
    occupants: 4,
    checkedInAt: instant(0, '06:30'),
    checkedInByUserId: frontDesk.id,
  });
  const checkedOut = await createReservation(prisma, {
    reference: 'MUNI-1000000000000004',
    guest: carlo,
    packageRecord: overnight,
    startOffset: -4,
    endOffset: -3,
    guestCount: 2,
    basePrice: '12500.00',
    packageSubtotal: '12500.00',
    total: '12500.00',
    status: ReservationStatus.CHECKED_OUT,
    createdOffset: -10,
    fullPayment: true,
    inclusions: ['Two family rooms', 'Swimming pool access'],
    requirement: { type: room, quantity: 2 },
    occupants: 2,
    checkedInAt: instant(-4, '14:15'),
    checkedInByUserId: frontDesk.id,
    checkedOutAt: instant(-3, '10:45'),
    checkedOutByUserId: frontDesk.id,
  });
  const rejected = await createReservation(prisma, {
    reference: 'MUNI-1000000000000005',
    guest: liza,
    packageRecord: cottageDayTour,
    startOffset: 7,
    endOffset: 8,
    guestCount: 10,
    basePrice: '3500.00',
    packageSubtotal: '3500.00',
    total: '3500.00',
    status: ReservationStatus.REJECTED,
    createdOffset: -4,
    paymentDeadlineOffset: 1,
    inclusions: ['Use of one poolside cottage', 'Swimming pool access'],
    requirement: { type: cottage, quantity: 1 },
  });
  const cancelled = await createReservation(prisma, {
    reference: 'MUNI-1000000000000006',
    guest: nico,
    packageRecord: basicDayTour,
    startOffset: 8,
    endOffset: 9,
    guestCount: 3,
    entrancePrice: '250.00',
    chargedGuests: 3,
    entranceSubtotal: '750.00',
    total: '750.00',
    status: ReservationStatus.CANCELLED,
    createdOffset: -6,
    fullPayment: true,
    inclusions: ['Swimming pool access'],
  });
  await createReservation(prisma, {
    reference: 'MUNI-1000000000000007',
    guest: bea,
    packageRecord: basicDayTour,
    startOffset: -1,
    endOffset: 0,
    guestCount: 2,
    entrancePrice: '250.00',
    chargedGuests: 2,
    entranceSubtotal: '500.00',
    total: '500.00',
    status: ReservationStatus.EXPIRED,
    createdOffset: -8,
    paymentDeadlineOffset: -2,
    expiredAt: instant(-2, '12:05'),
    inclusions: ['Swimming pool access'],
  });

  await assignReservation(prisma, confirmed, room.units.slice(0, 2), true);
  await assignReservation(prisma, checkedIn, room.units.slice(2, 4), true);
  await assignReservation(prisma, checkedOut, room.units.slice(0, 2), true);
  await prisma.reservationUnitOccupancy.createMany({
    data: room.units.slice(2, 4).map((unit) => ({
      accommodationUnitId: unit.id,
      reservationId: checkedIn.id,
      occupiedAt: instant(0, '06:30'),
    })),
  });

  const confirmedPayment = await createPayment(
    prisma,
    confirmed.id,
    'PAY-DEMO-CONFIRMED',
    '13500.00',
    frontDesk.id,
    -4,
  );
  await createPayment(
    prisma,
    checkedIn.id,
    'PAY-DEMO-CHECKED-IN',
    '13500.00',
    frontDesk.id,
    -5,
  );
  const checkedOutPayment = await createPayment(
    prisma,
    checkedOut.id,
    'PAY-DEMO-CHECKED-OUT',
    '12500.00',
    manager.id,
    -10,
  );
  const cancelledPayment = await createPayment(
    prisma,
    cancelled.id,
    'PAY-DEMO-CANCELLED',
    '750.00',
    frontDesk.id,
    -6,
  );
  const voidedPayment = await prisma.payment.create({
    data: {
      reference: 'PAY-DEMO-VOIDED',
      reservationId: pending.id,
      amount: decimal('200.00'),
      method: PaymentMethod.CASH,
      note: 'Voided payment example',
      receivedAt: instant(-1, '09:00'),
      recordedByUserId: frontDesk.id,
      voidedAt: instant(-1, '09:30'),
      voidedByUserId: manager.id,
      voidReason: 'Incorrect reservation selected',
    },
  });
  void voidedPayment;

  const activeRefund = await prisma.paymentRefund.create({
    data: {
      reference: 'REF-DEMO-ACTIVE',
      paymentId: cancelledPayment.id,
      amount: decimal('750.00'),
      method: PaymentMethod.E_WALLET,
      reason: 'Cancelled booking refund',
      refundedAt: instant(-4, '10:00'),
      recordedByUserId: manager.id,
    },
  });
  await prisma.paymentRefund.create({
    data: {
      reference: 'REF-DEMO-VOIDED',
      paymentId: checkedOutPayment.id,
      amount: decimal('500.00'),
      method: PaymentMethod.CASH,
      reason: 'Demo refund later corrected',
      refundedAt: instant(-2, '09:00'),
      recordedByUserId: manager.id,
      voidedAt: instant(-2, '10:00'),
      voidedByUserId: admin.id,
      voidReason: 'Refund recorded against the wrong payment',
    },
  });
  void activeRefund;

  await prisma.paymentSubmission.createMany({
    data: [
      proofSubmission({
        reservationId: pending.id,
        key: 'pending',
        amount: '600.00',
        status: PaymentSubmissionStatus.PENDING,
        submittedOffset: -1,
      }),
      proofSubmission({
        reservationId: rejected.id,
        key: 'rejected',
        amount: '1750.00',
        status: PaymentSubmissionStatus.REJECTED,
        submittedOffset: -3,
        reviewedOffset: -2,
        reviewedByUserId: admin.id,
        rejectionReason: 'Amount does not match the submitted receipt',
      }),
      proofSubmission({
        reservationId: checkedOut.id,
        key: 'approved',
        amount: '12500.00',
        status: PaymentSubmissionStatus.APPROVED,
        submittedOffset: -10,
        reviewedOffset: -10,
        reviewedByUserId: admin.id,
        paymentId: checkedOutPayment.id,
      }),
    ],
  });

  const approvedSnapshot = bookingSnapshot({
    packageRecord: overnight,
    guest: jose,
    startOffset: 3,
    endOffset: 4,
    guestCount: 6,
    packageSubtotal: '12500.00',
    extrasSubtotal: '1000.00',
    total: '13500.00',
    checkInTime: '10:00',
    inclusions: ['Two family rooms', 'Swimming pool access'],
    requirement: { type: room, quantity: 2 },
    extras: [extraLine(earlyCheckIn, 1, 0), extraLine(corkage, 1, 1)],
  });
  await prisma.bookingPaymentRequest.create({
    data: bookingRequestData({
      sequence: '0000000000000001',
      status: BookingPaymentRequestStatus.APPROVED,
      packageRecord: overnight,
      guest: jose,
      startOffset: 3,
      endOffset: 4,
      guestCount: 6,
      snapshot: approvedSnapshot,
      quotedTotal: '13500.00',
      total: '13500.00',
      amount: '13500.00',
      submittedOffset: -4,
      reviewedOffset: -4,
      reviewedByUserId: admin.id,
      reservationId: confirmed.id,
      paymentId: confirmedPayment.id,
    }),
  });

  const pendingReviewRequest = await prisma.bookingPaymentRequest.create({
    data: bookingRequestData({
      sequence: '0000000000000002',
      status: BookingPaymentRequestStatus.PENDING_REVIEW,
      packageRecord: overnight,
      guest: paolo,
      startOffset: 10,
      endOffset: 11,
      guestCount: 4,
      snapshot: bookingSnapshot({
        packageRecord: overnight,
        guest: paolo,
        startOffset: 10,
        endOffset: 11,
        guestCount: 4,
        packageSubtotal: '12500.00',
        extrasSubtotal: '500.00',
        total: '13000.00',
        checkInTime: '10:00',
        inclusions: ['Two family rooms', 'Swimming pool access'],
        requirement: { type: room, quantity: 2 },
        extras: [extraLine(earlyCheckIn, 1, 0)],
      }),
      quotedTotal: '13000.00',
      total: '13000.00',
      amount: '13000.00',
      submittedOffset: 0,
    }),
  });
  await prisma.reservationUnitAssignment.createMany({
    data: room.units.slice(0, 2).map((unit) => ({
      bookingPaymentRequestId: pendingReviewRequest.id,
      accommodationUnitId: unit.id,
      startDate: dateAt(10),
      endDate: dateAt(11),
    })),
  });

  const dayTourSnapshot = bookingSnapshot({
    packageRecord: basicDayTour,
    guest: bea,
    startOffset: 12,
    endOffset: 13,
    guestCount: 2,
    entrancePrice: '250.00',
    chargedGuests: 2,
    entranceSubtotal: '500.00',
    total: '500.00',
    inclusions: ['Swimming pool access'],
  });
  const rejectedDayTourSnapshot = bookingSnapshot({
    packageRecord: basicDayTour,
    guest: liza,
    startOffset: 13,
    endOffset: 14,
    guestCount: 2,
    entrancePrice: '250.00',
    chargedGuests: 2,
    entranceSubtotal: '500.00',
    total: '500.00',
    inclusions: ['Swimming pool access'],
  });
  await prisma.bookingPaymentRequest.createMany({
    data: [
      bookingRequestData({
        sequence: '0000000000000003',
        status: BookingPaymentRequestStatus.REQUIRES_RECONCILIATION,
        conflict: BookingPaymentRequestConflict.PRICE_CHANGED,
        packageRecord: basicDayTour,
        guest: bea,
        startOffset: 12,
        endOffset: 13,
        guestCount: 2,
        snapshot: dayTourSnapshot,
        quotedTotal: '450.00',
        total: '500.00',
        amount: '450.00',
        submittedOffset: 0,
      }),
      bookingRequestData({
        sequence: '0000000000000004',
        status: BookingPaymentRequestStatus.REJECTED,
        packageRecord: basicDayTour,
        guest: liza,
        startOffset: 13,
        endOffset: 14,
        guestCount: 2,
        snapshot: rejectedDayTourSnapshot,
        quotedTotal: '500.00',
        total: '500.00',
        amount: '500.00',
        submittedOffset: -2,
        reviewedOffset: -1,
        reviewedByUserId: admin.id,
        rejectionReason: 'Payment proof could not be verified',
      }),
    ],
  });

  const issuedRental = await prisma.equipmentRental.create({
    data: {
      reference: 'RENT-DEMO-ISSUED',
      reservationId: checkedIn.id,
      equipmentTypeId: lifeVest.id,
      equipmentTypeName: lifeVest.name,
      trackingMode: EquipmentTrackingMode.QUANTITY,
      quantity: 2,
      returnedQuantity: 0,
      status: EquipmentRentalStatus.ISSUED,
      serviceDate: dateAt(0),
      openingTime: '06:00',
      cutoffTime: '17:00',
      issuedAt: instant(0, '07:00'),
      dueAt: instant(0, '17:00'),
      issuedByUserId: frontDesk.id,
      idempotencyKey: randomUUID(),
      idempotencyFingerprint: fingerprint('issued-rental'),
    },
  });
  await prisma.equipmentRentalCharge.createMany({
    data: [
      {
        rentalId: issuedRental.id,
        kind: EquipmentRentalChargeKind.INITIAL,
        amount: decimal('100.00'),
        rateSnapshot: rentalRateSnapshot({
          serviceOffset: 0,
          pricingMode: EquipmentPricingMode.PER_USE,
          price: '50.00',
          intervalMinutes: null,
          blocks: 1,
          quantity: 2,
          amount: '100.00',
          startsAt: instant(0, '07:00'),
          dueAt: instant(0, '17:00'),
        }),
        recordedByUserId: frontDesk.id,
        idempotencyKey: randomUUID(),
        idempotencyFingerprint: fingerprint('issued-rental-initial'),
      },
      {
        rentalId: issuedRental.id,
        kind: EquipmentRentalChargeKind.EXTRA,
        amount: decimal('50.00'),
        reason: 'Demo additional cleaning charge',
        recordedByUserId: manager.id,
        idempotencyKey: randomUUID(),
        idempotencyFingerprint: fingerprint('issued-rental-extra'),
      },
    ],
  });
  await prisma.equipmentRentalPayment.create({
    data: {
      reference: 'RPAY-DEMO-ISSUED',
      rentalId: issuedRental.id,
      amount: decimal('100.00'),
      method: PaymentMethod.CASH,
      receivedAt: instant(0, '07:00'),
      recordedByUserId: frontDesk.id,
      idempotencyKey: randomUUID(),
      idempotencyFingerprint: fingerprint('issued-rental-payment'),
    },
  });

  const rentableKayak = kayak.assets.find(
    ({ status }) => status === EquipmentAssetStatus.AVAILABLE,
  );
  if (!rentableKayak) throw new Error('Demo kayak asset is missing');
  const returnedRental = await prisma.equipmentRental.create({
    data: {
      reference: 'RENT-DEMO-RETURNED',
      reservationId: checkedOut.id,
      equipmentTypeId: kayak.id,
      equipmentTypeName: kayak.name,
      trackingMode: EquipmentTrackingMode.INDIVIDUAL,
      quantity: 1,
      returnedQuantity: 1,
      status: EquipmentRentalStatus.RETURNED,
      serviceDate: dateAt(-4),
      openingTime: '06:00',
      cutoffTime: '17:00',
      issuedAt: instant(-4, '07:00'),
      dueAt: instant(-4, '09:00'),
      returnedAt: instant(-4, '08:45'),
      issuedByUserId: frontDesk.id,
      returnedByUserId: frontDesk.id,
      returnIdempotencyKey: randomUUID(),
      returnIdempotencyFingerprint: fingerprint('returned-rental-return'),
      returnAssessment: {
        assetConditions: [
          { equipmentAssetId: rentableKayak.id, condition: 'GOOD' },
        ],
        damagedQuantity: 0,
        note: null,
      },
      idempotencyKey: randomUUID(),
      idempotencyFingerprint: fingerprint('returned-rental'),
    },
  });
  await prisma.equipmentRentalAssetAssignment.create({
    data: {
      rentalId: returnedRental.id,
      equipmentAssetId: rentableKayak.id,
      equipmentTypeId: kayak.id,
    },
  });
  await prisma.equipmentRentalCharge.create({
    data: {
      rentalId: returnedRental.id,
      kind: EquipmentRentalChargeKind.INITIAL,
      amount: decimal('700.00'),
      rateSnapshot: rentalRateSnapshot({
        serviceOffset: -4,
        pricingMode: EquipmentPricingMode.PER_HOUR,
        price: '350.00',
        intervalMinutes: 60,
        blocks: 2,
        quantity: 1,
        amount: '700.00',
        startsAt: instant(-4, '07:00'),
        dueAt: instant(-4, '09:00'),
      }),
      recordedByUserId: frontDesk.id,
      idempotencyKey: randomUUID(),
      idempotencyFingerprint: fingerprint('returned-rental-charge'),
    },
  });
  await prisma.equipmentRentalPayment.createMany({
    data: [
      {
        reference: 'RPAY-DEMO-RETURNED',
        rentalId: returnedRental.id,
        amount: decimal('700.00'),
        method: PaymentMethod.E_WALLET,
        externalReference: 'GCASH-RENTAL-DEMO',
        receivedAt: instant(-4, '07:00'),
        recordedByUserId: frontDesk.id,
        createdAt: instant(-4, '07:00'),
        idempotencyKey: randomUUID(),
        idempotencyFingerprint: fingerprint('returned-rental-payment'),
      },
      {
        reference: 'RPAY-DEMO-VOIDED',
        rentalId: returnedRental.id,
        amount: decimal('50.00'),
        method: PaymentMethod.CASH,
        receivedAt: instant(-4, '08:00'),
        recordedByUserId: frontDesk.id,
        voidedAt: instant(-4, '08:15'),
        voidedByUserId: manager.id,
        voidReason: 'Duplicate rental payment',
        voidIdempotencyKey: randomUUID(),
        voidIdempotencyFingerprint: fingerprint('void-rental-payment'),
        createdAt: instant(-4, '08:00'),
        idempotencyKey: randomUUID(),
        idempotencyFingerprint: fingerprint('voided-rental-payment'),
      },
    ],
  });

  await prisma.auditLog.createMany({
    data: [
      {
        actorUserId: superadmin.id,
        action: 'DEMO_DATA_SEEDED',
        targetType: 'SYSTEM',
        details: {
          purpose: 'Frontend and API testing',
          includesAllReservationStatuses: true,
          includesAllBookingPaymentRequestStatuses: true,
        },
      },
      {
        actorUserId: admin.id,
        action: 'RESORT_SETTINGS_UPDATED',
        targetType: 'RESORT_SETTINGS',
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

type DemoAccommodation = {
  id: string;
  name: string;
  maxGuests: number;
};

type DemoExtra = {
  id: string;
  name: string;
  pricingMode: BookingExtraPricingMode;
  price: Prisma.Decimal;
  effect: BookingExtraEffect;
  earlyCheckInTime: string | null;
};

type ExtraLine = {
  bookingExtraId: string;
  name: string;
  pricingMode: BookingExtraPricingMode;
  unitPrice: Prisma.Decimal;
  quantity: number;
  subtotal: Prisma.Decimal;
  effect: BookingExtraEffect;
  earlyCheckInTime: string | null;
  position: number;
};

type ReservationSeed = {
  reference: string;
  guest: DemoGuest;
  packageRecord: DemoPackage;
  startOffset: number;
  endOffset: number;
  guestCount: number;
  basePrice?: string;
  entrancePrice?: string;
  includedGuests?: number;
  chargedGuests?: number;
  packageSubtotal?: string;
  entranceSubtotal?: string;
  extrasSubtotal?: string;
  total: string;
  status: ReservationStatus;
  createdOffset: number;
  paymentDeadlineOffset?: number;
  fullPayment?: boolean;
  checkInTime?: string;
  inclusions: string[];
  requirement?: { type: DemoAccommodation; quantity: number };
  extras?: ExtraLine[];
  occupants?: number;
  checkedInAt?: Date;
  checkedInByUserId?: string;
  checkedOutAt?: Date;
  checkedOutByUserId?: string;
  expiredAt?: Date;
};

async function createReservation(
  prisma: Prisma.TransactionClient,
  input: ReservationSeed,
) {
  const packageSubtotal = input.packageSubtotal ?? '0.00';
  const entranceSubtotal = input.entranceSubtotal ?? '0.00';
  const extrasSubtotal = input.extrasSubtotal ?? '0.00';
  const fullPayment = input.fullPayment ?? false;
  return prisma.reservation.create({
    data: {
      bookingReference: input.reference,
      guestProfileId: input.guest.id,
      packageId: input.packageRecord.id,
      packageName: input.packageRecord.name,
      packageType: input.packageRecord.type,
      pricingMode: input.packageRecord.pricingMode,
      startDate: dateAt(input.startOffset),
      endDate: dateAt(input.endOffset),
      guestCount: input.guestCount,
      contactFirstName: input.guest.firstName,
      contactLastName: input.guest.lastName,
      contactEmail: input.guest.email,
      contactPhone: input.guest.phone,
      specialRequests: 'Demo booking for frontend verification',
      internalNotes: `Seeded ${input.status.toLowerCase()} scenario`,
      packageBasePrice: input.basePrice ? decimal(input.basePrice) : null,
      entrancePricePerGuest: input.entrancePrice
        ? decimal(input.entrancePrice)
        : null,
      includedGuests: input.includedGuests ?? null,
      chargedEntranceGuestCount: input.chargedGuests ?? 0,
      packageSubtotal: decimal(packageSubtotal),
      entranceSubtotal: decimal(entranceSubtotal),
      extrasSubtotal: decimal(extrasSubtotal),
      totalAmount: decimal(input.total),
      paymentOption: fullPayment ? 'FULL' : 'DOWNPAYMENT',
      depositPercentage: fullPayment ? 100 : 50,
      requiredDepositAmount: decimal(
        fullPayment ? input.total : decimal(input.total).mul('0.5').toFixed(2),
      ),
      paymentDeadline:
        input.paymentDeadlineOffset === undefined
          ? null
          : instant(input.paymentDeadlineOffset, '12:00'),
      checkInTime:
        input.checkInTime ??
        (input.packageRecord.type === PackageType.OVERNIGHT
          ? '14:00'
          : '08:00'),
      checkOutTime:
        input.packageRecord.type === PackageType.OVERNIGHT ? '12:00' : '17:00',
      confirmedAt: (
        [
          ReservationStatus.CONFIRMED,
          ReservationStatus.CHECKED_IN,
          ReservationStatus.CHECKED_OUT,
        ] as ReservationStatus[]
      ).includes(input.status)
        ? instant(input.createdOffset, '10:00')
        : null,
      checkedInAt: input.checkedInAt,
      checkedInByUserId: input.checkedInByUserId,
      checkedOutAt: input.checkedOutAt,
      checkedOutByUserId: input.checkedOutByUserId,
      expiredAt: input.expiredAt,
      status: input.status,
      createdAt: instant(input.createdOffset, '08:00'),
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
      extras: input.extras?.length
        ? {
            create: input.extras,
          }
        : undefined,
      occupants: input.occupants
        ? {
            create: Array.from({ length: input.occupants }, (_, position) => ({
              firstName:
                position === 0 ? input.guest.firstName : `Guest${position + 1}`,
              lastName: position === 0 ? input.guest.lastName : 'Demo',
              category:
                position === input.occupants! - 1 && input.occupants! > 2
                  ? ReservationOccupantCategory.MINOR
                  : ReservationOccupantCategory.ADULT,
              email: position === 0 ? input.guest.email : null,
              phone: position === 0 ? input.guest.phone : null,
              position,
            })),
          }
        : undefined,
    },
    include: { accommodationRequirements: true },
  });
}

async function assignReservation(
  prisma: Prisma.TransactionClient,
  reservation: {
    startDate: Date;
    endDate: Date;
    accommodationRequirements: Array<{ id: string }>;
  },
  units: Array<{ id: string }>,
  blocksAvailability: boolean,
) {
  const requirement = reservation.accommodationRequirements[0];
  if (!requirement) throw new Error('Reservation requirement is missing');
  await prisma.reservationUnitAssignment.createMany({
    data: units.map((unit) => ({
      reservationRequirementId: requirement.id,
      accommodationUnitId: unit.id,
      startDate: reservation.startDate,
      endDate: reservation.endDate,
      blocksAvailability,
    })),
  });
}

async function createPayment(
  prisma: Prisma.TransactionClient,
  reservationId: string,
  reference: string,
  amount: string,
  recordedByUserId: string,
  receivedOffset: number,
) {
  return prisma.payment.create({
    data: {
      reference,
      reservationId,
      amount: decimal(amount),
      method: PaymentMethod.E_WALLET,
      externalReference: `GCASH-${reference}`,
      receivedAt: instant(receivedOffset, '09:00'),
      recordedByUserId,
    },
  });
}

function extraLine(
  extra: DemoExtra,
  quantity: number,
  position: number,
): ExtraLine {
  return {
    bookingExtraId: extra.id,
    name: extra.name,
    pricingMode: extra.pricingMode,
    unitPrice: extra.price,
    quantity,
    subtotal: extra.price.mul(quantity),
    effect: extra.effect,
    earlyCheckInTime: extra.earlyCheckInTime,
    position,
  };
}

function proofSubmission(input: {
  reservationId: string;
  key: string;
  amount: string;
  status: PaymentSubmissionStatus;
  submittedOffset: number;
  reviewedOffset?: number;
  reviewedByUserId?: string;
  rejectionReason?: string;
  paymentId?: string;
}) {
  return {
    reservationId: input.reservationId,
    amount: decimal(input.amount),
    method: PaymentMethod.E_WALLET,
    externalReference: `DEMO-${input.key.toUpperCase()}`,
    proofProviderAssetId: `demo-proof-${input.key}`,
    proofPublicId: `munimuni/demo/proof-${input.key}`,
    proofFormat: 'jpg',
    proofMimeType: 'image/jpeg',
    proofWidth: 1080,
    proofHeight: 1920,
    proofSizeBytes: 180_000,
    status: input.status,
    submittedAt: instant(input.submittedOffset, '08:00'),
    reviewedAt:
      input.reviewedOffset === undefined
        ? null
        : instant(input.reviewedOffset, '10:00'),
    reviewedByUserId: input.reviewedByUserId ?? null,
    rejectionReason: input.rejectionReason ?? null,
    paymentId: input.paymentId ?? null,
  };
}

function bookingSnapshot(input: {
  packageRecord: DemoPackage;
  guest: DemoGuest;
  startOffset: number;
  endOffset: number;
  guestCount: number;
  packageSubtotal?: string;
  entrancePrice?: string;
  chargedGuests?: number;
  entranceSubtotal?: string;
  extrasSubtotal?: string;
  total: string;
  checkInTime?: string;
  inclusions: string[];
  requirement?: { type: DemoAccommodation; quantity: number };
  extras?: ExtraLine[];
}): Prisma.InputJsonObject {
  return {
    version: 3,
    schedule: {
      checkInTime:
        input.checkInTime ??
        (input.packageRecord.type === PackageType.OVERNIGHT
          ? '14:00'
          : '08:00'),
      checkOutTime:
        input.packageRecord.type === PackageType.OVERNIGHT ? '12:00' : '17:00',
    },
    package: {
      id: input.packageRecord.id,
      name: input.packageRecord.name,
      type: input.packageRecord.type,
      pricingMode: input.packageRecord.pricingMode,
      basePrice:
        input.packageRecord.type === PackageType.OVERNIGHT ? '12500.00' : null,
      entrancePricePerGuest: input.entrancePrice ?? null,
      includedGuests: null,
      inclusions: input.inclusions.map((text, position) => ({
        text,
        position,
      })),
      accommodationRequirements: input.requirement
        ? [
            {
              accommodationTypeId: input.requirement.type.id,
              accommodationTypeName: input.requirement.type.name,
              maxGuestsPerUnit: input.requirement.type.maxGuests,
              quantity: input.requirement.quantity,
            },
          ]
        : [],
    },
    stay: {
      startDate: dateText(input.startOffset),
      endDate: dateText(input.endOffset),
      guestCount: input.guestCount,
      numberOfNights:
        input.packageRecord.type === PackageType.OVERNIGHT
          ? input.endOffset - input.startOffset
          : 0,
    },
    contact: {
      firstName: input.guest.firstName,
      lastName: input.guest.lastName,
      email: input.guest.email,
      phone: input.guest.phone,
    },
    specialRequests: null,
    extras: (input.extras ?? []).map((extra) => ({
      id: extra.bookingExtraId,
      name: extra.name,
      pricingMode: extra.pricingMode,
      unitPrice: extra.unitPrice.toFixed(2),
      quantity: extra.quantity,
      subtotal: extra.subtotal.toFixed(2),
      effect: extra.effect,
      earlyCheckInTime: extra.earlyCheckInTime,
    })),
    pricing: {
      chargedEntranceGuestCount: input.chargedGuests ?? 0,
      packageSubtotal: input.packageSubtotal ?? '0.00',
      entranceSubtotal: input.entranceSubtotal ?? '0.00',
      extrasSubtotal: input.extrasSubtotal ?? '0.00',
      totalAmount: input.total,
    },
    policy: { fullPaymentRequired: true, dayTourDailyCapacity: 100 },
  };
}

function bookingRequestData(input: {
  sequence: string;
  status: BookingPaymentRequestStatus;
  conflict?: BookingPaymentRequestConflict;
  packageRecord: DemoPackage;
  guest: DemoGuest;
  startOffset: number;
  endOffset: number;
  guestCount: number;
  snapshot: Prisma.InputJsonObject;
  quotedTotal: string;
  total: string;
  amount: string;
  submittedOffset: number;
  reviewedOffset?: number;
  reviewedByUserId?: string;
  rejectionReason?: string;
  reservationId?: string;
  paymentId?: string;
}): Prisma.BookingPaymentRequestUncheckedCreateInput {
  return {
    reference: `PAYREQ-${input.sequence}`,
    status: input.status,
    packageId: input.packageRecord.id,
    packageType: input.packageRecord.type,
    startDate: dateAt(input.startOffset),
    endDate: dateAt(input.endOffset),
    guestCount: input.guestCount,
    contactEmail: input.guest.email,
    bookingSnapshot: input.snapshot,
    paymentOption: 'FULL',
    downpaymentPercentage: 50,
    requiredInitialAmount: decimal(input.total),
    quotedTotalAmount: decimal(input.quotedTotal),
    totalAmount: decimal(input.total),
    amount: decimal(input.amount),
    method: PaymentMethod.E_WALLET,
    externalReference: `GCASH-PAYREQ-${input.sequence}`,
    proofProviderAssetId: `demo-booking-proof-${input.sequence}`,
    proofPublicId: `munimuni/demo/booking-proof-${input.sequence}`,
    proofFormat: 'jpg',
    proofMimeType: 'image/jpeg',
    proofWidth: 1080,
    proofHeight: 1920,
    proofSizeBytes: 180_000,
    conflict: input.conflict ?? null,
    submittedAt: instant(input.submittedOffset, '08:00'),
    reviewedAt:
      input.reviewedOffset === undefined
        ? null
        : instant(input.reviewedOffset, '10:00'),
    reviewedByUserId: input.reviewedByUserId ?? null,
    rejectionReason: input.rejectionReason ?? null,
    reservationId: input.reservationId ?? null,
    paymentId: input.paymentId ?? null,
    idempotencyKey: randomUUID(),
    idempotencyFingerprint: fingerprint(`booking-${input.sequence}`),
  };
}

function rentalRateSnapshot(input: {
  serviceOffset: number;
  pricingMode: EquipmentPricingMode;
  price: string;
  intervalMinutes: number | null;
  blocks: number;
  quantity: number;
  amount: string;
  startsAt: Date;
  dueAt: Date;
}): Prisma.InputJsonObject {
  return {
    version: 1,
    timezone: 'Asia/Manila',
    serviceDate: dateText(input.serviceOffset),
    openingTime: '06:00',
    cutoffTime: '17:00',
    pricingMode: input.pricingMode,
    price: input.price,
    intervalMinutes: input.intervalMinutes,
    blocks: input.blocks,
    quantity: input.quantity,
    amount: input.amount,
    startsAt: input.startsAt.toISOString(),
    dueAt: input.dueAt.toISOString(),
  };
}

function decimal(value: string): Prisma.Decimal {
  return value === '0.00' ? MONEY_ZERO : new Prisma.Decimal(value);
}

function fingerprint(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

function manilaToday(): Date {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Manila',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date());
  const value = (type: Intl.DateTimeFormatPartTypes) =>
    Number(parts.find((part) => part.type === type)?.value);
  return new Date(Date.UTC(value('year'), value('month') - 1, value('day')));
}

function dateAt(offset: number): Date {
  return new Date(manilaToday().getTime() + offset * DAY_MS);
}

function dateText(offset: number): string {
  return dateAt(offset).toISOString().slice(0, 10);
}

function instant(offset: number, time: string): Date {
  return new Date(`${dateText(offset)}T${time}:00+08:00`);
}

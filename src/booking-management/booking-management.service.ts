import { quoteBookingFee } from './booking-fees';
import { feeQuoteSchema } from './dto/booking-management.dto';
import { GuestProfilesService } from '../guests/guest-profiles.service';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  createHmac,
  randomBytes,
  randomInt,
  randomUUID,
  timingSafeEqual,
} from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { Environment } from '../config/environment.schema';
import { Prisma, BookingChange } from '../generated/prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { ReservationsService } from '../reservations/reservations.service';
import {
  BookingPaymentSnapshot,
  bookingPaymentSnapshotSchema,
  voucherEvidenceSchema,
  voucherSnapshotSchema,
} from '../reservations/booking-payment-snapshot';
import { calculatePaymentSummary } from '../payments/payment-summary';
import { NotificationPublisherService } from '../notifications/notification-publisher.service';
import { renderBookingOtp } from '../notifications/email/guest-email';
import { findOverdueOccupiedUnits } from '../reservations/unit-occupancy';
import { SettingsService } from '../settings/settings.service';
import {
  bookingSubmissionEligibility,
  scheduledCheckInAt,
} from './booking-cutoffs';
import {
  BookingOtpDto,
  VerifyBookingOtpDto,
  BookingPreviewDto,
  SubmitBookingChangeDto,
  DirectBookingChangeDto,
  BookingDecisionDto,
  RejectBookingChangeDto,
  BookingHoldDto,
  BookingChangeListQueryDto,
  StaffBookingChangeResponseDto,
  BookingRevisionsResponseDto,
} from './dto/booking-management.dto';

const include = {
  extras: true,
  inclusions: true,
  accommodationRequirements: { include: { unitAssignments: true } },
  occupants: true,
  additionalCharges: true,
  financialAdjustments: true,
  settlements: { include: { refunds: true } },
  payments: { include: { refunds: true } },
} satisfies Prisma.ReservationInclude;
type Booking = Prisma.ReservationGetPayload<{ include: typeof include }>;
const openStatuses = ['PENDING', 'AWAITING_CONTACT', 'AWAITING_PAYMENT'];
const invalid = 'Booking management credential is invalid or expired';

@Injectable()
export class BookingManagementService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService<Environment, true>,
    private readonly reservations: ReservationsService,
    private readonly audit: AuditService,
    private readonly notifications: NotificationPublisherService,
    private readonly settings: SettingsService,
    private readonly profiles: GuestProfilesService,
  ) {}
  enabled() {
    if (!this.config.get('BOOKING_CHANGES_ENABLED', { infer: true }))
      throw new ServiceUnavailableException('Booking changes are disabled');
  }
  private emailEnabled() {
    if (
      this.config.getOrThrow('EMAIL_PROVIDER', { infer: true }) === 'disabled'
    )
      throw new ServiceUnavailableException(
        'Booking management email verification is unavailable',
      );
  }
  hash(value: string) {
    return createHmac(
      'sha256',
      this.config.getOrThrow('BOOKING_MANAGEMENT_SECRET', { infer: true }),
    )
      .update(value)
      .digest('hex');
  }
  async lock(tx: Prisma.TransactionClient, id: string) {
    await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`reservation:${id}`},0))::text AS lock`;
  }
  async booking(tx: Prisma.TransactionClient, id: string) {
    const b = await tx.reservation.findUnique({ where: { id }, include });
    if (!b) throw new NotFoundException('Reservation not found');
    return b;
  }
  async expirePaymentGatedChanges(
    tx: Prisma.TransactionClient,
    reservationId?: string,
    now = new Date(),
  ) {
    const stale = await tx.bookingChange.findMany({
      where: {
        ...(reservationId ? { reservationId } : {}),
        status: 'AWAITING_PAYMENT',
        paymentDueAt: { lte: now },
      },
      select: { id: true, reservationId: true },
      orderBy: [{ paymentDueAt: 'asc' }, { id: 'asc' }],
      take: 100,
    });
    let expired = 0;
    for (const candidate of stale) {
      await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`reservation:${candidate.reservationId}`},0))::text AS lock`;
      const c = await tx.bookingChange.findUnique({
        where: { id: candidate.id },
      });
      if (
        !c ||
        c.status !== 'AWAITING_PAYMENT' ||
        !c.paymentDueAt ||
        c.paymentDueAt.getTime() > now.getTime()
      )
        continue;
      const b = await this.booking(tx, c.reservationId);
      await tx.reservationUnitAssignment.deleteMany({
        where: { bookingChangeId: c.id },
      });
      const after = await tx.bookingChange.update({
        where: { id: c.id },
        data: {
          status: 'EXPIRED',
          decidedAt: now,
          internalReason: 'Payment window expired',
          guestMessage:
            'The payment window for your booking change has expired. The original booking remains unchanged.',
        },
      });
      await this.record(tx, b, after, null, 'Payment window expired');
      await this.notice(tx, b, after, 'BOOKING_CHANGE_EXPIRED');
      expired++;
    }
    return expired;
  }
  eligible(b: Booking) {
    if (b.status !== 'CONFIRMED')
      throw new ConflictException(
        'Only bookings before check-in can be changed',
      );
  }
  async requestOtp(dto: BookingOtpDto) {
    this.enabled();
    this.emailEnabled();
    const started = Date.now();
    const message =
      'If the booking is eligible, a management code will be sent to its contact email.';
    try {
      const candidate = await this.prisma.reservation.findFirst({
        where: {
          bookingReference: dto.bookingReference,
          contactEmail: dto.email,
          status: 'CONFIRMED',
        },
        select: { id: true },
      });
      if (!candidate) return { message };
      const challenge = await this.prisma.$transaction(async (tx) => {
        await this.lock(tx, candidate.id);
        const b = await this.booking(tx, candidate.id);
        if (b.contactEmail !== dto.email || b.status !== 'CONFIRMED')
          return null;
        const previous = await tx.bookingManagement.findUnique({
          where: { reservationId: b.id },
        });
        const now = new Date();
        const same =
          previous &&
          now.getTime() - previous.windowStartedAt.getTime() < 3600000;
        if (
          previous &&
          (now.getTime() - previous.lastSentAt.getTime() < 60000 ||
            (same && (previous.sendCount >= 5 || previous.failedAttempts >= 5)))
        )
          return null;
        const otp = randomInt(1000000).toString().padStart(6, '0');
        const challengeId = randomUUID();
        await tx.bookingManagement.upsert({
          where: { reservationId: b.id },
          update: {
            email: dto.email,
            challengeId,
            otpHash: this.hash(`${challengeId}:${otp}`),
            otpExpiresAt: new Date(Date.now() + 600000),
            delivered: false,
            tokenHash: null,
            tokenExpiresAt: null,
            windowStartedAt: same ? previous.windowStartedAt : now,
            lastSentAt: now,
            sendCount: same ? previous.sendCount + 1 : 1,
            failedAttempts: same ? previous.failedAttempts : 0,
          },
          create: {
            reservationId: b.id,
            email: dto.email,
            challengeId,
            otpHash: this.hash(`${challengeId}:${otp}`),
            otpExpiresAt: new Date(Date.now() + 600000),
            windowStartedAt: now,
            lastSentAt: now,
            sendCount: 1,
            failedAttempts: 0,
          },
        });
        return { otp, challengeId };
      });
      if (!challenge) return { message };
      let accepted = false;
      try {
        const content = renderBookingOtp(challenge.otp);
        const response = await fetch('https://api.resend.com/emails', {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${this.config.getOrThrow('RESEND_API_KEY', { infer: true })}`,
            'Content-Type': 'application/json',
            'Idempotency-Key': `booking-management/${challenge.challengeId}`,
          },
          body: JSON.stringify({
            from: this.config.getOrThrow('RESEND_FROM_EMAIL', { infer: true }),
            to: [dto.email],
            subject: content.subject,
            text: content.text,
            html: content.html,
          }),
          signal: AbortSignal.timeout(2000),
        });
        accepted = response.ok;
        await response.body?.cancel();
      } catch {
        accepted = false;
      }
      await this.prisma.bookingManagement.updateMany({
        where: {
          reservationId: candidate.id,
          challengeId: challenge.challengeId,
        },
        data: { delivered: accepted, ...(!accepted ? { otpHash: null } : {}) },
      });
      return { message };
    } finally {
      await delay(Math.max(0, 3000 - (Date.now() - started)));
    }
  }
  async verifyOtp(dto: VerifyBookingOtpDto) {
    this.enabled();
    this.emailEnabled();
    const candidate = await this.prisma.reservation.findFirst({
      where: { bookingReference: dto.bookingReference },
      select: { id: true },
    });
    if (!candidate) throw new BadRequestException(invalid);
    const result = await this.prisma.$transaction(async (tx) => {
      await this.lock(tx, candidate.id);
      const b = await this.booking(tx, candidate.id);
      const state = await tx.bookingManagement.findUnique({
        where: { reservationId: b.id },
      });
      if (
        !state ||
        state.email !== dto.email ||
        b.contactEmail !== dto.email ||
        b.status !== 'CONFIRMED' ||
        !state.delivered ||
        !state.otpHash ||
        state.otpExpiresAt.getTime() <= Date.now() ||
        state.failedAttempts >= 5
      )
        return null;
      if (
        !timingSafeEqual(
          Buffer.from(state.otpHash, 'hex'),
          Buffer.from(this.hash(`${state.challengeId}:${dto.otp}`), 'hex'),
        )
      ) {
        await tx.bookingManagement.update({
          where: { reservationId: b.id },
          data: { failedAttempts: { increment: 1 } },
        });
        return null;
      }
      const managementToken = randomBytes(32).toString('hex');
      const expiresAt = new Date(Date.now() + 900000);
      await tx.bookingManagement.update({
        where: { reservationId: b.id },
        data: {
          otpHash: null,
          tokenHash: this.hash(managementToken),
          tokenExpiresAt: expiresAt,
        },
      });
      return { managementToken, expiresAt: expiresAt.toISOString() };
    });
    if (!result) throw new BadRequestException(invalid);
    return result;
  }
  async authorize(tx: Prisma.TransactionClient, token: string) {
    this.enabled();
    this.emailEnabled();
    if (!/^[a-f0-9]{64}$/.test(token)) throw new UnauthorizedException(invalid);
    const state = await tx.bookingManagement.findUnique({
      where: { tokenHash: this.hash(token) },
    });
    if (!state) throw new UnauthorizedException(invalid);
    await this.lock(tx, state.reservationId);
    const b = await this.booking(tx, state.reservationId);
    const live = await tx.bookingManagement.findUnique({
      where: { reservationId: b.id },
    });
    if (
      live?.tokenHash !== this.hash(token) ||
      !live.tokenExpiresAt ||
      live.tokenExpiresAt.getTime() <= Date.now() ||
      live.email !== b.contactEmail ||
      b.status === 'CANCELLED'
    )
      throw new UnauthorizedException(invalid);
    await this.expirePaymentGatedChanges(tx, b.id);
    return b;
  }
  snapshot(b: Booking): BookingPaymentSnapshot {
    const voucherEvidence = b.voucherSnapshot
      ? voucherEvidenceSchema.parse(b.voucherSnapshot)
      : null;
    const hasGuestPricingV6 =
      (b.additionalGuestPrice !== null &&
        b.additionalGuestPrice !== undefined) ||
      b.chargedAdditionalGuestCount > 0 ||
      (Array.isArray(b.pricingBreakdown) &&
        b.pricingBreakdown.some(
          (entry) =>
            typeof entry === 'object' &&
            entry !== null &&
            'chargeType' in entry,
        ));
    return bookingPaymentSnapshotSchema.parse({
      version: hasGuestPricingV6
        ? 6
        : b.pricingBreakdown === null
          ? 3
          : voucherEvidence
            ? 5
            : 4,
      schedule: { checkInTime: b.checkInTime, checkOutTime: b.checkOutTime },
      package: {
        id: b.packageId,
        name: b.packageName,
        type: b.packageType,
        pricingMode: b.pricingMode,
        basePrice: b.packageBasePrice?.toFixed(2) ?? null,
        additionalGuestPrice: b.additionalGuestPrice?.toFixed(2) ?? null,
        entrancePricePerGuest: b.entrancePricePerGuest?.toFixed(2) ?? null,
        includedGuests: b.includedGuests,
        inclusions: b.inclusions.map((x) => ({
          text: x.text,
          position: x.position,
        })),
        accommodationRequirements: b.accommodationRequirements.map((x) => ({
          accommodationTypeId: x.accommodationTypeId,
          accommodationTypeName: x.accommodationTypeName,
          maxGuestsPerUnit: x.maxGuestsPerUnit,
          quantity: x.quantity,
        })),
      },
      stay: {
        startDate: b.startDate.toISOString().slice(0, 10),
        endDate: b.endDate.toISOString().slice(0, 10),
        guestCount: b.guestCount,
        numberOfNights:
          b.packageType === 'OVERNIGHT'
            ? Math.round((+b.endDate - +b.startDate) / 86400000)
            : 0,
      },
      contact: {
        firstName: b.contactFirstName,
        lastName: b.contactLastName,
        email: b.contactEmail,
        phone: b.contactPhone,
      },
      specialRequests: b.specialRequests,
      extras: b.extras
        .sort((a, c) => a.position - c.position)
        .map((x) => ({
          id: x.bookingExtraId,
          name: x.name,
          pricingMode: x.pricingMode,
          unitPrice: x.unitPrice.toFixed(2),
          quantity: x.quantity,
          subtotal: x.subtotal.toFixed(2),
          effect: x.effect,
          earlyCheckInTime: x.earlyCheckInTime,
        })),
      pricing: {
        breakdown: b.pricingBreakdown ?? undefined,
        chargedEntranceGuestCount: b.chargedEntranceGuestCount,
        chargedAdditionalGuestCount: b.chargedAdditionalGuestCount,
        packageSubtotal: b.packageSubtotal.toFixed(2),
        entranceSubtotal: b.entranceSubtotal.toFixed(2),
        additionalGuestSubtotal:
          b.additionalGuestSubtotal?.toFixed(2) ?? '0.00',
        extrasSubtotal: b.extrasSubtotal.toFixed(2),
        voucher: voucherEvidence
          ? voucherSnapshotSchema.parse(voucherEvidence)
          : null,
        discountAmount: b.discountAmount.toFixed(2),
        discountAllocations: voucherEvidence?.discountAllocations ?? [],
        totalAmount: b.totalAmount.toFixed(2),
      },
      policy: { fullPaymentRequired: true, dayTourDailyCapacity: 1 },
    });
  }
  private amendmentComparable(snapshot: BookingPaymentSnapshot) {
    return {
      schedule: snapshot.schedule ?? null,
      package: {
        ...snapshot.package,
        inclusions: [...snapshot.package.inclusions].sort(
          (a, b) => a.position - b.position,
        ),
        accommodationRequirements: [
          ...snapshot.package.accommodationRequirements,
        ].sort((a, b) =>
          `${a.accommodationTypeId}:${a.quantity}`.localeCompare(
            `${b.accommodationTypeId}:${b.quantity}`,
          ),
        ),
      },
      stay: snapshot.stay,
      contact: snapshot.contact,
      specialRequests: snapshot.specialRequests,
      extras: [...snapshot.extras].sort((a, b) => a.id.localeCompare(b.id)),
      pricing: {
        chargedEntranceGuestCount: snapshot.pricing.chargedEntranceGuestCount,
        chargedAdditionalGuestCount:
          snapshot.pricing.chargedAdditionalGuestCount ?? 0,
        packageSubtotal: snapshot.pricing.packageSubtotal,
        entranceSubtotal: snapshot.pricing.entranceSubtotal,
        additionalGuestSubtotal:
          snapshot.pricing.additionalGuestSubtotal ?? '0.00',
        extrasSubtotal: snapshot.pricing.extrasSubtotal,
        voucher: snapshot.pricing.voucher ?? null,
        discountAmount: snapshot.pricing.discountAmount ?? '0.00',
        discountAllocations: [
          ...(snapshot.pricing.discountAllocations ?? []),
        ].sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b))),
        totalAmount: snapshot.pricing.totalAmount,
      },
    };
  }
  private assertAmendmentHasChanges(
    booking: Booking,
    proposal: BookingPaymentSnapshot,
  ) {
    const current = this.amendmentComparable(this.snapshot(booking));
    const proposed = this.amendmentComparable(proposal);
    if (JSON.stringify(current) === JSON.stringify(proposed))
      throw new ConflictException(
        'Amendment must include at least one booking change',
      );
  }
  private amendmentNeedsInventoryHold(
    booking: Booking,
    proposal: BookingPaymentSnapshot,
  ) {
    const current = this.snapshot(booking);
    const inventory = (snapshot: BookingPaymentSnapshot) => ({
      startDate: snapshot.stay.startDate,
      endDate: snapshot.stay.endDate,
      accommodationRequirements: [
        ...snapshot.package.accommodationRequirements,
      ].sort((a, b) =>
        `${a.accommodationTypeId}:${a.quantity}`.localeCompare(
          `${b.accommodationTypeId}:${b.quantity}`,
        ),
      ),
    });
    return (
      JSON.stringify(inventory(current)) !== JSON.stringify(inventory(proposal))
    );
  }
  historySnapshot(b: Booking) {
    return {
      ...this.snapshot(b),
      status: b.status,
      assignments: b.accommodationRequirements.flatMap((r) =>
        r.unitAssignments.map((x) => ({
          id: x.id,
          requirementId: r.id,
          accommodationUnitId: x.accommodationUnitId,
          startDate: x.startDate.toISOString().slice(0, 10),
          endDate: x.endDate.toISOString().slice(0, 10),
          blocksAvailability: x.blocksAvailability,
        })),
      ),
      additionalCharges: b.additionalCharges.map((x) => ({
        id: x.id,
        subtotal: x.subtotal.toFixed(2),
      })),
    };
  }
  owed(b: Booking) {
    return b.settlements.reduce(
      (sum, x) =>
        sum.add(
          x.agreedAmount.sub(
            x.refunds
              .filter((r) => !r.voidedAt)
              .reduce((v, r) => v.add(r.amount), new Prisma.Decimal(0)),
          ),
        ),
      new Prisma.Decimal(0),
    );
  }
  payable(b: Booking) {
    return b.totalAmount
      .add(
        b.additionalCharges.reduce(
          (v, x) => v.add(x.subtotal),
          new Prisma.Decimal(0),
        ),
      )
      .add(
        b.financialAdjustments.reduce(
          (v, x) => v.add(x.amount),
          new Prisma.Decimal(0),
        ),
      );
  }
  async allocation(
    tx: Prisma.TransactionClient,
    b: Booking,
    s: BookingPaymentSnapshot,
    apply: boolean,
    preserveCurrent = false,
  ) {
    await this.reservations.expireStaleCheckoutHolds(tx);
    const keys = new Set<string>();
    for (const snap of [this.snapshot(b), s]) {
      if (snap.package.type === 'DAY_TOUR')
        keys.add(`day-tour:${snap.stay.startDate}`);
      for (const r of snap.package.accommodationRequirements)
        keys.add(`accommodation-type:${r.accommodationTypeId}`);
    }
    for (const key of [...keys].sort())
      await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended(${key},0))::text AS lock`;
    const catalog = await tx.package.findUnique({
      where: { id: s.package.id },
      select: { status: true, maxGuests: true },
    });
    if (
      !catalog ||
      (s.package.id !== b.packageId && catalog.status !== 'ACTIVE')
    )
      throw new ConflictException('Package is unavailable');
    if (
      s.package.type === 'OVERNIGHT' &&
      (s.package.id !== b.packageId || s.stay.guestCount !== b.guestCount) &&
      catalog.maxGuests !== null &&
      s.stay.guestCount > catalog.maxGuests
    )
      throw new ConflictException('Guest limit exceeded');
    if (s.package.type === 'DAY_TOUR') {
      const settings = await this.settings.get(tx);
      const booked = await tx.reservation.aggregate({
        where: {
          id: { not: b.id },
          packageType: 'DAY_TOUR',
          startDate: new Date(s.stay.startDate),
          status: { in: ['CONFIRMED', 'CHECKED_IN'] },
        },
        _sum: { guestCount: true },
      });
      const held = await tx.bookingPaymentRequest.findMany({
        where: {
          status: 'PENDING_REVIEW',
          checkoutHold: {
            packageType: 'DAY_TOUR',
            startDate: new Date(s.stay.startDate),
          },
        },
        select: { checkoutHold: { select: { guestCount: true } } },
      });
      const checkoutHolds = await tx.checkoutHold.aggregate({
        where: {
          packageType: 'DAY_TOUR',
          startDate: new Date(s.stay.startDate),
          status: 'ACTIVE',
          expiresAt: { gt: new Date() },
        },
        _sum: { guestCount: true },
      });
      if (
        (booked._sum.guestCount ?? 0) +
          held.reduce(
            (total, request) => total + request.checkoutHold.guestCount,
            0,
          ) +
          (checkoutHolds._sum.guestCount ?? 0) +
          s.stay.guestCount +
          (preserveCurrent &&
          b.packageType === 'DAY_TOUR' &&
          b.startDate.toISOString().slice(0, 10) === s.stay.startDate
            ? b.guestCount
            : 0) >
        settings.dayTourDailyCapacity
      )
        throw new ConflictException('Day tour capacity exceeded');
    }
    const candidates = await tx.accommodationUnit.findMany({
      where: {
        status: 'ACTIVE',
        accommodationTypeId: {
          in: s.package.accommodationRequirements.map(
            (r) => r.accommodationTypeId,
          ),
        },
      },
      orderBy: { id: 'asc' },
    });
    const old = b.accommodationRequirements.flatMap((r) =>
      r.unitAssignments.map((x) => x.accommodationUnitId),
    );
    for (const id of [
      ...new Set([...old, ...candidates.map((x) => x.id)]),
    ].sort())
      await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`accommodation-unit:${id}`},0))::text AS lock`;
    const live = await tx.accommodationUnit.findMany({
      where: { id: { in: candidates.map((x) => x.id) }, status: 'ACTIVE' },
      orderBy: { id: 'asc' },
    });
    const blocks = await tx.reservationUnitAssignment.findMany({
      where: {
        blocksAvailability: true,
        OR: [
          { reservationRequirement: { reservationId: { not: b.id } } },
          { bookingPaymentRequestId: { not: null } },
          { bookingChangeId: { not: null } },
        ],
        AND: [
          { startDate: { lt: new Date(s.stay.endDate) } },
          { endDate: { gt: new Date(s.stay.startDate) } },
        ],
      },
      select: { accommodationUnitId: true },
    });
    const overdue = await findOverdueOccupiedUnits(
      tx,
      s.package.accommodationRequirements.map((r) => r.accommodationTypeId),
    );
    const unavailable = new Set(
      [...blocks, ...overdue].map((x) => x.accommodationUnitId),
    );
    const chosen = s.package.accommodationRequirements.map((r) => ({
      requirement: r,
      units: live
        .filter(
          (x) =>
            x.accommodationTypeId === r.accommodationTypeId &&
            !unavailable.has(x.id),
        )
        .sort((a, c) => Number(old.includes(c.id)) - Number(old.includes(a.id)))
        .slice(0, r.quantity),
    }));
    if (chosen.some((x) => x.units.length !== x.requirement.quantity))
      throw new ConflictException('No matching units are available');
    if (!apply) return;
    await tx.reservationAccommodationRequirement.deleteMany({
      where: { reservationId: b.id },
    });
    for (const x of chosen)
      await tx.reservationAccommodationRequirement.create({
        data: {
          reservationId: b.id,
          ...x.requirement,
          unitAssignments: {
            create: x.units.map((u) => ({
              accommodationUnitId: u.id,
              startDate: new Date(s.stay.startDate),
              endDate: new Date(s.stay.endDate),
              blocksAvailability: true,
            })),
          },
        },
      });
  }
  async holdPaymentGatedAmendment(
    tx: Prisma.TransactionClient,
    b: Booking,
    snapshot: BookingPaymentSnapshot,
    c: BookingChange,
    quote: ReturnType<typeof feeQuoteSchema.parse>,
    dto: BookingDecisionDto,
    actor: string,
    fingerprint: string,
  ) {
    const settings = await this.settings.get(tx);
    const paymentDueAt = new Date(
      Date.now() + settings.bookingChangePaymentWindowMinutes * 60_000,
    );
    await this.allocation(tx, b, snapshot, false, true);
    if (this.amendmentNeedsInventoryHold(b, snapshot)) {
      const unitIds = await this.reservations.selectUnitsForSnapshot(
        tx,
        snapshot,
      );
      if (unitIds === null)
        throw new ConflictException('No matching units are available');
      if (unitIds.length)
        await tx.reservationUnitAssignment.createMany({
          data: unitIds.map((accommodationUnitId) => ({
            accommodationUnitId,
            bookingChangeId: c.id,
            startDate: new Date(snapshot.stay.startDate),
            endDate: new Date(snapshot.stay.endDate),
            blocksAvailability: true,
          })),
        });
    }
    const approved = await tx.bookingChange.update({
      where: { id: c.id },
      data: {
        status: 'AWAITING_PAYMENT',
        paymentOption: quote.paymentOption,
        paymentRequiredAmount: new Prisma.Decimal(quote.paymentShortfall),
        paymentFullAmount: new Prisma.Decimal(quote.fullPaymentAmount),
        paymentDueAt,
        approvedAt: new Date(),
        approvedByUserId: actor,
        decisionKey: dto.idempotencyKey,
        decisionFingerprint: fingerprint,
        internalReason: dto.internalReason,
        guestMessage: dto.guestMessage,
        actorUserId: actor,
      },
    });
    await this.record(tx, b, approved, actor, dto.internalReason);
    await this.notice(tx, b, approved, 'BOOKING_CHANGE_PAYMENT_REQUIRED');
    return this.response(tx, approved, true);
  }
  validateOccupants(b: Booking, s: BookingPaymentSnapshot) {
    if (s.stay.guestCount < b.occupants.length)
      throw new ConflictException(
        'Correct registered occupants before reducing guest count',
      );
    for (const o of b.occupants) {
      if (o.dateOfBirth) {
        const birth = o.dateOfBirth.toISOString().slice(0, 10);
        let age =
          Number(s.stay.startDate.slice(0, 4)) - Number(birth.slice(0, 4));
        if (s.stay.startDate.slice(5) < birth.slice(5)) age--;
        if ((age >= 18 ? 'ADULT' : 'MINOR') !== o.category)
          throw new ConflictException(
            'Correct occupant categories for the proposed date',
          );
      }
    }
  }
  async feePolicy(token: string) {
    this.enabled();
    return this.prisma.$transaction(async (tx) => {
      await this.authorize(tx, token);
      const settings = await this.settings.get(tx);
      return {
        currency: 'PHP' as const,
        bookingChangeFee: settings.bookingChangeFee.toFixed(2),
        bookingCancellationFee: settings.bookingCancellationFee.toFixed(2),
        approvalRequired: true as const,
      };
    });
  }
  quoteFor(
    b: Booking,
    kind: string,
    proposal: Prisma.JsonValue,
    configured: Prisma.Decimal,
  ) {
    const snapshot =
      kind === 'AMENDMENT'
        ? bookingPaymentSnapshotSchema.parse(proposal)
        : null;
    const payable = snapshot
      ? this.payable(b).sub(b.totalAmount).add(snapshot.pricing.totalAmount)
      : new Prisma.Decimal(0);
    const paymentOption = snapshot?.policy.fullPaymentRequired
      ? 'FULL'
      : 'DOWNPAYMENT';
    return quoteBookingFee(
      kind,
      configured,
      calculatePaymentSummary(b).netPaidAmount.sub(this.owed(b)),
      payable,
      paymentOption,
      paymentOption === 'FULL'
        ? 100
        : (snapshot?.policy.downpaymentPercentage ??
            b.depositPercentage ??
            100),
    );
  }
  submissionEligibility(
    b: Booking,
    kind: 'AMENDMENT' | 'CANCELLATION',
    proposal: BookingPaymentSnapshot | null,
    settings: {
      bookingChangeCutoffDays?: number;
      bookingCancellationCutoffDays?: number;
    },
  ) {
    const currentCheckInAt = scheduledCheckInAt(b.startDate, b.checkInTime);
    const proposedCheckInAt =
      kind === 'AMENDMENT' && proposal
        ? scheduledCheckInAt(
            proposal.stay.startDate,
            proposal.schedule?.checkInTime ?? b.checkInTime,
          )
        : undefined;
    return bookingSubmissionEligibility({
      kind,
      cutoffDays:
        kind === 'AMENDMENT'
          ? (settings.bookingChangeCutoffDays ?? 0)
          : (settings.bookingCancellationCutoffDays ?? 0),
      currentCheckInAt,
      proposedCheckInAt,
    });
  }
  validateQuote(
    b: Booking,
    kind: string,
    proposal: Prisma.JsonValue,
    saved: Prisma.JsonValue,
  ) {
    const quote = feeQuoteSchema.parse(saved);
    const current = this.quoteFor(
      b,
      kind,
      proposal,
      new Prisma.Decimal(quote.configuredFee),
    );
    if (JSON.stringify(current) !== JSON.stringify(quote))
      throw new ConflictException(
        'Financial quote changed; obtain and acknowledge a fresh preview',
      );
    return quote;
  }
  async preview(
    id: string | null,
    dto: BookingPreviewDto,
    managementToken?: string,
  ) {
    this.enabled();
    return this.prisma.$transaction(
      async (tx) => {
        const b = managementToken
          ? await this.authorize(tx, managementToken)
          : await this.staffBooking(tx, id!);
        this.eligible(b);
        let snapshot: BookingPaymentSnapshot | null = null;
        if (dto.kind === 'AMENDMENT') {
          const d = dto.details!;
          if (b.bookingType === 'ADVANCE_RESERVATION' && !d.email)
            throw new BadRequestException('Contact email is required');
          const paymentOption =
            dto.paymentOption ?? (managementToken ? 'FULL' : 'DOWNPAYMENT');
          const prepared = await this.reservations.preparePaymentRequest(
            tx,
            {
              ...d,
              email: d.email ?? undefined,
              paymentOption,
            },
            this.snapshot(b),
            { voucherAudience: managementToken ? 'PUBLIC' : 'STAFF' },
          );
          snapshot = bookingPaymentSnapshotSchema.parse({
            ...prepared.snapshot,
            policy: {
              ...prepared.snapshot.policy,
              fullPaymentRequired: paymentOption === 'FULL',
              downpaymentPercentage:
                paymentOption === 'FULL'
                  ? undefined
                  : (prepared.snapshot.policy.downpaymentPercentage ??
                    b.depositPercentage ??
                    100),
            },
          });
          this.assertAmendmentHasChanges(b, snapshot);
          this.validateOccupants(b, snapshot);
          const today = new Date(Date.now() + 28800000)
            .toISOString()
            .slice(0, 10);
          if (
            snapshot.stay.startDate !== this.snapshot(b).stay.startDate &&
            snapshot.stay.startDate < today
          )
            throw new BadRequestException(
              'New arrival dates cannot be in the past',
            );
          await this.allocation(tx, b, snapshot, false);
        }
        const net = calculatePaymentSummary(b).netPaidAmount.sub(this.owed(b));
        const payable = snapshot
          ? this.payable(b).sub(b.totalAmount).add(snapshot.pricing.totalAmount)
          : new Prisma.Decimal(0);
        const settings = await this.settings.get(tx);
        const configured = managementToken
          ? dto.kind === 'AMENDMENT'
            ? settings.bookingChangeFee
            : settings.bookingCancellationFee
          : new Prisma.Decimal(0);
        const feeQuote = quoteBookingFee(
          dto.kind,
          configured,
          net,
          payable,
          snapshot?.policy.fullPaymentRequired ? 'FULL' : 'DOWNPAYMENT',
          snapshot?.policy.downpaymentPercentage ?? b.depositPercentage ?? 100,
        );
        const submissionEligibility = this.submissionEligibility(
          b,
          dto.kind,
          snapshot,
          settings,
        );
        const previewToken = randomBytes(32).toString('hex');
        const expiresAt = new Date(Date.now() + 900000);
        await tx.bookingChangePreview.create({
          data: {
            reservationId: b.id,
            bookingVersion: b.bookingVersion,
            tokenHash: this.hash(previewToken),
            kind: dto.kind,
            proposal: snapshot ?? {},
            feeQuote,
            refundTiming:
              dto.kind === 'AMENDMENT' ? (dto.refundTiming ?? null) : null,
            guest: !!managementToken,
            expiresAt,
          },
        });
        return {
          previewToken,
          expiresAt: expiresAt.toISOString(),
          bookingVersion: b.bookingVersion,
          kind: dto.kind,
          proposal: snapshot,
          feeQuote,
          maximumRefund: feeQuote.netRefund,
          balanceDue: feeQuote.balanceDue,
          paymentOption: feeQuote.paymentOption,
          refundTiming:
            dto.kind === 'AMENDMENT' ? (dto.refundTiming ?? null) : null,
          depositPercentage: feeQuote.depositPercentage,
          requiredPayment: feeQuote.requiredPayment,
          paymentShortfall: feeQuote.paymentShortfall,
          fullPaymentAmount: feeQuote.fullPaymentAmount,
          acceptedPaymentAmounts: feeQuote.acceptedPaymentAmounts,
          refundTimingOptions:
            dto.kind === 'AMENDMENT' &&
            !new Prisma.Decimal(feeQuote.netRefund).isZero()
              ? (['NOW', 'CHECK_IN_DAY'] as ('NOW' | 'CHECK_IN_DAY')[])
              : [],
          submissionEligibility,
        };
      },
      { timeout: 10000 },
    );
  }
  async staffBooking(tx: Prisma.TransactionClient, id: string) {
    await this.lock(tx, id);
    const b = await this.booking(tx, id);
    await this.expirePaymentGatedChanges(tx, id);
    return b;
  }
  async getPreview(
    tx: Prisma.TransactionClient,
    b: Booking,
    token: string,
    guest: boolean,
  ) {
    const p = await tx.bookingChangePreview.findUnique({
      where: { tokenHash: this.hash(token) },
    });
    if (
      !p ||
      p.reservationId !== b.id ||
      p.guest !== guest ||
      p.bookingVersion !== b.bookingVersion ||
      p.expiresAt.getTime() <= Date.now()
    )
      throw new ConflictException('Preview is stale or invalid');
    return p;
  }
  fingerprint(value: unknown) {
    return this.hash(JSON.stringify(value));
  }
  async submit(token: string, dto: SubmitBookingChangeDto) {
    this.enabled();
    return this.prisma.$transaction(async (tx) => {
      const b = await this.authorize(tx, token);
      this.eligible(b);
      await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`booking-change-key:${dto.idempotencyKey}`},0))::text AS lock`;
      const fingerprint = this.fingerprint(dto);
      const existing = await tx.bookingChange.findUnique({
        where: { idempotencyKey: dto.idempotencyKey },
      });
      if (existing) {
        if (
          existing.reservationId !== b.id ||
          existing.fingerprint !== fingerprint
        )
          throw new ConflictException('Idempotency key was reused');
        return this.response(tx, existing, false);
      }
      if (
        await tx.bookingChange.count({
          where: { reservationId: b.id, status: { in: openStatuses } },
        })
      )
        throw new ConflictException(
          'Booking already has an unresolved request',
        );
      const p = await this.getPreview(tx, b, dto.previewToken, true);
      if (p.kind === 'AMENDMENT')
        this.assertAmendmentHasChanges(
          b,
          bookingPaymentSnapshotSchema.parse(p.proposal),
        );
      if (dto.acknowledgeFees !== true || !p.feeQuote)
        throw new BadRequestException(
          'A fresh fee quote and explicit acknowledgement are required',
        );
      this.validateQuote(b, p.kind, p.proposal, p.feeQuote);
      const submittedQuote = feeQuoteSchema.parse(p.feeQuote);
      if (
        p.kind === 'AMENDMENT' &&
        new Prisma.Decimal(submittedQuote.netRefund).greaterThan(0) &&
        !p.refundTiming
      )
        throw new BadRequestException(
          'Refund timing must be selected for an amendment refund',
        );
      const settings = await this.settings.get(tx);
      const submissionEligibility = this.submissionEligibility(
        b,
        p.kind as 'AMENDMENT' | 'CANCELLATION',
        p.kind === 'AMENDMENT'
          ? bookingPaymentSnapshotSchema.parse(p.proposal)
          : null,
        settings,
      );
      if (!submissionEligibility.canSubmit)
        throw new ConflictException(
          'Booking change submission window has closed',
        );
      const c = await tx.bookingChange.create({
        data: {
          reservationId: b.id,
          feeQuote: p.feeQuote,
          kind: p.kind,
          status: 'PENDING',
          source: 'GUEST',
          bookingVersion: b.bookingVersion,
          proposal: p.proposal as Prisma.InputJsonValue,
          paymentOption: submittedQuote.paymentOption,
          refundTiming: p.refundTiming ?? null,
          cutoffDays:
            p.kind === 'AMENDMENT'
              ? settings.bookingChangeCutoffDays
              : settings.bookingCancellationCutoffDays,
          cutoffAt: submissionEligibility.cutoffAt
            ? new Date(submissionEligibility.cutoffAt)
            : null,
          guestReason: dto.reason,
          idempotencyKey: dto.idempotencyKey,
          fingerprint,
        },
      });
      await this.record(tx, b, c, null, 'Guest submitted a request');
      await this.notice(tx, b, c, 'BOOKING_CHANGE_SUBMITTED');
      return this.response(tx, c, false);
    });
  }
  async list(query: BookingChangeListQueryDto, token?: string) {
    this.enabled();
    return this.prisma.$transaction(async (tx) => {
      const b = token ? await this.authorize(tx, token) : null;
      const where = {
        ...(b ? { reservationId: b.id } : {}),
        ...(query.status ? { status: query.status } : {}),
      };
      const rows = await tx.bookingChange.findMany({
        where,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        skip: (query.page - 1) * query.limit,
        take: query.limit,
      });
      return {
        data: await Promise.all(rows.map((c) => this.response(tx, c, !token))),
        page: query.page,
        limit: query.limit,
        total: await tx.bookingChange.count({ where }),
      };
    });
  }
  async dismissHold(
    reservationId: string,
    id: string,
    dto: RejectBookingChangeDto,
    actor: string,
  ) {
    this.enabled();
    const c = await this.prisma.bookingChange.findUnique({ where: { id } });
    if (!c || c.reservationId !== reservationId || c.kind !== 'REVISION_HOLD')
      throw new NotFoundException('Revision hold not found');
    return this.close(id, dto, actor);
  }
  async revisions(id: string) {
    this.enabled();
    const data = await this.prisma.bookingRevision.findMany({
      where: { reservationId: id },
      orderBy: { version: 'asc' },
    });
    return BookingRevisionsResponseDto.schema.parse({
      data: data.map((x) => ({ ...x, createdAt: x.createdAt.toISOString() })),
    });
  }
  async findOne(id: string) {
    this.enabled();
    return this.prisma.$transaction(async (tx) => {
      const c = await tx.bookingChange.findUnique({ where: { id } });
      if (!c) throw new NotFoundException('Request not found');
      return this.response(tx, c, true);
    });
  }
  async response(
    tx: Prisma.TransactionClient,
    c: BookingChange,
    staff: boolean,
  ) {
    const settlement = await tx.bookingSettlement.findUnique({
      where: { changeId: c.id },
      include: { refunds: true },
    });
    const refunded =
      settlement?.refunds
        .filter((r) => !r.voidedAt)
        .reduce((v, r) => v.add(r.amount), new Prisma.Decimal(0)) ??
      new Prisma.Decimal(0);
    return StaffBookingChangeResponseDto.schema.parse({
      id: c.id,
      reservationId: c.reservationId,
      kind: c.kind,
      status: c.status,
      source: c.source,
      bookingVersion: c.bookingVersion,
      paymentOption: c.paymentOption,
      refundTiming: c.refundTiming,
      paymentRequiredAmount: c.paymentRequiredAmount?.toFixed(2) ?? null,
      paymentFullAmount: c.paymentFullAmount?.toFixed(2) ?? null,
      paymentDueAt: c.paymentDueAt?.toISOString() ?? null,
      cutoffDays: c.cutoffDays ?? null,
      cutoffAt: c.cutoffAt?.toISOString() ?? null,
      approvedAt: c.approvedAt?.toISOString() ?? null,
      proposal:
        c.kind === 'AMENDMENT'
          ? bookingPaymentSnapshotSchema.parse(c.proposal)
          : null,
      feeQuote: c.feeQuote ?? null,
      guestReason: c.guestReason,
      guestMessage: c.guestMessage,
      createdAt: c.createdAt.toISOString(),
      decidedAt: c.decidedAt?.toISOString() ?? null,
      settlement: settlement
        ? {
            id: settlement.id,
            agreedAmount: settlement.agreedAmount.toFixed(2),
            retainedFee: settlement.retainedFee.toFixed(2),
            configuredFee: settlement.configuredFee?.toFixed(2) ?? null,
            appliedFee: settlement.appliedFee?.toFixed(2) ?? null,
            waivedFee: settlement.waivedFee?.toFixed(2) ?? null,
            refundTiming: settlement.refundTiming,
            refundDueAt: settlement.refundDueAt?.toISOString() ?? null,
            refundedAmount: refunded.toFixed(2),
            remainingAmount: settlement.agreedAmount.sub(refunded).toFixed(2),
          }
        : null,
      waiverReason: staff ? (settlement?.waiverReason ?? null) : null,
      internalReason: staff ? c.internalReason : null,
      actorUserId: staff ? c.actorUserId : null,
      approvedByUserId: staff ? c.approvedByUserId : null,
    });
  }
  async close(
    id: string,
    dto: RejectBookingChangeDto | null,
    actor: string | null,
    token?: string,
  ) {
    this.enabled();
    return this.prisma.$transaction(async (tx) => {
      const owner = await tx.bookingChange.findUnique({ where: { id } });
      if (!owner) throw new NotFoundException('Request not found');
      const b = token
        ? await this.authorize(tx, token)
        : await this.staffBooking(tx, owner.reservationId);
      if (b.id !== owner.reservationId)
        throw new NotFoundException('Request not found');
      const c = await tx.bookingChange.findUniqueOrThrow({ where: { id } });
      const status = token ? 'WITHDRAWN' : 'REJECTED';
      if (c.status === status) {
        if (
          dto &&
          (c.internalReason !== dto.internalReason ||
            c.guestMessage !== dto.guestMessage)
        )
          throw new ConflictException('Decision differs from original');
        return this.response(tx, c, !!actor);
      }
      if (!openStatuses.includes(c.status) || (token && c.source !== 'GUEST'))
        throw new ConflictException('Request is already resolved');
      if (c.status === 'AWAITING_PAYMENT')
        await tx.reservationUnitAssignment.deleteMany({
          where: { bookingChangeId: id },
        });
      const after = await tx.bookingChange.update({
        where: { id },
        data: {
          status,
          decidedAt: new Date(),
          actorUserId: actor,
          internalReason: dto?.internalReason ?? null,
          guestMessage:
            dto?.guestMessage ?? 'Your booking request was withdrawn.',
        },
      });
      await this.record(
        tx,
        b,
        after,
        actor,
        dto?.internalReason ?? 'Guest withdrew request',
      );
      await this.notice(
        tx,
        b,
        after,
        c.kind === 'REVISION_HOLD'
          ? 'BOOKING_REVISION_RESOLVED'
          : token
            ? 'BOOKING_CHANGE_WITHDRAWN'
            : 'BOOKING_CHANGE_REJECTED',
      );
      return this.response(tx, after, !!actor);
    });
  }
  async hold(id: string, dto: BookingHoldDto, actor: string) {
    this.enabled();
    return this.prisma.$transaction(async (tx) => {
      const b = await this.staffBooking(tx, id);
      this.eligible(b);
      await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`booking-change-key:${dto.idempotencyKey}`},0))::text AS lock`;
      const fingerprint = this.fingerprint(dto);
      const previous = await tx.bookingChange.findUnique({
        where: { idempotencyKey: dto.idempotencyKey },
      });
      if (previous) {
        if (
          previous.reservationId !== id ||
          previous.fingerprint !== fingerprint
        )
          throw new ConflictException('Idempotency key was reused');
        return this.response(tx, previous, true);
      }
      if (
        await tx.bookingChange.count({
          where: { reservationId: id, status: { in: openStatuses } },
        })
      )
        throw new ConflictException(
          'Booking already has an unresolved request',
        );
      const c = await tx.bookingChange.create({
        data: {
          reservationId: id,
          kind: 'REVISION_HOLD',
          status: 'AWAITING_CONTACT',
          source: 'STAFF',
          bookingVersion: b.bookingVersion,
          proposal: {},
          internalReason: dto.internalReason,
          guestMessage: dto.guestMessage,
          actorUserId: actor,
          idempotencyKey: dto.idempotencyKey,
          fingerprint,
        },
      });
      await this.record(tx, b, c, actor, dto.internalReason);
      await this.notice(tx, b, c, 'BOOKING_REVISION_HOLD');
      return this.response(tx, c, true);
    });
  }
  async completeApprovedChange(
    tx: Prisma.TransactionClient,
    b: Booking,
    c: BookingChange,
    actor: string,
    dto: DirectBookingChangeDto | BookingDecisionDto,
    fingerprint: string,
    before: Prisma.InputJsonValue,
    snapshot: BookingPaymentSnapshot | null,
    fee: Prisma.Decimal,
    configuredFee: Prisma.Decimal | undefined,
    waivedFee: Prisma.Decimal | undefined,
    agreed: Prisma.Decimal,
    refundTiming: 'NOW' | 'CHECK_IN_DAY' | null,
  ) {
    const unresolved = await tx.bookingChange.findMany({
      where: {
        reservationId: b.id,
        id: { not: c.id },
        status: { in: openStatuses },
      },
    });
    for (const other of unresolved) {
      const superseded = await tx.bookingChange.update({
        where: { id: other.id },
        data: {
          status: 'SUPERSEDED',
          decidedAt: new Date(),
          actorUserId: actor,
          internalReason: dto.internalReason,
          guestMessage:
            'Staff resolved your booking through a separate action.',
        },
      });
      await this.record(tx, b, superseded, actor, dto.internalReason);
      await this.notice(tx, b, superseded, 'BOOKING_CHANGE_SUPERSEDED');
    }
    if (snapshot) {
      this.validateOccupants(b, snapshot);
      const newIds = snapshot.extras
        .filter(
          (x) =>
            snapshot.package.id !== b.packageId ||
            !b.extras.some((old) => old.bookingExtraId === x.id),
        )
        .map((x) => x.id);
      const liveExtras = await tx.bookingExtra.findMany({
        where: { id: { in: newIds }, status: 'ACTIVE' },
        include: {
          applicablePackageTypes: { select: { packageType: true } },
        },
      });
      if (
        liveExtras.length !== newIds.length ||
        liveExtras.some(
          (x) =>
            !x.applicablePackageTypes.some(
              ({ packageType }) => packageType === snapshot.package.type,
            ),
        )
      )
        throw new ConflictException('A proposed extra is no longer available');
      if (c.status === 'AWAITING_PAYMENT') {
        await tx.reservationUnitAssignment.updateMany({
          where: { bookingChangeId: c.id },
          data: { blocksAvailability: false },
        });
      }
      await this.allocation(tx, b, snapshot, true);
      await tx.reservationUnitAssignment.deleteMany({
        where: { bookingChangeId: c.id },
      });
      await tx.reservationExtra.deleteMany({
        where: { reservationId: b.id },
      });
      await tx.reservationPackageInclusion.deleteMany({
        where: { reservationId: b.id },
      });
      const d = snapshot;
      const previousVoucher = b.voucherSnapshot
        ? voucherEvidenceSchema.parse(b.voucherSnapshot)
        : null;
      if (d.pricing.voucher && d.pricing.voucher.id !== previousVoucher?.id)
        await this.reservations.consumeVoucherForReservation(tx, d, b.id, {
          bookingChangeId: c.id,
        });
      const contactProfile = await this.profiles.findOrCreateForBooking(
        tx,
        d.contact,
        {},
      );
      await tx.reservation.update({
        where: { id: b.id },
        data: {
          guestProfileId: contactProfile.id,
          packageId: d.package.id,
          packageName: d.package.name,
          packageType: d.package.type,
          pricingMode: d.package.pricingMode,
          startDate: new Date(d.stay.startDate),
          endDate: new Date(d.stay.endDate),
          guestCount: d.stay.guestCount,
          contactFirstName: d.contact.firstName,
          contactLastName: d.contact.lastName,
          contactEmail: d.contact.email,
          contactPhone: d.contact.phone,
          specialRequests: d.specialRequests,
          packageBasePrice: d.package.basePrice,
          additionalGuestPrice: d.package.additionalGuestPrice ?? null,
          entrancePricePerGuest: d.package.entrancePricePerGuest,
          includedGuests: d.package.includedGuests,
          chargedEntranceGuestCount: d.pricing.chargedEntranceGuestCount,
          chargedAdditionalGuestCount:
            d.pricing.chargedAdditionalGuestCount ?? 0,
          pricingBreakdown: d.pricing.breakdown ?? Prisma.DbNull,
          packageSubtotal: d.pricing.packageSubtotal,
          entranceSubtotal: d.pricing.entranceSubtotal,
          additionalGuestSubtotal: d.pricing.additionalGuestSubtotal ?? '0.00',
          extrasSubtotal: d.pricing.extrasSubtotal,
          discountAmount: d.pricing.discountAmount ?? '0.00',
          voucherSnapshot: d.pricing.voucher
            ? {
                ...d.pricing.voucher,
                discountAmount: d.pricing.discountAmount ?? '0.00',
                discountAllocations: d.pricing.discountAllocations ?? [],
              }
            : Prisma.DbNull,
          totalAmount: d.pricing.totalAmount,
          checkInTime: d.schedule!.checkInTime,
          checkOutTime: d.schedule!.checkOutTime,
          paymentOption: d.policy.fullPaymentRequired ? 'FULL' : 'DOWNPAYMENT',
          requiredDepositAmount: d.policy.fullPaymentRequired
            ? d.pricing.totalAmount
            : new Prisma.Decimal(d.pricing.totalAmount)
                .mul(d.policy.downpaymentPercentage ?? 100)
                .div(100)
                .toDecimalPlaces(2),
          depositPercentage: d.policy.fullPaymentRequired
            ? 100
            : (d.policy.downpaymentPercentage ?? 100),
          bookingVersion: { increment: 1 },
          extras: {
            create: d.extras.map((x, position) => ({
              bookingExtraId: x.id,
              name: x.name,
              pricingMode: x.pricingMode,
              unitPrice: x.unitPrice,
              quantity: x.quantity,
              subtotal: x.subtotal,
              effect: x.effect,
              earlyCheckInTime: x.earlyCheckInTime,
              position,
            })),
          },
          inclusions: { create: d.package.inclusions },
        },
      });
    } else {
      await tx.reservation.update({
        where: { id: b.id },
        data: { status: 'CANCELLED', bookingVersion: { increment: 1 } },
      });
      await tx.reservationUnitAssignment.updateMany({
        where: { reservationRequirement: { reservationId: b.id } },
        data: { blocksAvailability: false },
      });
    }
    const adjustment = snapshot ? fee : this.payable(b).negated().add(fee);
    if (!adjustment.isZero())
      await tx.bookingFinancialAdjustment.create({
        data: {
          reservationId: b.id,
          changeId: c.id,
          amount: adjustment,
          kind: snapshot ? 'CHANGE_FEE' : 'CANCELLATION_SETTLEMENT',
          reason: dto.internalReason,
        },
      });
    await tx.bookingSettlement.create({
      data: {
        reservationId: b.id,
        changeId: c.id,
        agreedAmount: agreed,
        retainedFee: c.feeQuote && snapshot ? new Prisma.Decimal(0) : fee,
        configuredFee,
        appliedFee: configuredFee ? fee : undefined,
        waivedFee,
        waiverReason: dto.waiveFee ? dto.waiverReason : null,
        refundTiming: agreed.greaterThan(0) ? refundTiming : null,
        refundDueAt:
          agreed.greaterThan(0) && refundTiming === 'CHECK_IN_DAY' && snapshot
            ? new Date(`${snapshot.stay.startDate}T00:00:00+08:00`)
            : null,
        reason: dto.internalReason,
      },
    });
    const after = await this.booking(tx, b.id);
    if (
      !(await tx.bookingRevision.findUnique({
        where: {
          reservationId_version: {
            reservationId: b.id,
            version: b.bookingVersion,
          },
        },
      }))
    )
      await tx.bookingRevision.create({
        data: {
          reservationId: b.id,
          version: b.bookingVersion,
          source: 'INITIAL',
          reason: 'Initial booking snapshot',
          before,
          after: before,
        },
      });
    await tx.bookingRevision.create({
      data: {
        reservationId: b.id,
        version: after.bookingVersion,
        source: c.source,
        actorUserId: actor,
        reason: dto.internalReason,
        changeId: c.id,
        before,
        after: this.historySnapshot(after),
      },
    });
    c = await tx.bookingChange.update({
      where: { id: c.id },
      data: {
        status: 'APPROVED',
        decisionKey: dto.idempotencyKey,
        decisionFingerprint: fingerprint,
        decidedAt: new Date(),
        internalReason: dto.internalReason,
        guestMessage: dto.guestMessage,
        actorUserId: actor,
      },
    });
    if (b.contactEmail !== after.contactEmail || !snapshot)
      await tx.bookingManagement.updateMany({
        where: { reservationId: b.id },
        data: { otpHash: null, tokenHash: null, tokenExpiresAt: null },
      });
    await this.record(tx, after, c, actor, dto.internalReason);
    await this.notice(
      tx,
      after,
      c,
      snapshot ? 'BOOKING_AMENDED' : 'BOOKING_CANCELLED',
      b.contactEmail !== after.contactEmail ? b.contactEmail : null,
    );
    return this.response(tx, c, true);
  }
  async finalizePaymentGatedAmendment(
    tx: Prisma.TransactionClient,
    changeId: string,
    actor: string,
    paymentId: string,
    paymentAmount: Prisma.Decimal,
  ) {
    const c = await tx.bookingChange.findUnique({ where: { id: changeId } });
    if (!c) throw new NotFoundException('Booking change not found');
    if (c.status !== 'AWAITING_PAYMENT')
      throw new ConflictException('Booking change is not awaiting payment');
    if (!c.paymentDueAt || c.paymentDueAt.getTime() <= Date.now())
      throw new ConflictException('Booking change payment window has expired');
    if (
      !c.paymentRequiredAmount ||
      !c.paymentFullAmount ||
      (!paymentAmount.equals(c.paymentRequiredAmount) &&
        !paymentAmount.equals(c.paymentFullAmount))
    )
      throw new ConflictException(
        'Payment amount is not accepted for this change',
      );
    const b = await this.staffBooking(tx, c.reservationId);
    this.eligible(b);
    if (c.bookingVersion !== b.bookingVersion)
      throw new ConflictException('Booking changed after request submission');
    const snapshot = bookingPaymentSnapshotSchema.parse(c.proposal);
    const originalQuote = feeQuoteSchema.parse(c.feeQuote);
    const quote = this.quoteFor(
      b,
      c.kind,
      c.proposal,
      new Prisma.Decimal(originalQuote.configuredFee),
    );
    if (new Prisma.Decimal(quote.paymentShortfall).greaterThan(0))
      throw new ConflictException(
        'Payment is still insufficient for this change',
      );
    const before = this.historySnapshot(b);
    const dto: BookingDecisionDto = {
      internalReason: c.internalReason ?? 'Payment approved for booking change',
      guestMessage: c.guestMessage ?? 'Your booking change has been approved.',
      agreedRefundAmount: quote.netRefund,
      idempotencyKey: c.decisionKey ?? paymentId,
    };
    const decisionFingerprint =
      c.decisionFingerprint ?? this.fingerprint({ changeId, paymentId });
    return this.completeApprovedChange(
      tx,
      b,
      c,
      actor,
      dto,
      decisionFingerprint,
      before,
      snapshot,
      new Prisma.Decimal(quote.appliedFee),
      new Prisma.Decimal(quote.configuredFee),
      new Prisma.Decimal(0),
      new Prisma.Decimal(quote.netRefund),
      c.refundTiming,
    );
  }
  async rejectPaymentGatedAmendment(
    tx: Prisma.TransactionClient,
    changeId: string,
    actor: string,
    reason: string,
  ) {
    const c = await tx.bookingChange.findUnique({ where: { id: changeId } });
    if (!c) throw new NotFoundException('Booking change not found');
    if (c.status !== 'AWAITING_PAYMENT') return this.response(tx, c, true);
    const b = await this.booking(tx, c.reservationId);
    await tx.reservationUnitAssignment.deleteMany({
      where: { bookingChangeId: changeId },
    });
    const rejected = await tx.bookingChange.update({
      where: { id: changeId },
      data: {
        status: 'REJECTED',
        decidedAt: new Date(),
        actorUserId: actor,
        internalReason: reason,
        guestMessage: 'The payment for your booking change was rejected.',
      },
    });
    await this.record(tx, b, rejected, actor, reason);
    await this.notice(tx, b, rejected, 'BOOKING_CHANGE_REJECTED');
    return this.response(tx, rejected, true);
  }
  async apply(
    id: string | null,
    requestId: string | null,
    dto: DirectBookingChangeDto | BookingDecisionDto,
    actor: string,
    expectedKind?: string,
    actorPermissions: readonly string[] = [],
  ) {
    this.enabled();
    return this.prisma
      .$transaction(
        async (tx) => {
          const owner = requestId
            ? await tx.bookingChange.findUnique({ where: { id: requestId } })
            : null;
          if (requestId && !owner)
            throw new NotFoundException('Request not found');
          const b = await this.staffBooking(tx, owner?.reservationId ?? id!);
          await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`booking-change-key:${dto.idempotencyKey}`},0))::text AS lock`;
          const fingerprint = this.fingerprint({ ...dto, requestId });
          const previous = await tx.bookingChange.findFirst({
            where: {
              OR: [
                { idempotencyKey: dto.idempotencyKey },
                { decisionKey: dto.idempotencyKey },
              ],
            },
          });
          if (previous) {
            if (
              previous.reservationId !== b.id ||
              (previous.decisionFingerprint ?? previous.fingerprint) !==
                fingerprint
            )
              throw new ConflictException('Idempotency key was reused');
            return this.response(tx, previous, true);
          }
          if (
            !owner &&
            (await tx.bookingChange.count({
              where: { reservationId: b.id, status: { in: openStatuses } },
            }))
          )
            throw new ConflictException(
              'Booking already has an unresolved request',
            );
          let c: BookingChange;
          if (owner) {
            c = await tx.bookingChange.findUniqueOrThrow({
              where: { id: owner.id },
            });
            if (c.status === 'APPROVED') {
              if (c.decisionFingerprint !== fingerprint)
                throw new ConflictException('Decision differs from original');
              if (
                c.internalReason !== dto.internalReason ||
                c.guestMessage !== dto.guestMessage
              )
                throw new ConflictException('Decision differs from original');
              return this.response(tx, c, true);
            }
            if (c.status !== 'PENDING')
              throw new ConflictException('Request is already resolved');
          } else {
            const p = await this.getPreview(
              tx,
              b,
              (dto as DirectBookingChangeDto).previewToken,
              false,
            );
            if (p.kind !== expectedKind)
              throw new BadRequestException(
                'Preview kind does not match action',
              );
            const directSettings = await this.settings.get(tx);
            const directEligibility = this.submissionEligibility(
              b,
              p.kind as 'AMENDMENT' | 'CANCELLATION',
              p.kind === 'AMENDMENT'
                ? bookingPaymentSnapshotSchema.parse(p.proposal)
                : null,
              directSettings,
            );
            if (!directEligibility.canSubmit)
              throw new ConflictException(
                'Booking change submission window has closed',
              );
            const directQuote = p.feeQuote
              ? feeQuoteSchema.parse(p.feeQuote)
              : null;
            const directRefundTiming =
              p.kind === 'AMENDMENT'
                ? ((dto as DirectBookingChangeDto).refundTiming ?? null)
                : null;
            if (
              p.kind === 'AMENDMENT' &&
              directQuote &&
              new Prisma.Decimal(directQuote.netRefund).greaterThan(0) &&
              !directRefundTiming
            )
              throw new BadRequestException(
                'Refund timing must be selected for an amendment refund',
              );
            c = await tx.bookingChange.create({
              data: {
                reservationId: b.id,
                kind: p.kind,
                status: 'PENDING',
                internalReason: dto.internalReason,
                guestMessage: dto.guestMessage,
                actorUserId: actor,
                source: 'STAFF',
                bookingVersion: b.bookingVersion,
                proposal: p.proposal as Prisma.InputJsonValue,
                paymentOption: directQuote?.paymentOption ?? null,
                refundTiming: directRefundTiming,
                cutoffDays:
                  p.kind === 'AMENDMENT'
                    ? directSettings.bookingChangeCutoffDays
                    : directSettings.bookingCancellationCutoffDays,
                cutoffAt: directEligibility.cutoffAt
                  ? new Date(directEligibility.cutoffAt)
                  : null,
                feeQuote:
                  p.feeQuote ??
                  this.quoteFor(b, p.kind, p.proposal, new Prisma.Decimal(0)),
                idempotencyKey: dto.idempotencyKey,
                fingerprint,
              },
            });
          }
          this.eligible(b);
          if (c.bookingVersion !== b.bookingVersion)
            throw new ConflictException(
              'Booking changed after request submission',
            );
          const before = this.historySnapshot(b);
          const snapshot =
            c.kind === 'AMENDMENT'
              ? bookingPaymentSnapshotSchema.parse(c.proposal)
              : null;
          if (snapshot) this.assertAmendmentHasChanges(b, snapshot);
          if (snapshot && snapshot.stay.guestCount < b.occupants.length)
            throw new ConflictException(
              'Correct occupants before reducing guest count',
            );
          const net = calculatePaymentSummary(b).netPaidAmount.sub(
            this.owed(b),
          );
          const payable = snapshot
            ? this.payable(b)
                .sub(b.totalAmount)
                .add(snapshot.pricing.totalAmount)
            : new Prisma.Decimal(0);
          const maximum = Prisma.Decimal.max(0, net.sub(payable));
          const agreed = new Prisma.Decimal(dto.agreedRefundAmount);
          if (agreed.greaterThan(maximum))
            throw new ConflictException(
              'Agreed refund exceeds refundable excess',
            );
          let fee = maximum.sub(agreed);
          let configuredFee: Prisma.Decimal | undefined;
          let waivedFee: Prisma.Decimal | undefined;
          let paymentGateQuote: ReturnType<typeof feeQuoteSchema.parse> | null =
            null;
          if (c.feeQuote) {
            const quote = this.validateQuote(b, c.kind, c.proposal, c.feeQuote);
            configuredFee = new Prisma.Decimal(quote.configuredFee);
            if (dto.waiveFee) {
              if (
                c.source !== 'GUEST' ||
                !actorPermissions.includes('booking-fees:waive')
              )
                throw new ForbiddenException(
                  'Insufficient fee waiver permission',
                );
              if (!dto.waiverReason?.trim())
                throw new BadRequestException('Fee waiver reason is required');
            } else if (dto.waiverReason)
              throw new BadRequestException('Waiver reason requires waiveFee');
            const applied = new Prisma.Decimal(quote.appliedFee);
            fee = dto.waiveFee ? new Prisma.Decimal(0) : applied;
            waivedFee = dto.waiveFee ? applied : new Prisma.Decimal(0);
            const expected = this.quoteFor(
              b,
              c.kind,
              c.proposal,
              dto.waiveFee ? new Prisma.Decimal(0) : configuredFee,
            );
            paymentGateQuote = expected;
            if (!agreed.equals(expected.netRefund))
              throw new ConflictException(
                'Agreed refund must match the server-calculated net refund',
              );
          } else if (dto.waiveFee || dto.waiverReason) {
            throw new BadRequestException(
              'Legacy requests have no configurable fee to waive',
            );
          }
          if (
            snapshot &&
            paymentGateQuote &&
            new Prisma.Decimal(paymentGateQuote.paymentShortfall).greaterThan(0)
          )
            return this.holdPaymentGatedAmendment(
              tx,
              b,
              snapshot,
              c,
              paymentGateQuote,
              dto,
              actor,
              fingerprint,
            );
          const refundTiming =
            snapshot && c.kind === 'AMENDMENT'
              ? (c.refundTiming ??
                ('refundTiming' in dto ? (dto.refundTiming ?? null) : null))
              : null;
          if (
            snapshot &&
            paymentGateQuote &&
            new Prisma.Decimal(paymentGateQuote.netRefund).greaterThan(0) &&
            !refundTiming
          )
            throw new BadRequestException(
              'Refund timing must be selected for an amendment refund',
            );
          return this.completeApprovedChange(
            tx,
            b,
            c,
            actor,
            dto,
            fingerprint,
            before,
            snapshot,
            fee,
            configuredFee,
            waivedFee,
            agreed,
            refundTiming,
          );
        },
        { timeout: 10000 },
      )
      .catch((error: unknown) => {
        if (
          typeof error === 'object' &&
          error &&
          'code' in error &&
          error.code === 'P2004'
        )
          throw new ConflictException(
            'An accommodation unit has an overlapping assignment',
          );
        throw error;
      });
  }
  async record(
    tx: Prisma.TransactionClient,
    b: Booking,
    c: BookingChange,
    actor: string | null,
    reason: string,
  ) {
    await this.audit.record(
      {
        actorUserId: actor ?? undefined,
        action: 'BOOKING_CHANGE_RECORDED',
        targetType: 'RESERVATION',
        targetId: b.id,
        details: { changeId: c.id, kind: c.kind, status: c.status, reason },
        context: {},
      },
      tx,
    );
  }
  async notice(
    tx: Prisma.TransactionClient,
    b: Booking,
    c: BookingChange,
    type: string,
    oldEmail: string | null = null,
  ) {
    await this.notifications.bookingChange(tx, {
      reservationId: b.id,
      reference: b.bookingReference,
      changeId: c.id,
      type,
      message:
        c.guestMessage ??
        'Your booking request was recorded. The original booking remains in effect until staff approval.',
      emails: [b.contactEmail, oldEmail].filter((x): x is string => !!x),
      reviewers: type === 'BOOKING_CHANGE_SUBMITTED',
    });
  }
}

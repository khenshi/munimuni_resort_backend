import { receivingAccountSnapshotSchema } from '../settings/dto/payment-accounts.dto';
import type { PaymentMethod } from '../generated/prisma/enums';
import { Injectable, ServiceUnavailableException } from '@nestjs/common';
import { Prisma } from '../generated/prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import {
  RevenueQueryDto,
  RevenueTrendsQueryDto,
  RevenueTransactionsQueryDto,
  SalesQueryDto,
} from './dto/revenue.dto';

type Aggregate = {
  source: 'BOOKING' | 'EQUIPMENT_RENTAL';
  method: PaymentMethod;
  bucket: string;
  moneyReceived: string;
  refundsPaid: string;
  paymentCount: number;
  refundCount: number;
};
type Movement = {
  id: string;
  reference: string;
  direction: 'IN' | 'OUT';
  amount: string;
  movementAt: Date;
  source: 'BOOKING' | 'EQUIPMENT_RENTAL';
  method: PaymentMethod;
  receivingAccountId: string | null;
  receivingAccountSnapshot: Prisma.JsonValue | null;
  voidedAt: Date | null;
  paymentId: string;
  paymentReference: string;
  externalReference: string | null;
  hasEvidence: boolean;
  reservationId: string | null;
  bookingReference: string | null;
  equipmentRentalId: string | null;
  rentalReference: string | null;
};
export function revenueRange(
  query: { from?: string; to?: string },
  now = new Date(),
) {
  const today = new Date(now.getTime() + 28800000).toISOString().slice(0, 10);
  const from = query.from ?? `${today.slice(0, 7)}-01`;
  const to = query.to ?? today;
  return {
    from,
    to,
    start: new Date(`${from}T00:00:00+08:00`),
    end: new Date(Date.parse(`${to}T00:00:00+08:00`) + 86400000),
  };
}
const movements = Prisma.sql`
SELECT p.id, p.reference, 'IN'::text AS direction, p.amount, p.received_at AS "movementAt",
 CASE WHEN p.purpose = 'EQUIPMENT_RENTAL' THEN 'EQUIPMENT_RENTAL' ELSE 'BOOKING' END AS source,
 p.method::text AS method, p.voided_at AS "voidedAt", p.id AS "paymentId", p.reference AS "paymentReference", p.external_reference AS "externalReference",
 EXISTS (SELECT 1 FROM payment_evidence pe WHERE pe.payment_id = p.id) AS "hasEvidence",
 COALESCE(p.reservation_id, e.reservation_id) AS "reservationId", r.booking_reference AS "bookingReference",
 p.equipment_rental_id AS "equipmentRentalId", e.reference AS "rentalReference", p.receiving_account_id AS "receivingAccountId", p.receiving_account_snapshot AS "receivingAccountSnapshot"
FROM payments p LEFT JOIN equipment_rentals e ON e.id = p.equipment_rental_id
LEFT JOIN reservations r ON r.id = COALESCE(p.reservation_id, e.reservation_id)
UNION ALL
SELECT f.id, f.reference, 'OUT', f.amount, f.refunded_at,
 CASE WHEN p.purpose = 'EQUIPMENT_RENTAL' THEN 'EQUIPMENT_RENTAL' ELSE 'BOOKING' END,
 f.method::text, f.voided_at, p.id, p.reference, f.external_reference,
 EXISTS (SELECT 1 FROM payment_evidence pe WHERE pe.refund_id = f.id),
 COALESCE(p.reservation_id, e.reservation_id), r.booking_reference,
 p.equipment_rental_id, e.reference, NULL::uuid, NULL::jsonb
FROM payment_refunds f JOIN payments p ON p.id = f.payment_id
LEFT JOIN equipment_rentals e ON e.id = p.equipment_rental_id
LEFT JOIN reservations r ON r.id = COALESCE(p.reservation_id, e.reservation_id)`;
const zeroTotals = () => ({
  moneyReceived: '0.00',
  refundsPaid: '0.00',
  netRevenue: '0.00',
  paymentCount: 0,
  refundCount: 0,
});
function total(rows: Aggregate[]) {
  return rows.reduce((v, r) => {
    const moneyReceived = new Prisma.Decimal(v.moneyReceived).add(
      r.moneyReceived,
    );
    const refundsPaid = new Prisma.Decimal(v.refundsPaid).add(r.refundsPaid);
    return {
      moneyReceived: moneyReceived.toFixed(2),
      refundsPaid: refundsPaid.toFixed(2),
      netRevenue: moneyReceived.sub(refundsPaid).toFixed(2),
      paymentCount: v.paymentCount + r.paymentCount,
      refundCount: v.refundCount + r.refundCount,
    };
  }, zeroTotals());
}
@Injectable()
export class RevenueService {
  constructor(private readonly prisma: PrismaService) {}
  private snapshot<T>(work: (tx: Prisma.TransactionClient) => Promise<T>) {
    return this.prisma.$transaction(
      async (tx) => {
        const missing = await tx.equipmentRentalPayment.count({
          where: { ledgerPaymentId: null },
        });
        if (missing)
          throw new ServiceUnavailableException(
            'Rental ledger backfill is incomplete; reporting is unavailable',
          );
        return work(tx);
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead },
    );
  }
  private metadata(query: RevenueQueryDto, now: Date) {
    const range = revenueRange(query, now);
    return {
      currency: 'PHP' as const,
      timezone: 'Asia/Manila' as const,
      generatedAt: now.toISOString(),
      filters: {
        from: range.from,
        to: range.to,
        source: query.source,
        method: query.method ?? null,
      },
    };
  }
  private where(query: RevenueQueryDto, now: Date) {
    const r = revenueRange(query, now);
    return Prisma.sql`"movementAt" >= ${r.start} AND "movementAt" < ${r.end}
      ${query.source === 'ALL' ? Prisma.empty : Prisma.sql`AND source = ${query.source}`}
      ${query.method ? Prisma.sql`AND method = ${query.method}` : Prisma.empty}`;
  }
  private async aggregate(
    tx: Prisma.TransactionClient,
    query: RevenueQueryDto,
    now: Date,
    groupBy?: 'DAY' | 'MONTH',
  ) {
    const bucket = groupBy
      ? Prisma.sql`to_char("movementAt" AT TIME ZONE 'Asia/Manila', ${groupBy === 'DAY' ? 'YYYY-MM-DD' : 'YYYY-MM'})`
      : Prisma.sql`''::text`;
    return tx.$queryRaw<Aggregate[]>(Prisma.sql`WITH movements AS (${movements})
      SELECT source, method, ${bucket} AS bucket,
      COALESCE(sum(amount) FILTER (WHERE direction = 'IN'),0)::text AS "moneyReceived",
      COALESCE(sum(amount) FILTER (WHERE direction = 'OUT'),0)::text AS "refundsPaid",
      (count(*) FILTER (WHERE direction = 'IN'))::int AS "paymentCount",
      (count(*) FILTER (WHERE direction = 'OUT'))::int AS "refundCount"
      FROM movements WHERE ${this.where(query, now)} AND "voidedAt" IS NULL GROUP BY source, method, bucket`);
  }
  async summary(query: RevenueQueryDto) {
    const now = new Date();
    return this.snapshot(async (tx) => {
      const rows = await this.aggregate(tx, query, now);
      const [cumulative] = await tx.$queryRaw<{ net: string }[]>(
        Prisma.sql`WITH movements AS (${movements}) SELECT COALESCE(sum(CASE WHEN direction = 'IN' THEN amount ELSE -amount END),0)::text AS net FROM movements WHERE "voidedAt" IS NULL AND "movementAt" <= ${now}`,
      );
      const [owed] = await tx.$queryRaw<{ amount: string }[]>(
        Prisma.sql`SELECT COALESCE(sum(s.agreed_amount - COALESCE((SELECT sum(f.amount) FROM payment_refunds f WHERE f.settlement_id = s.id AND f.voided_at IS NULL AND f.refunded_at <= ${now}),0)),0)::text AS amount FROM booking_settlements s WHERE s.created_at <= ${now}`,
      );
      return {
        ...this.metadata(query, now),
        totals: total(rows),
        bySource: (['BOOKING', 'EQUIPMENT_RENTAL'] as const).map((source) => ({
          source,
          ...total(rows.filter((r) => r.source === source)),
        })),
        byMethod: [...new Set(rows.map((r) => r.method))]
          .sort()
          .map((method) => ({
            method,
            ...total(rows.filter((r) => r.method === method)),
          })),
        cumulative: {
          asOf: now.toISOString(),
          scope: 'ALL_SOURCES_ALL_METHODS' as const,
          netCollectedToDate: new Prisma.Decimal(cumulative.net).toFixed(2),
          outstandingAgreedRefunds: new Prisma.Decimal(owed.amount).toFixed(2),
        },
      };
    });
  }
  async trends(query: RevenueTrendsQueryDto) {
    const now = new Date();
    return this.snapshot(async (tx) => {
      const rows = await this.aggregate(tx, query, now, query.groupBy);
      const range = revenueRange(query, now);
      const buckets = new Set<string>();
      for (
        let date = Date.parse(range.from);
        date <= Date.parse(range.to);
        date += 86400000
      )
        buckets.add(
          new Date(date)
            .toISOString()
            .slice(0, query.groupBy === 'DAY' ? 10 : 7),
        );
      return {
        ...this.metadata(query, now),
        groupBy: query.groupBy,
        data: [...buckets].map((bucket) => ({
          bucket,
          ...total(rows.filter((r) => r.bucket === bucket)),
        })),
      };
    });
  }
  async transactions(query: RevenueTransactionsQueryDto) {
    const now = new Date();
    return this.snapshot(async (tx) => {
      const where = Prisma.sql`${this.where(query, now)}
        ${query.direction === 'ALL' ? Prisma.empty : Prisma.sql`AND direction = ${query.direction}`}
        ${query.status === 'ALL' ? Prisma.empty : query.status === 'ACTIVE' ? Prisma.sql`AND "voidedAt" IS NULL` : Prisma.sql`AND "voidedAt" IS NOT NULL`}`;
      const [count] = await tx.$queryRaw<{ total: number }[]>(
        Prisma.sql`WITH movements AS (${movements}) SELECT count(*)::int AS total FROM movements WHERE ${where}`,
      );
      const rows = await tx.$queryRaw<Movement[]>(
        Prisma.sql`WITH movements AS (${movements}) SELECT id, reference, direction, amount::text, "movementAt", source, method, "voidedAt", "paymentId", "paymentReference", "externalReference", "hasEvidence", "reservationId", "bookingReference", "equipmentRentalId", "rentalReference", "receivingAccountId", "receivingAccountSnapshot" FROM movements WHERE ${where} ORDER BY "movementAt" DESC, direction ASC, id ASC LIMIT ${query.limit} OFFSET ${(query.page - 1) * query.limit}`,
      );
      return {
        ...this.metadata(query, now),
        direction: query.direction,
        status: query.status,
        data: rows.map((r) => ({
          ...r,
          receivingAccountId: r.receivingAccountId ?? null,
          receivingAccountSnapshot: r.receivingAccountSnapshot
            ? receivingAccountSnapshotSchema.parse(r.receivingAccountSnapshot)
            : null,
          amount: new Prisma.Decimal(r.amount).toFixed(2),
          movementAt: r.movementAt.toISOString(),
          voidedAt: r.voidedAt?.toISOString() ?? null,
          status: r.voidedAt ? ('VOIDED' as const) : ('ACTIVE' as const),
          includedInTotals: !r.voidedAt,
        })),
        pagination: {
          page: query.page,
          limit: query.limit,
          total: count.total,
          totalPages: Math.ceil(count.total / query.limit),
        },
      };
    });
  }
  async sales(query: SalesQueryDto) {
    const now = new Date(),
      range = revenueRange(query, now);
    return this.snapshot(async (tx) => {
      const [sales] = await tx.$queryRaw<
        {
          bookingGross: string;
          discounts: string;
          booking: string;
          rental: string;
          count: number;
          legacy: number;
        }[]
      >(
        Prisma.sql`SELECT COALESCE(sum(completed_booking_sales + discount_amount),0)::text AS "bookingGross", COALESCE(sum(discount_amount),0)::text AS discounts, COALESCE(sum(completed_booking_sales),0)::text AS booking, COALESCE(sum(completed_rental_sales),0)::text AS rental, (count(*) FILTER (WHERE completed_booking_sales IS NOT NULL))::int AS count, (count(*) FILTER (WHERE completed_booking_sales IS NULL))::int AS legacy FROM reservations WHERE status = 'CHECKED_OUT' AND checked_out_at >= ${range.start} AND checked_out_at < ${range.end}`,
      );
      const [fees] = await tx.$queryRaw<{ amount: string; count: number }[]>(
        Prisma.sql`SELECT COALESCE(sum(s.retained_fee),0)::text AS amount, count(*)::int AS count FROM booking_settlements s JOIN booking_changes c ON c.id = s.change_id WHERE c.kind = 'CANCELLATION' AND c.status = 'APPROVED' AND s.created_at >= ${range.start} AND s.created_at < ${range.end}`,
      );
      return {
        currency: 'PHP' as const,
        timezone: 'Asia/Manila' as const,
        generatedAt: now.toISOString(),
        filters: { from: range.from, to: range.to },
        bookingGrossSales: new Prisma.Decimal(sales.bookingGross).toFixed(2),
        bookingDiscounts: new Prisma.Decimal(sales.discounts).toFixed(2),
        bookingSales: new Prisma.Decimal(sales.booking).toFixed(2),
        rentalSales: new Prisma.Decimal(sales.rental).toFixed(2),
        completedSales: new Prisma.Decimal(sales.booking)
          .add(sales.rental)
          .toFixed(2),
        completedStayCount: sales.count,
        retainedCancellationFees: new Prisma.Decimal(fees.amount).toFixed(2),
        cancellationCount: fees.count,
        legacyCompletedStaysWithoutSnapshot: sales.legacy,
      };
    });
  }
}

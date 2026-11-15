import { Prisma } from '../generated/prisma/client';

export const BOOKING_DATE_BLOCK_LOCK_KEY = 'booking-date-blocks:global';

export async function lockBookingDateBlocks(
  transaction: Prisma.TransactionClient,
): Promise<void> {
  await transaction.$queryRaw(
    Prisma.sql`SELECT pg_advisory_xact_lock(hashtextextended(${BOOKING_DATE_BLOCK_LOCK_KEY}, 0))::text AS lock`,
  );
}

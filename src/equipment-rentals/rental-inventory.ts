import { Prisma } from '../generated/prisma/client';

// All issuance and equipment mutation paths lock types before assets.
export async function lockEquipmentTypes(
  tx: Prisma.TransactionClient,
  ids: string[],
) {
  for (const id of [...new Set(ids)].sort()) {
    await tx.$queryRaw`SELECT id FROM equipment_types WHERE id = ${id}::uuid FOR UPDATE`;
  }
}
export async function outstandingRentalQuantity(
  tx: Pick<Prisma.TransactionClient, 'equipmentRental'>,
  equipmentTypeId: string,
) {
  const rows = await tx.equipmentRental.findMany({
    where: { equipmentTypeId, status: 'ISSUED' },
    select: { quantity: true, returnedQuantity: true },
  });
  return rows.reduce(
    (sum, row) => sum + row.quantity - row.returnedQuantity,
    0,
  );
}
export const freeRentalAssetWhere = (
  equipmentTypeId: string,
): Prisma.EquipmentAssetWhereInput => ({
  equipmentTypeId,
  status: 'AVAILABLE',
  condition: { not: 'DAMAGED' },
  rentalAssignments: { none: { occupancy: { isNot: null } } },
});

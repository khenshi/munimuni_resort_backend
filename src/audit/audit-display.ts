import type { PrismaService } from '../prisma/prisma.service';
import type { AuditAction, AuditTargetType } from './audit.constants';

type ReferenceKind =
  | 'user'
  | 'staffProfile'
  | 'role'
  | 'permission'
  | 'accommodationType'
  | 'accommodationUnit'
  | 'amenity'
  | 'package'
  | 'voucher'
  | 'bookingExtra'
  | 'equipmentType'
  | 'equipmentAsset'
  | 'reservation'
  | 'guestProfile'
  | 'payment'
  | 'paymentRefund'
  | 'paymentSubmission'
  | 'equipmentRental'
  | 'bookingPaymentRequest'
  | 'checkoutHold'
  | 'additionalCharge'
  | 'bookingChange'
  | 'paymentAccount'
  | 'housekeepingTask'
  | 'housekeepingMaterial'
  | 'materialUnit'
  | 'taskType'
  | 'materialMovement'
  | 'inventoryLocation'
  | 'bookingDateBlock';

const referenceKinds: ReferenceKind[] = [
  'user',
  'staffProfile',
  'role',
  'permission',
  'accommodationType',
  'accommodationUnit',
  'amenity',
  'package',
  'voucher',
  'bookingExtra',
  'equipmentType',
  'equipmentAsset',
  'reservation',
  'guestProfile',
  'payment',
  'paymentRefund',
  'paymentSubmission',
  'equipmentRental',
  'bookingPaymentRequest',
  'checkoutHold',
  'additionalCharge',
  'bookingChange',
  'paymentAccount',
  'housekeepingTask',
  'housekeepingMaterial',
  'materialUnit',
  'taskType',
  'materialMovement',
  'inventoryLocation',
  'bookingDateBlock',
];

type AuditLogForDisplay = {
  action: AuditAction;
  targetType: AuditTargetType;
  targetId: string | null;
  details: unknown;
};

type AuditReference = {
  path: string;
  kind: ReferenceKind;
  id: string;
};

export interface AuditDisplay {
  targetLabel: string | null;
  detailLabels: Record<string, string>;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isUuid(value: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
    value,
  );
}

function newReferenceSets(): Record<ReferenceKind, Set<string>> {
  return Object.fromEntries(
    referenceKinds.map((kind) => [kind, new Set<string>()]),
  ) as Record<ReferenceKind, Set<string>>;
}

function targetReferenceKind(
  targetType: AuditTargetType,
): ReferenceKind | null {
  switch (targetType) {
    case 'USER':
      return 'user';
    case 'ROLE':
      return 'role';
    case 'ACCOMMODATION_TYPE':
    case 'ACCOMMODATION_TYPE_MATERIAL_STANDARD':
      return 'accommodationType';
    case 'ACCOMMODATION_UNIT':
    case 'ACCOMMODATION_UNIT_MATERIAL_ADDITION':
      return 'accommodationUnit';
    case 'AMENITY':
      return 'amenity';
    case 'PACKAGE':
      return 'package';
    case 'VOUCHER':
      return 'voucher';
    case 'BOOKING_EXTRA':
      return 'bookingExtra';
    case 'EQUIPMENT_TYPE':
      return 'equipmentType';
    case 'EQUIPMENT_ASSET':
      return 'equipmentAsset';
    case 'RESERVATION':
      return 'reservation';
    case 'GUEST_PROFILE':
      return 'guestProfile';
    case 'PAYMENT':
      return 'payment';
    case 'PAYMENT_REFUND':
      return 'paymentRefund';
    case 'PAYMENT_SUBMISSION':
      return 'paymentSubmission';
    case 'EQUIPMENT_RENTAL':
      return 'equipmentRental';
    case 'BOOKING_PAYMENT_REQUEST':
      return 'bookingPaymentRequest';
    case 'CHECKOUT_HOLD':
      return 'checkoutHold';
    case 'RESERVATION_ADDITIONAL_CHARGE':
      return 'additionalCharge';
    case 'HOUSEKEEPING_TASK':
      return 'housekeepingTask';
    case 'HOUSEKEEPING_MATERIAL':
      return 'housekeepingMaterial';
    case 'HOUSEKEEPING_MATERIAL_UNIT':
      return 'materialUnit';
    case 'HOUSEKEEPING_TASK_TYPE':
      return 'taskType';
    case 'HOUSEKEEPING_MATERIAL_MOVEMENT':
      return 'materialMovement';
    case 'PAYMENT_ACCOUNT':
      return 'paymentAccount';
    case 'BOOKING_DATE_BLOCK':
      return 'bookingDateBlock';
    default:
      return null;
  }
}

function detailReferenceKind(
  key: string,
  path: string,
  action: AuditAction,
  targetType: AuditTargetType,
): ReferenceKind | null {
  const normalized = key.toLowerCase();
  if (key === 'id' && /^(before|after)(\.|$)/.test(path))
    return targetReferenceKind(targetType);
  if (
    (key === 'before' || key === 'after') &&
    action === 'HOUSEKEEPING_TASK_ASSIGNED'
  )
    return 'staffProfile';
  if (normalized === 'materialid' || normalized.endsWith('materialids'))
    return 'housekeepingMaterial';
  if (normalized === 'unitid' || normalized.endsWith('materialunitid'))
    return 'materialUnit';
  if (
    normalized === 'accommodationunitid' ||
    normalized === 'unitids' ||
    normalized.endsWith('unitids')
  )
    return 'accommodationUnit';
  if (normalized === 'tasktypeid') return 'taskType';
  if (normalized === 'housekeepingtaskid' || normalized === 'taskid')
    return 'housekeepingTask';
  if (normalized === 'reservationid') return 'reservation';
  if (normalized === 'packageid') return 'package';
  if (normalized === 'equipmenttypeid') return 'equipmentType';
  if (normalized === 'equipmentassetid') return 'equipmentAsset';
  if (
    normalized === 'sourceLocationId'.toLowerCase() ||
    normalized === 'destinationLocationId'.toLowerCase() ||
    normalized === 'locationId'.toLowerCase()
  )
    return 'inventoryLocation';
  if (
    normalized === 'paymentaccountid' ||
    normalized === 'receivingaccountid' ||
    normalized === 'payoutaccountid'
  )
    return 'paymentAccount';
  if (normalized === 'checkoutholdid') return 'checkoutHold';
  if (normalized === 'bookingchangeid' || normalized === 'changeid')
    return 'bookingChange';
  if (normalized === 'bookingdateblockid') return 'bookingDateBlock';
  if (normalized === 'additionalchargeid') return 'additionalCharge';
  if (normalized === 'roleid') return 'role';
  if (normalized === 'permissionid') return 'permission';
  if (
    normalized === 'actoruserid' ||
    normalized === 'createdbyuserid' ||
    normalized === 'userid'
  )
    return 'user';
  if (
    normalized === 'staffid' ||
    normalized === 'assignedtostaffid' ||
    normalized === 'staffprofileid'
  )
    return 'staffProfile';
  return null;
}

function collectReferences(
  value: unknown,
  path: string,
  key: string,
  action: AuditAction,
  targetType: AuditTargetType,
  references: AuditReference[],
): void {
  if (Array.isArray(value)) {
    value.forEach((item, index) =>
      collectReferences(
        item,
        `${path}[${index}]`,
        key,
        action,
        targetType,
        references,
      ),
    );
    return;
  }
  if (isRecord(value)) {
    for (const [nestedKey, nestedValue] of Object.entries(value)) {
      collectReferences(
        nestedValue,
        path ? `${path}.${nestedKey}` : nestedKey,
        nestedKey,
        action,
        targetType,
        references,
      );
    }
    return;
  }
  if (typeof value !== 'string' || !isUuid(value)) return;
  const kind = detailReferenceKind(key, path, action, targetType);
  if (kind) references.push({ path, kind, id: value });
}

function personLabel(firstName: string, lastName: string, fallback: string) {
  const name = `${firstName} ${lastName}`.trim();
  return name || fallback;
}

async function lookupLabels<T extends { id: string }>(
  ids: Set<string>,
  findMany: (ids: string[]) => Promise<T[]>,
  format: (row: T) => string,
): Promise<Map<string, string>> {
  if (ids.size === 0) return new Map();
  try {
    const rows = await findMany([...ids]);
    return new Map(rows.map((row) => [row.id, format(row)]));
  } catch {
    return new Map();
  }
}

export async function resolveAuditDisplay(
  prisma: PrismaService,
  logs: readonly AuditLogForDisplay[],
): Promise<AuditDisplay[]> {
  const ids = newReferenceSets();
  const referencesByLog = logs.map((log) => {
    const references: AuditReference[] = [];
    const targetKind = targetReferenceKind(log.targetType);
    if (targetKind && log.targetId) ids[targetKind].add(log.targetId);
    collectReferences(
      log.details,
      '',
      '',
      log.action,
      log.targetType,
      references,
    );
    for (const reference of references) ids[reference.kind].add(reference.id);
    return references;
  });

  const [
    userLabels,
    staffLabels,
    roleLabels,
    permissionLabels,
    accommodationTypeLabels,
    accommodationUnitLabels,
    amenityLabels,
    packageLabels,
    voucherLabels,
    bookingExtraLabels,
    equipmentTypeLabels,
    equipmentAssetLabels,
    reservationLabels,
    guestProfileLabels,
    paymentLabels,
    paymentRefundLabels,
    paymentSubmissionLabels,
    equipmentRentalLabels,
    bookingPaymentRequestLabels,
    checkoutHoldLabels,
    additionalChargeLabels,
    bookingChangeLabels,
    paymentAccountLabels,
    housekeepingTaskLabels,
    housekeepingMaterialLabels,
    materialUnitLabels,
    taskTypeLabels,
    materialMovementLabels,
    inventoryLocationLabels,
    bookingDateBlockLabels,
  ] = await Promise.all([
    lookupLabels(
      ids.user,
      (values) =>
        prisma.user.findMany({
          where: { id: { in: values } },
          select: { id: true, firstName: true, lastName: true, email: true },
        }),
      (row) => personLabel(row.firstName, row.lastName, row.email),
    ),
    lookupLabels(
      ids.staffProfile,
      (values) =>
        prisma.staffProfile.findMany({
          where: { id: { in: values } },
          select: {
            id: true,
            firstName: true,
            lastName: true,
            employeeNumber: true,
          },
        }),
      (row) => personLabel(row.firstName, row.lastName, row.employeeNumber),
    ),
    lookupLabels(
      ids.role,
      (values) =>
        prisma.role.findMany({
          where: { id: { in: values } },
          select: { id: true, name: true, key: true },
        }),
      (row) => `${row.name} (${row.key})`,
    ),
    lookupLabels(
      ids.permission,
      (values) =>
        prisma.permission.findMany({
          where: { id: { in: values } },
          select: { id: true, key: true },
        }),
      (row) => row.key,
    ),
    lookupLabels(
      ids.accommodationType,
      (values) =>
        prisma.accommodationType.findMany({
          where: { id: { in: values } },
          select: { id: true, name: true },
        }),
      (row) => row.name,
    ),
    lookupLabels(
      ids.accommodationUnit,
      (values) =>
        prisma.accommodationUnit.findMany({
          where: { id: { in: values } },
          select: { id: true, code: true, name: true },
        }),
      (row) => `${row.name} (${row.code})`,
    ),
    lookupLabels(
      ids.amenity,
      (values) =>
        prisma.amenity.findMany({
          where: { id: { in: values } },
          select: { id: true, name: true },
        }),
      (row) => row.name,
    ),
    lookupLabels(
      ids.package,
      (values) =>
        prisma.package.findMany({
          where: { id: { in: values } },
          select: { id: true, name: true },
        }),
      (row) => row.name,
    ),
    lookupLabels(
      ids.voucher,
      (values) =>
        prisma.voucher.findMany({
          where: { id: { in: values } },
          select: { id: true, name: true, code: true },
        }),
      (row) => `${row.name} (${row.code})`,
    ),
    lookupLabels(
      ids.bookingExtra,
      (values) =>
        prisma.bookingExtra.findMany({
          where: { id: { in: values } },
          select: { id: true, name: true },
        }),
      (row) => row.name,
    ),
    lookupLabels(
      ids.equipmentType,
      (values) =>
        prisma.equipmentType.findMany({
          where: { id: { in: values } },
          select: { id: true, name: true },
        }),
      (row) => row.name,
    ),
    lookupLabels(
      ids.equipmentAsset,
      (values) =>
        prisma.equipmentAsset.findMany({
          where: { id: { in: values } },
          select: { id: true, code: true },
        }),
      (row) => row.code,
    ),
    lookupLabels(
      ids.reservation,
      (values) =>
        prisma.reservation.findMany({
          where: { id: { in: values } },
          select: { id: true, bookingReference: true },
        }),
      (row) => row.bookingReference,
    ),
    lookupLabels(
      ids.guestProfile,
      (values) =>
        prisma.guestProfile.findMany({
          where: { id: { in: values } },
          select: { id: true, firstName: true, lastName: true },
        }),
      (row) => `${row.firstName} ${row.lastName}`.trim(),
    ),
    lookupLabels(
      ids.payment,
      (values) =>
        prisma.payment.findMany({
          where: { id: { in: values } },
          select: { id: true, reference: true },
        }),
      (row) => row.reference,
    ),
    lookupLabels(
      ids.paymentRefund,
      (values) =>
        prisma.paymentRefund.findMany({
          where: { id: { in: values } },
          select: { id: true, reference: true },
        }),
      (row) => row.reference,
    ),
    lookupLabels(
      ids.paymentSubmission,
      (values) =>
        prisma.paymentSubmission.findMany({
          where: { id: { in: values } },
          select: {
            id: true,
            reservation: { select: { bookingReference: true } },
          },
        }),
      (row) => `Payment submission · ${row.reservation.bookingReference}`,
    ),
    lookupLabels(
      ids.equipmentRental,
      (values) =>
        prisma.equipmentRental.findMany({
          where: { id: { in: values } },
          select: { id: true, reference: true },
        }),
      (row) => row.reference,
    ),
    lookupLabels(
      ids.bookingPaymentRequest,
      (values) =>
        prisma.bookingPaymentRequest.findMany({
          where: { id: { in: values } },
          select: { id: true, reference: true },
        }),
      (row) => row.reference,
    ),
    lookupLabels(
      ids.checkoutHold,
      (values) =>
        prisma.checkoutHold.findMany({
          where: { id: { in: values } },
          select: { id: true, reference: true },
        }),
      (row) => row.reference,
    ),
    lookupLabels(
      ids.additionalCharge,
      (values) =>
        prisma.reservationAdditionalCharge.findMany({
          where: { id: { in: values } },
          select: {
            id: true,
            name: true,
            reservation: { select: { bookingReference: true } },
          },
        }),
      (row) => `${row.name} · ${row.reservation.bookingReference}`,
    ),
    lookupLabels(
      ids.bookingChange,
      (values) =>
        prisma.bookingChange.findMany({
          where: { id: { in: values } },
          select: {
            id: true,
            kind: true,
            reservation: { select: { bookingReference: true } },
          },
        }),
      (row) => `${row.kind} · ${row.reservation.bookingReference}`,
    ),
    lookupLabels(
      ids.paymentAccount,
      (values) =>
        prisma.resortPaymentAccount.findMany({
          where: { id: { in: values } },
          select: { id: true, institution: true, accountName: true },
        }),
      (row) => `${row.institution} · ${row.accountName}`,
    ),
    lookupLabels(
      ids.housekeepingTask,
      (values) =>
        prisma.housekeepingTask.findMany({
          where: { id: { in: values } },
          select: {
            id: true,
            accommodationUnit: { select: { code: true, name: true } },
            taskType: { select: { code: true, name: true } },
          },
        }),
      (row) =>
        `${row.taskType?.name ?? 'Housekeeping task'} · ${row.accommodationUnit.code}`,
    ),
    lookupLabels(
      ids.housekeepingMaterial,
      (values) =>
        prisma.housekeepingMaterial.findMany({
          where: { id: { in: values } },
          select: { id: true, name: true, sku: true },
        }),
      (row) => `${row.name} (${row.sku})`,
    ),
    lookupLabels(
      ids.materialUnit,
      (values) =>
        prisma.housekeepingMaterialUnit.findMany({
          where: { id: { in: values } },
          select: { id: true, code: true, symbol: true },
        }),
      (row) => (row.symbol ? `${row.code} (${row.symbol})` : row.code),
    ),
    lookupLabels(
      ids.taskType,
      (values) =>
        prisma.housekeepingTaskType.findMany({
          where: { id: { in: values } },
          select: { id: true, code: true, name: true },
        }),
      (row) => `${row.name} (${row.code})`,
    ),
    lookupLabels(
      ids.materialMovement,
      (values) =>
        prisma.housekeepingMaterialMovement.findMany({
          where: { id: { in: values } },
          select: { id: true, type: true, reference: true },
        }),
      (row) => (row.reference ? `${row.type} · ${row.reference}` : row.type),
    ),
    lookupLabels(
      ids.inventoryLocation,
      (values) =>
        prisma.housekeepingInventoryLocation.findMany({
          where: { id: { in: values } },
          select: { id: true, name: true, key: true },
        }),
      (row) => `${row.name} (${row.key})`,
    ),
    lookupLabels(
      ids.bookingDateBlock,
      (values) =>
        prisma.bookingDateBlock.findMany({
          where: { id: { in: values } },
          select: { id: true, startDate: true, endDate: true },
        }),
      (row) =>
        `Booking block · ${dateOnly(row.startDate)} through ${dateOnly(addDays(row.endDate, -1))}`,
    ),
  ]);

  const labels: Record<ReferenceKind, Map<string, string>> = {
    user: userLabels,
    staffProfile: staffLabels,
    role: roleLabels,
    permission: permissionLabels,
    accommodationType: accommodationTypeLabels,
    accommodationUnit: accommodationUnitLabels,
    amenity: amenityLabels,
    package: packageLabels,
    voucher: voucherLabels,
    bookingExtra: bookingExtraLabels,
    equipmentType: equipmentTypeLabels,
    equipmentAsset: equipmentAssetLabels,
    reservation: reservationLabels,
    guestProfile: guestProfileLabels,
    payment: paymentLabels,
    paymentRefund: paymentRefundLabels,
    paymentSubmission: paymentSubmissionLabels,
    equipmentRental: equipmentRentalLabels,
    bookingPaymentRequest: bookingPaymentRequestLabels,
    checkoutHold: checkoutHoldLabels,
    additionalCharge: additionalChargeLabels,
    bookingChange: bookingChangeLabels,
    paymentAccount: paymentAccountLabels,
    housekeepingTask: housekeepingTaskLabels,
    housekeepingMaterial: housekeepingMaterialLabels,
    materialUnit: materialUnitLabels,
    taskType: taskTypeLabels,
    materialMovement: materialMovementLabels,
    inventoryLocation: inventoryLocationLabels,
    bookingDateBlock: bookingDateBlockLabels,
  };

  return logs.map((log, index) => {
    const targetKind = targetReferenceKind(log.targetType);
    const targetLabel =
      targetKind && log.targetId
        ? (labels[targetKind].get(log.targetId) ?? null)
        : null;
    const detailLabels: Record<string, string> = {};
    for (const reference of referencesByLog[index] ?? []) {
      const label = labels[reference.kind].get(reference.id);
      if (label) detailLabels[reference.path] = label;
    }
    return { targetLabel, detailLabels };
  });
}

function dateOnly(value: Date): string {
  return value.toISOString().slice(0, 10);
}

function addDays(value: Date, days: number): Date {
  const result = new Date(value);
  result.setUTCDate(result.getUTCDate() + days);
  return result;
}

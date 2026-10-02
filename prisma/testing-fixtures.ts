import { createHash, randomUUID } from 'node:crypto';
import { Prisma } from '../src/generated/prisma/client';

export async function seedTestingFixtures(db: Prisma.TransactionClient) {
  const actor = await db.user.findUniqueOrThrow({
    where: { email: 'manager@test.munimuni.local' },
  });
  const employee = await db.user.findUniqueOrThrow({
    where: { email: 'frontdesk@test.munimuni.local' },
  });
  const housekeeper = await db.user.findUniqueOrThrow({
    where: { email: 'housekeeping@test.munimuni.local' },
  });
  const department = await db.staffDepartment.create({
    data: { name: 'Housekeeping', housekeepingEnabled: true },
  });
  await db.staffDepartment.create({
    data: { name: 'Retired Department', active: false },
  });
  const title = await db.staffJobTitle.create({
    data: { name: 'Resort Attendant' },
  });
  await db.staffJobTitle.create({
    data: { name: 'Retired Title', active: false },
  });
  await db.departmentManager.create({
    data: { departmentId: department.id, userId: actor.id },
  });
  const staff = [];
  for (const [index, employmentType] of [
    'REGULAR',
    'PROBATIONARY',
    'CONTRACT',
    'SEASONAL',
    'PART_TIME',
  ].entries()) {
    const record = await db.staffProfile.create({
      data: {
        employeeNumber: `TEST-${index + 1}`,
        firstName: `Test ${index + 1}`,
        lastName: 'Employee',
        departmentId: department.id,
        jobTitleId: title.id,
        employmentType,
        startDate: new Date('2026-01-01'),
        status: index === 4 ? 'ENDED' : 'ACTIVE',
        endDate: index === 4 ? new Date('2026-09-01') : null,
        userId: index === 0 ? employee.id : index === 1 ? housekeeper.id : null,
      },
    });
    staff.push(record);
    await db.staffHistory.create({
      data: {
        staffId: record.id,
        version: 1,
        actorId: actor.id,
        reason: 'Test profile created',
        snapshot: {
          employeeNumber: record.employeeNumber,
          employmentType,
          status: record.status,
        },
      },
    });
  }
  for (const active of [true, false]) {
    await db.shiftTemplate.create({
      data: {
        name: active ? 'Day shift' : 'Retired night shift',
        startTime: active ? '08:00' : '22:00',
        endTime: active ? '17:00' : '06:00',
        overnight: !active,
        active,
      },
    });
  }
  const today = new Date(
    `${new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Manila' })}T00:00:00Z`,
  );
  const day = (offset: number) => new Date(today.getTime() + offset * 86400000);
  const monday = day(-((today.getUTCDay() + 6) % 7) - 7);
  const roster = await db.dutyRoster.create({
    data: {
      departmentId: department.id,
      weekStart: monday,
      version: 1,
      publishedVersion: 1,
      draft: [],
    },
  });
  for (const [index, outcome] of ['PRESENT', 'ABSENT', 'EXCUSED'].entries()) {
    const date = new Date(monday.getTime() + index * 86400000);
    const startsAt = new Date(date.getTime());
    const endsAt = new Date(date.getTime() + 9 * 3600000);
    const duty = await db.staffDuty.create({
      data: {
        staffId: staff[0].id,
        rosterId: roster.id,
        date,
        kind: 'SHIFT',
        startsAt,
        endsAt,
      },
    });
    const attendance = await db.staffAttendance.create({
      data: {
        dutyId: duty.id,
        outcome,
        actualStart: outcome === 'PRESENT' ? startsAt : null,
        actualEnd: outcome === 'PRESENT' ? endsAt : null,
        breakMinutes: outcome === 'PRESENT' ? 60 : 0,
        workedMinutes: outcome === 'PRESENT' ? 480 : 0,
      },
    });
    await db.attendanceRevision.create({
      data: {
        attendanceId: attendance.id,
        version: 1,
        actorId: actor.id,
        reason: 'Test attendance',
        snapshot: { outcome },
      },
    });
    const status = ['APPROVED', 'PENDING', 'REJECTED'][index];
    const correction = await db.attendanceCorrection.create({
      data: {
        attendanceId: attendance.id,
        baseVersion: 1,
        requestedBy: employee.id,
        proposal: {
          outcome: 'PRESENT',
          actualStart: startsAt.toISOString(),
          actualEnd: endsAt.toISOString(),
          breakMinutes: 60,
        },
        reason: 'Test correction',
        status,
        reviewedBy: status === 'PENDING' ? null : actor.id,
        reviewReason: status === 'PENDING' ? null : 'Test review',
      },
    });
    await db.hrisRequestEvent.create({
      data: {
        correctionId: correction.id,
        actorId: actor.id,
        status,
        reason: 'Test correction history',
      },
    });
  }
  await db.staffDuty.create({
    data: {
      staffId: staff[0].id,
      rosterId: roster.id,
      date: new Date(monday.getTime() + 3 * 86400000),
      kind: 'DAY_OFF',
      released: true,
    },
  });
  for (const [index, incomplete] of [false, true].entries()) {
    const date = new Date(monday.getTime() + (4 + index) * 86400000);
    const duty = await db.staffDuty.create({
      data: {
        staffId: staff[0].id,
        rosterId: roster.id,
        date,
        kind: 'SHIFT',
        startsAt: date,
        endsAt: new Date(date.getTime() + 9 * 3600000),
      },
    });
    if (incomplete)
      await db.staffAttendance.create({
        data: { dutyId: duty.id, outcome: 'PRESENT', actualStart: date },
      });
  }
  const duties = await db.staffDuty.findMany({
    where: { rosterId: roster.id },
    orderBy: { date: 'asc' },
  });
  const entries = duties.map((duty) =>
    duty.kind === 'DAY_OFF'
      ? {
          staffId: duty.staffId,
          date: duty.date.toISOString().slice(0, 10),
          kind: 'DAY_OFF',
        }
      : {
          staffId: duty.staffId,
          date: duty.date.toISOString().slice(0, 10),
          kind: 'SHIFT',
          startsAt: duty.startsAt!.toISOString(),
          endsAt: duty.endsAt!.toISOString(),
        },
  );
  await db.dutyRoster.update({
    where: { id: roster.id },
    data: { draft: entries },
  });
  await db.rosterRevision.create({
    data: {
      rosterId: roster.id,
      version: 1,
      actorId: actor.id,
      snapshot: entries,
      reason: 'Test published roster',
    },
  });
  const leaveType = await db.leaveType.create({ data: { name: 'Vacation' } });
  await db.leaveType.create({ data: { name: 'Retired Leave', active: false } });
  for (const [index, status] of [
    'PENDING',
    'APPROVED',
    'REJECTED',
    'CANCELLED',
    'WITHDRAWN',
  ].entries()) {
    const leave = await db.staffLeave.create({
      data: {
        staffId: staff[0].id,
        leaveTypeId: leaveType.id,
        leaveTypeName: leaveType.name,
        from: day(10 + index * 2),
        to: day(10 + index * 2),
        reason: 'Test leave',
        requestedBy: employee.id,
        status,
        reviewedBy: ['APPROVED', 'REJECTED', 'CANCELLED'].includes(status)
          ? actor.id
          : null,
        reviewReason: ['APPROVED', 'REJECTED', 'CANCELLED'].includes(status)
          ? 'Test review'
          : null,
      },
    });
    await db.hrisRequestEvent.create({
      data: {
        leaveId: leave.id,
        actorId: actor.id,
        status,
        reason: 'Test leave history',
      },
    });
  }
  const units = await db.accommodationUnit.findMany({
    where: { status: 'ACTIVE' },
    take: 4,
  });
  const checkedOut = await db.reservation.findFirstOrThrow({
    where: { status: 'CHECKED_OUT' },
  });
  const tasks = [];
  for (const [index, status] of [
    'PENDING',
    'IN_PROGRESS',
    'COMPLETED',
    'CANCELLED',
  ].entries()) {
    tasks.push(
      await db.housekeepingTask.create({
        data: {
          accommodationUnitId: units[index % units.length].id,
          createdByUserId: actor.id,
          assignedToStaffId: staff[1].id,
          status: status as
            'PENDING' | 'IN_PROGRESS' | 'COMPLETED' | 'CANCELLED',
          source: index === 2 ? 'CHECKOUT' : 'MANUAL',
          reservationId: index === 2 ? checkedOut.id : null,
          priority: (['LOW', 'NORMAL', 'HIGH', 'URGENT'] as const)[index],
          notes: `Test ${status.toLowerCase()} task`,
          startedAt: ['IN_PROGRESS', 'COMPLETED'].includes(status)
            ? day(-1)
            : null,
          startedByUserId: ['IN_PROGRESS', 'COMPLETED'].includes(status)
            ? actor.id
            : null,
          completedAt: status === 'COMPLETED' ? today : null,
          completedByUserId: status === 'COMPLETED' ? actor.id : null,
          cancelledAt: status === 'CANCELLED' ? today : null,
          cancelledByUserId: status === 'CANCELLED' ? actor.id : null,
          cancellationReason:
            status === 'CANCELLED' ? 'Duplicate test task' : null,
        },
      }),
    );
  }
  const material = await db.housekeepingMaterial.create({
    data: {
      sku: 'TEST-TOWEL',
      name: 'Test Towels',
      kind: 'LINEN',
      unitOfMeasure: 'piece',
      lowStockThreshold: '5',
      onHandQuantity: '10',
    },
  });
  await db.housekeepingMaterial.create({
    data: {
      sku: 'TEST-SOAP',
      name: 'Retired Soap',
      kind: 'CONSUMABLE',
      status: 'INACTIVE',
      unitOfMeasure: 'bottle',
    },
  });
  let balance = 0;
  let issueId: string | undefined;
  for (const [index, type] of (
    [
      'STOCK_IN',
      'ISSUE',
      'RETURN_TO_STOCK',
      'ADJUSTMENT_IN',
      'ADJUSTMENT_OUT',
    ] as const
  ).entries()) {
    const quantity = [10, 2, 1, 2, 1][index];
    const after =
      balance +
      (['ISSUE', 'ADJUSTMENT_OUT'].includes(type) ? -quantity : quantity);
    const movement = await db.housekeepingMaterialMovement.create({
      data: {
        type,
        createdByUserId: actor.id,
        housekeepingTaskId: ['ISSUE', 'RETURN_TO_STOCK'].includes(type)
          ? tasks[1].id
          : null,
        sourceMovementId: type === 'RETURN_TO_STOCK' ? issueId : null,
        reason: 'Test stock movement',
        idempotencyKey: randomUUID(),
        idempotencyFingerprint: createHash('sha256').update(type).digest('hex'),
        lines: {
          create: {
            materialId: material.id,
            quantity,
            beforeQuantity: balance,
            afterQuantity: after,
          },
        },
      },
    });
    if (type === 'ISSUE') issueId = movement.id;
    balance = after;
  }
  await db.housekeepingMaterial.update({
    where: { id: material.id },
    data: { onHandQuantity: balance },
  });
  const reservation = await db.reservation.findFirstOrThrow({
    where: { status: 'CHECKED_IN' },
  });
  const charge = await db.reservationAdditionalCharge.create({
    data: {
      reservationId: reservation.id,
      name: 'Test additional towel',
      quantity: 1,
      unitPrice: '100',
      subtotal: '100',
      recordedByUserId: actor.id,
    },
  });
  await db.payment.create({
    data: {
      reference: 'PAY-TEST-ADDITIONAL',
      reservationId: reservation.id,
      additionalChargeId: charge.id,
      purpose: 'RESERVATION_ADDITIONAL',
      amount: '100',
      method: 'CARD',
      receivedAt: new Date(),
      recordedByUserId: actor.id,
    },
  });
  const submission = await db.paymentSubmission.findFirstOrThrow({
    where: { status: 'REJECTED' },
  });
  const { id: submissionId, ...proof } = submission;
  void submissionId;
  await db.paymentSubmission.create({
    data: {
      ...proof,
      status: 'SUPERSEDED',
      proofProviderAssetId: 'test-superseded-proof',
      proofPublicId: 'munimuni/demo/superseded-proof',
    },
  });
  const request = await db.bookingPaymentRequest.findFirstOrThrow({
    where: { status: 'REQUIRES_RECONCILIATION' },
  });
  for (const [index, conflict] of (
    ['INVENTORY_UNAVAILABLE', 'AMOUNT_MISMATCH'] as const
  ).entries()) {
    const { id: requestId, ...data } = request;
    void requestId;
    await db.bookingPaymentRequest.create({
      data: {
        ...data,
        bookingSnapshot: data.bookingSnapshot as Prisma.InputJsonObject,
        reference: `PAYREQ-000000000000000${index + 5}`,
        conflict,
        idempotencyKey: randomUUID(),
        proofProviderAssetId: `test-conflict-${index}`,
        proofPublicId: `munimuni/demo/conflict-${index}`,
      },
    });
  }
  const equipment = await db.equipmentType.findFirstOrThrow({
    where: { trackingMode: 'INDIVIDUAL' },
  });
  const asset = await db.equipmentAsset.findFirstOrThrow({
    where: { equipmentTypeId: equipment.id, status: 'AVAILABLE' },
  });
  const fingerprint = (key: string) =>
    createHash('sha256').update(key).digest('hex');
  const issuedAt = new Date(today.getTime() - 3600000);
  const dueAt = new Date(today.getTime() + 3600000);
  const rental = await db.equipmentRental.create({
    data: {
      reference: 'RENT-TEST-OCCUPIED',
      reservationId: reservation.id,
      equipmentTypeId: equipment.id,
      equipmentTypeName: equipment.name,
      trackingMode: 'INDIVIDUAL',
      quantity: 1,
      serviceDate: today,
      openingTime: '06:00',
      cutoffTime: '17:00',
      issuedAt,
      dueAt,
      issuedByUserId: actor.id,
      idempotencyKey: randomUUID(),
      idempotencyFingerprint: fingerprint('test-occupied-rental'),
    },
  });
  await db.equipmentRentalAssetAssignment.create({
    data: {
      rentalId: rental.id,
      equipmentAssetId: asset.id,
      equipmentTypeId: equipment.id,
    },
  });
  await db.equipmentRentalAssetOccupancy.create({
    data: {
      rentalId: rental.id,
      equipmentAssetId: asset.id,
      occupiedAt: issuedAt,
    },
  });
  const initial = await db.equipmentRentalCharge.findFirstOrThrow({
    where: { kind: 'INITIAL', rental: { trackingMode: 'INDIVIDUAL' } },
  });
  for (const kind of ['INITIAL', 'EXTENSION'] as const) {
    await db.equipmentRentalCharge.create({
      data: {
        rentalId: rental.id,
        kind,
        amount: '350',
        rateSnapshot: {
          ...(initial.rateSnapshot as Prisma.InputJsonObject),
          serviceDate: today.toISOString().slice(0, 10),
          blocks: 1,
          startsAt: new Date(
            issuedAt.getTime() + (kind === 'EXTENSION' ? 3600000 : 0),
          ).toISOString(),
          dueAt: new Date(
            issuedAt.getTime() + (kind === 'EXTENSION' ? 7200000 : 3600000),
          ).toISOString(),
          quantity: 1,
          amount: '350.00',
        },
        recordedByUserId: actor.id,
        idempotencyKey: randomUUID(),
        idempotencyFingerprint: fingerprint(kind),
      },
    });
  }
  const rentalLedger = await db.payment.create({
    data: {
      reference: 'PAY-TEST-RENTAL',
      equipmentRentalId: rental.id,
      purpose: 'EQUIPMENT_RENTAL',
      amount: '700',
      method: 'BANK_TRANSFER',
      receivedAt: issuedAt,
      recordedByUserId: actor.id,
    },
  });
  await db.equipmentRentalPayment.create({
    data: {
      reference: 'RPAY-TEST-OCCUPIED',
      rentalId: rental.id,
      ledgerPaymentId: rentalLedger.id,
      amount: '700',
      method: 'BANK_TRANSFER',
      receivedAt: issuedAt,
      recordedByUserId: actor.id,
      idempotencyKey: randomUUID(),
      idempotencyFingerprint: fingerprint('test-rental-payment'),
    },
  });
  await db.payment.create({
    data: {
      reference: 'PAY-TEST-BALANCE',
      reservationId: reservation.id,
      purpose: 'RESERVATION_BALANCE',
      amount: '50',
      method: 'OTHER',
      receivedAt: new Date(),
      recordedByUserId: actor.id,
      voidedAt: new Date(),
      voidedByUserId: actor.id,
      voidReason: 'Test corrected balance payment',
    },
  });
  await db.equipmentAsset.create({
    data: {
      equipmentTypeId: equipment.id,
      code: 'TEST-POOR',
      condition: 'POOR',
      status: 'MAINTENANCE',
    },
  });
  for (const pricingMode of ['PER_DAY', 'PER_INTERVAL'] as const) {
    await db.equipmentType.create({
      data: {
        categoryId: equipment.categoryId,
        name: `Test ${pricingMode}`,
        trackingMode: 'QUANTITY',
        totalQuantity: 5,
        unavailableQuantity: 0,
        isRentable: true,
        rentalPrice: '100',
        pricingMode,
        rentalIntervalMinutes: pricingMode === 'PER_INTERVAL' ? 30 : null,
        status: 'ACTIVE',
      },
    });
  }
}

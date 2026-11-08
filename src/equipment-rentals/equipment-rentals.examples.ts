export const RENTAL_EXAMPLE = {
  id: 'ae453ebd-aec4-46bb-8329-b8d1b8b7fa80',
  reference: 'RENT-1234567890ABCDEF12345678',
  reservationId: 'a397bdf8-32ec-4d98-a6a8-48d93564934c',
  equipmentTypeId: 'a909eb13-c9a5-40b3-9d59-e6ef42c1ef38',
  equipmentTypeName: 'Kayak',
  trackingMode: 'INDIVIDUAL',
  quantity: 1,
  returnedQuantity: 0,
  status: 'ISSUED',
  serviceDate: '2026-09-13',
  openingTime: '06:00',
  cutoffTime: '17:00',
  timezone: 'Asia/Manila',
  issuedAt: '2026-09-13T08:00:00.000Z',
  dueAt: '2026-09-13T08:03:00.000Z',
  returnedAt: null,
  returnedByUserId: null,
  returnAssessment: null,
  issuedByUserId: 'd629857b-f83f-4a26-83c4-8da9ca947dc2',
  equipmentAssetIds: ['61532103-f237-4b09-883f-04c20d969e27'],
  charges: [
    {
      id: '206526f0-c03f-41f9-b279-2732f97d1666',
      kind: 'INITIAL',
      amount: '50.00',
      reason: null,
      rateSnapshot: {
        version: 1,
        timezone: 'Asia/Manila',
        serviceDate: '2026-09-13',
        openingTime: '06:00',
        cutoffTime: '17:00',
        pricingMode: 'PER_INTERVAL',
        price: '50.00',
        intervalMinutes: 3,
        blocks: 1,
        quantity: 1,
        amount: '50.00',
        startsAt: '2026-09-13T08:00:00.000Z',
        dueAt: '2026-09-13T08:03:00.000Z',
      },
    },
  ],
  payments: [
    {
      id: 'b5596fd7-49a4-470f-89c2-34f791f1998d',
      reference: 'RPay-1234567890ABCDEF12345678',
      amount: '50.00',
      method: 'CASH',
      receivingAccountId: null,
      receivingAccountSnapshot: null,
      externalReference: null,
      receivedAt: '2026-09-13T08:00:00.000Z',
      voidedAt: null,
      voidedByUserId: null,
      voidReason: null,
    },
  ],
  paymentSummary: {
    chargedAmount: '50.00',
    paidAmount: '50.00',
    balanceDue: '0.00',
  },
};
export const RENTAL_AVAILABILITY_EXAMPLE = {
  equipmentTypeId: RENTAL_EXAMPLE.equipmentTypeId,
  evaluatedAt: RENTAL_EXAMPLE.issuedAt,
  timezone: 'Asia/Manila',
  openingTime: '06:00',
  cutoffTime: '17:00',
  withinOperatingHours: true,
  rentable: true,
  trackingMode: 'INDIVIDUAL',
  availableQuantity: 2,
  rate: { pricingMode: 'PER_INTERVAL', price: '50.00', intervalMinutes: 3 },
};
export const RETURNED_RENTAL_EXAMPLE = {
  ...RENTAL_EXAMPLE,
  status: 'RETURNED',
  returnedQuantity: 1,
  returnedAt: '2026-09-13T08:03:00.000Z',
  returnedByUserId: RENTAL_EXAMPLE.issuedByUserId,
  returnAssessment: {
    assetConditions: [
      {
        equipmentAssetId: RENTAL_EXAMPLE.equipmentAssetIds[0],
        condition: 'GOOD',
      },
    ],
    damagedQuantity: 0,
    note: null,
  },
};
export const CHARGED_RENTAL_EXAMPLE = {
  ...RETURNED_RENTAL_EXAMPLE,
  returnedAt: '2026-09-13T08:05:00.000Z',
  charges: [
    ...RENTAL_EXAMPLE.charges,
    {
      id: 'e6734efe-802d-4c48-85cc-b8ee524c23c4',
      kind: 'EXTRA',
      amount: '20.00',
      reason: 'Late return',
      rateSnapshot: null,
    },
  ],
  paymentSummary: {
    chargedAmount: '70.00',
    paidAmount: '50.00',
    balanceDue: '20.00',
  },
};
export const SETTLED_RENTAL_EXAMPLE = {
  ...CHARGED_RENTAL_EXAMPLE,
  payments: [
    ...RENTAL_EXAMPLE.payments,
    {
      id: '6e5a64b5-7e6e-48bc-b13c-4b29a0245d52',
      reference: 'RPay-ABCDEF123456789012345678',
      amount: '20.00',
      method: 'CASH',
      receivingAccountId: null,
      receivingAccountSnapshot: null,
      externalReference: null,
      receivedAt: '2026-09-13T08:06:00.000Z',
      voidedAt: null,
      voidedByUserId: null,
      voidReason: null,
    },
  ],
  paymentSummary: {
    chargedAmount: '70.00',
    paidAmount: '70.00',
    balanceDue: '0.00',
  },
};
export const VOIDED_RENTAL_EXAMPLE = {
  ...RENTAL_EXAMPLE,
  payments: RENTAL_EXAMPLE.payments.map((payment) => ({
    ...payment,
    voidedAt: '2026-09-13T08:01:00.000Z',
    voidedByUserId: RENTAL_EXAMPLE.issuedByUserId,
    voidReason: 'Incorrect cash entry',
  })),
  paymentSummary: {
    chargedAmount: '50.00',
    paidAmount: '0.00',
    balanceDue: '50.00',
  },
};
export const EXTENDED_RENTAL_EXAMPLE = {
  ...RENTAL_EXAMPLE,
  dueAt: '2026-09-13T08:06:00.000Z',
  charges: [
    ...RENTAL_EXAMPLE.charges,
    {
      ...RENTAL_EXAMPLE.charges[0],
      id: 'e6734efe-802d-4c48-85cc-b8ee524c23c4',
      kind: 'EXTENSION',
      rateSnapshot: {
        ...RENTAL_EXAMPLE.charges[0].rateSnapshot,
        startsAt: RENTAL_EXAMPLE.dueAt,
        dueAt: '2026-09-13T08:06:00.000Z',
      },
    },
  ],
  payments: [
    ...RENTAL_EXAMPLE.payments,
    {
      ...RENTAL_EXAMPLE.payments[0],
      id: '6e5a64b5-7e6e-48bc-b13c-4b29a0245d52',
      reference: 'RPay-ABCDEF123456789012345678',
      receivedAt: '2026-09-13T08:01:00.000Z',
    },
  ],
  paymentSummary: {
    chargedAmount: '100.00',
    paidAmount: '100.00',
    balanceDue: '0.00',
  },
};

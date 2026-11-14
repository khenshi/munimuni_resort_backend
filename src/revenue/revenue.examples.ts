const metadata = {
  currency: 'PHP',
  timezone: 'Asia/Manila',
  generatedAt: '2026-10-05T00:00:00.000Z',
  filters: {
    from: '2026-10-01',
    to: '2026-10-05',
    source: 'ALL',
    method: null,
  },
};
const totals = {
  moneyReceived: '5000.00',
  refundsPaid: '1000.00',
  netRevenue: '4000.00',
  paymentCount: 1,
  refundCount: 1,
};
export const revenueSummaryExample = {
  ...metadata,
  totals,
  bySource: [
    { source: 'BOOKING', ...totals },
    {
      source: 'EQUIPMENT_RENTAL',
      moneyReceived: '0.00',
      refundsPaid: '0.00',
      netRevenue: '0.00',
      paymentCount: 0,
      refundCount: 0,
    },
  ],
  byMethod: [{ method: 'CASH', ...totals }],
  cumulative: {
    asOf: metadata.generatedAt,
    scope: 'ALL_SOURCES_ALL_METHODS',
    netCollectedToDate: '12000.00',
    outstandingAgreedRefunds: '500.00',
  },
};
export const revenueTrendsExample = {
  ...metadata,
  filters: { ...metadata.filters, to: '2026-10-01' },
  groupBy: 'DAY',
  data: [{ bucket: '2026-10-01', ...totals }],
};
export const revenueTransactionsExample = {
  ...metadata,
  direction: 'ALL',
  status: 'ALL',
  data: [
    {
      id: '9bd846a6-13e0-47d3-8fd8-f79bfa2215bc',
      reference: 'PAY-A1B2C3D4E5F60708',
      direction: 'IN',
      amount: '5000.00',
      movementAt: '2026-10-01T00:00:00.000Z',
      source: 'BOOKING',
      method: 'CASH',
      receivingAccountId: null,
      receivingAccountSnapshot: null,
      status: 'VOIDED',
      voidedAt: '2026-10-02T00:00:00.000Z',
      includedInTotals: false,
      paymentId: '9bd846a6-13e0-47d3-8fd8-f79bfa2215bc',
      paymentReference: 'PAY-A1B2C3D4E5F60708',
      externalReference: null,
      hasEvidence: false,
      reservationId: 'ae453ebd-aec4-46bb-8329-b8d1b8b7fa80',
      bookingReference: 'MUNI-A1B2C3D4E5F60708',
      equipmentRentalId: null,
      rentalReference: null,
    },
  ],
  pagination: { page: 1, limit: 20, total: 1, totalPages: 1 },
};
export const salesSummaryExample = {
  currency: 'PHP',
  timezone: 'Asia/Manila',
  generatedAt: metadata.generatedAt,
  filters: { from: '2026-10-01', to: '2026-10-05' },
  bookingGrossSales: '5500.00',
  bookingDiscounts: '500.00',
  bookingSales: '5000.00',
  rentalSales: '1000.00',
  completedSales: '6000.00',
  completedStayCount: 1,
  retainedCancellationFees: '500.00',
  cancellationCount: 1,
  legacyCompletedStaysWithoutSnapshot: 0,
};

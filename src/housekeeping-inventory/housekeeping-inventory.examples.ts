export const HOUSEKEEPING_MATERIAL_EXAMPLE = {
  id: '0d4a8a2e-2a18-4e1f-b7dc-f9f6c53e4e2b',
  sku: 'DET-LIQUID-01',
  name: 'Neutral floor detergent',
  description: 'Daily cleaning detergent',
  kind: 'CONSUMABLE',
  unit: {
    id: 'd1e3d1f8-b3a5-46e8-86b6-6f0d7f58e8e4',
    code: 'LITER',
    symbol: 'L',
    isActive: true,
  },
  lowStockThreshold: '5.000',
  onHandQuantity: '18.500',
  inUseQuantity: '1.500',
  holdings: [
    {
      id: 'b9f29b69-551a-4822-8838-ea1c31dfdd25',
      originMovementId: '5bc0f1e7-81d4-4c8f-8c39-91cbdc6e7e8b',
      quantity: '1.500',
      location: 'GENERAL_USE',
      accommodationUnitId: null,
      accommodationUnit: null,
      housekeepingTaskId: null,
    },
  ],
  stockState: 'IN_STOCK',
  status: 'ACTIVE',
  createdAt: '2026-09-26T04:00:00.000Z',
  updatedAt: '2026-09-26T04:00:00.000Z',
};

export const HOUSEKEEPING_MATERIAL_MOVEMENT_EXAMPLE = {
  id: '5bc0f1e7-81d4-4c8f-8c39-91cbdc6e7e8b',
  type: 'ISSUE',
  housekeepingTaskId: null,
  sourceMovementId: null,
  reference: 'Turnover cart 2026-09-26',
  reason: null,
  createdBy: {
    id: '8c79c1f8-95a4-4a0e-bb7a-02c1ec6ef9a8',
    firstName: 'Mara',
    lastName: 'Santos',
    role: 'HOUSEKEEPING',
  },
  lines: [
    {
      id: '8b05a4cc-2d9c-4f3f-9f73-4d1e42a0ac8e',
      material: {
        id: '0d4a8a2e-2a18-4e1f-b7dc-f9f6c53e4e2b',
        sku: 'DET-LIQUID-01',
        name: 'Neutral floor detergent',
        kind: 'CONSUMABLE',
        unit: {
          id: 'd1e3d1f8-b3a5-46e8-86b6-6f0d7f58e8e4',
          code: 'LITER',
          symbol: 'L',
          isActive: true,
        },
      },
      quantity: '1.500',
      beforeQuantity: '20.000',
      afterQuantity: '18.500',
      beforeInUseQuantity: '0.000',
      afterInUseQuantity: '1.500',
      sourceHolding: null,
      destinationHolding: {
        id: 'b9f29b69-551a-4822-8838-ea1c31dfdd25',
        originMovementId: '5bc0f1e7-81d4-4c8f-8c39-91cbdc6e7e8b',
        location: 'GENERAL_USE',
        accommodationUnitId: null,
        accommodationUnit: null,
        housekeepingTaskId: null,
      },
    },
  ],
  createdAt: '2026-09-26T05:00:00.000Z',
};

export const HOUSEKEEPING_MOVEMENT_REQUEST_EXAMPLES = {
  issue: {
    value: {
      type: 'ISSUE',
      idempotencyKey: 'bbbf7cf7-08b9-4136-8b2a-26c3db755d95',
      destination: {
        location: 'ROOM',
        accommodationUnitId: '349fcaa2-079b-4ebc-9b5b-38cb50dec8bb',
      },
      housekeepingTaskId: null,
      lines: [
        { materialId: HOUSEKEEPING_MATERIAL_EXAMPLE.id, quantity: '1.5' },
      ],
    },
  },
  transfer: {
    value: {
      type: 'TRANSFER',
      idempotencyKey: 'bbbf7cf7-08b9-4136-8b2a-26c3db755d95',
      destination: { location: 'LAUNDRY' },
      lines: [
        {
          materialId: '3d00fd8c-27fa-4435-bcc9-c5d635beb319',
          quantity: '1.5',
          sourceHoldingId: 'b9f29b69-551a-4822-8838-ea1c31dfdd25',
        },
      ],
    },
  },
  consume: {
    value: {
      type: 'CONSUME',
      idempotencyKey: 'bbbf7cf7-08b9-4136-8b2a-26c3db755d95',
      lines: [
        {
          materialId: HOUSEKEEPING_MATERIAL_EXAMPLE.id,
          quantity: '1',
          sourceHoldingId: 'b9f29b69-551a-4822-8838-ea1c31dfdd25',
        },
      ],
    },
  },
  return: {
    value: {
      type: 'RETURN_TO_STOCK',
      idempotencyKey: 'bbbf7cf7-08b9-4136-8b2a-26c3db755d95',
      lines: [
        {
          materialId: HOUSEKEEPING_MATERIAL_EXAMPLE.id,
          quantity: '0.5',
          sourceHoldingId: 'b9f29b69-551a-4822-8838-ea1c31dfdd25',
        },
      ],
    },
  },
  dispose: {
    value: {
      type: 'DISPOSE',
      idempotencyKey: 'bbbf7cf7-08b9-4136-8b2a-26c3db755d95',
      reason: 'Material damaged beyond repair',
      lines: [
        {
          materialId: HOUSEKEEPING_MATERIAL_EXAMPLE.id,
          quantity: '1',
          sourceHoldingId: 'b9f29b69-551a-4822-8838-ea1c31dfdd25',
        },
      ],
    },
  },
};

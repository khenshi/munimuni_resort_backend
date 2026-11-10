const stockroom = {
  id: 'cf709a86-74d4-450e-badc-e82af2f270bf',
  type: 'STOCKROOM',
  name: 'Stockroom',
  accommodationUnitId: null,
  accommodationUnit: null,
};
const general = {
  id: 'b9f29b69-551a-4822-8838-ea1c31dfdd25',
  type: 'GENERAL_USE',
  name: 'General use',
  accommodationUnitId: null,
  accommodationUnit: null,
};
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
  balances: [
    {
      id: 'a6781f42-ecfb-4716-a2af-888e528db432',
      quantity: '18.500',
      availableQuantity: '18.500',
      location: stockroom,
    },
    {
      id: 'de0b0205-2ec0-49c6-8a7b-71c08c3c992d',
      quantity: '1.500',
      availableQuantity: '1.500',
      location: general,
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
  reference: 'Turnover cart',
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
        id: HOUSEKEEPING_MATERIAL_EXAMPLE.id,
        sku: HOUSEKEEPING_MATERIAL_EXAMPLE.sku,
        name: HOUSEKEEPING_MATERIAL_EXAMPLE.name,
        kind: HOUSEKEEPING_MATERIAL_EXAMPLE.kind,
        unit: HOUSEKEEPING_MATERIAL_EXAMPLE.unit,
      },
      quantity: '1.500',
      beforeQuantity: '20.000',
      afterQuantity: '18.500',
      beforeInUseQuantity: '0.000',
      afterInUseQuantity: '1.500',
      sourceLocation: stockroom,
      destinationLocation: general,
    },
  ],
  createdAt: '2026-09-26T05:00:00.000Z',
};
const command = {
  idempotencyKey: 'bbbf7cf7-08b9-4136-8b2a-26c3db755d95',
  lines: [{ materialId: HOUSEKEEPING_MATERIAL_EXAMPLE.id, quantity: '1.5' }],
};
export const HOUSEKEEPING_MOVEMENT_REQUEST_EXAMPLES = {
  issue: {
    value: { ...command, type: 'ISSUE', destinationLocationId: general.id },
  },
  transfer: {
    value: {
      ...command,
      type: 'TRANSFER',
      sourceLocationId: general.id,
      destinationLocationId: '8902cf7c-4fbe-4984-8293-c591dbe89442',
    },
  },
  consume: {
    value: { ...command, type: 'CONSUME', sourceLocationId: general.id },
  },
  return: {
    value: {
      ...command,
      type: 'RETURN_TO_STOCK',
      sourceLocationId: general.id,
    },
  },
  dispose: {
    value: {
      ...command,
      type: 'DISPOSE',
      sourceLocationId: general.id,
      reason: 'Damaged beyond repair',
    },
  },
};

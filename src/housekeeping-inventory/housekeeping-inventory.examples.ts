export const HOUSEKEEPING_MATERIAL_EXAMPLE = {
  id: '0d4a8a2e-2a18-4e1f-b7dc-f9f6c53e4e2b',
  sku: 'DET-LIQUID-01',
  name: 'Neutral floor detergent',
  description: 'Daily cleaning detergent',
  kind: 'CONSUMABLE',
  unitOfMeasure: 'LITER',
  lowStockThreshold: '5.000',
  onHandQuantity: '18.500',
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
        unitOfMeasure: 'LITER',
      },
      quantity: '1.500',
      beforeQuantity: '20.000',
      afterQuantity: '18.500',
    },
  ],
  createdAt: '2026-09-26T05:00:00.000Z',
};

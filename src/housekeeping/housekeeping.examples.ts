export const HOUSEKEEPING_TASK_EXAMPLE = {
  id: 'a6b4b1c3-1ebf-4f5f-9d4c-018d6dcfef6a',
  version: 1,
  source: 'CHECKOUT',
  status: 'PENDING',
  priority: 'NORMAL',
  taskType: {
    id: 'd0b9a9aa-b3ec-4d18-b8af-d7c21fc6db5d',
    code: 'POST_CHECKOUT',
    name: 'Post-Checkout Cleaning',
  },
  materials: [],
  dispositions: [],
  notes: 'Turnover cleaning after checkout',
  cancellationReason: null,
  accommodationUnit: {
    id: '1c0a8b6e-1e8e-4fc9-9f44-96b0af2b7de6',
    code: 'DLX-01',
    name: 'Deluxe Room 1',
    status: 'ACTIVE',
    accommodationType: {
      id: 'e36f6f15-ef1a-4ec1-8f9e-0a5ce9a9b0aa',
      name: 'Deluxe Room',
    },
  },
  reservation: {
    id: 'f33b6e04-64f1-4cc8-a468-57f92ca4c66a',
    bookingReference: 'MUNI-20260926-ABCD',
    status: 'CHECKED_OUT',
  },
  assignedTo: null,
  needsReassignment: false,
  createdBy: {
    id: 'a2b8f1e0-0d11-4d07-9fd5-1bf2c8ce4c14',
    firstName: 'Front',
    lastName: 'Desk',
    role: 'FRONT_DESK',
  },
  startedAt: null,
  startedBy: null,
  completedAt: null,
  completedBy: null,
  cancelledAt: null,
  cancelledBy: null,
  createdAt: '2026-09-26T08:00:00.000Z',
  updatedAt: '2026-09-26T08:00:00.000Z',
} as const;

export const HOUSEKEEPING_ASSIGNEE_EXAMPLE = {
  id: 'bf2af353-2a7a-44d2-8714-926f991c20d1',
  employeeNumber: 'MM-041',
  firstName: 'Sample',
  lastName: 'Housekeeper',
  department: {
    id: '71095af5-d69a-4791-8f8d-4f1d740a8f18',
    name: 'Housekeeping',
  },
  jobTitle: {
    id: '8b6b2216-629e-4898-895e-c594b386af00',
    name: 'Room Attendant',
  },
  openTaskCount: 2,
  currentShift: {
    startsAt: '2026-10-01T00:00:00.000Z',
    endsAt: '2026-10-01T09:00:00.000Z',
  },
  availabilityWarnings: [],
} as const;

import { BadRequestException, ConflictException } from '@nestjs/common';
import { Prisma } from '../generated/prisma/client';
import { PackagePriceRulesService } from './package-price-rules.service';
import { priceRuleShape } from './dto/package-price-rules.dto';

const actor = {
  sub: 'user',
  sid: 'session',
  type: 'access' as const,
  role: 'ADMIN',
  permissions: [],
  mustChangePassword: false,
};
const base = {
  name: 'Sunday',
  unit: 'PER_GUEST' as const,
  amount: '250.00',
  kind: 'WEEKDAY' as const,
  dayOfWeek: 'SUNDAY' as const,
  status: 'ACTIVE' as const,
};
const record = {
  id: 'rule',
  packageId: 'package',
  ...base,
  amount: new Prisma.Decimal('250'),
  dayOfWeek: 0,
  startDate: null,
  endDate: null,
  createdAt: new Date('2026-01-01T00:00:00Z'),
  updatedAt: new Date('2026-01-01T00:00:00Z'),
};

describe('package price rules', () => {
  const tx = {
    $queryRaw: jest.fn(),
    package: { findUnique: jest.fn() },
    packagePriceRule: {
      findFirst: jest.fn(),
      findMany: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
    },
  };
  const db = {
    ...tx,
    $transaction: jest.fn((fn: (tx: unknown) => unknown) => fn(tx)),
  };
  const audit = { record: jest.fn() };
  const cache = {
    afterCommit: jest.fn((_families, work: () => unknown) => work()),
  };
  const service = new PackagePriceRulesService(
    db as never,
    audit as never,
    cache as never,
  );
  beforeEach(() => {
    jest.clearAllMocks();
    tx.package.findUnique.mockResolvedValue({
      type: 'DAY_TOUR',
      pricingMode: 'PER_PERSON',
    });
    tx.packagePriceRule.findMany.mockResolvedValue([]);
    tx.packagePriceRule.findFirst.mockResolvedValue(record);
    tx.packagePriceRule.create.mockResolvedValue(record);
  });
  it('validates bounded and unbounded rule shapes', () => {
    expect(priceRuleShape.safeParse(base).success).toBe(true);
    expect(
      priceRuleShape.safeParse({
        ...base,
        startDate: '2026-01-02',
        endDate: '2026-01-02',
      }).success,
    ).toBe(false);
    expect(
      priceRuleShape.safeParse({
        ...base,
        kind: 'DATE_RANGE',
        startDate: '2026-01-01',
        endDate: '2026-01-02',
      }).success,
    ).toBe(false);
    expect(
      priceRuleShape.safeParse({
        ...base,
        kind: 'DATE_RANGE',
        dayOfWeek: null,
        startDate: '2026-01-01',
        endDate: '2026-01-02',
      }).success,
    ).toBe(true);
  });
  it('creates a compatible rule and records the audit', async () => {
    await expect(
      service.create(actor, 'package', base, {}),
    ).resolves.toMatchObject({ amount: '250.00', dayOfWeek: 'SUNDAY' });
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'PACKAGE_PRICE_RULE_CREATED' }),
      tx,
    );
    expect(cache.afterCommit).toHaveBeenCalledTimes(1);
  });
  it('rejects incompatible units and overlapping active rules', async () => {
    await expect(
      service.create(actor, 'package', { ...base, unit: 'PER_NIGHT' }, {}),
    ).rejects.toBeInstanceOf(BadRequestException);
    tx.packagePriceRule.findMany.mockResolvedValue([record]);
    await expect(
      service.create(actor, 'package', base, {}),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(audit.record).not.toHaveBeenCalled();
  });
  it('requires a reason for deactivation and leaves unchanged updates unaudited', async () => {
    await expect(
      service.update(actor, 'package', 'rule', { status: 'INACTIVE' }, {}),
    ).rejects.toBeInstanceOf(BadRequestException);
    await expect(
      service.update(actor, 'package', 'rule', { name: 'Sunday' }, {}),
    ).resolves.toMatchObject({ name: 'Sunday' });
    expect(tx.packagePriceRule.update).not.toHaveBeenCalled();
    expect(audit.record).not.toHaveBeenCalled();
  });
  it('validates the merged shape and rejects conflicting reactivation', async () => {
    await expect(
      service.update(actor, 'package', 'rule', { kind: 'DATE_RANGE' }, {}),
    ).rejects.toBeInstanceOf(BadRequestException);
    tx.packagePriceRule.findFirst.mockResolvedValue({
      ...record,
      status: 'INACTIVE',
    });
    tx.packagePriceRule.findMany.mockResolvedValue([record]);
    await expect(
      service.update(actor, 'package', 'rule', { status: 'ACTIVE' }, {}),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(tx.packagePriceRule.update).not.toHaveBeenCalled();
  });
  it('audits deactivation and reactivation with the correct action', async () => {
    tx.packagePriceRule.update.mockResolvedValue({
      ...record,
      status: 'INACTIVE',
    });
    await service.update(
      actor,
      'package',
      'rule',
      { status: 'INACTIVE', reason: 'Season ended' },
      {},
    );
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'PACKAGE_PRICE_RULE_DEACTIVATED',
        details: expect.objectContaining({ reason: 'Season ended' }) as unknown,
      }),
      tx,
    );
    tx.packagePriceRule.findFirst.mockResolvedValue({
      ...record,
      status: 'INACTIVE',
    });
    tx.packagePriceRule.update.mockResolvedValue(record);
    await service.update(actor, 'package', 'rule', { status: 'ACTIVE' }, {});
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'PACKAGE_PRICE_RULE_REACTIVATED' }),
      tx,
    );
  });
});

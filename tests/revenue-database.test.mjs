import assert from 'node:assert/strict';
import { spawn, execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { RevenueService } = require('../dist/revenue/revenue.service.js');
const {
  RevenueQueryDto,
  RevenueTrendsQueryDto,
  RevenueTransactionsQueryDto,
  SalesQueryDto,
} = require('../dist/revenue/dto/revenue.dto.js');
assert(process.argv.includes('--isolated'));
const container = process.argv[process.argv.indexOf('--container') + 1];
assert(/^munimuni-revenue-test-[a-z0-9-]+$/.test(container));
assert.equal(
  execFileSync(
    'docker',
    [
      'inspect',
      '--format',
      '{{ index .Config.Labels "codex.revenue-test" }}',
      container,
    ],
    { encoding: 'utf8' },
  ).trim(),
  'true',
);
const databaseIndex = process.argv.indexOf('--database');
const database =
  databaseIndex < 0 ? 'revenue_test' : process.argv[databaseIndex + 1];
assert(/^revenue_test[0-9]*$/.test(database));
const child = spawn(
  'docker',
  [
    'exec',
    '-i',
    container,
    'psql',
    '-XqAt',
    '-U',
    'postgres',
    '-d',
    database,
    '-v',
    'ON_ERROR_STOP=1',
  ],
  { stdio: ['pipe', 'pipe', 'pipe'] },
);
let pending,
  output = '',
  errors = '';
child.stdout.on('data', (data) => {
  output += String(data);
  if (pending && output.includes(pending.marker)) {
    const result = output.slice(0, output.indexOf(pending.marker)).trim();
    output = output
      .slice(output.indexOf(pending.marker) + pending.marker.length)
      .replace(/^\r?\n/, '');
    const resolve = pending.resolve;
    pending = undefined;
    resolve(result);
  }
});
child.stderr.on('data', (data) => {
  errors += String(data);
});
child.on('exit', (code) => {
  if (pending) pending.reject(new Error(`psql ${code}: ${errors}`));
});
function sql(statement) {
  assert(!pending, 'Database checks must be sequential');
  return new Promise((resolve, reject) => {
    const marker = `done_${randomUUID()}`;
    pending = { marker, resolve, reject };
    child.stdin.write(`${statement}\n\\echo ${marker}\n`);
  });
}
function literal(v) {
  if (v === null) return 'NULL';
  if (typeof v === 'number') return String(v);
  const value = v instanceof Date ? v.toISOString() : String(v);
  return `'${value.replaceAll("'", "''")}'`;
}
async function raw(query) {
  const args = query.values.length
    ? `(${query.values.map(literal).join(',')})`
    : '';
  const result = JSON.parse(
    await sql(
      `PREPARE revenue_query AS SELECT COALESCE(json_agg(row_to_json(result)), '[]'::json) FROM (${query.text}) result; EXECUTE revenue_query ${args}; DEALLOCATE revenue_query;`,
    ),
  );
  return result.map((row) => {
    for (const key of ['movementAt', 'voidedAt'])
      if (row[key]) row[key] = new Date(row[key]);
    return row;
  });
}
const tx = {
  $queryRaw: raw,
  equipmentRentalPayment: {
    count: async () =>
      Number(
        await sql(
          'SELECT count(*) FROM equipment_rental_payments WHERE ledger_payment_id IS NULL;',
        ),
      ),
  },
};
const prisma = {
  $transaction: async (fn, options) => {
    assert.equal(options.isolationLevel, 'RepeatableRead');
    await sql('SAVEPOINT report;');
    try {
      const result = await fn(tx);
      await sql('RELEASE SAVEPOINT report;');
      return result;
    } catch (error) {
      await sql('ROLLBACK TO SAVEPOINT report;');
      throw error;
    }
  },
};
const service = new RevenueService(prisma);
const uid = randomUUID(),
  packageId = randomUUID(),
  guestId = randomUUID(),
  rid = randomUUID(),
  paymentId = randomUUID(),
  refundId = randomUUID();
const categoryId = randomUUID(),
  typeId = randomUUID(),
  rentalId = randomUUID(),
  rentalPaymentId = randomUUID();
try {
  await sql('BEGIN ISOLATION LEVEL REPEATABLE READ;');
  await sql(`
INSERT INTO users(id,email,password_hash,first_name,last_name,role_id,updated_at) SELECT '${uid}','${uid}@example.test','test','Test','Actor',id,now() FROM roles WHERE key='FINANCE';
INSERT INTO packages(id,name,slug,type,pricing_mode,base_price,included_guests,max_guests,updated_at) VALUES('${packageId}','${packageId}','${packageId}','DAY_TOUR','FIXED',100,1,10,now());
INSERT INTO guest_profiles(id,first_name,last_name,phone,updated_at) VALUES('${guestId}','Test','Guest','+639171234567',now());
INSERT INTO reservations(id,booking_reference,guest_profile_id,package_id,package_name,package_type,pricing_mode,start_date,end_date,guest_count,contact_first_name,contact_last_name,contact_email,contact_phone,package_subtotal,entrance_subtotal,total_amount,deposit_percentage,required_deposit_amount,check_in_time,check_out_time,status,confirmed_at,created_at,updated_at)
VALUES('${rid}','MUNI-${randomUUID().replaceAll('-', '').slice(0, 16).toUpperCase()}','${guestId}','${packageId}','Test','DAY_TOUR','FIXED','2026-10-01','2026-10-02',1,'Test','Guest','private@example.test','+639171234567',100,0,100,100,100,'08:00','17:00','CONFIRMED','2026-10-01T00:00Z','2026-09-30T00:00Z',now());
INSERT INTO equipment_categories(id,name,updated_at) VALUES('${categoryId}','${categoryId}',now());
INSERT INTO equipment_types(id,category_id,name,tracking_mode,total_quantity,unavailable_quantity,updated_at) VALUES('${typeId}','${categoryId}','${typeId}','QUANTITY',10,0,now());
INSERT INTO equipment_rentals(id,reference,reservation_id,equipment_type_id,equipment_type_name,tracking_mode,quantity,service_date,opening_time,cutoff_time,issued_at,due_at,issued_by_user_id,idempotency_key,idempotency_fingerprint,updated_at)
VALUES('${rentalId}','RNT-${randomUUID().slice(0, 8)}','${rid}','${typeId}','Test','QUANTITY',1,'2026-10-01','06:00','17:00','2026-10-01T00:00Z','2026-10-01T01:00Z','${uid}','${randomUUID()}','${'a'.repeat(64)}',now());
INSERT INTO payments(id,reference,reservation_id,amount,method,received_at,recorded_by_user_id) VALUES('${paymentId}','PAY-${randomUUID().slice(0, 8)}','${rid}',100.10,'CASH','2026-09-30T16:00Z','${uid}');
INSERT INTO payments(id,reference,equipment_rental_id,purpose,amount,method,received_at,recorded_by_user_id) VALUES('${rentalPaymentId}','PAY-${randomUUID().slice(0, 8)}','${rentalId}','EQUIPMENT_RENTAL',50.20,'CASH','2026-10-01T01:00Z','${uid}');
INSERT INTO equipment_rental_payments(id,reference,rental_id,amount,method,received_at,recorded_by_user_id,idempotency_key,idempotency_fingerprint,ledger_payment_id) VALUES('${randomUUID()}','RNP-${randomUUID().slice(0, 8)}','${rentalId}',50.20,'CASH','2026-10-01T01:00Z','${uid}','${randomUUID()}','${'a'.repeat(64)}','${rentalPaymentId}');
INSERT INTO payment_refunds(id,reference,payment_id,amount,method,reason,refunded_at,recorded_by_user_id) VALUES('${refundId}','REF-${randomUUID().slice(0, 8)}','${paymentId}',20.30,'BANK_TRANSFER','Test','2026-10-02T00:00Z','${uid}');
`);
  const quotedChangeId = randomUUID();
  await sql(`INSERT INTO booking_changes(id,reservation_id,kind,status,source,booking_version,proposal,fee_quote,idempotency_key,fingerprint) VALUES('${quotedChangeId}','${rid}','AMENDMENT','REJECTED','GUEST',0,'{}','{"version":1,"configuredFee":"200.00"}','${randomUUID()}','${'a'.repeat(64)}');
DO $$ BEGIN BEGIN UPDATE booking_changes SET fee_quote='{}' WHERE id='${quotedChangeId}'; RAISE EXCEPTION 'Expected immutable fee quote'; EXCEPTION WHEN raise_exception THEN IF SQLERRM='Expected immutable fee quote' THEN RAISE; END IF; END; END $$;
DO $$ BEGIN BEGIN UPDATE resort_settings SET booking_change_fee=-1 WHERE id=1; RAISE EXCEPTION 'Expected nonnegative fee'; EXCEPTION WHEN check_violation THEN NULL; END; END $$;`);
  const query = RevenueQueryDto.schema.parse({
    from: '2026-10-01',
    to: '2026-10-03',
  });
  const summary = await service.summary(query);
  assert.deepEqual(summary.totals, {
    moneyReceived: '150.30',
    refundsPaid: '20.30',
    netRevenue: '130.00',
    paymentCount: 2,
    refundCount: 1,
  });
  assert.equal(
    summary.bySource.find((r) => r.source === 'EQUIPMENT_RENTAL').moneyReceived,
    '50.20',
  );
  const trends = await service.trends(
    RevenueTrendsQueryDto.schema.parse({ ...query, groupBy: 'DAY' }),
  );
  assert.deepEqual(
    trends.data.map((r) => r.netRevenue),
    ['150.30', '-20.30', '0.00'],
  );
  const outgoing = await service.summary(
    RevenueQueryDto.schema.parse({ ...query, method: 'BANK_TRANSFER' }),
  );
  assert.equal(outgoing.totals.netRevenue, '-20.30');
  assert.equal(outgoing.cumulative.netCollectedToDate, '130.00');
  await sql(
    `UPDATE payments SET voided_at=now(), voided_by_user_id='${uid}', void_reason='Correction' WHERE id='${rentalPaymentId}';`,
  );
  const corrected = await service.summary(query);
  assert.equal(corrected.totals.netRevenue, '79.80');
  const history = await service.transactions(
    RevenueTransactionsQueryDto.schema.parse({ ...query, limit: 1 }),
  );
  assert.equal(history.pagination.total, 3);
  const voids = await service.transactions(
    RevenueTransactionsQueryDto.schema.parse({ ...query, status: 'VOIDED' }),
  );
  assert.equal(voids.data[0].includedInTotals, false);
  assert.equal(voids.data[0].amount, '50.20');
  await sql(
    `UPDATE reservations SET status='CHECKED_OUT', checked_in_at='2026-10-01T00:00Z', checked_in_by_user_id='${uid}', checked_out_by_user_id='${uid}', checked_out_at='2026-10-03T00:00Z', completed_booking_sales=100, completed_rental_sales=50 WHERE id='${rid}';`,
  );
  const sales = await service.sales(
    SalesQueryDto.schema.parse({ from: query.from, to: query.to }),
  );
  assert.equal(sales.completedSales, '150.00');
  await sql(
    `DO $$ BEGIN BEGIN UPDATE reservations SET completed_booking_sales=999 WHERE id='${rid}'; RAISE EXCEPTION 'Expected immutable snapshot'; EXCEPTION WHEN raise_exception THEN IF SQLERRM='Expected immutable snapshot' THEN RAISE; END IF; END; END $$;`,
  );
  await sql(
    `UPDATE payment_refunds SET voided_at=now(), voided_by_user_id='${uid}', void_reason='Correction' WHERE id='${refundId}';`,
  );
  assert.equal(
    (
      await service.sales(
        SalesQueryDto.schema.parse({ from: query.from, to: query.to }),
      )
    ).completedSales,
    '150.00',
  );
  assert.equal((await service.summary(query)).totals.netRevenue, '100.10');
  assert.equal(
    await sql(
      "SELECT string_agg(p.key,',' ORDER BY p.key) FROM role_permissions rp JOIN roles r ON r.id=rp.role_id JOIN permissions p ON p.id=rp.permission_id WHERE r.key='FINANCE';",
    ),
    'revenue:read',
  );
  process.stdout.write(
    'PostgreSQL revenue queries, decimal reconciliation, rental de-duplication, void history, payout-method filtering, Manila buckets, Finance grants and immutable sales: PASS\n',
  );
} finally {
  if (!child.exitCode && !child.killed) await sql('ROLLBACK;');
  child.stdin.end('\\q\n');
}

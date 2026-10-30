import 'dotenv/config';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { Pool, neonConfig } from '@neondatabase/serverless';

assert(process.argv.includes('--development'), 'Requires --development');
assert(process.env.DIRECT_URL, 'DIRECT_URL is required');
assert(
  process.env.TEST_DATABASE_RESET_TARGET,
  'TEST_DATABASE_RESET_TARGET is required',
);

const directUrl = new URL(process.env.DIRECT_URL);
const target = `${directUrl.hostname}${directUrl.pathname}`;
assert.equal(target, process.env.TEST_DATABASE_RESET_TARGET);
neonConfig.webSocketConstructor = WebSocket;

const migrations = [
  '20261030000000_booking_cutoff_settings',
  '20261030010000_booking_change_payment_gate_schema',
  '20261030020000_booking_change_payment_window',
  '20261030030000_booking_refund_timing',
];
const testStartDate = '2400-01-01';
const testEndDate = '2400-01-03';
const pool = new Pool({ connectionString: process.env.DIRECT_URL });
const sleep = (milliseconds) =>
  new Promise((resolve) => setTimeout(resolve, milliseconds));
const rollback = (client) => client.query('ROLLBACK').catch(() => undefined);
const results = [];

async function insertAssignment(client, id, bookingChangeId, unitId) {
  await client.query(
    `INSERT INTO reservation_unit_assignments
      (id, booking_change_id, accommodation_unit_id, start_date, end_date, blocks_availability)
     VALUES ($1::uuid, $2::uuid, $3::uuid, $4::date, $5::date, TRUE)`,
    [id, bookingChangeId, unitId, testStartDate, testEndDate],
  );
}

async function insertBookingChange(
  client,
  id,
  reservationId,
  idempotencyKey,
  status,
) {
  await client.query(
    `INSERT INTO booking_changes
      (id, reservation_id, kind, status, source, booking_version, proposal, idempotency_key, fingerprint)
     VALUES ($1::uuid, $2::uuid, 'AMENDMENT', $3, 'STAFF', 0, '{}'::jsonb, $4::uuid, $5)`,
    [id, reservationId, status, idempotencyKey, 'f'.repeat(64)],
  );
}

async function insertOpenChange(client, id, reservationId, idempotencyKey) {
  return insertBookingChange(
    client,
    id,
    reservationId,
    idempotencyKey,
    'PENDING',
  );
}

async function main() {
  const metadata = await pool.query(
    `SELECT current_database() AS database, current_schema() AS schema`,
  );
  assert.equal(metadata.rows[0].database, directUrl.pathname.slice(1));

  const applied = await pool.query(
    `SELECT migration_name
       FROM _prisma_migrations
      WHERE migration_name = ANY($1::text[])
        AND finished_at IS NOT NULL`,
    [migrations],
  );
  assert.deepEqual(
    applied.rows.map((row) => row.migration_name).sort(),
    [...migrations].sort(),
  );
  results.push('all booking-change migrations are applied');

  const references = await pool.query(
    `SELECT
       (SELECT id FROM accommodation_units ORDER BY id LIMIT 1) AS unit_id,
       (SELECT r.id
          FROM reservations r
          LEFT JOIN booking_changes c
            ON c.reservation_id = r.id
           AND c.status IN ('PENDING', 'AWAITING_CONTACT', 'AWAITING_PAYMENT')
         WHERE c.id IS NULL
         ORDER BY r.id
         LIMIT 1) AS reservation_id`,
  );
  const reference = references.rows[0];
  for (const key of ['unit_id', 'reservation_id'])
    assert(reference[key], `Missing disposable fixture reference: ${key}`);

  const owner = await pool.connect();
  try {
    await owner.query('BEGIN');
    await assert.rejects(
      owner.query(
        `INSERT INTO reservation_unit_assignments
          (id, accommodation_unit_id, start_date, end_date, blocks_availability)
          VALUES ($1::uuid, $2::uuid, $3::date, $4::date, TRUE)`,
        [randomUUID(), reference.unit_id, '2400-01-10', '2400-01-12'],
      ),
      (error) => error.code === '23514',
    );
    await owner.query('ROLLBACK');
  } finally {
    owner.release();
  }
  results.push('assignment owner constraint rejects unowned rows');

  const first = await pool.connect();
  const second = await pool.connect();
  const assignmentId = randomUUID();
  const assignmentChangeId = randomUUID();
  const contenderChangeId = randomUUID();
  try {
    await first.query('BEGIN');
    await insertBookingChange(
      first,
      assignmentChangeId,
      reference.reservation_id,
      randomUUID(),
      'EXPIRED',
    );
    await insertAssignment(
      first,
      assignmentId,
      assignmentChangeId,
      reference.unit_id,
    );
    await second.query('BEGIN');
    await second.query("SET LOCAL statement_timeout = '5000ms'");
    await insertBookingChange(
      second,
      contenderChangeId,
      reference.reservation_id,
      randomUUID(),
      'EXPIRED',
    );
    const contender = insertAssignment(
      second,
      randomUUID(),
      contenderChangeId,
      reference.unit_id,
    ).then(
      () => undefined,
      (error) => error,
    );
    await sleep(100);
    await first.query('COMMIT');
    const assignmentError = await contender;
    assert.equal(assignmentError?.code, '23P01');
    await second.query('ROLLBACK');
  } finally {
    await rollback(first);
    await rollback(second);
    await pool.query('DELETE FROM reservation_unit_assignments WHERE id = $1', [
      assignmentId,
    ]);
    await pool.query('DELETE FROM booking_changes WHERE id = $1', [
      assignmentChangeId,
    ]);
    first.release();
    second.release();
  }
  results.push(
    'concurrent overlapping proposed assignments serialize and reject the loser',
  );

  const openFirst = randomUUID();
  const openSecond = randomUUID();
  const firstKey = randomUUID();
  const secondKey = randomUUID();
  const openClient = await pool.connect();
  const contenderClient = await pool.connect();
  try {
    await openClient.query('BEGIN');
    await insertOpenChange(
      openClient,
      openFirst,
      reference.reservation_id,
      firstKey,
    );
    await contenderClient.query('BEGIN');
    await contenderClient.query("SET LOCAL statement_timeout = '5000ms'");
    const contender = insertOpenChange(
      contenderClient,
      openSecond,
      reference.reservation_id,
      secondKey,
    ).then(
      () => undefined,
      (error) => error,
    );
    await sleep(100);
    await openClient.query('COMMIT');
    const changeError = await contender;
    assert.equal(changeError?.code, '23505');
    await contenderClient.query('ROLLBACK');
  } finally {
    await rollback(openClient);
    await rollback(contenderClient);
    await pool.query('DELETE FROM booking_changes WHERE id = $1', [openFirst]);
    openClient.release();
    contenderClient.release();
  }
  results.push(
    'concurrent open booking changes serialize and reject the loser',
  );

  process.stdout.write(`${JSON.stringify({ target, results }, null, 2)}\n`);
  process.stdout.write('Booking-change database verification passed.\n');
}

main()
  .catch((error) => {
    process.stderr.write(`${error?.message ?? error}\n`);
    process.exitCode = 1;
  })
  .finally(() => pool.end());

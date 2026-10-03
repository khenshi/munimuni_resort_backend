import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';

const container = process.env.PAYMENT_EVIDENCE_TEST_CONTAINER;
if (!container) throw new Error('PAYMENT_EVIDENCE_TEST_CONTAINER is required');
function docker(args, input) {
  const result = spawnSync('docker', args, { input, encoding: 'utf8' });
  if (result.error) throw result.error;
  return result;
}
const label = docker([
  'inspect',
  '--format',
  '{{ index .Config.Labels "codex.payment-evidence-test" }}',
  container,
]);
assert.equal(label.status, 0, 'Test container must exist');
assert.equal(
  label.stdout.trim(),
  'true',
  'Only a labelled disposable evidence test container is allowed',
);
function sql(database, statement, expectFailure = false) {
  const result = docker(
    [
      'exec',
      '-i',
      container,
      'psql',
      '-U',
      'postgres',
      '-d',
      database,
      '-v',
      'ON_ERROR_STOP=1',
      '-X',
      '-q',
      '-t',
      '-A',
    ],
    statement,
  );
  if (expectFailure) {
    assert.notEqual(result.status, 0, 'Expected the operation to fail');
    return result.stderr;
  }
  assert.equal(result.status, 0, result.stderr);
  return result.stdout.trim();
}
const migration = readFileSync(
  new URL(
    '../prisma/migrations/20261003020000_normalize_payment_evidence/migration.sql',
    import.meta.url,
  ),
  'utf8',
);
const recovery = readFileSync(
  new URL(
    '../docs/database-recovery/restore-payment-proof-columns.sql',
    import.meta.url,
  ),
  'utf8',
);
const original = 'evidence_test';
assert.equal(
  sql(original, 'SELECT count(*) > 0 FROM payment_submissions;'),
  't',
  'Run the normalized testing reset first',
);
const snapshot = `SELECT jsonb_build_object(
  'payments', (SELECT jsonb_agg(to_jsonb(p) ORDER BY id) FROM payments p),
  'submissions', (SELECT jsonb_agg(to_jsonb(s) ORDER BY id) FROM payment_submissions s),
  'requests', (SELECT jsonb_agg(to_jsonb(r) ORDER BY id) FROM booking_payment_requests r),
  'evidence', (SELECT jsonb_agg(to_jsonb(e) ORDER BY id) FROM payment_evidence e)
)::text;`;
const baseline = sql(original, snapshot);
for (const [constraint, owners] of [
  ['payment_evidence_owner_check', 'NULL, NULL, NULL'],
  [
    'payment_evidence_request_owner_check',
    '(SELECT id FROM booking_payment_requests LIMIT 1), (SELECT id FROM payment_submissions LIMIT 1), NULL',
  ],
]) {
  const error = sql(
    original,
    `INSERT INTO payment_evidence(id, booking_payment_request_id, payment_submission_id, payment_id, provider_asset_id, public_id, format, mime_type, width, height, size_bytes) VALUES(gen_random_uuid(), ${owners}, gen_random_uuid()::text, 'private-test', 'png', 'image/png', 1, 1, 1);`,
    true,
  );
  assert.match(error, new RegExp(constraint));
}
assert.match(
  sql(
    original,
    `INSERT INTO payment_evidence(id, payment_submission_id, provider_asset_id, public_id, format, mime_type, width, height, size_bytes) VALUES(gen_random_uuid(), (SELECT id FROM payment_submissions LIMIT 1), gen_random_uuid()::text, 'private-test', 'png', 'image/png', 1, 1, 1);`,
    true,
  ),
  /payment_evidence_payment_submission_id_key/,
);
assert.equal(
  sql(original, snapshot),
  baseline,
  'Rejected ownership writes must leave all records intact',
);

for (const database of [
  'evidence_missing',
  'evidence_conflict',
  'evidence_wrong_payment',
  'evidence_invalid_metadata',
  'evidence_legacy',
])
  sql('postgres', `DROP DATABASE IF EXISTS ${database} WITH (FORCE);`);
sql('postgres', 'CREATE DATABASE evidence_legacy TEMPLATE evidence_test;');
sql('evidence_legacy', recovery);
assert.equal(
  sql(
    'evidence_legacy',
    `SELECT count(*) FROM information_schema.columns WHERE table_name IN ('booking_payment_requests', 'payment_submissions') AND column_name LIKE 'proof_%';`,
  ),
  '14',
);
sql(
  'evidence_legacy',
  `BEGIN;
DROP TRIGGER payment_submission_evidence_compatibility ON payment_submissions;
DROP FUNCTION sync_payment_submission_evidence();
DELETE FROM payment_evidence WHERE payment_submission_id IS NOT NULL;
ALTER TABLE payment_evidence DROP CONSTRAINT payment_evidence_owner_check;
ALTER TABLE payment_evidence DROP CONSTRAINT payment_evidence_request_owner_check;
ALTER TABLE payment_evidence DROP CONSTRAINT payment_evidence_metadata_check;
ALTER TABLE payment_evidence DROP COLUMN payment_submission_id;
ALTER TABLE payment_evidence ADD CONSTRAINT payment_evidence_owner_check CHECK(payment_id IS NOT NULL OR booking_payment_request_id IS NOT NULL);
COMMIT;`,
);
const legacySnapshot = `SELECT jsonb_build_object(
 'payments', (SELECT jsonb_agg(to_jsonb(p) ORDER BY id) FROM payments p),
 'submissions', (SELECT jsonb_agg(to_jsonb(s) ORDER BY id) FROM payment_submissions s),
 'requests', (SELECT jsonb_agg(to_jsonb(r) ORDER BY id) FROM booking_payment_requests r),
 'evidence', (SELECT jsonb_agg(to_jsonb(e) ORDER BY id) FROM payment_evidence e)
)::text;`;
for (const [database, damage, message] of [
  [
    'evidence_missing',
    'DELETE FROM payment_evidence WHERE booking_payment_request_id = (SELECT id FROM booking_payment_requests LIMIT 1);',
    /Booking request evidence is missing/,
  ],
  [
    'evidence_conflict',
    'UPDATE payment_submissions SET proof_provider_asset_id = (SELECT provider_asset_id FROM payment_evidence LIMIT 1) WHERE id = (SELECT id FROM payment_submissions LIMIT 1);',
    /provider identifier conflicts/,
  ],
  [
    'evidence_invalid_metadata',
    "UPDATE payment_submissions SET proof_mime_type = 'application/pdf' WHERE id = (SELECT id FROM payment_submissions LIMIT 1);",
    /payment_evidence_metadata_check/,
  ],
  [
    'evidence_wrong_payment',
    "UPDATE payment_submissions s SET payment_id = (SELECT p.id FROM payments p LEFT JOIN payment_evidence e ON e.payment_id = p.id WHERE p.reservation_id <> s.reservation_id AND e.id IS NULL LIMIT 1) WHERE s.status = 'APPROVED';",
    /payment links are inconsistent/,
  ],
]) {
  sql('postgres', `CREATE DATABASE ${database} TEMPLATE evidence_legacy;`);
  sql(database, damage);
  const before = sql(database, legacySnapshot);
  assert.match(sql(database, migration, true), message);
  assert.equal(
    sql(database, legacySnapshot),
    before,
    'Failed migration must preserve all records',
  );
  assert.equal(
    sql(
      database,
      `SELECT count(*) FROM information_schema.columns WHERE table_name = 'payment_evidence' AND column_name = 'payment_submission_id';`,
    ),
    '0',
    'Failed migration must roll back schema changes',
  );
}
const ledgerBefore = sql(
  'evidence_legacy',
  'SELECT jsonb_agg(to_jsonb(p) ORDER BY id)::text FROM payments p;',
);
const evidenceBefore = sql(
  'evidence_legacy',
  'SELECT jsonb_agg(to_jsonb(e) ORDER BY id)::text FROM payment_evidence e;',
);
sql('evidence_legacy', migration);
assert.equal(
  sql(
    'evidence_legacy',
    'SELECT jsonb_agg(to_jsonb(p) ORDER BY id)::text FROM payments p;',
  ),
  ledgerBefore,
);
assert.equal(
  sql(
    'evidence_legacy',
    "SELECT jsonb_agg(to_jsonb(e) - 'payment_submission_id' ORDER BY id)::text FROM payment_evidence e WHERE payment_submission_id IS NULL;",
  ),
  evidenceBefore,
);
assert.equal(
  sql(
    'evidence_legacy',
    'SELECT count(*) FROM payment_submissions s LEFT JOIN payment_evidence e ON e.payment_submission_id = s.id WHERE e.id IS NULL OR e.payment_id IS DISTINCT FROM s.payment_id OR e.created_at IS DISTINCT FROM s.submitted_at;',
  ),
  '0',
);
assert.equal(
  sql(
    'evidence_legacy',
    "SELECT count(*) FROM information_schema.columns WHERE table_name IN ('booking_payment_requests', 'payment_submissions') AND column_name LIKE 'proof_%';",
  ),
  '0',
);
sql('evidence_legacy', recovery);
sql(
  'evidence_legacy',
  "UPDATE payment_submissions SET payment_id = NULL, status = 'REJECTED', rejection_reason = 'Recovery verification' WHERE status = 'APPROVED';",
);
assert.equal(
  sql(
    'evidence_legacy',
    'SELECT count(*) FROM payment_submissions s JOIN payment_evidence e ON e.payment_submission_id = s.id WHERE e.payment_id IS DISTINCT FROM s.payment_id;',
  ),
  '0',
  'Recovery trigger must synchronize older backend writes',
);
assert.equal(
  sql(original, snapshot),
  baseline,
  'Migration/recovery tests must leave the seeded test database intact',
);
process.stdout.write(
  'Evidence ownership, backfill preservation, migration rejection/rollback, and recovery checks passed.\n',
);

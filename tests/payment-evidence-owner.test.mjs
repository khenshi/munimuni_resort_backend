import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const container = process.env.EVIDENCE_OWNER_TEST_CONTAINER;
if (!container) throw new Error('EVIDENCE_OWNER_TEST_CONTAINER is required');
const label = spawnSync(
  'docker',
  [
    'inspect',
    '--format',
    '{{ index .Config.Labels "codex.evidence-owner-test" }}',
    container,
  ],
  { encoding: 'utf8' },
);
assert.equal(label.status, 0, label.stderr);
assert.equal(label.stdout.trim(), 'true');
const migration = readFileSync(
  new URL(
    '../prisma/migrations/20261004000000_booking_changes/migration.sql',
    import.meta.url,
  ),
  'utf8',
);
const constraint = migration.match(
  /ALTER TABLE payment_evidence DROP CONSTRAINT payment_evidence_owner_check;\s*ALTER TABLE payment_evidence ADD CONSTRAINT payment_evidence_owner_check CHECK \([\s\S]*?\n\);/,
)?.[0];
assert.ok(constraint);
const setup = `BEGIN;
CREATE TEMP TABLE payment_evidence (
 payment_id uuid, booking_payment_request_id uuid, payment_submission_id uuid, refund_id uuid,
 CONSTRAINT payment_evidence_owner_check CHECK (
 payment_id IS NOT NULL OR booking_payment_request_id IS NOT NULL OR payment_submission_id IS NOT NULL),
 CONSTRAINT payment_evidence_request_owner_check CHECK (
 booking_payment_request_id IS NULL OR payment_submission_id IS NULL)
);
INSERT INTO payment_evidence VALUES
 (gen_random_uuid(), NULL, NULL, NULL),
 (NULL, gen_random_uuid(), NULL, NULL),
 (NULL, NULL, gen_random_uuid(), NULL),
 (gen_random_uuid(), NULL, gen_random_uuid(), NULL),
 (gen_random_uuid(), gen_random_uuid(), NULL, NULL);
`;
function sql(statement) {
  return spawnSync(
    'docker',
    [
      'exec',
      '-i',
      container,
      'psql',
      '-U',
      'postgres',
      '-d',
      'evidence_owner_test',
      '-v',
      'ON_ERROR_STOP=1',
      '-X',
      '-q',
      '-t',
      '-A',
    ],
    { input: statement, encoding: 'utf8' },
  );
}

test('original constraint rejects existing submission-only evidence', () => {
  const original = constraint.replace(
    ' OR payment_submission_id IS NOT NULL',
    '',
  );
  const result = sql(`${setup}${original}\nROLLBACK;`);
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /payment_evidence_owner_check/);
});

test('fixed constraint preserves existing evidence and enforces all ownership combinations', () => {
  const preserved = sql(
    `${setup}${constraint}\nSELECT count(*) FROM payment_evidence;\nROLLBACK;`,
  );
  assert.equal(preserved.status, 0, preserved.stderr);
  assert.equal(preserved.stdout.trim(), '5');
  for (let mask = 0; mask < 16; mask++) {
    const [payment, request, submission, refund] = [1, 2, 4, 8].map((bit) =>
      Boolean(mask & bit),
    );
    const allowed = refund
      ? !payment && !request && !submission
      : (payment || request || submission) && !(request && submission);
    const values = [payment, request, submission, refund].map((present) =>
      present ? 'gen_random_uuid()' : 'NULL',
    );
    const result = sql(
      `${setup}${constraint}\nINSERT INTO payment_evidence VALUES (${values.join(', ')});\nROLLBACK;`,
    );
    assert.equal(
      result.status === 0,
      allowed,
      `Ownership mask ${mask}: ${result.stderr}`,
    );
    if (!allowed)
      assert.match(
        result.stderr,
        /payment_evidence_(owner|request_owner)_check/,
      );
  }
});

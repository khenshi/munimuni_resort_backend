import assert from 'node:assert/strict';
import test from 'node:test';
import { createRequire } from 'node:module';
import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import {
  mkdtempSync,
  readdirSync,
  cpSync,
  writeFileSync,
  rmSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { resolve, join } from 'node:path';

const require = createRequire(import.meta.url);
const container = process.env.PAYMENT_ACCOUNTS_TEST_CONTAINER;
assert.ok(
  container,
  'Set PAYMENT_ACCOUNTS_TEST_CONTAINER to an approved disposable PostgreSQL container',
);
function docker(args) {
  const result = spawnSync('docker', args, { encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr);
  return result.stdout.trim();
}
assert.equal(
  docker([
    'inspect',
    '--format',
    '{{ index .Config.Labels "codex.payment-accounts-test" }}',
    container,
  ]),
  'true',
);
const address = docker(['port', container, '5432/tcp']);
assert.match(address, /^127\.0\.0\.1:\d+$/);
const databaseName = `payment_accounts_test_${randomUUID().replaceAll('-', '')}`;
docker(['exec', container, 'createdb', '-U', 'postgres', databaseName]);
const url = `postgresql://postgres:payment-accounts-test-only@${address}/${databaseName}`;
const adapterPath = process.env.PAYMENT_ACCOUNTS_TEST_PG_ADAPTER_PATH;
assert.ok(
  adapterPath,
  'Set PAYMENT_ACCOUNTS_TEST_PG_ADAPTER_PATH to an existing external @prisma/adapter-pg installation',
);
assert.equal(
  require(join(adapterPath, 'package.json')).version,
  require('@prisma/client/package.json').version,
);
const { PrismaPg } = require(adapterPath);
const { PrismaClient } = require('../dist/generated/prisma/client.js');
const { AuditService } = require('../dist/audit/audit.service.js');
const { SettingsService } = require('../dist/settings/settings.service.js');
const {
  PaymentAccountsService,
} = require('../dist/settings/payment-accounts.service.js');
const {
  GuestProfilesService,
} = require('../dist/guests/guest-profiles.service.js');
const {
  ReservationsService,
} = require('../dist/reservations/reservations.service.js');
const {
  ReservationExpirationService,
} = require('../dist/reservations/reservation-expiration.service.js');
const {
  ReservationConfirmationService,
} = require('../dist/reservations/reservation-confirmation.service.js');
const {
  BookingPaymentRequestsService,
} = require('../dist/payments/booking-payment-requests.service.js');
const {
  BookingPaymentRequestReviewService,
} = require('../dist/payments/booking-payment-request-review.service.js');
const {
  PaymentSubmissionsService,
} = require('../dist/payments/payment-submissions.service.js');
const {
  PaymentSubmissionReviewService,
} = require('../dist/payments/payment-submission-review.service.js');
const { RevenueService } = require('../dist/revenue/revenue.service.js');
const {
  SubmitBookingPaymentRequestDto,
} = require('../dist/payments/dto/booking-payment-requests.dto.js');
const {
  CreatePaymentAccountDto,
} = require('../dist/settings/dto/payment-accounts.dto.js');
const {
  RevenueTransactionsQueryDto,
} = require('../dist/revenue/dto/revenue.dto.js');
const prisma = new PrismaClient({
  adapter: new PrismaPg({ connectionString: url }),
});
const root = resolve('.');
function cli(args) {
  const result = spawnSync(
    process.execPath,
    [resolve('node_modules/prisma/build/index.js'), ...args],
    {
      env: { ...process.env, DATABASE_URL: url, DIRECT_URL: url },
      encoding: 'utf8',
    },
  );
  assert.equal(result.status, 0, result.stderr + result.stdout);
  return result.stdout;
}
const proof = { buffer: Buffer.from('disposable-test-proof') };
const deletedImages = [];
const media = {
  uploadAuthenticatedImage: async () => ({
    providerAssetId: randomUUID(),
    publicId: randomUUID(),
    secureUrl: 'https://example.com/private',
    format: 'png',
    mimeType: 'image/png',
    width: 256,
    height: 256,
    sizeBytes: 1000,
  }),
  uploadImage: async () => ({
    providerAssetId: randomUUID(),
    publicId: randomUUID(),
    secureUrl: 'https://example.com/public-qr.png',
    format: 'png',
    mimeType: 'image/png',
    width: 256,
    height: 256,
    sizeBytes: 1000,
  }),
  deleteAuthenticatedImage: async (id) => {
    deletedImages.push(id);
  },
  deleteImage: async (id) => {
    deletedImages.push(id);
  },
  createAuthenticatedImageUrl: () => 'https://example.com/signed-proof',
};
const logger = { error() {} };
const audit = new AuditService(prisma);
const settings = new SettingsService(prisma, audit);
const guests = new GuestProfilesService(audit);
const expiration = new ReservationExpirationService(prisma, audit);
const reservations = new ReservationsService(
  prisma,
  audit,
  guests,
  settings,
  expiration,
);
const accounts = new PaymentAccountsService(prisma, media, audit, logger);
const requests = new BookingPaymentRequestsService(
  prisma,
  media,
  audit,
  reservations,
  expiration,
  logger,
);
const reviews = new BookingPaymentRequestReviewService(
  prisma,
  audit,
  reservations,
  requests,
  accounts,
);
const submissions = new PaymentSubmissionsService(prisma, media, audit, logger);
const confirmation = new ReservationConfirmationService(audit);
const balanceReviews = new PaymentSubmissionReviewService(
  prisma,
  media,
  audit,
  confirmation,
  accounts,
);
const future = new Date(Date.now() + 3 * 86400000 + 28800000)
  .toISOString()
  .slice(0, 10);
let actor, packageId;
function checkout(extra = {}) {
  return SubmitBookingPaymentRequestDto.schema.parse({
    packageId,
    startDate: future,
    guestCount: 2,
    firstName: 'Test',
    lastName: 'Guest',
    email: `${randomUUID()}@example.com`,
    phone: '+639171234567',
    quotedTotalAmount: '1200.00',
    amount: '1200.00',
    externalReference: randomUUID(),
    idempotencyKey: randomUUID(),
    ...extra,
  });
}
async function submit(extra) {
  const response = await requests.submit(proof, checkout(extra), {});
  return prisma.bookingPaymentRequest.findUniqueOrThrow({
    where: { reference: response.reference },
  });
}
function deferred() {
  let resolvePromise;
  const promise = new Promise((resolve) => {
    resolvePromise = resolve;
  });
  return { promise, resolve: resolvePromise };
}

test('receiving accounts migration and real payment transactions', async (t) => {
  t.after(() => prisma.$disconnect());
  const [state] =
    await prisma.$queryRaw`SELECT count(*)::int AS count FROM information_schema.tables WHERE table_schema = 'public'`;
  assert.equal(
    state.count,
    0,
    'Use a fresh empty labelled disposable database',
  );
  const temporary = mkdtempSync(
    join(tmpdir(), 'receiving-account-migrations-'),
  );
  const migrationName = '20261009000000_receiving_payment_accounts';
  let baselineDiff;
  try {
    for (const name of readdirSync(resolve('prisma/migrations'))) {
      if (name !== migrationName)
        cpSync(resolve('prisma/migrations', name), join(temporary, name), {
          recursive: true,
        });
    }
    const config = join(temporary, 'prisma.config.cjs');
    writeFileSync(
      config,
      `const { defineConfig } = require(${JSON.stringify(join(root, 'node_modules/prisma/config.js'))}); module.exports = defineConfig({schema: ${JSON.stringify(join(root, 'prisma/schema.prisma'))}, migrations: {path: ${JSON.stringify(temporary)}}, datasource: {url: ${JSON.stringify(url)}}});`,
    );
    cli(['migrate', 'deploy', '--config', config]);
    const original = spawnSync('git', ['show', 'HEAD:prisma/schema.prisma'], {
      encoding: 'utf8',
    });
    assert.equal(original.status, 0, original.stderr);
    const baselineSchema = join(temporary, 'baseline.prisma');
    writeFileSync(baselineSchema, original.stdout);
    baselineDiff = cli([
      'migrate',
      'diff',
      '--from-config-datasource',
      '--to-schema',
      baselineSchema,
      '--script',
    ]);
  } finally {
    rmSync(temporary, { recursive: true, force: true });
  }
  const role = await prisma.role.create({
    data: { key: 'PAYMENT_ACCOUNTS_TEST', name: 'Test Reviewer' },
    select: { id: true },
  });
  const user = await prisma.user.create({
    data: {
      email: 'reviewer@example.com',
      passwordHash: 'unused-test-value',
      firstName: 'Test',
      lastName: 'Reviewer',
      roleId: role.id,
    },
    select: { id: true },
  });
  actor = {
    sub: user.id,
    sid: randomUUID(),
    type: 'access',
    role: 'ADMIN',
    permissions: ['payments:review'],
    mustChangePassword: false,
  };
  await prisma.resortSetting.upsert({
    where: { id: 1 },
    create: { id: 1 },
    update: {},
    select: { id: true },
  });
  const pkg = await prisma.package.create({
    data: {
      name: 'Receiving Accounts Test',
      slug: 'receiving-accounts-test',
      type: 'DAY_TOUR',
      pricingMode: 'PER_PERSON',
      weekdayPricePerGuest: '600.00',
      weekendPricePerGuest: '600.00',
      status: 'ACTIVE',
    },
    select: { id: true },
  });
  packageId = pkg.id;
  const dto = checkout();
  const { snapshot } = await prisma.$transaction((tx) =>
    reservations.preparePaymentRequest(tx, dto),
  );
  const legacyReservation = await prisma.$transaction((tx) =>
    reservations.createSnapshotReservation(
      tx,
      snapshot,
      'ADVANCE_RESERVATION',
      {},
    ),
  );
  const legacyPayment = await prisma.payment.create({
    data: {
      reference: `PAY-${randomUUID().replaceAll('-', '').slice(0, 16).toUpperCase()}`,
      reservationId: legacyReservation.id,
      amount: '100.00',
      method: 'CASH',
      receivedAt: new Date(),
      recordedByUserId: user.id,
    },
    select: { id: true, method: true, amount: true },
  });
  const legacyRequest = await prisma.bookingPaymentRequest.create({
    data: {
      reference: `PAYREQ-${randomUUID().replaceAll('-', '').slice(0, 16).toUpperCase()}`,
      packageId,
      packageType: 'DAY_TOUR',
      startDate: new Date(future),
      endDate: new Date(future),
      guestCount: 2,
      contactEmail: dto.email,
      bookingSnapshot: snapshot,
      totalAmount: '1200.00',
      quotedTotalAmount: '1200.00',
      amount: '1200.00',
      paymentOption: 'FULL',
      downpaymentPercentage: 50,
      requiredInitialAmount: '1200.00',
      method: 'E_WALLET',
      idempotencyKey: randomUUID(),
      idempotencyFingerprint: 'a'.repeat(64),
    },
    select: { id: true, method: true },
  });
  const legacySubmission = await prisma.paymentSubmission.create({
    data: {
      reservationId: legacyReservation.id,
      amount: '1100.00',
      method: 'E_WALLET',
    },
    select: { id: true, method: true },
  });

  await t.test(
    'additive migration preserves legacy methods and financial amounts',
    async () => {
      cli(['migrate', 'deploy']);
      cli(['migrate', 'deploy']);
      const resultingDiff = cli([
        'migrate',
        'diff',
        '--from-config-datasource',
        '--to-schema',
        'prisma/schema.prisma',
        '--script',
      ]);
      assert.equal(
        resultingDiff,
        baselineDiff,
        'This migration must add no schema drift beyond the existing baseline',
      );
      const payment = await prisma.payment.findUniqueOrThrow({
        where: { id: legacyPayment.id },
      });
      assert.equal(payment.method, 'CASH');
      assert.equal(payment.amount.toFixed(2), '100.00');
      assert.equal(payment.receivingAccountId, null);
      assert.equal(payment.receivingAccountSnapshot, null);
      assert.equal(
        (
          await prisma.bookingPaymentRequest.findUniqueOrThrow({
            where: { id: legacyRequest.id },
          })
        ).method,
        'E_WALLET',
      );
      assert.equal(
        (
          await prisma.paymentSubmission.findUniqueOrThrow({
            where: { id: legacySubmission.id },
          })
        ).method,
        'E_WALLET',
      );
    },
  );
  const account = await accounts.create(
    actor,
    CreatePaymentAccountDto.schema.parse({
      institution: 'Example Bank',
      method: 'BANK_TRANSFER',
      accountName: 'Example Resort',
      accountNumber: '0001234567',
    }),
    {},
  );
  const approval = { paymentAccountId: account.id };
  let completed;
  await t.test(
    'new submission has no method; racing approvals create exactly one classified payment',
    async () => {
      const request = await submit();
      assert.equal(request.method, null);
      const results = await Promise.all([
        reviews.approve(actor, request.id, approval, {}),
        reviews.approve(actor, request.id, approval, {}),
      ]);
      assert.equal(results[0].paymentId, results[1].paymentId);
      assert.equal(
        await prisma.payment.count({
          where: { bookingPaymentRequest: { id: request.id } },
        }),
        1,
      );
      assert.equal(results[0].method, 'BANK_TRANSFER');
      assert.equal(results[0].receivingAccountId, account.id);
      completed = results[0];
    },
  );
  await t.test(
    'downpayment and remaining balance both classify on review, without guest method selection',
    async () => {
      const request = await submit({
        paymentOption: 'DOWNPAYMENT',
        amount: '600.00',
      });
      const initial = await reviews.approve(actor, request.id, approval, {});
      const reservation = await prisma.reservation.findUniqueOrThrow({
        where: { id: initial.reservationId },
      });
      const dto = {
        bookingReference: reservation.bookingReference,
        email: reservation.contactEmail,
        amount: '600.00',
        externalReference: randomUUID(),
        idempotencyKey: randomUUID(),
      };
      await assert.rejects(
        submissions.submit(proof, { ...dto, amount: '300.00' }, {}),
        /entire outstanding balance/,
      );
      const results = await Promise.all([
        submissions.submit(proof, dto, {}),
        submissions.submit(proof, dto, {}),
      ]);
      assert.equal(results[0].id, results[1].id);
      assert.equal(results[0].method, null);
      const approved = await Promise.all([
        balanceReviews.approve(actor, results[0].id, approval, {}),
        balanceReviews.approve(actor, results[0].id, approval, {}),
      ]);
      assert.equal(approved[0].paymentId, approved[1].paymentId);
      const ledger = await prisma.payment.findMany({
        where: { reservationId: reservation.id },
      });
      assert.equal(ledger.length, 2);
      assert.equal(
        ledger.reduce((sum, row) => sum + Number(row.amount), 0),
        1200,
      );
      assert.ok(
        ledger.every(
          (row) =>
            row.receivingAccountId === account.id &&
            row.method === 'BANK_TRANSFER',
        ),
      );
    },
  );
  await t.test(
    'QR updates persist and inactive accounts disappear from public instructions',
    async () => {
      const withQr = await accounts.uploadQr(actor, account.id, proof, {});
      assert.equal(withQr.qr.url, 'https://example.com/public-qr.png');
      const partialRequest = await submit({
        paymentOption: 'DOWNPAYMENT',
        amount: '600.00',
      });
      const partialApproval = await reviews.approve(
        actor,
        partialRequest.id,
        approval,
        {},
      );
      const partialReservation = await prisma.reservation.findUniqueOrThrow({
        where: { id: partialApproval.reservationId },
      });
      await accounts.update(actor, account.id, { isActive: false }, {});
      const pendingBalance = await submissions.submit(
        proof,
        {
          bookingReference: partialReservation.bookingReference,
          email: partialReservation.contactEmail,
          amount: '600.00',
          externalReference: randomUUID(),
          idempotencyKey: randomUUID(),
        },
        {},
      );
      await assert.rejects(
        balanceReviews.approve(actor, pendingBalance.id, approval, {}),
        /inactive/,
      );
      assert.equal(
        await prisma.payment.count({
          where: { reservationId: partialReservation.id },
        }),
        1,
      );
      await accounts.removeQr(actor, account.id, {});
      assert.equal((await accounts.list()).data[0].qr, null);
      assert.equal((await accounts.list(true)).data.length, 0);
      assert.equal((await accounts.list()).data[0].isActive, false);
      const request = await submit();
      await assert.rejects(
        reviews.approve(actor, request.id, approval, {}),
        /inactive/,
      );
      assert.equal(
        (
          await prisma.bookingPaymentRequest.findUniqueOrThrow({
            where: { id: request.id },
          })
        ).status,
        'PENDING_REVIEW',
      );
      assert.equal(
        await prisma.payment.count({
          where: { bookingPaymentRequest: { id: request.id } },
        }),
        0,
      );
      const retry = await reviews.approve(actor, completed.id, approval, {});
      assert.equal(retry.paymentId, completed.paymentId);
      await accounts.update(
        actor,
        account.id,
        { accountNumber: 'NEW-NUMBER', isActive: true },
        {},
      );
      assert.equal(
        (await reviews.findOne(completed.id)).receivingAccountSnapshot
          .accountNumber,
        '0001234567',
      );
    },
  );
  await t.test(
    'deactivation winning the row lock blocks a racing approval',
    async () => {
      const request = await submit();
      const acquired = deferred(),
        release = deferred();
      const deactivation = prisma.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT id FROM resort_payment_accounts WHERE id = ${account.id}::uuid FOR UPDATE`;
        await tx.resortPaymentAccount.update({
          where: { id: account.id },
          data: { isActive: false },
        });
        acquired.resolve();
        await release.promise;
      });
      await acquired.promise;
      const approvalResult = reviews
        .approve(actor, request.id, approval, {})
        .then(
          () => null,
          (error) => error,
        );
      release.resolve();
      await deactivation;
      assert.match((await approvalResult).message, /inactive/);
      assert.equal(
        await prisma.payment.count({
          where: { bookingPaymentRequest: { id: request.id } },
        }),
        0,
      );
    },
  );
  await t.test(
    'approval winning the row lock completes before deactivation without changing history',
    async () => {
      await accounts.update(actor, account.id, { isActive: true }, {});
      const request = await submit();
      const acquired = deferred(),
        release = deferred();
      const gatedAudit = {
        record: async (...args) => {
          await audit.record(...args);
          if (args[0].action === 'payment.recorded') {
            acquired.resolve();
            await release.promise;
          }
        },
      };
      const gatedReviews = new BookingPaymentRequestReviewService(
        prisma,
        gatedAudit,
        reservations,
        requests,
        accounts,
      );
      const approving = gatedReviews.approve(actor, request.id, approval, {});
      await acquired.promise;
      const deactivation = accounts.update(
        actor,
        account.id,
        { isActive: false },
        {},
      );
      release.resolve();
      const [result] = await Promise.all([approving, deactivation]);
      assert.equal(result.status, 'APPROVED');
      assert.equal(result.receivingAccountId, account.id);
      assert.equal((await accounts.list(true)).data.length, 0);
      await assert.rejects(
        reviews.approve(
          actor,
          request.id,
          { paymentAccountId: randomUUID() },
          {},
        ),
        /classification cannot be changed/,
      );
    },
  );
  await t.test(
    'financial reports expose historical receiving details without mislabelling refunds',
    async () => {
      const refund = await prisma.paymentRefund.create({
        data: {
          reference: `REF-${randomUUID().replaceAll('-', '').slice(0, 16).toUpperCase()}`,
          paymentId: completed.paymentId,
          amount: '10.00',
          method: 'CASH',
          reason: 'Disposable test refund',
          refundedAt: new Date(),
          recordedByUserId: actor.sub,
        },
        select: { id: true },
      });
      const report = await new RevenueService(prisma).transactions(
        RevenueTransactionsQueryDto.schema.parse({}),
      );
      const movement = report.data.find(
        (row) =>
          row.paymentId === completed.paymentId && row.direction === 'IN',
      );
      assert.equal(movement.receivingAccountId, account.id);
      assert.equal(
        report.data.find((row) => row.id === refund.id).receivingAccountId,
        null,
      );
      assert.equal(
        report.data.find((row) => row.id === refund.id)
          .receivingAccountSnapshot,
        null,
      );
      assert.equal(
        movement.receivingAccountSnapshot.accountNumber,
        '0001234567',
      );
      assert.equal(
        report.data.find((row) => row.paymentId === legacyPayment.id)
          .receivingAccountSnapshot,
        null,
      );
      assert.equal(
        (await prisma.auditLog.count({
          where: { action: 'payment_account.updated' },
        })) > 0,
        true,
      );
      const audits = JSON.stringify(
        await prisma.auditLog.findMany({
          where: { targetType: 'PAYMENT_ACCOUNT' },
        }),
      );
      assert.equal(audits.includes('0001234567'), false);
      assert.equal(audits.includes('NEW-NUMBER'), false);
    },
  );
  await t.test(
    'account edits roll back when audit persistence fails',
    async () => {
      const before = await prisma.resortPaymentAccount.findUniqueOrThrow({
        where: { id: account.id },
      });
      const failing = new PaymentAccountsService(
        prisma,
        media,
        {
          record: async () => {
            throw new Error('Test audit failure');
          },
        },
        logger,
      );
      await assert.rejects(
        failing.update(
          actor,
          account.id,
          { accountNumber: 'SHOULD-NOT-SAVE', isActive: true },
          {},
        ),
        /Test audit failure/,
      );
      assert.deepEqual(
        await prisma.resortPaymentAccount.findUniqueOrThrow({
          where: { id: account.id },
        }),
        before,
      );
    },
  );
});

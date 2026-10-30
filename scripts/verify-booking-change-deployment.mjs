import 'dotenv/config';

const deploymentUrl = process.env.DEPLOYMENT_URL;
if (!deploymentUrl) throw new Error('DEPLOYMENT_URL is required');

const baseUrl = new URL(deploymentUrl);
const apiPrefix = process.env.API_PREFIX ?? 'api/v1';
const docsUrl = new URL(`${apiPrefix}/docs-json`, baseUrl);
const route = `/${apiPrefix}/public/booking-management/requests/{changeId}/payment-submissions`;
const requiredKeys = [
  'paymentOption',
  'refundTiming',
  'submissionEligibility',
  'paymentDueAt',
];

function containsKey(value, key) {
  if (!value || typeof value !== 'object') return false;
  if (Object.prototype.hasOwnProperty.call(value, key)) return true;
  return Object.values(value).some((entry) => containsKey(entry, key));
}

const response = await fetch(docsUrl, {
  signal: AbortSignal.timeout(20_000),
});
if (!response.ok)
  throw new Error(`${docsUrl} returned HTTP ${response.status}`);

const document = await response.json();
if (!document.paths?.[route]?.post)
  throw new Error(`Deployed OpenAPI is missing POST ${route}`);

const missing = requiredKeys.filter((key) => !containsKey(document, key));
if (missing.length)
  throw new Error(
    `Deployed OpenAPI is missing booking-change fields: ${missing.join(', ')}`,
  );

process.stdout.write(
  `Booking-change deployment contract passed: POST ${route}\n`,
);

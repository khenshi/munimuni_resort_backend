import 'dotenv/config';

const deploymentUrl = process.env.DEPLOYMENT_URL;

if (!deploymentUrl) {
  throw new Error(
    'DEPLOYMENT_URL is required, for example https://munimuni-backend.onrender.com',
  );
}

const baseUrl = new URL(deploymentUrl);
const apiPrefix = process.env.API_PREFIX ?? 'api/v1';

async function verifyHealthRoute(route, validate) {
  const url = new URL(`${apiPrefix}/health/${route}`, baseUrl);
  const response = await fetch(url, {
    signal: AbortSignal.timeout(15_000),
  });

  if (!response.ok) {
    throw new Error(`${url} returned HTTP ${response.status}`);
  }

  const body = await response.json();
  validate(body, url);
  process.stdout.write(`✓ ${url.pathname}\n`);
}

await verifyHealthRoute('live', (body, url) => {
  if (body?.status !== 'ok') {
    throw new Error(`${url} returned an invalid liveness response`);
  }
});

await verifyHealthRoute('ready', (body, url) => {
  if (body?.status !== 'ok' || body?.checks?.database !== 'up') {
    throw new Error(`${url} returned an invalid readiness response`);
  }
});

process.stdout.write('Deployment health verification passed.\n');

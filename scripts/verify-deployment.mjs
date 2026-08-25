import 'dotenv/config';

const deploymentUrl = process.env.DEPLOYMENT_URL;

if (!deploymentUrl) {
  throw new Error(
    'DEPLOYMENT_URL is required, for example https://munimuni-backend.onrender.com',
  );
}

const baseUrl = new URL(deploymentUrl);
const apiPrefix = process.env.API_PREFIX ?? 'api/v1';
const maxAttempts = 4;
const requestTimeoutMs = 20_000;
const retryDelayMs = 3_000;

async function verifyHealthRoute(route, validate) {
  const url = new URL(`${apiPrefix}/health/${route}`, baseUrl);
  let lastError;

  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    try {
      const response = await fetch(url, {
        signal: AbortSignal.timeout(requestTimeoutMs),
      });
      if (!response.ok) {
        throw new Error(`${url} returned HTTP ${response.status}`);
      }

      const body = await response.json();
      validate(body, url);
      process.stdout.write(`✓ ${url.pathname}\n`);
      return;
    } catch (error) {
      lastError = error;
      if (attempt < maxAttempts) {
        process.stdout.write(
          `Waiting for ${url.pathname} (attempt ${attempt}/${maxAttempts})...\n`,
        );
        await new Promise((resolve) => setTimeout(resolve, retryDelayMs));
      }
    }
  }

  throw new Error(
    `${url} did not become healthy after ${maxAttempts} attempts`,
    { cause: lastError },
  );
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

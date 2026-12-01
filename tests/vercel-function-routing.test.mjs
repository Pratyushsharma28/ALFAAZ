import assert from 'node:assert/strict';
import { mkdtemp, rm, readFile, readdir } from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import test, { after, before } from 'node:test';
import { build } from 'esbuild';

const ROOT = process.cwd();
const originalFetch = globalThis.fetch;
const originalEnv = { ...process.env };
let tempDir;
let adminHandler;
let paymentsHandler;

async function countVercelApiFunctions(directory) {
  const entries = await readdir(directory, { withFileTypes: true });
  let count = 0;
  for (const entry of entries) {
    if (entry.name.startsWith('_') || entry.name.startsWith('.')) continue;
    const entryPath = path.join(directory, entry.name);
    if (entry.isDirectory()) {
      count += await countVercelApiFunctions(entryPath);
    } else if (/\.(?:[cm]?[jt]s)$/.test(entry.name) && !entry.name.endsWith('.d.ts')) {
      count += 1;
    }
  }
  return count;
}

async function invoke(handler, url, method = 'GET') {
  const server = http.createServer((req, res) => {
    Promise.resolve(handler(req, res)).catch((error) => {
      res.statusCode = 500;
      res.end(JSON.stringify({ error: error.message }));
    });
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  try {
    const response = await originalFetch(`http://127.0.0.1:${server.address().port}${url}`, {
      method,
    });
    return { status: response.status, json: await response.json() };
  } finally {
    server.closeAllConnections?.();
    await new Promise((resolve) => server.close(resolve));
  }
}

before(async () => {
  tempDir = await mkdtemp(path.join(ROOT, '.tmp-vercel-routing-test-'));
  for (const [entryPoint, outputName] of [
    ['api/admin.ts', 'admin.mjs'],
    ['api/payments.ts', 'payments.mjs'],
  ]) {
    await build({
      entryPoints: [path.join(ROOT, entryPoint)],
      outfile: path.join(tempDir, outputName),
      bundle: true,
      platform: 'node',
      format: 'esm',
      target: 'node22',
      packages: 'external',
    });
  }
  adminHandler = (await import(pathToFileURL(path.join(tempDir, 'admin.mjs')).href)).default;
  paymentsHandler = (await import(pathToFileURL(path.join(tempDir, 'payments.mjs')).href)).default;
  process.env.CASHFREE_ENV = 'NOT_TEST';
});

after(async () => {
  globalThis.fetch = originalFetch;
  for (const key of Object.keys(process.env)) {
    if (!(key in originalEnv)) delete process.env[key];
  }
  for (const [key, value] of Object.entries(originalEnv)) process.env[key] = value;
  if (tempDir) await rm(tempDir, { recursive: true, force: true });
});

test('Vercel API function count is at or below the Hobby limit', async () => {
  assert.equal(await countVercelApiFunctions(path.join(ROOT, 'api')), 11);
  assert.ok((await countVercelApiFunctions(path.join(ROOT, 'api'))) <= 12);
});

test('Vercel rewrites preserve admin and payment paths while forwarding router segments', async () => {
  const config = JSON.parse(await readFile(path.join(ROOT, 'vercel.json'), 'utf8'));
  assert.deepEqual(config.rewrites.slice(0, 2), [
    {
      source: '/api/admin/:route*',
      destination: '/api/admin?__route=:route*',
    },
    {
      source: '/api/payments/:route*',
      destination: '/api/payments?__route=:route*',
    },
  ]);
  assert.equal(config.rewrites.at(-1).destination, '/index.html');
});

test('admin router delegates each legacy route and rejects unknown paths', async () => {
  for (const route of ['cashfree-payments', 'cashfree-diagnostic', 'checkins', 'staff']) {
    const result = await invoke(adminHandler, `/api/admin?__route=${route}`);
    assert.equal(result.status, 401, `${route} should reach its protected handler`);
    assert.equal(result.json.error, 'UNAUTHENTICATED');
  }

  const unknown = await invoke(adminHandler, '/api/admin?__route=unknown');
  assert.equal(unknown.status, 404);
  assert.equal(unknown.json.error, 'NOT_FOUND');
});

test('payments router delegates Cashfree and Razorpay routes without changing method or query', async () => {
  const createOrder = await invoke(
    paymentsHandler,
    '/api/payments?__route=cashfree/create-order',
    'POST'
  );
  assert.equal(createOrder.status, 503);
  assert.equal(createOrder.json.error, 'CASHFREE_ENV_INVALID');

  const statusWithBadOrder = await invoke(
    paymentsHandler,
    '/api/payments?__route=cashfree/status&order_id=invalid'
  );
  assert.equal(statusWithBadOrder.status, 400);
  assert.equal(statusWithBadOrder.json.error, 'INVALID_ORDER_ID');

  const webhookPost = await invoke(
    paymentsHandler,
    '/api/payments?__route=cashfree/webhook',
    'POST'
  );
  assert.equal(webhookPost.status, 503);
  assert.equal(webhookPost.json.error, 'CASHFREE_ENV_INVALID');

  const webhookGet = await invoke(
    paymentsHandler,
    '/api/payments?__route=cashfree/webhook',
    'GET'
  );
  assert.equal(webhookGet.status, 405);
  assert.equal(webhookGet.json.error, 'METHOD_NOT_ALLOWED');

  const razorpayStatus = await invoke(
    paymentsHandler,
    '/api/payments?__route=razorpay/status&registrationId='
  );
  assert.equal(razorpayStatus.status, 400);
  assert.equal(razorpayStatus.json.error, 'VALIDATION_ERROR');

  const unknown = await invoke(paymentsHandler, '/api/payments?__route=unknown');
  assert.equal(unknown.status, 404);
});

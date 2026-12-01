import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import test, { after, before, beforeEach } from 'node:test';
import { build } from 'esbuild';

const ROOT = process.cwd();
const SUPABASE_URL = 'http://127.0.0.1:54321';
const ORDER_ID = 'alfaaz_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';
const ADMIN_ID = '11111111-1111-4111-8111-111111111111';
const PARTICIPANT_ID = '22222222-2222-4222-8222-222222222222';
const originalFetch = globalThis.fetch;
const originalEnv = { ...process.env };
const originalConsoleInfo = console.info;
const originalConsoleError = console.error;
let tempDir;
let handler;
let scenario;

const serviceRoleJwt = () =>
  `x.${Buffer.from(JSON.stringify({ role: 'service_role' })).toString('base64url')}.x`;

function jsonResponse(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

async function mockFetch(input, init = {}) {
  const url = new URL(typeof input === 'string' ? input : input.url);
  const method = init.method || input.method || 'GET';
  const headers = new Headers(init.headers || input.headers);

  if (url.origin === SUPABASE_URL) {
    if (method !== 'GET') {
      scenario.databaseWrites += 1;
      throw new Error(`Unexpected Supabase write: ${method} ${url.pathname}`);
    }

    if (url.pathname === '/auth/v1/user') {
      const token = (headers.get('Authorization') || '').replace(/^Bearer\s+/i, '');
      if (token === 'admin-token') {
        return jsonResponse({ id: ADMIN_ID, email: 'admin@alfaaz.test' });
      }
      if (token === 'participant-token') {
        return jsonResponse({ id: PARTICIPANT_ID, email: 'participant@example.test' });
      }
      return jsonResponse({ message: 'Invalid token' }, 401);
    }

    if (url.pathname === '/rest/v1/admin_users') {
      const userId = url.searchParams.get('user_id')?.replace(/^eq\./, '');
      return jsonResponse(
        userId === ADMIN_ID
          ? [{ user_id: ADMIN_ID, role: 'super_admin', is_active: true }]
          : []
      );
    }

    if (url.pathname === '/rest/v1/cashfree_orders') {
      scenario.orderReads += 1;
      assert.equal(url.searchParams.get('order_id'), `eq.${ORDER_ID}`);
      assert.equal(url.searchParams.get('select'), 'order_id,amount_inr,currency');
      return jsonResponse({ order_id: ORDER_ID, amount_inr: 177, currency: 'INR' });
    }

    throw new Error(`Unexpected Supabase request: ${method} ${url.pathname}`);
  }

  scenario.cashfreeRequests.push({
    url: url.href,
    method,
    hasClientId: Boolean(headers.get('x-client-id')),
    hasClientSecret: Boolean(headers.get('x-client-secret')),
  });
  if (url.hostname !== 'api.cashfree.com' || method !== 'GET') {
    throw new Error(`Unexpected Cashfree request: ${method} ${url.href}`);
  }
  if (url.pathname.endsWith('/payments')) {
    return jsonResponse(scenario.payments, scenario.paymentsResponseStatus || 200);
  }
  return jsonResponse(scenario.orderResponseBody ?? scenario.providerOrder, scenario.orderResponseStatus || 200);
}

async function invoke({ token, orderId = ORDER_ID } = {}) {
  const server = http.createServer((req, res) => {
    if (token) req.headers.authorization = `Bearer ${token}`;
    Promise.resolve(handler(req, res)).catch((error) => {
      res.statusCode = 500;
      res.end(JSON.stringify({ error: error.message }));
    });
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  try {
    const response = await originalFetch(
      `http://127.0.0.1:${server.address().port}/api/admin/cashfree-diagnostic?order_id=${encodeURIComponent(orderId)}`
    );
    return { status: response.status, json: await response.json() };
  } finally {
    server.closeAllConnections?.();
    await new Promise((resolve) => server.close(resolve));
  }
}

before(async () => {
  tempDir = await mkdtemp(path.join(ROOT, '.tmp-cashfree-admin-diagnostic-'));
  const compiledFile = path.join(tempDir, 'cashfree-admin-diagnostic.mjs');
  await build({
    entryPoints: [path.join(ROOT, 'server/api-handlers/admin/cashfree-diagnostic.ts')],
    outfile: compiledFile,
    bundle: true,
    platform: 'node',
    format: 'esm',
    target: 'node22',
    packages: 'external',
  });
  process.env.SUPABASE_URL = SUPABASE_URL;
  process.env.SUPABASE_SERVICE_ROLE_KEY = serviceRoleJwt();
  process.env.CASHFREE_ENV = 'LIVE';
  process.env.CASHFREE_APP_ID = 'test-live-app-id';
  process.env.CASHFREE_SECRET_KEY = 'test-live-secret-key';
  globalThis.fetch = mockFetch;
  handler = (await import(pathToFileURL(compiledFile).href)).default;
});

after(async () => {
  globalThis.fetch = originalFetch;
  console.info = originalConsoleInfo;
  console.error = originalConsoleError;
  for (const key of Object.keys(process.env)) {
    if (!(key in originalEnv)) delete process.env[key];
  }
  for (const [key, value] of Object.entries(originalEnv)) process.env[key] = value;
  if (tempDir) await rm(tempDir, { recursive: true, force: true });
});

beforeEach(() => {
  scenario = {
    databaseWrites: 0,
    orderReads: 0,
    cashfreeRequests: [],
    orderResponseStatus: 200,
    paymentsResponseStatus: 200,
    orderResponseBody: null,
    providerOrder: {
      order_id: ORDER_ID,
      order_status: 'PAID',
      order_amount: 177,
      order_currency: 'INR',
      customer_details: { customer_name: 'PRIVATE CUSTOMER' },
    },
    payments: [
      {
        order_id: ORDER_ID,
        payment_status: 'SUCCESS',
        payment_amount: 177,
        payment_currency: 'INR',
        cf_payment_id: 'private-payment-reference',
        customer_details: { customer_email: 'private@example.test' },
      },
    ],
  };
});

test('anonymous requests are rejected before any payment lookup', async () => {
  const result = await invoke();
  assert.equal(result.status, 401);
  assert.equal(result.json.error, 'UNAUTHENTICATED');
  assert.equal(scenario.orderReads, 0);
  assert.equal(scenario.cashfreeRequests.length, 0);
  assert.equal(scenario.databaseWrites, 0);
});

test('authenticated participants are rejected before any payment lookup', async () => {
  const result = await invoke({ token: 'participant-token' });
  assert.equal(result.status, 403);
  assert.equal(result.json.error, 'ACCESS_DENIED');
  assert.equal(scenario.orderReads, 0);
  assert.equal(scenario.cashfreeRequests.length, 0);
  assert.equal(scenario.databaseWrites, 0);
});

test('admin diagnostic fetches LIVE order and payments and returns sanitized comparisons only', async () => {
  const logs = [];
  console.info = (...args) => logs.push(args);
  const result = await invoke({ token: 'admin-token' });

  assert.equal(result.status, 200);
  assert.equal(result.json.cashfree_order.order_status, 'PAID');
  assert.deepEqual(result.json.cashfree_order.checks, {
    orderIdMatches: true,
    amountMatches: true,
    currencyIsInr: true,
    paidStatus: true,
  });
  assert.equal(result.json.payments[0].payment_status, 'SUCCESS');
  assert.equal(result.json.payments[0].cf_payment_id_present, true);
  assert.equal(result.json.payments[0].checks.matchesExistingVerification, true);
  assert.equal(result.json.would_existing_handler_confirm, true);
  assert.equal(scenario.orderReads, 1);
  assert.deepEqual(scenario.cashfreeRequests.map((request) => new URL(request.url).pathname), [
    `/pg/orders/${ORDER_ID}`,
    `/pg/orders/${ORDER_ID}/payments`,
  ]);
  assert.ok(scenario.cashfreeRequests.every((request) =>
    request.hasClientId && request.hasClientSecret && request.method === 'GET'
  ));
  assert.equal(scenario.databaseWrites, 0);

  const serialized = JSON.stringify({ response: result.json, logs });
  assert.doesNotMatch(serialized, /private-payment-reference|PRIVATE CUSTOMER|private@example\.test/);
  assert.match(serialized, /cf_payment_id_present/);
  assert.match(serialized, /customer_details/);
  assert.doesNotMatch(serialized, /test-live-secret-key|test-live-app-id/);
});

test('diagnostic reports each failed match condition without changing records', async () => {
  scenario.payments = [
    {
      order_id: 'alfaaz_bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb',
      payment_status: 'PENDING',
      payment_amount: 176,
      payment_currency: 'USD',
      cf_payment_id: null,
    },
  ];
  const result = await invoke({ token: 'admin-token' });

  assert.equal(result.status, 200);
  assert.deepEqual(result.json.payments[0].checks, {
    orderIdMatches: false,
    successfulStatus: false,
    amountMatches: false,
    currencyIsInr: false,
    paymentIdPresent: false,
    matchesExistingVerification: false,
  });
  assert.equal(result.json.would_existing_handler_confirm, false);
  assert.equal(scenario.databaseWrites, 0);
});

test('first matching success without a payment ID rejects even when a later match has one', async () => {
  const matchingPayment = {
    order_id: ORDER_ID,
    payment_status: 'SUCCESS',
    payment_amount: 177,
    payment_currency: 'INR',
  };
  scenario.payments = [
    { ...matchingPayment, cf_payment_id: null },
    { ...matchingPayment, cf_payment_id: 'later-payment-reference' },
  ];

  const result = await invoke({ token: 'admin-token' });

  assert.equal(result.status, 200);
  assert.equal(result.json.payments[0].checks.matchesExistingVerification, true);
  assert.equal(result.json.payments[0].cf_payment_id_present, false);
  assert.equal(result.json.payments[1].cf_payment_id_present, true);
  assert.equal(result.json.would_existing_handler_confirm, false);
  assert.equal(scenario.databaseWrites, 0);
});

test('first matching success with a payment ID is accepted by the existing handler', async () => {
  scenario.payments = [
    {
      order_id: ORDER_ID,
      payment_status: 'SUCCESS',
      payment_amount: 177,
      payment_currency: 'INR',
      cf_payment_id: 'first-payment-reference',
    },
    {
      order_id: ORDER_ID,
      payment_status: 'SUCCESS',
      payment_amount: 177,
      payment_currency: 'INR',
      cf_payment_id: 'second-payment-reference',
    },
  ];

  const result = await invoke({ token: 'admin-token' });

  assert.equal(result.status, 200);
  assert.equal(result.json.would_existing_handler_confirm, true);
  assert.equal(scenario.databaseWrites, 0);
});

test('no matching successful payment is rejected by the existing handler', async () => {
  scenario.payments = [
    {
      order_id: ORDER_ID,
      payment_status: 'PENDING',
      payment_amount: 177,
      payment_currency: 'INR',
      cf_payment_id: 'pending-payment-reference',
    },
    {
      order_id: 'alfaaz_bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb',
      payment_status: 'SUCCESS',
      payment_amount: 177,
      payment_currency: 'INR',
      cf_payment_id: 'other-order-payment-reference',
    },
  ];

  const result = await invoke({ token: 'admin-token' });

  assert.equal(result.status, 200);
  assert.equal(result.json.payments.every((payment) =>
    !payment.checks.matchesExistingVerification
  ), true);
  assert.equal(result.json.would_existing_handler_confirm, false);
  assert.equal(scenario.databaseWrites, 0);
});

test('Cashfree order lookup failure logs only the safe stage and HTTP status', async () => {
  scenario.orderResponseStatus = 401;
  scenario.orderResponseBody = {
    message: 'PRIVATE PROVIDER DETAIL',
    customer_email: 'private@example.test',
    secret: 'never-log-this',
  };
  const logs = [];
  console.error = (...args) => logs.push(args);

  const result = await invoke({ token: 'admin-token' });
  console.error = originalConsoleError;

  assert.equal(result.status, 502);
  assert.deepEqual(result.json, {
    error: 'CASHFREE_DIAGNOSTIC_LOOKUP_FAILED',
    message: 'Cashfree order lookup failed.',
  });
  assert.equal(scenario.cashfreeRequests.length, 1);
  assert.deepEqual(logs, [[
    '[Cashfree admin diagnostic] Cashfree lookup returned non-2xx',
    { order_id: ORDER_ID, resource: 'order', status: 401 },
  ]]);
  assert.doesNotMatch(JSON.stringify(logs), /PRIVATE PROVIDER DETAIL|private@example\.test|never-log-this/);
  assert.equal(scenario.databaseWrites, 0);
});

test('Cashfree payments lookup failure is distinguished from order lookup failure', async () => {
  scenario.paymentsResponseStatus = 404;
  const logs = [];
  console.error = (...args) => logs.push(args);

  const result = await invoke({ token: 'admin-token' });
  console.error = originalConsoleError;

  assert.equal(result.status, 502);
  assert.deepEqual(result.json, {
    error: 'CASHFREE_DIAGNOSTIC_LOOKUP_FAILED',
    message: 'Cashfree payments lookup failed.',
  });
  assert.equal(scenario.cashfreeRequests.length, 2);
  assert.deepEqual(logs, [[
    '[Cashfree admin diagnostic] Cashfree lookup returned non-2xx',
    { order_id: ORDER_ID, resource: 'payments', status: 404 },
  ]]);
  assert.equal(scenario.databaseWrites, 0);
});

test('invalid order IDs and TEST configuration never contact Cashfree', async () => {
  const invalid = await invoke({ token: 'admin-token', orderId: 'not-an-order' });
  assert.equal(invalid.status, 400);
  assert.equal(scenario.cashfreeRequests.length, 0);

  process.env.CASHFREE_ENV = 'TEST';
  const testMode = await invoke({ token: 'admin-token' });
  assert.equal(testMode.status, 503);
  assert.equal(testMode.json.error, 'CASHFREE_LIVE_ONLY');
  assert.equal(scenario.cashfreeRequests.length, 0);
  assert.equal(scenario.databaseWrites, 0);
  process.env.CASHFREE_ENV = 'LIVE';
});

test('endpoint source contains no Supabase mutation methods', async () => {
  const source = await readFile(
    path.join(ROOT, 'server/api-handlers/admin/cashfree-diagnostic.ts'),
    'utf8'
  );
  assert.doesNotMatch(source, /\.insert\s*\(|\.update\s*\(|\.upsert\s*\(|\.delete\s*\(/);
});

import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHmac } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import test, { before, after } from 'node:test';

const ROOT = process.cwd();
const ORDER_ID = `alfaaz_${'a'.repeat(32)}`;
const REGISTRATION_ID = '11111111-1111-4111-8111-111111111111';
const SUPABASE_URL = 'http://' + '127.0.0.1:54321';

const originalFetch = globalThis.fetch;
const originalEnv = { ...process.env };
let handler;
let webhookHandler;
let tempDir;
let scenario;

const fakeServiceRoleJwt = () =>
  `x.${Buffer.from(JSON.stringify({ role: 'service_role' })).toString('base64url')}.x`;

function jsonResponse(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

async function mockedFetch(input, init = {}) {
  const url = new URL(typeof input === 'string' ? input : input.url);
  const method = init.method || input.method || 'GET';

  if (url.origin === SUPABASE_URL) {
    if (url.pathname === '/rest/v1/cashfree_orders' && method === 'GET') {
      return jsonResponse({
        id: 'cashfree-order-row-1',
        registration_id: REGISTRATION_ID,
        order_id: ORDER_ID,
        amount_inr: 149,
        currency: 'INR',
        payment_status: 'PENDING',
      });
    }

    if (url.pathname === '/rest/v1/cashfree_orders' && method === 'PATCH') {
      scenario.databaseUpdates.push(JSON.parse(init.body || '{}'));
      return new Response(null, { status: 204 });
    }

    if (url.pathname === '/rest/v1/registrations' && method === 'GET') {
      return jsonResponse({
        id: REGISTRATION_ID,
        registration_code: 'ALF-1001',
        registration_type: 'PARTICIPANT',
        full_name: 'Mock Participant',
        email: 'mock@example.com',
        entry_type: 'couple',
        amount_inr: 149,
        payment_status: 'pending',
        verified_at: null,
        ticket_id: null,
        updated_at: null,
      });
    }

    if (url.pathname === '/rest/v1/registrations' && method === 'PATCH') {
      scenario.registrationUpdates.push(JSON.parse(init.body || '{}'));
      return new Response(null, { status: 204 });
    }

    throw new Error(`Unexpected Supabase request: ${method} ${url.pathname}`);
  }

  if (['sandbox.cashfree.com', 'api.cashfree.com'].includes(url.hostname)) {
    scenario.cashfreeHosts.push(url.hostname);
    scenario.cashfreeCalls.push(url.pathname);

    if (url.pathname.endsWith('/payments')) {
      if (scenario.paymentsFailure) {
        return jsonResponse({ message: 'Mock Cashfree failure' }, 500);
      }
      return jsonResponse(scenario.payments);
    }

    if (url.pathname.includes('/orders/')) {
      if (scenario.orderFailure) {
        return jsonResponse({ message: 'Mock Cashfree failure' }, 500);
      }
      return jsonResponse({
        order_id: scenario.providerOrderId || ORDER_ID,
        order_amount: scenario.providerAmount ?? 149,
        order_currency: scenario.providerCurrency || 'INR',
        order_status: scenario.orderStatus || 'ACTIVE',
      });
    }
  }

  throw new Error(`Unexpected network request: ${method} ${url.href}`);
}

function successfulPayment(overrides = {}) {
  return {
    order_id: ORDER_ID,
    payment_status: 'SUCCESS',
    payment_amount: 149,
    payment_currency: 'INR',
    cf_payment_id: 'mock-payment-123',
    payment_group: 'upi',
    payment_time: '2026-11-29T10:00:00+05:30',
    ...overrides,
  };
}

async function invoke(url = `/api/payments/cashfree/status?order_id=${ORDER_ID}`, method = 'GET') {
  const server = http.createServer((req, res) => {
    Promise.resolve(handler(req, res)).catch((error) => {
      res.statusCode = 500;
      res.end(JSON.stringify({ error: error.message }));
    });
  });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));

  try {
    const response = await originalFetch(
      `http://127.0.0.1:${server.address().port}${url}`,
      { method }
    );
    return {
      status: response.status,
      json: await response.json(),
    };
  } finally {
    server.closeAllConnections?.();
    await new Promise((resolve) => server.close(resolve));
  }
}

async function invokeWebhook(rawBody, { timestamp, signature, method = 'POST' } = {}) {
  const server = http.createServer((req, res) => {
    Promise.resolve(webhookHandler(req, res)).catch((error) => {
      res.statusCode = 500;
      res.end(JSON.stringify({ error: error.message }));
    });
  });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));

  try {
    const headers = { 'Content-Type': 'application/json' };
    if (timestamp !== undefined) headers['x-webhook-timestamp'] = timestamp;
    if (signature !== undefined) headers['x-webhook-signature'] = signature;

    const response = await originalFetch(
      `http://127.0.0.1:${server.address().port}/api/payments/cashfree/webhook`,
      {
        method,
        headers,
        body: method === 'POST' ? rawBody : undefined,
      }
    );
    return {
      status: response.status,
      json: await response.json(),
    };
  } finally {
    server.closeAllConnections?.();
    await new Promise((resolve) => server.close(resolve));
  }
}

function resetScenario(overrides = {}) {
  scenario = {
    orderStatus: 'ACTIVE',
    payments: [],
    databaseUpdates: [],
    registrationUpdates: [],
    cashfreeCalls: [],
    cashfreeHosts: [],
    orderFailure: false,
    paymentsFailure: false,
    ...overrides,
  };
}

before(async () => {
  tempDir = await mkdtemp(path.join(ROOT, '.tmp-cashfree-test-'));

  execFileSync('npx', [
    'tsc',
    '--ignoreConfig',
    '--rootDir', '.',
    '--target', 'ES2022',
    '--module', 'NodeNext',
    '--moduleResolution', 'NodeNext',
    '--esModuleInterop',
    '--skipLibCheck',
    '--strict',
    '--outDir', tempDir,
    path.join(ROOT, 'server/api-handlers/payments/cashfree/status.ts'),
    path.join(ROOT, 'server/api-handlers/payments/cashfree/webhook.ts'),
  ], { cwd: ROOT, stdio: 'pipe' });

  process.env.SUPABASE_URL = SUPABASE_URL;
  process.env.SUPABASE_SERVICE_ROLE_KEY = fakeServiceRoleJwt();
  process.env.CASHFREE_ENV = 'TEST';
  process.env.CASHFREE_APP_ID = 'mock-app-id';
  process.env.CASHFREE_SECRET_KEY = 'mock-secret-key';
  process.env.TICKET_SIGNING_SECRET = 'test-signing-secret-for-cashfree-suite';

  globalThis.fetch = mockedFetch;

  const module = await import(
    pathToFileURL(path.join(tempDir, 'server/api-handlers/payments/cashfree/status.js')).href
  );
  handler = module.default;

  const webhookModule = await import(
    pathToFileURL(path.join(tempDir, 'server/api-handlers/payments/cashfree/webhook.js')).href
  );
  webhookHandler = webhookModule.default;
});

after(async () => {
  globalThis.fetch = originalFetch;

  for (const key of Object.keys(process.env)) {
    if (!(key in originalEnv)) delete process.env[key];
  }
  for (const [key, value] of Object.entries(originalEnv)) {
    process.env[key] = value;
  }

  if (tempDir) await rm(tempDir, { recursive: true, force: true });
});

test('1. Successful Cashfree payment is confirmed and saved as PAID', async () => {
  resetScenario({
    orderStatus: 'PAID',
    payments: [successfulPayment()],
  });

  const result = await invoke();

  assert.equal(result.status, 200);
  assert.equal(result.json.status, 'confirmed');
  assert.deepEqual(scenario.cashfreeHosts, ['sandbox.cashfree.com', 'sandbox.cashfree.com']);
  assert.equal(result.json.amountPaid, 149);
  assert.equal(result.json.paymentId, 'mock-payment-123');
  assert.equal(result.json.registrationId, REGISTRATION_ID);

  assert.equal(scenario.databaseUpdates.length, 1);
  assert.equal(scenario.databaseUpdates[0].payment_status, 'PAID');
  assert.equal(scenario.databaseUpdates[0].cf_payment_id, 'mock-payment-123');
  assert.ok(result.json.ticket?.ticketId);
  assert.ok(result.json.ticket?.qrVerificationUrl);
  assert.equal(scenario.registrationUpdates.length, 1);
  assert.equal(scenario.registrationUpdates[0].payment_status, 'verified');
});

test('2. Pending Cashfree payment remains pending and is not marked PAID', async () => {
  resetScenario({
    orderStatus: 'ACTIVE',
    payments: [],
  });

  const result = await invoke();

  assert.equal(result.status, 200);
  assert.equal(result.json.status, 'pending');
  assert.equal(scenario.databaseUpdates.length, 1);
  assert.equal('payment_status' in scenario.databaseUpdates[0], false);
});

test('3. Mismatched provider amount is rejected without updating the database', async () => {
  resetScenario({
    orderStatus: 'PAID',
    providerAmount: 999,
    payments: [successfulPayment()],
  });

  const result = await invoke();

  assert.equal(result.status, 502);
  assert.equal(result.json.error, 'CASHFREE_ORDER_MISMATCH');
  assert.equal(scenario.databaseUpdates.length, 0);
});

test('4. Invalid order ID is rejected before any external request', async () => {
  resetScenario();

  const result = await invoke('/api/payments/cashfree/status?order_id=invalid');

  assert.equal(result.status, 400);
  assert.equal(result.json.error, 'INVALID_ORDER_ID');
  assert.equal(scenario.cashfreeCalls.length, 0);
});

test('5. Cashfree API failure does not update the payment record', async () => {
  resetScenario({ orderFailure: true });

  const result = await invoke();

  assert.equal(result.status, 502);
  assert.equal(result.json.error, 'CASHFREE_STATUS_FAILED');
  assert.equal(scenario.databaseUpdates.length, 0);
});

test('6. Successful payment without a Cashfree payment reference is rejected', async () => {
  resetScenario({
    orderStatus: 'PAID',
    payments: [successfulPayment({ cf_payment_id: null })],
  });

  const result = await invoke();

  assert.equal(result.status, 502);
  assert.equal(result.json.error, 'CASHFREE_PAYMENT_REFERENCE_MISSING');
  assert.equal(scenario.databaseUpdates.length, 0);
});

test('7. LIVE environment uses the Cashfree production API host', async () => {
  process.env.CASHFREE_ENV = 'LIVE';
  resetScenario({
    orderStatus: 'PAID',
    payments: [successfulPayment()],
  });

  try {
    const result = await invoke();
    assert.equal(result.status, 200);
    assert.equal(result.json.status, 'confirmed');
    assert.deepEqual(scenario.cashfreeHosts, ['api.cashfree.com', 'api.cashfree.com']);
    assert.equal(scenario.databaseUpdates[0].payment_status, 'PAID');
  } finally {
    process.env.CASHFREE_ENV = 'TEST';
  }
});

test('8. Failed or expired Cashfree payment returns failed with retry enabled and no ticket', async () => {
  resetScenario({
    orderStatus: 'EXPIRED',
    payments: [successfulPayment({ payment_status: 'FAILED' })],
  });

  const result = await invoke();

  assert.equal(result.status, 200);
  assert.equal(result.json.status, 'failed');
  assert.equal(result.json.canRetry, true);
  assert.equal(result.json.ticket, undefined);
  assert.equal(scenario.databaseUpdates.length, 1);
  assert.equal(scenario.databaseUpdates[0].payment_status, 'FAILED');
  assert.equal(scenario.registrationUpdates.length, 0);
});

test('9. Cancelled or dropped Cashfree payment returns cancelled with retry enabled and no ticket', async () => {
  resetScenario({
    orderStatus: 'ACTIVE',
    payments: [successfulPayment({ payment_status: 'USER_DROPPED' })],
  });

  const result = await invoke();

  assert.equal(result.status, 200);
  assert.equal(result.json.status, 'cancelled');
  assert.equal(result.json.canRetry, true);
  assert.equal(result.json.ticket, undefined);
  assert.equal(scenario.databaseUpdates.length, 1);
  assert.equal(scenario.databaseUpdates[0].payment_status, 'CANCELLED');
  assert.equal(scenario.registrationUpdates.length, 0);
});

test('10. Cashfree webhook validates HMAC-SHA256 signature and rejects tampered/missing signatures', async () => {
  const payload = JSON.stringify({
    type: 'PAYMENT_SUCCESS_WEBHOOK',
    data: {
      order: {
        order_id: ORDER_ID,
      },
    },
  });
  const timestamp = '1732900000123';
  const validSignature = createHmac('sha256', process.env.CASHFREE_SECRET_KEY)
    .update(`${timestamp}${payload}`)
    .digest('base64');

  // Missing signature fails with 401
  resetScenario({ orderStatus: 'PAID', payments: [successfulPayment()] });
  const missingSig = await invokeWebhook(payload, { timestamp });
  assert.equal(missingSig.status, 401);
  assert.equal(missingSig.json.error, 'INVALID_WEBHOOK_SIGNATURE');
  assert.equal(scenario.databaseUpdates.length, 0);

  // Tampered signature fails with 401
  const tamperedSig = await invokeWebhook(payload, {
    timestamp,
    signature: 'tampered-invalid-signature==',
  });
  assert.equal(tamperedSig.status, 401);
  assert.equal(tamperedSig.json.error, 'INVALID_WEBHOOK_SIGNATURE');
  assert.equal(scenario.databaseUpdates.length, 0);

  // Valid signature succeeds and syncs PAID status
  const validRes = await invokeWebhook(payload, {
    timestamp,
    signature: validSignature,
  });
  assert.equal(validRes.status, 200);
  assert.deepEqual(validRes.json, {
    received: true,
    orderId: ORDER_ID,
    status: 'confirmed',
  });
  assert.equal(scenario.databaseUpdates.length, 1);
  assert.equal(scenario.databaseUpdates[0].payment_status, 'PAID');
  assert.equal(scenario.registrationUpdates.length, 1);
  assert.equal(scenario.registrationUpdates[0].payment_status, 'verified');
});

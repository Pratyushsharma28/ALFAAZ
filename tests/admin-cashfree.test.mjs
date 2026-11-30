import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import test, { after, before, beforeEach } from 'node:test';
import { build } from 'esbuild';

const ROOT = process.cwd();
const SUPABASE_URL = 'http://127.0.0.1:54321';
const ADMIN_ID = '11111111-1111-4111-8111-111111111111';
const PARTICIPANT_ID = '22222222-2222-4222-8222-222222222222';
const REGISTRATION_ID = '33333333-3333-4333-8333-333333333333';
const originalFetch = globalThis.fetch;
const originalEnv = { ...process.env };
let tempDir;
let handler;
let scenario;

const serviceRoleJwt = () =>
  `x.${Buffer.from(JSON.stringify({ role: 'service_role' })).toString('base64url')}.x`;

function jsonResponse(data, status = 200, headers = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json', ...headers },
  });
}

const cashfreeRows = [
  {
    id: 'order-row-1',
    registration_id: REGISTRATION_ID,
    order_id: 'alfaaz_order_1',
    cf_order_id: 'cf-order-1',
    amount_inr: 149,
    currency: 'INR',
    order_status: 'PAID',
    payment_status: 'PAID',
    cf_payment_id: 'cf-payment-1',
    payment_method: 'upi',
    payment_time: '2026-11-30T10:00:00.000Z',
    created_at: '2026-11-30T09:55:00.000Z',
    payment_session_id: 'must-not-leave-server',
  },
  {
    id: 'order-row-2',
    registration_id: '44444444-4444-4444-8444-444444444444',
    order_id: 'alfaaz_order_2',
    cf_order_id: 'cf-order-2',
    amount_inr: 59,
    currency: 'INR',
    order_status: 'ACTIVE',
    payment_status: 'PENDING',
    cf_payment_id: null,
    payment_method: null,
    payment_time: null,
    created_at: '2026-11-30T09:50:00.000Z',
    payment_session_id: 'also-private',
  },
];

async function mockFetch(input, init = {}) {
  const url = new URL(typeof input === 'string' ? input : input.url);
  const method = init.method || input.method || 'GET';
  const requestHeaders = new Headers(init.headers || input.headers);

  if (url.origin !== SUPABASE_URL) {
    throw new Error(`Unexpected network request: ${method} ${url.href}`);
  }

  if (url.pathname === '/auth/v1/user' && method === 'GET') {
    const authorization = requestHeaders.get('Authorization') || '';
    const token = authorization.replace(/^Bearer\s+/i, '');
    if (token === 'admin-token') {
      return jsonResponse({ id: ADMIN_ID, email: 'admin@alfaaz.test' });
    }
    if (token === 'participant-token') {
      return jsonResponse({ id: PARTICIPANT_ID, email: 'guest@example.test' });
    }
    return jsonResponse({ message: 'Invalid token' }, 401);
  }

  if (url.pathname === '/rest/v1/admin_users' && method === 'GET') {
    const userId = url.searchParams.get('user_id')?.replace(/^eq\./, '');
    return jsonResponse(
      userId === ADMIN_ID
        ? [{ user_id: ADMIN_ID, role: 'super_admin', is_active: true }]
        : []
    );
  }

  if (url.pathname === '/rest/v1/cashfree_orders' && method === 'GET') {
    scenario.cashfreeQueries += 1;
    if (url.searchParams.get('select') === 'id') {
      const registrationId = url.searchParams.get('registration_id')?.replace(/^eq\./, '');
      const paid = cashfreeRows.find(
        (row) =>
          row.registration_id === registrationId &&
          row.payment_status === url.searchParams.get('payment_status')?.replace(/^eq\./, '')
      );
      return jsonResponse(paid ? [{ id: paid.id }] : []);
    }

    const range = requestHeaders.get('range') || '0-500';
    const match = range.match(/^(\d+)-(\d+)$/);
    const from = Number(url.searchParams.get('offset') ?? (match ? Number(match[1]) : 0));
    const count = Number(url.searchParams.get('limit') ?? (match ? Number(match[2]) - Number(match[1]) + 1 : 501));
    scenario.offsets.push(from);
    const selectedColumns = (url.searchParams.get('select') || '*').split(',');
    const rows = cashfreeRows.slice(from, from + count).map((row) =>
      selectedColumns.includes('*')
        ? row
        : Object.fromEntries(selectedColumns.filter((column) => column in row).map((column) => [column, row[column]]))
    );
    return jsonResponse(rows, 200, {
      'Content-Range': `${from}-${from + rows.length - 1}/${cashfreeRows.length}`,
    });
  }

  throw new Error(`Unexpected Supabase request: ${method} ${url.pathname}`);
}

async function invoke({ token, url = '/api/admin/cashfree-payments', method = 'GET' } = {}) {
  const server = http.createServer((req, res) => {
    if (token) req.headers.authorization = `Bearer ${token}`;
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
  tempDir = await mkdtemp(path.join(ROOT, '.tmp-admin-cashfree-test-'));
  const compiledFile = path.join(tempDir, 'cashfree-payments.mjs');
  await build({
    entryPoints: [path.join(ROOT, 'server/api-handlers/admin/cashfree-payments.ts')],
    outfile: compiledFile,
    bundle: true,
    platform: 'node',
    format: 'esm',
    target: 'node22',
    packages: 'external',
  });
  process.env.SUPABASE_URL = SUPABASE_URL;
  process.env.SUPABASE_SERVICE_ROLE_KEY = serviceRoleJwt();
  globalThis.fetch = mockFetch;
  const compiled = await import(pathToFileURL(compiledFile).href);
  handler = compiled.default;
});

after(async () => {
  globalThis.fetch = originalFetch;
  for (const key of Object.keys(process.env)) {
    if (!(key in originalEnv)) delete process.env[key];
  }
  for (const [key, value] of Object.entries(originalEnv)) process.env[key] = value;
  if (tempDir) await rm(tempDir, { recursive: true, force: true });
});

beforeEach(() => {
  scenario = { cashfreeQueries: 0, offsets: [] };
});

test('anonymous callers are rejected before Cashfree data is queried', async () => {
  const result = await invoke();
  assert.equal(result.status, 401);
  assert.equal(result.json.error, 'UNAUTHENTICATED');
  assert.equal(scenario.cashfreeQueries, 0);
});

test('authenticated participants are rejected before Cashfree data is queried', async () => {
  const result = await invoke({ token: 'participant-token' });
  assert.equal(result.status, 403);
  assert.equal(result.json.error, 'ACCESS_DENIED');
  assert.equal(scenario.cashfreeQueries, 0);
});

test('authorized admins receive paginated Cashfree records without session credentials', async () => {
  const first = await invoke({ token: 'admin-token', url: '/api/admin/cashfree-payments?limit=1' });
  assert.equal(first.status, 200);
  assert.equal(first.json.records.length, 1);
  assert.equal(first.json.hasMore, true);
  assert.equal(first.json.records[0].payment_method, 'upi');
  assert.equal(first.json.records[0].order_id, 'alfaaz_order_1');
  assert.equal(first.json.records[0].cf_payment_id, 'cf-payment-1');
  assert.equal(first.json.records[0].amount_inr, 149);
  assert.equal(first.json.records[0].payment_time, '2026-11-30T10:00:00.000Z');
  assert.equal('payment_session_id' in first.json.records[0], false);

  const second = await invoke({ token: 'admin-token', url: '/api/admin/cashfree-payments?limit=1&offset=1' });
  assert.equal(second.status, 200);
  assert.deepEqual(scenario.offsets, [0, 1]);
  assert.equal(second.json.records[0].payment_status, 'PENDING');
  assert.equal(second.json.hasMore, false);
});

test('admin paid-status lookup returns only the result, not payment records', async () => {
  const paid = await invoke({
    token: 'admin-token',
    url: `/api/admin/cashfree-payments?registrationId=${REGISTRATION_ID}`,
  });
  assert.deepEqual(paid.json, { registrationId: REGISTRATION_ID, paid: true });

  const unpaid = await invoke({
    token: 'admin-token',
    url: '/api/admin/cashfree-payments?registrationId=55555555-5555-4555-8555-555555555555',
  });
  assert.deepEqual(unpaid.json, {
    registrationId: '55555555-5555-4555-8555-555555555555',
    paid: false,
  });
});

test('participant cannot query another registration by supplying its ID', async () => {
  const result = await invoke({
    token: 'participant-token',
    url: `/api/admin/cashfree-payments?registrationId=${REGISTRATION_ID}`,
  });
  assert.equal(result.status, 403);
  assert.equal(scenario.cashfreeQueries, 0);
});

test('admin client uses the protected endpoint and does not query cashfree_orders directly', async () => {
  const source = await (await import('node:fs/promises')).readFile(
    path.join(ROOT, 'src/services/adminApi.ts'),
    'utf8'
  );
  assert.match(source, /fetchCashfreeAdminPayments\(\)/);
  assert.match(source, /\/api\/admin\/cashfree-payments/);
  assert.match(source, /hasSuccessfulCashfreePayment/);
  assert.doesNotMatch(source, /from\('cashfree_orders'\)/);
  const dashboardBlock = source.slice(
    source.indexOf('export async function fetchAdminDashboardData'),
    source.indexOf('// Index registrations by both id')
  );
  assert.match(dashboardBlock, /fetchCashfreeAdminPayments\(\)/);
  const updateBlock = source.slice(source.indexOf('export async function updatePaymentVerificationStatus'));
  assert.match(updateBlock, /await hasSuccessfulCashfreePayment\(submission\.registrationId\)/);
  assert.match(updateBlock, /ALREADY_VERIFIED/);
});

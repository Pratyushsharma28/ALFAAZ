import assert from 'node:assert/strict';
import { execFile, execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

const WORKSPACE_ROOT = process.cwd();

const ADMIN_USER = {
  id: '11111111-1111-4111-8111-111111111111',
  email: 'admin@alfaaz.test',
  email_confirmed_at: '2026-12-01T10:00:00.000Z',
};

const STAFF_A = {
  id: '22222222-2222-4222-8222-222222222222',
  email: 'staff.a@alfaaz.test',
  email_confirmed_at: '2026-12-01T10:00:00.000Z',
};

const AUDIENCE_USER = {
  id: '66666666-6666-4666-8666-666666666666',
  email: 'audience.guest@example.com',
  email_confirmed_at: '2026-12-10T10:00:00.000Z',
};

const PARTICIPANT_USER = {
  id: '44444444-4444-4444-8444-444444444444',
  email: 'performer.guest@example.com',
  email_confirmed_at: '2026-12-10T10:00:00.000Z',
};

// Minimal valid 1x1 PNG file header + bytes for proof upload tests
const SAMPLE_PNG_BUFFER = Buffer.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
  0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
  0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01,
  0x08, 0x06, 0x00, 0x00, 0x00, 0x1f, 0x15, 0xc4,
  0x89, 0x00, 0x00, 0x00, 0x0a, 0x49, 0x44, 0x41,
  0x54, 0x78, 0x9c, 0x63, 0x00, 0x01, 0x00, 0x00,
  0x05, 0x00, 0x01, 0x0d, 0x0a, 0x2d, 0xb4, 0x00,
  0x00, 0x00, 0x00, 0x49, 0x45, 0x4e, 0x44, 0xae,
  0x42, 0x60, 0x82,
]);

function makeFakeServiceRoleJwt() {
  const header = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
  const payload = Buffer.from(JSON.stringify({ role: 'service_role', iss: 'supabase' })).toString('base64url');
  return `${header}.${payload}.mock-sig`;
}

function createMockSupabaseServer({ omitRegistrationTypeColumn = false } = {}) {
  const db = {
    authUsers: [ADMIN_USER, STAFF_A, AUDIENCE_USER, PARTICIPANT_USER],
    admin_users: [
      {
        user_id: ADMIN_USER.id,
        email: ADMIN_USER.email,
        full_name: 'Chief Organizer',
        role: 'super_admin',
        is_active: true,
      },
    ],
    staff_users: [
      {
        id: 'stf-row-a',
        user_id: STAFF_A.id,
        email: STAFF_A.email,
        full_name: 'Gate Staff A',
        role: 'checkin_staff',
        is_active: true,
        authorized_by: ADMIN_USER.id,
        authorized_at: '2026-12-01T10:00:00.000Z',
      },
    ],
    registrations: [],
    payment_submissions: [],
    cashfree_orders: [],
    ticket_checkins: [],
    ticket_checkin_audit_logs: [],
    storageObjects: new Map(),
  };

  function applyFilters(rows, searchParams) {
    let result = [...rows];
    for (const [key, val] of searchParams.entries()) {
      if (['select', 'order', 'limit', 'on_conflict'].includes(key)) continue;
      if (val.startsWith('eq.')) {
        const expected = val.slice(3);
        result = result.filter((r) => String(r[key] ?? '') === expected);
      } else if (val.startsWith('ilike.')) {
        const expected = val.slice(6).toLowerCase();
        result = result.filter((r) => String(r[key] ?? '').toLowerCase() === expected);
      } else if (val.startsWith('in.(') && val.endsWith(')')) {
        const items = val
          .slice(4, -1)
          .split(',')
          .map((s) => s.replace(/^"|"$/g, '').trim());
        result = result.filter((r) => items.includes(String(r[key] ?? '')));
      }
    }

    const orderParam = searchParams.get('order');
    if (orderParam) {
      const [col, dir] = orderParam.split('.');
      const desc = dir?.toLowerCase() === 'desc';
      result.sort((a, b) => {
        const vA = String(a[col] ?? '');
        const vB = String(b[col] ?? '');
        return desc ? vB.localeCompare(vA) : vA.localeCompare(vB);
      });
    }

    const limitParam = Number(searchParams.get('limit'));
    if (Number.isFinite(limitParam) && limitParam > 0) {
      result = result.slice(0, limitParam);
    }

    return result;
  }

  const regProperties = {
    id: { type: 'string' },
    registration_code: { type: 'string' },
    entry_type: { type: 'string' },
    amount_inr: { type: 'integer' },
    full_name: { type: 'string' },
    email: { type: 'string' },
    mobile_number: { type: 'string' },
    college_name: { type: 'string' },
    city: { type: 'string' },
    categories: { type: 'array' },
    team_or_individual_name: { type: 'string' },
    participant_count: { type: 'integer' },
    participant_names: { type: 'string' },
    team_leader_name: { type: 'string' },
    emergency_contact_number: { type: 'string' },
    payment_status: { type: 'string' },
    utr: { type: 'string' },
    proof_storage_path: { type: 'string' },
    proof_mime_type: { type: 'string' },
    proof_file_name: { type: 'string' },
    idempotency_key: { type: 'string' },
    verified_at: { type: 'string' },
    created_at: { type: 'string' },
  };

  const subProperties = {
    id: { type: 'string' },
    registration_id: { type: 'string' },
    registration_code: { type: 'string' },
    entry_type: { type: 'string' },
    amount_inr: { type: 'integer' },
    utr: { type: 'string' },
    proof_storage_path: { type: 'string' },
    proof_mime_type: { type: 'string' },
    proof_file_name: { type: 'string' },
    proof_file_size: { type: 'integer' },
    full_name: { type: 'string' },
    team_or_individual_name: { type: 'string' },
    email: { type: 'string' },
    mobile_number: { type: 'string' },
    college_name: { type: 'string' },
    verification_status: { type: 'string' },
    admin_remarks: { type: 'string' },
    idempotency_key: { type: 'string' },
    verified_at: { type: 'string' },
    created_at: { type: 'string' },
  };

  if (!omitRegistrationTypeColumn) {
    regProperties.registration_type = { type: 'string' };
    subProperties.registration_type = { type: 'string' };
  }

  const server = http.createServer(async (req, res) => {
    const parsed = new URL(req.url || '/', 'http://127.0.0.1');
    const chunks = [];
    for await (const c of req) chunks.push(c);
    const rawBuffer = Buffer.concat(chunks);

    const send = (status, data) => {
      res.statusCode = status;
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify(data));
    };

    if (parsed.pathname === '/auth/v1/user') {
      const token = (req.headers.authorization || '').replace(/^Bearer\s+/i, '').trim();
      const map = {
        'token-admin': ADMIN_USER,
        'token-staff-a': STAFF_A,
        'token-audience': AUDIENCE_USER,
        'token-participant': PARTICIPANT_USER,
      };
      const user = map[token];
      if (!user) return send(401, { message: 'Invalid JWT' });
      return send(200, {
        id: user.id,
        email: user.email,
        email_confirmed_at: user.email_confirmed_at,
        aud: 'authenticated',
      });
    }

    if (parsed.pathname === '/auth/v1/admin/users' && req.method === 'GET') {
      return send(200, { users: db.authUsers, total: db.authUsers.length });
    }

    // Supabase Storage upload/delete mock
    if (parsed.pathname.startsWith('/storage/v1/object/')) {
      const objectKey = parsed.pathname.slice('/storage/v1/object/'.length);
      if (req.method === 'POST' || req.method === 'PUT') {
        db.storageObjects.set(objectKey, rawBuffer);
        const relPath = objectKey.replace(/^payment-proofs\//, '');
        return send(200, { Key: objectKey, path: relPath });
      }
      if (req.method === 'DELETE') {
        db.storageObjects.delete(objectKey);
        return send(200, []);
      }
    }

    if (parsed.pathname === '/rest/v1/' && req.method === 'GET') {
      return send(200, {
        definitions: {
          registrations: { properties: regProperties },
          payment_submissions: { properties: subProperties },
        },
      });
    }

    const bodyText = rawBuffer.toString('utf8');
    const body = bodyText && req.headers['content-type']?.includes('json') ? JSON.parse(bodyText) : null;

    if (parsed.pathname === '/rest/v1/rpc/perform_atomic_ticket_checkin' && req.method === 'POST') {
      const ticketId = String(body.p_ticket_id || '').trim().toUpperCase();
      const registrationId = String(body.p_registration_id || '').trim();
      const registrationCode = String(body.p_registration_code || '').trim();
      const registrationType = body.p_registration_type === 'AUDIENCE' ? 'AUDIENCE' : 'PARTICIPANT';
      const scanMethod = body.p_scan_method === 'manual' ? 'manual' : 'qr';

      const existing = db.ticket_checkins.find(
        (r) => r.ticket_id === ticketId || r.registration_id === registrationId
      );
      if (existing) {
        return send(200, {
          outcome: 'ALREADY_CHECKED_IN',
          checked_in_at: existing.checked_in_at,
          checked_in_by_name: existing.checked_in_by_name,
          checked_in_by_email: existing.checked_in_by_email,
        });
      }

      const nowIso = new Date().toISOString();
      const checkinRow = {
        id: `chk-${db.ticket_checkins.length + 1}`,
        ticket_id: ticketId,
        registration_id: registrationId,
        registration_code: registrationCode,
        registration_type: registrationType,
        checked_in_at: nowIso,
        checked_in_by_user_id: body.p_staff_user_id,
        checked_in_by_email: body.p_staff_email || '',
        checked_in_by_name: body.p_staff_name || '',
        scan_method: scanMethod,
        created_at: nowIso,
      };
      db.ticket_checkins.push(checkinRow);
      db.ticket_checkin_audit_logs.push({
        id: `aud-${db.ticket_checkin_audit_logs.length + 1}`,
        action: 'CHECKED_IN',
        ticket_id: ticketId,
        registration_id: registrationId,
        registration_code: registrationCode,
        registration_type: registrationType,
        performed_by_user_id: body.p_staff_user_id,
        performed_by_email: body.p_staff_email || '',
        performed_by_role: 'staff',
        original_checked_in_at: nowIso,
        original_staff_user_id: body.p_staff_user_id,
        reason: scanMethod === 'manual' ? 'Manual gate check-in' : 'QR camera check-in',
        created_at: nowIso,
      });

      return send(200, {
        outcome: 'ENTRY_APPROVED',
        checked_in_at: nowIso,
        checked_in_by_name: checkinRow.checked_in_by_name,
        checked_in_by_email: checkinRow.checked_in_by_email,
      });
    }

    if (parsed.pathname === '/rest/v1/rpc/reverse_ticket_checkin_atomic' && req.method === 'POST') {
      const ticketId = String(body.p_ticket_id || '').trim().toUpperCase();
      const reason = String(body.p_reason || '').trim().slice(0, 300);
      const idx = db.ticket_checkins.findIndex((r) => r.ticket_id === ticketId);
      if (idx < 0) {
        return send(200, { reversed: false, not_found: true, ticket_id: ticketId });
      }
      const [deleted] = db.ticket_checkins.splice(idx, 1);
      db.ticket_checkin_audit_logs.push({
        id: `aud-${db.ticket_checkin_audit_logs.length + 1}`,
        action: 'REVERSED',
        ticket_id: deleted.ticket_id,
        registration_id: deleted.registration_id,
        registration_code: deleted.registration_code,
        registration_type: deleted.registration_type || 'PARTICIPANT',
        performed_by_user_id: body.p_admin_user_id,
        performed_by_email: body.p_admin_email || '',
        performed_by_role: 'admin',
        original_checked_in_at: deleted.checked_in_at,
        original_staff_user_id: deleted.checked_in_by_user_id,
        reason,
        created_at: new Date().toISOString(),
      });
      return send(200, {
        reversed: true,
        not_found: false,
        ticket_id: deleted.ticket_id,
        registration_id: deleted.registration_id,
        registration_code: deleted.registration_code,
      });
    }

    if (parsed.pathname.startsWith('/rest/v1/')) {
      const table = parsed.pathname.slice('/rest/v1/'.length);
      if (!Array.isArray(db[table])) {
        return send(404, { code: '42P01', message: `relation "public.${table}" does not exist` });
      }

      const accept = req.headers.accept || '';
      const isSingleObject = accept.includes('application/vnd.pgrst.object+json');

      if (req.method === 'GET') {
        const rows = applyFilters(db[table], parsed.searchParams);
        if (isSingleObject) {
          if (rows.length === 0) {
            return send(406, { code: 'PGRST116', message: 'JSON object requested, multiple (or no) rows returned' });
          }
          return send(200, rows[0]);
        }
        return send(200, rows);
      }

      if (req.method === 'POST') {
        const items = Array.isArray(body) ? body : [body];
        const inserted = [];
        for (const item of items) {
          if (
            omitRegistrationTypeColumn &&
            (table === 'registrations' || table === 'payment_submissions') &&
            Object.prototype.hasOwnProperty.call(item, 'registration_type')
          ) {
            return send(400, {
              code: 'PGRST204',
              message: `Could not find the 'registration_type' column of '${table}' in the schema cache`,
            });
          }

          const row = {
            id: item.id || `${table}-${db[table].length + 1}`,
            created_at: new Date().toISOString(),
            ...item,
          };
          db[table].push(row);
          inserted.push(row);
        }
        return send(201, isSingleObject ? inserted[0] : inserted);
      }

      if (req.method === 'PATCH') {
        const matched = applyFilters(db[table], parsed.searchParams);
        for (const row of matched) {
          Object.assign(row, body);
        }
        if (isSingleObject) {
          if (matched.length === 0) return send(406, { code: 'PGRST116', message: '0 rows' });
          return send(200, matched[0]);
        }
        return send(200, matched);
      }
    }

    return send(404, { error: 'Unhandled route', pathname: parsed.pathname });
  });

  return { server, db };
}

async function callApiOverHttp(handler, { method = 'GET', url = '/', headers = {}, body = undefined } = {}) {
  const appServer = http.createServer((req, res) => {
    Promise.resolve(handler(req, res)).catch((err) => {
      res.statusCode = 500;
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({ error: 'TEST_UNHANDLED', message: err.message }));
    });
  });

  await new Promise((resolve) => appServer.listen(0, '127.0.0.1', resolve));
  const { port } = appServer.address();

  try {
    const res = await fetch(`http://127.0.0.1:${port}${url}`, {
      method,
      headers,
      body,
    });
    const arrayBuffer = await res.arrayBuffer();
    const buf = Buffer.from(arrayBuffer);
    const text = buf.toString('utf8');
    let json = null;
    try {
      json = JSON.parse(text);
    } catch {
      json = null;
    }
    return {
      status: res.status,
      headers: Object.fromEntries(res.headers.entries()),
      buffer: buf,
      text,
      json,
    };
  } finally {
    appServer.closeAllConnections?.();
    await new Promise((resolve) => appServer.close(resolve));
  }
}

let tempDir;
let mockServer;
let db;
let handlers;

before(async () => {
  tempDir = mkdtempSync(path.join(WORKSPACE_ROOT, '.tmp-audience-test-'));
  execFileSync(
    'npx',
    [
      'tsc',
      '--ignoreConfig',
      '--rootDir',
      '.',
      '--target',
      'ES2022',
      '--module',
      'NodeNext',
      '--moduleResolution',
      'NodeNext',
      '--esModuleInterop',
      '--skipLibCheck',
      '--strict',
      '--outDir',
      tempDir,
      path.join(WORKSPACE_ROOT, 'api/registrations.ts'),
      path.join(WORKSPACE_ROOT, 'api/registrations/payment-proof.ts'),
      path.join(WORKSPACE_ROOT, 'api/participant/registrations.ts'),
      path.join(WORKSPACE_ROOT, 'api/participant/resubmit-proof.ts'),
      path.join(WORKSPACE_ROOT, 'api/participant/ticket.ts'),
      path.join(WORKSPACE_ROOT, 'api/tickets/verify.ts'),
      path.join(WORKSPACE_ROOT, 'api/staff/session.ts'),
      path.join(WORKSPACE_ROOT, 'api/staff/checkin.ts'),
      path.join(WORKSPACE_ROOT, 'server/api-handlers/admin/checkins.ts'),
    ],
    { cwd: WORKSPACE_ROOT, stdio: 'pipe' }
  );

  const mock = createMockSupabaseServer({ omitRegistrationTypeColumn: false });
  mockServer = mock.server;
  db = mock.db;

  await new Promise((resolve) => mockServer.listen(0, '127.0.0.1', resolve));
  const address = mockServer.address();
  process.env.SUPABASE_URL = `http://127.0.0.1:${address.port}`;
  process.env.SUPABASE_SERVICE_ROLE_KEY = makeFakeServiceRoleJwt();
  process.env.TICKET_SIGNING_SECRET = 'test-signing-secret-for-audience-suite';

  const importCompiled = async (relPath) =>
    import(pathToFileURL(path.join(tempDir, relPath)).href);

  handlers = {
    registrations: (await importCompiled('api/registrations.js')).default,
    paymentProof: (await importCompiled('api/registrations/payment-proof.js')).default,
    participantRegs: (await importCompiled('api/participant/registrations.js')).default,
    participantResubmit: (await importCompiled('api/participant/resubmit-proof.js')).default,
    participantTicket: (await importCompiled('api/participant/ticket.js')).default,
    verifyPublic: (await importCompiled('api/tickets/verify.js')).default,
    staffSession: (await importCompiled('api/staff/session.js')).default,
    staffCheckin: (await importCompiled('api/staff/checkin.js')).default,
    adminCheckins: (await importCompiled('server/api-handlers/admin/checkins.js')).default,
  };
});

after(async () => {
  if (mockServer) {
    mockServer.closeAllConnections?.();
    await new Promise((resolve) => mockServer.close(resolve));
  }
  if (tempDir) {
    rmSync(tempDir, { recursive: true, force: true });
  }
});

let audienceRegId = '';
let audienceRegCode = '';
let participantRegId = '';
let participantRegCode = '';

test('1. Participant registrations preserve fees (₹99/₹149/₹199) and assign permanent PARTICIPANT registration_type', async () => {
  // Tampered participant fee rejected
  const badFeeRes = await callApiOverHttp(handlers.registrations, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      registrationType: 'PARTICIPANT',
      entryType: 'individual',
      expectedFeeInr: 59,
      fullName: 'Tamper Performer',
      email: PARTICIPANT_USER.email,
      mobileNumber: '9876543210',
      collegeName: 'Quad AI',
      city: 'Bengaluru',
      categories: ['Poetry'],
      teamOrIndividualName: 'Tamper Performer',
      participantCount: 1,
      participantNames: 'Tamper Performer',
      teamLeaderName: 'Tamper Performer',
      emergencyContactNumber: '9876543211',
    }),
  });
  assert.equal(badFeeRes.status, 400);
  assert.equal(badFeeRes.json.error, 'FEE_MISMATCH');

  // Valid Individual Participant (₹99)
  const indRes = await callApiOverHttp(handlers.registrations, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      registrationType: 'PARTICIPANT',
      entryType: 'individual',
      expectedFeeInr: 99,
      fullName: 'Rohan Kulkarni',
      email: PARTICIPANT_USER.email,
      mobileNumber: '9876543210',
      collegeName: 'Quad AI',
      city: 'Bengaluru',
      categories: ['Poetry', 'Singing'],
      teamOrIndividualName: 'Rohan Live',
      participantCount: 1,
      participantNames: 'Rohan Kulkarni',
      teamLeaderName: 'Rohan Kulkarni',
      emergencyContactNumber: '9876543211',
      idempotencyKey: 'part-ind-test-001',
    }),
  });
  assert.equal(indRes.status, 201);
  assert.equal(indRes.json.registrationType, 'PARTICIPANT');
  assert.equal(indRes.json.amountInr, 99);
  participantRegId = indRes.json.registrationId;
  participantRegCode = indRes.json.referenceId;

  const savedRow = db.registrations.find((r) => r.id === participantRegId);
  assert.equal(savedRow.registration_type, 'PARTICIPANT');
  assert.equal(savedRow.amount_inr, 99);

  // Couple (₹149) and Group (₹199)
  const coupleRes = await callApiOverHttp(handlers.registrations, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      registrationType: 'PARTICIPANT',
      entryType: 'couple',
      expectedFeeInr: 149,
      fullName: 'Duo Lead',
      email: 'duo@example.com',
      mobileNumber: '9876500001',
      collegeName: 'RVCE',
      city: 'Bengaluru',
      categories: ['Dance'],
      teamOrIndividualName: 'Twin Pulse',
      participantCount: 2,
      participantNames: 'Duo Lead, Partner Two',
      teamLeaderName: 'Duo Lead',
      emergencyContactNumber: '9876500002',
    }),
  });
  assert.equal(coupleRes.status, 201);
  assert.equal(coupleRes.json.amountInr, 149);

  const groupRes = await callApiOverHttp(handlers.registrations, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      registrationType: 'PARTICIPANT',
      entryType: 'group',
      expectedFeeInr: 199,
      fullName: 'Crew Captain',
      email: 'crew@example.com',
      mobileNumber: '9876500003',
      collegeName: 'PES',
      city: 'Bengaluru',
      categories: ['Dance'],
      teamOrIndividualName: ' Bengaluru Beats',
      participantCount: 4,
      participantNames: 'A, B, C, D',
      teamLeaderName: 'Crew Captain',
      emergencyContactNumber: '9876500004',
    }),
  });
  assert.equal(groupRes.status, 201);
  assert.equal(groupRes.json.amountInr, 199);
});

test('2. Audience registration validates watch-only acknowledgment, enforces fixed ₹59 fee, and persists AUDIENCE type', async () => {
  // Missing watch-only acknowledgment must fail
  const missingAckRes = await callApiOverHttp(handlers.registrations, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      registrationType: 'AUDIENCE',
      fullName: 'Meera Nair',
      email: AUDIENCE_USER.email,
      mobileNumber: '9123456789',
      collegeName: 'Christ University',
      city: 'Bengaluru',
      acknowledgedWatchOnly: false,
      expectedFeeInr: 59,
    }),
  });
  assert.equal(missingAckRes.status, 400);
  assert.equal(missingAckRes.json.error, 'VALIDATION_ERROR');

  // Tampered fee (trying to pay ₹10 or ₹99 on AUDIENCE route) must fail
  const badFeeRes = await callApiOverHttp(handlers.registrations, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      registrationType: 'AUDIENCE',
      fullName: 'Meera Nair',
      email: AUDIENCE_USER.email,
      mobileNumber: '9123456789',
      collegeName: 'Christ University',
      city: 'Bengaluru',
      acknowledgedWatchOnly: true,
      expectedFeeInr: 10,
    }),
  });
  assert.equal(badFeeRes.status, 400);
  assert.equal(badFeeRes.json.error, 'FEE_MISMATCH');

  // Valid Audience registration
  const okRes = await callApiOverHttp(handlers.registrations, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      registrationType: 'AUDIENCE',
      fullName: 'Meera Nair',
      email: AUDIENCE_USER.email,
      mobileNumber: '9123456789',
      collegeName: 'Christ University',
      city: 'Bengaluru',
      emergencyContactNumber: '9123456780',
      acknowledgedWatchOnly: true,
      expectedFeeInr: 59,
      // Attempt to spoof performer fields — server must strip/override
      categories: ['Dance', 'Singing'],
      participantCount: 5,
      idempotencyKey: 'aud-test-key-001',
    }),
  });
  assert.equal(okRes.status, 201);
  assert.equal(okRes.json.registrationType, 'AUDIENCE');
  assert.equal(okRes.json.amountInr, 59);
  assert.ok(okRes.json.registrationId);

  audienceRegId = okRes.json.registrationId;
  audienceRegCode = okRes.json.referenceId;

  const savedAud = db.registrations.find((r) => r.id === audienceRegId);
  assert.equal(savedAud.registration_type, 'AUDIENCE');
  assert.equal(savedAud.amount_inr, 59);
  assert.equal(savedAud.participant_count, 1);
  assert.deepEqual(savedAud.categories, []);
});

test('3. Legacy manual payment-proof and resubmission endpoints are disabled with 410 MANUAL_PAYMENT_DISABLED', async () => {
  const proofForm = new FormData();
  proofForm.set('registrationId', audienceRegId);
  proofForm.set('registrationType', 'AUDIENCE');
  proofForm.set('expectedFeeInr', '59');
  proofForm.set('utr', 'AUDUTR123456');
  proofForm.set('paymentProof', new Blob([SAMPLE_PNG_BUFFER], { type: 'image/png' }), 'proof.png');

  const proofRes = await callApiOverHttp(handlers.paymentProof, {
    method: 'POST',
    body: proofForm,
  });
  assert.equal(proofRes.status, 410);
  assert.equal(proofRes.json.error, 'MANUAL_PAYMENT_DISABLED');

  const resubmitForm = new FormData();
  resubmitForm.set('registrationId', audienceRegId);
  resubmitForm.set('utr', 'AUDUTR998878');
  resubmitForm.set('paymentProof', new Blob([SAMPLE_PNG_BUFFER], { type: 'image/png' }), 'audience-clear.png');

  const resubmitRes = await callApiOverHttp(handlers.participantResubmit, {
    method: 'POST',
    headers: { authorization: 'Bearer token-audience' },
    body: resubmitForm,
  });
  assert.equal(resubmitRes.status, 410);
  assert.equal(resubmitRes.json.error, 'MANUAL_PAYMENT_DISABLED');
  assert.equal(db.payment_submissions.length, 0);
});

test('4. Pending Audience pass blocks ticket PDF & QR entry until Cashfree PAID sync, then issues distinct AUDIENCE PASS PDF', async () => {
  // Pending ticket PDF download must return 403
  const pendingPdfRes = await callApiOverHttp(handlers.participantTicket, {
    method: 'GET',
    url: `/api/participant/ticket?registrationId=${encodeURIComponent(audienceRegId)}`,
    headers: { authorization: 'Bearer token-audience' },
  });
  assert.equal(pendingPdfRes.status, 403);
  assert.equal(pendingPdfRes.json.error, 'PAYMENT_NOT_VERIFIED');

  // Cashfree payment succeeds for both Audience and Participant registrations
  const audPaidAt = '2026-12-12T10:00:00.000Z';
  const audReg = db.registrations.find((r) => r.id === audienceRegId);
  audReg.payment_status = 'verified';
  audReg.verified_at = audPaidAt;
  db.cashfree_orders.push({
    id: 'cf-aud-order-row-1',
    registration_id: audienceRegId,
    order_id: 'alfaaz_11111111111111111111111111111111',
    cf_order_id: 'cf-aud-order-1',
    amount_inr: 59,
    currency: 'INR',
    order_status: 'PAID',
    payment_status: 'PAID',
    cf_payment_id: 'cf-aud-pay-1',
    payment_method: 'upi',
    payment_time: audPaidAt,
    created_at: audPaidAt,
  });

  const partPaidAt = '2026-12-12T10:05:00.000Z';
  const partReg = db.registrations.find((r) => r.id === participantRegId);
  partReg.payment_status = 'verified';
  partReg.verified_at = partPaidAt;
  db.cashfree_orders.push({
    id: 'cf-part-order-row-1',
    registration_id: participantRegId,
    order_id: 'alfaaz_22222222222222222222222222222222',
    cf_order_id: 'cf-part-order-1',
    amount_inr: 99,
    currency: 'INR',
    order_status: 'PAID',
    payment_status: 'PAID',
    cf_payment_id: 'cf-part-pay-1',
    payment_method: 'upi',
    payment_time: partPaidAt,
    created_at: partPaidAt,
  });

  // Audience Portal listing shows AUDIENCE PASS with Watch Only metadata & Cashfree payment history
  const portalRes = await callApiOverHttp(handlers.participantRegs, {
    method: 'GET',
    headers: { authorization: 'Bearer token-audience' },
  });
  assert.equal(portalRes.status, 200);
  assert.equal(portalRes.json.registrations.length, 1);
  const portalItem = portalRes.json.registrations[0];
  assert.equal(portalItem.registrationType, 'AUDIENCE');
  assert.equal(portalItem.passCategoryLabel, 'AUDIENCE PASS');
  assert.equal(portalItem.amountPayableInr, 59);
  assert.equal(portalItem.participantCount, 1);
  assert.equal(portalItem.canRetryPayment, false);
  assert.equal(portalItem.canResubmitProof, false);
  assert.equal(portalItem.paymentHistory[0]?.paymentMethod, 'Cashfree');
  assert.ok(portalItem.ticket?.qrVerificationUrl);

  // Audience Ticket PDF downloads successfully as valid PDF bytes
  const pdfRes = await callApiOverHttp(handlers.participantTicket, {
    method: 'GET',
    url: `/api/participant/ticket?registrationId=${encodeURIComponent(audienceRegId)}`,
    headers: { authorization: 'Bearer token-audience' },
  });
  assert.equal(pdfRes.status, 200);
  assert.equal(pdfRes.headers['content-type'], 'application/pdf');
  assert.equal(pdfRes.buffer.subarray(0, 5).toString('utf8'), '%PDF-');

  // Public QR verification identifies Audience Pass cleanly
  const qrUrl = new URL(portalItem.ticket.qrVerificationUrl);
  const verifyRes = await callApiOverHttp(handlers.verifyPublic, {
    method: 'GET',
    url: `/api/tickets/verify${qrUrl.search}`,
  });
  assert.equal(verifyRes.status, 200);
  assert.equal(verifyRes.json.valid, true);
  assert.equal(verifyRes.json.registrationType, 'AUDIENCE');
  assert.equal(verifyRes.json.passCategoryLabel, 'AUDIENCE PASS');
  assert.equal(verifyRes.json.participantCount, 1);
  assert.match(verifyRes.json.message, /Audience Pass/i);
});

test('5. Shared Staff QR Check-In distinguishes AUDIENCE PASS vs PARTICIPANT PASS, enforces atomic duplicate lock & split stats', async () => {
  // Fetch Audience QR URL from participant portal
  const audPortalRes = await callApiOverHttp(handlers.participantRegs, {
    method: 'GET',
    headers: { authorization: 'Bearer token-audience' },
  });
  const audTicket = audPortalRes.json.registrations[0].ticket;

  // Fetch Participant QR URL from participant portal
  const partPortalRes = await callApiOverHttp(handlers.participantRegs, {
    method: 'GET',
    headers: { authorization: 'Bearer token-participant' },
  });
  const partTicket = partPortalRes.json.registrations[0].ticket;

  // Staff scans Audience Pass QR
  const audScan = await callApiOverHttp(handlers.staffCheckin, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      authorization: 'Bearer token-staff-a',
    },
    body: JSON.stringify({ qrPayload: audTicket.qrVerificationUrl, scanMethod: 'qr' }),
  });
  assert.equal(audScan.status, 200);
  assert.equal(audScan.json.approved, true);
  assert.equal(audScan.json.outcome, 'ENTRY_APPROVED');
  assert.equal(audScan.json.headline, 'AUDIENCE PASS — ENTRY APPROVED');
  assert.equal(audScan.json.ticket.registrationType, 'AUDIENCE');
  assert.equal(audScan.json.ticket.passCategoryLabel, 'AUDIENCE PASS');

  // Duplicate scan of same Audience Pass via manual code must be blocked
  const audDup = await callApiOverHttp(handlers.staffCheckin, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      authorization: 'Bearer token-staff-a',
    },
    body: JSON.stringify({ manualCode: audienceRegCode, scanMethod: 'manual' }),
  });
  assert.equal(audDup.status, 200);
  assert.equal(audDup.json.approved, false);
  assert.equal(audDup.json.outcome, 'ALREADY_CHECKED_IN');

  // Staff scans Participant Pass QR
  const partScan = await callApiOverHttp(handlers.staffCheckin, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      authorization: 'Bearer token-staff-a',
    },
    body: JSON.stringify({ qrPayload: partTicket.qrVerificationUrl, scanMethod: 'qr' }),
  });
  assert.equal(partScan.status, 200);
  assert.equal(partScan.json.approved, true);
  assert.equal(partScan.json.headline, 'PARTICIPANT PASS — ENTRY APPROVED');
  assert.equal(partScan.json.ticket.registrationType, 'PARTICIPANT');

  // Staff gate summary returns split Participant vs Audience counts
  const staffSummary = await callApiOverHttp(handlers.staffSession, {
    method: 'GET',
    headers: { authorization: 'Bearer token-staff-a' },
  });
  assert.equal(staffSummary.status, 200);
  assert.equal(staffSummary.json.stats.participantCheckedInCount, 1);
  assert.equal(staffSummary.json.stats.audienceCheckedInCount, 1);
  assert.equal(staffSummary.json.stats.checkedInCount, 2);

  // Admin reverses Audience check-in and preserves AUDIENCE registration_type in audit log
  const reverseRes = await callApiOverHttp(handlers.adminCheckins, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      authorization: 'Bearer token-admin',
    },
    body: JSON.stringify({
      action: 'reverse',
      ticketId: audTicket.ticketId,
      reason: 'Gate test reversal',
    }),
  });
  assert.equal(reverseRes.status, 200);
  assert.equal(reverseRes.json.reversed, true);

  const adminReport = await callApiOverHttp(handlers.adminCheckins, {
    method: 'GET',
    headers: { authorization: 'Bearer token-admin' },
  });
  assert.equal(adminReport.status, 200);
  assert.equal(adminReport.json.stats.audienceCheckedInCount, 0);
  assert.equal(adminReport.json.stats.participantCheckedInCount, 1);
  const reversalLog = adminReport.json.auditLogs.find(
    (log) => log.ticketId === audTicket.ticketId && log.action === 'REVERSED'
  );
  assert.ok(reversalLog);
  assert.equal(reversalLog.registrationType, 'AUDIENCE');
});

test('6. Fails closed with 503 SCHEMA_NOT_READY if audience_registration_migration.sql has not been applied', async () => {
  const { server: legacyServer } = createMockSupabaseServer({ omitRegistrationTypeColumn: true });
  await new Promise((resolve) => legacyServer.listen(0, '127.0.0.1', resolve));
  const legacyPort = legacyServer.address().port;

  try {
    const regHandlerUrl = pathToFileURL(path.join(tempDir, 'api/registrations.js')).href;
    const script = `
      import http from 'node:http';
      import handler from ${JSON.stringify(regHandlerUrl)};
      const srv = http.createServer((req, res) => handler(req, res));
      await new Promise((r) => srv.listen(0, '127.0.0.1', r));
      const { port } = srv.address();
      const resp = await fetch('http://127.0.0.1:' + port + '/api/registrations', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          registrationType: 'AUDIENCE',
          fullName: 'Schema Check',
          email: 'schema@example.com',
          mobileNumber: '9876543210',
          collegeName: 'Quad AI',
          city: 'Bengaluru',
          acknowledgedWatchOnly: true,
          expectedFeeInr: 59,
        }),
      });
      const json = await resp.json();
      console.log(JSON.stringify({ status: resp.status, json }));
      srv.closeAllConnections?.();
      srv.close();
      process.exit(0);
    `;

    const { stdout } = await execFileAsync(process.execPath, ['--input-type=module', '-e', script], {
      cwd: WORKSPACE_ROOT,
      env: {
        ...process.env,
        SUPABASE_URL: `http://127.0.0.1:${legacyPort}`,
        SUPABASE_SERVICE_ROLE_KEY: makeFakeServiceRoleJwt(),
      },
      encoding: 'utf8',
      timeout: 8000,
    });

    const parsed = JSON.parse(stdout.trim());
    assert.equal(parsed.status, 503);
    assert.equal(parsed.json.error, 'SCHEMA_NOT_READY');
  } finally {
    legacyServer.closeAllConnections?.();
    await new Promise((resolve) => legacyServer.close(resolve));
  }
});

test('7. Admin checkins API filters checkedInTickets, auditLogs, and ticketStatuses strictly by registrationType', async () => {
  // Invalid registrationType query param must fail closed with 400
  const invalidFilterRes = await callApiOverHttp(handlers.adminCheckins, {
    method: 'GET',
    url: '/api/admin/checkins?registrationType=VIP_HACK',
    headers: { authorization: 'Bearer token-admin' },
  });
  assert.equal(invalidFilterRes.status, 400);
  assert.equal(invalidFilterRes.json.error, 'VALIDATION_ERROR');

  // Unfiltered report includes ticketStatuses for both Participant and Audience
  const allReport = await callApiOverHttp(handlers.adminCheckins, {
    method: 'GET',
    headers: { authorization: 'Bearer token-admin' },
  });
  assert.equal(allReport.status, 200);
  assert.ok(Array.isArray(allReport.json.ticketStatuses));
  assert.ok(allReport.json.ticketStatuses.some((t) => t.registrationType === 'PARTICIPANT'));
  assert.ok(allReport.json.ticketStatuses.some((t) => t.registrationType === 'AUDIENCE'));

  // Scoped PARTICIPANT filter returns zero AUDIENCE records
  const participantReport = await callApiOverHttp(handlers.adminCheckins, {
    method: 'GET',
    url: '/api/admin/checkins?registrationType=PARTICIPANT',
    headers: { authorization: 'Bearer token-admin' },
  });
  assert.equal(participantReport.status, 200);
  assert.equal(participantReport.json.checkedInTickets.length, 1);
  assert.ok(participantReport.json.checkedInTickets.every((t) => t.registrationType === 'PARTICIPANT'));
  assert.ok(participantReport.json.auditLogs.every((l) => l.registrationType === 'PARTICIPANT'));
  assert.ok(participantReport.json.ticketStatuses.every((t) => t.registrationType === 'PARTICIPANT'));
  // Combined & split stats remain intact for dashboard summary counters
  assert.equal(participantReport.json.stats.totalValidTickets, 2);
  assert.equal(participantReport.json.stats.checkedInCount, 1);
  assert.equal(participantReport.json.stats.remainingCount, 1);
  assert.equal(participantReport.json.stats.checkInRatePercent, 50);
  assert.equal(participantReport.json.stats.participantValidTickets, 1);
  assert.equal(participantReport.json.stats.participantCheckedInCount, 1);
  assert.equal(participantReport.json.stats.participantRemainingCount, 0);
  assert.equal(participantReport.json.stats.participantCheckInRatePercent, 100);
  assert.equal(participantReport.json.stats.audienceValidTickets, 1);
  assert.equal(participantReport.json.stats.audienceCheckedInCount, 0);
  assert.equal(participantReport.json.stats.audienceRemainingCount, 1);
  assert.equal(participantReport.json.stats.audienceCheckInRatePercent, 0);

  // Scoped AUDIENCE filter returns zero PARTICIPANT records
  const audienceReport = await callApiOverHttp(handlers.adminCheckins, {
    method: 'GET',
    url: '/api/admin/checkins?registrationType=AUDIENCE',
    headers: { authorization: 'Bearer token-admin' },
  });
  assert.equal(audienceReport.status, 200);
  assert.equal(audienceReport.json.checkedInTickets.length, 0);
  assert.ok(audienceReport.json.auditLogs.length >= 2);
  assert.ok(audienceReport.json.auditLogs.every((l) => l.registrationType === 'AUDIENCE'));
  assert.ok(audienceReport.json.ticketStatuses.length >= 1);
  assert.ok(audienceReport.json.ticketStatuses.every((t) => t.registrationType === 'AUDIENCE'));
  const audTicketStatus = audienceReport.json.ticketStatuses.find(
    (t) => t.registrationId === audienceRegId
  );
  assert.ok(audTicketStatus);
  assert.equal(audTicketStatus.ticketStatus, 'issued');
  assert.equal(audTicketStatus.passCategoryLabel, 'AUDIENCE PASS');
});

test('8. Admin scoped section selector strictly partitions PARTICIPANT vs AUDIENCE registrations and payments', async () => {
  const adminApiOut = mkdtempSync(path.join(WORKSPACE_ROOT, '.tmp-admin-api-test-'));
  try {
    execFileSync(
      'npx',
      [
        'esbuild',
        path.join(WORKSPACE_ROOT, 'src/types/registration.ts'),
        path.join(WORKSPACE_ROOT, 'src/services/adminSelectors.ts'),
        '--bundle',
        '--format=esm',
        '--platform=node',
        '--out-extension:.js=.mjs',
        `--outdir=${adminApiOut}`,
      ],
      { cwd: WORKSPACE_ROOT, stdio: 'pipe' }
    );

    const regTypes = await import(pathToFileURL(path.join(adminApiOut, 'types/registration.mjs')).href);
    const selectors = await import(pathToFileURL(path.join(adminApiOut, 'services/adminSelectors.mjs')).href);

    assert.equal(regTypes.AUDIENCE_PASS_FEE_INR, 59);
    assert.equal(regTypes.ENTRY_PASS_OPTIONS.individual.price, 99);
    assert.equal(regTypes.ENTRY_PASS_OPTIONS.couple.price, 149);
    assert.equal(regTypes.ENTRY_PASS_OPTIONS.group.price, 199);

    const mockPayload = {
      registrations: [
        {
          id: 'reg-p1',
          registrationCode: 'ALF-P1',
          registrationType: 'PARTICIPANT',
          entryType: 'individual',
          amountInr: 99,
          paymentStatus: 'verified',
        },
        {
          id: 'reg-p2',
          registrationCode: 'ALF-P2',
          registrationType: 'PARTICIPANT',
          entryType: 'group',
          amountInr: 199,
          paymentStatus: 'pending',
        },
        {
          id: 'reg-a1',
          registrationCode: 'ALF-A1',
          registrationType: 'AUDIENCE',
          entryType: 'individual',
          amountInr: 59,
          paymentStatus: 'verified',
        },
        {
          id: 'reg-a2',
          registrationCode: 'ALF-A2',
          registrationType: 'AUDIENCE',
          entryType: 'individual',
          amountInr: 59,
          paymentStatus: 'pending',
        },
        {
          id: 'reg-a3',
          registrationCode: 'ALF-A3',
          registrationType: 'AUDIENCE',
          entryType: 'individual',
          amountInr: 59,
          paymentStatus: 'verified',
        },
      ],
      submissions: [
        {
          id: 'sub-p1',
          registrationId: 'reg-p1',
          registrationCode: 'ALF-P1',
          registrationType: 'PARTICIPANT',
          entryType: 'individual',
          amountInr: 99,
          status: 'verified',
        },
        {
          id: 'sub-p2',
          registrationId: 'reg-p2',
          registrationCode: 'ALF-P2',
          registrationType: 'PARTICIPANT',
          entryType: 'group',
          amountInr: 199,
          status: 'pending',
        },
        {
          id: 'sub-a1',
          registrationId: 'reg-a1',
          registrationCode: 'ALF-A1',
          registrationType: 'AUDIENCE',
          entryType: 'individual',
          amountInr: 59,
          status: 'verified',
        },
      ],
      cashfreePayments: [
        { id: 'cf-p1', registrationId: 'reg-p1', registrationCode: 'ALF-P1', registrationType: 'PARTICIPANT', amountInr: 99, status: 'paid' },
        { id: 'cf-p2', registrationId: 'reg-p2', registrationCode: 'ALF-P2', registrationType: 'PARTICIPANT', amountInr: 199, status: 'pending' },
        { id: 'cf-a2', registrationId: 'reg-a2', registrationCode: 'ALF-A2', registrationType: 'AUDIENCE', amountInr: 59, status: 'failed' },
        { id: 'cf-a3', registrationId: 'reg-a3', registrationCode: 'ALF-A3', registrationType: 'AUDIENCE', amountInr: 59, status: 'paid' },
      ],
    };

    const participantSection = selectors.selectScopedSectionData(mockPayload, 'PARTICIPANT');
    assert.equal(participantSection.registrations.length, 2);
    assert.ok(participantSection.registrations.every((r) => r.registrationType === 'PARTICIPANT'));
    assert.ok(participantSection.submissions.every((s) => s.registrationType === 'PARTICIPANT'));
    assert.equal(participantSection.stats.totalCount, 2);
    assert.equal(participantSection.stats.verifiedCount, 1);
    assert.equal(participantSection.stats.pendingCount, 1);
    assert.equal(participantSection.stats.verifiedRevenueInr, 99);
    assert.equal(participantSection.stats.individualCount, 1);
    assert.equal(participantSection.stats.groupCount, 1);

    const audienceSection = selectors.selectScopedSectionData(mockPayload, 'AUDIENCE');
    assert.equal(audienceSection.registrations.length, 3);
    assert.ok(audienceSection.registrations.every((r) => r.registrationType === 'AUDIENCE'));
    assert.ok(audienceSection.submissions.every((s) => s.registrationType === 'AUDIENCE'));
    assert.equal(audienceSection.stats.totalCount, 3);
    assert.equal(audienceSection.stats.verifiedCount, 2);
    assert.equal(audienceSection.stats.pendingCount, 1);
    assert.equal(audienceSection.cashfreePayments.length, 2);
    assert.equal(audienceSection.stats.verifiedRevenueInr, 118);
    assert.equal(audienceSection.stats.individualCount, 0);
    assert.equal(selectors.normalizeCashfreePaymentStatus('PENDING'), 'pending');
    assert.equal(selectors.normalizeCashfreePaymentStatus('FAILED'), 'failed');
    assert.equal(selectors.normalizeCashfreePaymentStatus('PAID'), 'paid');
  } finally {
    rmSync(adminApiOut, { recursive: true, force: true });
  }
});

test('9. Admin scoped check-in selector strictly separates PARTICIPANT and AUDIENCE check-in workspaces and stats', async () => {
  const adminCheckinOut = mkdtempSync(path.join(WORKSPACE_ROOT, '.tmp-admin-checkin-sel-'));
  try {
    execFileSync(
      'npx',
      [
        'esbuild',
        path.join(WORKSPACE_ROOT, 'src/services/adminSelectors.ts'),
        '--bundle',
        '--format=esm',
        '--platform=node',
        '--out-extension:.js=.mjs',
        `--outdir=${adminCheckinOut}`,
      ],
      { cwd: WORKSPACE_ROOT, stdio: 'pipe' }
    );

    const selectors = await import(
      pathToFileURL(path.join(adminCheckinOut, 'adminSelectors.mjs')).href
    );

    const mixedReport = {
      stats: {
        totalValidTickets: 5,
        checkedInCount: 3,
        remainingCount: 2,
        checkInRatePercent: 60,
        participantValidTickets: 3,
        participantCheckedInCount: 2,
        participantRemainingCount: 1,
        participantCheckInRatePercent: 67,
        audienceValidTickets: 2,
        audienceCheckedInCount: 1,
        audienceRemainingCount: 1,
        audienceCheckInRatePercent: 50,
      },
      checkedInTickets: [
        {
          id: 'chk-p1',
          ticketId: 'ALFTKT-P1',
          registrationId: 'reg-p1',
          registrationCode: 'ALF-P1',
          registrationType: 'PARTICIPANT',
          participantOrTeamName: 'Rohan Live',
          fullName: 'Rohan Kulkarni',
          passCategoryLabel: 'INDIVIDUAL',
          categoriesDisplay: 'Poetry, Singing',
          participantCount: 1,
          checkedInAt: '2026-12-15T10:00:00.000Z',
          checkedInByUserId: STAFF_A.id,
          checkedInByName: 'Gate Staff A',
          checkedInByEmail: STAFF_A.email,
          scanMethod: 'qr',
        },
        {
          id: 'chk-p2',
          ticketId: 'ALFTKT-P2',
          registrationId: 'reg-p2',
          registrationCode: 'ALF-P2',
          registrationType: 'PARTICIPANT',
          participantOrTeamName: 'Crew Alpha',
          fullName: 'Crew Captain',
          passCategoryLabel: 'GROUP',
          categoriesDisplay: 'Dance',
          participantCount: 4,
          checkedInAt: '2026-12-15T10:05:00.000Z',
          checkedInByUserId: STAFF_A.id,
          checkedInByName: 'Gate Staff A',
          checkedInByEmail: STAFF_A.email,
          scanMethod: 'manual',
        },
        {
          id: 'chk-a1',
          ticketId: 'ALFTKT-A1',
          registrationId: 'reg-a1',
          registrationCode: 'ALF-A1',
          registrationType: 'AUDIENCE',
          participantOrTeamName: 'Meera Nair',
          fullName: 'Meera Nair',
          passCategoryLabel: 'AUDIENCE PASS',
          categoriesDisplay: 'Watch Only (No Stage Performance Rights)',
          participantCount: 1,
          checkedInAt: '2026-12-15T10:10:00.000Z',
          checkedInByUserId: STAFF_A.id,
          checkedInByName: 'Gate Staff A',
          checkedInByEmail: STAFF_A.email,
          scanMethod: 'qr',
        },
      ],
      auditLogs: [
        {
          id: 'aud-p1',
          action: 'CHECKED_IN',
          ticketId: 'ALFTKT-P1',
          registrationId: 'reg-p1',
          registrationCode: 'ALF-P1',
          registrationType: 'PARTICIPANT',
          performedByEmail: STAFF_A.email,
          performedByRole: 'staff',
          originalCheckedInAt: '2026-12-15T10:00:00.000Z',
          reason: 'QR camera check-in',
          createdAt: '2026-12-15T10:00:00.000Z',
        },
        {
          id: 'aud-a1',
          action: 'CHECKED_IN',
          ticketId: 'ALFTKT-A1',
          registrationId: 'reg-a1',
          registrationCode: 'ALF-A1',
          registrationType: 'AUDIENCE',
          performedByEmail: STAFF_A.email,
          performedByRole: 'staff',
          originalCheckedInAt: '2026-12-15T10:10:00.000Z',
          reason: 'QR camera check-in',
          createdAt: '2026-12-15T10:10:00.000Z',
        },
        {
          id: 'aud-a2',
          action: 'REVERSED',
          ticketId: 'ALFTKT-A2',
          registrationId: 'reg-a2',
          registrationCode: 'ALF-A2',
          registrationType: 'AUDIENCE',
          performedByEmail: ADMIN_USER.email,
          performedByRole: 'admin',
          originalCheckedInAt: '2026-12-15T09:50:00.000Z',
          reason: 'Wrong gate',
          createdAt: '2026-12-15T09:55:00.000Z',
        },
      ],
      ticketStatuses: [
        {
          registrationId: 'reg-p1',
          registrationCode: 'ALF-P1',
          registrationType: 'PARTICIPANT',
          ticketId: 'ALFTKT-P1',
          passCategoryLabel: 'INDIVIDUAL',
          ticketStatus: 'checked_in',
          isValidTicket: true,
          checkedIn: true,
          checkedInAt: '2026-12-15T10:00:00.000Z',
          checkedInByName: 'Gate Staff A',
          verifiedAt: '2026-12-12T10:00:00.000Z',
        },
        {
          registrationId: 'reg-a1',
          registrationCode: 'ALF-A1',
          registrationType: 'AUDIENCE',
          ticketId: 'ALFTKT-A1',
          passCategoryLabel: 'AUDIENCE PASS',
          ticketStatus: 'checked_in',
          isValidTicket: true,
          checkedIn: true,
          checkedInAt: '2026-12-15T10:10:00.000Z',
          checkedInByName: 'Gate Staff A',
          verifiedAt: '2026-12-12T10:00:00.000Z',
        },
      ],
    };

    const participantScope = selectors.selectScopedCheckinReportData(mixedReport, 'PARTICIPANT');
    assert.equal(participantScope.registrationType, 'PARTICIPANT');
    assert.equal(participantScope.checkedInTickets.length, 2);
    assert.ok(participantScope.checkedInTickets.every((t) => t.registrationType === 'PARTICIPANT'));
    assert.equal(participantScope.auditLogs.length, 1);
    assert.ok(participantScope.auditLogs.every((l) => l.registrationType === 'PARTICIPANT'));
    assert.equal(participantScope.ticketStatuses.length, 1);
    assert.ok(participantScope.ticketStatuses.every((t) => t.registrationType === 'PARTICIPANT'));
    assert.equal(participantScope.stats.validTickets, 3);
    assert.equal(participantScope.stats.checkedInCount, 2);
    assert.equal(participantScope.stats.remainingCount, 1);
    assert.equal(participantScope.stats.checkInRatePercent, 67);
    assert.equal(participantScope.stats.qrScanCount, 1);
    assert.equal(participantScope.stats.manualScanCount, 1);
    assert.equal(participantScope.stats.reversalCount, 0);

    const audienceScope = selectors.selectScopedCheckinReportData(mixedReport, 'AUDIENCE');
    assert.equal(audienceScope.registrationType, 'AUDIENCE');
    assert.equal(audienceScope.checkedInTickets.length, 1);
    assert.ok(audienceScope.checkedInTickets.every((t) => t.registrationType === 'AUDIENCE'));
    assert.equal(audienceScope.auditLogs.length, 2);
    assert.ok(audienceScope.auditLogs.every((l) => l.registrationType === 'AUDIENCE'));
    assert.equal(audienceScope.ticketStatuses.length, 1);
    assert.ok(audienceScope.ticketStatuses.every((t) => t.registrationType === 'AUDIENCE'));
    assert.equal(audienceScope.stats.validTickets, 2);
    assert.equal(audienceScope.stats.checkedInCount, 1);
    assert.equal(audienceScope.stats.remainingCount, 1);
    assert.equal(audienceScope.stats.checkInRatePercent, 50);
    assert.equal(audienceScope.stats.qrScanCount, 1);
    assert.equal(audienceScope.stats.manualScanCount, 0);
    assert.equal(audienceScope.stats.reversalCount, 1);
  } finally {
    rmSync(adminCheckinOut, { recursive: true, force: true });
  }
});

test('10. Cashfree-only frontend validation & portal retry state remove legacy proof helpers and expose Cashfree retry', async () => {
  assert.equal(existsSync(path.join(WORKSPACE_ROOT, 'src/components/PaymentScreenshotUploader.tsx')), false);
  assert.equal(existsSync(path.join(WORKSPACE_ROOT, 'src/components/participant/ResubmitProofPanel.tsx')), false);
  assert.equal(existsSync(path.join(WORKSPACE_ROOT, 'src/components/admin/AdminProofViewerModal.tsx')), false);
  assert.equal(existsSync(path.join(WORKSPACE_ROOT, 'src/utils/uploadDiagnostics.ts')), false);

  const regTypesOut = mkdtempSync(path.join(WORKSPACE_ROOT, '.tmp-regtypes-'));
  try {
    execFileSync(
      path.join(WORKSPACE_ROOT, 'node_modules/.bin/esbuild'),
      [
        path.join(WORKSPACE_ROOT, 'src/types/registration.ts'),
        '--bundle',
        '--format=esm',
        '--platform=node',
        '--out-extension:.js=.mjs',
        `--outdir=${regTypesOut}`,
      ],
      { cwd: WORKSPACE_ROOT, stdio: 'pipe' }
    );
    const regTypes = await import(pathToFileURL(path.join(regTypesOut, 'registration.mjs')).href);

    assert.equal(regTypes.AUDIENCE_PASS_FEE_INR, 59);
    assert.equal(regTypes.ENTRY_PASS_OPTIONS.individual.price, 99);
    assert.equal(regTypes.ENTRY_PASS_OPTIONS.couple.price, 149);
    assert.equal(regTypes.ENTRY_PASS_OPTIONS.group.price, 199);
    assert.equal('validatePaymentProofFile' in regTypes, false);
    assert.equal('inspectAndPreparePaymentProofFile' in regTypes, false);

    const audErrors = regTypes.validateAudienceRegistrationDetails({
      fullName: 'A',
      email: 'bad-email',
      mobileNumber: '12345',
      collegeName: '',
      city: '',
      acknowledgedWatchOnly: false,
    });
    assert.ok(audErrors.fullName);
    assert.ok(audErrors.email);
    assert.ok(audErrors.mobileNumber);
    assert.ok(audErrors.collegeName);
    assert.ok(audErrors.city);
    assert.ok(audErrors.acknowledgedWatchOnly);
  } finally {
    rmSync(regTypesOut, { recursive: true, force: true });
  }

  // Audience registration with FAILED Cashfree order surfaces failed status and allows Cashfree retry
  const audRegRes = await callApiOverHttp(handlers.registrations, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      registrationType: 'AUDIENCE',
      fullName: 'Meera Cashfree Retry',
      email: AUDIENCE_USER.email,
      mobileNumber: '9876501234',
      collegeName: 'BMSCE',
      city: 'Bengaluru',
      acknowledgedWatchOnly: true,
      expectedFeeInr: 59,
      idempotencyKey: 'aud-cashfree-retry-key',
    }),
  });
  assert.equal(audRegRes.status, 201);
  const retryAudId = audRegRes.json.registrationId;

  db.cashfree_orders.push({
    id: 'cf-aud-failed-1',
    registration_id: retryAudId,
    order_id: 'alfaaz_33333333333333333333333333333333',
    cf_order_id: 'cf-aud-fail-order',
    amount_inr: 59,
    currency: 'INR',
    order_status: 'EXPIRED',
    payment_status: 'FAILED',
    cf_payment_id: null,
    payment_method: null,
    payment_time: null,
    created_at: '2026-12-13T10:00:00.000Z',
  });

  const portalRes = await callApiOverHttp(handlers.participantRegs, {
    method: 'GET',
    headers: { authorization: 'Bearer token-audience' },
  });
  assert.equal(portalRes.status, 200);
  const failedItem = portalRes.json.registrations.find((row) => row.registrationId === retryAudId);
  assert.ok(failedItem);
  assert.equal(failedItem.paymentStatus, 'failed');
  assert.equal(failedItem.canRetryPayment, true);
  assert.equal(failedItem.canResubmitProof, false);
  assert.equal(failedItem.ticket, null);
});

test('11. Cashfree PAID issues verified participant ticket while manual proof endpoints remain disabled', async () => {
  const created = await callApiOverHttp(handlers.registrations, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      registrationType: 'PARTICIPANT',
      entryType: 'individual',
      expectedFeeInr: 99,
      fullName: 'Cashfree Test Participant',
      email: PARTICIPANT_USER.email,
      mobileNumber: '9876543210',
      collegeName: 'Test College',
      city: 'Bengaluru',
      categories: ['Poetry'],
      teamOrIndividualName: 'Cashfree Test Participant',
      participantCount: 1,
      participantNames: 'Cashfree Test Participant',
      teamLeaderName: 'Cashfree Test Participant',
      emergencyContactNumber: '9876543211',
      idempotencyKey: 'cashfree-paid-ticket-test',
    }),
  });
  assert.equal(created.status, 201);
  const registrationId = created.json.registrationId;
  db.cashfree_orders.push({
    id: 'cashfree-paid-row-test',
    registration_id: registrationId,
    order_id: 'alfaaz_test_paid_order',
    cf_order_id: 'cf-test-order',
    amount_inr: 99,
    currency: 'INR',
    order_status: 'PAID',
    payment_status: 'PAID',
    cf_payment_id: 'cf-test-payment',
    payment_method: 'upi',
    payment_time: '2026-11-29T10:00:00.000Z',
  });

  const proof = new FormData();
  proof.set('registrationId', registrationId);
  proof.set('registrationType', 'PARTICIPANT');
  proof.set('expectedFeeInr', '99');
  proof.set('utr', 'CFPAIDUTR1234');
  proof.set('paymentProof', new Blob([SAMPLE_PNG_BUFFER], { type: 'image/png' }), 'upi-proof.png');
  const proofResult = await callApiOverHttp(handlers.paymentProof, { method: 'POST', body: proof });
  assert.equal(proofResult.status, 410);
  assert.equal(proofResult.json.error, 'MANUAL_PAYMENT_DISABLED');
  assert.equal(db.payment_submissions.some((row) => row.registration_id === registrationId), false);

  const resubmit = new FormData();
  resubmit.set('registrationId', registrationId);
  resubmit.set('utr', 'CFPAIDUTR5678');
  resubmit.set('paymentProof', new Blob([SAMPLE_PNG_BUFFER], { type: 'image/png' }), 'upi-proof.png');
  const resubmitResult = await callApiOverHttp(handlers.participantResubmit, {
    method: 'POST',
    headers: { authorization: 'Bearer token-participant' },
    body: resubmit,
  });
  assert.equal(resubmitResult.status, 410);
  assert.equal(resubmitResult.json.error, 'MANUAL_PAYMENT_DISABLED');

  const portal = await callApiOverHttp(handlers.participantRegs, {
    method: 'GET',
    headers: { authorization: 'Bearer token-participant' },
  });
  const item = portal.json.registrations.find((row) => row.registrationId === registrationId);
  assert.ok(item);
  assert.equal(item.paymentStatus, 'verified');
  assert.equal(item.amountPaidInr, 99);
  assert.ok(item.ticket?.ticketId);

  const ticket = await callApiOverHttp(handlers.participantTicket, {
    method: 'GET',
    url: `/api/participant/ticket?registrationId=${encodeURIComponent(registrationId)}`,
    headers: { authorization: 'Bearer token-participant' },
  });
  assert.equal(ticket.status, 200);
  assert.equal(ticket.headers['content-type'], 'application/pdf');
  assert.equal(ticket.buffer.subarray(0, 5).toString('utf8'), '%PDF-');
});




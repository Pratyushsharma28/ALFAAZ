import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const migration = await readFile(
  new URL('../supabase/cashfree_payment_conflict_guard.sql', import.meta.url),
  'utf8'
);

test('payment conflict migration serializes successful transitions from both methods', () => {
  assert.match(migration, /pg_advisory_xact_lock\(hashtextextended\(v_registration_id, 0\)\)/);
  assert.match(migration, /CREATE TRIGGER cashfree_orders_conflict_guard[\s\S]*?prevent_conflicting_successful_payment/);
  assert.match(migration, /CREATE TRIGGER payment_submissions_conflict_guard[\s\S]*?prevent_conflicting_successful_payment/);
  assert.match(migration, /payment_status[\s\S]*?'PAID'/);
  assert.match(migration, /'verified',[\s\S]*?'success'/);
  assert.match(migration, /A successful payment already exists for this registration/);
  assert.match(migration, /pg_advisory_xact_lock\(hashtextextended\(v_registration_id, 0\)\)/);
});

test('guard also prevents a second successful record from the same method while allowing retries', () => {
  assert.match(migration, /upper\(COALESCE\(to_jsonb\(co\) ->> 'payment_status', ''\)\) = 'PAID'[\s\S]*?IS DISTINCT FROM \(v_new ->> 'order_id'\)/);
  assert.match(migration, /COALESCE\(to_jsonb\(ps\) ->> 'id', to_jsonb\(ps\) ->> 'submission_id'\)[\s\S]*?IS DISTINCT FROM COALESCE\(v_new ->> 'id', v_new ->> 'submission_id'\)/);
  assert.match(migration, /IF NOT v_is_success THEN\s+RETURN NEW;/);
});

test('pending Cashfree and UPI states do not claim a successful payment', () => {
  assert.match(migration, /v_is_success := upper\(COALESCE\(v_new ->> 'payment_status', ''\)\) = 'PAID'/);
  assert.match(migration, /IF NOT v_is_success THEN\s+RETURN NEW;/);
  assert.match(migration, /IN \('verified', 'confirmed', 'paid', 'approved', 'completed', 'success'\)/);
  assert.match(migration, /upper\(COALESCE\(to_jsonb\(co\) ->> 'payment_status', ''\)\) = 'PAID'/);
  assert.match(migration, /NULLIF\(trim\(v_new ->> 'verification_status'\), ''\)/);
  assert.match(migration, /NULLIF\(trim\(to_jsonb\(ps\) ->> 'status'\), ''\)/);
});

test('migration leaves existing RLS policy configuration untouched', () => {
  assert.doesNotMatch(migration, /DISABLE ROW LEVEL SECURITY|DROP POLICY|CREATE POLICY/i);
  assert.match(migration, /does not alter table RLS policies, table grants, or payment rows/i);
});

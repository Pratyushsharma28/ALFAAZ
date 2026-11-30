-- ALFAAZ: serialize successful Cashfree and UPI payment transitions.
-- Additive and non-destructive. Apply to the dedicated Preview Supabase project
-- only after confirming both source tables and their registration_id columns.
-- This migration does not alter table RLS policies, table grants, or payment rows.

DO $$
BEGIN
  IF to_regclass('public.registrations') IS NULL
     OR to_regclass('public.payment_submissions') IS NULL
     OR to_regclass('public.cashfree_orders') IS NULL THEN
    RAISE EXCEPTION 'Payment conflict guard requires public.registrations, public.payment_submissions, and public.cashfree_orders';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'payment_submissions'
      AND column_name = 'registration_id'
  ) OR NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'cashfree_orders'
      AND column_name = 'registration_id'
  ) THEN
    RAISE EXCEPTION 'Payment conflict guard requires registration_id on both payment tables';
  END IF;
END
$$;

CREATE OR REPLACE FUNCTION public.prevent_conflicting_successful_payment()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  v_new jsonb := to_jsonb(NEW);
  v_registration_id text := NULLIF(v_new ->> 'registration_id', '');
  v_is_success boolean := false;
  v_conflict boolean := false;
BEGIN
  IF TG_TABLE_NAME = 'cashfree_orders' THEN
    v_is_success := upper(COALESCE(v_new ->> 'payment_status', '')) = 'PAID';
  ELSE
    v_is_success := lower(COALESCE(NULLIF(trim(v_new ->> 'verification_status'), ''), ''))
        IN ('verified', 'confirmed', 'paid', 'approved', 'completed', 'success')
      OR lower(COALESCE(NULLIF(trim(v_new ->> 'status'), ''), ''))
        IN ('verified', 'confirmed', 'paid', 'approved', 'completed', 'success')
      OR lower(COALESCE(NULLIF(trim(v_new ->> 'payment_status'), ''), ''))
        IN ('verified', 'confirmed', 'paid', 'approved', 'completed', 'success');
  END IF;

  IF NOT v_is_success THEN
    RETURN NEW;
  END IF;

  IF v_registration_id IS NULL THEN
    RAISE EXCEPTION 'A registration_id is required for a successful payment'
      USING ERRCODE = '23514';
  END IF;

  -- A transaction-scoped advisory lock serializes both methods for this registration.
  PERFORM pg_advisory_xact_lock(hashtextextended(v_registration_id, 0));

  IF TG_TABLE_NAME = 'cashfree_orders' THEN
    SELECT EXISTS (
      SELECT 1
      FROM public.payment_submissions AS ps
      WHERE (to_jsonb(ps) ->> 'registration_id') = v_registration_id
        AND (
          lower(COALESCE(NULLIF(trim(to_jsonb(ps) ->> 'verification_status'), ''), ''))
            IN ('verified', 'confirmed', 'paid', 'approved', 'completed', 'success')
          OR lower(COALESCE(NULLIF(trim(to_jsonb(ps) ->> 'status'), ''), ''))
            IN ('verified', 'confirmed', 'paid', 'approved', 'completed', 'success')
          OR lower(COALESCE(NULLIF(trim(to_jsonb(ps) ->> 'payment_status'), ''), ''))
            IN ('verified', 'confirmed', 'paid', 'approved', 'completed', 'success')
        )
    ) OR EXISTS (
      SELECT 1
      FROM public.cashfree_orders AS co
      WHERE (to_jsonb(co) ->> 'registration_id') = v_registration_id
        AND upper(COALESCE(to_jsonb(co) ->> 'payment_status', '')) = 'PAID'
        AND (to_jsonb(co) ->> 'order_id') IS DISTINCT FROM (v_new ->> 'order_id')
    ) INTO v_conflict;
  ELSE
    SELECT EXISTS (
      SELECT 1
      FROM public.cashfree_orders AS co
      WHERE (to_jsonb(co) ->> 'registration_id') = v_registration_id
        AND upper(COALESCE(to_jsonb(co) ->> 'payment_status', '')) = 'PAID'
    ) OR EXISTS (
      SELECT 1
      FROM public.payment_submissions AS ps
      WHERE (to_jsonb(ps) ->> 'registration_id') = v_registration_id
        AND (
          lower(COALESCE(NULLIF(trim(to_jsonb(ps) ->> 'verification_status'), ''), ''))
            IN ('verified', 'confirmed', 'paid', 'approved', 'completed', 'success')
          OR lower(COALESCE(NULLIF(trim(to_jsonb(ps) ->> 'status'), ''), ''))
            IN ('verified', 'confirmed', 'paid', 'approved', 'completed', 'success')
          OR lower(COALESCE(NULLIF(trim(to_jsonb(ps) ->> 'payment_status'), ''), ''))
            IN ('verified', 'confirmed', 'paid', 'approved', 'completed', 'success')
        )
        AND COALESCE(to_jsonb(ps) ->> 'id', to_jsonb(ps) ->> 'submission_id')
          IS DISTINCT FROM COALESCE(v_new ->> 'id', v_new ->> 'submission_id')
    ) INTO v_conflict;
  END IF;

  IF v_conflict THEN
    RAISE EXCEPTION 'A successful payment already exists for this registration'
      USING ERRCODE = '23514';
  END IF;

  RETURN NEW;
END
$$;

DROP TRIGGER IF EXISTS cashfree_orders_conflict_guard ON public.cashfree_orders;
CREATE TRIGGER cashfree_orders_conflict_guard
  BEFORE INSERT OR UPDATE OF payment_status ON public.cashfree_orders
  FOR EACH ROW EXECUTE FUNCTION public.prevent_conflicting_successful_payment();

DROP TRIGGER IF EXISTS payment_submissions_conflict_guard ON public.payment_submissions;
CREATE TRIGGER payment_submissions_conflict_guard
  BEFORE INSERT OR UPDATE ON public.payment_submissions
  FOR EACH ROW EXECUTE FUNCTION public.prevent_conflicting_successful_payment();

REVOKE ALL ON FUNCTION public.prevent_conflicting_successful_payment() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.prevent_conflicting_successful_payment() TO service_role;

import { randomUUID } from 'node:crypto';

import {
  AUDIENCE_PASS_FEE_INR,
  AUTHORITATIVE_PASS_FEES_INR,
  resolveRegistrationType,
} from '../../../../api/_lib/registrationService.js';

import {
  ApiHttpError,
  handleCorsAndMethod,
  type NodeHttpRequest,
  type NodeHttpResponse,
  readJsonBody,
  sendErrorResponse,
  sendJson,
} from '../../../../api/_lib/httpUtils.js';

import { getSupabaseAdminClient } from '../../../../api/_lib/supabaseAdmin.js';

function getReturnOrigin(): string {
  const configuredOrigin = process.env.CASHFREE_RETURN_ORIGIN?.trim();
  const deploymentHost = process.env.VERCEL_URL?.trim();
  const rawOrigin =
    configuredOrigin || (deploymentHost ? `https://${deploymentHost}` : '');

  if (!rawOrigin) {
    throw new ApiHttpError(
      503,
      'The payment return address is not configured.',
      'RETURN_ORIGIN_NOT_CONFIGURED'
    );
  }

  try {
    const url = new URL(rawOrigin);
    const isLocalhost = ['localhost', '127.0.0.1'].includes(url.hostname);

    if (
      (url.protocol !== 'https:' && !(isLocalhost && url.protocol === 'http:')) ||
      url.username ||
      url.password ||
      (url.pathname !== '/' && url.pathname !== '') ||
      url.search ||
      url.hash
    ) {
      throw new Error('Invalid return origin');
    }

    return url.origin;
  } catch {
    throw new ApiHttpError(
      503,
      'The payment return address is invalid.',
      'INVALID_RETURN_ORIGIN'
    );
  }
}

function getAuthoritativeAmount(row: Record<string, unknown>): number {
  const registrationType = resolveRegistrationType(row);

  if (registrationType === 'AUDIENCE') {
    return AUDIENCE_PASS_FEE_INR;
  }

  const rawEntryType = String(row.entry_type ?? '').trim().toLowerCase();

  let entryType: 'individual' | 'couple' | 'group' = 'individual';

  if (rawEntryType === 'couple' || rawEntryType === 'duo') {
    entryType = 'couple';
  } else if (rawEntryType === 'group' || rawEntryType === 'team') {
    entryType = 'group';
  }

  return AUTHORITATIVE_PASS_FEES_INR[entryType];
}

export default async function handler(
  req: NodeHttpRequest,
  res: NodeHttpResponse
): Promise<void> {
  if (!handleCorsAndMethod(req, res, ['POST'])) return;

  try {
    if (process.env.CASHFREE_ENV !== 'TEST') {
      throw new ApiHttpError(
        503,
        'Cashfree Sandbox is not enabled for this deployment.',
        'CASHFREE_TEST_ONLY'
      );
    }

    const appId = process.env.CASHFREE_APP_ID?.trim();
    const secretKey = process.env.CASHFREE_SECRET_KEY?.trim();

    if (!appId || !secretKey) {
      throw new ApiHttpError(
        503,
        'Cashfree payment configuration is incomplete.',
        'CASHFREE_NOT_CONFIGURED'
      );
    }

    const body = await readJsonBody(req);
    const registrationId =
      typeof body.registrationId === 'string' ? body.registrationId.trim() : '';

    if (
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
        registrationId
      )
    ) {
      throw new ApiHttpError(400, 'A valid registration ID is required.', 'INVALID_REGISTRATION_ID');
    }

    const supabase = getSupabaseAdminClient();

    const { data: registration, error: registrationError } = await supabase
      .from('registrations')
      .select(
        'id, registration_type, entry_type, amount_inr, registration_status, full_name, email, mobile'
      )
      .eq('id', registrationId)
      .maybeSingle();

    if (registrationError) {
      throw new ApiHttpError(
        500,
        'Unable to load the registration.',
        'REGISTRATION_LOOKUP_FAILED'
      );
    }

    if (!registration) {
      throw new ApiHttpError(404, 'Registration was not found.', 'REGISTRATION_NOT_FOUND');
    }

    const row = registration as Record<string, unknown>;

    if (String(row.registration_status ?? '').toLowerCase() === 'cancelled') {
      throw new ApiHttpError(409, 'This registration has been cancelled.', 'REGISTRATION_CANCELLED');
    }

    const amountInr = getAuthoritativeAmount(row);

    if (Number(row.amount_inr) !== amountInr) {
      throw new ApiHttpError(
        409,
        'The saved registration amount does not match the applicable pass fee. Please contact support.',
        'REGISTRATION_AMOUNT_MISMATCH'
      );
    }

    const { data: existingPaidOrder, error: paidOrderError } = await supabase
      .from('cashfree_orders')
      .select('order_id')
      .eq('registration_id', registrationId)
      .eq('payment_status', 'PAID')
      .limit(1)
      .maybeSingle();

    if (paidOrderError) {
      throw new ApiHttpError(500, 'Unable to check previous payments.', 'PAYMENT_LOOKUP_FAILED');
    }

    if (existingPaidOrder) {
      throw new ApiHttpError(
        409,
        'This registration already has a confirmed Cashfree payment.',
        'PAYMENT_ALREADY_CONFIRMED'
      );
    }

    const { data: verifiedProof, error: proofError } = await supabase
      .from('payment_submissions')
      .select('id')
      .eq('registration_id', registrationId)
      .eq('payment_status', 'verified')
      .limit(1)
      .maybeSingle();

    if (proofError) {
      throw new ApiHttpError(500, 'Unable to check previous payment submissions.', 'PAYMENT_LOOKUP_FAILED');
    }

    if (verifiedProof) {
      throw new ApiHttpError(
        409,
        'This registration already has a verified payment.',
        'PAYMENT_ALREADY_CONFIRMED'
      );
    }

    const fullName = String(row.full_name ?? '').trim();
    const email = String(row.email ?? '').trim();
    const phone = String(row.mobile ?? '').replace(/\D/g, '').slice(-10);

    if (!fullName || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || phone.length !== 10) {
      throw new ApiHttpError(
        400,
        'The saved registration is missing valid customer contact details.',
        'INVALID_CUSTOMER_DETAILS'
      );
    }

    const orderId = `alfaaz_${randomUUID().replace(/-/g, '')}`;
    const returnOrigin = getReturnOrigin();
    const returnUrl = `${returnOrigin}/payment-result?order_id=${encodeURIComponent(orderId)}`;

    const cashfreeResponse = await fetch('https://' + 'sandbox.cashfree.com/pg/orders', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        'x-client-id': appId,
        'x-client-secret': secretKey,
        'x-api-version': '2026-01-01',
      },
      body: JSON.stringify({
        order_id: orderId,
        order_amount: amountInr,
        order_currency: 'INR',
        customer_details: {
          customer_id: `alfaaz_${registrationId.replace(/-/g, '')}`,
          customer_name: fullName,
          customer_email: email,
          customer_phone: phone,
        },
        order_meta: {
          return_url: returnUrl,
        },
        order_note: 'Alfaaz event registration',
      }),
    });

    const cashfreeData = (await cashfreeResponse.json().catch(() => ({}))) as Record<
      string,
      unknown
    >;

    if (!cashfreeResponse.ok) {
      console.error('[Cashfree] Create order failed:', {
        status: cashfreeResponse.status,
        code: cashfreeData.code,
      });

      throw new ApiHttpError(
        502,
        'Cashfree could not create the payment order. Please try again.',
        'CASHFREE_ORDER_FAILED'
      );
    }

    const paymentSessionId =
      typeof cashfreeData.payment_session_id === 'string'
        ? cashfreeData.payment_session_id
        : '';

    if (!paymentSessionId) {
      throw new ApiHttpError(
        502,
        'Cashfree returned an incomplete payment order.',
        'CASHFREE_INVALID_RESPONSE'
      );
    }

    const { error: insertError } = await supabase.from('cashfree_orders').insert({
      registration_id: registrationId,
      order_id: orderId,
      cf_order_id:
        cashfreeData.cf_order_id == null ? null : String(cashfreeData.cf_order_id),
      payment_session_id: paymentSessionId,
      amount_inr: amountInr,
      currency: 'INR',
      order_status:
        typeof cashfreeData.order_status === 'string'
          ? cashfreeData.order_status
          : 'ACTIVE',
      payment_status: 'PENDING',
    });

    if (insertError) {
      console.error('[Cashfree] Could not save order:', insertError.code);

      throw new ApiHttpError(
        500,
        'The payment order could not be saved. Please contact support before retrying.',
        'CASHFREE_ORDER_SAVE_FAILED'
      );
    }

    sendJson(res, 201, {
      orderId,
      paymentSessionId,
      registrationId,
      amountInr,
      currency: 'INR',
    });
  } catch (err) {
    sendErrorResponse(res, err);
  }
}

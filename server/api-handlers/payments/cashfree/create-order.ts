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

import { deriveRequestOrigin } from '../../../../api/_lib/participantService.js';
import { getSupabaseAdminClient } from '../../../../api/_lib/supabaseAdmin.js';
import { getCashfreeConfig } from './config.js';
import { verifyAndSyncCashfreeOrder } from './status.js';

const CASHFREE_API_VERSION = '2026-01-01';
const TERMINAL_ORDER_STATUSES = new Set([
  'EXPIRED',
  'TERMINATED',
  'CANCELLED',
  'CANCELED',
  'USER_DROPPED',
  'FAILED',
]);

function pickStr(row: Record<string, unknown>, keys: string[]): string {
  for (const key of keys) {
    const val = row[key];
    if (typeof val === 'string' && val.trim().length > 0) return val.trim();
    if (typeof val === 'number' && Number.isFinite(val)) return String(val);
  }
  return '';
}

function pickNum(row: Record<string, unknown>, keys: string[]): number | null {
  for (const key of keys) {
    const val = row[key];
    if (typeof val === 'number' && Number.isFinite(val)) return val;
    if (typeof val === 'string' && val.trim().length > 0) {
      const parsed = Number(val.trim());
      if (Number.isFinite(parsed)) return parsed;
    }
  }
  return null;
}

function normalizeStatusToken(raw: string): string {
  return raw.trim().toLowerCase();
}

function isConfirmedRegistrationStatus(raw: string): boolean {
  const lower = normalizeStatusToken(raw);
  return ['verified', 'confirmed', 'paid', 'approved', 'completed', 'success'].includes(lower);
}

function isLocalhostHost(hostname: string): boolean {
  return hostname === 'localhost' || hostname === '127.0.0.1';
}

function getReturnOrigin(req: NodeHttpRequest, cashfreeEnv: string): string {
  const configuredOrigin = process.env.CASHFREE_RETURN_ORIGIN?.trim();
  const deploymentHost = process.env.VERCEL_URL?.trim();

  let rawOrigin = configuredOrigin || (deploymentHost ? `https://${deploymentHost}` : '');

  if (!rawOrigin && cashfreeEnv === 'TEST' && process.env.NODE_ENV !== 'production') {
    const hostHeader = Array.isArray(req.headers.host)
      ? req.headers.host[0]
      : req.headers.host || '';
    const cleanHost = hostHeader.split(',')[0].trim();
    const hostname = cleanHost.split(':')[0].toLowerCase();
    if (isLocalhostHost(hostname)) {
      rawOrigin = `http://${cleanHost}`;
    }
  }

  if (!rawOrigin) {
    throw new ApiHttpError(
      503,
      'The payment return address is not configured.',
      'RETURN_ORIGIN_NOT_CONFIGURED'
    );
  }

  try {
    const url = new URL(rawOrigin);
    const isLocalhost = isLocalhostHost(url.hostname);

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

  const rawEntryType = pickStr(row, ['entry_type', 'participation_type', 'pass_type']).toLowerCase();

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
    const cashfreeConfig = getCashfreeConfig();
    const { appId, secretKey, baseUrl, mode } = cashfreeConfig;
    const cashfreeEnv = process.env.CASHFREE_ENV?.trim() || 'TEST';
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
      .select('*')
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

    const regStatusStr = pickStr(row, [
      'registration_status',
      'payment_status',
      'status',
      'verification_status',
    ]);
    if (normalizeStatusToken(regStatusStr) === 'cancelled' || normalizeStatusToken(regStatusStr) === 'canceled') {
      throw new ApiHttpError(409, 'This registration has been cancelled.', 'REGISTRATION_CANCELLED');
    }

    if (regStatusStr && isConfirmedRegistrationStatus(regStatusStr)) {
      throw new ApiHttpError(
        409,
        'This registration already has a confirmed payment.',
        'PAYMENT_ALREADY_CONFIRMED'
      );
    }

    const amountInr = getAuthoritativeAmount(row);
    const savedAmount = pickNum(row, [
      'amount_inr',
      'amount',
      'expected_fee_inr',
      'fee_inr',
      'amount_paid',
    ]);

    if (savedAmount !== null && savedAmount !== amountInr) {
      throw new ApiHttpError(
        409,
        'The saved registration amount does not match the applicable pass fee. Please contact support.',
        'REGISTRATION_AMOUNT_MISMATCH'
      );
    }

    const { data: existingOrders, error: existingOrdersError } = await supabase
      .from('cashfree_orders')
      .select('*')
      .eq('registration_id', registrationId)
      .order('created_at', { ascending: false })
      .limit(5);

    if (existingOrdersError) {
      throw new ApiHttpError(500, 'Unable to check previous payments.', 'PAYMENT_LOOKUP_FAILED');
    }

    const ordersList = (existingOrders as Record<string, unknown>[] | null) ?? [];

    if (ordersList.some((ord) => String(ord.payment_status ?? '').toUpperCase() === 'PAID')) {
      throw new ApiHttpError(
        409,
        'This registration already has a confirmed Cashfree payment.',
        'PAYMENT_ALREADY_CONFIRMED'
      );
    }

    // Legacy historical payment_submissions guard (fail-open only if legacy table is absent)
    const { data: legacySubs, error: proofError } = await supabase
      .from('payment_submissions')
      .select('*')
      .eq('registration_id', registrationId)
      .limit(10);

    if (proofError && proofError.code !== '42P01' && proofError.code !== 'PGRST205') {
      throw new ApiHttpError(
        500,
        'Unable to check previous payment records.',
        'PAYMENT_LOOKUP_FAILED'
      );
    }

    if (
      Array.isArray(legacySubs) &&
      legacySubs.some((sub) => {
        const subStatus = pickStr(sub as Record<string, unknown>, [
          'verification_status',
          'payment_status',
          'status',
        ]);
        return isConfirmedRegistrationStatus(subStatus);
      })
    ) {
      throw new ApiHttpError(
        409,
        'This registration already has a verified payment.',
        'PAYMENT_ALREADY_CONFIRMED'
      );
    }

    // Idempotent active order reuse: avoid spamming duplicate Cashfree orders on retries/double-clicks
    const candidateActiveOrder = ordersList.find((ord) => {
      const payStatus = String(ord.payment_status ?? '').toUpperCase();
      const ordStatus = String(ord.order_status ?? '').toUpperCase();
      const sessionId =
        typeof ord.payment_session_id === 'string' ? ord.payment_session_id.trim() : '';
      return (
        payStatus === 'PENDING' &&
        !TERMINAL_ORDER_STATUSES.has(ordStatus) &&
        Number(ord.amount_inr) === amountInr &&
        sessionId.length > 0
      );
    });

    if (candidateActiveOrder) {
      const existingOrderId = String(candidateActiveOrder.order_id ?? '').trim();
      const existingSessionId = String(candidateActiveOrder.payment_session_id ?? '').trim();

      if (existingOrderId && existingSessionId) {
        try {
          const checkRes = await fetch(
            `${baseUrl}/orders/${encodeURIComponent(existingOrderId)}`,
            {
              method: 'GET',
              headers: {
                Accept: 'application/json',
                'x-client-id': appId,
                'x-client-secret': secretKey,
                'x-api-version': CASHFREE_API_VERSION,
              },
            }
          );

          if (checkRes.ok) {
            const checkData = (await checkRes.json().catch(() => ({}))) as Record<string, unknown>;
            const remoteStatus = String(checkData.order_status ?? '').toUpperCase();
            const remoteAmount = Number(checkData.order_amount);
            const expiryTime =
              typeof checkData.order_expiry_time === 'string'
                ? Date.parse(checkData.order_expiry_time)
                : NaN;
            const isExpiredByTime = Number.isFinite(expiryTime) && expiryTime <= Date.now() + 60_000;

            if (remoteStatus === 'PAID') {
              await verifyAndSyncCashfreeOrder({
                orderId: existingOrderId,
                requestOrigin: deriveRequestOrigin(req),
              }).catch(() => null);
              throw new ApiHttpError(
                409,
                'This registration already has a confirmed Cashfree payment.',
                'PAYMENT_ALREADY_CONFIRMED'
              );
            }

            if (remoteStatus === 'ACTIVE' && remoteAmount === amountInr && !isExpiredByTime) {
              sendJson(res, 200, {
                orderId: existingOrderId,
                paymentSessionId: existingSessionId,
                cashfreeMode: mode,
                registrationId,
                amountInr,
                currency: 'INR',
                reused: true,
              });
              return;
            }

            if (TERMINAL_ORDER_STATUSES.has(remoteStatus) || isExpiredByTime) {
              await supabase
                .from('cashfree_orders')
                .update({
                  order_status: isExpiredByTime ? 'EXPIRED' : remoteStatus,
                  payment_status:
                    remoteStatus === 'CANCELLED' ||
                    remoteStatus === 'CANCELED' ||
                    remoteStatus === 'USER_DROPPED'
                      ? 'CANCELLED'
                      : 'FAILED',
                  updated_at: new Date().toISOString(),
                })
                .eq('order_id', existingOrderId);
            }
          }
        } catch (reuseErr) {
          if (reuseErr instanceof ApiHttpError && reuseErr.code === 'PAYMENT_ALREADY_CONFIRMED') {
            throw reuseErr;
          }
          // Fall through and create a fresh order if Cashfree lookup failed transiently
        }
      }
    }

    const fullName = pickStr(row, ['full_name', 'participant_name', 'name']);
    const email = pickStr(row, ['email']);
    const phone = pickStr(row, ['mobile_number', 'mobile', 'phone']).replace(/\D/g, '').slice(-10);

    if (!fullName || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || phone.length !== 10) {
      throw new ApiHttpError(
        400,
        'The saved registration is missing valid customer contact details.',
        'INVALID_CUSTOMER_DETAILS'
      );
    }

    const orderId = `alfaaz_${randomUUID().replace(/-/g, '')}`;
    const returnOrigin = getReturnOrigin(req, cashfreeEnv);
    const returnUrl = `${returnOrigin}/payment-result?order_id=${encodeURIComponent(orderId)}`;
    const returnUrlHost = new URL(returnOrigin).hostname;
    const orderMeta: Record<string, string> = {
      return_url: returnUrl,
    };
    if (returnOrigin.startsWith('https://') && !isLocalhostHost(returnUrlHost)) {
      orderMeta.notify_url = `${returnOrigin}/api/payments/cashfree/webhook`;
    }

    const cashfreeResponse = await fetch(`${baseUrl}/orders`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        'x-client-id': appId,
        'x-client-secret': secretKey,
        'x-api-version': CASHFREE_API_VERSION,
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
        order_meta: orderMeta,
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
      cashfreeMode: mode,
      registrationId,
      amountInr,
      currency: 'INR',
    });
  } catch (err) {
    sendErrorResponse(res, err);
  }
}

import {
  ApiHttpError,
  getQueryParam,
  handleCorsAndMethod,
  type NodeHttpRequest,
  type NodeHttpResponse,
  sendErrorResponse,
  sendJson,
} from '../../../api/_lib/httpUtils.js';
import { enforceRateLimit, getClientIp } from '../../../api/_lib/rateLimit.js';
import { requireAuthorizedAdmin } from '../../../api/_lib/staffAuth.js';
import { getSupabaseAdminClient } from '../../../api/_lib/supabaseAdmin.js';

const CASHFREE_ADMIN_FIELDS =
  'id,registration_id,order_id,cf_order_id,amount_inr,currency,order_status,payment_status,cf_payment_id,payment_method,payment_time,created_at,updated_at';
const DEFAULT_PAGE_SIZE = 250;
const MAX_PAGE_SIZE = 500;
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function parsePageNumber(raw: string, fallback: number): number {
  if (!raw) return fallback;
  if (!/^\d+$/.test(raw)) {
    throw new ApiHttpError(400, 'Invalid pagination value.', 'VALIDATION_ERROR');
  }
  const value = Number(raw);
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new ApiHttpError(400, 'Invalid pagination value.', 'VALIDATION_ERROR');
  }
  return value;
}

export default async function handler(
  req: NodeHttpRequest,
  res: NodeHttpResponse
): Promise<void> {
  if (!handleCorsAndMethod(req, res, ['GET'])) return;

  try {
    const admin = await requireAuthorizedAdmin(req);
    enforceRateLimit({
      namespace: 'admin_cashfree_payments',
      key: `${admin.userId}:${getClientIp(req)}`,
      maxRequests: 120,
      windowMs: 5 * 60 * 1000,
      errorMessage: 'Too many payment dashboard requests. Please wait and try again.',
    });

    const supabase = getSupabaseAdminClient();
    const registrationId = getQueryParam(req, 'registrationId');

    if (registrationId) {
      if (!UUID_PATTERN.test(registrationId)) {
        throw new ApiHttpError(400, 'A valid registration ID is required.', 'VALIDATION_ERROR');
      }

      const { data, error } = await supabase
        .from('cashfree_orders')
        .select('id')
        .eq('registration_id', registrationId)
        .eq('payment_status', 'PAID')
        .limit(1)
        .maybeSingle();

      if (error) {
        console.error('[adminCashfreePayments] Paid-status lookup failed', {
          code: error.code ?? null,
        });
        throw new ApiHttpError(
          503,
          'Cashfree payment status is temporarily unavailable. The UPI review was not changed.',
          'CASHFREE_STATUS_UNAVAILABLE'
        );
      }

      sendJson(res, 200, { registrationId, paid: Boolean(data) });
      return;
    }

    const offset = parsePageNumber(getQueryParam(req, 'offset'), 0);
    const requestedLimit = parsePageNumber(getQueryParam(req, 'limit'), DEFAULT_PAGE_SIZE);
    if (requestedLimit < 1 || requestedLimit > MAX_PAGE_SIZE || offset > 10_000_000) {
      throw new ApiHttpError(400, 'Invalid pagination range.', 'VALIDATION_ERROR');
    }

    const { data, error } = await supabase
      .from('cashfree_orders')
      .select(CASHFREE_ADMIN_FIELDS)
      .order('created_at', { ascending: false })
      .order('order_id', { ascending: true })
      .range(offset, offset + requestedLimit);

    if (error) {
      console.error('[adminCashfreePayments] Payment list query failed', {
        code: error.code ?? null,
      });
      throw new ApiHttpError(
        503,
        'Cashfree payment records are temporarily unavailable.',
        'CASHFREE_RECORDS_UNAVAILABLE'
      );
    }

    const rows = (data as Record<string, unknown>[] | null) ?? [];
    const hasMore = rows.length > requestedLimit;
    const records = rows.slice(0, requestedLimit);

    sendJson(res, 200, {
      records,
      hasMore,
      nextOffset: hasMore ? offset + records.length : null,
    });
  } catch (err) {
    sendErrorResponse(res, err);
  }
}

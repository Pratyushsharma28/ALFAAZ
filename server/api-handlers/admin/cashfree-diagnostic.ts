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
import { getCashfreeConfig } from '../payments/cashfree/config.js';

const CASHFREE_API_VERSION = '2026-01-01';
const ORDER_ID_PATTERN = /^alfaaz_[0-9a-f]{32}$/i;

type SafePaymentDiagnostic = {
  order_id: string | null;
  payment_status: string | null;
  payment_amount: number | null;
  payment_currency: string | null;
  cf_payment_id_present: boolean;
  keys: string[];
  checks: {
    orderIdMatches: boolean;
    successfulStatus: boolean;
    amountMatches: boolean;
    currencyIsInr: boolean;
    paymentIdPresent: boolean;
    matchesExistingVerification: boolean;
  };
};

function recordOf(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function hasPaymentId(value: unknown): boolean {
  return value != null && String(value).length > 0;
}

function safeOrderId(value: unknown): string | null {
  const candidate = typeof value === 'string' ? value : '';
  return ORDER_ID_PATTERN.test(candidate) ? candidate : null;
}

function safeStatus(value: unknown): string | null {
  const candidate = typeof value === 'string' ? value.toUpperCase() : '';
  return /^[A-Z_ -]{1,32}$/.test(candidate) ? candidate : null;
}

function safeAmount(value: unknown): number | null {
  if (typeof value !== 'number' && typeof value !== 'string') return null;
  const amount = Number(value);
  return Number.isFinite(amount) ? amount : null;
}

function safeCurrency(value: unknown): string | null {
  const candidate = typeof value === 'string' ? value.toUpperCase() : '';
  return /^[A-Z]{3}$/.test(candidate) ? candidate : null;
}

function safeKeys(value: Record<string, unknown>): string[] {
  return Object.keys(value)
    .filter((key) => /^[A-Za-z0-9_]{1,64}$/.test(key))
    .slice(0, 100);
}

async function readProviderJson(
  response: Response,
  resource: 'order' | 'payments',
  orderId: string
): Promise<unknown> {
  if (!response.ok) {
    console.error('[Cashfree admin diagnostic] Cashfree lookup returned non-2xx', {
      order_id: orderId,
      resource,
      status: response.status,
    });
    throw new ApiHttpError(
      502,
      `Cashfree ${resource} lookup failed.`,
      'CASHFREE_DIAGNOSTIC_LOOKUP_FAILED'
    );
  }

  try {
    return await response.json();
  } catch {
    throw new ApiHttpError(
      502,
      `Cashfree ${resource} response was invalid.`,
      'CASHFREE_DIAGNOSTIC_RESPONSE_INVALID'
    );
  }
}

export default async function handler(
  req: NodeHttpRequest,
  res: NodeHttpResponse
): Promise<void> {
  if (!handleCorsAndMethod(req, res, ['GET'])) return;

  try {
    const admin = await requireAuthorizedAdmin(req);
    enforceRateLimit({
      namespace: 'admin_cashfree_diagnostic',
      key: `${admin.userId}:${getClientIp(req)}`,
      maxRequests: 10,
      windowMs: 5 * 60 * 1000,
      errorMessage: 'Too many Cashfree diagnostic requests. Please wait and try again.',
    });

    const orderId = getQueryParam(req, 'order_id');
    if (!ORDER_ID_PATTERN.test(orderId)) {
      throw new ApiHttpError(400, 'A valid Cashfree order ID is required.', 'INVALID_ORDER_ID');
    }

    const cashfreeConfig = getCashfreeConfig();
    if (cashfreeConfig.mode !== 'production') {
      throw new ApiHttpError(
        503,
        'This diagnostic endpoint is available only with Cashfree LIVE configuration.',
        'CASHFREE_LIVE_ONLY'
      );
    }

    // This endpoint uses Supabase only to read the saved expected amount/currency.
    // It deliberately contains no database mutation calls.
    const supabase = getSupabaseAdminClient();
    const { data: savedOrder, error: savedOrderError } = await supabase
      .from('cashfree_orders')
      .select('order_id, amount_inr, currency')
      .eq('order_id', orderId)
      .maybeSingle();

    if (savedOrderError) {
      throw new ApiHttpError(503, 'Saved payment details are unavailable.', 'ORDER_LOOKUP_FAILED');
    }
    if (!savedOrder) {
      throw new ApiHttpError(404, 'Payment order was not found.', 'ORDER_NOT_FOUND');
    }

    const expectedAmount = Number(savedOrder.amount_inr);
    const expectedCurrency = String(savedOrder.currency ?? '').toUpperCase();
    if (!Number.isSafeInteger(expectedAmount) || expectedCurrency !== 'INR') {
      throw new ApiHttpError(500, 'Saved payment details are invalid.', 'INVALID_SAVED_ORDER');
    }

    const headers = {
      Accept: 'application/json',
      'x-client-id': cashfreeConfig.appId,
      'x-client-secret': cashfreeConfig.secretKey,
      'x-api-version': CASHFREE_API_VERSION,
    };

    let providerOrderData: unknown;
    let providerPaymentsData: unknown;
    try {
      const orderResponse = await fetch(
        `${cashfreeConfig.baseUrl}/orders/${encodeURIComponent(orderId)}`,
        { method: 'GET', headers }
      );
      providerOrderData = await readProviderJson(orderResponse, 'order', orderId);

      const paymentsResponse = await fetch(
        `${cashfreeConfig.baseUrl}/orders/${encodeURIComponent(orderId)}/payments`,
        { method: 'GET', headers }
      );
      providerPaymentsData = await readProviderJson(paymentsResponse, 'payments', orderId);
    } catch (error) {
      if (error instanceof ApiHttpError) throw error;
      throw new ApiHttpError(
        502,
        'Cashfree diagnostic lookup could not be completed.',
        'CASHFREE_DIAGNOSTIC_LOOKUP_FAILED'
      );
    }

    if (!Array.isArray(providerPaymentsData)) {
      throw new ApiHttpError(
        502,
        'Cashfree returned an invalid payments response.',
        'CASHFREE_DIAGNOSTIC_RESPONSE_INVALID'
      );
    }

    const providerOrder = recordOf(providerOrderData);
    const returnedOrderId = safeOrderId(providerOrder.order_id) ?? '';
    const returnedOrderAmount = safeAmount(providerOrder.order_amount);
    const returnedOrderCurrency = safeCurrency(providerOrder.order_currency) ?? '';
    const orderStatus = safeStatus(providerOrder.order_status) ?? '';

    const payments: SafePaymentDiagnostic[] = providerPaymentsData.map((item: unknown) => {
      const payment = recordOf(item);
      const paymentOrderId = safeOrderId(payment.order_id) ?? '';
      const paymentStatus = safeStatus(payment.payment_status) ?? '';
      const paymentAmount = safeAmount(payment.payment_amount);
      const paymentCurrency = safeCurrency(payment.payment_currency) ?? '';
      const paymentIdPresent = hasPaymentId(payment.cf_payment_id);
      const orderIdMatches = paymentOrderId === orderId;
      const successfulStatus = paymentStatus === 'SUCCESS';
      const amountMatches = paymentAmount === expectedAmount;
      const currencyIsInr = paymentCurrency === 'INR';
      // Mirror the existing status handler's rule, which accepts a missing payment currency.
      const matchesExistingVerification =
        String(payment.order_id ?? '') === orderId &&
        String(payment.payment_status ?? '').toUpperCase() === 'SUCCESS' &&
        Number(payment.payment_amount) === expectedAmount &&
        (payment.payment_currency == null ||
          String(payment.payment_currency).toUpperCase() === 'INR');

      return {
        order_id: safeOrderId(payment.order_id),
        payment_status: safeStatus(payment.payment_status),
        payment_amount: safeAmount(payment.payment_amount),
        payment_currency: safeCurrency(payment.payment_currency),
        cf_payment_id_present: paymentIdPresent,
        keys: safeKeys(payment),
        checks: {
          orderIdMatches,
          successfulStatus,
          amountMatches,
          currencyIsInr,
          paymentIdPresent,
          matchesExistingVerification,
        },
      };
    });

    const orderChecks = {
      orderIdMatches: returnedOrderId === orderId,
      amountMatches: returnedOrderAmount === expectedAmount,
      currencyIsInr: returnedOrderCurrency === 'INR',
      paidStatus: orderStatus === 'PAID',
    };
    const firstMatchingPayment = payments.find(
      (payment) => payment.checks.matchesExistingVerification
    );
    const wouldExistingHandlerConfirm =
      orderChecks.orderIdMatches &&
      orderChecks.amountMatches &&
      orderChecks.currencyIsInr &&
      orderChecks.paidStatus &&
      Boolean(firstMatchingPayment?.checks.paymentIdPresent);

    const diagnostic = {
      order_id: orderId,
      expected_amount: expectedAmount,
      expected_currency: expectedCurrency,
      cashfree_order: {
        order_id: safeOrderId(providerOrder.order_id),
        order_status: safeStatus(providerOrder.order_status),
        order_amount: safeAmount(providerOrder.order_amount),
        order_currency: safeCurrency(providerOrder.order_currency),
        checks: orderChecks,
      },
      payments,
      would_existing_handler_confirm: wouldExistingHandlerConfirm,
    };

    console.info('[Cashfree admin diagnostic] Read-only result:', diagnostic);
    sendJson(res, 200, diagnostic);
  } catch (error) {
    sendErrorResponse(res, error);
  }
}

import {
  ApiHttpError,
  getQueryParam,
  handleCorsAndMethod,
  type NodeHttpRequest,
  type NodeHttpResponse,
  sendErrorResponse,
  sendJson,
} from '../../../../api/_lib/httpUtils.js';

import { getSupabaseAdminClient } from '../../../../api/_lib/supabaseAdmin.js';
import { getCashfreeConfig } from './config.js';

const CASHFREE_API_VERSION = '2026-01-01';

export default async function handler(
  req: NodeHttpRequest,
  res: NodeHttpResponse
): Promise<void> {
  if (!handleCorsAndMethod(req, res, ['GET'])) return;

  try {
    const cashfreeConfig = getCashfreeConfig();
    const { appId, secretKey, baseUrl } = cashfreeConfig;
    const orderId = getQueryParam(req, 'order_id');

    if (!/^alfaaz_[0-9a-f]{32}$/i.test(orderId)) {
      throw new ApiHttpError(400, 'A valid order ID is required.', 'INVALID_ORDER_ID');
    }

    const supabase = getSupabaseAdminClient();

    const { data: savedOrder, error: lookupError } = await supabase
      .from('cashfree_orders')
      .select(
        'id, registration_id, order_id, amount_inr, currency, payment_status'
      )
      .eq('order_id', orderId)
      .maybeSingle();

    if (lookupError) {
      throw new ApiHttpError(500, 'Unable to load the payment order.', 'ORDER_LOOKUP_FAILED');
    }

    if (!savedOrder) {
      throw new ApiHttpError(404, 'Payment order was not found.', 'ORDER_NOT_FOUND');
    }

    const saved = savedOrder as Record<string, unknown>;
    const expectedAmount = Number(saved.amount_inr);

    if (!Number.isSafeInteger(expectedAmount) || saved.currency !== 'INR') {
      throw new ApiHttpError(500, 'Saved payment order details are invalid.', 'INVALID_SAVED_ORDER');
    }

    const headers = {
      Accept: 'application/json',
      'x-client-id': appId,
      'x-client-secret': secretKey,
      'x-api-version': CASHFREE_API_VERSION,
    };

    const orderResponse = await fetch(
      `${baseUrl}/orders/${encodeURIComponent(orderId)}`,
      { method: 'GET', headers }
    );

    const providerOrder = (await orderResponse.json().catch(() => ({}))) as Record<
      string,
      unknown
    >;

    if (!orderResponse.ok) {
      console.error('[Cashfree] Get order failed:', {
        status: orderResponse.status,
        code: providerOrder.code,
      });

      throw new ApiHttpError(
        502,
        'Unable to verify the payment with Cashfree. Please try again.',
        'CASHFREE_STATUS_FAILED'
      );
    }

    const providerAmount = Number(providerOrder.order_amount);
    const providerCurrency = String(providerOrder.order_currency ?? '');

    if (
      providerAmount !== expectedAmount ||
      providerCurrency !== 'INR' ||
      String(providerOrder.order_id ?? '') !== orderId
    ) {
      throw new ApiHttpError(
        502,
        'The payment order details do not match our records.',
        'CASHFREE_ORDER_MISMATCH'
      );
    }

    const orderStatus = String(providerOrder.order_status ?? '').toUpperCase();

    const paymentsResponse = await fetch(
      `${baseUrl}/orders/${encodeURIComponent(orderId)}/payments`,
      { method: 'GET', headers }
    );

    const paymentsData = await paymentsResponse.json().catch(() => null);
    const paymentsIsArray = Array.isArray(paymentsData);
    const paymentDiagnostics = paymentsIsArray
      ? paymentsData.map((item: unknown) => {
          const payment =
            item && typeof item === 'object'
              ? (item as Record<string, unknown>)
              : {};

          return {
            order_id: payment.order_id ?? null,
            payment_status: payment.payment_status ?? null,
            payment_amount: payment.payment_amount ?? null,
            payment_currency: payment.payment_currency ?? null,
            cf_payment_id_exists:
              payment.cf_payment_id != null &&
              String(payment.cf_payment_id).length > 0,
            keys:
              item && typeof item === 'object' ? Object.keys(item) : [],
          };
        })
      : [];

    console.info('[Cashfree] Payment verification diagnostics:', {
      orderId,
      cashfreeOrderStatus: orderStatus,
      expectedAmount,
      paymentsIsArray,
      payments: paymentDiagnostics,
    });

    if (!paymentsResponse.ok || !paymentsIsArray) {
      console.error('[Cashfree] Get payments failed:', {
        status: paymentsResponse.status,
      });

      throw new ApiHttpError(
        502,
        'Unable to verify the payment details with Cashfree. Please try again.',
        'CASHFREE_PAYMENT_LOOKUP_FAILED'
      );
    }

    const successfulPayment = paymentsData.find((item: unknown) => {
      if (!item || typeof item !== 'object') return false;

      const payment = item as Record<string, unknown>;

      return (
        String(payment.order_id ?? '') === orderId &&
        String(payment.payment_status ?? '').toUpperCase() === 'SUCCESS' &&
        Number(payment.payment_amount) === expectedAmount &&
        (payment.payment_currency == null ||
          String(payment.payment_currency).toUpperCase() === 'INR')
      );
    }) as Record<string, unknown> | undefined;

    if (orderStatus === 'PAID' && successfulPayment) {
      const paymentId =
        successfulPayment.cf_payment_id == null
          ? null
          : String(successfulPayment.cf_payment_id);

      if (!paymentId) {
        throw new ApiHttpError(
          502,
          'Cashfree did not return a payment reference.',
          'CASHFREE_PAYMENT_REFERENCE_MISSING'
        );
      }

      const { error: updateError } = await supabase
        .from('cashfree_orders')
        .update({
          order_status: orderStatus,
          payment_status: 'PAID',
          cf_payment_id: paymentId,
          payment_method:
            successfulPayment.payment_group == null
              ? null
              : String(successfulPayment.payment_group),
          payment_time:
            successfulPayment.payment_time == null
              ? null
              : String(successfulPayment.payment_time),
          updated_at: new Date().toISOString(),
        })
        .eq('order_id', orderId);

      if (updateError) {
        console.error('[Cashfree] Could not save confirmed payment:', updateError.code);

        throw new ApiHttpError(
          500,
          'Payment was confirmed, but we could not update the registration record. Please contact support.',
          'PAYMENT_UPDATE_FAILED'
        );
      }

      sendJson(res, 200, {
        status: 'confirmed',
        orderId,
        registrationId: String(saved.registration_id),
        amountPaid: expectedAmount,
        paymentId,
        verifiedStatusLabel: 'Payment confirmed',
        message: 'Your Cashfree payment has been confirmed.',
      });

      return;
    }

    const { error: pendingUpdateError } = await supabase
      .from('cashfree_orders')
      .update({
        order_status: orderStatus || 'ACTIVE',
        updated_at: new Date().toISOString(),
      })
      .eq('order_id', orderId);

    if (pendingUpdateError) {
      throw new ApiHttpError(
        500,
        'Unable to update the payment status.',
        'PAYMENT_UPDATE_FAILED'
      );
    }

    sendJson(res, 200, {
      status: 'pending',
      orderId,
      registrationId: String(saved.registration_id),
      amountPaid: expectedAmount,
      verifiedStatusLabel: 'Payment awaiting confirmation',
      message: 'Cashfree has not yet confirmed this payment. Please check again shortly.',
    });
  } catch (err) {
    sendErrorResponse(res, err);
  }
}

import {
  ApiHttpError,
  getQueryParam,
  handleCorsAndMethod,
  type NodeHttpRequest,
  type NodeHttpResponse,
  sendErrorResponse,
  sendJson,
} from '../../../../api/_lib/httpUtils.js';
import { deriveRequestOrigin } from '../../../../api/_lib/participantService.js';
import {
  AUDIENCE_PASS_FEE_INR,
  AUTHORITATIVE_PASS_FEES_INR,
  resolveRegistrationType,
  type EntryPassTierId,
  type RegistrationType,
} from '../../../../api/_lib/registrationService.js';
import { getSupabaseAdminClient } from '../../../../api/_lib/supabaseAdmin.js';
import { buildVerifiedTicketUrls, deriveTicketId } from '../../../../api/_lib/ticketService.js';
import { getCashfreeConfig } from './config.js';

const CASHFREE_API_VERSION = '2026-01-01';

const TERMINAL_FAILED_ORDER_STATUSES = new Set([
  'EXPIRED',
  'TERMINATED',
  'CANCELLED',
  'CANCELED',
  'USER_DROPPED',
]);

const TERMINAL_FAILED_PAYMENT_STATUSES = new Set([
  'FAILED',
  'CANCELLED',
  'CANCELED',
  'USER_DROPPED',
  'VOID',
  'FLAGGED',
]);

const IN_PROGRESS_PAYMENT_STATUSES = new Set([
  'SUCCESS',
  'PENDING',
  'NOT_ATTEMPTED',
  'INITIATED',
]);

const PASS_LABELS: Record<EntryPassTierId, string> = {
  individual: 'INDIVIDUAL PASS',
  couple: 'COUPLE PASS',
  group: 'GROUP PASS',
};

export interface CashfreeVerificationResult {
  status: 'confirmed' | 'pending' | 'failed' | 'cancelled';
  canRetry: boolean;
  orderId: string;
  registrationId: string;
  registrationCode?: string;
  registrationType?: RegistrationType;
  entryType?: EntryPassTierId;
  passCategoryLabel?: string;
  participantOrTeamName?: string;
  fullName?: string;
  email?: string;
  categoriesDisplay?: string;
  participantCount?: number;
  amountPaid: number;
  paymentId?: string;
  paymentMethod?: string | null;
  paymentTime?: string | null;
  verifiedStatusLabel: string;
  message: string;
  ticket?: {
    ticketId: string;
    registrationId: string;
    registrationCode: string;
    qrVerificationUrl: string;
  };
}

function pickStr(row: Record<string, unknown>, keys: string[], fallback = ''): string {
  for (const key of keys) {
    const val = row[key];
    if (typeof val === 'string' && val.trim().length > 0) return val.trim();
    if (typeof val === 'number' && Number.isFinite(val)) return String(val);
  }
  return fallback;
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

function normalizeEntryType(raw: string): EntryPassTierId {
  const lower = raw.trim().toLowerCase();
  if (lower === 'couple' || lower === 'duo') return 'couple';
  if (lower === 'group' || lower === 'team') return 'group';
  return 'individual';
}

function normalizeCategoriesDisplay(raw: unknown): string {
  if (Array.isArray(raw)) {
    const items = raw.map((item) => String(item).trim()).filter(Boolean);
    return items.length > 0 ? items.join(', ') : 'General';
  }
  if (typeof raw === 'string' && raw.trim().length > 0) {
    const trimmed = raw.trim();
    if (trimmed.startsWith('[')) {
      try {
        const parsed = JSON.parse(trimmed);
        if (Array.isArray(parsed)) {
          const items = parsed.map((item) => String(item).trim()).filter(Boolean);
          return items.length > 0 ? items.join(', ') : 'General';
        }
      } catch {
        // fall through
      }
    }
    return trimmed;
  }
  return 'General';
}

async function syncConfirmedRegistrationAndBuildSummary(params: {
  registrationId: string;
  verifiedAtIso: string;
  requestOrigin: string;
}): Promise<{
  registrationCode: string;
  registrationType: RegistrationType;
  entryType: EntryPassTierId;
  passCategoryLabel: string;
  participantOrTeamName: string;
  fullName: string;
  email: string;
  categoriesDisplay: string;
  participantCount: number;
  ticket: {
    ticketId: string;
    registrationId: string;
    registrationCode: string;
    qrVerificationUrl: string;
  };
}> {
  const { registrationId, verifiedAtIso, requestOrigin } = params;
  const supabase = getSupabaseAdminClient();
  const builtTicket = buildVerifiedTicketUrls({
    registrationId,
    requestOrigin,
  });

  const regLookup = await supabase
    .from('registrations')
    .select('*')
    .eq('id', registrationId)
    .maybeSingle();

  const regRow =
    !regLookup.error && regLookup.data
      ? (regLookup.data as Record<string, unknown>)
      : null;

  const existingTicketId = regRow
    ? pickStr(regRow, ['ticket_id']) || undefined
    : undefined;
  const finalTicket = existingTicketId
    ? buildVerifiedTicketUrls({
        registrationId,
        existingTicketId,
        requestOrigin,
      })
    : builtTicket;

  if (regRow) {
    const idCol = Object.prototype.hasOwnProperty.call(regRow, 'id')
      ? 'id'
      : 'registration_id';
    const statusCol = ['payment_status', 'status', 'verification_status'].find((col) =>
      Object.prototype.hasOwnProperty.call(regRow, col)
    );
    const verifiedAtCol = ['verified_at', 'reviewed_at'].find((col) =>
      Object.prototype.hasOwnProperty.call(regRow, col)
    );
    const hasTicketIdCol = Object.prototype.hasOwnProperty.call(regRow, 'ticket_id');
    const hasUpdatedAtCol = Object.prototype.hasOwnProperty.call(regRow, 'updated_at');

    const statusCandidates = ['verified', 'VERIFIED', 'paid', 'PAID', 'confirmed', 'CONFIRMED'];
    for (const statusValue of statusCandidates) {
      const updatePayload: Record<string, unknown> = {};
      if (statusCol) updatePayload[statusCol] = statusValue;
      if (verifiedAtCol) updatePayload[verifiedAtCol] = regRow[verifiedAtCol] || verifiedAtIso;
      if (hasTicketIdCol) updatePayload.ticket_id = finalTicket.ticketId;
      if (hasUpdatedAtCol) updatePayload.updated_at = verifiedAtIso;

      if (Object.keys(updatePayload).length === 0) break;

      const patchRes = await supabase
        .from('registrations')
        .update(updatePayload)
        .eq(idCol, registrationId);

      if (!patchRes.error) break;

      const msg = patchRes.error.message ?? '';
      const isEnumOrConstraint =
        patchRes.error.code === '22P02' ||
        patchRes.error.code === '23514' ||
        /enum|check constraint/i.test(msg);
      if (!isEnumOrConstraint) {
        break;
      }
    }
  }

  const registrationType: RegistrationType = regRow
    ? resolveRegistrationType(regRow)
    : 'PARTICIPANT';
  const entryType: EntryPassTierId = regRow
    ? normalizeEntryType(pickStr(regRow, ['entry_type', 'participation_type', 'pass_type'], 'individual'))
    : 'individual';
  const registrationCode = regRow
    ? pickStr(regRow, ['registration_code', 'reference_id', 'code'], registrationId)
    : registrationId;
  const fullName = regRow
    ? pickStr(
        regRow,
        ['full_name', 'participant_name', 'name'],
        registrationType === 'AUDIENCE' ? 'Audience Guest' : 'Participant'
      )
    : 'ALFAAZ Guest';
  const participantOrTeamName =
    registrationType === 'AUDIENCE'
      ? fullName
      : regRow
        ? pickStr(regRow, ['team_or_individual_name', 'team_name', 'stage_name'], fullName)
        : fullName;
  const email = regRow ? pickStr(regRow, ['email']) : '';
  const participantCount =
    registrationType === 'AUDIENCE'
      ? 1
      : regRow
        ? pickNum(regRow, ['participant_count', 'team_size']) ?? (entryType === 'couple' ? 2 : 1)
        : 1;
  const categoriesDisplay =
    registrationType === 'AUDIENCE'
      ? 'Watch Only (No Stage Performance Rights)'
      : regRow
        ? normalizeCategoriesDisplay(
            regRow.categories ?? regRow.category ?? regRow.participation_categories
          )
        : 'General';

  return {
    registrationCode,
    registrationType,
    entryType,
    passCategoryLabel:
      registrationType === 'AUDIENCE' ? 'AUDIENCE PASS' : PASS_LABELS[entryType],
    participantOrTeamName,
    fullName,
    email,
    categoriesDisplay,
    participantCount,
    ticket: {
      ticketId: deriveTicketId(registrationId, finalTicket.ticketId),
      registrationId,
      registrationCode,
      qrVerificationUrl: finalTicket.qrVerificationUrl,
    },
  };
}

export async function verifyAndSyncCashfreeOrder(params: {
  orderId: string;
  requestOrigin: string;
}): Promise<CashfreeVerificationResult> {
  const { orderId, requestOrigin } = params;

  if (!/^alfaaz_[0-9a-f]{32}$/i.test(orderId)) {
    throw new ApiHttpError(400, 'A valid order ID is required.', 'INVALID_ORDER_ID');
  }

  const cashfreeConfig = getCashfreeConfig();
  const { appId, secretKey, baseUrl } = cashfreeConfig;
  const supabase = getSupabaseAdminClient();

  const { data: savedOrder, error: lookupError } = await supabase
    .from('cashfree_orders')
    .select('id, registration_id, order_id, amount_inr, currency, payment_status')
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
  const registrationId = String(saved.registration_id);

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

  if (!paymentsResponse.ok || !Array.isArray(paymentsData)) {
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

    const nowIso = new Date().toISOString();
    const paymentMethod =
      successfulPayment.payment_group == null
        ? null
        : String(successfulPayment.payment_group);
    const paymentTime =
      successfulPayment.payment_time == null
        ? nowIso
        : String(successfulPayment.payment_time);

    const { error: updateError } = await supabase
      .from('cashfree_orders')
      .update({
        order_status: orderStatus,
        payment_status: 'PAID',
        cf_payment_id: paymentId,
        payment_method: paymentMethod,
        payment_time: paymentTime,
        updated_at: nowIso,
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

    const summary = await syncConfirmedRegistrationAndBuildSummary({
      registrationId,
      verifiedAtIso: paymentTime || nowIso,
      requestOrigin,
    });

    return {
      status: 'confirmed',
      canRetry: false,
      orderId,
      registrationId,
      registrationCode: summary.registrationCode,
      registrationType: summary.registrationType,
      entryType: summary.entryType,
      passCategoryLabel: summary.passCategoryLabel,
      participantOrTeamName: summary.participantOrTeamName,
      fullName: summary.fullName,
      email: summary.email,
      categoriesDisplay: summary.categoriesDisplay,
      participantCount: summary.participantCount,
      amountPaid: expectedAmount,
      paymentId,
      paymentMethod,
      paymentTime,
      verifiedStatusLabel: 'Payment Confirmed',
      message: 'Your Cashfree payment has been verified and your pass is ready.',
      ticket: summary.ticket,
    };
  }

  const paymentStatuses = paymentsData
    .map((item: unknown) =>
      item && typeof item === 'object'
        ? String((item as Record<string, unknown>).payment_status ?? '').toUpperCase()
        : ''
    )
    .filter(Boolean);

  const hasTerminalFailedPayment =
    paymentStatuses.some((st) => TERMINAL_FAILED_PAYMENT_STATUSES.has(st)) &&
    !paymentStatuses.some((st) => IN_PROGRESS_PAYMENT_STATUSES.has(st));

  if (TERMINAL_FAILED_ORDER_STATUSES.has(orderStatus) || hasTerminalFailedPayment) {
    const isCancelled =
      orderStatus === 'CANCELLED' ||
      orderStatus === 'CANCELED' ||
      orderStatus === 'USER_DROPPED' ||
      paymentStatuses.some((st) => st === 'CANCELLED' || st === 'CANCELED' || st === 'USER_DROPPED');

    const persistedStatus = isCancelled ? 'CANCELLED' : 'FAILED';
    const nowIso = new Date().toISOString();

    const { error: failedUpdateError } = await supabase
      .from('cashfree_orders')
      .update({
        order_status: orderStatus || persistedStatus,
        payment_status: persistedStatus,
        updated_at: nowIso,
      })
      .eq('order_id', orderId);

    if (failedUpdateError) {
      throw new ApiHttpError(
        500,
        'Unable to update the payment status.',
        'PAYMENT_UPDATE_FAILED'
      );
    }

    return {
      status: isCancelled ? 'cancelled' : 'failed',
      canRetry: true,
      orderId,
      registrationId,
      amountPaid: expectedAmount,
      verifiedStatusLabel: isCancelled ? 'Payment Cancelled' : 'Payment Failed',
      message: isCancelled
        ? 'You cancelled the Cashfree checkout before payment completed. Your registration details are saved—you can retry payment below.'
        : 'Cashfree reported that this payment failed or expired. Your registration details are saved—you can retry payment below.',
    };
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

  return {
    status: 'pending',
    canRetry: true,
    orderId,
    registrationId,
    amountPaid: expectedAmount,
    verifiedStatusLabel: 'Payment awaiting confirmation',
    message: 'Cashfree has not yet confirmed this payment. Please check again shortly.',
  };
}

export function getExpectedAuthoritativeFeeForSummary(
  registrationType: RegistrationType,
  entryType: EntryPassTierId
): number {
  return registrationType === 'AUDIENCE'
    ? AUDIENCE_PASS_FEE_INR
    : AUTHORITATIVE_PASS_FEES_INR[entryType];
}

export default async function handler(
  req: NodeHttpRequest,
  res: NodeHttpResponse
): Promise<void> {
  if (!handleCorsAndMethod(req, res, ['GET'])) return;

  try {
    const orderId = getQueryParam(req, 'order_id');
    const requestOrigin = deriveRequestOrigin(req);
    const result = await verifyAndSyncCashfreeOrder({
      orderId,
      requestOrigin,
    });
    sendJson(res, 200, result);
  } catch (err) {
    sendErrorResponse(res, err);
  }
}

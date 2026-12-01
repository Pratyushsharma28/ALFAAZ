import {
  AUDIENCE_PASS_FEE_INR,
  AudienceRegistrationFormData,
  BackendCashfreeOrderResult,
  BackendCashfreeStatusResult,
  BackendRegistrationResult,
  ENTRY_PASS_OPTIONS,
  normalizeIndianMobile,
  RegistrationFormData,
} from '../types/registration';

/**
 * ============================================================================
 * BACKEND INTEGRATION CONFIGURATION
 * ============================================================================
 * Defaults to same-origin `/api/*` serverless routes (deployed with the app
 * on Vercel). Optionally set `VITE_API_BASE_URL` if hosting the API separately.
 *
 * SECURITY BOUNDARY:
 * - Supabase service_role key & Cashfree secrets MUST remain exclusively on the server.
 * - Amount calculation and payment status updates MUST happen server-side.
 */
const API_BASE_URL = (import.meta.env.VITE_API_BASE_URL ?? '').trim().replace(/\/+$/, '');

/**
 * Centralized API endpoint paths used by the registration & Cashfree payment flow.
 */
export const REGISTRATION_API_ENDPOINTS = {
  submitRegistration: '/api/registrations',
  createCashfreeOrder: '/api/payments/cashfree/create-order',
  checkCashfreeStatus: '/api/payments/cashfree/status',
} as const;

export class RegistrationApiError extends Error {
  readonly code: 'BACKEND_NOT_CONFIGURED' | 'NETWORK_ERROR' | 'API_ERROR';
  readonly statusCode?: number;

  constructor(
    message: string,
    code: 'BACKEND_NOT_CONFIGURED' | 'NETWORK_ERROR' | 'API_ERROR',
    statusCode?: number
  ) {
    super(message);
    this.name = 'RegistrationApiError';
    this.code = code;
    this.statusCode = statusCode;
  }
}

export function isBackendConfigured(): boolean {
  return true;
}

function buildUrl(path: string): string {
  return API_BASE_URL ? `${API_BASE_URL}${path}` : path;
}

async function postJson<TResponse>(path: string, body: unknown): Promise<TResponse> {
  const url = buildUrl(path);

  let response: Response;
  try {
    response = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify(body),
    });
  } catch {
    throw new RegistrationApiError(
      'Unable to reach the registration server. Please check your internet connection and try again.',
      'NETWORK_ERROR'
    );
  }

  let parsedBody: Record<string, unknown> | null = null;
  try {
    parsedBody = (await response.json()) as Record<string, unknown>;
  } catch {
    parsedBody = null;
  }

  if (!response.ok) {
    const serverMessage =
      typeof parsedBody?.message === 'string'
        ? parsedBody.message
        : typeof parsedBody?.error === 'string'
          ? parsedBody.error
          : `Server returned an unexpected error (${response.status}).`;

    throw new RegistrationApiError(serverMessage, 'API_ERROR', response.status);
  }

  if (!parsedBody) {
    throw new RegistrationApiError(
      'Received an empty or invalid JSON response from the backend.',
      'API_ERROR',
      response.status
    );
  }

  return parsedBody as unknown as TResponse;
}

async function getJson<TResponse>(path: string): Promise<TResponse> {
  const url = buildUrl(path);

  let response: Response;
  try {
    response = await fetch(url, {
      method: 'GET',
      headers: {
        Accept: 'application/json',
      },
    });
  } catch {
    throw new RegistrationApiError(
      'Unable to reach the payment verification server. Please check your connection and try again.',
      'NETWORK_ERROR'
    );
  }

  let parsedBody: Record<string, unknown> | null = null;
  try {
    parsedBody = (await response.json()) as Record<string, unknown>;
  } catch {
    parsedBody = null;
  }

  if (!response.ok || !parsedBody) {
    const serverMessage =
      typeof parsedBody?.message === 'string'
        ? parsedBody.message
        : `Unable to verify payment status (${response.status}).`;

    throw new RegistrationApiError(serverMessage, 'API_ERROR', response.status);
  }

  return parsedBody as unknown as TResponse;
}

/**
 * 1A. Submit participant registration data to the backend.
 * Note: The backend calculates/validates the payable amount from registrationType + entryType
 * rather than trusting any client-supplied amount.
 */
export async function submitRegistration(
  formData: RegistrationFormData,
  idempotencyKey: string
): Promise<BackendRegistrationResult> {
  const selectedPass = ENTRY_PASS_OPTIONS[formData.entryType];

  const payload = {
    idempotencyKey,
    registrationType: 'PARTICIPANT' as const,
    entryType: formData.entryType,
    expectedFeeInr: selectedPass.price,
    fullName: formData.fullName.trim(),
    email: formData.email.trim(),
    mobileNumber: normalizeIndianMobile(formData.mobileNumber),
    collegeName: formData.collegeName.trim(),
    city: formData.city.trim(),
    categories: formData.categories,
    teamOrIndividualName: formData.teamOrIndividualName.trim(),
    participantCount: Number(formData.participantCount),
    participantNames: formData.participantNames.trim(),
    teamLeaderName: formData.teamLeaderName.trim(),
    emergencyContactNumber: normalizeIndianMobile(formData.emergencyContactNumber),
  };

  return postJson<BackendRegistrationResult>(
    REGISTRATION_API_ENDPOINTS.submitRegistration,
    payload
  );
}

/**
 * 1B. Submit audience (watch-only) registration data to the backend.
 * Fixed authoritative fee: ₹59 per person, enforced on the server.
 */
export async function submitAudienceRegistration(
  formData: AudienceRegistrationFormData,
  idempotencyKey: string
): Promise<BackendRegistrationResult> {
  const payload = {
    idempotencyKey,
    registrationType: 'AUDIENCE' as const,
    entryType: 'individual' as const,
    expectedFeeInr: AUDIENCE_PASS_FEE_INR,
    fullName: formData.fullName.trim(),
    email: formData.email.trim(),
    mobileNumber: normalizeIndianMobile(formData.mobileNumber),
    collegeName: formData.collegeName.trim(),
    city: formData.city.trim(),
    acknowledgedWatchOnly: formData.acknowledgedWatchOnly,
  };

  return postJson<BackendRegistrationResult>(
    REGISTRATION_API_ENDPOINTS.submitRegistration,
    payload
  );
}

/**
 * Create a Cashfree order. The server calculates the authoritative fee.
 */
export async function createCashfreeOrder(params: {
  registrationId: string;
}): Promise<BackendCashfreeOrderResult> {
  return postJson<BackendCashfreeOrderResult>(
    REGISTRATION_API_ENDPOINTS.createCashfreeOrder,
    params
  );
}

/**
 * Verify a Cashfree order with the backend, never from the browser redirect alone.
 */
export async function checkCashfreeStatus(params: {
  orderId: string;
}): Promise<BackendCashfreeStatusResult> {
  const query = new URLSearchParams({ order_id: params.orderId });
  return getJson<BackendCashfreeStatusResult>(
    `${REGISTRATION_API_ENDPOINTS.checkCashfreeStatus}?${query.toString()}`
  );
}

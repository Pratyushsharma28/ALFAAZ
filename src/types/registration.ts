export type RegistrationType = 'PARTICIPANT' | 'AUDIENCE';

export type EntryPassTierId = 'individual' | 'couple' | 'group';

export type ParticipationCategory = 'Dance' | 'Singing' | 'Poetry';

export const AUDIENCE_PASS_FEE_INR = 59;

export interface AudiencePassOption {
  registrationType: 'AUDIENCE';
  label: string;
  heading: string;
  price: number;
  priceDisplay: string;
  admissionSummary: string;
  watchOnlyNotice: string;
}

export const AUDIENCE_PASS_OPTION: AudiencePassOption = {
  registrationType: 'AUDIENCE',
  label: 'AUDIENCE PASS',
  heading: 'AUDIENCE REGISTRATION',
  price: AUDIENCE_PASS_FEE_INR,
  priceDisplay: '₹59',
  admissionSummary: '1 Person · Watch Only',
  watchOnlyNotice:
    'Audience registration grants entry to attend and watch ALFAAZ — UNFILTERED only. It does NOT include stage participation or performance rights.',
};

export interface EntryPassOption {
  id: EntryPassTierId;
  label: string;
  heading: string;
  price: number;
  priceDisplay: string;
  participantSummary: string;
  participationNote: string;
  fixedParticipantCount: number | null;
}

export const ENTRY_PASS_OPTIONS: Record<EntryPassTierId, EntryPassOption> = {
  individual: {
    id: 'individual',
    label: 'INDIVIDUAL',
    heading: 'INDIVIDUAL REGISTRATION',
    price: 99,
    priceDisplay: '₹99',
    participantSummary: '1 participant',
    participationNote: 'One participant',
    fixedParticipantCount: 1,
  },
  couple: {
    id: 'couple',
    label: 'COUPLE',
    heading: 'COUPLE REGISTRATION',
    price: 149,
    priceDisplay: '₹149',
    participantSummary: '2 participants',
    participationNote: 'Two participants',
    fixedParticipantCount: 2,
  },
  group: {
    id: 'group',
    label: 'GROUP',
    heading: 'GROUP REGISTRATION',
    price: 199,
    priceDisplay: '₹199',
    participantSummary: 'Team registration',
    participationNote: 'Enter the details of all team members',
    fixedParticipantCount: null,
  },
};

export const ENTRY_PASS_LIST: EntryPassOption[] = [
  ENTRY_PASS_OPTIONS.individual,
  ENTRY_PASS_OPTIONS.couple,
  ENTRY_PASS_OPTIONS.group,
];

export const PARTICIPATION_CATEGORIES: {
  id: ParticipationCategory;
  label: string;
  accentHex: string;
  subtitle: string;
}[] = [
  {
    id: 'Dance',
    label: 'Dance',
    accentHex: '#00E5FF',
    subtitle: 'Movement · Choreography · Freestyle',
  },
  {
    id: 'Singing',
    label: 'Singing',
    accentHex: '#FF1744',
    subtitle: 'Vocals · Originals · Acoustic',
  },
  {
    id: 'Poetry',
    label: 'Poetry',
    accentHex: '#D500F9',
    subtitle: 'Spoken Word · Slam · Shayari',
  },
];

export interface RegistrationFormData {
  entryType: EntryPassTierId;
  fullName: string;
  email: string;
  mobileNumber: string;
  collegeName: string;
  city: string;
  categories: ParticipationCategory[];
  teamOrIndividualName: string;
  participantCount: string;
  participantNames: string;
  teamLeaderName: string;
  emergencyContactNumber: string;
}

export interface AudienceRegistrationFormData {
  fullName: string;
  email: string;
  mobileNumber: string;
  collegeName: string;
  city: string;
  acknowledgedWatchOnly: boolean;
}

export type RegistrationFieldErrors = Partial<Record<keyof RegistrationFormData, string>>;
export type AudienceRegistrationFieldErrors = Partial<
  Record<keyof AudienceRegistrationFormData, string>
>;

export type PaymentFlowStatus =
  | 'idle'
  | 'upi_payment'
  | 'preparing_registration'
  | 'uploading_proof'
  | 'submitted_pending'
  | 'creating_order'
  | 'opening_checkout'
  | 'processing'
  | 'success'
  | 'failed'
  | 'pending'
  | 'cancelled'
  | 'error';

export interface BackendRegistrationResult {
  registrationId: string;
  referenceId?: string;
  registrationType?: RegistrationType;
  amountInr?: number;
}

export interface BackendRazorpayOrderResult {
  orderId: string;
  amount: number;
  currency: string;
  razorpayKeyId: string;
  registrationId: string;
}

export interface RazorpaySuccessPayload {
  razorpay_payment_id: string;
  razorpay_order_id: string;
  razorpay_signature: string;
}

export interface BackendPaymentProofSubmissionResult {
  registrationId: string;
  referenceId?: string;
  registrationType?: RegistrationType;
  status: 'pending_verification' | 'confirmed' | 'verified';
  utr: string;
  proofStatus?: string;
  message?: string;
}

export interface BackendPaymentVerificationResult {
  status: 'confirmed' | 'verified' | 'pending' | 'pending_verification' | 'failed';
  registrationId: string;
  referenceId: string;
  registrationType?: RegistrationType;
  participantOrTeamName: string;
  entryType: EntryPassTierId;
  amountPaid: number;
  utr?: string;
  proofStatus?: string;
  paymentId?: string;
  orderId?: string;
  verifiedStatusLabel: string;
  message?: string;
}

/**
 * Normalizes an Indian mobile number input (strips spaces/dashes and leading +91 or 0)
 * and checks whether it is a valid 10-digit Indian mobile number starting with 6–9.
 */
export function normalizeIndianMobile(raw: string): string {
  const digitsOnly = raw.replace(/[\s()-]/g, '');
  if (digitsOnly.startsWith('+91')) {
    return digitsOnly.slice(3);
  }
  if (digitsOnly.startsWith('91') && digitsOnly.length === 12) {
    return digitsOnly.slice(2);
  }
  if (digitsOnly.startsWith('0') && digitsOnly.length === 11) {
    return digitsOnly.slice(1);
  }
  return digitsOnly;
}

export function isValidIndianMobile(raw: string): boolean {
  const normalized = normalizeIndianMobile(raw.trim());
  return /^[6-9]\d{9}$/.test(normalized);
}

export function isValidEmail(raw: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(raw.trim());
}

export function validatePersonalDetailsStep(data: RegistrationFormData): RegistrationFieldErrors {
  const errors: RegistrationFieldErrors = {};

  if (!data.fullName.trim()) {
    errors.fullName = 'Full name is required.';
  }

  if (!data.email.trim()) {
    errors.email = 'Email address is required.';
  } else if (!isValidEmail(data.email)) {
    errors.email = 'Please enter a valid email address.';
  }

  if (!data.mobileNumber.trim()) {
    errors.mobileNumber = 'Mobile number is required.';
  } else if (!isValidIndianMobile(data.mobileNumber)) {
    errors.mobileNumber = 'Enter a valid 10-digit Indian mobile number (starting with 6–9).';
  }

  if (!data.collegeName.trim()) {
    errors.collegeName = 'College name is required.';
  }

  if (!data.city.trim()) {
    errors.city = 'City is required.';
  }

  return errors;
}

export function validatePerformanceDetailsStep(
  data: RegistrationFormData
): RegistrationFieldErrors {
  const errors: RegistrationFieldErrors = {};

  if (data.categories.length === 0) {
    errors.categories = 'Select at least one participation category.';
  }

  if (!data.teamOrIndividualName.trim()) {
    errors.teamOrIndividualName =
      data.entryType === 'individual'
        ? 'Individual / stage name is required.'
        : 'Team name is required.';
  }

  const parsedCount = Number(data.participantCount);
  if (!data.participantCount.trim() || !Number.isInteger(parsedCount)) {
    errors.participantCount = 'Enter a valid whole number of participants.';
  } else if (data.entryType === 'individual' && parsedCount !== 1) {
    errors.participantCount = 'Individual registration must have 1 participant.';
  } else if (data.entryType === 'couple' && parsedCount !== 2) {
    errors.participantCount = 'Couple registration must have 2 participants.';
  } else if (data.entryType === 'group' && parsedCount < 2) {
    errors.participantCount = 'Group registration requires at least 2 participants.';
  }

  if (!data.participantNames.trim()) {
    errors.participantNames =
      data.entryType === 'couple'
        ? 'Please enter the names of both participants.'
        : 'Names of all participants are required.';
  } else if (data.entryType === 'couple') {
    const entries = data.participantNames
      .split(/[\n,&/]+/)
      .map((item) => item.trim())
      .filter(Boolean);
    if (entries.length < 2) {
      errors.participantNames =
        'Please list both participant names (separated by a new line or comma).';
    }
  } else if (data.entryType === 'group') {
    const entries = data.participantNames
      .split(/[\n,]+/)
      .map((item) => item.trim())
      .filter(Boolean);
    if (entries.length < 2) {
      errors.participantNames =
        'Please list all team member names (separated by new lines or commas).';
    }
  }

  if (!data.teamLeaderName.trim()) {
    errors.teamLeaderName =
      data.entryType === 'group'
        ? 'Team leader name is required.'
        : 'Primary participant / contact name is required.';
  }

  if (!data.emergencyContactNumber.trim()) {
    errors.emergencyContactNumber = 'Emergency contact number is required.';
  } else if (!isValidIndianMobile(data.emergencyContactNumber)) {
    errors.emergencyContactNumber =
      'Enter a valid 10-digit Indian mobile number (starting with 6–9).';
  }

  return errors;
}

export function validateAudienceRegistrationDetails(
  data: AudienceRegistrationFormData
): AudienceRegistrationFieldErrors {
  const errors: AudienceRegistrationFieldErrors = {};

  if (!data.fullName.trim() || data.fullName.trim().length < 2) {
    errors.fullName = 'Full name is required (at least 2 characters).';
  }

  if (!data.email.trim()) {
    errors.email = 'Email address is required.';
  } else if (!isValidEmail(data.email)) {
    errors.email = 'Please enter a valid email address.';
  }

  if (!data.mobileNumber.trim()) {
    errors.mobileNumber = 'Mobile number is required.';
  } else if (!isValidIndianMobile(data.mobileNumber)) {
    errors.mobileNumber = 'Enter a valid 10-digit Indian mobile number (starting with 6–9).';
  }

  if (!data.collegeName.trim() || data.collegeName.trim().length < 2) {
    errors.collegeName = 'College / institution name is required.';
  }

  if (!data.city.trim() || data.city.trim().length < 2) {
    errors.city = 'City is required.';
  }

  if (!data.acknowledgedWatchOnly) {
    errors.acknowledgedWatchOnly =
      'Please confirm that this Audience Pass is watch-only and excludes stage performance rights.';
  }

  return errors;
}

export const MAX_PROOF_FILE_SIZE_BYTES = 10 * 1024 * 1024; // 10 MB

export const ALLOWED_PROOF_MIME_TYPES = [
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
] as const;

export const ALLOWED_PROOF_EXTENSIONS = ['.jpg', '.jpeg', '.png', '.webp'] as const;

export const SUPPORTED_SCREENSHOT_FORMATS_LABEL = 'JPG, JPEG, PNG, WEBP';

const MIME_TO_EXTENSION: Record<string, string> = {
  'image/jpeg': '.jpg',
  'image/jpg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp',
};

export function validateUtr(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) {
    return 'UPI Transaction ID / UTR is required.';
  }
  if (!/^[A-Za-z0-9]{6,36}$/.test(trimmed)) {
    return 'Enter a valid UPI Transaction ID / UTR (6–36 letters or numbers, no spaces).';
  }
  return null;
}

export function getSafeProofUploadFilename(file: File): string {
  const rawName = (file.name || '').trim();
  const lowerName = rawName.toLowerCase();
  const hasSupportedExt = ALLOWED_PROOF_EXTENSIONS.some((ext) => lowerName.endsWith(ext));
  if (rawName && hasSupportedExt) {
    return rawName;
  }

  const normalizedMime = (file.type || '').trim().toLowerCase();
  const inferredExt = MIME_TO_EXTENSION[normalizedMime] ?? '.jpg';
  const baseName = rawName ? rawName.replace(/\.[^.]+$/, '') : 'payment-screenshot';
  return `${baseName || 'payment-screenshot'}${inferredExt}`;
}

export function isPreviewableImageFile(file: File | null): boolean {
  if (!file) return false;
  const mime = (file.type || '').trim().toLowerCase();
  if (mime.startsWith('image/')) return true;
  const lowerName = (file.name || '').trim().toLowerCase();
  return ALLOWED_PROOF_EXTENSIONS.some((ext) => lowerName.endsWith(ext));
}

export function formatProofFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function validatePaymentProofFile(file: File | null): string | null {
  if (!file) {
    return 'Please choose your payment screenshot to continue.';
  }

  const lowerName = (file.name || '').trim().toLowerCase();
  const normalizedMime = (file.type || '').trim().toLowerCase();

  if (
    normalizedMime === 'image/heic' ||
    normalizedMime === 'image/heif' ||
    lowerName.endsWith('.heic') ||
    lowerName.endsWith('.heif')
  ) {
    return 'HEIC/HEIF photos are not supported. Please upload a JPG, JPEG, PNG, or WEBP screenshot.';
  }

  const dotIndex = lowerName.lastIndexOf('.');
  const hasAnyExtension = dotIndex > 0 && dotIndex < lowerName.length - 1;
  const hasAllowedExtension = ALLOWED_PROOF_EXTENSIONS.some((ext) => lowerName.endsWith(ext));
  const isAllowedMime = ALLOWED_PROOF_MIME_TYPES.includes(
    normalizedMime as (typeof ALLOWED_PROOF_MIME_TYPES)[number]
  );

  // Mobile gallery pickers (Android/iOS) occasionally omit either file extension or MIME type.
  // Accept if MIME is an allowed image type (with no conflicting disallowed extension),
  // OR if MIME is missing/generic and filename has an allowed image extension.
  const isMissingOrGenericMime =
    normalizedMime === '' || normalizedMime === 'application/octet-stream';

  const typeAccepted =
    (isAllowedMime && (!hasAnyExtension || hasAllowedExtension)) ||
    (isMissingOrGenericMime && hasAllowedExtension);

  if (!typeAccepted) {
    return 'Unsupported file format. Please select a JPG, JPEG, PNG, or WEBP screenshot.';
  }

  if (file.size <= 0) {
    return 'Selected screenshot file appears to be empty. Please choose another image.';
  }

  if (file.size > MAX_PROOF_FILE_SIZE_BYTES) {
    return `Screenshot is too large (${formatProofFileSize(file.size)}). Maximum allowed size is 10 MB.`;
  }

  return null;
}

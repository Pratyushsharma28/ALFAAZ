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
  | 'preparing_registration'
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

export interface BackendCashfreeOrderResult {
  orderId: string;
  paymentSessionId: string;
  cashfreeMode: 'sandbox' | 'production';
  registrationId: string;
  amountInr: number;
  currency: 'INR';
}

export interface BackendCashfreeStatusResult {
  status: 'confirmed' | 'pending' | 'failed' | 'cancelled';
  canRetry?: boolean;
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
  message?: string;
  ticket?: {
    ticketId: string;
    registrationId: string;
    registrationCode: string;
    qrVerificationUrl: string;
  };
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



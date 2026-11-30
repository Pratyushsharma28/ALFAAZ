import { EntryPassTierId, ParticipationCategory, RegistrationType } from './registration';

export type CanonicalPaymentStatus = 'pending' | 'verified' | 'rejected';

export type RealtimeConnectionStatus = 'connecting' | 'subscribed' | 'error' | 'closed';

export interface AdminUserRecord {
  uuid: string;
  email: string;
  fullName: string;
  role: string;
  isActive: boolean;
  raw: Record<string, unknown>;
}

export interface AdminRegistrationRecord {
  id: string;
  registrationCode: string;
  registrationType: RegistrationType;
  fullName: string;
  email: string;
  mobileNumber: string;
  collegeName: string;
  city: string;
  categories: ParticipationCategory[];
  categoriesDisplay: string;
  entryType: EntryPassTierId;
  teamOrIndividualName: string;
  participantCount: number;
  participantNames: string;
  teamLeaderName: string;
  emergencyContactNumber: string;
  amountInr: number;
  createdAt: string;
  paymentStatus: CanonicalPaymentStatus;
  paymentMethod?: 'UPI' | 'Cashfree';
  rawPaymentStatus: string;
  utr: string;
  adminRemarks: string;
  verifiedAt?: string;
  verifiedBy?: string;
  latestSubmissionId?: string;
  cashfreeOrderId?: string;
  cashfreePaymentId?: string;
  proofPath?: string;
  proofMimeType?: string;
  proofFileName?: string;
  raw: Record<string, unknown>;
}

export type AdminCashfreePaymentStatus = 'pending' | 'failed' | 'paid';

/** Cashfree checkout records stay separate from UPI proof submissions. */
export interface AdminCashfreePaymentRecord {
  id: string;
  registrationId: string;
  registrationCode: string;
  registrationType: RegistrationType;
  participantName: string;
  orderId: string;
  cfOrderId: string;
  cfPaymentId: string;
  paymentMethod: string;
  amountInr: number;
  currency: string;
  orderStatus: string;
  rawPaymentStatus: string;
  status: AdminCashfreePaymentStatus;
  createdAt: string;
  paymentTime: string;
  raw: Record<string, unknown>;
}

export interface AdminPaymentSubmissionRecord {
  id: string;
  registrationId: string;
  registrationCode: string;
  registrationType: RegistrationType;
  participantName: string;
  teamOrIndividualName: string;
  email: string;
  mobileNumber: string;
  collegeName: string;
  entryType: EntryPassTierId;
  amountInr: number;
  utr: string;
  proofPath: string;
  proofMimeType: string;
  proofFileName: string;
  submittedAt: string;
  status: CanonicalPaymentStatus;
  rawStatus: string;
  adminRemarks: string;
  verifiedAt?: string;
  verifiedBy?: string;
  raw: Record<string, unknown>;
}

export interface AdminDashboardStats {
  totalRegistrations: number;
  participantCount: number;
  audienceCount: number;
  participantVerifiedCount: number;
  audienceVerifiedCount: number;
  participantPendingCount: number;
  audiencePendingCount: number;
  participantRejectedCount: number;
  audienceRejectedCount: number;
  participantVerifiedAmountInr: number;
  audienceVerifiedAmountInr: number;
  individualCount: number;
  coupleCount: number;
  groupCount: number;
  pendingCount: number;
  verifiedCount: number;
  rejectedCount: number;
  totalVerifiedAmountInr: number;
  pendingSubmissionCount: number;
  verifiedSubmissionCount: number;
  rejectedSubmissionCount: number;
  totalSubmissionCount: number;
  verifiedUniqueRegistrationCount: number;
  verificationRatePercent: number | null;
}

export interface AdminScopedSectionData {
  registrationType: RegistrationType;
  registrations: AdminRegistrationRecord[];
  submissions: AdminPaymentSubmissionRecord[];
  cashfreePayments: AdminCashfreePaymentRecord[];
  submissionsByRegId: Map<string, AdminPaymentSubmissionRecord>;
  stats: {
    totalCount: number;
    verifiedCount: number;
    pendingCount: number;
    rejectedCount: number;
    verifiedRevenueInr: number;
    submissionCount: number;
    pendingSubmissionCount: number;
    verifiedSubmissionCount: number;
    rejectedSubmissionCount: number;
    individualCount: number;
    coupleCount: number;
    groupCount: number;
  };
}

export interface RegistrationTimeBucket {
  key: string;
  label: string;
  count: number;
  cumulativeCount: number;
  verifiedRevenueInr: number;
}

export interface RegistrationGrowthMetrics {
  todayCount: number;
  last7DaysCount: number;
  previous7DaysCount: number;
  growthDeltaCount: number;
  growthDeltaPercent: number | null;
}

export interface TierBreakdownItem {
  key: EntryPassTierId | 'audience';
  registrationType: RegistrationType;
  entryType: EntryPassTierId;
  label: string;
  totalCount: number;
  verifiedCount: number;
  verifiedRevenueInr: number;
}

export interface AdminAnalyticsSummary {
  dailySeries: RegistrationTimeBucket[];
  monthlySeries: RegistrationTimeBucket[];
  growth: RegistrationGrowthMetrics;
  tierBreakdown: TierBreakdownItem[];
}

export interface AdminDashboardPayload {
  registrations: AdminRegistrationRecord[];
  submissions: AdminPaymentSubmissionRecord[];
  cashfreePayments: AdminCashfreePaymentRecord[];
  stats: AdminDashboardStats;
  analytics: AdminAnalyticsSummary;
  warnings: string[];
  fetchedAt: string;
}

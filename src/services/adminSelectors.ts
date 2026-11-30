import {
  AdminCashfreePaymentRecord,
  AdminCashfreePaymentStatus,
  AdminDashboardPayload,
  AdminPaymentSubmissionRecord,
  AdminScopedSectionData,
} from '../types/admin';
import { RegistrationType } from '../types/registration';
import type {
  AdminCheckInReportPayload,
  AdminScopedCheckinWorkspaceData,
} from '../types/staff';

type VerifiedRevenueEntry = {
  amountInr: number;
  entryType: AdminDashboardPayload['registrations'][number]['entryType'];
  registrationType: RegistrationType;
};

export function normalizeCashfreePaymentStatus(
  paymentStatus: string,
  orderStatus = ''
): AdminCashfreePaymentStatus {
  const payment = paymentStatus.trim().toUpperCase();
  const order = orderStatus.trim().toUpperCase();
  if (payment === 'PAID') return 'paid';
  if (
    ['FAILED', 'EXPIRED', 'CANCELLED', 'CANCELED', 'USER_DROPPED'].includes(payment) ||
    ['EXPIRED', 'CANCELLED', 'CANCELED', 'USER_DROPPED'].includes(order)
  ) {
    return 'failed';
  }
  return 'pending';
}

/** One confirmed payment per registration, with Cashfree as the authoritative source if present. */
export function buildVerifiedPaymentByRegistration(
  registrations: AdminDashboardPayload['registrations'],
  submissions: AdminPaymentSubmissionRecord[],
  cashfreePayments: AdminCashfreePaymentRecord[]
): Map<string, VerifiedRevenueEntry> {
  const byCode = new Map<string, string>();
  for (const registration of registrations) {
    if (registration.id && registration.registrationCode) {
      byCode.set(registration.registrationCode, registration.id);
    }
  }
  const keyFor = (id: string, code: string, fallback: string) =>
    id || byCode.get(code) || code || fallback;
  const verified = new Map<string, VerifiedRevenueEntry>();

  // Prefer the confirmed provider transaction over UPI or denormalized status fields.
  for (const payment of cashfreePayments) {
    if (payment.status !== 'paid') continue;
    const key = keyFor(
      payment.registrationId,
      payment.registrationCode,
      `cashfree:${payment.id}`
    );
    const registration = registrations.find((reg) => reg.id === key || reg.registrationCode === key);
    if (!verified.has(key)) {
      verified.set(key, {
        amountInr: Number.isFinite(payment.amountInr) ? payment.amountInr : 0,
        entryType: registration?.entryType ?? 'individual',
        registrationType: payment.registrationType,
      });
    }
  }

  for (const submission of submissions) {
    if (submission.status !== 'verified') continue;
    const key = keyFor(
      submission.registrationId,
      submission.registrationCode,
      `upi:${submission.id}`
    );
    if (!verified.has(key)) {
      verified.set(key, {
        amountInr: Number.isFinite(submission.amountInr) ? submission.amountInr : 0,
        entryType: submission.entryType,
        registrationType: submission.registrationType,
      });
    }
  }

  for (const registration of registrations) {
    if (registration.paymentStatus !== 'verified') continue;
    const key = registration.id || registration.registrationCode;
    if (key && !verified.has(key)) {
      verified.set(key, {
        amountInr: Number.isFinite(registration.amountInr) ? registration.amountInr : 0,
        entryType: registration.entryType,
        registrationType: registration.registrationType,
      });
    }
  }
  return verified;
}

/**
 * Strictly partitions registrations and payment submissions by persistent
 * database `registration_type` ('PARTICIPANT' vs 'AUDIENCE').
 */
export function selectScopedSectionData(
  payload: AdminDashboardPayload | null,
  registrationType: RegistrationType
): AdminScopedSectionData {
  const registrations = (payload?.registrations ?? []).filter(
    (r) => r.registrationType === registrationType
  );
  const submissions = (payload?.submissions ?? []).filter(
    (s) => s.registrationType === registrationType
  );
  const cashfreePayments = (payload?.cashfreePayments ?? []).filter(
    (payment) => payment.registrationType === registrationType
  );

  const submissionsByRegId = new Map<string, AdminPaymentSubmissionRecord>();
  for (const sub of submissions) {
    if (sub.registrationId && !submissionsByRegId.has(sub.registrationId)) {
      submissionsByRegId.set(sub.registrationId, sub);
    }
    if (sub.registrationCode && !submissionsByRegId.has(sub.registrationCode)) {
      submissionsByRegId.set(sub.registrationCode, sub);
    }
  }

  const verifiedByKey = buildVerifiedPaymentByRegistration(
    registrations,
    submissions,
    cashfreePayments
  );
  let verifiedRevenueInr = 0;
  for (const payment of verifiedByKey.values()) {
    verifiedRevenueInr += payment.amountInr;
  }

  return {
    registrationType,
    registrations,
    submissions,
    cashfreePayments,
    submissionsByRegId,
    stats: {
      totalCount: registrations.length,
      verifiedCount: registrations.filter((r) => r.paymentStatus === 'verified').length,
      pendingCount: registrations.filter((r) => r.paymentStatus === 'pending').length,
      rejectedCount: registrations.filter((r) => r.paymentStatus === 'rejected').length,
      verifiedRevenueInr,
      submissionCount: submissions.length,
      pendingSubmissionCount: submissions.filter((s) => s.status === 'pending').length,
      verifiedSubmissionCount: submissions.filter((s) => s.status === 'verified').length,
      rejectedSubmissionCount: submissions.filter((s) => s.status === 'rejected').length,
      individualCount:
        registrationType === 'PARTICIPANT'
          ? registrations.filter((r) => r.entryType === 'individual').length
          : 0,
      coupleCount:
        registrationType === 'PARTICIPANT'
          ? registrations.filter((r) => r.entryType === 'couple').length
          : 0,
      groupCount:
        registrationType === 'PARTICIPANT'
          ? registrations.filter((r) => r.entryType === 'group').length
          : 0,
    },
  };
}

/**
 * Strictly partitions admin gate check-in records, audit logs, ticket statuses,
 * and attendance metrics by server-side `registration_type` ('PARTICIPANT' vs 'AUDIENCE').
 */
export function selectScopedCheckinReportData(
  report: AdminCheckInReportPayload | null,
  registrationType: RegistrationType
): AdminScopedCheckinWorkspaceData {
  const checkedInTickets = (report?.checkedInTickets ?? []).filter(
    (item) => item.registrationType === registrationType
  );
  const auditLogs = (report?.auditLogs ?? []).filter(
    (item) => item.registrationType === registrationType
  );
  const ticketStatuses = (report?.ticketStatuses ?? []).filter(
    (item) => item.registrationType === registrationType
  );

  const serverStats = report?.stats;
  const validTickets = serverStats
    ? registrationType === 'AUDIENCE'
      ? serverStats.audienceValidTickets
      : serverStats.participantValidTickets
    : ticketStatuses.filter((item) => item.isValidTicket).length;

  const checkedInCount = serverStats
    ? registrationType === 'AUDIENCE'
      ? serverStats.audienceCheckedInCount
      : serverStats.participantCheckedInCount
    : checkedInTickets.length;

  const remainingCount = serverStats
    ? registrationType === 'AUDIENCE'
      ? serverStats.audienceRemainingCount ?? Math.max(0, validTickets - checkedInCount)
      : serverStats.participantRemainingCount ?? Math.max(0, validTickets - checkedInCount)
    : Math.max(0, validTickets - checkedInCount);

  const checkInRatePercent = serverStats
    ? registrationType === 'AUDIENCE'
      ? serverStats.audienceCheckInRatePercent ??
        (validTickets > 0 ? Math.round((checkedInCount / validTickets) * 100) : 0)
      : serverStats.participantCheckInRatePercent ??
        (validTickets > 0 ? Math.round((checkedInCount / validTickets) * 100) : 0)
    : validTickets > 0
      ? Math.round((checkedInCount / validTickets) * 100)
      : 0;

  let qrScanCount = 0;
  let manualScanCount = 0;
  for (const item of checkedInTickets) {
    if (item.scanMethod === 'manual') {
      manualScanCount += 1;
    } else {
      qrScanCount += 1;
    }
  }

  const reversalCount = auditLogs.filter((log) => log.action === 'REVERSED').length;

  return {
    registrationType,
    checkedInTickets,
    auditLogs,
    ticketStatuses,
    stats: {
      registrationType,
      validTickets,
      checkedInCount,
      remainingCount,
      checkInRatePercent,
      qrScanCount,
      manualScanCount,
      reversalCount,
    },
  };
}

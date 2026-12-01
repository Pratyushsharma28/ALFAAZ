import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  CreditCard,
  Eye,
  Search,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import {
  AdminCashfreePaymentRecord,
  AdminCashfreePaymentStatus,
  AdminRegistrationRecord,
  CanonicalPaymentStatus,
} from '../../types/admin';
import type { RegistrationType } from '../../types/registration';
import {
  formatDateTime,
  formatInr,
  REGISTRATION_TYPE_META,
} from './AdminFormatters';

interface AdminPaymentVerificationViewProps {
  cashfreePayments: AdminCashfreePaymentRecord[];
  registrations: AdminRegistrationRecord[];
  warnings?: string[];
  isLoading: boolean;
  errorMessage: string | null;
  statusFilter?: 'all' | CanonicalPaymentStatus;
  onStatusFilterChange?: (next: 'all' | CanonicalPaymentStatus) => void;
  onRetry: () => void;
  onSelectRegistration: (reg: AdminRegistrationRecord) => void;
}

function canonicalToCashfreeStatus(
  status: 'all' | CanonicalPaymentStatus
): 'all' | AdminCashfreePaymentStatus {
  if (status === 'verified') return 'paid';
  if (status === 'rejected') return 'failed';
  if (status === 'pending') return 'pending';
  return 'all';
}

function cashfreeToCanonicalStatus(
  status: 'all' | AdminCashfreePaymentStatus
): 'all' | CanonicalPaymentStatus {
  if (status === 'paid') return 'verified';
  if (status === 'failed') return 'rejected';
  if (status === 'pending') return 'pending';
  return 'all';
}

export function AdminPaymentVerificationView({
  cashfreePayments,
  registrations,
  warnings = [],
  isLoading,
  errorMessage,
  statusFilter: controlledStatusFilter,
  onStatusFilterChange,
  onRetry,
  onSelectRegistration,
}: AdminPaymentVerificationViewProps) {
  const [uncontrolledStatusFilter, setUncontrolledStatusFilter] = useState<
    'all' | CanonicalPaymentStatus
  >('all');
  const canonicalFilter = controlledStatusFilter ?? uncontrolledStatusFilter;
  const activeCfFilter = canonicalToCashfreeStatus(canonicalFilter);

  const setCfFilter = (next: 'all' | AdminCashfreePaymentStatus) => {
    const mapped = cashfreeToCanonicalStatus(next);
    setUncontrolledStatusFilter(mapped);
    onStatusFilterChange?.(mapped);
  };

  const [registrationTypeFilter, setRegistrationTypeFilter] = useState<'all' | RegistrationType>(
    'all'
  );
  const [searchQuery, setSearchQuery] = useState('');

  const registrationByIdOrCode = useMemo(() => {
    const map = new Map<string, AdminRegistrationRecord>();
    for (const reg of registrations) {
      if (reg.id) map.set(reg.id, reg);
      if (reg.registrationCode) map.set(reg.registrationCode, reg);
    }
    return map;
  }, [registrations]);

  const typeCounts = useMemo(
    () => ({
      all: cashfreePayments.length,
      PARTICIPANT: cashfreePayments.filter((p) => p.registrationType === 'PARTICIPANT').length,
      AUDIENCE: cashfreePayments.filter((p) => p.registrationType === 'AUDIENCE').length,
    }),
    [cashfreePayments]
  );

  const scopedByType = useMemo(() => {
    if (registrationTypeFilter === 'all') return cashfreePayments;
    return cashfreePayments.filter((p) => p.registrationType === registrationTypeFilter);
  }, [cashfreePayments, registrationTypeFilter]);

  const counts = useMemo(
    () => ({
      all: scopedByType.length,
      paid: scopedByType.filter((p) => p.status === 'paid').length,
      pending: scopedByType.filter((p) => p.status === 'pending').length,
      failed: scopedByType.filter((p) => p.status === 'failed').length,
    }),
    [scopedByType]
  );

  const filtered = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return scopedByType.filter((payment) => {
      if (activeCfFilter !== 'all' && payment.status !== activeCfFilter) return false;
      if (!q) return true;
      const linkedReg =
        registrationByIdOrCode.get(payment.registrationId) ??
        registrationByIdOrCode.get(payment.registrationCode);
      const haystack = [
        payment.orderId,
        payment.cfPaymentId,
        payment.cfOrderId,
        payment.registrationCode,
        payment.registrationId,
        payment.participantName,
        payment.paymentMethod,
        payment.rawPaymentStatus,
        linkedReg?.email ?? '',
        linkedReg?.mobileNumber ?? '',
        linkedReg?.collegeName ?? '',
      ]
        .join(' ')
        .toLowerCase();
      return haystack.includes(q);
    });
  }, [scopedByType, activeCfFilter, searchQuery, registrationByIdOrCode]);

  if (errorMessage) {
    return (
      <div className="border border-[#FF1744]/40 bg-[#0B0B0D] p-6">
        <div className="flex items-start gap-3">
          <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-[#FF1744]" aria-hidden="true" />
          <div>
            <h2 className="font-display text-2xl font-bold text-[#EAE7E0] uppercase">
              Unable to Load Cashfree Payments
            </h2>
            <p className="mt-1.5 text-sm text-[#EAE7E0]/75">{errorMessage}</p>
            <button
              type="button"
              onClick={onRetry}
              className="mt-4 inline-flex min-h-[38px] cursor-pointer items-center border border-[#FF1744] bg-[#FF1744] px-4 py-1.5 text-xs font-semibold tracking-wider text-[#EAE7E0] uppercase"
            >
              Retry Query
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <section aria-labelledby="cashfree-payments-ledger-heading" className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h2
            id="cashfree-payments-ledger-heading"
            className="font-display text-3xl font-black tracking-tight text-[#EAE7E0] uppercase"
          >
            Cashfree Payments
          </h2>
          <p className="mt-1 text-xs text-[#EAE7E0]/60">
            All online checkout orders verified server-side against Cashfree before issuing passes.
          </p>
        </div>

        <div className="inline-flex items-center gap-2 border border-[#00E5FF]/35 bg-[#00E5FF]/10 px-3 py-1.5 text-xs text-[#00E5FF]">
          <ShieldCheck className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span>Cashfree-Exclusive Gateway</span>
        </div>
      </div>

      {warnings.map((warning) => (
        <div
          key={warning}
          className="border border-[#F59E0B]/35 bg-[#F59E0B]/10 px-4 py-3 text-xs text-[#F59E0B]"
        >
          {warning}
        </div>
      ))}

      {/* Registration Type Filter Strip */}
      <div
        className="flex flex-wrap items-center gap-2 border border-[#EAE7E0]/12 bg-[#0B0B0D] px-4 py-3"
        role="tablist"
        aria-label="Registration type filter"
      >
        {(
          [
            { id: 'all', label: `All Orders (${typeCounts.all})` },
            { id: 'PARTICIPANT', label: `Participants (${typeCounts.PARTICIPANT})` },
            { id: 'AUDIENCE', label: `Audience · ₹59 (${typeCounts.AUDIENCE})` },
          ] as const
        ).map((tab) => {
          const active = registrationTypeFilter === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setRegistrationTypeFilter(tab.id)}
              className={`min-h-[36px] cursor-pointer border px-3.5 py-1.5 font-mono-num text-xs font-semibold whitespace-nowrap transition-colors ${
                active
                  ? tab.id === 'AUDIENCE'
                    ? 'border-[#00E5FF] bg-[#00E5FF] text-[#050505]'
                    : 'border-[#FF1744] bg-[#FF1744] text-[#EAE7E0]'
                  : 'border-[#EAE7E0]/15 bg-[#050505] text-[#EAE7E0]/75 hover:border-[#EAE7E0]/40 hover:text-[#EAE7E0]'
              }`}
            >
              {tab.label}
            </button>
          );
        })}
      </div>

      {/* Filter Tabs + Search */}
      <div className="flex flex-col gap-3 border border-[#EAE7E0]/12 bg-[#0B0B0D] p-4 md:flex-row md:items-center md:justify-between">
        <div
          className="flex flex-wrap items-center gap-1.5"
          role="tablist"
          aria-label="Cashfree status filter"
        >
          {(
            [
              { id: 'all', label: `All (${counts.all})` },
              { id: 'paid', label: `Paid (${counts.paid})` },
              { id: 'pending', label: `Pending (${counts.pending})` },
              { id: 'failed', label: `Failed (${counts.failed})` },
            ] as const
          ).map((tab) => {
            const active = activeCfFilter === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setCfFilter(tab.id)}
                className={`min-h-[36px] cursor-pointer border px-3 py-1.5 font-mono-num text-xs font-semibold transition-colors whitespace-nowrap ${
                  active
                    ? 'border-[#00E5FF] bg-[#00E5FF] text-[#050505]'
                    : 'border-[#EAE7E0]/15 bg-[#050505] text-[#EAE7E0]/75 hover:border-[#EAE7E0]/40 hover:text-[#EAE7E0]'
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>

        <div className="relative w-full md:w-80">
          <Search
            className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[#EAE7E0]/45"
            aria-hidden="true"
          />
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search order ID, payment ID, name, code..."
            aria-label="Search Cashfree payments"
            className="min-h-[38px] w-full border border-[#EAE7E0]/18 bg-[#050505] pr-3 pl-9 text-xs text-[#EAE7E0] placeholder-[#EAE7E0]/40 focus:border-[#00E5FF] focus:outline-none"
          />
        </div>
      </div>

      {isLoading ? (
        <div className="space-y-3">
          {Array.from({ length: 4 }).map((_, idx) => (
            <div
              key={idx}
              className="h-28 w-full animate-pulse border border-[#EAE7E0]/12 bg-[#0B0B0D]"
            />
          ))}
        </div>
      ) : filtered.length === 0 ? (
        <div className="border border-[#EAE7E0]/12 bg-[#0B0B0D] px-6 py-12 text-center">
          <p className="font-display text-2xl font-bold text-[#EAE7E0] uppercase">
            {cashfreePayments.length === 0
              ? 'No Cashfree Payments Yet'
              : 'No Orders Match This Filter'}
          </p>
          <p className="mx-auto mt-2 max-w-md text-xs text-[#EAE7E0]/60">
            {cashfreePayments.length === 0
              ? 'Cashfree checkout transactions will appear here automatically as participants and audience members pay.'
              : 'Try switching status tabs or clearing your search query.'}
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {filtered.map((payment) => {
            const isPaid = payment.status === 'paid';
            const isFailed = payment.status === 'failed';
            const badgeClass = isPaid
              ? 'border-[#C8F36B]/40 bg-[#C8F36B]/10 text-[#C8F36B]'
              : isFailed
                ? 'border-[#FF1744]/40 bg-[#FF1744]/10 text-[#FF1744]'
                : 'border-[#F59E0B]/40 bg-[#F59E0B]/10 text-[#F59E0B]';
            const linkedReg =
              registrationByIdOrCode.get(payment.registrationId) ??
              registrationByIdOrCode.get(payment.registrationCode);

            return (
              <article
                key={payment.id || payment.orderId}
                className="flex flex-col justify-between gap-4 border border-[#EAE7E0]/12 bg-[#0B0B0D] p-5 transition-colors hover:border-[#EAE7E0]/25 lg:flex-row lg:items-center"
              >
                <div className="min-w-0 flex-1 space-y-2">
                  <div className="flex flex-wrap items-center gap-2.5">
                    <span
                      className={`border px-2 py-0.5 font-mono-num text-[10px] font-bold uppercase ${
                        REGISTRATION_TYPE_META[payment.registrationType].borderClass
                      }`}
                    >
                      {REGISTRATION_TYPE_META[payment.registrationType].label}
                    </span>

                    <span
                      className={`inline-flex items-center gap-1.5 border px-2 py-0.5 text-[11px] font-semibold uppercase ${badgeClass}`}
                    >
                      {isPaid ? (
                        <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                      ) : isFailed ? (
                        <XCircle className="h-3 w-3" aria-hidden="true" />
                      ) : (
                        <AlertTriangle className="h-3 w-3" aria-hidden="true" />
                      )}
                      {payment.rawPaymentStatus || payment.status}
                    </span>

                    <span className="font-mono-num text-xs text-[#00E5FF]">
                      {payment.registrationCode || payment.registrationId || '—'}
                    </span>

                    <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#EAE7E0]">
                      <CreditCard className="h-3.5 w-3.5 text-[#00E5FF]" aria-hidden="true" />
                      <span>
                        Cashfree{payment.paymentMethod ? ` · ${payment.paymentMethod}` : ''}
                      </span>
                      <span className="font-mono-num text-[#C8F36B]">
                        · {formatInr(payment.amountInr)}
                      </span>
                    </span>
                  </div>

                  <div>
                    <h3 className="text-base font-bold text-[#EAE7E0]">
                      {payment.participantName}
                    </h3>
                    {linkedReg && (
                      <p className="mt-0.5 text-xs text-[#EAE7E0]/65">
                        {linkedReg.email} ·{' '}
                        <span className="font-mono-num">{linkedReg.mobileNumber}</span> ·{' '}
                        {linkedReg.collegeName}
                      </p>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-x-5 gap-y-1 text-xs">
                    <span className="break-all">
                      <span className="text-[#EAE7E0]/55">Order ID: </span>
                      <span className="font-mono-num text-[#00E5FF]">
                        {payment.orderId || '—'}
                      </span>
                    </span>
                    <span className="break-all">
                      <span className="text-[#EAE7E0]/55">CF Payment ID: </span>
                      <span className="font-mono-num text-[#EAE7E0]">
                        {payment.cfPaymentId || '—'}
                      </span>
                    </span>
                    <span>
                      <span className="text-[#EAE7E0]/55">Time: </span>
                      <span className="font-mono-num text-[#EAE7E0]/85">
                        {formatDateTime(payment.paymentTime || payment.createdAt)}
                      </span>
                    </span>
                  </div>
                </div>

                {linkedReg && (
                  <div className="flex shrink-0 items-center">
                    <button
                      type="button"
                      onClick={() => onSelectRegistration(linkedReg)}
                      className="inline-flex min-h-[40px] cursor-pointer items-center gap-2 border border-[#EAE7E0]/20 bg-[#050505] px-4 py-2 text-xs font-semibold tracking-wider text-[#EAE7E0] uppercase transition-colors hover:border-[#00E5FF] hover:text-[#00E5FF]"
                    >
                      <Eye className="h-4 w-4" aria-hidden="true" />
                      <span>View Registration</span>
                    </button>
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}

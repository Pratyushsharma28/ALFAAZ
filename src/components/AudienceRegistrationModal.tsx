import { FormEvent, useCallback, useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  CreditCard,
  Edit3,
  Eye,
  Loader2,
  Lock,
  RefreshCw,
  ShieldCheck,
  X,
} from 'lucide-react';
import { EDITORIAL_EASE } from './MotionPrimitives';
import {
  AUDIENCE_PASS_FEE_INR,
  AUDIENCE_PASS_OPTION,
  AudienceRegistrationFieldErrors,
  AudienceRegistrationFormData,
  BackendCashfreeOrderResult,
  BackendRegistrationResult,
  PaymentFlowStatus,
  validateAudienceRegistrationDetails,
} from '../types/registration';
import {
  createCashfreeOrder,
  isBackendConfigured,
  RegistrationApiError,
  submitAudienceRegistration,
} from '../services/registrationApi';
import { openCashfreeCheckout } from '../services/cashfreeCheckout';

export interface AudienceRegistrationModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSwitchToParticipant?: () => void;
}

function createInitialAudienceFormData(): AudienceRegistrationFormData {
  return {
    fullName: '',
    email: '',
    mobileNumber: '',
    collegeName: '',
    city: '',
    acknowledgedWatchOnly: false,
  };
}

function generateIdempotencyKey(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `alfaaz_aud_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
}

export function AudienceRegistrationModal({
  isOpen,
  onClose,
  onSwitchToParticipant,
}: AudienceRegistrationModalProps) {
  const shouldReduceMotion = useReducedMotion();
  const [step, setStep] = useState<1 | 2>(1);
  const [formData, setFormData] = useState<AudienceRegistrationFormData>(
    createInitialAudienceFormData
  );
  const [fieldErrors, setFieldErrors] = useState<AudienceRegistrationFieldErrors>({});

  const [flowStatus, setFlowStatus] = useState<PaymentFlowStatus>('idle');
  const [flowError, setFlowError] = useState<string | null>(null);
  const [registrationRecord, setRegistrationRecord] = useState<BackendRegistrationResult | null>(
    null
  );
  const [cachedCashfreeOrder, setCachedCashfreeOrder] =
    useState<BackendCashfreeOrderResult | null>(null);

  const idempotencyKeyRef = useRef<string>(generateIdempotencyKey());
  const scrollBodyRef = useRef<HTMLDivElement | null>(null);
  const wasOpenRef = useRef(false);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (isOpen && !wasOpenRef.current) {
      setStep(1);
      setFormData(createInitialAudienceFormData());
      setFieldErrors({});
      setFlowStatus('idle');
      setFlowError(null);
      setRegistrationRecord(null);
      setCachedCashfreeOrder(null);
      idempotencyKeyRef.current = generateIdempotencyKey();
    }
    wasOpenRef.current = isOpen;
  }, [isOpen]);

  const isBusy =
    flowStatus === 'preparing_registration' ||
    flowStatus === 'creating_order' ||
    flowStatus === 'opening_checkout' ||
    flowStatus === 'processing';
  const isBusyRef = useRef(isBusy);
  isBusyRef.current = isBusy;

  const handleRequestClose = useCallback(() => {
    if (isBusyRef.current) return;
    onCloseRef.current();
  }, []);

  useEffect(() => {
    if (!isOpen) return;
    const prevBodyOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !isBusyRef.current) {
        onCloseRef.current();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = prevBodyOverflow;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [isOpen]);

  useEffect(() => {
    if (scrollBodyRef.current) {
      scrollBodyRef.current.scrollTo({ top: 0, behavior: 'auto' });
    }
  }, [step]);

  const updateField = <K extends keyof AudienceRegistrationFormData>(
    key: K,
    value: AudienceRegistrationFormData[K]
  ) => {
    setFormData((prev) => ({ ...prev, [key]: value }));
    setFieldErrors((prev) => {
      if (!prev[key]) return prev;
      const next = { ...prev };
      delete next[key];
      return next;
    });
    setRegistrationRecord(null);
    setCachedCashfreeOrder(null);
    idempotencyKeyRef.current = generateIdempotencyKey();
  };

  const handleReviewDetails = (event: FormEvent) => {
    event.preventDefault();
    const errors = validateAudienceRegistrationDetails(formData);
    setFieldErrors(errors);
    if (Object.keys(errors).length > 0) return;
    setFlowStatus('idle');
    setFlowError(null);
    setStep(2);
  };

  const handleStartCashfreePayment = async () => {
    if (isBusy) return;

    if (!isBackendConfigured()) {
      setFlowStatus('error');
      setFlowError('Cashfree checkout is currently unavailable. Please try again shortly.');
      return;
    }

    const detailsErrors = validateAudienceRegistrationDetails(formData);
    if (Object.keys(detailsErrors).length > 0) {
      setFieldErrors(detailsErrors);
      setStep(1);
      setFlowStatus('idle');
      return;
    }

    setFlowError(null);

    try {
      let registration = registrationRecord;

      if (!registration) {
        setFlowStatus('preparing_registration');
        registration = await submitAudienceRegistration(formData, idempotencyKeyRef.current);
        setRegistrationRecord(registration);
      }

      let cashfreeOrder = cachedCashfreeOrder;

      if (!cashfreeOrder || cashfreeOrder.registrationId !== registration.registrationId) {
        setFlowStatus('creating_order');
        cashfreeOrder = await createCashfreeOrder({
          registrationId: registration.registrationId,
        });
        setCachedCashfreeOrder(cashfreeOrder);
      }

      setFlowStatus('opening_checkout');
      await openCashfreeCheckout(cashfreeOrder.paymentSessionId, cashfreeOrder.cashfreeMode);
    } catch (err) {
      setFlowStatus('error');
      setFlowError(
        err instanceof RegistrationApiError
          ? err.message
          : err instanceof Error
            ? err.message
            : 'Unable to open Cashfree Checkout right now. Please try again.'
      );
    }
  };

  return (
    <AnimatePresence>
      {isOpen && (
        <motion.div
          ref={scrollBodyRef}
          role="dialog"
          aria-modal="true"
          aria-labelledby="audience-modal-title"
          initial={shouldReduceMotion ? { opacity: 1 } : { opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={shouldReduceMotion ? { opacity: 0 } : { opacity: 0 }}
          transition={shouldReduceMotion ? { duration: 0.01 } : { duration: 0.2 }}
          className="fixed inset-0 z-[60] overflow-y-auto overscroll-contain bg-[#050505]/95 px-3 py-4 sm:p-6"
          onClick={(e) => {
            if (e.target === e.currentTarget) {
              handleRequestClose();
            }
          }}
        >
          <div className="flex min-h-full items-center justify-center">
            <div
              onClick={(e) => e.stopPropagation()}
              className="relative my-auto flex w-full max-w-3xl flex-col border border-[#00E5FF]/40 bg-[#070709] shadow-[0_24px_80px_rgba(0,229,255,0.16)]"
            >
              {/* Header */}
              <div className="flex shrink-0 flex-wrap items-start justify-between gap-4 border-b border-[#EAE7E0]/15 bg-[#070709] px-5 py-4 sm:px-8 sm:py-5">
                <div>
                  <div className="flex flex-wrap items-center gap-2.5">
                    <span className="border border-[#00E5FF]/55 bg-[#051820] px-2.5 py-0.5 font-mono-num text-[10px] font-bold tracking-widest text-[#00E5FF] uppercase">
                      AUDIENCE REGISTRATION · WATCH ONLY
                    </span>
                    <span className="font-mono-num text-xs text-[#C8F36B]">
                      ₹{AUDIENCE_PASS_FEE_INR} FIXED / PERSON
                    </span>
                  </div>
                  <h2
                    id="audience-modal-title"
                    className="mt-2 font-display text-3xl font-black tracking-tight text-[#EAE7E0] uppercase sm:text-4xl"
                  >
                    ALFAAZ — UNFILTERED <span className="text-[#00E5FF]">Audience Pass</span>
                  </h2>
                </div>

                <div className="flex items-center gap-3">
                  {onSwitchToParticipant && step === 1 && flowStatus === 'idle' && (
                    <button
                      type="button"
                      onClick={onSwitchToParticipant}
                      className="cursor-pointer border border-[#FF1744]/50 bg-[#14070B] px-3 py-2 font-mono-num text-[11px] font-semibold tracking-wider text-[#FF8A9E] uppercase transition-colors hover:border-[#FF1744] hover:text-[#EAE7E0]"
                    >
                      Want to Perform? Switch
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={handleRequestClose}
                    disabled={isBusy}
                    aria-label="Close audience registration modal"
                    className="flex h-10 w-10 shrink-0 cursor-pointer items-center justify-center border border-[#EAE7E0]/25 bg-[#050505] text-[#EAE7E0] transition-colors hover:border-[#00E5FF] hover:text-[#00E5FF] disabled:opacity-40"
                  >
                    <X className="h-5 w-5" aria-hidden="true" />
                  </button>
                </div>
              </div>

              {/* Step Indicator */}
              <div className="grid shrink-0 grid-cols-2 gap-2 border-b border-[#EAE7E0]/12 bg-[#060608] px-5 py-3 text-xs sm:px-8">
                <div
                  className={`border px-3 py-2 font-mono-num uppercase ${
                    step === 1
                      ? 'border-[#00E5FF] bg-[#061820] text-[#00E5FF]'
                      : 'border-[#EAE7E0]/15 bg-[#050505] text-[#EAE7E0]/60'
                  }`}
                >
                  01. Attendee Details &amp; Watch-Only Terms
                </div>
                <div
                  className={`border px-3 py-2 font-mono-num uppercase ${
                    step === 2
                      ? 'border-[#00E5FF] bg-[#061820] text-[#00E5FF]'
                      : 'border-[#EAE7E0]/15 bg-[#050505] text-[#EAE7E0]/60'
                  }`}
                >
                  02. Review &amp; Pay via Cashfree · ₹{AUDIENCE_PASS_FEE_INR}
                </div>
              </div>

              {/* Modal Body */}
              <div className="px-5 py-5 sm:px-8 sm:py-6">
                {step === 1 ? (
                  <form onSubmit={handleReviewDetails} noValidate className="space-y-5">
                    {/* Clear Watch-Only Notice */}
                    <div className="flex items-start gap-3 border border-[#00E5FF]/40 bg-[#05141A] p-4">
                      <Eye className="mt-0.5 h-5 w-5 shrink-0 text-[#00E5FF]" aria-hidden="true" />
                      <div className="text-xs leading-relaxed text-[#EAE7E0]/85">
                        <p className="font-mono-num font-bold tracking-wider text-[#00E5FF] uppercase">
                          Watch-Only Entry Notice · ₹{AUDIENCE_PASS_FEE_INR} Per Person
                        </p>
                        <p className="mt-1">{AUDIENCE_PASS_OPTION.watchOnlyNotice}</p>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                      <div>
                        <label
                          htmlFor="aud-full-name"
                          className="block font-mono-num text-[11px] font-semibold tracking-widest text-[#EAE7E0]/75 uppercase"
                        >
                          Attendee Full Name *
                        </label>
                        <input
                          id="aud-full-name"
                          type="text"
                          value={formData.fullName}
                          onChange={(e) => updateField('fullName', e.target.value)}
                          placeholder="e.g. Aarav Sharma"
                          className="mt-1.5 min-h-[44px] w-full border border-[#EAE7E0]/20 bg-[#050505] px-3.5 py-2.5 text-sm text-[#EAE7E0] placeholder:text-[#EAE7E0]/35 focus:border-[#00E5FF] focus:outline-none"
                        />
                        {fieldErrors.fullName && (
                          <p className="mt-1 text-xs text-[#FF6B81]">{fieldErrors.fullName}</p>
                        )}
                      </div>

                      <div>
                        <label
                          htmlFor="aud-email"
                          className="block font-mono-num text-[11px] font-semibold tracking-widest text-[#EAE7E0]/75 uppercase"
                        >
                          Email Address (For Ticket Access) *
                        </label>
                        <input
                          id="aud-email"
                          type="email"
                          value={formData.email}
                          onChange={(e) => updateField('email', e.target.value)}
                          placeholder="you@college.edu"
                          className="mt-1.5 min-h-[44px] w-full border border-[#EAE7E0]/20 bg-[#050505] px-3.5 py-2.5 text-sm text-[#EAE7E0] placeholder:text-[#EAE7E0]/35 focus:border-[#00E5FF] focus:outline-none"
                        />
                        {fieldErrors.email && (
                          <p className="mt-1 text-xs text-[#FF6B81]">{fieldErrors.email}</p>
                        )}
                      </div>

                      <div>
                        <label
                          htmlFor="aud-mobile"
                          className="block font-mono-num text-[11px] font-semibold tracking-widest text-[#EAE7E0]/75 uppercase"
                        >
                          10-Digit Mobile Number *
                        </label>
                        <input
                          id="aud-mobile"
                          type="tel"
                          inputMode="numeric"
                          value={formData.mobileNumber}
                          onChange={(e) => updateField('mobileNumber', e.target.value)}
                          placeholder="9876543210"
                          className="mt-1.5 min-h-[44px] w-full border border-[#EAE7E0]/20 bg-[#050505] px-3.5 py-2.5 font-mono-num text-sm text-[#EAE7E0] placeholder:text-[#EAE7E0]/35 focus:border-[#00E5FF] focus:outline-none"
                        />
                        {fieldErrors.mobileNumber && (
                          <p className="mt-1 text-xs text-[#FF6B81]">{fieldErrors.mobileNumber}</p>
                        )}
                      </div>

                      <div>
                        <label
                          htmlFor="aud-college"
                          className="block font-mono-num text-[11px] font-semibold tracking-widest text-[#EAE7E0]/75 uppercase"
                        >
                          College / Institution *
                        </label>
                        <input
                          id="aud-college"
                          type="text"
                          value={formData.collegeName}
                          onChange={(e) => updateField('collegeName', e.target.value)}
                          placeholder="e.g. Quad AI / RVCE Bengaluru"
                          className="mt-1.5 min-h-[44px] w-full border border-[#EAE7E0]/20 bg-[#050505] px-3.5 py-2.5 text-sm text-[#EAE7E0] placeholder:text-[#EAE7E0]/35 focus:border-[#00E5FF] focus:outline-none"
                        />
                        {fieldErrors.collegeName && (
                          <p className="mt-1 text-xs text-[#FF6B81]">{fieldErrors.collegeName}</p>
                        )}
                      </div>

                      <div className="sm:col-span-2">
                        <label
                          htmlFor="aud-city"
                          className="block font-mono-num text-[11px] font-semibold tracking-widest text-[#EAE7E0]/75 uppercase"
                        >
                          City *
                        </label>
                        <input
                          id="aud-city"
                          type="text"
                          value={formData.city}
                          onChange={(e) => updateField('city', e.target.value)}
                          placeholder="Bengaluru"
                          className="mt-1.5 min-h-[44px] w-full border border-[#EAE7E0]/20 bg-[#050505] px-3.5 py-2.5 text-sm text-[#EAE7E0] placeholder:text-[#EAE7E0]/35 focus:border-[#00E5FF] focus:outline-none"
                        />
                        {fieldErrors.city && (
                          <p className="mt-1 text-xs text-[#FF6B81]">{fieldErrors.city}</p>
                        )}
                      </div>
                    </div>

                    {/* Watch-Only Acknowledgment Checkbox */}
                    <div className="border border-[#EAE7E0]/15 bg-[#050505] p-4">
                      <label className="flex cursor-pointer items-start gap-3">
                        <input
                          type="checkbox"
                          checked={formData.acknowledgedWatchOnly}
                          onChange={(e) => updateField('acknowledgedWatchOnly', e.target.checked)}
                          className="mt-0.5 h-4 w-4 accent-[#00E5FF]"
                        />
                        <span className="text-xs leading-relaxed text-[#EAE7E0]/85">
                          I understand that this <strong className="text-[#00E5FF]">₹59 Audience Pass</strong>{' '}
                          is for <strong>watching the event only</strong> and does not include stage
                          participation or performance rights.
                        </span>
                      </label>
                      {fieldErrors.acknowledgedWatchOnly && (
                        <p className="mt-2 text-xs text-[#FF6B81]">
                          {fieldErrors.acknowledgedWatchOnly}
                        </p>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-4 border-t border-[#EAE7E0]/12 pt-5">
                      <div>
                        <p className="font-mono-num text-[10px] tracking-widest text-[#EAE7E0]/60 uppercase">
                          Fixed Audience Entry Fee
                        </p>
                        <p className="font-display text-3xl font-black text-[#C8F36B] tabular-nums">
                          ₹{AUDIENCE_PASS_FEE_INR}{' '}
                          <span className="font-mono-num text-xs font-medium text-[#EAE7E0]/70">
                            / 1 Person · Watch Only
                          </span>
                        </p>
                      </div>

                      <button
                        type="submit"
                        className="inline-flex min-h-[46px] cursor-pointer items-center gap-2 border border-[#00E5FF] bg-[#00E5FF] px-6 py-3 font-display text-lg font-extrabold tracking-wider text-[#050505] uppercase transition-all hover:bg-[#33ebff] whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#EAE7E0]"
                      >
                        <span>Review &amp; Proceed to Payment</span>
                        <ArrowRight className="h-4 w-4 shrink-0" aria-hidden="true" />
                      </button>
                    </div>
                  </form>
                ) : (
                  <div className="space-y-6">
                    {/* Attendee Summary Card */}
                    <div className="border border-[#00E5FF]/35 bg-[#050E12] p-5">
                      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#EAE7E0]/12 pb-3">
                        <div>
                          <p className="font-mono-num text-[10px] font-bold tracking-widest text-[#00E5FF] uppercase">
                            AUDIENCE PASS · WATCH ONLY · 1 PERSON
                          </p>
                          <h3 className="mt-1 font-display text-2xl font-black text-[#EAE7E0] uppercase">
                            Confirm Attendee Details
                          </h3>
                        </div>
                        {!registrationRecord && (
                          <button
                            type="button"
                            onClick={() => setStep(1)}
                            disabled={isBusy}
                            className="inline-flex cursor-pointer items-center gap-1.5 border border-[#EAE7E0]/25 px-3 py-1.5 text-[11px] font-semibold tracking-wider text-[#EAE7E0]/85 uppercase hover:border-[#00E5FF] hover:text-[#00E5FF] disabled:opacity-40"
                          >
                            <Edit3 className="h-3.5 w-3.5" aria-hidden="true" />
                            Edit Details
                          </button>
                        )}
                      </div>

                      <dl className="mt-4 grid grid-cols-1 gap-4 text-xs sm:grid-cols-2">
                        <div>
                          <dt className="font-mono-num text-[10px] tracking-widest text-[#EAE7E0]/55 uppercase">
                            Attendee Name
                          </dt>
                          <dd className="mt-1 text-sm font-semibold text-[#EAE7E0]">
                            {formData.fullName}
                          </dd>
                        </div>
                        <div>
                          <dt className="font-mono-num text-[10px] tracking-widest text-[#EAE7E0]/55 uppercase">
                            Email Address
                          </dt>
                          <dd className="mt-1 text-sm text-[#EAE7E0]">{formData.email}</dd>
                        </div>
                        <div>
                          <dt className="font-mono-num text-[10px] tracking-widest text-[#EAE7E0]/55 uppercase">
                            Mobile Number
                          </dt>
                          <dd className="mt-1 font-mono-num text-sm text-[#EAE7E0]">
                            {formData.mobileNumber}
                          </dd>
                        </div>
                        <div>
                          <dt className="font-mono-num text-[10px] tracking-widest text-[#EAE7E0]/55 uppercase">
                            College &amp; City
                          </dt>
                          <dd className="mt-1 text-sm text-[#EAE7E0]">
                            {formData.collegeName}, {formData.city}
                          </dd>
                        </div>
                      </dl>

                      <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-[#EAE7E0]/12 pt-4">
                        <div>
                          <p className="font-mono-num text-[10px] tracking-widest text-[#EAE7E0]/60 uppercase">
                            Cashfree Checkout Total
                          </p>
                          <p className="mt-0.5 flex items-center gap-1.5 text-xs text-[#EAE7E0]/75">
                            <Lock className="h-3.5 w-3.5 text-[#00E5FF]" aria-hidden="true" />
                            <span>Instant server verification &amp; QR pass on completion</span>
                          </p>
                        </div>
                        <span className="font-display text-4xl font-black text-[#C8F36B] tabular-nums">
                          ₹{AUDIENCE_PASS_FEE_INR}
                        </span>
                      </div>
                    </div>

                    {isBusy && (
                      <div className="flex items-center gap-3 border border-[#00E5FF]/45 bg-[#05141A] p-4 text-xs text-[#EAE7E0]">
                        <Loader2 className="h-5 w-5 shrink-0 animate-spin text-[#00E5FF]" aria-hidden="true" />
                        <div>
                          <p className="font-mono-num font-bold tracking-wider text-[#00E5FF] uppercase">
                            {flowStatus === 'preparing_registration'
                              ? 'Saving Attendee Registration...'
                              : flowStatus === 'creating_order'
                                ? 'Creating Cashfree Order...'
                                : 'Opening Cashfree Checkout...'}
                          </p>
                          <p className="mt-0.5 text-[#EAE7E0]/75">
                            Please wait while we prepare your secure ₹{AUDIENCE_PASS_FEE_INR} Cashfree payment.
                          </p>
                        </div>
                      </div>
                    )}

                    {flowError && (
                      <div
                        role="alert"
                        className="flex items-start gap-2.5 border border-[#FF1744]/55 bg-[#1B070C] p-3.5 text-xs text-[#FF99AA]"
                      >
                        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[#FF1744]" aria-hidden="true" />
                        <div>
                          <p className="font-mono-num font-bold tracking-wider text-[#FF1744] uppercase">
                            Cashfree Checkout Notice
                          </p>
                          <p className="mt-0.5 text-[#EAE7E0]/85">{flowError}</p>
                        </div>
                      </div>
                    )}

                    <div className="flex flex-col-reverse gap-3 border-t border-[#EAE7E0]/12 pt-4 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
                      {!registrationRecord ? (
                        <button
                          type="button"
                          onClick={() => setStep(1)}
                          disabled={isBusy}
                          className="inline-flex min-h-[44px] cursor-pointer items-center justify-center gap-2 border border-[#EAE7E0]/25 px-4 py-2 text-xs font-semibold tracking-wider text-[#EAE7E0] uppercase hover:border-[#EAE7E0] disabled:opacity-50"
                        >
                          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
                          Back to Details
                        </button>
                      ) : (
                        <span className="inline-flex items-center gap-1.5 text-[11px] text-[#EAE7E0]/65">
                          <ShieldCheck className="h-3.5 w-3.5 text-[#00E5FF]" aria-hidden="true" />
                          Details saved ({registrationRecord.referenceId || registrationRecord.registrationId}) — tap retry without restarting
                        </span>
                      )}

                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void handleStartCashfreePayment()}
                        className="inline-flex min-h-[48px] w-full cursor-pointer items-center justify-center gap-2 border border-[#00E5FF] bg-[#00E5FF] px-6 py-3 font-display text-lg font-extrabold tracking-wider text-[#050505] uppercase transition-all hover:bg-[#33ebff] disabled:cursor-not-allowed disabled:opacity-50 sm:w-auto whitespace-nowrap"
                      >
                        {isBusy ? (
                          <>
                            <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                            <span>Starting Cashfree Checkout...</span>
                          </>
                        ) : flowError ? (
                          <>
                            <RefreshCw className="h-4 w-4" aria-hidden="true" />
                            <span>Retry Pay ₹{AUDIENCE_PASS_FEE_INR} via Cashfree</span>
                          </>
                        ) : (
                          <>
                            <CreditCard className="h-4 w-4" aria-hidden="true" />
                            <span>Proceed to Pay ₹{AUDIENCE_PASS_FEE_INR} via Cashfree</span>
                          </>
                        )}
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

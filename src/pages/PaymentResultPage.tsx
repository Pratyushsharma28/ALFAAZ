import { useCallback, useEffect, useState } from 'react';
import QRCode from 'qrcode';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  CreditCard,
  Loader2,
  QrCode,
  RefreshCw,
  ShieldCheck,
  Ticket,
  XCircle,
} from 'lucide-react';
import { openCashfreeCheckout } from '../services/cashfreeCheckout';
import {
  checkCashfreeStatus,
  createCashfreeOrder,
  RegistrationApiError,
} from '../services/registrationApi';
import type { BackendCashfreeStatusResult } from '../types/registration';

interface PaymentResultPageProps {
  onNavigateHome: () => void;
  onNavigateMyTickets?: () => void;
}

type PageState =
  | { status: 'loading' }
  | { status: 'confirmed'; result: BackendCashfreeStatusResult }
  | { status: 'pending'; result: BackendCashfreeStatusResult }
  | { status: 'failed' | 'cancelled'; result: BackendCashfreeStatusResult }
  | { status: 'error'; message: string };

export default function PaymentResultPage({
  onNavigateHome,
  onNavigateMyTickets,
}: PaymentResultPageProps) {
  const orderId =
    typeof window !== 'undefined'
      ? new URLSearchParams(window.location.search).get('order_id') ?? ''
      : '';

  const [pageState, setPageState] = useState<PageState>({ status: 'loading' });
  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  const [retrying, setRetrying] = useState(false);
  const [retryError, setRetryError] = useState<string | null>(null);

  const verifyPayment = useCallback(async () => {
    if (!/^alfaaz_[0-9a-f]{32}$/i.test(orderId)) {
      setPageState({
        status: 'error',
        message: 'The payment return link is invalid or incomplete.',
      });
      return;
    }

    setPageState({ status: 'loading' });
    setRetryError(null);

    try {
      const result = await checkCashfreeStatus({ orderId });

      if (result.status === 'confirmed') {
        setPageState({ status: 'confirmed', result });
      } else if (result.status === 'failed' || result.status === 'cancelled') {
        setPageState({ status: result.status, result });
      } else {
        setPageState({ status: 'pending', result });
      }
    } catch (error) {
      setPageState({
        status: 'error',
        message:
          error instanceof Error
            ? error.message
            : 'We could not verify your payment right now. Please try again.',
      });
    }
  }, [orderId]);

  useEffect(() => {
    void verifyPayment();
  }, [verifyPayment]);

  const confirmedTicket =
    pageState.status === 'confirmed' ? pageState.result.ticket ?? null : null;

  useEffect(() => {
    if (!confirmedTicket?.qrVerificationUrl) {
      setQrDataUrl('');
      return;
    }

    let cancelled = false;
    QRCode.toDataURL(confirmedTicket.qrVerificationUrl, {
      width: 320,
      margin: 2,
      color: {
        dark: '#050505',
        light: '#FFFFFF',
      },
      errorCorrectionLevel: 'M',
    })
      .then((dataUrl) => {
        if (!cancelled) setQrDataUrl(dataUrl);
      })
      .catch(() => {
        if (!cancelled) setQrDataUrl('');
      });

    return () => {
      cancelled = true;
    };
  }, [confirmedTicket?.qrVerificationUrl]);

  const handleRetryPayment = async (registrationId: string) => {
    if (!registrationId || retrying) return;
    setRetrying(true);
    setRetryError(null);
    try {
      const order = await createCashfreeOrder({ registrationId });
      await openCashfreeCheckout(order.paymentSessionId, order.cashfreeMode);
    } catch (err) {
      setRetryError(
        err instanceof RegistrationApiError
          ? err.message
          : err instanceof Error
            ? err.message
            : 'Unable to launch Cashfree Checkout right now. Please try again.'
      );
    } finally {
      setRetrying(false);
    }
  };

  const isLoading = pageState.status === 'loading';
  const isConfirmed = pageState.status === 'confirmed';

  const activeResult =
    pageState.status === 'confirmed' ||
    pageState.status === 'pending' ||
    pageState.status === 'failed' ||
    pageState.status === 'cancelled'
      ? pageState.result
      : null;
  const canRetry = Boolean(activeResult?.canRetry && activeResult?.registrationId);

  return (
    <main className="underground-surface flex min-h-screen items-center justify-center bg-[#050505] px-5 py-14 text-[#EAE7E0]">
      <section className="w-full max-w-2xl border border-[#EAE7E0]/15 bg-[#0B0B0D] p-6 sm:p-10">
        <p className="mb-5 text-center font-mono-num text-[10px] tracking-[0.35em] text-[#EAE7E0]/45 uppercase">
          ALFAAZ — UNFILTERED · Cashfree Payment Verification
        </p>

        {pageState.status === 'loading' ? (
          <div className="py-6 text-center">
            <Loader2 className="mx-auto mb-5 h-10 w-10 animate-spin text-[#FF1744]" aria-hidden="true" />
            <h1 className="mb-3 font-display text-3xl font-black tracking-tight uppercase">
              Verifying Payment
            </h1>
            <p className="mx-auto max-w-md text-sm leading-7 text-[#EAE7E0]/65">
              Please wait while we confirm your payment securely with Cashfree. Do not close this
              page.
            </p>
          </div>
        ) : pageState.status === 'confirmed' ? (
          <div>
            <div className="text-center">
              <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center border border-[#C8F36B]/55 bg-[#0C1A0E] text-[#C8F36B]">
                <CheckCircle2 className="h-8 w-8" aria-hidden="true" />
              </div>
              <p className="font-mono-num text-xs font-bold tracking-[0.2em] text-[#C8F36B] uppercase">
                {pageState.result.passCategoryLabel || 'CONFIRMED PASS'}
              </p>
              <h1 className="mt-1 font-display text-4xl font-black tracking-tight text-[#EAE7E0] uppercase">
                Payment Confirmed
              </h1>
              <p className="mt-2 text-sm leading-relaxed text-[#EAE7E0]/75">
                {pageState.result.message ||
                  'Your Cashfree payment has been verified and your pass is ready.'}
              </p>
            </div>

            {/* Confirmed Ticket + Live Scannable QR */}
            {pageState.result.ticket && (
              <div
                className={`mt-6 border p-5 sm:p-6 ${
                  pageState.result.registrationType === 'AUDIENCE'
                    ? 'border-[#00E5FF]/55 bg-[#050E13]'
                    : 'border-[#C8F36B]/55 bg-[#071008]'
                }`}
              >
                <div className="flex flex-col gap-5 sm:flex-row sm:items-center sm:justify-between">
                  <div className="min-w-0 flex-1 space-y-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={`inline-flex items-center gap-1.5 border px-2.5 py-1 font-mono-num text-[10px] font-bold tracking-[0.18em] uppercase ${
                          pageState.result.registrationType === 'AUDIENCE'
                            ? 'border-[#00E5FF]/55 bg-[#061820] text-[#00E5FF]'
                            : 'border-[#C8F36B]/55 bg-[#0D1A0E] text-[#C8F36B]'
                        }`}
                      >
                        <Ticket className="h-3.5 w-3.5" aria-hidden="true" />
                        {pageState.result.registrationType === 'AUDIENCE'
                          ? 'AUDIENCE PASS · WATCH ONLY'
                          : `${pageState.result.passCategoryLabel || 'PARTICIPANT PASS'} · CONFIRMED`}
                      </span>
                    </div>

                    <h2 className="font-display text-2xl font-black text-[#EAE7E0] uppercase sm:text-3xl">
                      {pageState.result.participantOrTeamName ||
                        pageState.result.fullName ||
                        'Confirmed Guest'}
                    </h2>

                    <div className="space-y-1 font-mono-num text-xs text-[#EAE7E0]/75">
                      <p>
                        Ticket ID:{' '}
                        <strong
                          className={
                            pageState.result.registrationType === 'AUDIENCE'
                              ? 'text-[#00E5FF]'
                              : 'text-[#C8F36B]'
                          }
                        >
                          {pageState.result.ticket.ticketId}
                        </strong>
                      </p>
                      <p>
                        Registration Code:{' '}
                        <strong className="text-[#EAE7E0]">
                          {pageState.result.registrationCode || pageState.result.registrationId}
                        </strong>
                      </p>
                      {pageState.result.categoriesDisplay && (
                        <p>Scope: {pageState.result.categoriesDisplay}</p>
                      )}
                    </div>
                  </div>

                  <div className="flex shrink-0 flex-col items-center border border-[#EAE7E0]/15 bg-[#050505] p-3.5">
                    {qrDataUrl ? (
                      <img
                        src={qrDataUrl}
                        alt={`Verified QR code for Ticket ${pageState.result.ticket.ticketId}`}
                        className="h-32 w-32 bg-white p-1.5"
                      />
                    ) : (
                      <div className="flex h-32 w-32 items-center justify-center bg-[#0B0B0E] text-[#EAE7E0]/45">
                        <QrCode className="h-10 w-10" aria-hidden="true" />
                      </div>
                    )}
                    <p className="mt-2 font-mono-num text-[10px] font-bold tracking-[0.16em] text-[#C8F36B] uppercase">
                      Scan at Entry Gate
                    </p>
                  </div>
                </div>
              </div>
            )}

            {/* Payment Receipt Details */}
            <dl className="mt-5 grid grid-cols-1 gap-3 border border-[#EAE7E0]/12 bg-[#050505] p-4 text-xs sm:grid-cols-2">
              <div>
                <dt className="font-mono-num text-[10px] text-[#EAE7E0]/45 uppercase">
                  Amount Paid
                </dt>
                <dd className="mt-1 font-display text-2xl font-black text-[#C8F36B]">
                  ₹{pageState.result.amountPaid}
                </dd>
              </div>
              <div>
                <dt className="font-mono-num text-[10px] text-[#EAE7E0]/45 uppercase">
                  Payment Method
                </dt>
                <dd className="mt-1 font-mono-num font-semibold text-[#EAE7E0]">
                  Cashfree {pageState.result.paymentMethod ? `(${pageState.result.paymentMethod})` : ''}
                </dd>
              </div>
              <div>
                <dt className="font-mono-num text-[10px] text-[#EAE7E0]/45 uppercase">Order ID</dt>
                <dd className="mt-1 break-all font-mono-num text-[#EAE7E0]/85">{orderId}</dd>
              </div>
              {pageState.result.paymentId && (
                <div>
                  <dt className="font-mono-num text-[10px] text-[#EAE7E0]/45 uppercase">
                    Cashfree Payment ID
                  </dt>
                  <dd className="mt-1 break-all font-mono-num text-[#EAE7E0]/85">
                    {pageState.result.paymentId}
                  </dd>
                </div>
              )}
            </dl>
          </div>
        ) : pageState.status === 'pending' ? (
          <div className="text-center">
            <div className="mx-auto mb-5 flex h-14 w-14 items-center justify-center border border-amber-400/50 bg-[#171206] text-amber-400">
              <Clock className="h-7 w-7" aria-hidden="true" />
            </div>
            <h1 className="mb-2 font-display text-3xl font-black uppercase text-amber-400">
              {pageState.result.verifiedStatusLabel || 'Payment Processing'}
            </h1>
            <p className="mx-auto mb-5 max-w-md text-sm leading-relaxed text-[#EAE7E0]/75">
              {pageState.result.message ||
                'Cashfree has not confirmed this payment yet. Your registration will be marked paid only after verification.'}
            </p>
            <p className="mb-6 break-all font-mono-num text-xs text-[#EAE7E0]/50">
              Order ID: {orderId}
            </p>
          </div>
        ) : pageState.status === 'failed' || pageState.status === 'cancelled' ? (
          <div className="text-center">
            <div className="mx-auto mb-5 flex h-14 w-14 items-center justify-center border border-[#FF1744]/55 bg-[#19060B] text-[#FF1744]">
              {pageState.status === 'cancelled' ? (
                <AlertTriangle className="h-7 w-7" aria-hidden="true" />
              ) : (
                <XCircle className="h-7 w-7" aria-hidden="true" />
              )}
            </div>
            <h1 className="mb-2 font-display text-3xl font-black text-[#FF1744] uppercase">
              {pageState.result.verifiedStatusLabel ||
                (pageState.status === 'cancelled' ? 'Payment Cancelled' : 'Payment Failed')}
            </h1>
            <p className="mx-auto mb-5 max-w-md text-sm leading-relaxed text-[#EAE7E0]/80">
              {pageState.result.message}
            </p>
            <p className="mb-6 break-all font-mono-num text-xs text-[#EAE7E0]/50">
              Order ID: {orderId}
            </p>
          </div>
        ) : (
          <div className="text-center">
            <div className="mx-auto mb-5 flex h-14 w-14 items-center justify-center border border-[#FF1744]/55 bg-[#19060B] text-[#FF1744]">
              <AlertTriangle className="h-7 w-7" aria-hidden="true" />
            </div>
            <h1 className="mb-3 font-display text-3xl font-black text-[#FF6B6B] uppercase">
              Verification Unavailable
            </h1>
            <p className="mb-6 text-sm leading-relaxed text-[#EAE7E0]/75">
              {pageState.status === 'error'
                ? pageState.message
                : 'We could not verify your payment right now. Please try again.'}
            </p>
          </div>
        )}

        {retryError && (
          <p
            role="alert"
            className="mt-4 border border-[#FF1744]/55 bg-[#19060B] px-4 py-3 text-center text-xs text-[#FF8A9E]"
          >
            {retryError}
          </p>
        )}

        {!isLoading && (
          <div className="mt-6 flex flex-col gap-3">
            {canRetry && activeResult && (
              <button
                type="button"
                disabled={retrying}
                onClick={() => void handleRetryPayment(activeResult.registrationId)}
                className="neon-cta-breathe inline-flex min-h-[46px] w-full cursor-pointer items-center justify-center gap-2 border border-[#FF1744] bg-[#FF1744] px-5 py-3 font-display text-lg font-extrabold tracking-wider text-[#EAE7E0] uppercase transition-colors hover:bg-[#ff2b54] disabled:cursor-not-allowed disabled:opacity-60"
              >
                {retrying ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                    <span>Starting Cashfree Checkout...</span>
                  </>
                ) : (
                  <>
                    <CreditCard className="h-4 w-4" aria-hidden="true" />
                    <span>Retry Cashfree Payment · ₹{activeResult.amountPaid}</span>
                  </>
                )}
              </button>
            )}

            {isConfirmed && onNavigateMyTickets && (
              <button
                type="button"
                onClick={onNavigateMyTickets}
                className="inline-flex min-h-[46px] w-full cursor-pointer items-center justify-center gap-2 border border-[#C8F36B] bg-[#C8F36B] px-5 py-3 font-display text-lg font-extrabold tracking-wider text-[#050505] uppercase transition-colors hover:bg-[#d7f98d]"
              >
                <ShieldCheck className="h-4 w-4" aria-hidden="true" />
                <span>Open My Tickets (Download PDF)</span>
              </button>
            )}

            {(pageState.status === 'pending' ||
              pageState.status === 'failed' ||
              pageState.status === 'cancelled' ||
              pageState.status === 'error') && (
              <button
                type="button"
                onClick={() => void verifyPayment()}
                className="inline-flex min-h-[44px] w-full cursor-pointer items-center justify-center gap-2 border border-[#00E5FF]/55 bg-[#050E12] px-5 py-2.5 font-mono-num text-xs font-semibold tracking-widest text-[#00E5FF] uppercase transition-colors hover:border-[#00E5FF]"
              >
                <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Check Payment Again</span>
              </button>
            )}

            <button
              type="button"
              onClick={onNavigateHome}
              className="w-full cursor-pointer border border-[#EAE7E0]/20 px-5 py-3 font-mono-num text-xs tracking-widest text-[#EAE7E0]/75 uppercase transition-colors hover:border-[#EAE7E0]/55 hover:text-[#EAE7E0]"
            >
              Back to Alfaaz
            </button>
          </div>
        )}
      </section>
    </main>
  );
}

import { useCallback, useEffect, useState } from 'react';
import { checkCashfreeStatus } from '../services/registrationApi';
import type { BackendCashfreeStatusResult } from '../types/registration';

interface PaymentResultPageProps {
  onNavigateHome: () => void;
}

type PageState =
  | { status: 'loading' }
  | { status: 'confirmed'; result: BackendCashfreeStatusResult }
  | { status: 'pending'; result: BackendCashfreeStatusResult }
  | { status: 'error'; message: string };

export default function PaymentResultPage({
  onNavigateHome,
}: PaymentResultPageProps) {
  const orderId =
    typeof window !== 'undefined'
      ? new URLSearchParams(window.location.search).get('order_id') ?? ''
      : '';

  const [pageState, setPageState] = useState<PageState>({ status: 'loading' });

  const verifyPayment = useCallback(async () => {
    if (!/^alfaaz_[0-9a-f]{32}$/i.test(orderId)) {
      setPageState({
        status: 'error',
        message: 'The payment return link is invalid or incomplete.',
      });
      return;
    }

    setPageState({ status: 'loading' });

    try {
      const result = await checkCashfreeStatus({ orderId });

      if (result.status === 'confirmed') {
        setPageState({ status: 'confirmed', result });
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

  const isConfirmed = pageState.status === 'confirmed';
  const isPending = pageState.status === 'pending';
  const isLoading = pageState.status === 'loading';

  return (
    <main className="underground-surface flex min-h-screen items-center justify-center bg-[#050505] px-5 py-16 text-[#EAE7E0]">
      <section className="w-full max-w-xl border border-[#EAE7E0]/15 bg-[#0B0B0B] p-7 text-center sm:p-10">
        <p className="mb-5 font-mono-num text-[10px] tracking-[0.35em] text-[#EAE7E0]/45 uppercase">
          Alfaaz · Payment Verification
        </p>

        {isLoading ? (
          <>
            <div className="mx-auto mb-6 h-10 w-10 animate-spin rounded-full border-2 border-[#EAE7E0]/20 border-t-[#FF1744]" />
            <h1 className="mb-3 text-2xl font-semibold uppercase">
              Verifying Payment
            </h1>
            <p className="text-sm leading-7 text-[#EAE7E0]/60">
              Please wait while we confirm your payment securely with Cashfree.
              Do not close this page.
            </p>
          </>
        ) : isConfirmed ? (
          <>
            <div className="mx-auto mb-6 flex h-14 w-14 items-center justify-center rounded-full border border-emerald-400/50 text-emerald-400">
              <span className="text-3xl">✓</span>
            </div>
            <h1 className="mb-3 text-2xl font-semibold uppercase text-emerald-400">
              Payment Confirmed
            </h1>
            <p className="mb-6 text-sm leading-7 text-[#EAE7E0]/70">
              Your Cashfree payment has been verified successfully. Your
              registration is recorded.
            </p>
            <div className="mb-6 border border-[#EAE7E0]/10 p-4 text-left">
              <p className="mb-2 text-xs text-[#EAE7E0]/45">Order ID</p>
              <p className="break-all font-mono-num text-xs">{orderId}</p>
              <p className="mt-4 mb-2 text-xs text-[#EAE7E0]/45">
                Amount paid
              </p>
              <p className="text-xl font-semibold">
                ₹{pageState.result.amountPaid}
              </p>
              {pageState.result.paymentId && (
                <>
                  <p className="mt-4 mb-2 text-xs text-[#EAE7E0]/45">
                    Cashfree payment reference
                  </p>
                  <p className="break-all font-mono-num text-xs">
                    {pageState.result.paymentId}
                  </p>
                </>
              )}
            </div>
          </>
        ) : isPending ? (
          <>
            <div className="mx-auto mb-6 flex h-14 w-14 items-center justify-center rounded-full border border-amber-400/50 text-amber-400">
              <span className="text-2xl">…</span>
            </div>
            <h1 className="mb-3 text-2xl font-semibold uppercase text-amber-400">
              Payment Processing
            </h1>
            <p className="mb-5 text-sm leading-7 text-[#EAE7E0]/70">
              Cashfree has not confirmed this payment yet. Your registration
              will be marked paid only after verification.
            </p>
            <p className="mb-6 break-all font-mono-num text-xs text-[#EAE7E0]/40">
              Order: {orderId}
            </p>
          </>
        ) : (
          <>
            <h1 className="mb-3 text-2xl font-semibold uppercase text-[#FF6B6B]">
              Verification Unavailable
            </h1>
            <p className="mb-6 text-sm leading-7 text-[#EAE7E0]/70">
              {pageState.message}
            </p>
          </>
        )}

        {(isPending || pageState.status === 'error') && (
          <button
            type="button"
            onClick={() => void verifyPayment()}
            className="mb-3 w-full border border-[#FF1744] px-5 py-3 font-mono-num text-xs tracking-widest text-[#EAE7E0] uppercase transition-colors hover:bg-[#FF1744]/10"
          >
            Check Payment Again
          </button>
        )}

        {!isLoading && (
          <button
            type="button"
            onClick={onNavigateHome}
            className="w-full border border-[#EAE7E0]/20 px-5 py-3 font-mono-num text-xs tracking-widest text-[#EAE7E0]/70 uppercase transition-colors hover:border-[#EAE7E0]/50"
          >
            Back to Alfaaz
          </button>
        )}
      </section>
    </main>
  );
}

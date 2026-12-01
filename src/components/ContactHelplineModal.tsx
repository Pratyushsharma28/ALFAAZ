import { useEffect, useRef } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { Mail, Phone, X } from 'lucide-react';
import { EDITORIAL_EASE } from './MotionPrimitives';

export interface ContactHelplineModalProps {
  isOpen: boolean;
  onClose: () => void;
}

interface HelplineContact {
  id: string;
  label: string;
  badge: string;
  phone: string;
  email: string;
  accent: 'crimson' | 'cyan';
}

const HELPLINE_CONTACTS: HelplineContact[] = [
  {
    id: 'contact-1',
    label: 'Helpline Contact 1',
    badge: '01 · PRIMARY DESK',
    phone: '8866090434',
    email: 'maitrikghetiya@gmail.com',
    accent: 'crimson',
  },
  {
    id: 'contact-2',
    label: 'Helpline Contact 2',
    badge: '02 · SUPPORT DESK',
    phone: '9902814134',
    email: 'pratyush2865@gmail.com',
    accent: 'cyan',
  },
];

export function ContactHelplineModal({ isOpen, onClose }: ContactHelplineModalProps) {
  const shouldReduceMotion = useReducedMotion();
  const closeButtonRef = useRef<HTMLButtonElement | null>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (!isOpen) return;

    previousFocusRef.current = document.activeElement as HTMLElement | null;
    const prevBodyOverflow = document.body.style.overflow;
    const prevHtmlOverflow = document.documentElement.style.overflow;
    document.body.style.overflow = 'hidden';
    document.documentElement.style.overflow = 'hidden';

    const focusTimer = window.setTimeout(() => {
      closeButtonRef.current?.focus();
    }, 20);

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);

    return () => {
      window.clearTimeout(focusTimer);
      document.body.style.overflow = prevBodyOverflow;
      document.documentElement.style.overflow = prevHtmlOverflow;
      window.removeEventListener('keydown', onKeyDown);
      previousFocusRef.current?.focus?.();
    };
  }, [isOpen, onClose]);

  return (
    <AnimatePresence>
      {isOpen && (
        <motion.div
          role="dialog"
          aria-modal="true"
          aria-labelledby="contact-helpline-title"
          initial={shouldReduceMotion ? { opacity: 1 } : { opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={shouldReduceMotion ? { duration: 0.01 } : { duration: 0.22 }}
          className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-[#050505]/92 p-4 backdrop-blur-md sm:p-6"
          onClick={onClose}
        >
          <motion.div
            initial={shouldReduceMotion ? { opacity: 1 } : { opacity: 0, y: 18, scale: 0.975 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={shouldReduceMotion ? { opacity: 0 } : { opacity: 0, y: 12, scale: 0.98 }}
            transition={
              shouldReduceMotion ? { duration: 0.01 } : { duration: 0.28, ease: EDITORIAL_EASE }
            }
            onClick={(e) => e.stopPropagation()}
            className="underground-surface relative w-full max-w-2xl border border-[#FF1744]/40 bg-[#08080A] p-6 shadow-[0_24px_80px_rgba(0,0,0,0.85)] sm:p-8"
          >
            {/* Subtle top neon hairline */}
            <div
              aria-hidden="true"
              className="pointer-events-none absolute top-0 right-0 left-0 h-[2px] bg-gradient-to-r from-[#FF1744] via-[#C8F36B] to-[#00E5FF]"
            />

            {/* Header */}
            <div className="flex items-start justify-between gap-4 border-b border-[#EAE7E0]/15 pb-5">
              <div>
                <p className="font-mono-num text-[11px] font-semibold tracking-widest text-[#00E5FF] uppercase">
                  Support &amp; Event Assistance · ALFAAZ — UNFILTERED
                </p>
                <h2
                  id="contact-helpline-title"
                  className="mt-1.5 font-display text-3xl font-black tracking-tight text-[#EAE7E0] uppercase sm:text-4xl"
                >
                  ALFAAZ HELPLINE
                </h2>
                <p className="mt-1 text-sm text-[#EAE7E0]/75">
                  Need help with passes, stage rules, or payment confirmation? Reach out directly to our helpline desks.
                </p>
              </div>
              <button
                ref={closeButtonRef}
                type="button"
                onClick={onClose}
                aria-label="Close ALFAAZ Helpline modal"
                className="flex h-10 w-10 shrink-0 cursor-pointer items-center justify-center border border-[#EAE7E0]/25 bg-[#050505] text-[#EAE7E0] transition-colors hover:border-[#FF1744] hover:text-[#FF1744] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FF1744]"
              >
                <X className="h-5 w-5" aria-hidden="true" />
              </button>
            </div>

            {/* Two Separate Helpline Contact Cards */}
            <div className="mt-6 grid grid-cols-1 gap-4 sm:grid-cols-2">
              {HELPLINE_CONTACTS.map((contact) => {
                const isCrimson = contact.accent === 'crimson';
                const cardClasses = isCrimson
                  ? 'border-[#FF1744]/45 bg-[#0D0608] hover:border-[#FF1744] hover:shadow-[0_0_24px_rgba(255,23,68,0.16)]'
                  : 'border-[#00E5FF]/45 bg-[#050C10] hover:border-[#00E5FF] hover:shadow-[0_0_24px_rgba(0,229,255,0.16)]';
                const badgeColor = isCrimson ? 'text-[#FF1744]' : 'text-[#00E5FF]';
                const actionHover = isCrimson
                  ? 'hover:border-[#FF1744]/60 hover:text-[#EAE7E0]'
                  : 'hover:border-[#00E5FF]/60 hover:text-[#EAE7E0]';

                return (
                  <div
                    key={contact.id}
                    className={`flex flex-col justify-between border p-5 transition-all duration-200 ${cardClasses}`}
                  >
                    <div>
                      <span
                        className={`font-mono-num text-[11px] font-bold tracking-widest uppercase ${badgeColor}`}
                      >
                        {contact.badge}
                      </span>
                      <h3 className="mt-2 font-display text-2xl font-black tracking-tight text-[#EAE7E0] uppercase">
                        {contact.label}
                      </h3>
                    </div>

                    <div className="mt-4 flex flex-col gap-2.5 border-t border-[#EAE7E0]/12 pt-4">
                      <a
                        href={`tel:${contact.phone}`}
                        className={`group flex min-h-[44px] items-center gap-3 border border-[#EAE7E0]/15 bg-[#050505]/80 px-3.5 py-2.5 text-sm font-medium text-[#EAE7E0]/90 transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FF1744] ${actionHover}`}
                      >
                        <Phone
                          className={`h-4 w-4 shrink-0 transition-transform duration-200 group-hover:scale-110 ${badgeColor}`}
                          aria-hidden="true"
                        />
                        <span className="font-mono-num tracking-wide tabular-nums">
                          {contact.phone}
                        </span>
                      </a>

                      <a
                        href={`mailto:${contact.email}`}
                        className={`group flex min-h-[44px] items-center gap-3 border border-[#EAE7E0]/15 bg-[#050505]/80 px-3.5 py-2.5 text-sm font-medium text-[#EAE7E0]/90 transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#00E5FF] ${actionHover}`}
                      >
                        <Mail
                          className={`h-4 w-4 shrink-0 transition-transform duration-200 group-hover:scale-110 ${badgeColor}`}
                          aria-hidden="true"
                        />
                        <span className="break-all sm:break-words">{contact.email}</span>
                      </a>
                    </div>
                  </div>
                );
              })}
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

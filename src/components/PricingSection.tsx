import { CSSProperties, useLayoutEffect, useRef, useState } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import { ArrowUpRight, Check, Copy } from 'lucide-react';
import {
  EDITORIAL_EASE,
  InteractiveNeonCard,
  RevealBlock,
  SectionDividerLine,
} from './MotionPrimitives';

export type PassTierId = 'individual' | 'couple' | 'group';

interface PassTier {
  id: PassTierId;
  index: string;
  name: string;
  price: string;
  scope: string;
  description: string;
}

const PASS_TIERS: PassTier[] = [
  {
    id: 'individual',
    index: '01',
    name: 'Individual',
    price: '₹99',
    scope: '1 Performer',
    description:
      'Solo performer entry for the entire 4–9 PM evening across Dance, Singing, or Poetry, competing for the ₹10,000 cash prize pool.',
  },
  {
    id: 'couple',
    index: '02',
    name: 'Couple',
    price: '₹149',
    scope: '2 Entries',
    description:
      'Built for duos or two friends attending together, with certificates and curated goodies for registered participants.',
  },
  {
    id: 'group',
    index: '03',
    name: 'Group',
    price: '₹199',
    scope: 'Crew & Squad',
    description:
      'Designed for dance crews, vocal ensembles, and friend squads hitting the stage together at Quad AI, Bengaluru.',
  },
];

interface TicketPassCardProps {
  tier: PassTier;
  idx: number;
  isSelected: boolean;
  shouldReduceMotion: boolean | null;
  onSelect: (id: PassTierId) => void;
  onRegister: (id: PassTierId) => void;
}

function TicketPassCard({
  tier,
  idx,
  isSelected,
  shouldReduceMotion,
  onSelect,
  onRegister,
}: TicketPassCardProps) {
  const dividerRef = useRef<HTMLDivElement | null>(null);
  const [notchY, setNotchY] = useState<number | null>(null);

  const entryTilt = idx === 0 ? -2.2 : idx === 1 ? 1.2 : 2.2;
  const entryOffsetX = idx === 0 ? -8 : idx === 2 ? 8 : 0;

  useLayoutEffect(() => {
    const divider = dividerRef.current;
    if (!divider) return;

    const updateNotchY = () => {
      const nextY = Math.round((divider.offsetTop + divider.offsetHeight / 2 + 1) * 2) / 2;
      setNotchY((prev) => (prev === nextY ? prev : nextY));
    };

    updateNotchY();

    const observer =
      typeof ResizeObserver !== 'undefined' ? new ResizeObserver(updateNotchY) : null;
    if (observer) {
      if (divider.parentElement) {
        observer.observe(divider.parentElement);
      }
      observer.observe(divider);
    }

    let cancelled = false;
    if (typeof document !== 'undefined' && document.fonts?.ready) {
      document.fonts.ready.then(() => {
        if (!cancelled) updateNotchY();
      });
    }

    return () => {
      cancelled = true;
      observer?.disconnect();
    };
  }, []);

  const ticketStyle: CSSProperties = {
    ...(notchY !== null ? ({ '--ticket-notch-y': `${notchY}px` } as CSSProperties) : {}),
    ...(isSelected
      ? { filter: 'drop-shadow(0 0 18px rgba(255, 23, 68, 0.24))' }
      : {}),
  };

  return (
    <motion.div
      initial={
        shouldReduceMotion
          ? false
          : {
              opacity: 0,
              y: 26,
              x: entryOffsetX,
              rotate: entryTilt,
            }
      }
      whileInView={
        shouldReduceMotion
          ? undefined
          : {
              opacity: 1,
              y: 0,
              x: 0,
              rotate: 0,
            }
      }
      viewport={{ once: true, amount: 0.18 }}
      transition={
        shouldReduceMotion
          ? { duration: 0.01 }
          : {
              duration: 0.72,
              delay: idx * 0.12,
              ease: EDITORIAL_EASE,
            }
      }
      style={ticketStyle}
      className="md:col-span-4"
    >
      <InteractiveNeonCard
        accentColor="#FF1744"
        hoverLift={-7}
        hoverScale={1}
        maxTilt={3.5}
        floatAmplitude={0}
        onClick={() => onSelect(tier.id)}
        className={`ticket-pass-card flex h-full cursor-pointer flex-col justify-between border p-7 transition-colors duration-200 ${
          isSelected
            ? 'border-[#FF1744] bg-[#0B0507] shadow-[0_0_28px_rgba(255,23,68,0.24)]'
            : 'border-[#EAE7E0]/20 bg-[#050505] hover:border-[#FF1744]/65'
        }`}
      >
        {/* Subtle inner ticket perforated hairline frame */}
        <div
          aria-hidden="true"
          className={`pointer-events-none absolute inset-[6px] z-0 border border-dashed transition-colors duration-200 ${
            isSelected
              ? 'border-[#FF1744]/30'
              : 'border-[#EAE7E0]/[0.09] group-hover/neoncard:border-[#FF1744]/25'
          }`}
        />

        {/* Refined Diagonal Ticket Surface Light Sweep on Viewport Reveal (works on mobile & desktop) */}
        {!shouldReduceMotion && (
          <motion.div
            aria-hidden="true"
            initial={{ x: '-135%', opacity: 0 }}
            whileInView={{
              x: '145%',
              opacity: [0, 0.52, 0],
            }}
            viewport={{ once: true, amount: 0.25 }}
            transition={{
              duration: 0.92,
              delay: 0.24 + idx * 0.13,
              ease: EDITORIAL_EASE,
            }}
            style={{
              background:
                'linear-gradient(108deg, transparent 20%, rgba(255,23,68,0.16) 44%, rgba(234,231,224,0.16) 50%, rgba(255,23,68,0.12) 56%, transparent 80%)',
            }}
            className="pointer-events-none absolute inset-y-0 left-0 z-20 w-[72%]"
          />
        )}

        {isSelected && (
          <motion.div
            layoutId={shouldReduceMotion ? undefined : 'pass-selected-badge'}
            transition={{ duration: 0.24, ease: EDITORIAL_EASE }}
            aria-hidden="true"
            className="neon-badge-pulse absolute top-0 right-0 z-10 bg-[#FF1744] px-3 py-1 font-mono-num text-[10px] font-bold tracking-widest text-[#EAE7E0] uppercase shadow-[0_0_14px_rgba(255,23,68,0.75)]"
          >
            Selected
          </motion.div>
        )}

        <div className="relative z-10">
          <button
            type="button"
            aria-pressed={isSelected}
            aria-label={`Select ${tier.name} pass (${tier.price})`}
            onClick={(e) => {
              e.stopPropagation();
              onSelect(tier.id);
            }}
            className="w-full cursor-pointer text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FF1744]"
          >
            <div className="flex items-center justify-between text-xs tracking-widest uppercase">
              <span className="font-mono-num text-[#FF1744]">{tier.index}</span>
              <span className="text-[#EAE7E0]/70">{tier.scope}</span>
            </div>

            <div className="mt-5 flex items-baseline justify-between gap-4 border-b border-[#EAE7E0]/15 pb-5">
              <h3 className="font-display text-4xl font-black tracking-tight text-[#EAE7E0] uppercase">
                {tier.name}
              </h3>
              <span className="font-display text-6xl font-black text-[#C8F36B] tabular-nums">
                {tier.price}
              </span>
            </div>
          </button>

          <p className="mt-5 text-sm leading-relaxed text-[#EAE7E0]/80">{tier.description}</p>
        </div>

        {/* Die-Cut Semicircular Ticket Cutouts & Perforated Tear Divider */}
        <div
          ref={dividerRef}
          className="relative z-10 my-5 flex h-4 items-center"
          aria-hidden="true"
        >
          <span
            className={`pointer-events-none absolute top-1/2 -left-[40px] h-[22px] w-[22px] -translate-y-1/2 rounded-full border transition-colors duration-200 ${
              isSelected
                ? 'border-[#FF1744]'
                : 'border-[#EAE7E0]/20 group-hover/neoncard:border-[#FF1744]/65'
            }`}
          />
          <div
            className={`ticket-notch-glow ticket-perf-line -mx-[18px] h-[1.5px] flex-1 transition-colors duration-200 ${
              isSelected
                ? 'text-[#FF1744]/65'
                : 'text-[#EAE7E0]/28 group-hover/neoncard:text-[#FF1744]/55'
            }`}
          />
          <span
            className={`pointer-events-none absolute top-1/2 -right-[40px] h-[22px] w-[22px] -translate-y-1/2 rounded-full border transition-colors duration-200 ${
              isSelected
                ? 'border-[#FF1744]'
                : 'border-[#EAE7E0]/20 group-hover/neoncard:border-[#FF1744]/65'
            }`}
          />
        </div>

        <motion.button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onSelect(tier.id);
            onRegister(tier.id);
          }}
          whileHover={shouldReduceMotion ? undefined : { scale: 1.03, y: -1 }}
          whileTap={shouldReduceMotion ? undefined : { scale: 0.96 }}
          transition={{ duration: 0.16, ease: EDITORIAL_EASE }}
          className={`group relative z-10 inline-flex min-h-[44px] w-full cursor-pointer items-center justify-center gap-2 px-5 py-3 font-display text-lg font-extrabold tracking-wider uppercase transition-all duration-200 whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#EAE7E0] ${
            isSelected
              ? 'neon-cta-breathe border border-[#FF1744] bg-[#FF1744] text-[#EAE7E0] hover:bg-[#ff2b54] hover:shadow-[0_0_32px_rgba(255,23,68,0.78)]'
              : 'border border-[#EAE7E0]/25 text-[#EAE7E0] hover:border-[#FF1744] hover:text-[#FF1744] hover:shadow-[0_0_18px_rgba(255,23,68,0.28)]'
          }`}
        >
          <span>Register Now · {tier.price}</span>
          <ArrowUpRight
            className="h-4 w-4 transition-transform duration-200 group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:rotate-12"
            aria-hidden="true"
          />
        </motion.button>
      </InteractiveNeonCard>
    </motion.div>
  );
}

interface PricingSectionProps {
  onOpenRegistration: (options?: { passTier?: PassTierId }) => void;
  onOpenAudienceRegistration: () => void;
}

export function PricingSection({
  onOpenRegistration,
  onOpenAudienceRegistration,
}: PricingSectionProps) {
  const [selectedTier, setSelectedTier] = useState<PassTierId>('individual');
  const [copiedSummary, setCopiedSummary] = useState(false);
  const shouldReduceMotion = useReducedMotion();

  const activeTier = PASS_TIERS.find((t) => t.id === selectedTier) ?? PASS_TIERS[0];

  const handleCopySummary = async () => {
    const text = `ALFAAZ — UNFILTERED | 18 Dec 2026 | Quad AI, Bengaluru | Pass: ${activeTier.name} (${activeTier.price})`;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
      } else {
        throw new Error('Clipboard API unavailable');
      }
      setCopiedSummary(true);
      window.setTimeout(() => setCopiedSummary(false), 2400);
    } catch {
      try {
        const textarea = document.createElement('textarea');
        textarea.value = text;
        textarea.setAttribute('readonly', '');
        textarea.className = 'fixed -left-[9999px] opacity-0';
        document.body.appendChild(textarea);
        textarea.select();
        const ok = document.execCommand('copy');
        document.body.removeChild(textarea);
        setCopiedSummary(ok);
        if (ok) {
          window.setTimeout(() => setCopiedSummary(false), 2400);
        }
      } catch {
        setCopiedSummary(false);
      }
    }
  };

  return (
    <section
      id="passes"
      className="underground-surface relative scroll-mt-20 overflow-hidden border-b border-[#EAE7E0]/15 py-20 lg:py-28"
    >
      {/* Floating Neon Ambient Blobs */}
      <motion.div
        aria-hidden="true"
        animate={
          shouldReduceMotion
            ? undefined
            : { x: [0, 26, 0], y: [0, -18, 0], scale: [1, 1.12, 1], opacity: [0.06, 0.14, 0.06] }
        }
        transition={
          shouldReduceMotion
            ? undefined
            : { duration: 13, repeat: Infinity, ease: 'easeInOut' }
        }
        className="pointer-events-none absolute top-20 -left-16 hidden h-80 w-80 rounded-full bg-[#FF1744]/14 blur-3xl md:block"
      />
      <motion.div
        aria-hidden="true"
        animate={
          shouldReduceMotion
            ? undefined
            : { x: [0, -20, 0], y: [0, 22, 0], scale: [1, 1.1, 1], opacity: [0.04, 0.1, 0.04] }
        }
        transition={
          shouldReduceMotion
            ? undefined
            : { duration: 15, repeat: Infinity, ease: 'easeInOut', delay: 1.5 }
        }
        className="pointer-events-none absolute right-0 bottom-16 hidden h-72 w-72 rounded-full bg-[#C8F36B]/10 blur-3xl md:block"
      />

      <div className="relative mx-auto max-w-[1440px] px-6 lg:px-10">
        <RevealBlock className="flex flex-col justify-between gap-6 pb-8 md:flex-row md:items-end">
          <div>
            <p className="font-mono-num text-xs font-medium tracking-widest text-[#C8F36B] uppercase">
              03. Two Ways To Join
            </p>
            <h2 className="mt-3 font-display text-[clamp(3.25rem,6.5vw,5.75rem)] leading-[0.86] font-black tracking-tight text-[#EAE7E0] uppercase">
              Entry <span className="neon-text-crimson text-[#FF1744]">Passes</span>.
            </h2>
          </div>

          <p className="max-w-md text-sm leading-relaxed text-[#EAE7E0]/75">
            Choose <strong className="text-[#EAE7E0]">Participant Registration</strong> to perform
            on stage (₹99 / ₹149 / ₹199), or <strong className="text-[#00E5FF]">Audience Registration</strong>{' '}
            (₹59 fixed) to attend and watch the show. Certificates &amp; goodies are awarded to winners only.
          </p>
        </RevealBlock>
        <SectionDividerLine />

        {/* Subsection A: Participant Registration */}
        <div className="mt-10 flex flex-wrap items-center justify-between gap-3">
          <p className="font-mono-num text-xs font-bold tracking-widest text-[#FF1744] uppercase">
            A · Participant Passes (Stage Performers · Dance, Singing &amp; Poetry)
          </p>
          <span className="font-mono-num text-xs text-[#EAE7E0]/60 uppercase">
            Includes stage performance slot + prize pool eligibility
          </span>
        </div>

        {/* Asymmetric Stepped Entry Pass Ticket Cards */}
        <div className="mt-5 grid grid-cols-1 items-stretch gap-6 md:grid-cols-12">
          {PASS_TIERS.map((tier, idx) => (
            <TicketPassCard
              key={tier.id}
              tier={tier}
              idx={idx}
              isSelected={tier.id === selectedTier}
              shouldReduceMotion={shouldReduceMotion}
              onSelect={setSelectedTier}
              onRegister={(id) => onOpenRegistration({ passTier: id })}
            />
          ))}
        </div>

        {/* Dark Crimson-Accent Integrated Participant Registration Panel */}
        <RevealBlock delay={0.08} className="mt-6">
          <InteractiveNeonCard
            accentColor="#FF1744"
            hoverLift={-6}
            hoverScale={1.01}
            maxTilt={2.5}
            className="flex flex-col justify-between gap-6 border border-[#FF1744]/45 bg-[#090507] p-6 shadow-[0_0_28px_rgba(255,23,68,0.14)] sm:p-7 lg:flex-row lg:items-center"
          >
            <div className="relative z-10">
              <p className="font-mono-num text-xs font-semibold tracking-widest text-[#FF1744] uppercase">
                Participant Registration · Stage Access
              </p>
              <h3 className="mt-1 font-display text-3xl font-black tracking-tight text-[#EAE7E0] uppercase sm:text-4xl">
                {activeTier.name} Performer Pass —{' '}
                <span className="text-[#C8F36B] tabular-nums">{activeTier.price}</span>
              </h3>
              <p className="mt-2 max-w-2xl text-sm leading-relaxed text-[#EAE7E0]/75">
                Register your solo act, duo, or crew and complete payment securely via Cashfree Checkout.
              </p>
            </div>

            <div className="relative z-10 flex flex-wrap items-center gap-3 shrink-0">
              <motion.button
                type="button"
                onClick={handleCopySummary}
                whileHover={shouldReduceMotion ? undefined : { scale: 1.03, y: -1 }}
                whileTap={shouldReduceMotion ? undefined : { scale: 0.96 }}
                transition={{ duration: 0.16, ease: EDITORIAL_EASE }}
                className="group inline-flex min-h-[44px] cursor-pointer items-center gap-2 border border-[#EAE7E0]/25 bg-[#050505] px-4 py-2.5 text-xs font-semibold tracking-wider text-[#EAE7E0] uppercase transition-all duration-200 hover:border-[#C8F36B] hover:text-[#C8F36B] whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#C8F36B]"
              >
                {copiedSummary ? (
                  <>
                    <Check
                      className="h-4 w-4 text-[#C8F36B] transition-transform duration-200 group-hover:scale-110"
                      aria-hidden="true"
                    />
                    Pass Info Copied
                  </>
                ) : (
                  <>
                    <Copy
                      className="h-4 w-4 text-[#C8F36B] transition-transform duration-200 group-hover:scale-110 group-hover:-rotate-6"
                      aria-hidden="true"
                    />
                    Copy Pass Summary
                  </>
                )}
              </motion.button>

              <motion.button
                type="button"
                onClick={() => onOpenRegistration({ passTier: activeTier.id })}
                whileHover={shouldReduceMotion ? undefined : { scale: 1.04, y: -2 }}
                whileTap={shouldReduceMotion ? undefined : { scale: 0.96 }}
                transition={{ duration: 0.18, ease: EDITORIAL_EASE }}
                className="neon-cta-breathe group inline-flex min-h-[44px] cursor-pointer items-center gap-2 border border-[#FF1744] bg-[#FF1744] px-6 py-3 font-display text-lg font-extrabold tracking-wider text-[#EAE7E0] uppercase transition-all duration-200 hover:bg-[#ff2b54] hover:shadow-[0_0_34px_rgba(255,23,68,0.8)] whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#EAE7E0]"
              >
                <span>Register as Participant</span>
                <ArrowUpRight
                  className="h-5 w-5 transition-transform duration-200 group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:rotate-12"
                  aria-hidden="true"
                />
              </motion.button>
            </div>
          </InteractiveNeonCard>
        </RevealBlock>

        {/* Subsection B: Dedicated Audience Registration (Watch Only · ₹59 Fixed) */}
        <div className="mt-12 flex flex-wrap items-center justify-between gap-3">
          <p className="font-mono-num text-xs font-bold tracking-widest text-[#00E5FF] uppercase">
            B · Audience Pass (Watch Only · Fixed ₹59 Per Person)
          </p>
          <span className="font-mono-num text-xs text-[#EAE7E0]/60 uppercase">
            Does not include stage participation or performance rights
          </span>
        </div>

        <RevealBlock delay={0.12} className="mt-5">
          <InteractiveNeonCard
            accentColor="#00E5FF"
            hoverLift={-6}
            hoverScale={1.01}
            maxTilt={2.5}
            className="flex flex-col justify-between gap-6 border border-[#00E5FF]/55 bg-[#050C10] p-6 shadow-[0_0_30px_rgba(0,229,255,0.14)] sm:p-8 lg:flex-row lg:items-center"
          >
            <div className="relative z-10 max-w-2xl">
              <div className="flex flex-wrap items-center gap-3">
                <span className="border border-[#00E5FF]/55 bg-[#041820] px-2.5 py-0.5 font-mono-num text-[11px] font-bold tracking-widest text-[#00E5FF] uppercase">
                  AUDIENCE REGISTRATION
                </span>
                <span className="font-mono-num text-xs text-[#EAE7E0]/75 uppercase">
                  1 Person · Watch Only · Quad AI Auditorium
                </span>
              </div>

              <h3 className="mt-3 font-display text-4xl font-black tracking-tight text-[#EAE7E0] uppercase sm:text-5xl">
                Audience Pass —{' '}
                <span className="text-[#00E5FF] tabular-nums">₹59</span>
              </h3>

              <p className="mt-2.5 text-sm leading-relaxed text-[#EAE7E0]/80">
                Coming just to vibe, cheer, and witness the live performances? Grab an Audience Pass
                for ₹59 fixed per person. Audience registration grants full evening auditorium entry
                (4:00 PM – 9:00 PM) and does <strong>not</strong> include stage performance or competition rights.
              </p>
            </div>

            <div className="relative z-10 flex flex-col items-start gap-3 shrink-0 lg:items-end">
              <div className="font-mono-num text-xs text-[#EAE7E0]/70 uppercase">
                Fixed Fee: <span className="font-bold text-[#C8F36B]">₹59 / Person</span>
              </div>
              <motion.button
                type="button"
                onClick={onOpenAudienceRegistration}
                whileHover={shouldReduceMotion ? undefined : { scale: 1.04, y: -2 }}
                whileTap={shouldReduceMotion ? undefined : { scale: 0.96 }}
                transition={{ duration: 0.18, ease: EDITORIAL_EASE }}
                className="group inline-flex min-h-[48px] cursor-pointer items-center gap-2 border border-[#00E5FF] bg-[#00E5FF] px-7 py-3 font-display text-xl font-extrabold tracking-wider text-[#050505] uppercase transition-all duration-200 hover:bg-[#33ebff] hover:shadow-[0_0_28px_rgba(0,229,255,0.6)] whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#EAE7E0]"
              >
                <span>Register as Audience · ₹59</span>
                <ArrowUpRight
                  className="h-5 w-5 transition-transform duration-200 group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:rotate-12"
                  aria-hidden="true"
                />
              </motion.button>
            </div>
          </InteractiveNeonCard>
        </RevealBlock>
      </div>
    </section>
  );
}

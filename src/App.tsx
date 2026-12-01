import { lazy, Suspense, useEffect, useState } from 'react';
import { motion, MotionConfig, useReducedMotion } from 'motion/react';
import { DEFAULT_STORAGE_KEY, IntroPopup } from './components/IntroPopup';
import { Navbar } from './components/Navbar';
import { HeroSection } from './components/HeroSection';
import { CountdownSection } from './components/CountdownSection';
import { AboutSection } from './components/AboutSection';
import { CategoriesSection } from './components/CategoriesSection';
import { PricingSection } from './components/PricingSection';
import { PrizePoolSection } from './components/PrizePoolSection';
import { EventDetailsSection } from './components/EventDetailsSection';
import { FaqSection } from './components/FaqSection';
import { Footer } from './components/Footer';
import { EDITORIAL_EASE } from './components/MotionPrimitives';
import { RegistrationModal } from './components/RegistrationModal';
import { AudienceRegistrationModal } from './components/AudienceRegistrationModal';
import { RegistrationChooserModal } from './components/RegistrationChooserModal';
import { ContactHelplineModal } from './components/ContactHelplineModal';
import { EntryPassTierId, ParticipationCategory } from './types/registration';

const AdminPortal = lazy(() => import('./components/admin/AdminPortal'));
const ParticipantPortal = lazy(() => import('./components/participant/ParticipantPortal'));
const TicketVerificationPage = lazy(() => import('./components/participant/TicketVerificationPage'));
const StaffCheckinPortal = lazy(() => import('./components/staff/StaffCheckinPortal'));
const PaymentResultPage = lazy(() => import('./pages/PaymentResultPage'));

function isAdminPath(pathname: string): boolean {
  const normalized = pathname.replace(/\/+$/, '') || '/';
  return normalized === '/admin' || normalized.startsWith('/admin/');
}

function isStaffCheckinPath(pathname: string): boolean {
  const normalized = pathname.replace(/\/+$/, '') || '/';
  return normalized === '/staff-checkin' || normalized.startsWith('/staff-checkin/');
}

function isVerifyTicketPath(pathname: string): boolean {
  const normalized = pathname.replace(/\/+$/, '') || '/';
  return (
    normalized === '/verify-ticket' ||
    normalized.startsWith('/verify-ticket/') ||
    normalized === '/verify' ||
    normalized.startsWith('/verify/')
  );
}

function isMyTicketsPath(pathname: string): boolean {
  const normalized = pathname.replace(/\/+$/, '') || '/';
  return (
    normalized === '/my-tickets' ||
    normalized.startsWith('/my-tickets/') ||
    normalized === '/my-registrations' ||
    normalized.startsWith('/my-registrations/')
  );
}

function isPaymentResultPath(pathname: string): boolean {
  const normalized = pathname.replace(/\/+$/, '') || '/';
  return normalized === '/payment-result';
}

function getInitialIntroOpen(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.sessionStorage.getItem(DEFAULT_STORAGE_KEY) !== 'true';
  } catch {
    return true;
  }
}

export default function App() {
  const [pathname, setPathname] = useState<string>(() =>
    typeof window !== 'undefined' ? window.location.pathname : '/'
  );
  const [isIntroOpen, setIsIntroOpen] = useState<boolean>(getInitialIntroOpen);
  const [chooserOpen, setChooserOpen] = useState<boolean>(false);
  const [registrationOpen, setRegistrationOpen] = useState<boolean>(false);
  const [audienceModalOpen, setAudienceModalOpen] = useState<boolean>(false);
  const [contactModalOpen, setContactModalOpen] = useState<boolean>(false);
  const [regPreset, setRegPreset] = useState<{
    passTier: EntryPassTierId;
    category?: ParticipationCategory;
  }>({ passTier: 'individual' });
  const shouldReduceMotion = useReducedMotion();

  useEffect(() => {
    const onPopState = () => {
      setPathname(window.location.pathname);
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  const navigateTo = (nextPath: string) => {
    if (typeof window !== 'undefined') {
      if (window.location.pathname !== nextPath || window.location.search) {
        window.history.pushState({}, '', nextPath);
      }
      setPathname(nextPath.split('?')[0] || '/');
      window.scrollTo({ top: 0, behavior: shouldReduceMotion ? 'auto' : 'smooth' });
    } else {
      setPathname(nextPath);
    }
  };

  if (isPaymentResultPath(pathname)) {
    return (
      <MotionConfig reducedMotion="user">
        <Suspense
          fallback={
            <div className="underground-surface flex min-h-screen items-center justify-center bg-[#050505] text-[#EAE7E0]">
              <p className="font-mono-num text-xs tracking-widest text-[#EAE7E0]/75 uppercase">
                Loading Payment Verification...
              </p>
            </div>
          }
        >
          <PaymentResultPage
            onNavigateHome={() => navigateTo('/')}
            onNavigateMyTickets={() => navigateTo('/my-tickets')}
          />
        </Suspense>
      </MotionConfig>
    );
  }

  if (isAdminPath(pathname)) {
    return (
      <MotionConfig reducedMotion="user">
        <Suspense
          fallback={
            <div className="underground-surface flex min-h-screen items-center justify-center bg-[#050505] text-[#EAE7E0]">
              <p className="font-mono-num text-xs tracking-widest text-[#EAE7E0]/75 uppercase">
                Loading Admin Portal...
              </p>
            </div>
          }
        >
          <AdminPortal />
        </Suspense>
      </MotionConfig>
    );
  }

  if (isStaffCheckinPath(pathname)) {
    return (
      <MotionConfig reducedMotion="user">
        <Suspense
          fallback={
            <div className="underground-surface flex min-h-screen items-center justify-center bg-[#050505] text-[#EAE7E0]">
              <p className="font-mono-num text-xs tracking-widest text-[#EAE7E0]/75 uppercase">
                Loading Staff Check-In...
              </p>
            </div>
          }
        >
          <StaffCheckinPortal />
        </Suspense>
      </MotionConfig>
    );
  }

  if (isVerifyTicketPath(pathname)) {
    return (
      <MotionConfig reducedMotion="user">
        <Suspense
          fallback={
            <div className="underground-surface flex min-h-screen items-center justify-center bg-[#050505] text-[#EAE7E0]">
              <p className="font-mono-num text-xs tracking-widest text-[#EAE7E0]/75 uppercase">
                Loading Ticket Verification...
              </p>
            </div>
          }
        >
          <TicketVerificationPage
            onNavigateHome={() => navigateTo('/')}
            onNavigateMyTickets={() => navigateTo('/my-tickets')}
          />
        </Suspense>
      </MotionConfig>
    );
  }

  if (isMyTicketsPath(pathname)) {
    return (
      <MotionConfig reducedMotion="user">
        <Suspense
          fallback={
            <div className="underground-surface flex min-h-screen items-center justify-center bg-[#050505] text-[#EAE7E0]">
              <p className="font-mono-num text-xs tracking-widest text-[#EAE7E0]/75 uppercase">
                Loading Participant Portal...
              </p>
            </div>
          }
        >
          <ParticipantPortal
            onNavigateHome={() => navigateTo('/')}
            onOpenRegistration={() => {
              navigateTo('/');
              setChooserOpen(true);
            }}
          />
        </Suspense>
      </MotionConfig>
    );
  }

  const openRegistration = (options?: {
    passTier?: EntryPassTierId;
    category?: ParticipationCategory;
  }) => {
    setChooserOpen(false);
    setAudienceModalOpen(false);
    setRegPreset({
      passTier: options?.passTier ?? 'individual',
      category: options?.category,
    });
    setRegistrationOpen(true);
  };

  const openAudienceRegistration = () => {
    setChooserOpen(false);
    setRegistrationOpen(false);
    setAudienceModalOpen(true);
  };

  const openRegistrationChooser = () => {
    setRegistrationOpen(false);
    setAudienceModalOpen(false);
    setChooserOpen(true);
  };

  return (
    <MotionConfig reducedMotion="user">
      <div className="relative min-h-screen overflow-x-clip bg-[#050505] text-[#EAE7E0]">
        {/* Subtle film grain texture across the editorial canvas */}
        <div
          aria-hidden="true"
          className="grain-overlay pointer-events-none fixed inset-0 z-40 opacity-[0.04]"
        />

        {/* Opening Official Poster Experience */}
        <IntroPopup isOpen={isIntroOpen} onClose={() => setIsIntroOpen(false)} />

        {/* Two-Option Registration Chooser (Participant vs Audience) */}
        <RegistrationChooserModal
          isOpen={chooserOpen}
          onClose={() => setChooserOpen(false)}
          onChooseParticipant={() => openRegistration({ passTier: 'individual' })}
          onChooseAudience={openAudienceRegistration}
        />

        {/* Participant Multi-Step Registration + Payment Proof Experience */}
        <RegistrationModal
          isOpen={registrationOpen}
          initialPassTier={regPreset.passTier}
          initialCategory={regPreset.category}
          onClose={() => setRegistrationOpen(false)}
        />

        {/* Dedicated Audience (Watch-Only · ₹59) Registration Experience */}
        <AudienceRegistrationModal
          isOpen={audienceModalOpen}
          onClose={() => setAudienceModalOpen(false)}
          onSwitchToParticipant={() => openRegistration({ passTier: 'individual' })}
        />

        {/* ALFAAZ Helpline Contact Modal */}
        <ContactHelplineModal
          isOpen={contactModalOpen}
          onClose={() => setContactModalOpen(false)}
        />

        {/* Main Website Shell — smoothly revealed when IntroPopup closes */}
        <motion.div
          initial={false}
          animate={{
            opacity: isIntroOpen ? 0.18 : 1,
            scale: isIntroOpen && !shouldReduceMotion ? 0.985 : 1,
          }}
          transition={
            shouldReduceMotion
              ? { duration: 0.01 }
              : { duration: 0.55, ease: EDITORIAL_EASE }
          }
          aria-hidden={
            isIntroOpen || chooserOpen || registrationOpen || audienceModalOpen || contactModalOpen
          }
          className="relative flex min-h-screen flex-col"
        >
          <a
            href="#main-content"
            className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-50 focus:border focus:border-[#FF1744] focus:bg-[#050505] focus:px-4 focus:py-2 focus:font-mono-num focus:text-xs focus:font-semibold focus:tracking-widest focus:text-[#EAE7E0] focus:uppercase"
          >
            Skip to main content
          </a>
          <Navbar
            onOpenRegistration={openRegistrationChooser}
            onOpenMyTickets={() => navigateTo('/my-tickets')}
            onOpenContact={() => setContactModalOpen(true)}
          />

          <main id="main-content" tabIndex={-1} className="flex-1 outline-none">
            <HeroSection
              onOpenPoster={() => setIsIntroOpen(true)}
              onOpenRegistration={openRegistrationChooser}
              onOpenAudienceRegistration={openAudienceRegistration}
            />
            <CountdownSection />
            <AboutSection />
            <CategoriesSection onOpenRegistration={openRegistration} />
            <PricingSection
              onOpenRegistration={openRegistration}
              onOpenAudienceRegistration={openAudienceRegistration}
            />
            <PrizePoolSection />
            <EventDetailsSection />
            <FaqSection />
          </main>

          <Footer
            onOpenPoster={() => setIsIntroOpen(true)}
            onOpenMyTickets={() => navigateTo('/my-tickets')}
          />
        </motion.div>
      </div>
    </MotionConfig>
  );
}

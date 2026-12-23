import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { UserProfile, GalleryPhoto, Mission } from './types';
import { useSiteContent, SignupResult } from './useSiteContent';
import { useHeroScroll } from './useHeroScroll';
import { ACCOUNT_EMAILS_ENABLED } from './config';

import Header from './components/Header';
import TitrationHeader from './components/TitrationHeader';
import Footer from './components/Footer';
import Hero from './components/Hero';
import UpcomingMissions from './components/UpcomingMissions';
import VirtualLab from './components/VirtualLab';
import PhotoGallery from './components/PhotoGallery';
import AboutUs from './components/AboutUs';
import LabLogAnnouncements from './components/LabLogAnnouncements';
import Dashboard from './components/Dashboard';
import CuratedResources from './components/CuratedResources';
import TitrationLab from './components/TitrationLab';
import GravitySlingshotPage from './components/GravitySlingshotPage';
import MolarCruciblePage from './components/MolarCruciblePage';
import CircuitLoopPage from './components/CircuitLoopPage';
import InteractivesPage from './components/InteractivesPage';
import JoinPage from './components/JoinPage';
import AdminHub from './components/AdminHub';
import ConfirmEmailModal from './components/ConfirmEmailModal';
import LoginModal from './components/LoginModal';
import ResetPasswordModal from './components/ResetPasswordModal';
import SignupModal from './components/SignupModal';
import EcologyGame from './components/EcologyGame';

import HomeAnnouncements from './components/HomeAnnouncements';

import { Trophy, Star, MailCheck, Mail, X, Loader2 } from 'lucide-react';

// three.js and the museum's own code are only fetched when someone opens /museum
const MuseumPage = React.lazy(() => import('./components/museum/MuseumPage'));

// Every main-nav tab gets a real URL, so reloading or sharing a link doesn't
// dump the visitor back on the homepage. /titration, /join and /admin are
// NOT here — those are separate full-screen pages gated by their own
// isXPage flags below, not by currentTab.
const TAB_PATHS: Record<string, string> = {
  home: '/',
  missions: '/events',
  interactives: '/interactives',
  logs: '/announcements',
  resources: '/resources',
  gallery: '/gallery',
  lab: '/games',
  about: '/about',
  dashboard: '/dashboard'
};

const PATH_TABS: Record<string, string> = Object.fromEntries(
  Object.entries(TAB_PATHS).flatMap(([tab, path]) => [
    [path, tab],
    [path === '/' ? '/' : `${path}/`, tab]
  ])
);

export default function App() {
  const [pathname, setPathname] = useState<string>(() => window.location.pathname);
  const [currentTab, setCurrentTab] = useState<string>(() => PATH_TABS[window.location.pathname] || 'home');
  const [showLoginModal, setShowLoginModal] = useState<boolean>(false);
  const [showLevelUpAlert, setShowLevelUpAlert] = useState<boolean>(false);
  const [signupMission, setSignupMission] = useState<Mission | null>(null);
  const [signupNotice, setSignupNotice] = useState<{ mission: Mission; result: SignupResult; action: 'signup' | 'cancel'; studentName: string } | null>(null);

  // The newsletter confirmation email's button lands here with ?confirmed=1.
  // Without this the click just loads the homepage and looks like nothing
  // happened. The query string is stripped afterwards so a refresh or a shared
  // link doesn't show the banner again.
  const [showConfirmedBanner, setShowConfirmedBanner] = useState<boolean>(false);

  // Shown immediately when someone registers an account or signs up for the newsletter.
  const [showConfirmEmailModal, setShowConfirmEmailModal] = useState<boolean>(false);

  // Set only when the URL is an emailed `?verify=`/`?reset=` link — neither
  // ever appears from normal browsing, so these change nothing about the
  // pages a visitor sees otherwise.
  const [emailVerifiedBanner, setEmailVerifiedBanner] = useState<'success' | 'error' | null>(null);
  const [resetToken, setResetToken] = useState<string | null>(null);

  // Permanent once dismissed — a member who closes this shouldn't see it
  // again next visit, only if they explicitly opt in (which also hides it,
  // since the banner's own condition below requires `!newsletterSubscribed`).
  const [newsletterBannerDismissed, setNewsletterBannerDismissed] = useState<boolean>(() => {
    try { return localStorage.getItem('tr_sc_newsletter_banner_dismissed') === '1'; } catch { return false; }
  });
  const [subscribingFromBanner, setSubscribingFromBanner] = useState<boolean>(false);
  const [newsletterBannerError, setNewsletterBannerError] = useState<string | null>(null);

  // Same permanent-once-dismissed treatment as the newsletter banner above.
  const [verifyBannerDismissed, setVerifyBannerDismissed] = useState<boolean>(() => {
    try { return localStorage.getItem('tr_sc_verify_banner_dismissed') === '1'; } catch { return false; }
  });
  const [resendingVerification, setResendingVerification] = useState<boolean>(false);
  const [verificationResent, setVerificationResent] = useState<boolean>(false);

  useEffect(() => {
    const handlePopState = () => {
      const path = window.location.pathname;
      setPathname(path);
      if (PATH_TABS[path]) {
        setCurrentTab(PATH_TABS[path]);
      }
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  const navigateTo = (path: string, tab?: string) => {
    if (window.location.pathname !== path) {
      window.history.pushState({}, '', path);
      setPathname(path);
    }
    if (tab) {
      setCurrentTab(tab);
    }
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const isTitrationPage = pathname === '/titration' || pathname === '/titration/' || pathname.startsWith('/titration');
  const isSlingshotPage = pathname === '/slingshot' || pathname === '/slingshot/' || pathname.startsWith('/slingshot');
  const isCruciblePage = pathname === '/crucible' || pathname === '/crucible/' || pathname.startsWith('/crucible');
  const isCircuitPage = pathname === '/circuits' || pathname === '/circuits/' || pathname.startsWith('/circuits') || pathname === '/circuit' || pathname.startsWith('/circuit');
  const isJoinPage = pathname === '/join' || pathname.startsWith('/join');
  // Deliberately not linked from anywhere in the app (same as /titration and
  // /join being reachable but un-navigated-to) — an admin gets this URL
  // directly, not through the nav. See CLAUDE.md's Admin Hub section.
  const isAdminPage = pathname === '/admin' || pathname.startsWith('/admin');
  const isEcologyPage = pathname === '/ecology' || pathname === '/ecology/' || pathname.startsWith('/ecology');
  const isMuseumPage = pathname === '/museum' || pathname.startsWith('/museum/');
  const isHomeHero = currentTab === 'home' && !isTitrationPage && !isSlingshotPage && !isCruciblePage && !isCircuitPage && !isJoinPage && !isAdminPage && !isEcologyPage && !isMuseumPage;
  // Drives the Hero scroll sequence across moments. Only active
  // (listens for wheel/touch/key input, locks document scroll) while
  // isHomeHero is true.
  const { progress: heroProgress, locked: heroLocked } = useHeroScroll(isHomeHero);

  const handleTabChange = (tab: string) => {
    if (tab === 'titration') {
      navigateTo('/titration');
      return;
    }
    if (tab === 'slingshot') {
      navigateTo('/slingshot');
      return;
    }
    if (tab === 'crucible') {
      navigateTo('/crucible');
      return;
    }
    if (tab === 'circuits' || tab === 'circuit') {
      navigateTo('/circuits');
      return;
    }
    navigateTo(TAB_PATHS[tab] ?? '/', tab);
  };

  const content = useSiteContent();

  // The newsletter confirmation email's button lands here with ?confirm_newsletter=<token>
  // or ?confirmed=1 / ?confirmed=<token>.
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const confirmToken = params.get('confirm_newsletter');
    const confirmedParam = params.get('confirmed');

    if (confirmToken) {
      void content.confirmNewsletter(confirmToken).then((result) => {
        if (result.ok) {
          setShowConfirmedBanner(true);
        }
      });
      params.delete('confirm_newsletter');
    } else if (confirmedParam) {
      if (confirmedParam === '1') {
        setShowConfirmedBanner(true);
      } else {
        void content.confirmNewsletter(confirmedParam).then((result) => {
          if (result.ok) {
            setShowConfirmedBanner(true);
          }
        });
      }
      params.delete('confirmed');
    } else {
      return;
    }

    const query = params.toString();
    window.history.replaceState(
      {},
      '',
      window.location.pathname + (query ? `?${query}` : '') + window.location.hash
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // The verify/reset emails link back here with ?verify=<token> / ?reset=<token>.
  // Same strip-the-query-string treatment as ?confirmed=1 above, so a refresh
  // or a shared link doesn't replay the action.
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const verifyToken = params.get('verify');
    const reset = params.get('reset');
    if (!verifyToken && !reset) return;

    if (verifyToken) {
      void content.verifyEmail(verifyToken).then((result) => {
        setEmailVerifiedBanner(result.ok ? 'success' : 'error');
      });
      params.delete('verify');
    }
    if (reset) {
      setResetToken(reset);
      params.delete('reset');
    }

    const query = params.toString();
    window.history.replaceState(
      {},
      '',
      window.location.pathname + (query ? `?${query}` : '') + window.location.hash
    );
    // Runs once: reacts to whatever the page loaded with, not to state that
    // changes afterward.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const [userProfile, setUserProfile] = useState<UserProfile>(() => {
    try {
      const saved = localStorage.getItem('tr_sc_user_profile');
      if (saved) return JSON.parse(saved);
    } catch (e) { console.error('Failed reading user profile from storage', e); }
    return { name: '', school: '', role: '', joinedDate: '', level: 0, xp: 0, unlockedBadges: [], reservedMissionIds: [], newsletterSubscribed: false, emailVerified: false };
  });

  const [sessionToken, setSessionToken] = useState<string>(() => {
    try {
      return localStorage.getItem('tr_sc_session_token') || '';
    } catch (e) { console.error('Failed reading session token from storage', e); return ''; }
  });

  const [photos, setPhotos] = useState<GalleryPhoto[]>(() => {
    try {
      const saved = localStorage.getItem('tr_sc_gallery_photos');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) {
          return parsed.filter((p: GalleryPhoto) => p.id && !p.id.startsWith('photo-') && !p.id.startsWith('demo-'));
        }
      }
    } catch (e) { console.error('Failed reading gallery photos from storage', e); }
    return [];
  });

  const [signedUpIds, setSignedUpIds] = useState<string[]>(() => {
    try {
      const savedSignups = localStorage.getItem('tr_sc_signed_up_ids');
      const fromSignups: string[] = savedSignups ? JSON.parse(savedSignups) : [];
      const savedProfile = localStorage.getItem('tr_sc_user_profile');
      const fromProfile: string[] = savedProfile ? JSON.parse(savedProfile)?.reservedMissionIds : [];
      return Array.from(
        new Set([
          ...(Array.isArray(fromSignups) ? fromSignups : []),
          ...(Array.isArray(fromProfile) ? fromProfile : [])
        ])
      );
    } catch (e) { console.error('Failed reading signups from storage', e); }
    return [];
  });

  // Which student name each guest signup was made under — a logged-in member's
  // is always their own profile name, but a guest's is whatever they typed
  // into SignupModal, and cancelling has to send back that exact name for the
  // server's (event title, student name) match to find the right row.
  const [signupNames, setSignupNames] = useState<Record<string, string>>(() => {
    try {
      const saved = localStorage.getItem('tr_sc_signup_names');
      return saved ? JSON.parse(saved) : {};
    } catch (e) { console.error('Failed reading signup names from storage', e); }
    return {};
  });

  const { syncProfile } = content;

  useEffect(() => {
    localStorage.setItem('tr_sc_user_profile', JSON.stringify(userProfile));
    if (userProfile.level > 0 && sessionToken) {
      void syncProfile(userProfile, sessionToken);
    }
    // `syncProfile` is a useCallback with an empty dep array, so it's stable
    // across renders — depending on it (not the whole `content` object, which
    // is a fresh object literal every render) is what keeps this effect from
    // re-firing on every unrelated App render while a member is logged in.
  }, [userProfile, sessionToken, syncProfile]);
  useEffect(() => {
    localStorage.setItem('tr_sc_session_token', sessionToken);
  }, [sessionToken]);
  useEffect(() => { localStorage.setItem('tr_sc_gallery_photos', JSON.stringify(photos)); }, [photos]);
  useEffect(() => { localStorage.setItem('tr_sc_signed_up_ids', JSON.stringify(signedUpIds)); }, [signedUpIds]);
  useEffect(() => { localStorage.setItem('tr_sc_signup_names', JSON.stringify(signupNames)); }, [signupNames]);

  useEffect(() => {
    if (!signupNotice) return;
    const timer = setTimeout(() => setSignupNotice(null), 5000);
    return () => clearTimeout(timer);
  }, [signupNotice]);

  const handleUpdateXp = (xpToAdd: number, badgeToUnlock?: string) => {
    if (userProfile.level === 0) return;

    setUserProfile((prev) => {
      const newXp = prev.xp + xpToAdd;
      const newLevel = Math.floor(newXp / 100) + 1;
      let updatedBadges = [...prev.unlockedBadges];
      if (badgeToUnlock && !updatedBadges.includes(badgeToUnlock)) updatedBadges.push(badgeToUnlock);
      if (newLevel > prev.level) setShowLevelUpAlert(true);
      return { ...prev, xp: newXp, level: newLevel, unlockedBadges: updatedBadges };
    });
  };

  const handleJoinSuccess = (newProfile: UserProfile, newSessionToken: string) => {
    const updatedProfile: UserProfile = {
      ...newProfile,
      reservedMissionIds: Array.from(new Set([...(newProfile.reservedMissionIds || []), ...signedUpIds]))
    };
    setUserProfile(updatedProfile);
    setSessionToken(newSessionToken);
    navigateTo(TAB_PATHS.dashboard, 'dashboard');
  };

  const handleLoginSuccess = (profile: UserProfile, newSessionToken: string) => {
    setUserProfile(profile);
    setSessionToken(newSessionToken);
    if (Array.isArray(profile.reservedMissionIds)) {
      setSignedUpIds((prev) => Array.from(new Set([...prev, ...profile.reservedMissionIds])));
    }
    navigateTo(TAB_PATHS.dashboard, 'dashboard');
  };

  const handleLogout = () => {
    if (sessionToken) void content.logout(sessionToken);
    setSessionToken('');
    setUserProfile({ name: '', school: '', role: '', joinedDate: '', level: 0, xp: 0, unlockedBadges: [], reservedMissionIds: [], newsletterSubscribed: false, emailVerified: false });
    navigateTo(TAB_PATHS.home, 'home');
  };

  const handleSignupSuccess = (missionId: string, studentName: string) => {
    setSignedUpIds((prev) => (prev.includes(missionId) ? prev : [...prev, missionId]));
    setSignupNames((prev) => ({ ...prev, [missionId]: studentName }));
    setUserProfile((prev) => {
      const updatedMissions = prev.reservedMissionIds.includes(missionId)
        ? prev.reservedMissionIds
        : [...prev.reservedMissionIds, missionId];
      return { ...prev, reservedMissionIds: updatedMissions };
    });
    handleUpdateXp(15);
  };

  const isLoggedIn = userProfile.level > 0 && !!userProfile.name && !!userProfile.school;

  const dismissNewsletterBanner = () => {
    setNewsletterBannerDismissed(true);
    try { localStorage.setItem('tr_sc_newsletter_banner_dismissed', '1'); } catch {}
  };

  const handleBannerNewsletterSignUp = async () => {
    if (subscribingFromBanner || !sessionToken) return;
    setSubscribingFromBanner(true);
    setNewsletterBannerError(null);
    const result = await content.subscribeMemberNewsletter(sessionToken);
    setSubscribingFromBanner(false);

    if (!result.ok) {
      setNewsletterBannerError(result.error ?? 'Something went wrong. Please try again.');
      return;
    }

    setUserProfile((prev) => ({ ...prev, newsletterSubscribed: true }));
    // Only brand-new subscribers get a confirmation email — same reasoning
    // as the footer box's `alreadySubscribed` branch.
    if (!result.alreadySubscribed) setShowConfirmEmailModal(true);
  };

  const dismissVerifyBanner = () => {
    setVerifyBannerDismissed(true);
    try { localStorage.setItem('tr_sc_verify_banner_dismissed', '1'); } catch {}
  };

  const handleResendVerification = async () => {
    if (resendingVerification || !sessionToken) return;
    setResendingVerification(true);
    const result = await content.resendVerificationEmail(sessionToken);
    setResendingVerification(false);

    if (result.ok) {
      if (result.alreadyVerified) {
        setUserProfile((prev) => ({ ...prev, emailVerified: true }));
      } else {
        setVerificationResent(true);
      }
    }
  };

  const handleSignUp = async (mission: Mission) => {
    const alreadyReserved = signedUpIds.includes(mission.id);
    if (!isLoggedIn || alreadyReserved) {
      setSignupMission(mission);
      return;
    }

    const result = await content.submitSignup({
      eventId: mission.id,
      eventTitle: mission.title,
      studentName: userProfile.name,
      school: userProfile.school,
      sessionToken: sessionToken || undefined
    });

    if (result.ok || result.alreadySignedUp || (result.error && result.error.toLowerCase().includes('already signed up'))) {
      handleSignupSuccess(mission.id, userProfile.name);
    }
    setSignupNotice({ mission, result, action: 'signup', studentName: userProfile.name });
  };

  const handleCancelSignUp = async (mission: Mission) => {
    const studentName = isLoggedIn ? userProfile.name : signupNames[mission.id];
    // No name on file for this mission means there's nothing to match against
    // on the server — shouldn't happen from the UI, but bail rather than
    // sending a request that can only fail.
    if (!studentName) return;

    const result = await content.cancelSignup({
      eventId: mission.id,
      eventTitle: mission.title,
      studentName,
      sessionToken: sessionToken || undefined
    });

    if (result.ok) {
      setSignedUpIds((prev) => prev.filter((id) => id !== mission.id));
      setSignupNames((prev) => {
        const { [mission.id]: _removed, ...rest } = prev;
        return rest;
      });
      setUserProfile((prev) => ({
        ...prev,
        reservedMissionIds: prev.reservedMissionIds.filter((id) => id !== mission.id)
      }));
    }
    setSignupNotice({ mission, result, action: 'cancel', studentName });
  };

  const handleAddPhoto = (newPhoto: GalleryPhoto) => {
    setPhotos((prev) => [newPhoto, ...prev]);
    handleUpdateXp(25);
  };

  const handleUpdateProfileName = (newName: string) => {
    setUserProfile((prev) => ({ ...prev, name: newName }));
  };

  // Same standalone-screen treatment as /titration and /join below — no
  // Header/Hero/Footer chrome, since it's a completely separate audience
  // (staff, not visitors) and gates itself behind its own password screen.
  if (isAdminPage) {
    return <AdminHub onExit={() => navigateTo('/')} />;
  }

  if (isEcologyPage) {
    return <EcologyGame />;
  }

  if (isMuseumPage) {
    return (
      <React.Suspense fallback={<div className="fixed inset-0 bg-[#0b1417]" />}>
        <MuseumPage userProfile={userProfile} onUpdateXp={handleUpdateXp} onExit={() => navigateTo('/interactives', 'interactives')} />
      </React.Suspense>
    );
  }

  // A genuine separate screen, not a modal over the rest of the site — no
  // Header/Footer/other overlay chrome renders alongside it, same as how
  // /titration replaces the whole page rather than layering on top of it.
  if (isJoinPage) {
    return (
      <>
        <JoinPage
          // No explicit tab here on purpose: bailing out mid-wizard leaves
          // whatever tab was active before (home, same as the site's
          // default), but a successful join has already set currentTab to
          // 'dashboard' via handleJoinSuccess by the time this fires from the
          // done screen's "Go to the site" button — forcing 'home' here
          // would silently undo that and land a brand-new member on the
          // homepage instead of their own dashboard.
          onClose={() => navigateTo('/')}
          onJoinSuccess={handleJoinSuccess}
          onJoinSubmit={async (details) => {
            const result = await content.submitMemberJoin(details);
            if (result.ok && details.newsletterOptIn) setShowConfirmEmailModal(true);
            return result;
          }}
        />
        {showConfirmEmailModal && <ConfirmEmailModal onClose={() => setShowConfirmEmailModal(false)} />}
      </>
    );
  }

  const hasTopBanner = Boolean(
    showConfirmedBanner ||
    emailVerifiedBanner ||
    (isLoggedIn && !userProfile.newsletterSubscribed && !newsletterBannerDismissed)
  );

  return (
    <div className="min-h-screen flex flex-col justify-between font-sans bg-[#FBF7EC] text-[#1F3A42] relative overflow-hidden bg-dot-pattern">

      {showConfirmedBanner && (
        <div className="sticky top-0 z-[55] w-full bg-[#6CC24A] text-[#14351F] shadow-md">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-3 flex items-center gap-3">
            <MailCheck className="w-6 h-6 shrink-0" strokeWidth={2} />
            <div className="flex-1 text-left">
              <p className="font-display font-bold text-sm sm:text-base leading-tight">
                You're confirmed — welcome aboard!
              </p>
              <p className="text-xs sm:text-sm leading-snug mt-0.5">
                You'll get session announcements and sign-up links from now on.
              </p>
            </div>
            <button
              id="dismiss-confirmed-banner"
              onClick={() => setShowConfirmedBanner(false)}
              aria-label="Dismiss"
              className="p-1.5 rounded-full hover:bg-[#14351F]/10 transition cursor-pointer shrink-0"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>
      )}

      {emailVerifiedBanner && (
        <div className={`sticky top-0 z-[55] w-full shadow-md ${emailVerifiedBanner === 'success' ? 'bg-[#6CC24A] text-[#14351F]' : 'bg-red-100 text-red-700'}`}>
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-3 flex items-center gap-3">
            <MailCheck className="w-6 h-6 shrink-0" strokeWidth={2} />
            <div className="flex-1 text-left">
              <p className="font-display font-bold text-sm sm:text-base leading-tight">
                {emailVerifiedBanner === 'success' ? 'Email verified!' : 'That verification link is invalid or expired.'}
              </p>
            </div>
            <button
              id="dismiss-verified-banner"
              onClick={() => setEmailVerifiedBanner(null)}
              aria-label="Dismiss"
              className="p-1.5 rounded-full hover:bg-black/10 transition cursor-pointer shrink-0"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>
      )}

      {isLoggedIn && !userProfile.newsletterSubscribed && !newsletterBannerDismissed && (
        <div className="sticky top-0 z-[55] w-full bg-[#1F3A42] text-[#FBF7EC] border-b border-[#E4F5DA]/15 shadow-md">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-3 flex items-center gap-3">
            <Mail className="w-6 h-6 shrink-0 text-[#F2C94C]" strokeWidth={2} />
            <div className="flex-1 text-left">
              <p className="font-display font-bold text-sm sm:text-base leading-tight">
                You're not signed up for club updates
              </p>
              <p className="text-xs sm:text-sm leading-snug mt-0.5 text-[#FBF7EC]/80">
                You'll miss session announcements and sign-up links until you join the newsletter.
              </p>
              {newsletterBannerError && (
                <p className="text-xs sm:text-sm leading-snug mt-1 text-[#E4574B] font-bold">{newsletterBannerError}</p>
              )}
            </div>
            <button
              id="newsletter-banner-signup"
              onClick={handleBannerNewsletterSignUp}
              disabled={subscribingFromBanner}
              className="shrink-0 px-4 py-2 rounded-full font-display font-bold text-xs sm:text-sm transition flex items-center gap-1.5 cursor-pointer bg-[#6CC24A] text-[#14351F] shadow-[0_3px_0_#4C9A3A] disabled:opacity-60 disabled:cursor-wait"
            >
              {subscribingFromBanner ? (<><Loader2 className="w-3.5 h-3.5 animate-spin" />Signing up…</>) : ('Sign up')}
            </button>
            <button
              id="dismiss-newsletter-banner"
              onClick={dismissNewsletterBanner}
              aria-label="Dismiss"
              className="p-1.5 rounded-full hover:bg-white/10 transition cursor-pointer shrink-0"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>
      )}


      {isTitrationPage ? (
        <>
          <TitrationHeader
            onNavigateHome={() => navigateTo('/', 'home')}
            userProfile={userProfile}
            onOpenJoin={() => navigateTo('/join')}
            onOpenLogin={() => setShowLoginModal(true)}
          />

          <main className="flex-1 pb-10">
            <TitrationLab userProfile={userProfile} onUpdateXp={handleUpdateXp} />
          </main>
        </>
      ) : isSlingshotPage ? (
        <GravitySlingshotPage
          userProfile={userProfile}
          onUpdateXp={handleUpdateXp}
          onNavigateHome={() => navigateTo('/', 'home')}
          onOpenJoin={() => navigateTo('/join')}
          onOpenLogin={() => setShowLoginModal(true)}
        />
      ) : isCruciblePage ? (
        <MolarCruciblePage
          userProfile={userProfile}
          onUpdateXp={handleUpdateXp}
          onNavigateHome={() => navigateTo('/', 'home')}
          onOpenJoin={() => navigateTo('/join')}
          onOpenLogin={() => setShowLoginModal(true)}
        />
      ) : isCircuitPage ? (
        <CircuitLoopPage
          userProfile={userProfile}
          onUpdateXp={handleUpdateXp}
          onNavigateHome={() => navigateTo('/interactives', 'interactives')}
          onOpenJoin={() => navigateTo('/join')}
          onOpenLogin={() => setShowLoginModal(true)}
        />
      ) : (
        <>
          <Header
            currentTab={currentTab}
            setCurrentTab={handleTabChange}
            userProfile={userProfile}
            onOpenJoin={() => navigateTo('/join')}
            onOpenLogin={() => setShowLoginModal(true)}
            onLogout={handleLogout}
            hasTopBanner={hasTopBanner}
          />

          {/* Every tab's content enters through the same fade-and-rise (see
              `.animate-tab-in` in index.css) — Resources used to be the only
              page with one. `key={currentTab}` is what makes it replay:
              React remounts the wrapper on a tab change, restarting the CSS
              animation, which simply re-rendering the same element would
              not do.

              Home is deliberately a *different* wrapper, and not just for
              want of tidiness: the hero panel is `position: fixed` while its
              scroll sequence is locked, and a `transform` on any ancestor
              would make it resolve against that ancestor rather than the
              viewport for the length of the animation. Its variant fades
              without the slide for exactly that reason — see the CSS. */}
          <main className={`flex-1 pb-10 ${isHomeHero ? '' : hasTopBanner ? 'pt-36' : 'pt-24'}`}>
            {currentTab === 'home' ? (
              <div key="home" className="animate-tab-in-fade">
                <Hero
                  onOpenJoin={() => navigateTo('/join')}
                  onOpenEvents={() => handleTabChange('missions')}
                  progress={heroProgress}
                  locked={heroLocked}
                  photos={content.photos}
                />
                <HomeAnnouncements
                  announcements={content.announcements}
                  contentStatus={content.status}
                  onViewAll={() => handleTabChange('logs')}
                />
              </div>
            ) : (
              <div key={currentTab} className="animate-tab-in">
                {currentTab === 'missions' && (
                  <UpcomingMissions missions={content.missions} contentStatus={content.status} signedUpIds={signedUpIds} onSignUp={handleSignUp} onCancelSignUp={handleCancelSignUp} />
                )}

                {currentTab === 'interactives' && (
                  <InteractivesPage onNavigate={(route) => navigateTo(route)} />
                )}

                {currentTab === 'lab' && <VirtualLab userProfile={userProfile} onUpdateXp={handleUpdateXp} />}

                {currentTab === 'resources' && <CuratedResources resources={content.resources} />}

                {currentTab === 'logs' && (
                  <LabLogAnnouncements logs={content.labLogs} announcements={content.announcements} contentStatus={content.status} />
                )}

                {currentTab === 'gallery' && (
                  <PhotoGallery photos={photos} sheetPhotos={content.photos} eventPhotos={content.eventPhotos} contentStatus={content.status} userProfile={userProfile} onAddPhoto={handleAddPhoto} onOpenJoin={() => navigateTo('/join')} />
                )}

                {currentTab === 'about' && <AboutUs />}

                {currentTab === 'dashboard' && (
                  <Dashboard userProfile={userProfile} missions={content.missions} signedUpIds={signedUpIds} onUpdateProfileName={handleUpdateProfileName} setCurrentTab={handleTabChange} />
                )}
              </div>
            )}
          </main>
        </>
      )}

      <Footer setCurrentTab={handleTabChange} onSubscribe={content.subscribeNewsletter} />

      {signupMission && (
        <SignupModal
          mission={signupMission}
          sessionToken={sessionToken}
          defaultStudentName={signedUpIds.includes(signupMission.id) ? '' : userProfile.name}
          defaultSchool={userProfile.school}
          onClose={() => setSignupMission(null)}
          onSubmit={async (details) => {
            const result = await content.submitSignup({
              ...details,
              sessionToken: sessionToken || details.sessionToken
            });
            // Only signups that gave a parent email have anything to confirm.
            if (result.ok && details.parentEmail) setShowConfirmEmailModal(true);
            return result;
          }}
          onSuccess={handleSignupSuccess}
        />
      )}

      {signupNotice && (
        <div id="signup-toast" className={`fixed bottom-6 right-6 z-50 max-w-sm rounded-2xl border-2 px-4 py-3.5 shadow-2xl animate-fade-in font-sans bg-[#FBF7EC] ${signupNotice.result.ok ? 'border-[#6CC24A]/50' : 'border-red-400/50'}`}>
          <p className={`text-xs font-bold ${signupNotice.result.ok ? 'text-[#2E7D46]' : 'text-red-500'}`}>
            {signupNotice.result.ok
              ? (signupNotice.action === 'cancel' ? 'Spot cancelled' : "You're signed up!")
              : (signupNotice.action === 'cancel' ? 'Cancellation failed' : 'Sign-up failed')}
          </p>
          <p className="text-[11px] text-[#4B6169] mt-0.5 leading-relaxed">
            {signupNotice.result.ok
              ? (signupNotice.action === 'cancel'
                ? `${signupNotice.studentName} is no longer signed up for ${signupNotice.mission.title}.`
                : `${signupNotice.studentName} is booked in for ${signupNotice.mission.title}.`)
              : signupNotice.result.error ?? 'Something went wrong. Please try again.'}
          </p>
          <button id="close-signup-toast" onClick={() => setSignupNotice(null)} className="text-[11px] font-bold text-[#9AA6A6] hover:text-[#1F3A42] mt-2 cursor-pointer">
            Dismiss
          </button>
        </div>
      )}

      {showConfirmEmailModal && <ConfirmEmailModal onClose={() => setShowConfirmEmailModal(false)} />}

      {showLoginModal && (
        <LoginModal
          onClose={() => setShowLoginModal(false)}
          onLoginSubmit={content.loginMember}
          onLoginSuccess={handleLoginSuccess}
          onRequestPasswordReset={content.requestPasswordReset}
          onOpenJoin={() => navigateTo('/join')}
        />
      )}

      {resetToken && (
        <ResetPasswordModal
          token={resetToken}
          onClose={() => setResetToken(null)}
          onResetPassword={content.resetPassword}
        />
      )}

      {showLevelUpAlert && createPortal(
        <div className="fixed inset-0 z-50 overflow-y-auto bg-[#1F3A42]/65 will-change-transform flex items-center justify-center p-4">
          <div className="bg-[#FBF7EC] border-2 border-[#F2C94C]/60 rounded-[28px] p-8 max-w-sm text-center relative shadow-2xl space-y-4 animate-fade-in">
            <div className="absolute -top-12 left-1/2 -translate-x-1/2 p-4 bg-[#F2C94C] text-[#4A3900] rounded-full shadow-lg ring-4 ring-[#F2C94C]/40">
              <Trophy className="w-10 h-10" />
            </div>

            <div className="pt-6 space-y-1">
              <h4 className="font-display font-bold text-2xl text-[#B8860B]">Scientist Level Up!</h4>
            </div>

            <p className="text-xs text-[#4B6169] leading-relaxed">
              Congratulations, <strong className="text-[#1F3A42] font-bold">{userProfile.name}</strong>! You've reached{' '}
              <strong className="text-[#B8860B] font-bold">Level {userProfile.level}</strong>. Keep exploring!
            </p>

            <div className="py-2.5 px-4 bg-white rounded-xl border-2 border-[#1F3A42]/8 text-xs flex justify-center items-center gap-2">
              <Star className="w-4 h-4 text-[#F2C94C] fill-[#F2C94C]" />
              <span>{userProfile.xp} Total XP Earned</span>
            </div>

            <button id="close-levelup-btn" onClick={() => setShowLevelUpAlert(false)}
              className="w-full py-2.5 bg-[#6CC24A] text-[#14351F] font-display font-bold text-xs rounded-xl shadow-[0_3px_0_#4C9A3A] cursor-pointer transition">
              Continue experimenting!
            </button>
          </div>
        </div>,
        document.body
      )}
    </div>
  );
}

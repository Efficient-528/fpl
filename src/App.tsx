import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  ArrowLeftRight,
  BookOpen,
  Bot,
  CheckCircle2,
  Clapperboard,
  Clock,
  Download,
  Gift,
  Lock,
  LogOut,
  MoreHorizontal,
  Search,
  Settings,
  ShieldCheck,
  Sparkles,
  Trophy,
  Users,
  WifiOff,
  X,
} from 'lucide-react';
import {
  FALLBACK_EVENTS,
  FALLBACK_FIXTURES,
  FALLBACK_PLAYERS,
  FALLBACK_TEAMS,
  buildFallbackManagerProfile,
} from './data/fallbackFplData.ts';
import { deriveSeasonLabel } from './utils/fplEngine.ts';
import {
  fetchBootstrapWithFallback,
  loadCachedBootstrap,
  loadCachedManager,
  lookupLeagueWithFallback,
  lookupManagerProfileWithFallback,
  saveCachedBootstrap,
  saveCachedManager,
} from './utils/clientFplFallback.ts';
import type {
  AuthUser,
  BootstrapPayload,
  ManagerProfile,
  PaymentReceipt,
  SquadPick,
  TabId,
} from './types/fpl.ts';
import { useOnlineStatus, usePWAInstall } from './hooks/usePWAInstall.ts';
import { MySquadView } from './components/MySquadView.tsx';
import { LiveBpsView } from './components/LiveBpsView.tsx';
import { AiPlannerView } from './components/AiPlannerView.tsx';
import { TransferSimView } from './components/TransferSimView.tsx';
import { ScoutPricesView } from './components/ScoutPricesView.tsx';
import { MiniLeaguesView } from './components/MiniLeaguesView.tsx';
import { CopilotView } from './components/CopilotView.tsx';
import { motion } from 'motion/react';
import { GuideAndPwaView } from './components/GuideAndPwaView.tsx';
import { UpgradeCheckoutModal } from './components/UpgradeCheckoutModal.tsx';
import { LegalModal, type LegalDocType } from './components/LegalModal.tsx';
import { AccountPrivacyModal } from './components/AccountPrivacyModal.tsx';
import { ScoringRulesModal } from './components/ScoringRulesModal.tsx';
import { DeadlineBanner } from './components/DeadlineBanner.tsx';
import { onAuthStateChanged, signOut } from 'firebase/auth';
import { auth } from './firebase.ts';
import {
  activateFourGwFreeTrial,
  ensureUserProfile,
  fetchUserConfirmedReceipt,
  loadLocalSavedProjectedSquad,
  resetOwnTrialForAdminTest,
  subscribeUserProfile,
} from './services/firestoreService.ts';
import { AuthGateView } from './components/AuthGateView.tsx';
import { AdminPanelView, type AdminSection } from './components/AdminPanelView.tsx';
import { ErrorBoundary } from './components/ErrorBoundary.tsx';
import oracleCrestImg from './assets/images/oracle_tactical_crest_1797342950111.jpg';

const INITIAL_BOOTSTRAP: BootstrapPayload = {
  seasonLabel: deriveSeasonLabel(FALLBACK_EVENTS),
  currentGw: 29,
  nextGw: 30,
  events: FALLBACK_EVENTS,
  teams: FALLBACK_TEAMS,
  players: FALLBACK_PLAYERS,
  fixtures: FALLBACK_FIXTURES,
  isLiveApi: false,
  lastUpdated: new Date().toISOString(),
};

function AppShell() {
  const [activeTab, setActiveTab] = useState<TabId>('squad');
  const [bootstrap, setBootstrap] = useState<BootstrapPayload>(() => loadCachedBootstrap() ?? INITIAL_BOOTSTRAP);
  const nextGwRef = useRef<number>(bootstrap.nextGw);
  nextGwRef.current = bootstrap.nextGw;
  const [manager, setManager] = useState<ManagerProfile>(() => buildFallbackManagerProfile(123456));
  const [liveManagerPicks, setLiveManagerPicks] = useState<SquadPick[]>(
    () => buildFallbackManagerProfile(123456).picks
  );
  const [loadingManager, setLoadingManager] = useState(false);
  const [lookupError, setLookupError] = useState<string | null>(null);
  const [loadingLeague, setLoadingLeague] = useState(false);
  const [leagueError, setLeagueError] = useState<string | null>(null);
  const [moreDrawerOpen, setMoreDrawerOpen] = useState(false);
  const [scoringRulesOpen, setScoringRulesOpen] = useState(false);

  // Permanent Firebase Auth + Firestore user state
  const [authLoading, setAuthLoading] = useState(true);
  const [authUser, setAuthUser] = useState<AuthUser | null>(null);
  const [proReceipt, setProReceipt] = useState<PaymentReceipt | null>(null);
  const [adminSkippedOnboarding, setAdminSkippedOnboarding] = useState(false);

  const [upgradeOpen, setUpgradeOpen] = useState(false);
  const [lockedContext, setLockedContext] = useState<string | null>(null);
  const [legalDoc, setLegalDoc] = useState<LegalDocType | null>(null);
  const [accountPrivacyOpen, setAccountPrivacyOpen] = useState(false);
  const [crestImgError, setCrestImgError] = useState(false);
  const [startingTrial, setStartingTrial] = useState(false);
  const [resettingTrial, setResettingTrial] = useState(false);
  const [trialNotice, setTrialNotice] = useState<string | null>(null);
  const [trialBannerDismissed, setTrialBannerDismissed] = useState(false);
  const [adminTestMode, setAdminTestMode] = useState<boolean>(() => {
    try {
      const saved = window.localStorage.getItem('fpl_oracle_admin_test_mode_v1');
      if (saved === 'off') return false;
      return true;
    } catch {
      return true;
    }
  });
  const [adminTestGwOffset, setAdminTestGwOffset] = useState<number>(0);
  const [adminInitialSection, setAdminInitialSection] = useState<AdminSection>('transfers');

  const isAdmin = authUser?.role === 'admin';
  const isOwnerTestSandbox = isAdmin && adminTestMode;
  const effectiveNextGw = bootstrap.nextGw + (isOwnerTestSandbox ? adminTestGwOffset : 0);
  const hasPaidPro = isOwnerTestSandbox ? false : Boolean(authUser?.isPro || proReceipt);
  const hasUsedTrial = Boolean(authUser?.trialUsed || authUser?.trialEndGw !== null);
  const trialStartGw = authUser?.trialStartGw ?? null;
  const trialEndGw = authUser?.trialEndGw ?? null;
  const trialGwsRemaining =
    !hasPaidPro && authUser?.trialUsed && trialEndGw !== null && effectiveNextGw <= trialEndGw
      ? Math.max(0, trialEndGw - effectiveNextGw + 1)
      : 0;
  const isTrialActive = trialGwsRemaining > 0;
  const isTrialExpired =
    !hasPaidPro && Boolean(authUser?.trialUsed) && trialEndGw !== null && effectiveNextGw > trialEndGw;
  const canStartFreeTrial =
    Boolean(authUser) && !hasPaidPro && !hasUsedTrial && (!isAdmin || isOwnerTestSandbox);
  const isPro = hasPaidPro || isTrialActive;
  const isOnline = useOnlineStatus();
  const { isInstallable, isInstalled, install } = usePWAInstall();

  const isDashboardReady =
    !authLoading && Boolean(authUser) && (authUser?.fplManagerId !== null || adminSkippedOnboarding);

  const fetchBootstrap = useCallback(async (force = false) => {
    try {
      const data = await fetchBootstrapWithFallback(force);
      if (data && Array.isArray(data.teams) && Array.isArray(data.players) && data.players.length > 0) {
        setBootstrap(data);
        saveCachedBootstrap(data);
      }
    } catch {
      // Keep cached/fallback data smoothly
    }
  }, []);

  // Auto-update from official Premier League API once signed in & inside dashboard (avoids wasting relay quota on login gate)
  useEffect(() => {
    if (!isDashboardReady) return;
    let lastAutoSync = Date.now();
    fetchBootstrap(false);

    const triggerFreshSync = () => {
      if (document.visibilityState !== 'visible') return;
      if (Date.now() - lastAutoSync < 45_000) return;
      lastAutoSync = Date.now();
      fetchBootstrap(false);
    };

    const intervalId = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        lastAutoSync = Date.now();
        fetchBootstrap(false);
      }
    }, 180_000);

    document.addEventListener('visibilitychange', triggerFreshSync);
    window.addEventListener('focus', triggerFreshSync);

    return () => {
      window.clearInterval(intervalId);
      document.removeEventListener('visibilitychange', triggerFreshSync);
      window.removeEventListener('focus', triggerFreshSync);
    };
  }, [fetchBootstrap, isDashboardReady]);

  // Auto-verify Paystack redirect callback (?reference=... or ?trxref=...)
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const ref = params.get('reference') || params.get('trxref');
    if (!ref) return;

    fetch('/api/payments/paystack/verify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ reference: ref }),
    })
      .then((r) => r.json())
      .then((data: { verified?: boolean; receipt?: PaymentReceipt }) => {
        if (data.verified && data.receipt) {
          setProReceipt(data.receipt);
          setUpgradeOpen(true);
        }
      })
      .catch(() => {})
      .finally(() => {
        const cleanUrl = window.location.pathname + window.location.hash;
        window.history.replaceState({}, '', cleanUrl);
      });
  }, []);

  const handleLookupManager = useCallback(async (managerId: number) => {
    setLoadingManager(true);
    setLookupError(null);
    try {
      const data = await lookupManagerProfileWithFallback(managerId, {
        previewOnly: false,
      });
      setLiveManagerPicks(data.picks);
      const uid = auth.currentUser?.uid;
      const saved = uid
        ? loadLocalSavedProjectedSquad(uid, data.id, nextGwRef.current)
        : null;
      setManager(saved ? { ...data, picks: saved.picks } : data);
      saveCachedManager(data);
    } catch (err) {
      setLookupError(
        err instanceof Error
          ? err.message
          : 'Unable to reach the official Premier League servers right now. Please try again.'
      );
    } finally {
      setLoadingManager(false);
    }
  }, []);

  const handleSelectLeague = useCallback(async (leagueId: number) => {
    setLoadingLeague(true);
    setLeagueError(null);
    try {
      const leagueData = await lookupLeagueWithFallback(leagueId);
      setManager((prev) => ({
        ...prev,
        miniLeague: leagueData,
      }));
    } catch (err) {
      setLeagueError(
        err instanceof Error ? err.message : 'Could not load standings for that league.'
      );
    } finally {
      setLoadingLeague(false);
    }
  }, []);

  const handleSyncLive = useCallback(async () => {
    await fetchBootstrap(true);
    await handleLookupManager(manager.id);
  }, [fetchBootstrap, handleLookupManager, manager.id]);

  const handleUpdatePicks = useCallback((picks: SquadPick[]) => {
    setManager((prev) => ({ ...prev, picks }));
  }, []);

  const handleRequestPro = useCallback((featureLabel: string) => {
    setLockedContext(featureLabel);
    setUpgradeOpen(true);
  }, []);

  const handleOpenUpgradeFromSidebar = useCallback(() => {
    setLockedContext(null);
    setUpgradeOpen(true);
  }, []);

  const handleUnlockedPro = useCallback((receipt: PaymentReceipt) => {
    setProReceipt(receipt);
  }, []);

  const handleCancelSubscription = useCallback(() => {
    setProReceipt(null);
  }, []);

  const handleStartFreeTrial = useCallback(async () => {
    if (!authUser || !canStartFreeTrial || startingTrial) return;
    setStartingTrial(true);
    try {
      const { startGw, endGw } = await activateFourGwFreeTrial(authUser.id, bootstrap.nextGw);
      setAdminTestGwOffset(0);
      setAuthUser((prev) =>
        prev
          ? {
              ...prev,
              trialUsed: true,
              trialStartGw: startGw,
              trialEndGw: endGw,
              trialActivatedAt: new Date().toISOString(),
            }
          : prev
      );
      setUpgradeOpen(false);
      setMoreDrawerOpen(false);
      setTrialBannerDismissed(false);
      setTrialNotice(
        `4-GW Free Trial active! Full Pro access is unlocked for GW ${startGw}–${endGw} and cancels automatically after GW ${endGw}.`
      );
    } catch {
      setTrialNotice('Could not start your 4-GW Free Trial right now. Please try again in a moment.');
    } finally {
      setStartingTrial(false);
    }
  }, [authUser, canStartFreeTrial, startingTrial, bootstrap.nextGw]);

  const handleToggleAdminTestMode = useCallback((nextVal: boolean) => {
    setAdminTestMode(nextVal);
    setAdminTestGwOffset(0);
    setTrialBannerDismissed(false);
    setTrialNotice(null);
    if (nextVal && activeTab === 'admin') {
      setActiveTab('squad');
    }
    try {
      window.localStorage.setItem('fpl_oracle_admin_test_mode_v1', nextVal ? 'on' : 'off');
    } catch {
      // ignore storage errors
    }
  }, [activeTab]);

  const handleResetTrialForTest = useCallback(async () => {
    if (!authUser || !isAdmin || resettingTrial) return;
    setResettingTrial(true);
    try {
      await resetOwnTrialForAdminTest(authUser.id);
      setAdminTestGwOffset(0);
      setTrialBannerDismissed(false);
      setTrialNotice(null);
      setAuthUser((prev) =>
        prev
          ? {
              ...prev,
              trialUsed: false,
              trialStartGw: null,
              trialEndGw: null,
              trialActivatedAt: null,
            }
          : prev
      );
    } catch {
      setTrialNotice('Could not reset trial state right now.');
    } finally {
      setResettingTrial(false);
    }
  }, [authUser, isAdmin, resettingTrial]);

  // Permanent Firebase Auth + Live Firestore User Profile Subscription
  useEffect(() => {
    let unsubProfile: (() => void) | null = null;
    let active = true;

    const unsubAuth = onAuthStateChanged(auth, async (fbUser) => {
      if (unsubProfile) {
        unsubProfile();
        unsubProfile = null;
      }

      if (!fbUser) {
        if (!active) return;
        setAuthUser(null);
        setProReceipt(null);
        setAdminSkippedOnboarding(false);
        setAuthLoading(false);
        return;
      }

      setAuthLoading(true);
      try {
        const profile = await ensureUserProfile(fbUser);
        if (!active) return;
        setAuthUser(profile);
        if (profile.fplManagerId) {
          const cached = loadCachedManager(profile.fplManagerId);
          if (cached) {
            setLiveManagerPicks(cached.picks);
            const saved = loadLocalSavedProjectedSquad(
              fbUser.uid,
              cached.id,
              nextGwRef.current
            );
            setManager(saved ? { ...cached, picks: saved.picks } : cached);
          }
          handleLookupManager(profile.fplManagerId);
        }

        unsubProfile = subscribeUserProfile(fbUser.uid, (updatedUser, raw) => {
          if (!active) return;
          setAuthUser(updatedUser);

          if (raw.proReceiptRef) {
            fetchUserConfirmedReceipt(raw.proReceiptRef)
              .then((r) => {
                if (active && r) setProReceipt(r);
              })
              .catch(() => {});
          } else if (raw.paystackReference && !updatedUser.isPro) {
            fetch('/api/payments/restore', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ reference: raw.paystackReference }),
            })
              .then((r) => (r.ok ? r.json() : null))
              .then((data: { verified?: boolean; receipt?: PaymentReceipt } | null) => {
                if (active && data?.verified && data.receipt) {
                  setProReceipt(data.receipt);
                }
              })
              .catch(() => {});
          }
        });
      } catch (err) {
        console.error('Auth profile initialization failed:', err);
      } finally {
        if (active) setAuthLoading(false);
      }
    });

    return () => {
      active = false;
      unsubAuth();
      if (unsubProfile) unsubProfile();
    };
  }, [handleLookupManager]);

  // Maps keyed by ID (guarantees zero team/player badge mismatches)
  const teamsById = useMemo(
    () => new Map(bootstrap.teams.map((t) => [t.id, t])),
    [bootstrap.teams]
  );

  const playersById = useMemo(
    () => new Map(bootstrap.players.map((p) => [p.id, p])),
    [bootstrap.players]
  );

  const ownedPlayerIds = useMemo(
    () => new Set(manager.picks.map((p) => p.playerId)),
    [manager.picks]
  );

  const handleTeamConfirmed = useCallback(
    (updatedUser: AuthUser, profile: ManagerProfile) => {
      setAuthUser(updatedUser);
      setLiveManagerPicks(profile.picks);
      setManager(profile);
      setActiveTab('squad');
      handleLookupManager(profile.id);
    },
    [handleLookupManager]
  );

  const handleSignOut = useCallback(() => {
    signOut(auth).catch(() => {});
    setAuthUser(null);
    setProReceipt(null);
    setAdminSkippedOnboarding(false);
    setMoreDrawerOpen(false);
    setActiveTab('squad');
  }, []);

  const navItems: Array<{
    id: TabId;
    label: string;
    shortLabel: string;
    icon: React.ComponentType<{ className?: string }>;
    primaryMobile: boolean;
  }> = [
    { id: 'squad', label: 'My Squad', shortLabel: 'Squad', icon: Users, primaryMobile: true },
    { id: 'live', label: 'Live BPS', shortLabel: 'Live', icon: Activity, primaryMobile: true },
    { id: 'sim', label: 'Transfer Sim', shortLabel: 'Sim', icon: ArrowLeftRight, primaryMobile: true },
    { id: 'ai', label: 'AI & Chip Adviser', shortLabel: 'AI/Chips', icon: Sparkles, primaryMobile: true },
    { id: 'scout', label: 'Scout & Prices', shortLabel: 'Scout', icon: Search, primaryMobile: false },
    { id: 'leagues', label: 'Mini-Leagues', shortLabel: 'Leagues', icon: Trophy, primaryMobile: false },
    { id: 'copilot', label: 'FPL Copilot', shortLabel: 'Copilot', icon: Bot, primaryMobile: false },
    { id: 'guide', label: 'Guide & App', shortLabel: 'Guide', icon: BookOpen, primaryMobile: false },
    ...(isAdmin
      ? [{ id: 'admin' as TabId, label: 'Admin Panel', shortLabel: 'Admin', icon: ShieldCheck, primaryMobile: false }]
      : []),
  ];

  const mobileCoreTabs = navItems.filter((item) => item.primaryMobile);

  // Access Gate: Require Google Sign-In + FPL Manager ID Team Confirmation before entering
  if (authLoading || !authUser || (authUser.fplManagerId === null && !adminSkippedOnboarding)) {
    return (
      <AuthGateView
        authUser={authUser}
        authLoading={authLoading}
        seasonLabel={bootstrap.seasonLabel}
        currentGw={bootstrap.currentGw}
        onTeamConfirmed={handleTeamConfirmed}
        onAdminSkipToDashboard={() => {
          setAdminSkippedOnboarding(true);
          setActiveTab('admin');
        }}
        onSignOut={handleSignOut}
      />
    );
  }

  return (
    <div className="min-h-screen text-slate-100 flex">
      {/* DESKTOP FIXED LEFT SIDEBAR (hidden on mobile < 768px) */}
      <aside className="hidden md:flex md:w-64 md:flex-col md:fixed md:inset-y-0 border-r border-slate-800/80 bg-[#080D19]/95 backdrop-blur-xl z-30">
        {/* Brand Header */}
        <div className="flex items-center gap-3 px-5 py-5 border-b border-slate-800/80">
          <div className="h-9 w-9 shrink-0 overflow-hidden rounded-lg border border-slate-700 bg-slate-950 flex items-center justify-center">
            {!crestImgError ? (
              <img
                src={oracleCrestImg}
                alt="FPL Oracle crest"
                referrerPolicy="no-referrer"
                onError={() => setCrestImgError(true)}
                className="h-full w-full object-cover"
              />
            ) : (
              <Sparkles className="h-4.5 w-4.5 text-emerald-400" />
            )}
          </div>
          <div className="min-w-0">
            <span className="block font-display text-base font-extrabold tracking-tight text-white truncate">
              FPL Oracle
            </span>
            <span className="block font-mono text-[11px] text-slate-400">
              {bootstrap.seasonLabel} · GW {bootstrap.currentGw}
            </span>
          </div>
        </div>

        {/* Active Manager Snapshot */}
        <div className="mx-3 mt-3 oracle-panel rounded-xl border border-slate-800/90 px-3.5 py-3">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-bold text-white truncate">{manager.teamName}</p>
            <span className="font-mono text-[11px] font-bold text-sky-400 tabular-nums shrink-0">
              {manager.gameweekPoints} pts
            </span>
          </div>
          <div className="mt-1.5 flex items-center justify-between text-[11px] text-slate-400">
            <span className="truncate pr-2">{manager.managerName}</span>
            <span className="font-mono font-semibold text-emerald-400 tabular-nums shrink-0">
              OR #{manager.overallRank.toLocaleString()}
            </span>
          </div>
        </div>

        {/* Navigation Links */}
        <nav className="flex-1 overflow-y-auto px-3 py-3 space-y-1" aria-label="Main navigation">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium transition-all duration-150 whitespace-nowrap cursor-pointer ${
                  active
                    ? 'bg-gradient-to-r from-emerald-500/18 via-emerald-500/10 to-sky-500/5 text-white ring-1 ring-inset ring-emerald-400/35 shadow-sm shadow-emerald-950/50'
                    : 'text-slate-400 hover:bg-slate-800/50 hover:text-slate-100'
                }`}
              >
                <Icon className={`h-4 w-4 shrink-0 ${active ? 'text-emerald-400' : 'text-slate-500'}`} />
                <span className="truncate">{item.label}</span>
              </button>
            );
          })}
        </nav>

        {/* Bottom Sidebar: Scoring Guide + PWA Quick Install + Upgrade CTA */}
        <div className="border-t border-slate-800/80 p-3.5 space-y-2.5">
          <button
            type="button"
            onClick={() => setScoringRulesOpen(true)}
            className="flex w-full items-center justify-center gap-2 rounded-xl border border-slate-700/80 bg-slate-900/75 hover:border-emerald-500/45 hover:bg-slate-900 hover:text-emerald-300 px-3 py-2 text-xs font-medium text-slate-200 transition-colors cursor-pointer"
          >
            <BookOpen className="h-3.5 w-3.5 text-emerald-400" />
            FPL Points &amp; Scoring Guide
          </button>

          {!isInstalled && isInstallable && (
            <button
              type="button"
              onClick={install}
              className="flex w-full items-center justify-center gap-2 rounded-xl border border-slate-700/80 bg-slate-800/80 hover:bg-slate-700 px-3 py-2 text-xs font-medium text-slate-200 transition-colors cursor-pointer"
            >
              <Download className="h-3.5 w-3.5 text-emerald-400" />
              Install Web App
            </button>
          )}

          {hasPaidPro ? (
            <button
              type="button"
              onClick={handleOpenUpgradeFromSidebar}
              className="flex w-full items-center justify-between rounded-xl border border-emerald-500/40 bg-emerald-500/15 px-3.5 py-2.5 text-xs font-semibold text-emerald-300 hover:bg-emerald-500/20 transition-colors cursor-pointer"
            >
              <span className="inline-flex items-center gap-1.5">
                <CheckCircle2 className="h-4 w-4" />
                Pro Pass Active
              </span>
              <span className="font-mono text-[10px] underline">Receipt</span>
            </button>
          ) : isTrialActive ? (
            <button
              type="button"
              onClick={handleOpenUpgradeFromSidebar}
              className="flex w-full flex-col gap-0.5 rounded-xl border border-sky-400/40 bg-sky-500/12 px-3.5 py-2.5 text-left hover:bg-sky-500/20 transition-colors cursor-pointer"
            >
              <div className="flex w-full items-center justify-between text-xs font-semibold text-sky-300">
                <span className="inline-flex items-center gap-1.5">
                  <Clock className="h-3.5 w-3.5" />
                  Free Trial · {trialGwsRemaining} GW left
                </span>
                <span className="font-mono text-[10px] underline text-emerald-300">Upgrade</span>
              </div>
              <span className="font-mono text-[10px] text-slate-400">
                Auto-cancels after GW {trialEndGw}
              </span>
            </button>
          ) : (
            <div className="space-y-1.5">
              {canStartFreeTrial && (
                <button
                  type="button"
                  disabled={startingTrial}
                  onClick={handleStartFreeTrial}
                  className="flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-emerald-400 to-sky-400 hover:brightness-110 px-3.5 py-2.5 text-xs font-bold text-slate-950 shadow-lg shadow-emerald-500/15 transition-all disabled:opacity-60 cursor-pointer"
                >
                  <Gift className="h-3.5 w-3.5" />
                  {startingTrial ? 'Starting Trial...' : 'Start 4-GW Free Trial'}
                </button>
              )}
              <button
                type="button"
                onClick={handleOpenUpgradeFromSidebar}
                className={
                  canStartFreeTrial
                    ? 'flex w-full items-center justify-center gap-1.5 rounded-xl border border-slate-700/90 bg-slate-900/90 hover:bg-slate-800 px-3.5 py-2 text-[11px] font-semibold text-slate-200 transition-colors cursor-pointer'
                    : 'flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-emerald-400 to-sky-400 hover:brightness-110 px-3.5 py-2.5 text-xs font-bold text-slate-950 shadow-lg shadow-emerald-500/15 transition-all cursor-pointer'
                }
              >
                <Lock className="h-3.5 w-3.5" />
                {isTrialExpired ? 'Trial Ended · Upgrade Pro' : 'Upgrade to Pro · Season Pass'}
              </button>
            </div>
          )}
          <div className="flex items-center justify-between rounded-lg border border-slate-800/90 bg-slate-900/70 px-3 py-2 text-[11px]">
            <div className="min-w-0 pr-2">
              <p className="font-semibold text-slate-200 truncate">
                {authUser.fullName}
                {isAdmin && <span className="ml-1 font-mono text-emerald-400">· Admin</span>}
              </p>
              <p className="font-mono text-[10px] text-slate-400 truncate">{authUser.email}</p>
            </div>
            <div className="flex items-center gap-0.5 shrink-0">
              <button
                type="button"
                onClick={() => setAccountPrivacyOpen(true)}
                title="Account & Privacy (GDPR)"
                aria-label="Account and Privacy Controls"
                className="rounded-md p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white cursor-pointer"
              >
                <Settings className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={handleSignOut}
                title="Sign out"
                aria-label="Sign out"
                className="rounded-md p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white cursor-pointer"
              >
                <LogOut className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        </div>
      </aside>

      {/* MAIN CONTENT VIEWPORT */}
      <div className="flex-1 md:pl-64 flex flex-col min-w-0">
        {/* Compact Mobile Top Header (single row, <= 54px to respect mobile sticky cap) */}
        <header className="md:hidden sticky top-0 z-30 flex items-center justify-between gap-2 border-b border-slate-800/90 bg-[#070C18]/92 backdrop-blur-xl px-3.5 py-2 pt-safe">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="h-8 w-8 shrink-0 overflow-hidden rounded-lg border border-emerald-500/30 bg-slate-950 flex items-center justify-center shadow-sm shadow-emerald-950/60">
              {!crestImgError ? (
                <img
                  src={oracleCrestImg}
                  alt="FPL Oracle crest"
                  referrerPolicy="no-referrer"
                  onError={() => setCrestImgError(true)}
                  className="h-full w-full object-cover"
                />
              ) : (
                <Sparkles className="h-4 w-4 text-emerald-400" />
              )}
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <span className="font-display text-[15px] font-extrabold tracking-tight text-white truncate">
                  FPL Oracle
                </span>
                <span className="font-mono text-[11px] font-semibold text-emerald-400 whitespace-nowrap">
                  GW {bootstrap.currentGw}
                </span>
              </div>
              <p className="text-[11px] text-slate-400 truncate leading-tight">
                {manager.teamName}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {!isInstalled && isInstallable && (
              <button
                type="button"
                onClick={install}
                aria-label="Install app"
                className="flex h-10 w-10 items-center justify-center rounded-xl border border-slate-700/90 bg-slate-900/90 text-emerald-400 active:scale-95 transition-transform cursor-pointer"
              >
                <Download className="h-4 w-4" />
              </button>
            )}
            {canStartFreeTrial && (
              <button
                type="button"
                disabled={startingTrial}
                onClick={handleStartFreeTrial}
                className="inline-flex h-10 items-center gap-1 rounded-xl bg-gradient-to-r from-emerald-400 to-sky-400 px-3 text-xs font-extrabold text-slate-950 shadow-md shadow-emerald-500/20 whitespace-nowrap disabled:opacity-60 active:scale-95 transition-transform cursor-pointer"
              >
                <Gift className="h-3.5 w-3.5" />
                {startingTrial ? '...' : '4-GW Free'}
              </button>
            )}
            <button
              type="button"
              onClick={() => setMoreDrawerOpen(true)}
              aria-label="Open menu and tools"
              className={`inline-flex h-10 items-center justify-center gap-1.5 rounded-xl border px-3 text-xs font-bold whitespace-nowrap active:scale-95 transition-all cursor-pointer ${
                hasPaidPro
                  ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
                  : isTrialActive
                  ? 'border-sky-400/40 bg-sky-500/15 text-sky-300'
                  : 'border-slate-700/90 bg-slate-900/90 text-slate-100'
              }`}
            >
              {hasPaidPro ? 'Pro' : isTrialActive ? `Trial · ${trialGwsRemaining}w` : 'Menu'}
            </button>
          </div>
        </header>

        {/* Main Active Tab Viewport with pb-24 md:pb-8 so bottom bar never covers last table row */}
        <main className="flex-1 w-full max-w-[1220px] mx-auto px-3 sm:px-6 lg:px-8 pt-3.5 sm:pt-5 pb-24 md:pb-8">
          {/* Owner-Only New User / 4-GW Trial Test Controls (invisible to normal users) */}
          {isAdmin && (
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-400/35 bg-amber-950/35 px-3.5 py-2 text-xs">
              <div className="flex items-center gap-2 text-amber-200 min-w-0">
                <ShieldCheck className="h-4 w-4 text-amber-400 shrink-0" />
                <span className="font-semibold">
                  {isOwnerTestSandbox
                    ? `Test Mode: New User (${
                        isTrialActive
                          ? `Trial Active · ${trialGwsRemaining} GW left`
                          : isTrialExpired
                          ? 'Trial Expired / Auto-Cancelled'
                          : 'Free Tier · Eligible'
                      })`
                    : 'Admin Mode Active'}
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    setAdminInitialSection('promo');
                    setActiveTab('admin');
                  }}
                  className="inline-flex items-center gap-1 rounded-md border border-emerald-400/45 bg-emerald-500/15 hover:bg-emerald-500/25 px-2.5 py-1 text-[11px] font-semibold text-emerald-200 cursor-pointer"
                >
                  <Clapperboard className="h-3.5 w-3.5" />
                  Promo Reel Maker
                </button>
                {isOwnerTestSandbox ? (
                  <>
                    <button
                      type="button"
                      disabled={resettingTrial}
                      onClick={handleResetTrialForTest}
                      className="rounded-md border border-amber-400/40 bg-slate-900/90 hover:bg-slate-800 px-2.5 py-1 text-[11px] font-medium text-amber-200 disabled:opacity-60 cursor-pointer"
                    >
                      {resettingTrial ? 'Resetting...' : 'Reset to Fresh New User'}
                    </button>
                    {hasUsedTrial && (
                      <button
                        type="button"
                        onClick={() => {
                          setTrialNotice(null);
                          setTrialBannerDismissed(false);
                          setAdminTestGwOffset((prev) => (prev === 0 ? 4 : 0));
                        }}
                        className="rounded-md border border-sky-400/40 bg-sky-500/15 hover:bg-sky-500/25 px-2.5 py-1 text-[11px] font-medium text-sky-200 cursor-pointer"
                      >
                        {adminTestGwOffset === 0
                          ? 'Simulate +4 GWs (Test Auto-Cancel)'
                          : 'Back to Current GW'}
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => handleToggleAdminTestMode(false)}
                      className="rounded-md bg-amber-400 hover:bg-amber-300 px-2.5 py-1 text-[11px] font-bold text-slate-950 cursor-pointer"
                    >
                      Exit to Admin
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    onClick={() => handleToggleAdminTestMode(true)}
                    className="rounded-md bg-amber-400 hover:bg-amber-300 px-2.5 py-1 text-[11px] font-bold text-slate-950 cursor-pointer"
                  >
                    Switch to New User Test Mode
                  </button>
                )}
              </div>
            </div>
          )}

          {/* Live Deadline Countdown & Auto-Alerts */}
          <div className="mb-4">
            <DeadlineBanner
              bootstrap={bootstrap}
              manager={manager}
              playersById={playersById}
              onJumpToSim={() => setActiveTab('sim')}
              onOpenScoringRules={() => setScoringRulesOpen(true)}
            />
          </div>

          {/* 4-GW Free Trial Offer / Active Confirmation / Auto-Cancel Notice */}
          {trialNotice && (
            <div className="mb-4 flex items-center justify-between gap-3 rounded-xl border border-emerald-500/40 bg-emerald-500/12 px-4 py-2.5 text-xs text-emerald-200">
              <div className="flex items-center gap-2">
                <CheckCircle2 className="h-4 w-4 text-emerald-400 shrink-0" />
                <span>{trialNotice}</span>
              </div>
              <button
                type="button"
                onClick={() => setTrialNotice(null)}
                aria-label="Dismiss notice"
                className="rounded p-1 text-emerald-300 hover:text-white cursor-pointer shrink-0"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          )}

          {!trialNotice && canStartFreeTrial && !trialBannerDismissed && (
            <div className="mb-4 oracle-panel flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-xl border border-emerald-500/35 px-4 py-3">
              <div className="flex items-start sm:items-center gap-2.5 min-w-0">
                <div className="mt-0.5 sm:mt-0 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-emerald-400/35 bg-emerald-500/15 text-emerald-300">
                  <Gift className="h-4 w-4" />
                </div>
                <div className="min-w-0">
                  <p className="text-xs sm:text-sm font-semibold text-white">
                    New Manager Offer: Try Pro Free for 4 Gameweeks (GW {bootstrap.nextGw}–
                    {Math.min(38, bootstrap.nextGw + 3)})
                  </p>
                  <p className="text-[11px] text-slate-400">
                    Unlock AI Transfer Solver, Copilot, Rival Spy &amp; Wildcard Builder — no card needed, automatically cancels after 4 GWs.
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  disabled={startingTrial}
                  onClick={handleStartFreeTrial}
                  className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-gradient-to-r from-emerald-400 to-sky-400 hover:brightness-110 px-3.5 py-2 text-xs font-bold text-slate-950 shadow-md shadow-emerald-500/15 transition-all disabled:opacity-60 whitespace-nowrap cursor-pointer"
                >
                  <Gift className="h-3.5 w-3.5" />
                  {startingTrial ? 'Starting...' : 'Start 4-GW Free Trial'}
                </button>
                <button
                  type="button"
                  onClick={() => setTrialBannerDismissed(true)}
                  aria-label="Dismiss free trial banner"
                  className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white cursor-pointer"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>
          )}

          {!trialNotice && isTrialActive && trialGwsRemaining === 1 && !trialBannerDismissed && (
            <div className="mb-4 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 rounded-xl border border-amber-500/35 bg-amber-500/10 px-4 py-2.5 text-xs text-amber-200">
              <div className="flex items-center gap-2">
                <Clock className="h-4 w-4 text-amber-400 shrink-0" />
                <span>
                  Final Free Trial Gameweek (GW {trialEndGw}) — Pro access automatically cancels once GW {trialEndGw} finishes.
                </span>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={handleOpenUpgradeFromSidebar}
                  className="rounded-lg bg-amber-400 px-3 py-1.5 text-[11px] font-bold text-slate-950 hover:bg-amber-300 whitespace-nowrap cursor-pointer"
                >
                  Keep Pro Access
                </button>
                <button
                  type="button"
                  onClick={() => setTrialBannerDismissed(true)}
                  aria-label="Dismiss reminder"
                  className="rounded p-1 text-amber-300 hover:text-white cursor-pointer"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          )}

          {!trialNotice && isTrialExpired && !trialBannerDismissed && (
            <div className="mb-4 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 rounded-xl border border-slate-700 bg-slate-900/90 px-4 py-2.5 text-xs text-slate-300">
              <div className="flex items-center gap-2">
                <Lock className="h-4 w-4 text-sky-400 shrink-0" />
                <span>
                  Your 4-GW Free Trial (GW {trialStartGw}–{trialEndGw}) has ended and Pro was automatically cancelled. Upgrade anytime to continue.
                </span>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={handleOpenUpgradeFromSidebar}
                  className="rounded-lg bg-gradient-to-r from-emerald-400 to-sky-400 px-3 py-1.5 text-[11px] font-bold text-slate-950 hover:brightness-110 whitespace-nowrap cursor-pointer"
                >
                  Upgrade to Pro
                </button>
                <button
                  type="button"
                  onClick={() => setTrialBannerDismissed(true)}
                  aria-label="Dismiss expired trial notice"
                  className="rounded p-1 text-slate-400 hover:text-white cursor-pointer"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          )}

          <motion.div
            key={activeTab}
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
          >
            {activeTab === 'squad' && (
              <MySquadView
                bootstrap={bootstrap}
                manager={manager}
                livePicks={liveManagerPicks}
                userId={authUser.id}
                playersById={playersById}
                teamsById={teamsById}
                loadingManager={loadingManager}
                lookupError={lookupError}
                isPro={isPro}
                onRequestPro={handleRequestPro}
                onLookupManager={handleLookupManager}
                onSyncLive={handleSyncLive}
                onUpdatePicks={handleUpdatePicks}
                onOpenSim={() => setActiveTab('sim')}
              />
            )}

            {activeTab === 'live' && (
              <LiveBpsView
                bootstrap={bootstrap}
                manager={manager}
                playersById={playersById}
                teamsById={teamsById}
                onSyncLive={handleSyncLive}
              />
            )}

            {activeTab === 'ai' && (
              <AiPlannerView
                bootstrap={bootstrap}
                manager={manager}
                playersById={playersById}
                teamsById={teamsById}
                isPro={isPro}
                onRequestPro={handleRequestPro}
                onSyncLive={handleSyncLive}
              />
            )}

            {activeTab === 'sim' && (
              <TransferSimView
                bootstrap={bootstrap}
                manager={manager}
                playersById={playersById}
                teamsById={teamsById}
                isPro={isPro}
                onRequestPro={handleRequestPro}
              />
            )}

            {activeTab === 'scout' && (
              <ScoutPricesView
                bootstrap={bootstrap}
                teamsById={teamsById}
                ownedPlayerIds={ownedPlayerIds}
                userBank={manager.bank}
                isPro={isPro}
                onRequestPro={handleRequestPro}
              />
            )}

            {activeTab === 'leagues' && (
              <MiniLeaguesView
                bootstrap={bootstrap}
                manager={manager}
                playersById={playersById}
                teamsById={teamsById}
                isPro={isPro}
                onRequestPro={handleRequestPro}
                onSelectLeague={handleSelectLeague}
                loadingLeague={loadingLeague}
                leagueError={leagueError}
              />
            )}

            {activeTab === 'copilot' && (
              <CopilotView
                bootstrap={bootstrap}
                manager={manager}
                playersById={playersById}
                teamsById={teamsById}
                isPro={isPro}
                onRequestPro={handleRequestPro}
              />
            )}

            {activeTab === 'guide' && (
              <GuideAndPwaView onOpenUpgrade={handleOpenUpgradeFromSidebar} />
            )}

            {activeTab === 'admin' && isAdmin && (
              <AdminPanelView currentUser={authUser} initialSection={adminInitialSection} />
            )}
          </motion.div>

          {/* Legitimacy & Compliance Footer */}
          <footer className="mt-10 border-t border-slate-800/80 pt-5 text-xs text-slate-500 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="space-y-1">
              <p className="text-slate-400">
                Independent analytics tool. Not affiliated with the Premier League or Official Fantasy Premier League.
              </p>
              <p>
                Support:{' '}
                <a href="mailto:devbytehq247@gmail.com" className="text-slate-300 hover:text-white underline">
                  devbytehq247@gmail.com
                </a>{' '}
                · FPL Oracle
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-4 shrink-0">
              <button
                type="button"
                onClick={() => setLegalDoc('terms')}
                className="hover:text-slate-200 cursor-pointer"
              >
                Terms of Service
              </button>
              <button
                type="button"
                onClick={() => setLegalDoc('privacy')}
                className="hover:text-slate-200 cursor-pointer"
              >
                Privacy Policy
              </button>
              <button
                type="button"
                onClick={() => setLegalDoc('refund')}
                className="hover:text-slate-200 cursor-pointer"
              >
                Refund Policy (7-Day)
              </button>
              <button
                type="button"
                onClick={() => setAccountPrivacyOpen(true)}
                className="hover:text-slate-200 cursor-pointer"
              >
                Account &amp; Privacy
              </button>
            </div>
          </footer>
        </main>
      </div>

      {/* MOBILE FIXED 5-TAB THUMB DOCK (< 768px) */}
      <nav
        aria-label="Mobile navigation"
        className="md:hidden fixed bottom-0 inset-x-0 z-50 border-t border-slate-800/95 bg-[#070C18]/95 backdrop-blur-xl px-2 pt-1.5 pb-safe shadow-[0_-10px_30px_-10px_rgba(0,0,0,0.85)]"
      >
        <div className="grid grid-cols-5 gap-1">
          {mobileCoreTabs.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id && !moreDrawerOpen;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setActiveTab(item.id);
                  setMoreDrawerOpen(false);
                }}
                aria-current={active ? 'page' : undefined}
                className={`relative flex min-h-[48px] flex-col items-center justify-center rounded-xl px-1 py-1.5 transition-all active:scale-95 cursor-pointer ${
                  active
                    ? 'bg-emerald-500/14 text-emerald-300'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {active && (
                  <span className="absolute top-0.5 h-0.5 w-6 rounded-full bg-emerald-400" />
                )}
                <Icon className={`h-5 w-5 ${active ? 'text-emerald-400' : ''}`} />
                <span
                  className={`mt-1 text-[11px] leading-none truncate ${
                    active ? 'font-bold text-emerald-300' : 'font-medium'
                  }`}
                >
                  {item.shortLabel}
                </span>
              </button>
            );
          })}

          {/* More Drawer Trigger (Scout, Mini-Leagues, Copilot, Guide, Scoring Rules & Account) */}
          {(() => {
            const moreActive =
              moreDrawerOpen ||
              activeTab === 'scout' ||
              activeTab === 'leagues' ||
              activeTab === 'copilot' ||
              activeTab === 'guide' ||
              activeTab === 'admin';
            return (
              <button
                type="button"
                onClick={() => setMoreDrawerOpen((v) => !v)}
                aria-expanded={moreDrawerOpen}
                className={`relative flex min-h-[48px] flex-col items-center justify-center rounded-xl px-1 py-1.5 transition-all active:scale-95 cursor-pointer ${
                  moreActive
                    ? 'bg-sky-500/14 text-sky-300'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {moreActive && (
                  <span className="absolute top-0.5 h-0.5 w-6 rounded-full bg-sky-400" />
                )}
                <MoreHorizontal className={`h-5 w-5 ${moreActive ? 'text-sky-400' : ''}`} />
                <span
                  className={`mt-1 text-[11px] leading-none ${
                    moreActive ? 'font-bold text-sky-300' : 'font-medium'
                  }`}
                >
                  More
                </span>
              </button>
            );
          })()}
        </div>
      </nav>

      {/* MOBILE "MORE" NATIVE BOTTOM SHEET */}
      {moreDrawerOpen && (
        <div
          className="md:hidden fixed inset-0 z-50 flex items-end bg-black/75 backdrop-blur-sm"
          onClick={() => setMoreDrawerOpen(false)}
        >
          <div
            className="mobile-sheet-enter w-full max-h-[88vh] overflow-y-auto rounded-t-3xl border-t border-slate-700/90 bg-[#0B1222] px-4 pt-3 pb-safe shadow-2xl space-y-3.5"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Native Drag Handle */}
            <div className="mx-auto h-1.5 w-10 rounded-full bg-slate-700" />

            {/* Header + Manager Identity */}
            <div className="flex items-center justify-between gap-2 border-b border-slate-800/90 pb-3">
              <div className="min-w-0">
                <p className="font-display text-base font-extrabold text-white truncate">
                  {manager.teamName}
                </p>
                <p className="font-mono text-[11px] text-slate-400 tabular-nums truncate">
                  OR #{manager.overallRank.toLocaleString()} · £{manager.bank.toFixed(1)}m ITB · {manager.freeTransfers} FT
                </p>
              </div>
              <button
                type="button"
                onClick={() => setMoreDrawerOpen(false)}
                aria-label="Close menu"
                className="flex h-10 w-10 items-center justify-center rounded-xl border border-slate-800 bg-slate-900 text-slate-300 active:scale-95 cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {/* Bold 2-Column Tool Launcher Grid */}
            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => {
                  setActiveTab('scout');
                  setMoreDrawerOpen(false);
                }}
                className={`flex min-h-[64px] items-center gap-3 rounded-2xl border px-3.5 py-3 text-left transition-all active:scale-[0.98] cursor-pointer ${
                  activeTab === 'scout'
                    ? 'border-emerald-400/60 bg-emerald-500/14 text-white'
                    : 'border-slate-800 bg-slate-900/85 text-slate-100'
                }`}
              >
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-emerald-500/15 text-emerald-400">
                  <Search className="h-5 w-5" />
                </span>
                <div className="min-w-0">
                  <span className="block font-display text-sm font-bold leading-tight truncate">
                    Scout
                  </span>
                  <span className="block text-[11px] text-slate-400 truncate">Prices &amp; xP</span>
                </div>
              </button>

              <button
                type="button"
                onClick={() => {
                  setActiveTab('leagues');
                  setMoreDrawerOpen(false);
                }}
                className={`flex min-h-[64px] items-center gap-3 rounded-2xl border px-3.5 py-3 text-left transition-all active:scale-[0.98] cursor-pointer ${
                  activeTab === 'leagues'
                    ? 'border-emerald-400/60 bg-emerald-500/14 text-white'
                    : 'border-slate-800 bg-slate-900/85 text-slate-100'
                }`}
              >
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-amber-500/15 text-amber-400">
                  <Trophy className="h-5 w-5" />
                </span>
                <div className="min-w-0">
                  <span className="block font-display text-sm font-bold leading-tight truncate">
                    Leagues
                  </span>
                  <span className="block text-[11px] text-slate-400 truncate">Rival Spy</span>
                </div>
              </button>

              <button
                type="button"
                onClick={() => {
                  setActiveTab('copilot');
                  setMoreDrawerOpen(false);
                }}
                className={`flex min-h-[64px] items-center gap-3 rounded-2xl border px-3.5 py-3 text-left transition-all active:scale-[0.98] cursor-pointer ${
                  activeTab === 'copilot'
                    ? 'border-emerald-400/60 bg-emerald-500/14 text-white'
                    : 'border-slate-800 bg-slate-900/85 text-slate-100'
                }`}
              >
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-sky-500/15 text-sky-400">
                  <Bot className="h-5 w-5" />
                </span>
                <div className="min-w-0">
                  <span className="block font-display text-sm font-bold leading-tight truncate">
                    Copilot
                  </span>
                  <span className="block text-[11px] text-slate-400 truncate">AI Strategy</span>
                </div>
              </button>

              <button
                type="button"
                onClick={() => {
                  setActiveTab('guide');
                  setMoreDrawerOpen(false);
                }}
                className={`flex min-h-[64px] items-center gap-3 rounded-2xl border px-3.5 py-3 text-left transition-all active:scale-[0.98] cursor-pointer ${
                  activeTab === 'guide'
                    ? 'border-emerald-400/60 bg-emerald-500/14 text-white'
                    : 'border-slate-800 bg-slate-900/85 text-slate-100'
                }`}
              >
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-indigo-500/15 text-indigo-300">
                  <BookOpen className="h-5 w-5" />
                </span>
                <div className="min-w-0">
                  <span className="block font-display text-sm font-bold leading-tight truncate">
                    Guide
                  </span>
                  <span className="block text-[11px] text-slate-400 truncate">Install App</span>
                </div>
              </button>
            </div>

            {/* Points Rules Row */}
            <button
              type="button"
              onClick={() => {
                setScoringRulesOpen(true);
                setMoreDrawerOpen(false);
              }}
              className="flex min-h-[48px] w-full items-center justify-between gap-3 rounded-2xl border border-slate-800 bg-slate-900/80 px-4 py-3 text-left text-sm font-semibold text-white active:scale-[0.99] cursor-pointer"
            >
              <span className="flex items-center gap-3">
                <BookOpen className="h-4.5 w-4.5 text-emerald-400" />
                FPL Points &amp; Scoring Rules
              </span>
              <span className="font-mono text-xs text-slate-400">Open</span>
            </button>

            {isAdmin && (
              <button
                type="button"
                onClick={() => {
                  setActiveTab('admin');
                  setMoreDrawerOpen(false);
                }}
                className="flex min-h-[48px] w-full items-center gap-3 rounded-2xl border border-emerald-500/35 bg-emerald-950/35 px-4 py-3 text-left text-sm font-bold text-emerald-300 active:scale-[0.99] cursor-pointer"
              >
                <ShieldCheck className="h-4.5 w-4.5 text-emerald-400" />
                Admin Control Panel
              </button>
            )}

            {canStartFreeTrial && (
              <button
                type="button"
                disabled={startingTrial}
                onClick={handleStartFreeTrial}
                className="flex min-h-[48px] w-full items-center justify-center gap-2 rounded-2xl bg-gradient-to-r from-emerald-400 to-sky-400 px-4 py-3 text-sm font-extrabold text-slate-950 shadow-[0_8px_24px_-6px_rgba(16,185,129,0.5)] active:scale-[0.98] transition-all disabled:opacity-60 cursor-pointer"
              >
                <Gift className="h-4 w-4" />
                {startingTrial
                  ? 'Activating 4-GW Trial...'
                  : 'Start 4-GW Free Trial (Auto-cancels)'}
              </button>
            )}

            <button
              type="button"
              onClick={() => {
                setMoreDrawerOpen(false);
                handleOpenUpgradeFromSidebar();
              }}
              className={`flex min-h-[48px] w-full items-center justify-center gap-2 rounded-2xl px-4 py-3 text-sm font-bold cursor-pointer active:scale-[0.98] transition-all duration-150 ${
                hasPaidPro
                  ? 'border border-emerald-500/40 bg-emerald-600/20 text-emerald-300'
                  : isTrialActive
                  ? 'border border-sky-400/40 bg-sky-500/15 text-sky-300'
                  : canStartFreeTrial
                  ? 'border border-slate-700 bg-slate-900 text-slate-200 hover:bg-slate-800'
                  : 'bg-gradient-to-r from-emerald-500 to-sky-500 text-slate-950 shadow-[0_8px_24px_-6px_rgba(16,185,129,0.5)]'
              }`}
            >
              {hasPaidPro ? (
                <CheckCircle2 className="h-4 w-4" />
              ) : isTrialActive ? (
                <Clock className="h-4 w-4" />
              ) : (
                <Lock className="h-4 w-4" />
              )}
              {hasPaidPro
                ? 'Pro Pass Active — View Receipt'
                : isTrialActive
                ? `Free Trial Active (${trialGwsRemaining} GW left) — Upgrade`
                : isTrialExpired
                ? 'Trial Ended — Upgrade to Pro'
                : 'Upgrade to Pro · Season Pass'}
            </button>

            <div className="grid grid-cols-2 gap-2.5 pb-1">
              <button
                type="button"
                onClick={() => {
                  setMoreDrawerOpen(false);
                  setAccountPrivacyOpen(true);
                }}
                className="flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-slate-700/90 bg-slate-900 px-3 py-2.5 text-xs font-semibold text-slate-200 active:scale-95 cursor-pointer"
              >
                <Settings className="h-4 w-4" />
                Account
              </button>
              <button
                type="button"
                onClick={handleSignOut}
                className="flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-slate-700/90 bg-slate-900 px-3 py-2.5 text-xs font-semibold text-slate-200 active:scale-95 cursor-pointer"
              >
                <LogOut className="h-4 w-4" />
                Sign Out
              </button>
            </div>
          </div>
        </div>
      )}

      {/* OFFLINE CONNECTIVITY INDICATOR */}
      {!isOnline && (
        <div className="fixed bottom-16 md:bottom-4 right-4 z-50 flex items-center gap-2 rounded-lg border border-amber-500/40 bg-amber-950/95 px-3.5 py-2 text-xs font-medium text-amber-200 shadow-lg">
          <WifiOff className="h-3.5 w-3.5" />
          Offline Mode — Cached squad data active
        </div>
      )}

      {/* UPGRADE TO PRO & VERIFIED PAYMENT MODAL */}
      <UpgradeCheckoutModal
        open={upgradeOpen}
        userId={authUser.id}
        lockedFeatureContext={lockedContext}
        existingReceipt={proReceipt}
        defaultEmail={authUser.email}
        defaultName={authUser.fullName}
        canStartFreeTrial={canStartFreeTrial}
        isTrialActive={isTrialActive}
        isTrialExpired={isTrialExpired}
        trialEndGw={trialEndGw}
        trialGwsRemaining={trialGwsRemaining}
        nextGw={bootstrap.nextGw}
        startingTrial={startingTrial}
        onStartFreeTrial={handleStartFreeTrial}
        onClose={() => setUpgradeOpen(false)}
        onUnlocked={handleUnlockedPro}
        onCancelSubscription={handleCancelSubscription}
        onOpenLegal={(doc) => setLegalDoc(doc)}
      />

      {/* LEGAL & POLICY MODAL */}
      <LegalModal
        doc={legalDoc}
        onClose={() => setLegalDoc(null)}
        onOpenAccountPrivacy={() => setAccountPrivacyOpen(true)}
      />

      {/* GDPR ACCOUNT, REGION & PRIVACY CONTROLS MODAL */}
      <AccountPrivacyModal
        open={accountPrivacyOpen}
        user={authUser}
        receipt={proReceipt}
        onClose={() => setAccountPrivacyOpen(false)}
        onAccountDeleted={() => {
          setAccountPrivacyOpen(false);
          setAuthUser(null);
          setProReceipt(null);
          setAdminSkippedOnboarding(false);
        }}
      />

      {/* FPL POINTS DISTRIBUTION & SCORING RULES POPUP */}
      <ScoringRulesModal open={scoringRulesOpen} onClose={() => setScoringRulesOpen(false)} />
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <AppShell />
    </ErrorBoundary>
  );
}

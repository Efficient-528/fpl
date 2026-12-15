import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  ArrowLeftRight,
  BookOpen,
  Bot,
  CheckCircle2,
  Download,
  Lock,
  LogOut,
  MoreHorizontal,
  Search,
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
import type {
  AuthUser,
  BootstrapPayload,
  ManagerProfile,
  MiniLeagueData,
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
import { DeadlineBanner } from './components/DeadlineBanner.tsx';
import { onAuthStateChanged, signOut } from 'firebase/auth';
import { auth } from './firebase.ts';
import {
  ensureUserProfile,
  fetchUserConfirmedReceipt,
  subscribeUserProfile,
} from './services/firestoreService.ts';
import { AuthGateView } from './components/AuthGateView.tsx';
import { AdminPanelView } from './components/AdminPanelView.tsx';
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
  const [bootstrap, setBootstrap] = useState<BootstrapPayload>(INITIAL_BOOTSTRAP);
  const [manager, setManager] = useState<ManagerProfile>(() => buildFallbackManagerProfile(123456));
  const [loadingManager, setLoadingManager] = useState(false);
  const [lookupError, setLookupError] = useState<string | null>(null);
  const [loadingLeague, setLoadingLeague] = useState(false);
  const [leagueError, setLeagueError] = useState<string | null>(null);
  const [moreDrawerOpen, setMoreDrawerOpen] = useState(false);

  // Permanent Firebase Auth + Firestore user state
  const [authLoading, setAuthLoading] = useState(true);
  const [authUser, setAuthUser] = useState<AuthUser | null>(null);
  const [proReceipt, setProReceipt] = useState<PaymentReceipt | null>(null);
  const [adminSkippedOnboarding, setAdminSkippedOnboarding] = useState(false);

  const [upgradeOpen, setUpgradeOpen] = useState(false);
  const [lockedContext, setLockedContext] = useState<string | null>(null);
  const [legalDoc, setLegalDoc] = useState<LegalDocType | null>(null);
  const [crestImgError, setCrestImgError] = useState(false);

  const isPro = Boolean(authUser?.isPro || proReceipt);
  const isAdmin = authUser?.role === 'admin';
  const isOnline = useOnlineStatus();
  const { isInstallable, isInstalled, install } = usePWAInstall();

  const fetchBootstrap = useCallback(async (force = false) => {
    try {
      const url = force ? '/api/fpl/bootstrap?force=1' : '/api/fpl/bootstrap';
      const res = await fetch(url, { cache: 'no-store' });
      if (!res.ok) return;
      const data = (await res.json()) as BootstrapPayload;
      if (data && Array.isArray(data.teams) && Array.isArray(data.players) && data.players.length > 0) {
        setBootstrap(data);
      }
    } catch {
      // Keep fallback data smoothly
    }
  }, []);

  // Always auto-update from official Premier League API on open, tab focus, and every 2 minutes
  useEffect(() => {
    let lastAutoSync = Date.now();
    fetchBootstrap(true);

    const triggerFreshSync = () => {
      if (document.visibilityState !== 'visible') return;
      if (Date.now() - lastAutoSync < 30_000) return;
      lastAutoSync = Date.now();
      fetchBootstrap(true);
    };

    const intervalId = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        lastAutoSync = Date.now();
        fetchBootstrap(true);
      }
    }, 120_000);

    document.addEventListener('visibilitychange', triggerFreshSync);
    window.addEventListener('focus', triggerFreshSync);

    return () => {
      window.clearInterval(intervalId);
      document.removeEventListener('visibilitychange', triggerFreshSync);
      window.removeEventListener('focus', triggerFreshSync);
    };
  }, [fetchBootstrap]);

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
      const res = await fetch(`/api/fpl/manager/${managerId}`);
      const data = (await res.json()) as ManagerProfile & { error?: string };
      if (!res.ok || data.error) {
        setLookupError(data.error || 'Could not load that Manager ID.');
        return;
      }
      setManager(data);
    } catch {
      setManager(buildFallbackManagerProfile(managerId));
    } finally {
      setLoadingManager(false);
    }
  }, []);

  const handleSelectLeague = useCallback(async (leagueId: number) => {
    setLoadingLeague(true);
    setLeagueError(null);
    try {
      const res = await fetch(`/api/fpl/league/${leagueId}`, { cache: 'no-store' });
      const data = (await res.json()) as { miniLeague?: MiniLeagueData; error?: string };
      if (!res.ok || !data.miniLeague) {
        setLeagueError(data.error || 'Could not load standings for that league.');
        return;
      }
      setManager((prev) => ({
        ...prev,
        miniLeague: data.miniLeague!,
      }));
    } catch {
      setLeagueError('Network error while loading that league. Please try again.');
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

  const handleTeamConfirmed = useCallback((updatedUser: AuthUser, profile: ManagerProfile) => {
    setAuthUser(updatedUser);
    setManager(profile);
    setActiveTab('squad');
  }, []);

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
    { id: 'ai', label: 'AI & Chip Adviser', shortLabel: 'AI/Chips', icon: Sparkles, primaryMobile: true },
    { id: 'sim', label: 'Transfer Sim', shortLabel: 'Sim', icon: ArrowLeftRight, primaryMobile: true },
    { id: 'scout', label: 'Scout & Prices', shortLabel: 'Scout', icon: Search, primaryMobile: true },
    { id: 'leagues', label: 'Mini-Leagues', shortLabel: 'Leagues', icon: Trophy, primaryMobile: true },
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
    <div className="min-h-screen bg-[#0B1120] text-slate-100 flex">
      {/* DESKTOP FIXED LEFT SIDEBAR (hidden on mobile < 768px) */}
      <aside className="hidden md:flex md:w-64 md:flex-col md:fixed md:inset-y-0 border-r border-slate-800/90 bg-[#0D1425] z-30">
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
        <div className="mx-3 mt-3 rounded-lg border border-slate-800/90 bg-slate-900/70 px-3 py-2.5">
          <p className="text-xs font-semibold text-white truncate">{manager.teamName}</p>
          <div className="mt-1 flex items-center justify-between text-[11px] text-slate-400">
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
                className={`flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors whitespace-nowrap cursor-pointer ${
                  active
                    ? 'bg-emerald-500/12 text-white ring-1 ring-inset ring-emerald-500/25'
                    : 'text-slate-400 hover:bg-slate-800/40 hover:text-slate-200'
                }`}
              >
                <Icon className={`h-4 w-4 shrink-0 ${active ? 'text-emerald-400' : 'text-slate-400'}`} />
                <span className="truncate">{item.label}</span>
              </button>
            );
          })}
        </nav>

        {/* Bottom Sidebar: PWA Quick Install + Single Persistent Upgrade CTA (Indigo accent) */}
        <div className="border-t border-slate-800/80 p-3.5 space-y-2.5">
          {!isInstalled && isInstallable && (
            <button
              type="button"
              onClick={install}
              className="flex w-full items-center justify-center gap-2 rounded-lg border border-slate-700 bg-slate-800/80 hover:bg-slate-700 px-3 py-2 text-xs font-medium text-slate-200 transition-colors cursor-pointer"
            >
              <Download className="h-3.5 w-3.5 text-emerald-400" />
              Install Web App
            </button>
          )}

          {isPro ? (
            <button
              type="button"
              onClick={handleOpenUpgradeFromSidebar}
              className="flex w-full items-center justify-between rounded-lg border border-emerald-500/35 bg-emerald-500/15 px-3.5 py-2.5 text-xs font-semibold text-emerald-300 hover:bg-emerald-500/20 transition-colors cursor-pointer"
            >
              <span className="inline-flex items-center gap-1.5">
                <CheckCircle2 className="h-4 w-4" />
                Pro Pass Active
              </span>
              <span className="font-mono text-[10px] underline">Receipt</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={handleOpenUpgradeFromSidebar}
              className="flex w-full items-center justify-center gap-2 rounded-lg bg-indigo-600/90 hover:bg-indigo-500 border border-indigo-400/30 px-3.5 py-2.5 text-xs font-semibold text-white transition-colors cursor-pointer"
            >
              <Lock className="h-3.5 w-3.5" />
              Upgrade to Pro (₦1,000/mo)
            </button>
          )}
          <div className="flex items-center justify-between rounded-lg border border-slate-800/90 bg-slate-900/70 px-3 py-2 text-[11px]">
            <div className="min-w-0 pr-2">
              <p className="font-semibold text-slate-200 truncate">
                {authUser.fullName}
                {isAdmin && <span className="ml-1 font-mono text-emerald-400">· Admin</span>}
              </p>
              <p className="font-mono text-[10px] text-slate-400 truncate">{authUser.email}</p>
            </div>
            <button
              type="button"
              onClick={handleSignOut}
              title="Sign out"
              aria-label="Sign out"
              className="rounded-md p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white shrink-0 cursor-pointer"
            >
              <LogOut className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      </aside>

      {/* MAIN CONTENT VIEWPORT */}
      <div className="flex-1 md:pl-64 flex flex-col min-w-0 bg-[radial-gradient(ellipse_at_top,_rgba(16,185,129,0.08),_transparent_52%)]">
        {/* Compact Mobile Top Header (single row, <= 56px to respect mobile sticky cap) */}
        <header className="md:hidden sticky top-0 z-30 flex items-center justify-between border-b border-slate-800 bg-[#0D1425]/95 backdrop-blur px-4 py-3">
          <div className="flex items-center gap-2.5">
            <span className="font-display text-base font-extrabold text-white whitespace-nowrap">
              FPL Oracle
            </span>
            <span className="font-mono text-[11px] text-slate-400 whitespace-nowrap">
              GW {bootstrap.currentGw}
            </span>
          </div>
          <div className="flex items-center gap-2">
            {!isInstalled && isInstallable && (
              <button
                type="button"
                onClick={install}
                aria-label="Install app"
                className="rounded-lg border border-slate-700 bg-slate-800/80 p-1.5 text-emerald-400 cursor-pointer"
              >
                <Download className="h-4 w-4" />
              </button>
            )}
            <button
              type="button"
              onClick={() => setMoreDrawerOpen(true)}
              className="rounded-lg border border-slate-700 bg-slate-800/80 px-2.5 py-1 text-xs font-medium text-slate-200 whitespace-nowrap cursor-pointer"
            >
              {isPro ? 'Pro Active' : 'Menu'}
            </button>
          </div>
        </header>

        {/* Main Active Tab Viewport with pb-24 md:pb-8 so bottom bar never covers last table row */}
        <main className="flex-1 w-full max-w-[1220px] mx-auto px-4 sm:px-6 lg:px-8 pt-5 pb-24 md:pb-8">
          {/* Live Deadline Countdown & Auto-Alerts */}
          <div className="mb-4">
            <DeadlineBanner
              bootstrap={bootstrap}
              manager={manager}
              playersById={playersById}
              onJumpToSim={() => setActiveTab('sim')}
            />
          </div>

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
                playersById={playersById}
                teamsById={teamsById}
                loadingManager={loadingManager}
                lookupError={lookupError}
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
              />
            )}

            {activeTab === 'leagues' && (
              <MiniLeaguesView
                bootstrap={bootstrap}
                manager={manager}
                playersById={playersById}
                teamsById={teamsById}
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
              <AdminPanelView currentUser={authUser} />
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
                <a href="mailto:dahagames72@gmail.com" className="text-slate-300 hover:text-white underline">
                  dahagames72@gmail.com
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
            </div>
          </footer>
        </main>
      </div>

      {/* MOBILE FIXED BOTTOM NAVIGATION BAR (< 768px) */}
      <nav
        aria-label="Mobile navigation"
        className="md:hidden fixed bottom-0 inset-x-0 z-50 bg-slate-950/95 backdrop-blur border-t border-slate-800 px-1 py-1.5"
      >
        <div className="grid grid-cols-7 gap-0.5">
          {mobileCoreTabs.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setActiveTab(item.id);
                  setMoreDrawerOpen(false);
                }}
                className={`flex flex-col items-center justify-center rounded-lg py-1.5 transition-colors cursor-pointer ${
                  active ? 'text-emerald-400' : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                <Icon className="h-4.5 w-4.5" />
                <span className="mt-0.5 text-[10px] font-medium leading-none truncate">
                  {item.shortLabel}
                </span>
              </button>
            );
          })}

          {/* More Drawer Trigger (Copilot, Guide/Install App, Pro/Billing) */}
          <button
            type="button"
            onClick={() => setMoreDrawerOpen((v) => !v)}
            className={`flex flex-col items-center justify-center rounded-lg py-1.5 transition-colors cursor-pointer ${
              moreDrawerOpen || activeTab === 'copilot' || activeTab === 'guide'
                ? 'text-sky-400'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <MoreHorizontal className="h-4.5 w-4.5" />
            <span className="mt-0.5 text-[10px] font-medium leading-none">More</span>
          </button>
        </div>
      </nav>

      {/* MOBILE "MORE" DRAWER MENU */}
      {moreDrawerOpen && (
        <div
          className="md:hidden fixed inset-0 z-50 flex items-end bg-black/70 backdrop-blur-sm"
          onClick={() => setMoreDrawerOpen(false)}
        >
          <div
            className="w-full rounded-t-2xl border-t border-slate-700 bg-[#0F172A] p-5 space-y-3"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-slate-800 pb-3">
              <span className="font-display text-sm font-bold text-white">More Tools &amp; Account</span>
              <button
                type="button"
                onClick={() => setMoreDrawerOpen(false)}
                className="rounded-lg p-1 text-slate-400 hover:text-white cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <button
              type="button"
              onClick={() => {
                setActiveTab('copilot');
                setMoreDrawerOpen(false);
              }}
              className="flex w-full items-center gap-3 rounded-lg border border-slate-800 bg-slate-900/80 px-4 py-3 text-left text-sm font-medium text-white cursor-pointer"
            >
              <Bot className="h-4.5 w-4.5 text-emerald-400" />
              FPL Copilot (AI Chat)
            </button>

            <button
              type="button"
              onClick={() => {
                setActiveTab('guide');
                setMoreDrawerOpen(false);
              }}
              className="flex w-full items-center gap-3 rounded-lg border border-slate-800 bg-slate-900/80 px-4 py-3 text-left text-sm font-medium text-white cursor-pointer"
            >
              <BookOpen className="h-4.5 w-4.5 text-sky-400" />
              Guide &amp; Install Web App
            </button>

            {isAdmin && (
              <button
                type="button"
                onClick={() => {
                  setActiveTab('admin');
                  setMoreDrawerOpen(false);
                }}
                className="flex w-full items-center gap-3 rounded-lg border border-emerald-500/30 bg-emerald-950/30 px-4 py-3 text-left text-sm font-semibold text-emerald-300 cursor-pointer"
              >
                <ShieldCheck className="h-4.5 w-4.5 text-emerald-400" />
                Admin Control Panel
              </button>
            )}

            <button
              type="button"
              onClick={() => {
                setMoreDrawerOpen(false);
                handleOpenUpgradeFromSidebar();
              }}
              className={`flex w-full items-center justify-center gap-2 rounded-lg px-4 py-3 text-sm font-semibold text-white cursor-pointer ${
                isPro
                  ? 'border border-emerald-500/40 bg-emerald-600/20 text-emerald-300'
                  : 'bg-indigo-600/90 hover:bg-indigo-500 border border-indigo-400/30'
              }`}
            >
              {isPro ? <CheckCircle2 className="h-4 w-4" /> : <Lock className="h-4 w-4" />}
              {isPro ? 'Pro Pass Active — View Receipt' : 'Upgrade to Pro (₦1,000/mo)'}
            </button>

            <button
              type="button"
              onClick={handleSignOut}
              className="flex w-full items-center justify-center gap-2 rounded-lg border border-slate-700 bg-slate-900 px-4 py-2.5 text-xs font-medium text-slate-300 hover:text-white cursor-pointer"
            >
              <LogOut className="h-4 w-4" />
              Sign Out ({authUser.email})
            </button>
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
        onClose={() => setUpgradeOpen(false)}
        onUnlocked={handleUnlockedPro}
        onCancelSubscription={handleCancelSubscription}
        onOpenLegal={(doc) => setLegalDoc(doc)}
      />

      {/* LEGAL & POLICY MODAL */}
      <LegalModal doc={legalDoc} onClose={() => setLegalDoc(null)} />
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

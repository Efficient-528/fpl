import React, { useState } from 'react';
import { signInWithPopup } from 'firebase/auth';
import {
  CheckCircle2,
  Loader2,
  LogOut,
  Search,
  ShieldCheck,
  Sparkles,
  Trophy,
  UserCheck,
} from 'lucide-react';
import { auth, googleProvider } from '../firebase.ts';
import { saveConfirmedFplTeam } from '../services/firestoreService.ts';
import type { AuthUser, ManagerProfile } from '../types/fpl.ts';
import oracleCrestImg from '../assets/images/oracle_tactical_crest_1797342950111.jpg';
import stadiumBannerImg from '../assets/images/stadium_analytics_banner_1797342946274.jpg';

interface AuthGateViewProps {
  authUser: AuthUser | null;
  authLoading: boolean;
  seasonLabel: string;
  currentGw: number;
  onTeamConfirmed: (updatedUser: AuthUser, profile: ManagerProfile) => void;
  onAdminSkipToDashboard: () => void;
  onSignOut: () => void;
}

export const AuthGateView: React.FC<AuthGateViewProps> = ({
  authUser,
  authLoading,
  seasonLabel,
  currentGw,
  onTeamConfirmed,
  onAdminSkipToDashboard,
  onSignOut,
}) => {
  const [signingIn, setSigningIn] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [bannerError, setBannerError] = useState(false);
  const [crestError, setCrestError] = useState(false);

  // Step 2: FPL Manager ID lookup & confirmation state
  const [fplIdInput, setFplIdInput] = useState('');
  const [lookingUpTeam, setLookingUpTeam] = useState(false);
  const [previewProfile, setPreviewProfile] = useState<ManagerProfile | null>(null);
  const [confirmingTeam, setConfirmingTeam] = useState(false);

  const handleGoogleSignIn = async () => {
    setErrorMsg(null);
    setSigningIn(true);
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to sign in with Google.';
      if (msg.includes('popup-closed-by-user')) {
        setErrorMsg('Sign-in popup was closed. Click the button again to continue.');
      } else {
        setErrorMsg(msg);
      }
    } finally {
      setSigningIn(false);
    }
  };

  const handleLookupTeam = async (explicitId?: string) => {
    const raw = (explicitId ?? fplIdInput).trim();
    if (!/^\d{1,10}$/.test(raw)) {
      setErrorMsg('Please enter a valid numeric FPL Manager ID (e.g. 123456).');
      return;
    }
    setFplIdInput(raw);
    setErrorMsg(null);
    setLookingUpTeam(true);
    try {
      const res = await fetch(`/api/fpl/manager/${encodeURIComponent(raw)}`);
      const data = (await res.json()) as ManagerProfile & { error?: string };
      if (!res.ok || !data.id) {
        throw new Error(data.error || 'Could not find an FPL team with that Manager ID.');
      }
      setPreviewProfile(data);
    } catch (err) {
      setPreviewProfile(null);
      setErrorMsg(err instanceof Error ? err.message : 'Unable to look up that FPL Manager ID.');
    } finally {
      setLookingUpTeam(false);
    }
  };

  const handleConfirmTeam = async () => {
    if (!previewProfile || !authUser) return;
    setConfirmingTeam(true);
    setErrorMsg(null);
    try {
      await saveConfirmedFplTeam(authUser.id, previewProfile);
      const updatedUser: AuthUser = {
        ...authUser,
        fplManagerId: previewProfile.id,
        fplTeamName: previewProfile.teamName,
        fplManagerName: previewProfile.managerName,
      };
      onTeamConfirmed(updatedUser, previewProfile);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to save your FPL team.');
    } finally {
      setConfirmingTeam(false);
    }
  };

  const isStep2 = Boolean(authUser);

  return (
    <div className="min-h-screen bg-[#0B1120] text-slate-100 bg-[radial-gradient(ellipse_at_top,_rgba(16,185,129,0.10),_transparent_55%)] flex flex-col justify-center px-4 py-8 sm:px-6 lg:px-8">
      <div className="mx-auto w-full max-w-5xl">
        {/* Clean Brand Header */}
        <div className="mb-6 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="h-10 w-10 overflow-hidden rounded-xl border border-slate-700 bg-slate-950 flex items-center justify-center">
              {!crestError ? (
                <img
                  src={oracleCrestImg}
                  alt="FPL Oracle crest"
                  referrerPolicy="no-referrer"
                  onError={() => setCrestError(true)}
                  className="h-full w-full object-cover"
                />
              ) : (
                <Sparkles className="h-5 w-5 text-emerald-400" />
              )}
            </div>
            <div>
              <span className="block font-display text-lg font-extrabold tracking-tight text-white">
                FPL Oracle
              </span>
              <span className="block font-mono text-xs text-slate-400">
                {seasonLabel} · GW {currentGw}
              </span>
            </div>
          </div>

          {isStep2 && authUser && (
            <div className="flex items-center gap-3 text-xs">
              <span className="hidden sm:inline text-slate-400">{authUser.email}</span>
              <button
                type="button"
                onClick={onSignOut}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 hover:bg-slate-800 px-3 py-1.5 text-xs font-medium text-slate-300 cursor-pointer"
              >
                <LogOut className="h-3.5 w-3.5" />
                Sign Out
              </button>
            </div>
          )}
        </div>

        {/* 2-Column Balanced Split */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
          {/* LEFT PANEL: Editorial Visual & Step Progress */}
          <div className="lg:col-span-5 rounded-2xl border border-slate-800 bg-[#0F172A] overflow-hidden flex flex-col">
            <div className="relative h-44 sm:h-52 w-full bg-slate-900 shrink-0">
              {!bannerError && (
                <img
                  src={stadiumBannerImg}
                  alt="Premier League stadium floodlights"
                  referrerPolicy="no-referrer"
                  onError={() => setBannerError(true)}
                  className="h-full w-full object-cover opacity-55"
                />
              )}
              <div className="absolute inset-0 bg-gradient-to-t from-[#0F172A] via-[#0F172A]/60 to-transparent" />
              <div className="absolute inset-x-0 bottom-0 p-5">
                <p className="text-xs font-medium text-emerald-300">
                  Verified Manager Access · Cloud Synced
                </p>
                <h1 className="mt-1 font-display text-2xl font-extrabold text-white leading-tight [text-wrap:balance]">
                  {isStep2
                    ? 'Confirm your Fantasy Premier League squad'
                    : 'Your personal FPL command center'}
                </h1>
              </div>
            </div>

            <div className="p-5 sm:p-6 flex-1 flex flex-col justify-between space-y-5">
              {/* 2-Step Verification Journey */}
              <div className="space-y-4">
                <div className="flex items-start gap-3">
                  <div
                    className={`mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full font-mono text-xs font-bold ${
                      isStep2
                        ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                        : 'bg-sky-500 text-slate-950'
                    }`}
                  >
                    {isStep2 ? <CheckCircle2 className="h-4 w-4" /> : '1'}
                  </div>
                  <div>
                    <p className="text-sm font-semibold text-white">Sign in with your Google email</p>
                    <p className="text-xs text-slate-400">
                      Protects your FPL squad, Pro pass, and verified payment receipts permanently across devices.
                    </p>
                  </div>
                </div>

                <div className="flex items-start gap-3">
                  <div
                    className={`mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full font-mono text-xs font-bold ${
                      isStep2
                        ? 'bg-sky-500 text-slate-950'
                        : 'bg-slate-800 text-slate-400 border border-slate-700'
                    }`}
                  >
                    2
                  </div>
                  <div>
                    <p className="text-sm font-semibold text-white">Verify your FPL Manager ID</p>
                    <p className="text-xs text-slate-400">
                      Confirm your official FPL team name and rank once — saved to your account for future visits.
                    </p>
                  </div>
                </div>
              </div>

              <div className="border-t border-slate-800 pt-4 text-xs text-slate-400 space-y-1">
                <p className="text-slate-300 font-medium">Zero FPL password required</p>
                <p>
                  FPL Oracle reads only your public Fantasy Premier League Manager ID — we never ask for your
                  official Premier League password.
                </p>
              </div>
            </div>
          </div>

          {/* RIGHT PANEL: STEP 1 (GOOGLE SIGN-IN) OR STEP 2 (FPL TEAM CONFIRMATION) */}
          <div className="lg:col-span-7 rounded-2xl border border-slate-800 bg-[#11192C] p-6 sm:p-8 flex flex-col justify-center">
            {authLoading ? (
              <div className="py-12 text-center space-y-3">
                <Loader2 className="mx-auto h-7 w-7 animate-spin text-emerald-400" />
                <p className="text-sm font-medium text-slate-300">Checking your account session...</p>
              </div>
            ) : !isStep2 ? (
              <div className="space-y-6">
                <div>
                  <h2 className="font-display text-2xl font-bold text-white">
                    Sign In to FPL Oracle
                  </h2>
                  <p className="mt-1.5 text-sm text-slate-400 leading-relaxed">
                    Continue with your verified Google email to create your manager account or sign back in.
                    Your FPL team ID and Pro status stay saved permanently.
                  </p>
                </div>

                {errorMsg && (
                  <div className="rounded-lg border border-rose-500/40 bg-rose-950/40 px-3.5 py-2.5 text-xs text-rose-200">
                    {errorMsg}
                  </div>
                )}

                <button
                  type="button"
                  onClick={handleGoogleSignIn}
                  disabled={signingIn}
                  className="w-full inline-flex items-center justify-center gap-3 rounded-xl bg-white hover:bg-slate-100 px-5 py-3.5 text-sm font-bold text-slate-950 transition-colors disabled:opacity-60 cursor-pointer"
                >
                  {signingIn ? (
                    <Loader2 className="h-4.5 w-4.5 animate-spin text-slate-700" />
                  ) : (
                    <svg className="h-4.5 w-4.5" viewBox="0 0 24 24" aria-hidden="true">
                      <path
                        fill="#4285F4"
                        d="M23.745 12.27c0-.79-.07-1.54-.19-2.27h-11.3v4.51h6.47c-.29 1.48-1.14 2.73-2.4 3.58v3h3.86c2.26-2.09 3.56-5.17 3.56-8.82z"
                      />
                      <path
                        fill="#34A853"
                        d="M12.255 24c3.24 0 5.95-1.08 7.93-2.91l-3.86-3c-1.08.72-2.45 1.16-4.07 1.16-3.13 0-5.78-2.11-6.73-4.96h-3.98v3.09C3.515 21.3 7.565 24 12.255 24z"
                      />
                      <path
                        fill="#FBBC05"
                        d="M5.525 14.29c-.25-.72-.38-1.49-.38-2.29s.14-1.57.38-2.29V6.62h-3.98a11.86 11.86 0 000 10.76l3.98-3.09z"
                      />
                      <path
                        fill="#EA4335"
                        d="M12.255 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C18.205 1.19 15.495 0 12.255 0c-4.69 0-8.74 2.7-10.71 6.62l3.98 3.09c.95-2.85 3.6-4.96 6.73-4.96z"
                      />
                    </svg>
                  )}
                  {signingIn ? 'Opening Google Sign-In...' : 'Continue with Google'}
                </button>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 border-t border-slate-800 pt-5 text-xs">
                  <div>
                    <p className="font-semibold text-white">Verified Email</p>
                    <p className="mt-0.5 text-slate-400">
                      Instant one-tap login with zero forgotten passwords.
                    </p>
                  </div>
                  <div>
                    <p className="font-semibold text-white">Permanent Pro Sync</p>
                    <p className="mt-0.5 text-slate-400">
                      Paid passes stay locked to your account across devices.
                    </p>
                  </div>
                  <div>
                    <p className="font-semibold text-white">Live Squad Import</p>
                    <p className="mt-0.5 text-slate-400">
                      Link your FPL ID right after signing in to unlock analytics.
                    </p>
                  </div>
                </div>
              </div>
            ) : (
              /* STEP 2: FPL MANAGER ID LOOKUP & TEAM CONFIRMATION */
              <div className="space-y-5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="text-xs font-medium text-emerald-400">
                      Signed in as {authUser?.fullName}
                      {authUser?.role === 'admin' && ' · Admin Account'}
                    </p>
                    <h2 className="mt-1 font-display text-xl font-bold text-white">
                      Enter &amp; Confirm Your FPL Manager ID
                    </h2>
                  </div>
                  {authUser?.role === 'admin' && (
                    <button
                      type="button"
                      onClick={onAdminSkipToDashboard}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-500/40 bg-emerald-500/15 hover:bg-emerald-500/25 px-3 py-1.5 text-xs font-semibold text-emerald-300 cursor-pointer"
                    >
                      <ShieldCheck className="h-3.5 w-3.5" />
                      Open Admin Panel Directly
                    </button>
                  )}
                </div>

                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    handleLookupTeam();
                  }}
                  className="space-y-3"
                >
                  <label className="block text-xs font-medium text-slate-300">
                    Public FPL Manager ID
                  </label>
                  <div className="flex flex-col sm:flex-row gap-2.5">
                    <input
                      type="text"
                      inputMode="numeric"
                      value={fplIdInput}
                      onChange={(e) => setFplIdInput(e.target.value.replace(/[^\d]/g, ''))}
                      placeholder="e.g. 123456"
                      className="flex-1 rounded-lg border border-slate-700 bg-slate-950 px-3.5 py-2.5 font-mono text-sm text-white placeholder:text-slate-500 focus:border-sky-400 focus:outline-none"
                    />
                    <button
                      type="submit"
                      disabled={lookingUpTeam}
                      className="inline-flex items-center justify-center gap-2 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 px-4 py-2.5 text-xs font-semibold text-white whitespace-nowrap disabled:opacity-60 cursor-pointer"
                    >
                      {lookingUpTeam ? (
                        <Loader2 className="h-4 w-4 animate-spin" />
                      ) : (
                        <Search className="h-4 w-4 text-sky-400" />
                      )}
                      {lookingUpTeam ? 'Looking Up...' : 'Find My Team'}
                    </button>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-400">
                    <span>Try sample ID:</span>
                    {['123456', '482910'].map((sampleId) => (
                      <button
                        key={sampleId}
                        type="button"
                        onClick={() => handleLookupTeam(sampleId)}
                        className="font-mono text-sky-400 hover:text-sky-300 underline cursor-pointer"
                      >
                        #{sampleId}
                      </button>
                    ))}
                    <span aria-hidden="true">·</span>
                    <span>
                      Find yours on FPL site → Points → URL <span className="font-mono">/entry/YOUR_ID/</span>
                    </span>
                  </div>
                </form>

                {errorMsg && (
                  <div className="rounded-lg border border-rose-500/40 bg-rose-950/40 px-3.5 py-2.5 text-xs text-rose-200">
                    {errorMsg}
                  </div>
                )}

                {previewProfile ? (
                  <div className="rounded-xl border border-emerald-500/35 bg-slate-950/80 p-5 space-y-4">
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <p className="text-xs font-medium text-emerald-400 flex items-center gap-1.5">
                          <UserCheck className="h-3.5 w-3.5" />
                          Team Found — Please Confirm
                        </p>
                        <h3 className="mt-1 font-display text-lg font-bold text-white">
                          {previewProfile.teamName}
                        </h3>
                        <p className="text-xs text-slate-400">
                          Manager: <strong className="text-slate-200">{previewProfile.managerName}</strong> · ID{' '}
                          <span className="font-mono text-slate-300">#{previewProfile.id}</span>
                        </p>
                      </div>
                      <Trophy className="h-5 w-5 text-amber-400 shrink-0" />
                    </div>

                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs">
                      <div className="rounded-lg border border-slate-800 bg-[#11192C] p-2.5">
                        <span className="block text-[11px] text-slate-400">Overall Rank</span>
                        <span className="font-mono font-bold text-emerald-400 tabular-nums">
                          #{previewProfile.overallRank.toLocaleString()}
                        </span>
                      </div>
                      <div className="rounded-lg border border-slate-800 bg-[#11192C] p-2.5">
                        <span className="block text-[11px] text-slate-400">Total Points</span>
                        <span className="font-mono font-bold text-white tabular-nums">
                          {previewProfile.overallPoints.toLocaleString()}
                        </span>
                      </div>
                      <div className="rounded-lg border border-slate-800 bg-[#11192C] p-2.5">
                        <span className="block text-[11px] text-slate-400">GW Points</span>
                        <span className="font-mono font-bold text-sky-300 tabular-nums">
                          {previewProfile.gameweekPoints}
                        </span>
                      </div>
                      <div className="rounded-lg border border-slate-800 bg-[#11192C] p-2.5">
                        <span className="block text-[11px] text-slate-400">Squad Value</span>
                        <span className="font-mono font-bold text-white tabular-nums">
                          £{previewProfile.teamValue.toFixed(1)}m
                        </span>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={handleConfirmTeam}
                      disabled={confirmingTeam}
                      className="w-full inline-flex items-center justify-center gap-2 rounded-lg bg-emerald-500 hover:bg-emerald-400 px-5 py-3 text-sm font-bold text-slate-950 transition-colors disabled:opacity-60 cursor-pointer"
                    >
                      {confirmingTeam ? (
                        <Loader2 className="h-4 w-4 animate-spin" />
                      ) : (
                        <CheckCircle2 className="h-4 w-4" />
                      )}
                      {confirmingTeam
                        ? 'Saving Your Squad...'
                        : 'Yes, This Is My Team — Enter Dashboard'}
                    </button>
                  </div>
                ) : (
                  <div className="rounded-xl border border-slate-800 bg-slate-950/50 p-5 text-xs text-slate-400 leading-relaxed">
                    Enter your numeric FPL Manager ID above and click <strong className="text-slate-200">Find My Team</strong>.
                    Once you verify your team name and overall rank, your full squad, live BPS tracker, and AI planner will load automatically.
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

import React, { useState } from 'react';
import {
  createUserWithEmailAndPassword,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  updateProfile,
} from 'firebase/auth';
import {
  CheckCircle2,
  Eye,
  EyeOff,
  Loader2,
  Lock,
  LogOut,
  Mail,
  Search,
  ShieldCheck,
  Sparkles,
  Trophy,
  User,
  UserCheck,
} from 'lucide-react';
import { auth } from '../firebase.ts';
import { ensureUserProfile, saveConfirmedFplTeam } from '../services/firestoreService.ts';
import { lookupManagerProfileWithFallback } from '../utils/clientFplFallback.ts';
import type { AuthUser, ManagerProfile } from '../types/fpl.ts';
import oracleCrestImg from '../assets/images/oracle_tactical_crest_1797342950111.jpg';

interface AuthGateViewProps {
  authUser: AuthUser | null;
  authLoading: boolean;
  seasonLabel: string;
  currentGw: number;
  onTeamConfirmed: (updatedUser: AuthUser, profile: ManagerProfile) => void;
  onAdminSkipToDashboard: () => void;
  onSignOut: () => void;
}

function extractFplManagerId(input: string): string | null {
  const trimmed = input.trim();
  const urlMatch = trimmed.match(/\/entry\/(\d{1,10})\b/i);
  const digits = urlMatch ? urlMatch[1] : trimmed.replace(/[^\d]/g, '');
  if (!/^\d{1,10}$/.test(digits)) return null;
  if (Number.parseInt(digits, 10) <= 0) return null;
  return digits;
}

function mapFirebaseAuthError(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err);
  if (raw.includes('auth/email-already-in-use')) {
    return 'An account with this email already exists. Switch to Sign In to log in.';
  }
  if (
    raw.includes('auth/invalid-credential') ||
    raw.includes('auth/wrong-password') ||
    raw.includes('auth/user-not-found')
  ) {
    return 'Incorrect email or password. Please check your details and try again.';
  }
  if (raw.includes('auth/invalid-email')) {
    return 'Please enter a valid email address.';
  }
  if (raw.includes('auth/weak-password')) {
    return 'Password must be at least 6 characters long.';
  }
  if (raw.includes('auth/too-many-requests')) {
    return 'Too many attempts. Please wait a minute and try again.';
  }
  if (raw.includes('auth/operation-not-allowed') || raw.includes('PASSWORD_LOGIN_DISABLED')) {
    return 'Email & Password sign-in needs to be switched on in Firebase Console (Authentication → Sign-in method → Email/Password → Enable).';
  }
  return 'Could not complete authentication. Please check your connection and try again.';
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
  const [authMode, setAuthMode] = useState<'signup' | 'login'>('signup');
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  const [submittingAuth, setSubmittingAuth] = useState(false);
  const [resetSentMsg, setResetSentMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [bannerError, setBannerError] = useState(false);
  const [crestError, setCrestError] = useState(false);

  // Step 2: FPL Manager ID lookup & confirmation state
  const [fplIdInput, setFplIdInput] = useState('');
  const [lookingUpTeam, setLookingUpTeam] = useState(false);
  const [previewProfile, setPreviewProfile] = useState<ManagerProfile | null>(null);
  const [confirmingTeam, setConfirmingTeam] = useState(false);

  const handleAuthSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setResetSentMsg(null);

    const cleanEmail = email.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      setErrorMsg('Please enter a valid email address.');
      return;
    }

    if (authMode === 'signup') {
      const cleanName = fullName.trim();
      if (cleanName.length < 2) {
        setErrorMsg('Please enter your full name (at least 2 characters).');
        return;
      }
      if (password.length < 6) {
        setErrorMsg('Choose a password with at least 6 characters.');
        return;
      }
      if (password !== confirmPassword) {
        setErrorMsg('Passwords do not match. Please re-enter them.');
        return;
      }

      setSubmittingAuth(true);
      try {
        const cred = await createUserWithEmailAndPassword(auth, cleanEmail, password);
        await updateProfile(cred.user, { displayName: cleanName }).catch(() => {});
        await ensureUserProfile(cred.user, cleanName);
      } catch (err) {
        setErrorMsg(mapFirebaseAuthError(err));
      } finally {
        setSubmittingAuth(false);
      }
    } else {
      if (!password) {
        setErrorMsg('Please enter your password.');
        return;
      }

      setSubmittingAuth(true);
      try {
        const cred = await signInWithEmailAndPassword(auth, cleanEmail, password);
        await ensureUserProfile(cred.user);
      } catch (err) {
        setErrorMsg(mapFirebaseAuthError(err));
      } finally {
        setSubmittingAuth(false);
      }
    }
  };

  const handleForgotPassword = async () => {
    setErrorMsg(null);
    setResetSentMsg(null);
    const cleanEmail = email.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      setErrorMsg('Enter your account email above first, then click Forgot password.');
      return;
    }
    setSubmittingAuth(true);
    try {
      await sendPasswordResetEmail(auth, cleanEmail);
      setResetSentMsg(`Password reset link sent to ${cleanEmail}. Check your inbox or spam folder.`);
    } catch (err) {
      setErrorMsg(mapFirebaseAuthError(err));
    } finally {
      setSubmittingAuth(false);
    }
  };

  const handleLookupTeam = async () => {
    const cleanId = extractFplManagerId(fplIdInput);
    if (!cleanId) {
      setPreviewProfile(null);
      setErrorMsg(
        'Enter your numeric FPL Manager ID (e.g. 5432100) or paste your official FPL Points page link.'
      );
      return;
    }

    setFplIdInput(cleanId);
    setErrorMsg(null);
    setLookingUpTeam(true);
    try {
      const data = await lookupManagerProfileWithFallback(Number(cleanId), {
        previewOnly: true,
        currentGw,
      });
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
    <div className="min-h-screen bg-[#070B14] text-slate-100 bg-[radial-gradient(ellipse_at_top,_rgba(16,185,129,0.14),_transparent_52%),radial-gradient(ellipse_at_bottom_right,_rgba(56,189,248,0.08),_transparent_48%)] flex flex-col justify-center px-4 py-8 sm:px-6 lg:px-8">
      <div className="mx-auto w-full max-w-5xl">
        {/* Clean Brand Header */}
        <div className="mb-6 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="h-10 w-10 overflow-hidden rounded-xl border border-emerald-500/35 bg-slate-950 shadow-lg shadow-emerald-950/50 flex items-center justify-center">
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
          <div className="oracle-panel lg:col-span-5 rounded-2xl border border-slate-800/90 overflow-hidden flex flex-col">
            <div className="relative h-48 sm:h-56 w-full bg-[#090F1E] shrink-0">
              {!bannerError && (
                <img
                  src="/og-banner.jpg"
                  alt="FPL Oracle tactical pitch radar"
                  referrerPolicy="no-referrer"
                  onError={() => setBannerError(true)}
                  className="h-full w-full object-cover opacity-80"
                />
              )}
              <div className="absolute inset-0 bg-gradient-to-t from-[#0C1222] via-[#0C1222]/55 to-transparent" />
              <div className="absolute inset-x-0 bottom-0 p-5">
                <p className="text-xs font-semibold text-emerald-300">
                  Live Premier League Sync · Global Edition
                </p>
                <h1 className="mt-1 font-display text-2xl font-extrabold text-white leading-tight [text-wrap:balance]">
                  {isStep2
                    ? 'Confirm your official FPL squad'
                    : 'Your personal FPL command center'}
                </h1>
              </div>
            </div>

            <div className="p-5 sm:p-6 flex-1 flex flex-col justify-between space-y-5">
              {/* 2-Step Journey */}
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
                    <p className="text-sm font-semibold text-white">Create your FPL Oracle account</p>
                    <p className="text-xs text-slate-400">
                      Sign up with your own email and password — keeps your linked squad, mini-leagues, and Pro pass saved permanently.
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
                    <p className="text-sm font-semibold text-white">Find &amp; confirm your FPL team</p>
                    <p className="text-xs text-slate-400">
                      Enter your public FPL Manager ID (or paste your FPL Points URL) and verify your exact team name and rank.
                    </p>
                  </div>
                </div>
              </div>

              <div className="border-t border-slate-800 pt-4 text-xs text-slate-400 space-y-1">
                <p className="text-slate-300 font-medium">Zero Premier League password needed</p>
                <p>
                  Your FPL Oracle password is only for this app. We pull your squad strictly using your public Fantasy Premier League Manager ID.
                </p>
              </div>
            </div>
          </div>

          {/* RIGHT PANEL: STEP 1 (EMAIL/PASSWORD ACCOUNT) OR STEP 2 (OFFICIAL FPL TEAM VERIFICATION) */}
          <div className="lg:col-span-7 rounded-2xl border border-slate-800 bg-[#11192C] p-6 sm:p-8 flex flex-col justify-center">
            {authLoading ? (
              <div className="py-12 text-center space-y-3">
                <Loader2 className="mx-auto h-7 w-7 animate-spin text-emerald-400" />
                <p className="text-sm font-medium text-slate-300">Checking your account session...</p>
              </div>
            ) : !isStep2 ? (
              <div className="space-y-5">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <h2 className="font-display text-2xl font-bold text-white">
                      {authMode === 'signup' ? 'Create Your Account' : 'Welcome Back'}
                    </h2>
                    <p className="mt-1 text-xs sm:text-sm text-slate-400">
                      {authMode === 'signup'
                        ? 'Register with your email and password to link your FPL team.'
                        : 'Sign in with your FPL Oracle email and password.'}
                    </p>
                  </div>

                  {/* Clean Mode Switcher */}
                  <div className="inline-flex items-center rounded-lg border border-slate-800 bg-slate-950 p-1 self-start shrink-0">
                    <button
                      type="button"
                      onClick={() => {
                        setAuthMode('signup');
                        setErrorMsg(null);
                        setResetSentMsg(null);
                      }}
                      className={`rounded-md px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                        authMode === 'signup'
                          ? 'bg-sky-500 text-slate-950'
                          : 'text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      Create Account
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setAuthMode('login');
                        setErrorMsg(null);
                        setResetSentMsg(null);
                      }}
                      className={`rounded-md px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                        authMode === 'login'
                          ? 'bg-sky-500 text-slate-950'
                          : 'text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      Sign In
                    </button>
                  </div>
                </div>

                {errorMsg && (
                  <div className="rounded-lg border border-rose-500/40 bg-rose-950/40 px-3.5 py-2.5 text-xs text-rose-200 leading-relaxed">
                    {errorMsg}
                  </div>
                )}

                {resetSentMsg && (
                  <div className="rounded-lg border border-emerald-500/35 bg-emerald-950/35 px-3.5 py-2.5 text-xs text-emerald-200 leading-relaxed">
                    {resetSentMsg}
                  </div>
                )}

                <form onSubmit={handleAuthSubmit} className="space-y-4">
                  {authMode === 'signup' && (
                    <div>
                      <label htmlFor="auth-fullname" className="block text-xs font-medium text-slate-300 mb-1.5">
                        Full Name
                      </label>
                      <div className="relative">
                        <User className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
                        <input
                          id="auth-fullname"
                          type="text"
                          autoComplete="name"
                          required
                          value={fullName}
                          onChange={(e) => setFullName(e.target.value)}
                          placeholder="Your full name"
                          className="w-full rounded-lg border border-slate-700 bg-slate-950 pl-9 pr-3.5 py-2.5 text-sm text-white placeholder:text-slate-500 focus:border-sky-400 focus:outline-none"
                        />
                      </div>
                    </div>
                  )}

                  <div>
                    <label htmlFor="auth-email" className="block text-xs font-medium text-slate-300 mb-1.5">
                      Email Address
                    </label>
                    <div className="relative">
                      <Mail className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
                      <input
                        id="auth-email"
                        type="email"
                        autoComplete="email"
                        required
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        placeholder="you@example.com"
                        className="w-full rounded-lg border border-slate-700 bg-slate-950 pl-9 pr-3.5 py-2.5 text-sm text-white placeholder:text-slate-500 focus:border-sky-400 focus:outline-none"
                      />
                    </div>
                  </div>

                  <div>
                    <div className="flex items-center justify-between mb-1.5">
                      <label htmlFor="auth-password" className="block text-xs font-medium text-slate-300">
                        Password
                      </label>
                      {authMode === 'login' && (
                        <button
                          type="button"
                          onClick={handleForgotPassword}
                          disabled={submittingAuth}
                          className="text-xs text-sky-400 hover:text-sky-300 cursor-pointer"
                        >
                          Forgot password?
                        </button>
                      )}
                    </div>
                    <div className="relative">
                      <Lock className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
                      <input
                        id="auth-password"
                        type={showPassword ? 'text' : 'password'}
                        autoComplete={authMode === 'signup' ? 'new-password' : 'current-password'}
                        required
                        minLength={6}
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        placeholder={authMode === 'signup' ? 'At least 6 characters' : 'Enter your password'}
                        className="w-full rounded-lg border border-slate-700 bg-slate-950 pl-9 pr-10 py-2.5 text-sm text-white placeholder:text-slate-500 focus:border-sky-400 focus:outline-none"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword((v) => !v)}
                        aria-label={showPassword ? 'Hide password' : 'Show password'}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-200 cursor-pointer"
                      >
                        {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                      </button>
                    </div>
                  </div>

                  {authMode === 'signup' && (
                    <div>
                      <label htmlFor="auth-confirm-password" className="block text-xs font-medium text-slate-300 mb-1.5">
                        Confirm Password
                      </label>
                      <div className="relative">
                        <Lock className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
                        <input
                          id="auth-confirm-password"
                          type={showPassword ? 'text' : 'password'}
                          autoComplete="new-password"
                          required
                          minLength={6}
                          value={confirmPassword}
                          onChange={(e) => setConfirmPassword(e.target.value)}
                          placeholder="Re-enter your password"
                          className="w-full rounded-lg border border-slate-700 bg-slate-950 pl-9 pr-3.5 py-2.5 text-sm text-white placeholder:text-slate-500 focus:border-sky-400 focus:outline-none"
                        />
                      </div>
                    </div>
                  )}

                  <button
                    type="submit"
                    disabled={submittingAuth}
                    className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-sky-500 hover:bg-sky-400 px-5 py-3 text-sm font-bold text-slate-950 transition-colors disabled:opacity-60 cursor-pointer"
                  >
                    {submittingAuth && <Loader2 className="h-4 w-4 animate-spin" />}
                    {submittingAuth
                      ? authMode === 'signup'
                        ? 'Creating Your Account...'
                        : 'Signing In...'
                      : authMode === 'signup'
                      ? 'Create Account & Continue'
                      : 'Sign In to FPL Oracle'}
                  </button>
                </form>

                <p className="text-center text-xs text-slate-400">
                  {authMode === 'signup' ? (
                    <>
                      Already have an account?{' '}
                      <button
                        type="button"
                        onClick={() => {
                          setAuthMode('login');
                          setErrorMsg(null);
                          setResetSentMsg(null);
                        }}
                        className="font-semibold text-sky-400 hover:text-sky-300 cursor-pointer"
                      >
                        Sign in here
                      </button>
                    </>
                  ) : (
                    <>
                      New to FPL Oracle?{' '}
                      <button
                        type="button"
                        onClick={() => {
                          setAuthMode('signup');
                          setErrorMsg(null);
                          setResetSentMsg(null);
                        }}
                        className="font-semibold text-sky-400 hover:text-sky-300 cursor-pointer"
                      >
                        Create a free account
                      </button>
                    </>
                  )}
                </p>
              </div>
            ) : (
              /* STEP 2: OFFICIAL FPL MANAGER ID LOOKUP & TEAM CONFIRMATION */
              <div className="space-y-5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="text-xs font-medium text-emerald-400">
                      Signed in as {authUser?.fullName}
                      {authUser?.role === 'admin' && ' · Admin Account'}
                    </p>
                    <h2 className="mt-1 font-display text-xl font-bold text-white">
                      Find &amp; Confirm Your Official FPL Team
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
                  <label htmlFor="fpl-id-input" className="block text-xs font-medium text-slate-300">
                    Official FPL Manager ID (or paste your FPL Points URL)
                  </label>
                  <div className="flex flex-col sm:flex-row gap-2.5">
                    <input
                      id="fpl-id-input"
                      type="text"
                      value={fplIdInput}
                      onChange={(e) => setFplIdInput(e.target.value)}
                      placeholder="e.g. 5432100 or https://fantasy.premierleague.com/entry/5432100/..."
                      className="flex-1 rounded-lg border border-slate-700 bg-slate-950 px-3.5 py-2.5 font-mono text-sm text-white placeholder:text-slate-500 focus:border-sky-400 focus:outline-none"
                    />
                    <button
                      type="submit"
                      disabled={lookingUpTeam}
                      className="inline-flex items-center justify-center gap-2 rounded-lg bg-sky-500 hover:bg-sky-400 px-4 py-2.5 text-xs font-bold text-slate-950 whitespace-nowrap disabled:opacity-60 cursor-pointer"
                    >
                      {lookingUpTeam ? (
                        <Loader2 className="h-4 w-4 animate-spin" />
                      ) : (
                        <Search className="h-4 w-4" />
                      )}
                      {lookingUpTeam ? 'Searching FPL...' : 'Find My Team'}
                    </button>
                  </div>

                  <p className="text-[11px] text-slate-400 leading-relaxed">
                    How to find your ID: Open{' '}
                    <span className="font-mono text-slate-300">fantasy.premierleague.com</span> → tap{' '}
                    <strong className="text-slate-200">Points</strong> → copy the number inside{' '}
                    <span className="font-mono text-sky-400">/entry/YOUR_ID/</span> (or paste the full link above).
                  </p>
                </form>

                {errorMsg && (
                  <div className="rounded-lg border border-rose-500/40 bg-rose-950/40 px-3.5 py-2.5 text-xs text-rose-200 leading-relaxed">
                    {errorMsg}
                  </div>
                )}

                {previewProfile ? (
                  <div className="rounded-xl border border-emerald-500/35 bg-slate-950/80 p-5 space-y-4">
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <p className="text-xs font-medium text-emerald-400 flex items-center gap-1.5">
                          <UserCheck className="h-3.5 w-3.5" />
                          Official Premier League Team Verified
                        </p>
                        <h3 className="mt-1 font-display text-lg font-bold text-white">
                          {previewProfile.teamName}
                        </h3>
                        <p className="text-xs text-slate-400">
                          Manager:{' '}
                          <strong className="text-slate-200">{previewProfile.managerName}</strong>
                          {previewProfile.regionName ? ` (${previewProfile.regionName})` : ''} · ID{' '}
                          <span className="font-mono text-slate-300">#{previewProfile.id}</span>
                        </p>
                      </div>
                      <Trophy className="h-5 w-5 text-amber-400 shrink-0" />
                    </div>

                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs">
                      <div className="rounded-lg border border-slate-800 bg-[#11192C] p-2.5">
                        <span className="block text-[11px] text-slate-400">Overall Rank</span>
                        <span className="font-mono font-bold text-emerald-400 tabular-nums">
                          {previewProfile.overallRank > 0
                            ? `#${previewProfile.overallRank.toLocaleString()}`
                            : '—'}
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
                        <span className="block text-[11px] text-slate-400">Leagues</span>
                        <span className="font-mono font-bold text-white tabular-nums">
                          {previewProfile.leagues.length} joined
                        </span>
                      </div>
                    </div>

                    <div className="flex flex-col sm:flex-row gap-2.5">
                      <button
                        type="button"
                        onClick={handleConfirmTeam}
                        disabled={confirmingTeam}
                        className="flex-1 inline-flex items-center justify-center gap-2 rounded-lg bg-emerald-500 hover:bg-emerald-400 px-5 py-3 text-sm font-bold text-slate-950 transition-colors disabled:opacity-60 cursor-pointer"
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

                      <button
                        type="button"
                        onClick={() => {
                          setPreviewProfile(null);
                          setFplIdInput('');
                          setErrorMsg(null);
                        }}
                        className="rounded-lg border border-slate-700 bg-slate-900 hover:bg-slate-800 px-4 py-3 text-xs font-medium text-slate-300 cursor-pointer"
                      >
                        Not My Team
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="rounded-xl border border-slate-800 bg-slate-950/50 p-5 text-xs text-slate-400 leading-relaxed">
                    Enter your official Fantasy Premier League Manager ID above and click{' '}
                    <strong className="text-slate-200">Find My Team</strong>. We look up your exact live
                    Premier League profile so you can verify your team name, manager name, country, and
                    leagues before entering.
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

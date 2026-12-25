import React, { useCallback, useEffect, useState } from 'react';
import {
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Eye,
  KeyRound,
  LogOut,
  MessageSquareText,
  RefreshCw,
  ShieldCheck,
  X,
  XCircle,
} from 'lucide-react';
import type {
  DirectTransferClaim,
  PaymentConfigResponse,
  PaymentReceipt,
} from '../types/fpl.ts';

type AdminAuthMode = 'loading' | 'unclaimed' | 'claimed' | 'env';

interface MerchantVerificationDeskProps {
  adminBearerToken?: string | null;
  onClaimDecided?: () => void;
}

export const MerchantVerificationDesk: React.FC<MerchantVerificationDeskProps> = ({
  adminBearerToken = null,
  onClaimDecided,
}) => {
  const [authMode, setAuthMode] = useState<AdminAuthMode>('loading');
  const [passcode, setPasscode] = useState('');
  const [confirmPasscode, setConfirmPasscode] = useState('');
  // Held strictly in React memory (never persisted to localStorage)
  const [bearerToken, setBearerToken] = useState<string | null>(adminBearerToken);
  const [authError, setAuthError] = useState<string | null>(null);
  const [submittingAuth, setSubmittingAuth] = useState(false);

  const [claims, setClaims] = useState<DirectTransferClaim[]>([]);
  const [recentReceipts, setRecentReceipts] = useState<PaymentReceipt[]>([]);
  const [loadingClaims, setLoadingClaims] = useState(false);
  const [statusFilter, setStatusFilter] = useState<'all' | 'pending_verification' | 'confirmed' | 'rejected'>('all');
  const [busyClaimId, setBusyClaimId] = useState<string | null>(null);
  const [previewReceiptUrl, setPreviewReceiptUrl] = useState<string | null>(null);
  const [paymentConfig, setPaymentConfig] = useState<PaymentConfigResponse | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  useEffect(() => {
    if (adminBearerToken) {
      setBearerToken(adminBearerToken);
    }
  }, [adminBearerToken]);

  useEffect(() => {
    fetch('/api/payments/admin/state')
      .then((res) => res.json() as Promise<{ mode?: 'env' | 'claimed' | 'unclaimed' }>)
      .then((data) => setAuthMode(data.mode ?? 'unclaimed'))
      .catch(() => setAuthMode('unclaimed'));

    fetch('/api/payments/config')
      .then((res) => (res.ok ? (res.json() as Promise<PaymentConfigResponse>) : null))
      .then((cfg) => {
        if (cfg) setPaymentConfig(cfg);
      })
      .catch(() => {});
  }, []);

  const loadClaims = useCallback(async (token: string) => {
    setLoadingClaims(true);
    try {
      const res = await fetch('/api/payments/admin/claims', {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.status === 401) {
        setBearerToken(null);
        setAuthError('Session expired. Please sign in again.');
        return;
      }
      const data = (await res.json()) as {
        claims?: DirectTransferClaim[];
        recentPaystackReceipts?: PaymentReceipt[];
      };
      setClaims(data.claims ?? []);
      setRecentReceipts(data.recentPaystackReceipts ?? []);
    } catch {
      setAuthError('Unable to load payment verification queue.');
    } finally {
      setLoadingClaims(false);
    }
  }, []);

  useEffect(() => {
    if (bearerToken) {
      loadClaims(bearerToken);
    }
  }, [bearerToken, loadClaims]);

  const handleBootstrapAdmin = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    if (passcode.trim().length < 6) {
      setAuthError('Passcode must be at least 6 characters.');
      return;
    }
    if (passcode !== confirmPasscode) {
      setAuthError('Passcodes do not match.');
      return;
    }
    setSubmittingAuth(true);
    try {
      const res = await fetch('/api/payments/admin/bootstrap', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ passcode: passcode.trim() }),
      });
      const data = (await res.json()) as { token?: string; error?: string };
      if (!res.ok || !data.token) {
        throw new Error(data.error || 'Could not set merchant passcode.');
      }
      setAuthMode('claimed');
      setBearerToken(data.token);
      setPasscode('');
      setConfirmPasscode('');
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Unable to claim merchant passcode.');
    } finally {
      setSubmittingAuth(false);
    }
  };

  const handleLoginAdmin = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    setSubmittingAuth(true);
    try {
      const res = await fetch('/api/payments/admin/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ passcode: passcode.trim() }),
      });
      const data = (await res.json()) as { token?: string; error?: string };
      if (!res.ok || !data.token) {
        throw new Error(data.error || 'Invalid merchant passcode.');
      }
      setBearerToken(data.token);
      setPasscode('');
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Unable to sign in.');
    } finally {
      setSubmittingAuth(false);
    }
  };

  const handleDecision = async (claimId: string, decision: 'confirm' | 'reject') => {
    if (!bearerToken) return;
    setBusyClaimId(claimId);
    try {
      const res = await fetch(
        `/api/payments/admin/claims/${encodeURIComponent(claimId)}/decision`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${bearerToken}`,
          },
          body: JSON.stringify({ decision }),
        }
      );
      if (res.ok) {
        await loadClaims(bearerToken);
        onClaimDecided?.();
      }
    } finally {
      setBusyClaimId(null);
    }
  };

  const copyScript = (id: string, text: string) => {
    navigator.clipboard?.writeText(text).catch(() => {});
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 1800);
  };

  const bank = paymentConfig?.corporateBank ?? {
    bankName: 'OPAY',
    accountNumber: '9133506422',
    accountName: 'Abdullah Ademola Muideen Salaudeen',
  };

  const scripts: Array<{ id: string; shortcut: string; title: string; body: string }> = [
    {
      id: 'pay',
      shortcut: '/pay',
      title: 'Asking for Upfront Payment (Paystack First)',
      body: `Hi [Name], thank you for reaching out to ${bank.accountName}! To keep our schedule reserved for confirmed clients, payment of ₦1,000 (Monthly) or ₦6,500 (Full Season) is required before access is unlocked. You can pay safely via Paystack (Card, Bank Transfer from OPay/GTB/Kuda/Access, or USSD) directly on our app — you'll get an official receipt and instant access automatically.`,
    },
    {
      id: 'safe',
      shortcut: '/safe',
      title: 'Reassuring a First-Time Buyer',
      body: `Totally understand, [Name] — being careful online is smart! That's why we process payments through Paystack instead of asking for blind personal transfers. You receive an official email receipt with a verifiable reference, plus our 7-day money-back guarantee.`,
    },
    {
      id: 'bank',
      shortcut: '/bank',
      title: 'Direct Corporate Bank Transfer Fallback',
      body: `No problem at all, [Name]! If you prefer a direct bank transfer, please transfer to our official corporate account:\n• Bank: ${bank.bankName}\n• Account Number: ${bank.accountNumber}\n• Account Name: ${bank.accountName}\nOnce sent, submit your sender account name in the app's Direct Transfer Form so we can confirm it on our bank statement and unlock your access right away.`,
    },
    {
      id: 'confirmed',
      shortcut: '/confirmed',
      title: 'Confirming Credit & Releasing Access',
      body: `Payment received and confirmed on our bank statement, [Name] (Ref: [REF]) — thank you for trusting ${bank.accountName}! Your Pro access and direct onboarding link are now unlocked. Excited to work with you!`,
    },
    {
      id: 'pending',
      shortcut: '/pending',
      title: 'Handling Screenshot Before Credit Lands',
      body: `Thanks for sending that over, [Name]! Interbank transfers can sometimes take 2–5 minutes to reflect. As part of our standard policy, access unlocks once credit appears on our bank statement. I'm keeping an eye on it and will confirm the moment it lands!`,
    },
  ];

  const filteredClaims =
    statusFilter === 'all' ? claims : claims.filter((c) => c.status === statusFilter);
  const pendingCount = claims.filter((c) => c.status === 'pending_verification').length;

  return (
    <div className="space-y-6">
      {/* SECTION 1: AUTHENTICATED MERCHANT VERIFICATION DESK */}
      <section className="rounded-xl border border-slate-800 bg-[#11192C] p-5 sm:p-6 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-800 pb-4">
          <div>
            <h2 className="font-display text-base sm:text-lg font-bold text-white flex items-center gap-2">
              <ShieldCheck className="h-5 w-5 text-emerald-400" />
              Merchant Payment Verification Desk
            </h2>
            <p className="mt-1 text-xs text-slate-400">
              Review direct corporate bank transfer submissions and unlock customer access only after confirming credit inside your live bank app.
            </p>
          </div>
          {bearerToken && (
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => loadClaims(bearerToken)}
                disabled={loadingClaims}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800/80 hover:bg-slate-700 px-3 py-1.5 text-xs font-medium text-slate-200 cursor-pointer"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${loadingClaims ? 'animate-spin' : ''}`} />
                Refresh
              </button>
              <button
                type="button"
                onClick={() => {
                  setBearerToken(null);
                  setClaims([]);
                  setRecentReceipts([]);
                }}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 hover:bg-slate-800 px-3 py-1.5 text-xs font-medium text-slate-300 cursor-pointer"
              >
                <LogOut className="h-3.5 w-3.5" />
                Lock Desk
              </button>
            </div>
          )}
        </div>

        {/* Unauthenticated State: First-Run Setup OR Passcode Login */}
        {!bearerToken ? (
          <div className="max-w-md space-y-4">
            {authMode === 'loading' ? (
              <p className="text-xs text-slate-400">Checking verification desk status...</p>
            ) : authMode === 'unclaimed' ? (
              <form onSubmit={handleBootstrapAdmin} className="space-y-3.5">
                <div className="rounded-lg border border-sky-500/30 bg-sky-950/20 p-3.5 text-xs text-sky-200 leading-relaxed">
                  <strong className="block text-white mb-1">First-Run Merchant Passcode Setup</strong>
                  Create a private passcode (min. 6 characters) to protect your Bank Transfer Verification Desk. You can also set{' '}
                  <span className="font-mono text-sky-300">MERCHANT_ADMIN_PASSCODE</span> in Settings → Secrets anytime.
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    Create Merchant Passcode
                  </label>
                  <input
                    type="password"
                    required
                    minLength={6}
                    value={passcode}
                    onChange={(e) => setPasscode(e.target.value)}
                    placeholder="At least 6 characters"
                    className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white focus:border-sky-400 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    Confirm Passcode
                  </label>
                  <input
                    type="password"
                    required
                    minLength={6}
                    value={confirmPasscode}
                    onChange={(e) => setConfirmPasscode(e.target.value)}
                    placeholder="Repeat passcode"
                    className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white focus:border-sky-400 focus:outline-none"
                  />
                </div>
                {authError && <p className="text-xs text-rose-300">{authError}</p>}
                <button
                  type="submit"
                  disabled={submittingAuth}
                  className="inline-flex items-center gap-2 rounded-lg bg-sky-500 hover:bg-sky-400 px-4 py-2 text-xs font-bold text-slate-950 disabled:opacity-60 cursor-pointer"
                >
                  <KeyRound className="h-3.5 w-3.5" />
                  {submittingAuth ? 'Securing Desk...' : 'Claim Passcode & Open Desk'}
                </button>
              </form>
            ) : (
              <form onSubmit={handleLoginAdmin} className="space-y-3.5">
                <p className="text-xs text-slate-300">
                  Enter your merchant verification passcode to review pending bank transfers and confirm customer access.
                </p>
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    Merchant Passcode
                  </label>
                  <input
                    type="password"
                    required
                    value={passcode}
                    onChange={(e) => setPasscode(e.target.value)}
                    placeholder="Enter your passcode"
                    className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white focus:border-sky-400 focus:outline-none"
                  />
                </div>
                {authError && <p className="text-xs text-rose-300">{authError}</p>}
                <button
                  type="submit"
                  disabled={submittingAuth}
                  className="inline-flex items-center gap-2 rounded-lg bg-sky-500 hover:bg-sky-400 px-4 py-2 text-xs font-bold text-slate-950 disabled:opacity-60 cursor-pointer"
                >
                  <KeyRound className="h-3.5 w-3.5" />
                  {submittingAuth ? 'Verifying...' : 'Unlock Verification Desk'}
                </button>
              </form>
            )}
          </div>
        ) : (
          <div className="space-y-5">
            {/* Anti-Fake-Alert Checklist */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
              <div className="rounded-lg border border-slate-800 bg-slate-950/70 p-3">
                <span className="font-semibold text-white">1. Check Live Bank App Only</span>
                <p className="mt-1 text-slate-400">
                  Never approve from a screenshot or SMS alert alone—open {bank.bankName} directly.
                </p>
              </div>
              <div className="rounded-lg border border-slate-800 bg-slate-950/70 p-3">
                <span className="font-semibold text-white">2. Match Amount &amp; Sender Name</span>
                <p className="mt-1 text-slate-400">
                  Confirm exact Naira credit, sender account name, and available balance increase.
                </p>
              </div>
              <div className="rounded-lg border border-slate-800 bg-slate-950/70 p-3">
                <span className="font-semibold text-white">3. Click Confirm to Unlock</span>
                <p className="mt-1 text-slate-400">
                  Approving generates an official verified receipt and unlocks Pro + WhatsApp access.
                </p>
              </div>
            </div>

            {/* Filter Tabs */}
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="inline-flex items-center gap-1 rounded-lg border border-slate-800 bg-slate-950/70 p-1">
                {(
                  [
                    { id: 'all', label: `All (${claims.length})` },
                    { id: 'pending_verification', label: `Pending (${pendingCount})` },
                    { id: 'confirmed', label: 'Confirmed' },
                    { id: 'rejected', label: 'Not Received' },
                  ] as const
                ).map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setStatusFilter(tab.id)}
                    className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                      statusFilter === tab.id
                        ? 'bg-slate-800 text-white'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>
              <span className="text-xs text-slate-400 font-mono tabular-nums">
                Confirmed Paystack / Transfer Receipts: {recentReceipts.length}
              </span>
            </div>

            {/* Direct Transfer Queue */}
            {filteredClaims.length === 0 ? (
              <div className="rounded-lg border border-slate-800 bg-slate-950/50 p-6 text-center space-y-1.5">
                <p className="text-sm font-semibold text-white">No direct bank transfer claims yet</p>
                <p className="text-xs text-slate-400 max-w-md mx-auto">
                  When a customer chooses &ldquo;Direct Bank Transfer &amp; Receipt Form&rdquo; inside checkout,
                  their sender details and optional receipt image will appear here for safe verification.
                </p>
              </div>
            ) : (
              <div className="space-y-3">
                {filteredClaims.map((claim) => (
                  <div
                    key={claim.claimId}
                    className="rounded-lg border border-slate-800 bg-slate-950/70 p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4"
                  >
                    <div className="space-y-1.5 min-w-0">
                      <div className="flex flex-wrap items-center gap-2 text-xs">
                        <span className="font-mono font-bold text-sky-300">{claim.claimId}</span>
                        <span aria-hidden="true" className="text-slate-600">·</span>
                        <span className="font-mono font-bold text-white tabular-nums">
                          ₦{claim.amountNgn.toLocaleString()}
                        </span>
                        <span aria-hidden="true" className="text-slate-600">·</span>
                        <span className="text-slate-300">{claim.planName}</span>
                        <span aria-hidden="true" className="text-slate-600">·</span>
                        <span
                          className={`inline-flex items-center gap-1 font-medium ${
                            claim.status === 'confirmed'
                              ? 'text-emerald-400'
                              : claim.status === 'rejected'
                              ? 'text-rose-400'
                              : 'text-amber-300'
                          }`}
                        >
                          {claim.status === 'confirmed' && <CheckCircle2 className="h-3.5 w-3.5" />}
                          {claim.status === 'rejected' && <XCircle className="h-3.5 w-3.5" />}
                          {claim.status === 'pending_verification' && <Clock className="h-3.5 w-3.5" />}
                          {claim.status === 'confirmed'
                            ? 'Confirmed'
                            : claim.status === 'rejected'
                            ? 'Not Received'
                            : 'Pending Bank Check'}
                        </span>
                      </div>
                      <div className="text-xs text-slate-300 flex flex-wrap gap-x-4 gap-y-1">
                        <span>
                          <strong className="text-slate-400">Sender Name:</strong>{' '}
                          <span className="text-white font-semibold">{claim.senderAccountName}</span>
                        </span>
                        <span>
                          <strong className="text-slate-400">Bank:</strong> {claim.bankUsed}
                        </span>
                        <span>
                          <strong className="text-slate-400">Customer:</strong> {claim.fullName} ({claim.whatsappNumber})
                        </span>
                        <span className="font-mono text-slate-400">{claim.email}</span>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      {claim.receiptDataUrl && (
                        <button
                          type="button"
                          onClick={() => setPreviewReceiptUrl(claim.receiptDataUrl!)}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 hover:bg-slate-700 px-3 py-1.5 text-xs font-medium text-slate-200 cursor-pointer"
                        >
                          <Eye className="h-3.5 w-3.5 text-sky-400" />
                          View Receipt
                        </button>
                      )}

                      {claim.status !== 'confirmed' && (
                        <button
                          type="button"
                          disabled={busyClaimId === claim.claimId}
                          onClick={() => handleDecision(claim.claimId, 'confirm')}
                          className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 px-3 py-1.5 text-xs font-bold text-slate-950 disabled:opacity-60 cursor-pointer"
                        >
                          <Check className="h-3.5 w-3.5" />
                          Confirm Credit &amp; Unlock
                        </button>
                      )}

                      {claim.status === 'pending_verification' && (
                        <button
                          type="button"
                          disabled={busyClaimId === claim.claimId}
                          onClick={() => handleDecision(claim.claimId, 'reject')}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-rose-500/40 bg-rose-950/30 hover:bg-rose-900/40 px-3 py-1.5 text-xs font-medium text-rose-300 disabled:opacity-60 cursor-pointer"
                        >
                          Not Reflected Yet
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </section>

      {/* SECTION 2: READY-TO-USE NIGERIAN WHATSAPP & DM TRUST SCRIPTS */}
      <section className="rounded-xl border border-slate-800 bg-[#11192C] p-5 sm:p-6 space-y-4">
        <div>
          <h2 className="font-display text-base sm:text-lg font-bold text-white flex items-center gap-2">
            <MessageSquareText className="h-5 w-5 text-sky-400" />
            Ready-to-Use WhatsApp &amp; DM Payment Scripts
          </h2>
          <p className="mt-1 text-xs text-slate-400">
            Save these polite, high-trust messages as WhatsApp Business Quick Replies so first-time Nigerian buyers feel completely safe paying upfront.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
          {scripts.map((script) => (
            <div
              key={script.id}
              className="rounded-lg border border-slate-800 bg-slate-950/70 p-4 flex flex-col justify-between gap-3"
            >
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-xs font-semibold text-white">{script.title}</h3>
                  <span className="font-mono text-[11px] text-emerald-400 shrink-0">
                    {script.shortcut}
                  </span>
                </div>
                <p className="text-xs text-slate-300 whitespace-pre-line leading-relaxed">
                  {script.body}
                </p>
              </div>
              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={() => copyScript(script.id, script.body)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800/80 hover:bg-slate-700 px-3 py-1.5 text-xs font-medium text-slate-200 cursor-pointer"
                >
                  {copiedId === script.id ? (
                    <>
                      <Check className="h-3.5 w-3.5 text-emerald-400" />
                      Copied Script
                    </>
                  ) : (
                    <>
                      <Copy className="h-3.5 w-3.5" />
                      Copy Script
                    </>
                  )}
                </button>
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* RECEIPT IMAGE PREVIEW LIGHTBOX */}
      {previewReceiptUrl && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm"
          onClick={() => setPreviewReceiptUrl(null)}
        >
          <div
            className="max-w-lg w-full rounded-xl border border-slate-700 bg-[#0F172A] p-4 space-y-3"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-white">
                Customer Uploaded Receipt (Lookup Aid Only — Verify in Bank App)
              </span>
              <button
                type="button"
                onClick={() => setPreviewReceiptUrl(null)}
                className="rounded p-1 text-slate-400 hover:text-white cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <img
              src={previewReceiptUrl}
              alt="Uploaded transfer receipt"
              className="max-h-[70vh] w-full rounded-lg border border-slate-800 object-contain bg-slate-950"
            />
          </div>
        </div>
      )}
    </div>
  );
};

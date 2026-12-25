import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Check,
  CheckCircle2,
  Clapperboard,
  Clock,
  Copy,
  Crown,
  Eye,
  EyeOff,
  MessageSquareText,
  RefreshCw,
  Search,
  ShieldCheck,
  Trash2,
  Users,
  Wallet,
  XCircle,
} from 'lucide-react';
import {
  adminDecideTransferClaim,
  adminDeleteUserAccount,
  adminSetUserRole,
  adminToggleUserPro,
  adminUpdateUserFplId,
  computeAdminRevenueSummary,
  fetchAllPaymentsAdmin,
  fetchAllTransferClaimsAdmin,
  fetchAllUsersAdmin,
} from '../services/firestoreService.ts';
import type {
  AdminRevenueTransaction,
  AuthUser,
  DirectTransferClaim,
  PaymentConfigResponse,
  PlanId,
} from '../types/fpl.ts';
import { PromoReelStudio } from './PromoReelStudio.tsx';

export type AdminSection = 'transfers' | 'users' | 'credits' | 'promo';

interface AdminPanelViewProps {
  currentUser: AuthUser;
  initialSection?: AdminSection;
}

function formatNaira(amount: number): string {
  return `₦${Math.max(0, Math.round(amount)).toLocaleString('en-NG')}`;
}

export const AdminPanelView: React.FC<AdminPanelViewProps> = ({
  currentUser,
  initialSection = 'transfers',
}) => {
  const [section, setSection] = useState<AdminSection>(initialSection);

  useEffect(() => {
    setSection(initialSection);
  }, [initialSection]);
  const [users, setUsers] = useState<AuthUser[]>([]);
  const [claims, setClaims] = useState<Array<DirectTransferClaim & { userId: string }>>([]);
  const [payments, setPayments] = useState<AdminRevenueTransaction[]>([]);
  const [paymentConfig, setPaymentConfig] = useState<PaymentConfigResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [hideBalance, setHideBalance] = useState(false);

  // Filters & search
  const [claimFilter, setClaimFilter] = useState<'all' | 'pending_verification' | 'confirmed' | 'rejected'>('all');
  const [userSearch, setUserSearch] = useState('');
  const [userTierFilter, setUserTierFilter] = useState<'all' | 'pro' | 'renewal_due'>('all');
  const [txSearch, setTxSearch] = useState('');
  const [txChannelFilter, setTxChannelFilter] = useState<'all' | 'bank' | 'paystack'>('all');

  // Action states
  const [busyClaimId, setBusyClaimId] = useState<string | null>(null);
  const [busyUserId, setBusyUserId] = useState<string | null>(null);
  const [confirmDeleteUserId, setConfirmDeleteUserId] = useState<string | null>(null);
  const [grantPlanByUser, setGrantPlanByUser] = useState<Record<string, PlanId>>({});
  const [editingFplId, setEditingFplId] = useState<Record<string, string>>({});
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [userList, claimList, paymentList] = await Promise.all([
        fetchAllUsersAdmin(),
        fetchAllTransferClaimsAdmin(),
        fetchAllPaymentsAdmin(),
      ]);
      setUsers(userList);
      setClaims(claimList);
      setPayments(paymentList);
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'Unable to sync admin records.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadAll();
    fetch('/api/payments/config')
      .then((res) => (res.ok ? (res.json() as Promise<PaymentConfigResponse>) : null))
      .then((cfg) => {
        if (cfg) setPaymentConfig(cfg);
      })
      .catch(() => {});
  }, [loadAll]);

  const revenue = useMemo(
    () => computeAdminRevenueSummary(payments, claims, users),
    [payments, claims, users]
  );

  // Latest confirmed payment per email for accurate 30-day Monthly Pass renewal tracking
  const latestPaymentByEmail = useMemo(() => {
    const map = new Map<string, AdminRevenueTransaction>();
    for (const tx of payments) {
      const key = tx.email.trim().toLowerCase();
      const existing = map.get(key);
      if (!existing || new Date(tx.paidAt).getTime() > new Date(existing.paidAt).getTime()) {
        map.set(key, tx);
      }
    }
    return map;
  }, [payments]);

  const getRenewalInfo = useCallback(
    (u: AuthUser) => {
      if (!u.isPro || u.role === 'admin') {
        return { kind: 'none' as const, label: '', isDueOrSoon: false, isExpired: false };
      }
      const lastTx = latestPaymentByEmail.get(u.email.trim().toLowerCase());
      const planLabel = (lastTx?.planName || u.proPlanName || '').toLowerCase();
      const isSeason = lastTx?.planId === 'season' || planLabel.includes('season');
      if (isSeason) {
        return {
          kind: 'season' as const,
          label: 'Season Pass · Valid through GW 38',
          isDueOrSoon: false,
          isExpired: false,
        };
      }
      const startIso = lastTx?.paidAt || u.createdAt;
      const startMs = new Date(startIso).getTime();
      if (!Number.isFinite(startMs)) {
        return {
          kind: 'monthly' as const,
          label: 'Monthly Pass · 30-day cycle',
          isDueOrSoon: false,
          isExpired: false,
        };
      }
      const expiresMs = startMs + 30 * 24 * 60 * 60 * 1000;
      const daysLeft = Math.ceil((expiresMs - Date.now()) / (24 * 60 * 60 * 1000));
      const formattedExpiry = new Date(expiresMs).toLocaleDateString(undefined, {
        month: 'short',
        day: 'numeric',
      });
      if (daysLeft <= 0) {
        return {
          kind: 'expired' as const,
          label: `Expired ${Math.abs(daysLeft)}d ago (${formattedExpiry}) · Renewal due`,
          isDueOrSoon: true,
          isExpired: true,
        };
      }
      if (daysLeft <= 5) {
        return {
          kind: 'soon' as const,
          label: `Renews in ${daysLeft}d (${formattedExpiry})`,
          isDueOrSoon: true,
          isExpired: false,
        };
      }
      return {
        kind: 'monthly' as const,
        label: `${daysLeft}d left · Renews ${formattedExpiry}`,
        isDueOrSoon: false,
        isExpired: false,
      };
    },
    [latestPaymentByEmail]
  );

  const renewalDueCount = useMemo(
    () => users.filter((u) => getRenewalInfo(u).isDueOrSoon).length,
    [users, getRenewalInfo]
  );

  const bank = paymentConfig?.corporateBank ?? {
    bankName: 'OPAY',
    accountNumber: '9133506422',
    accountName: 'Abdullah Ademola Muideen Salaudeen',
  };

  const merchantName = paymentConfig?.merchantName ?? 'FPL Oracle';

  const handleClaimDecision = async (
    claim: DirectTransferClaim & { userId: string },
    decision: 'confirm' | 'reject'
  ) => {
    setBusyClaimId(claim.claimId);
    setFeedback(null);
    try {
      await adminDecideTransferClaim(claim, decision, merchantName);
      await loadAll();
      setFeedback(
        decision === 'confirm'
          ? `Confirmed ${formatNaira(claim.amountNgn)} from ${claim.fullName} — Pro unlocked & balance updated.`
          : `Marked ${claim.claimId} as credit not received yet.`
      );
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'Unable to update transfer claim.');
    } finally {
      setBusyClaimId(null);
    }
  };

  const handleTogglePro = async (target: AuthUser) => {
    setBusyUserId(target.id);
    setFeedback(null);
    const chosenPlan: PlanId = grantPlanByUser[target.id] ?? 'monthly';
    try {
      await adminToggleUserPro(target, !target.isPro, chosenPlan, merchantName);
      await loadAll();
      setFeedback(
        !target.isPro
          ? `Granted ${chosenPlan === 'season' ? 'Full Season Pass (₦6,500)' : 'Monthly Pass (₦1,000)'} to ${target.fullName} and updated Naira balance.`
          : `Revoked Pro access for ${target.fullName}.`
      );
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'Unable to update Pro status.');
    } finally {
      setBusyUserId(null);
    }
  };

  const handleUpdateFplId = async (target: AuthUser) => {
    const rawId = (editingFplId[target.id] ?? '').trim();
    if (!/^\d{1,10}$/.test(rawId)) {
      setFeedback('Enter a valid numeric FPL Manager ID before saving.');
      return;
    }
    setBusyUserId(target.id);
    setFeedback(null);
    try {
      await adminUpdateUserFplId(target.id, Number(rawId));
      setEditingFplId((prev) => ({ ...prev, [target.id]: '' }));
      await loadAll();
      setFeedback(`Updated FPL Manager ID for ${target.email} to #${rawId}.`);
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'Unable to update FPL ID.');
    } finally {
      setBusyUserId(null);
    }
  };

  const handleDeleteUser = async (target: AuthUser) => {
    if (target.id === currentUser.id) return;
    setBusyUserId(target.id);
    setFeedback(null);
    try {
      await adminDeleteUserAccount(target.id);
      setConfirmDeleteUserId(null);
      await loadAll();
      setFeedback(`Deleted ${target.email} from FPL Oracle user database.`);
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'Unable to delete user account.');
    } finally {
      setBusyUserId(null);
    }
  };

  const handleDemoteAdmin = async (target: AuthUser) => {
    if (target.id === currentUser.id) return;
    setBusyUserId(target.id);
    setFeedback(null);
    try {
      await adminSetUserRole(target.id, 'manager');
      await loadAll();
      setFeedback(`Removed Admin access from ${target.email}. They are now a standard manager account.`);
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'Unable to remove admin access.');
    } finally {
      setBusyUserId(null);
    }
  };

  const copyScript = (id: string, text: string) => {
    navigator.clipboard?.writeText(text).catch(() => {});
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 1800);
  };

  const filteredClaims = claims.filter((c) => claimFilter === 'all' || c.status === claimFilter);
  const filteredUsers = users.filter((u) => {
    if (!userSearch.trim()) return true;
    const q = userSearch.toLowerCase();
    return (
      u.fullName.toLowerCase().includes(q) ||
      u.email.toLowerCase().includes(q) ||
      (u.fplTeamName ?? '').toLowerCase().includes(q) ||
      String(u.fplManagerId ?? '').includes(q)
    );
  });
  const filteredTransactions = revenue.transactions.filter((tx) => {
    if (txChannelFilter === 'bank' && tx.channel !== 'Direct Bank Transfer') return false;
    if (txChannelFilter === 'paystack' && tx.channel === 'Direct Bank Transfer') return false;
    if (!txSearch.trim()) return true;
    const q = txSearch.toLowerCase();
    return (
      tx.email.toLowerCase().includes(q) ||
      tx.reference.toLowerCase().includes(q) ||
      tx.planName.toLowerCase().includes(q)
    );
  });

  const scripts = [
    {
      id: 'script_upfront',
      title: '1. Explaining Upfront Payment (Reassuring First-Time Buyers)',
      body: `Hello! Thank you for reaching out to ${merchantName}. To keep support fast and dedicated for serious FPL managers, Pro access is confirmed upfront (₦1,000/month or ₦6,500 full season). You can transfer directly to our verified ${bank.bankName} account (${bank.accountNumber} — ${bank.accountName}) inside the app, and as soon as it reflects, your Pro pass unlocks automatically.`,
    },
    {
      id: 'script_transfer',
      title: '2. Direct Bank Transfer Details',
      body: `No problem at all! Please transfer to our verified account:\nBank: ${bank.bankName}\nAccount Number: ${bank.accountNumber}\nAccount Name: ${bank.accountName}\n\nAfter transferring, submit your exact Sender Account Name inside the app so I can confirm credit on my bank app (usually 2–5 minutes) and unlock your Pro account immediately.`,
    },
    {
      id: 'script_confirmed',
      title: '3. Confirming Receipt & Letting Them Through',
      body: `Payment confirmed! Thank you — I have verified your credit on my ${bank.bankName} app and unlocked your ${merchantName} Pro account. Refresh your dashboard and enjoy full access to AI Transfer Planner, Captaincy Odds, and unlimited Copilot!`,
    },
    {
      id: 'script_pending',
      title: '4. Handling Pending / Unconfirmed Transfer Politely',
      body: `Thank you for sending your transfer details. Nigerian bank networks sometimes take 5–15 minutes to settle. I have checked my live ${bank.bankName} app and the credit hasn't dropped yet — please share your Bank Session ID so I can monitor it and unlock your Pro pass the second it arrives.`,
    },
  ];

  return (
    <div className="space-y-6">
      {/* Header Row */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-xl sm:text-2xl font-bold text-white flex items-center gap-2">
            <ShieldCheck className="h-5 w-5 text-emerald-400" />
            Admin Control Panel
          </h1>
          <p className="text-sm text-slate-400">
            Admin: <span className="font-mono text-emerald-300">{currentUser.email}</span> · Cloud
            database synced
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex flex-wrap items-center gap-1 rounded-lg border border-slate-800 bg-slate-900/90 p-1">
            <button
              type="button"
              onClick={() => setSection('transfers')}
              className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                section === 'transfers'
                  ? 'bg-emerald-500/15 text-emerald-300 ring-1 ring-inset ring-emerald-500/30'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <ShieldCheck className="h-3.5 w-3.5" />
              Confirm Transfers
              {revenue.pendingTransfersCount > 0 && (
                <span className="font-mono text-amber-300">({revenue.pendingTransfersCount})</span>
              )}
            </button>
            <button
              type="button"
              onClick={() => setSection('users')}
              className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                section === 'users'
                  ? 'bg-emerald-500/15 text-emerald-300 ring-1 ring-inset ring-emerald-500/30'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <Users className="h-3.5 w-3.5" />
              Managers ({users.length})
            </button>
            <button
              type="button"
              onClick={() => setSection('credits')}
              className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                section === 'credits'
                  ? 'bg-emerald-500/15 text-emerald-300 ring-1 ring-inset ring-emerald-500/30'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <Wallet className="h-3.5 w-3.5" />
              All Credits ({revenue.totalTransactions})
            </button>
            <button
              type="button"
              onClick={() => setSection('promo')}
              className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                section === 'promo'
                  ? 'bg-emerald-500/15 text-emerald-300 ring-1 ring-inset ring-emerald-500/30'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <Clapperboard className="h-3.5 w-3.5" />
              Promo Reel Maker
            </button>
          </div>

          <button
            type="button"
            onClick={loadAll}
            disabled={loading}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800/80 hover:bg-slate-700 px-3 py-2 text-xs font-medium text-slate-200 cursor-pointer"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        </div>
      </div>

      {section === 'promo' && <PromoReelStudio />}

      {/* BLACK NAIRA BALANCE BOX (With Privacy Eye Toggle & Live Pro User Breakdown) */}
      {section !== 'promo' && (
      <section className="rounded-2xl border border-slate-800 bg-[#050811] p-6 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
          <div className="space-y-1.5">
            <div className="flex items-center gap-2.5 text-xs text-slate-400">
              <span>Total Balance (NGN)</span>
              <span aria-hidden="true">·</span>
              <span>Calculated from confirmed payments &amp; active Pro users</span>
              <button
                type="button"
                onClick={() => setHideBalance((v) => !v)}
                aria-label={hideBalance ? 'Show Naira balance' : 'Hide Naira balance'}
                className="inline-flex items-center gap-1 rounded-md border border-slate-800 bg-slate-900 hover:bg-slate-800 px-2 py-0.5 text-[11px] text-slate-300 cursor-pointer"
              >
                {hideBalance ? <Eye className="h-3 w-3" /> : <EyeOff className="h-3 w-3" />}
                {hideBalance ? 'Show' : 'Hide'}
              </button>
            </div>

            <div className="font-mono text-3xl sm:text-4xl font-extrabold tracking-tight text-white tabular-nums">
              {hideBalance ? '₦••••••' : formatNaira(revenue.displayBalanceNgn)}
            </div>

            <p className="text-xs text-emerald-400 font-mono tabular-nums">
              {hideBalance
                ? 'Confirmed credits masked'
                : `Confirmed Credits: ${formatNaira(revenue.totalConfirmedNgn)} · Net After Fees: ${formatNaira(revenue.netEarningsNgn)}`}
            </p>
          </div>

          <div className="text-left sm:text-right space-y-1 text-xs">
            <p className="text-slate-400">Verified Payout Account</p>
            <p className="font-mono font-bold text-white">
              {bank.bankName} · {bank.accountNumber}
            </p>
            <p className="text-slate-400">{bank.accountName}</p>
          </div>
        </div>

        {/* Clean Hairline Earnings Breakdown Strip Inside the Black Balance Box */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 border-t border-slate-800/80 pt-4 text-xs">
          <div>
            <p className="text-slate-400">Active Pro Users</p>
            <p className="mt-1 font-mono text-lg font-bold text-emerald-400 tabular-nums">
              {revenue.activeProUsersCount}{' '}
              <span className="text-xs font-normal text-slate-400">
                / {users.filter((u) => u.role !== 'admin').length} managers
              </span>
            </p>
            <p className="mt-0.5 font-mono text-[11px] text-slate-400 tabular-nums">
              {hideBalance
                ? 'Value hidden'
                : `Monthly ×${revenue.monthlyPassCount} · Season ×${revenue.seasonPassCount}`}
            </p>
          </div>

          <div>
            <p className="text-slate-400">OPAY Bank Transfers</p>
            <p className="mt-1 font-mono text-lg font-bold text-white tabular-nums">
              {hideBalance ? '₦••••' : formatNaira(revenue.bankTransferRevenueNgn)}
            </p>
            <p className="mt-0.5 font-mono text-[11px] text-slate-400 tabular-nums">
              {revenue.bankTransferCount} confirmed · ₦0 fees
            </p>
          </div>

          <div>
            <p className="text-slate-400">Paystack Instant</p>
            <p className="mt-1 font-mono text-lg font-bold text-sky-300 tabular-nums">
              {hideBalance ? '₦••••' : formatNaira(revenue.paystackRevenueNgn)}
            </p>
            <p className="mt-0.5 font-mono text-[11px] text-slate-400 tabular-nums">
              {revenue.paystackCount} paid · Est. fee {hideBalance ? '₦••' : formatNaira(revenue.estimatedPaystackFeesNgn)}
            </p>
          </div>

          <div>
            <p className="text-slate-400">Pending Bank Check</p>
            <p className="mt-1 font-mono text-lg font-bold text-amber-300 tabular-nums">
              {hideBalance ? '₦••••' : formatNaira(revenue.pendingTransfersNgn)}
            </p>
            <p className="mt-0.5 font-mono text-[11px] text-slate-400 tabular-nums">
              {revenue.pendingTransfersCount} waiting · Today {hideBalance ? '₦••' : formatNaira(revenue.todayRevenueNgn)}
            </p>
          </div>
        </div>
      </section>
      )}

      {feedback && (
        <div className="rounded-xl border border-emerald-500/30 bg-emerald-950/30 px-4 py-2.5 text-xs text-emerald-200">
          {feedback}
        </div>
      )}

      {/* TAB 1: BANK TRANSFER CONFIRMATION QUEUE + WHATSAPP SCRIPTS */}
      {section === 'transfers' && (
        <div className="space-y-6">
          <section className="rounded-xl border border-slate-800 bg-[#11192C] p-5 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h2 className="font-display text-sm font-bold text-white">
                  Incoming OPAY Bank Transfers
                </h2>
                <p className="text-xs text-slate-400">
                  Verify credit on your live {bank.bankName} app first, then click Confirm to unlock Pro instantly and credit your balance.
                </p>
              </div>

              <div className="inline-flex items-center gap-1 rounded-lg border border-slate-800 bg-slate-950 p-1">
                {(
                  [
                    { id: 'all', label: 'All' },
                    { id: 'pending_verification', label: 'Pending' },
                    { id: 'confirmed', label: 'Confirmed' },
                    { id: 'rejected', label: 'Not Received' },
                  ] as const
                ).map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setClaimFilter(tab.id)}
                    className={`rounded px-2.5 py-1 text-[11px] font-medium transition-colors whitespace-nowrap cursor-pointer ${
                      claimFilter === tab.id
                        ? 'bg-slate-800 text-white'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>
            </div>

            {filteredClaims.length === 0 ? (
              <div className="rounded-lg border border-slate-800 bg-slate-950/60 p-8 text-center space-y-2">
                <Clock className="mx-auto h-6 w-6 text-slate-500" />
                <p className="text-sm font-medium text-slate-200">No bank transfer requests in this view</p>
                <p className="text-xs text-slate-400 max-w-md mx-auto">
                  Whenever a user sends money to your {bank.bankName} account and submits their transfer details, it appears here immediately for your 1-click confirmation.
                </p>
              </div>
            ) : (
              <div className="divide-y divide-slate-800/80">
                {filteredClaims.map((claim) => (
                  <div
                    key={claim.claimId}
                    className="py-4 first:pt-1 last:pb-1 flex flex-col lg:flex-row lg:items-center justify-between gap-4"
                  >
                    <div className="space-y-1 text-xs">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono font-bold text-white">{claim.claimId}</span>
                        <span className="text-slate-500">·</span>
                        <span className="font-mono font-bold text-emerald-400 tabular-nums">
                          {formatNaira(claim.amountNgn)}
                        </span>
                        <span className="text-slate-500">·</span>
                        <span className="text-slate-300">{claim.planName}</span>
                        <span className="text-slate-500">·</span>
                        <span
                          className={`font-semibold ${
                            claim.status === 'confirmed'
                              ? 'text-emerald-400'
                              : claim.status === 'rejected'
                              ? 'text-rose-400'
                              : 'text-amber-300'
                          }`}
                        >
                          {claim.status === 'confirmed'
                            ? 'Confirmed & Pro Unlocked'
                            : claim.status === 'rejected'
                            ? 'Not Received Yet'
                            : 'Awaiting Your Confirmation'}
                        </span>
                      </div>
                      <p className="text-slate-300">
                        Customer: <strong className="text-white">{claim.fullName}</strong> ({claim.email}) · WhatsApp:{' '}
                        <span className="font-mono text-sky-300">{claim.whatsappNumber}</span>
                      </p>
                      <p className="text-slate-400">
                        Sender Account: <strong className="text-slate-200">{claim.senderAccountName}</strong> via{' '}
                        <strong className="text-slate-200">{claim.bankUsed}</strong>
                        {claim.receiptFileName ? ` · Ref/Note: ${claim.receiptFileName}` : ''}
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      {claim.status !== 'confirmed' && (
                        <button
                          type="button"
                          disabled={busyClaimId === claim.claimId}
                          onClick={() => handleClaimDecision(claim, 'confirm')}
                          className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 px-3.5 py-2 text-xs font-bold text-slate-950 disabled:opacity-60 whitespace-nowrap cursor-pointer"
                        >
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          {busyClaimId === claim.claimId
                            ? 'Confirming...'
                            : 'Confirm Credit & Unlock Pro'}
                        </button>
                      )}
                      {claim.status === 'pending_verification' && (
                        <button
                          type="button"
                          disabled={busyClaimId === claim.claimId}
                          onClick={() => handleClaimDecision(claim, 'reject')}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-rose-500/40 bg-rose-950/30 hover:bg-rose-900/40 px-3 py-2 text-xs font-semibold text-rose-300 disabled:opacity-60 whitespace-nowrap cursor-pointer"
                        >
                          <XCircle className="h-3.5 w-3.5" />
                          Not Received
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* Copyable WhatsApp Scripts */}
          <section className="rounded-xl border border-slate-800 bg-[#11192C] p-5 space-y-4">
            <h2 className="font-display text-sm font-bold text-white flex items-center gap-2">
              <MessageSquareText className="h-4 w-4 text-sky-400" />
              Ready-to-Use WhatsApp Scripts
            </h2>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {scripts.map((s) => (
                <div
                  key={s.id}
                  className="rounded-lg border border-slate-800 bg-slate-950/70 p-4 flex flex-col justify-between gap-3"
                >
                  <div className="space-y-1.5">
                    <p className="text-xs font-semibold text-white">{s.title}</p>
                    <p className="text-xs text-slate-400 whitespace-pre-line leading-relaxed">{s.body}</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => copyScript(s.id, s.body)}
                    className="self-start inline-flex items-center gap-1.5 rounded-md border border-slate-700 bg-slate-800 hover:bg-slate-700 px-3 py-1.5 text-[11px] font-medium text-slate-200 cursor-pointer"
                  >
                    {copiedId === s.id ? (
                      <>
                        <Check className="h-3 w-3 text-emerald-400" />
                        Copied
                      </>
                    ) : (
                      <>
                        <Copy className="h-3 w-3" />
                        Copy Script
                      </>
                    )}
                  </button>
                </div>
              ))}
            </div>
          </section>
        </div>
      )}

      {/* TAB 2: MANAGERS & PRO ACCESS */}
      {section === 'users' && (
        <section className="rounded-xl border border-slate-800 bg-[#11192C] p-5 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="relative flex-1 max-w-sm">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
              <input
                type="text"
                value={userSearch}
                onChange={(e) => setUserSearch(e.target.value)}
                placeholder="Search by name, email, or FPL ID..."
                className="w-full rounded-lg border border-slate-700 bg-slate-950 pl-9 pr-3 py-2 text-xs text-white placeholder:text-slate-500 focus:border-sky-400 focus:outline-none"
              />
            </div>

            <div className="inline-flex items-center gap-1 rounded-lg border border-slate-800 bg-slate-950 p-1 self-start">
              {(
                [
                  { id: 'all', label: `All (${users.length})` },
                  { id: 'pro', label: `Active Pro (${revenue.activeProUsersCount})` },
                  { id: 'renewal_due', label: `Renewal Due (${renewalDueCount})` },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setUserTierFilter(tab.id)}
                  className={`rounded px-2.5 py-1 text-[11px] font-medium transition-colors whitespace-nowrap cursor-pointer ${
                    userTierFilter === tab.id
                      ? 'bg-slate-800 text-white'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>

          {renewalDueCount > 0 && (
            <div className="rounded-lg border border-amber-500/35 bg-amber-950/25 px-4 py-2.5 text-xs text-amber-200 flex items-center justify-between gap-2">
              <span>
                <span className="font-mono font-bold">{renewalDueCount}</span> Monthly Pass{' '}
                {renewalDueCount === 1 ? 'subscriber is' : 'subscribers are'} expired or renewing within 5 days.
              </span>
              {userTierFilter !== 'renewal_due' && (
                <button
                  type="button"
                  onClick={() => setUserTierFilter('renewal_due')}
                  className="font-semibold text-amber-300 underline hover:text-amber-100 whitespace-nowrap cursor-pointer"
                >
                  Filter Due
                </button>
              )}
            </div>
          )}

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-800 text-slate-400">
                <tr>
                  <th className="py-2.5 pr-3 font-medium">Manager Account</th>
                  <th className="px-3 py-2.5 font-medium">Confirmed FPL Team</th>
                  <th className="px-3 py-2.5 font-medium">Access Tier &amp; Renewal</th>
                  <th className="pl-3 py-2.5 font-medium text-right">Admin Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70">
                {filteredUsers
                  .filter((u) => {
                    if (userTierFilter === 'pro') return u.isPro && u.role !== 'admin';
                    if (userTierFilter === 'renewal_due') return getRenewalInfo(u).isDueOrSoon;
                    return true;
                  })
                  .map((u) => {
                    const renewal = getRenewalInfo(u);
                    return (
                  <tr key={u.id} className="hover:bg-slate-900/50">
                    <td className="py-3 pr-3">
                      <div className="font-semibold text-white">
                        {u.fullName}{' '}
                        {u.role === 'admin' && (
                          <span className="font-mono text-[11px] text-emerald-400">· Admin</span>
                        )}
                      </div>
                      <div className="font-mono text-[11px] text-slate-400">{u.email}</div>
                    </td>
                    <td className="px-3 py-3">
                      {u.fplManagerId ? (
                        <div>
                          <div className="text-slate-200 font-medium">{u.fplTeamName}</div>
                          <div className="font-mono text-[11px] text-slate-400">
                            ID #{u.fplManagerId} · {u.fplManagerName}
                          </div>
                        </div>
                      ) : (
                        <span className="text-slate-500">Not linked yet</span>
                      )}
                    </td>
                    <td className="px-3 py-3">
                      {u.isPro ? (
                        <div className="space-y-0.5">
                          <span className="inline-flex items-center gap-1 font-medium text-emerald-400">
                            <CheckCircle2 className="h-3.5 w-3.5" />
                            Pro Active
                          </span>
                          {u.proPlanName && (
                            <div className="text-[11px] text-slate-300">{u.proPlanName}</div>
                          )}
                          {renewal.label && (
                            <div
                              className={`font-mono text-[11px] tabular-nums ${
                                renewal.kind === 'expired'
                                  ? 'text-rose-400 font-semibold'
                                  : renewal.kind === 'soon'
                                  ? 'text-amber-300 font-medium'
                                  : renewal.kind === 'season'
                                  ? 'text-sky-300'
                                  : 'text-slate-400'
                              }`}
                            >
                              {renewal.label}
                            </div>
                          )}
                        </div>
                      ) : u.trialUsed && u.trialStartGw && u.trialEndGw ? (
                        <div className="space-y-0.5">
                          <span className="inline-flex items-center gap-1 font-medium text-sky-300">
                            <Clock className="h-3.5 w-3.5" />
                            4-GW Trial
                          </span>
                          <div className="font-mono text-[11px] text-slate-400">
                            GW {u.trialStartGw}–{u.trialEndGw}
                          </div>
                        </div>
                      ) : (
                        <span className="text-slate-400">Free Tier</span>
                      )}
                    </td>
                    <td className="pl-3 py-3">
                      <div className="flex flex-wrap items-center justify-end gap-2">
                        <div className="flex items-center gap-1">
                          <input
                            type="text"
                            inputMode="numeric"
                            value={editingFplId[u.id] ?? ''}
                            onChange={(e) =>
                              setEditingFplId((prev) => ({
                                ...prev,
                                [u.id]: e.target.value.replace(/[^\d]/g, ''),
                              }))
                            }
                            placeholder="New FPL ID"
                            className="w-24 rounded border border-slate-700 bg-slate-950 px-2 py-1 font-mono text-[11px] text-white placeholder:text-slate-500 focus:border-sky-400 focus:outline-none"
                          />
                          <button
                            type="button"
                            disabled={busyUserId === u.id || !(editingFplId[u.id] ?? '').trim()}
                            onClick={() => handleUpdateFplId(u)}
                            className="rounded border border-slate-700 bg-slate-800 hover:bg-slate-700 px-2 py-1 text-[11px] font-medium text-slate-200 disabled:opacity-40 cursor-pointer"
                          >
                            Save ID
                          </button>
                        </div>

                        {u.role === 'admin' && u.id !== currentUser.id && (
                          <button
                            type="button"
                            disabled={busyUserId === u.id}
                            onClick={() => handleDemoteAdmin(u)}
                            className="inline-flex items-center gap-1 rounded border border-amber-500/40 bg-amber-950/30 hover:bg-amber-900/40 px-2.5 py-1 text-[11px] font-semibold text-amber-300 disabled:opacity-50 cursor-pointer"
                          >
                            Remove Admin
                          </button>
                        )}

                        {u.role !== 'admin' && (
                          <div className="flex items-center gap-1.5">
                            {!u.isPro && (
                              <select
                                value={grantPlanByUser[u.id] ?? 'monthly'}
                                onChange={(e) =>
                                  setGrantPlanByUser((prev) => ({
                                    ...prev,
                                    [u.id]: e.target.value as PlanId,
                                  }))
                                }
                                className="rounded border border-slate-700 bg-slate-950 px-2 py-1 font-mono text-[11px] text-slate-200 focus:border-sky-400 focus:outline-none"
                              >
                                <option value="monthly">₦1,000/mo</option>
                                <option value="season">₦6,500 season</option>
                              </select>
                            )}
                            <button
                              type="button"
                              disabled={busyUserId === u.id}
                              onClick={() => handleTogglePro(u)}
                              className={`inline-flex items-center gap-1 rounded px-2.5 py-1 text-[11px] font-semibold cursor-pointer ${
                                u.isPro
                                  ? 'border border-rose-500/40 bg-rose-950/30 text-rose-300 hover:bg-rose-900/40'
                                  : 'bg-emerald-500 text-slate-950 hover:bg-emerald-400'
                              }`}
                            >
                              <Crown className="h-3 w-3" />
                              {u.isPro ? 'Revoke Pro' : 'Grant Pro'}
                            </button>
                          </div>
                        )}

                        {u.id !== currentUser.id && (
                          confirmDeleteUserId === u.id ? (
                            <div className="flex items-center gap-1">
                              <button
                                type="button"
                                disabled={busyUserId === u.id}
                                onClick={() => handleDeleteUser(u)}
                                className="inline-flex items-center gap-1 rounded bg-rose-600 hover:bg-rose-500 px-2 py-1 text-[11px] font-semibold text-white disabled:opacity-50 cursor-pointer"
                              >
                                {busyUserId === u.id ? 'Deleting...' : 'Confirm Delete'}
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteUserId(null)}
                                className="rounded border border-slate-700 bg-slate-800 hover:bg-slate-700 px-2 py-1 text-[11px] text-slate-300 cursor-pointer"
                              >
                                Cancel
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              disabled={busyUserId === u.id}
                              onClick={() => setConfirmDeleteUserId(u.id)}
                              title={`Delete ${u.email}`}
                              className="inline-flex items-center gap-1 rounded border border-rose-500/35 bg-rose-950/25 hover:bg-rose-900/40 px-2 py-1 text-[11px] font-medium text-rose-300 disabled:opacity-50 cursor-pointer"
                            >
                              <Trash2 className="h-3 w-3" />
                              Delete
                            </button>
                          )
                        )}
                      </div>
                    </td>
                  </tr>
                    );
                  })}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* TAB 3: ALL CREDITS & EARNINGS LEDGER */}
      {section === 'credits' && (
        <section className="rounded-xl border border-slate-800 bg-[#11192C] p-5 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h2 className="font-display text-sm font-bold text-white">
                Confirmed Credits &amp; Earnings History
              </h2>
              <p className="text-xs text-slate-400">
                Every confirmed Naira credit making up your balance — permanently stored in Firestore.
              </p>
            </div>

            <div className="inline-flex items-center gap-1 rounded-lg border border-slate-800 bg-slate-950 p-1">
              {(
                [
                  { id: 'all', label: 'All Credits' },
                  { id: 'bank', label: 'OPAY Transfer' },
                  { id: 'paystack', label: 'Paystack' },
                ] as const
              ).map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setTxChannelFilter(item.id)}
                  className={`rounded px-2.5 py-1 text-[11px] font-medium transition-colors whitespace-nowrap cursor-pointer ${
                    txChannelFilter === item.id
                      ? 'bg-slate-800 text-white'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {item.label}
                </button>
              ))}
            </div>
          </div>

          <div className="relative max-w-sm">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
            <input
              type="text"
              value={txSearch}
              onChange={(e) => setTxSearch(e.target.value)}
              placeholder="Search reference, email, or plan..."
              className="w-full rounded-lg border border-slate-700 bg-slate-950 pl-9 pr-3 py-2 text-xs text-white placeholder:text-slate-500 focus:border-sky-400 focus:outline-none"
            />
          </div>

          {filteredTransactions.length === 0 ? (
            <div className="rounded-lg border border-slate-800 bg-slate-950/60 p-8 text-center space-y-2">
              <Wallet className="mx-auto h-6 w-6 text-slate-500" />
              <p className="text-sm font-medium text-slate-200">No confirmed Naira credits yet</p>
              <p className="text-xs text-slate-400 max-w-md mx-auto">
                As soon as you confirm a bank transfer or grant Pro to a paying customer, the credit appears here permanently and adds to your Balance box above.
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-800 text-slate-400">
                  <tr>
                    <th className="py-2.5 pr-3 font-medium">Reference &amp; Date</th>
                    <th className="px-3 py-2.5 font-medium">Customer</th>
                    <th className="px-3 py-2.5 font-medium">Plan &amp; Channel</th>
                    <th className="pl-3 py-2.5 font-medium text-right">Credit (NGN)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/70">
                  {filteredTransactions.map((tx) => (
                    <tr key={tx.reference} className="hover:bg-slate-900/50">
                      <td className="py-3 pr-3">
                        <div className="font-mono font-semibold text-white">{tx.reference}</div>
                        <div className="font-mono text-[11px] text-slate-400 tabular-nums">
                          {new Date(tx.paidAt).toLocaleString()}
                        </div>
                      </td>
                      <td className="px-3 py-3 font-mono text-slate-200">{tx.email}</td>
                      <td className="px-3 py-3 text-slate-300">
                        {tx.planName} · <span className="text-slate-400">{tx.channel}</span>
                      </td>
                      <td className="pl-3 py-3 text-right font-mono font-bold text-emerald-400 tabular-nums">
                        +{formatNaira(tx.amountNgn)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}
    </div>
  );
};

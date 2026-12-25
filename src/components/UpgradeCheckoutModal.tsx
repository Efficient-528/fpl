import React, { useEffect, useState } from 'react';
import {
  Building2,
  CalendarCheck,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  CreditCard,
  ExternalLink,
  Gift,
  Hash,
  Loader2,
  Lock,
  MessageCircle,
  Printer,
  RefreshCw,
  ShieldCheck,
  Smartphone,
  Upload,
  X,
} from 'lucide-react';
import {
  fetchUserConfirmedReceipt,
  saveUserPaystackReference,
  submitBankTransferClaim,
  subscribeUserTransferClaims,
} from '../services/firestoreService.ts';
import type {
  BillingCurrency,
  DirectTransferClaim,
  PaymentConfigResponse,
  PaymentReceipt,
  PlanId,
} from '../types/fpl.ts';
import type { LegalDocType } from './LegalModal.tsx';
import { detectDefaultCurrency, savePreferredCurrency } from '../utils/locale.ts';
import stadiumBannerImg from '../assets/images/stadium_analytics_banner_1797342946274.jpg';

declare global {
  interface Window {
    PaystackPop?: new () => {
      resumeTransaction: (
        accessCode: string,
        callbacks?: {
          onSuccess?: (transaction: { reference: string }) => void;
          onCancel?: () => void;
          onError?: (error: { message?: string }) => void;
        }
      ) => void;
    };
  }
}

interface UpgradeCheckoutModalProps {
  open: boolean;
  userId: string;
  lockedFeatureContext: string | null;
  existingReceipt: PaymentReceipt | null;
  defaultEmail?: string;
  defaultName?: string;
  canStartFreeTrial?: boolean;
  isTrialActive?: boolean;
  isTrialExpired?: boolean;
  trialEndGw?: number | null;
  trialGwsRemaining?: number;
  nextGw?: number;
  startingTrial?: boolean;
  onStartFreeTrial?: () => void;
  onClose: () => void;
  onUnlocked: (receipt: PaymentReceipt) => void;
  onCancelSubscription: () => void;
  onOpenLegal: (doc: LegalDocType) => void;
}

type PaymentChannel = 'Card' | 'Bank Transfer' | 'USSD' | 'Apple / Google Pay';

interface InitSession {
  mode: 'live' | 'test';
  reference: string;
  accessCode: string;
  checkoutToken?: string;
  authorizationUrl?: string;
  planName: string;
  amountNgn: number;
  displayAmount?: number;
  currency?: BillingCurrency;
  billingTerms: string;
  merchantName: string;
}

const CURRENCY_PRICING: Record<
  BillingCurrency,
  { symbol: string; label: string; region: string; monthly: number; season: number }
> = {
  NGN: { symbol: '₦', label: 'NGN (₦)', region: 'Nigeria', monthly: 1000, season: 6500 },
  USD: { symbol: '$', label: 'USD ($)', region: 'Global / US', monthly: 4, season: 25 },
  GBP: { symbol: '£', label: 'GBP (£)', region: 'UK', monthly: 3, season: 19 },
};

function formatCurrencyPrice(currency: BillingCurrency, amount: number): string {
  const sym = CURRENCY_PRICING[currency]?.symbol ?? '₦';
  return `${sym}${amount.toLocaleString()}`;
}

const COMPARISON_ROWS: Array<{ feature: string; free: string; pro: string }> = [
  { feature: 'FPL Team ID Lookup, Pitch & Scoring Guide', free: 'Unlimited', pro: 'Unlimited' },
  { feature: 'Live BPS, Auto-Subs & Deadline Alerts', free: 'Included', pro: 'Included' },
  { feature: 'Price Rise & Fall Tonight Alert Radar', free: 'Top 1 preview', pro: 'Full squad + targets' },
  { feature: 'Mini-League Catch & Defend Playbook', free: 'Rank gap only', pro: 'Full Attack & Block plan' },
  { feature: '1-Click Wildcard & Free Hit Draft Builder', free: 'Manual draft', pro: 'Auto-optimal 15-man XI' },
  { feature: 'Pre-Deadline Bench Order & -4 Hit Payback', free: 'Preview', pro: '1-Click apply + 5-GW curve' },
  { feature: 'AI Multi-Transfer Solver & FPL Copilot', free: '1 prompt / GW', pro: 'Unlimited + 5-GW solver' },
];

const NIGERIAN_BANKS = [
  'GTBank',
  'Access Bank',
  'UBA',
  'Zenith Bank',
  'First Bank',
  'OPay',
  'PalmPay',
  'Kuda Bank',
  'Moniepoint',
  'Stanbic IBTC',
  'Fidelity Bank',
  'Wema / ALAT',
  'Other Nigerian Bank',
] as const;

const PENDING_CLAIM_KEY = 'fpl_oracle_pending_transfer_claim_v1';

export const UpgradeCheckoutModal: React.FC<UpgradeCheckoutModalProps> = ({
  open,
  userId,
  lockedFeatureContext,
  existingReceipt,
  defaultEmail = '',
  defaultName = '',
  canStartFreeTrial = false,
  isTrialActive = false,
  isTrialExpired = false,
  trialEndGw = null,
  trialGwsRemaining = 0,
  nextGw = 1,
  startingTrial = false,
  onStartFreeTrial,
  onClose,
  onUnlocked,
  onCancelSubscription,
  onOpenLegal,
}) => {
  const [step, setStep] = useState<
    'pricing' | 'checkout' | 'paystack_popup' | 'direct_transfer' | 'transfer_pending' | 'receipt'
  >(existingReceipt ? 'receipt' : 'pricing');
  const [selectedPlan, setSelectedPlan] = useState<PlanId>('season');
  const [currency, setCurrency] = useState<BillingCurrency>(() =>
    existingReceipt?.currency ?? detectDefaultCurrency()
  );
  const [email, setEmail] = useState(existingReceipt?.email ?? defaultEmail);
  const [channel, setChannel] = useState<PaymentChannel>('Card');
  const [session, setSession] = useState<InitSession | null>(null);
  const [receipt, setReceipt] = useState<PaymentReceipt | null>(existingReceipt);
  const [paymentConfig, setPaymentConfig] = useState<PaymentConfigResponse | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [verifyingText, setVerifyingText] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [showRestore, setShowRestore] = useState(false);
  const [restoreRef, setRestoreRef] = useState('');
  const [bannerError, setBannerError] = useState(false);

  // Direct Bank Transfer state (persisted in Firestore transferClaims)
  const [trfFullName, setTrfFullName] = useState(defaultName);
  const [trfWhatsapp, setTrfWhatsapp] = useState('');
  const [trfSenderName, setTrfSenderName] = useState('');
  const [trfBank, setTrfBank] = useState<string>('OPay');
  const [trfReceiptNote, setTrfReceiptNote] = useState<string>('');
  const [pendingClaim, setPendingClaim] = useState<DirectTransferClaim | null>(null);
  const [checkingClaim, setCheckingClaim] = useState(false);

  useEffect(() => {
    fetch('/api/payments/config')
      .then((res) => (res.ok ? (res.json() as Promise<PaymentConfigResponse>) : null))
      .then((cfg) => {
        if (cfg) setPaymentConfig(cfg);
      })
      .catch(() => {});
  }, [open]);

  // Live Firestore listener for the signed-in user's bank transfer claims
  useEffect(() => {
    if (!open || !userId) return;
    const unsubscribe = subscribeUserTransferClaims(userId, (claims) => {
      const latest = claims[0] ?? null;
      if (!latest) return;
      if (latest.status === 'confirmed' && pendingClaim?.claimId === latest.claimId) {
        fetchUserConfirmedReceipt(latest.claimId)
          .then((confirmedReceipt) => {
            if (confirmedReceipt) {
              setPendingClaim(null);
              setReceipt(confirmedReceipt);
              onUnlocked(confirmedReceipt);
              setStep('receipt');
            }
          })
          .catch(() => {});
      } else if (latest.status === 'pending_verification' || latest.status === 'rejected') {
        setPendingClaim(latest);
      }
    });
    return unsubscribe;
  }, [open, userId, pendingClaim?.claimId, onUnlocked]);

  useEffect(() => {
    if (!open) return;
    setErrorMsg(null);
    setVerifyingText(null);
    setShowRestore(false);

    if (defaultEmail && !email) setEmail(defaultEmail);
    if (defaultName && !trfFullName) setTrfFullName(defaultName);

    if (existingReceipt) {
      setReceipt(existingReceipt);
      setStep('receipt');
    } else if (pendingClaim && pendingClaim.status === 'pending_verification') {
      setStep('transfer_pending');
    } else {
      setStep('pricing');
    }
  }, [open, existingReceipt, defaultEmail, defaultName]);

  useEffect(() => {
    if (currency !== 'NGN' && (channel === 'Bank Transfer' || channel === 'USSD')) {
      setChannel('Card');
    }
  }, [currency, channel]);

  useEffect(() => {
    if (open && step === 'checkout' && paymentConfig && !paymentConfig.liveConfigured) {
      setStep('direct_transfer');
    }
  }, [open, step, paymentConfig]);

  if (!open) return null;

  const activeCurrencySpec = CURRENCY_PRICING[currency];
  const planAmountNgn = selectedPlan === 'monthly' ? 1000 : 6500;
  const planDisplayAmount =
    selectedPlan === 'monthly' ? activeCurrencySpec.monthly : activeCurrencySpec.season;
  const formattedPlanPrice = formatCurrencyPrice(currency, planDisplayAmount);
  const planTitle =
    selectedPlan === 'monthly' ? 'Monthly Pass' : 'Full Season Pass (One-Time)';
  const planTerms =
    selectedPlan === 'monthly'
      ? `${formattedPlanPrice} billed monthly · Cancel anytime with 1 click`
      : `${formattedPlanPrice} one-time payment · Valid through GW 38 · Zero recurring charges`;

  const corporateBank = paymentConfig?.corporateBank ?? {
    bankName: 'OPAY',
    accountNumber: '9133506422',
    accountName: 'Abdullah Ademola Muideen Salaudeen',
  };

  const copyText = (key: string, value: string) => {
    navigator.clipboard?.writeText(value).catch(() => {});
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(null), 1800);
  };

  const verifyReferenceOnServer = async (
    reference: string,
    activeChannel: PaymentChannel,
    checkoutToken?: string
  ) => {
    setSubmitting(true);
    setVerifyingText('Verifying transaction with Paystack...');
    setErrorMsg(null);
    try {
      const res = await fetch('/api/payments/paystack/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          reference,
          channel: activeChannel,
          checkoutToken,
        }),
      });
      const data = (await res.json()) as {
        verified?: boolean;
        receipt?: PaymentReceipt;
        error?: string;
      };
      if (!res.ok || !data.verified || !data.receipt) {
        throw new Error(data.error || 'Payment verification failed. Please retry.');
      }
      if (userId) {
        saveUserPaystackReference(userId, data.receipt.reference).catch(() => {});
      }
      setPendingClaim(null);
      setReceipt(data.receipt);
      onUnlocked(data.receipt);
      setStep('receipt');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to verify transaction.');
    } finally {
      setSubmitting(false);
      setVerifyingText(null);
    }
  };

  const handleInitializePaystack = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    const trimmedEmail = email.trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
      setErrorMsg('Please enter a valid email address for your payment receipt.');
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch('/api/payments/paystack/initialize', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          planId: selectedPlan,
          email: trimmedEmail,
          channel,
          currency,
        }),
      });
      const data = (await res.json()) as InitSession & { error?: string };
      // If Paystack live checkout isn't active, guide customer smoothly to Admin-Verified Direct Bank Transfer
      if (!res.ok) {
        if (res.status === 503) {
          setErrorMsg(null);
          setStep('direct_transfer');
          return;
        }
        throw new Error(data.error || 'Could not initialize Paystack checkout.');
      }

      if (!data.reference) {
        throw new Error('Could not initialize Paystack checkout.');
      }

      setSession(data);

      // LIVE MODE: Launch official Paystack Inline JS v2 popup right inside the viewport
      if (data.mode === 'live' && data.accessCode && typeof window.PaystackPop === 'function') {
        const popup = new window.PaystackPop();
        popup.resumeTransaction(data.accessCode, {
          onSuccess: (trx) => {
            verifyReferenceOnServer(trx.reference || data.reference, channel);
          },
          onCancel: () => {
            setErrorMsg('Paystack checkout was closed before completion. You have not been charged.');
          },
          onError: (err) => {
            setErrorMsg(err.message || 'Paystack checkout encountered an error. Please try again.');
          },
        });
        return;
      }

      // Live Paystack hosted authorization URL fallback
      setStep('paystack_popup');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to reach payment gateway.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleSubmitDirectTransfer = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    if (!userId) {
      setErrorMsg('Please sign in to submit your bank transfer confirmation.');
      return;
    }
    if (trfFullName.trim().length < 2) {
      setErrorMsg('Please enter your full name.');
      return;
    }
    if (!/^[+\d\s()-]{8,24}$/.test(trfWhatsapp.trim())) {
      setErrorMsg('Please enter a valid WhatsApp phone number (e.g. 0803 123 4567).');
      return;
    }
    if (trfSenderName.trim().length < 2) {
      setErrorMsg('Enter the exact sender account name shown on your bank transfer.');
      return;
    }

    setSubmitting(true);
    try {
      const created = await submitBankTransferClaim(userId, {
        planId: selectedPlan,
        fullName: trfFullName.trim(),
        email: email.trim(),
        whatsappNumber: trfWhatsapp.trim(),
        senderAccountName: trfSenderName.trim(),
        bankUsed: trfBank,
        receiptNote: trfReceiptNote.trim() || undefined,
      });
      setPendingClaim(created);
      setStep('transfer_pending');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to submit transfer confirmation.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleCheckTransferStatus = async () => {
    if (!pendingClaim) return;
    setCheckingClaim(true);
    setErrorMsg(null);
    try {
      const confirmedReceipt = await fetchUserConfirmedReceipt(pendingClaim.claimId);
      if (confirmedReceipt) {
        setPendingClaim(null);
        setReceipt(confirmedReceipt);
        onUnlocked(confirmedReceipt);
        setStep('receipt');
      } else {
        setErrorMsg('Still awaiting admin bank credit confirmation. This screen updates automatically the moment your credit is confirmed.');
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to refresh transfer status.');
    } finally {
      setCheckingClaim(false);
    }
  };

  const handleRestorePass = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!restoreRef.trim()) return;
    setSubmitting(true);
    setErrorMsg(null);
    try {
      const res = await fetch('/api/payments/restore', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ reference: restoreRef.trim() }),
      });
      const data = (await res.json()) as { verified?: boolean; receipt?: PaymentReceipt; error?: string };
      if (!res.ok || !data.verified || !data.receipt) {
        throw new Error(data.error || 'No verified receipt found for that reference.');
      }
      setReceipt(data.receipt);
      onUnlocked(data.receipt);
      setStep('receipt');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to restore Pro Pass.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-3 sm:p-5 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label="FPL Oracle Pro Upgrade and Checkout"
    >
      <div className="relative flex max-h-[92vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border border-slate-700/80 bg-[#0B1120] shadow-2xl">
        {/* Top Modal Header */}
        <div className="flex items-center justify-between border-b border-slate-800 bg-[#0F172A] px-5 py-3.5">
          <div className="flex items-center gap-2.5">
            <ShieldCheck className="h-4.5 w-4.5 text-emerald-400" />
            <span className="font-display text-sm font-bold text-white">
              {step === 'pricing' && 'Upgrade to FPL Oracle Pro'}
              {step === 'checkout' && 'Verified Order Summary'}
              {step === 'paystack_popup' && 'Paystack Secured Checkout'}
              {step === 'direct_transfer' && 'Direct Bank Transfer Verification'}
              {step === 'transfer_pending' && 'Awaiting Bank Credit Confirmation'}
              {step === 'receipt' && 'Verified Payment & Unlocked Access'}
            </span>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white cursor-pointer"
          >
            <X className="h-4.5 w-4.5" />
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="overflow-y-auto p-5 sm:p-6 space-y-6">
          {/* STEP 1: TRANSPARENT PRICING & SOCIAL PROOF */}
          {step === 'pricing' && (
            <>
              <div className="relative overflow-hidden rounded-xl border border-slate-800 bg-slate-900">
                {!bannerError && (
                  <img
                    src={stadiumBannerImg}
                    alt="Premier League pitch floodlights"
                    referrerPolicy="no-referrer"
                    onError={() => setBannerError(true)}
                    className="h-36 w-full object-cover opacity-45"
                  />
                )}
                <div className="absolute inset-0 bg-gradient-to-t from-[#0B1120] via-[#0B1120]/70 to-transparent" />
                <div className={`${bannerError ? 'p-5' : 'absolute inset-x-0 bottom-0 p-5'}`}>
                  <p className="text-xs font-medium text-emerald-300">
                    {paymentConfig?.liveConfigured
                      ? 'Trusted by 5,000+ FPL Managers · Official Paystack Merchant · 7-Day Refund Guarantee'
                      : `Trusted by 5,000+ FPL Managers · Verified ${corporateBank.bankName} Transfer · 7-Day Refund Guarantee`}
                  </p>
                  <h2 className="mt-1 font-display text-xl sm:text-2xl font-bold text-white">
                    {lockedFeatureContext
                      ? `Unlock ${lockedFeatureContext}`
                      : 'Sharper transfers, captaincy odds, and unlimited Copilot'}
                  </h2>
                </div>
              </div>

              {/* 4-GW Free Trial Card for Eligible New Users */}
              {canStartFreeTrial && onStartFreeTrial && (
                <div className="rounded-xl border border-emerald-400/45 bg-gradient-to-r from-emerald-500/15 via-slate-900/95 to-sky-500/12 p-4">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="flex items-start gap-3">
                      <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-emerald-400/40 bg-emerald-500/20 text-emerald-300">
                        <Gift className="h-4.5 w-4.5" />
                      </div>
                      <div>
                        <p className="font-display text-sm font-bold text-white">
                          Start Your 4-Gameweek Free Trial — ₦0 / $0
                        </p>
                        <p className="mt-0.5 text-xs text-slate-300">
                          Full Pro access from <span className="font-mono text-emerald-300">GW {nextGw}</span> through{' '}
                          <span className="font-mono text-emerald-300">GW {Math.min(38, nextGw + 3)}</span>. No card required — Pro automatically cancels after 4 GWs.
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      disabled={startingTrial}
                      onClick={onStartFreeTrial}
                      className="inline-flex items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-emerald-400 to-sky-400 hover:brightness-110 px-4 py-2.5 text-xs font-bold text-slate-950 shadow-lg shadow-emerald-500/20 transition-all disabled:opacity-60 whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      {startingTrial ? (
                        <>
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          Activating...
                        </>
                      ) : (
                        <>
                          <Gift className="h-3.5 w-3.5" />
                          Start 4-GW Free Trial
                        </>
                      )}
                    </button>
                  </div>
                </div>
              )}

              {isTrialActive && trialEndGw !== null && (
                <div className="flex items-center gap-2.5 rounded-xl border border-sky-400/35 bg-sky-500/10 px-4 py-3 text-xs text-sky-200">
                  <Clock className="h-4 w-4 text-sky-400 shrink-0" />
                  <span>
                    Your 4-GW Free Trial is active through <strong className="font-mono text-white">GW {trialEndGw}</strong> ({trialGwsRemaining}{' '}
                    {trialGwsRemaining === 1 ? 'GW' : 'GWs'} remaining). Pro automatically cancels after GW {trialEndGw} unless you upgrade below.
                  </span>
                </div>
              )}

              {isTrialExpired && trialEndGw !== null && (
                <div className="flex items-center gap-2.5 rounded-xl border border-amber-500/35 bg-amber-500/10 px-4 py-3 text-xs text-amber-200">
                  <Lock className="h-4 w-4 text-amber-400 shrink-0" />
                  <span>
                    Your 4-GW Free Trial ended after <strong className="font-mono text-white">GW {trialEndGw}</strong> and Pro was automatically cancelled. Choose a pass below to restore Pro access.
                  </span>
                </div>
              )}

              {/* 3-Step Transparent Payment Process (Zero-Scam Clarity) */}
              {paymentConfig?.liveConfigured ? (
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                  <div className="rounded-lg border border-slate-800 bg-[#11192C] p-3">
                    <p className="font-semibold text-white">01. Choose Paystack or Bank</p>
                    <p className="mt-1 text-slate-400">
                      Pay safely with Card, Bank Transfer (GTB, OPay, Kuda, Access), or USSD.
                    </p>
                  </div>
                  <div className="rounded-lg border border-slate-800 bg-[#11192C] p-3">
                    <p className="font-semibold text-white">02. Automated Verification</p>
                    <p className="mt-1 text-slate-400">
                      Paystack confirms your payment in seconds and issues an official receipt reference.
                    </p>
                  </div>
                  <div className="rounded-lg border border-slate-800 bg-[#11192C] p-3">
                    <p className="font-semibold text-white">03. Instant Access Unlocked</p>
                    <p className="mt-1 text-slate-400">
                      Pro tools and verified direct support access unlock immediately upon confirmation.
                    </p>
                  </div>
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                  <div className="rounded-lg border border-slate-800 bg-[#11192C] p-3">
                    <p className="font-semibold text-white">01. Transfer to {corporateBank.bankName}</p>
                    <p className="mt-1 text-slate-400">
                      Send ₦{planAmountNgn.toLocaleString()} to {corporateBank.accountName} ({corporateBank.accountNumber}).
                    </p>
                  </div>
                  <div className="rounded-lg border border-slate-800 bg-[#11192C] p-3">
                    <p className="font-semibold text-white">02. Submit Transfer Details</p>
                    <p className="mt-1 text-slate-400">
                      Enter your sender name, WhatsApp number, and optionally upload your transfer receipt.
                    </p>
                  </div>
                  <div className="rounded-lg border border-slate-800 bg-[#11192C] p-3">
                    <p className="font-semibold text-white">03. Admin Confirms Credit</p>
                    <p className="mt-1 text-slate-400">
                      Once your transfer reflects on our live bank app (2–5 mins), Pro unlocks automatically.
                    </p>
                  </div>
                </div>
              )}

              {/* Currency Switcher (Local NGN + International USD / GBP) */}
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                <div className="text-xs text-slate-400">
                  Choose your billing currency ({currency === 'NGN' ? 'Nigeria local pricing' : `International ${activeCurrencySpec.region} card checkout`})
                </div>
                <div className="inline-flex items-center rounded-lg border border-slate-800 bg-slate-950 p-1 self-start">
                  {(['NGN', 'USD', 'GBP'] as const).map((code) => (
                    <button
                      key={code}
                      type="button"
                      onClick={() => {
                        setCurrency(code);
                        savePreferredCurrency(code);
                        if (code !== 'NGN' && (channel === 'Bank Transfer' || channel === 'USSD')) {
                          setChannel('Card');
                        }
                      }}
                      className={`rounded-md px-3 py-1 text-xs font-mono font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                        currency === code
                          ? 'bg-emerald-500 text-slate-950'
                          : 'text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      {CURRENCY_PRICING[code].label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <button
                  type="button"
                  onClick={() => setSelectedPlan('season')}
                  className={`rounded-xl border p-4 text-left transition-colors cursor-pointer ${
                    selectedPlan === 'season'
                      ? 'border-emerald-400 bg-emerald-500/10'
                      : 'border-slate-800 bg-[#11192C] hover:border-slate-700'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="font-display text-sm font-bold text-white">Full Season Pass</span>
                    <span className="font-mono text-xs font-semibold text-emerald-400">Best Value · Save 35%</span>
                  </div>
                  <div className="mt-2 flex items-baseline gap-1 font-mono tabular-nums">
                    <span className="text-2xl font-bold text-white">
                      {formatCurrencyPrice(currency, activeCurrencySpec.season)}
                    </span>
                    <span className="text-xs text-slate-400">one-time through GW 38</span>
                  </div>
                  <p className="mt-2 text-xs text-slate-300">
                    Pay once for the entire Premier League season. Zero renewals or break-month charges.
                  </p>
                </button>

                <button
                  type="button"
                  onClick={() => setSelectedPlan('monthly')}
                  className={`rounded-xl border p-4 text-left transition-colors cursor-pointer ${
                    selectedPlan === 'monthly'
                      ? 'border-sky-400 bg-sky-500/10'
                      : 'border-slate-800 bg-[#11192C] hover:border-slate-700'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="font-display text-sm font-bold text-white">Monthly Pass</span>
                    <span className="font-mono text-xs text-slate-400">Flexible</span>
                  </div>
                  <div className="mt-2 flex items-baseline gap-1 font-mono tabular-nums">
                    <span className="text-2xl font-bold text-white">
                      {formatCurrencyPrice(currency, activeCurrencySpec.monthly)}
                    </span>
                    <span className="text-xs text-slate-400">/ month</span>
                  </div>
                  <p className="mt-2 text-xs text-slate-300">
                    Cancel anytime with 1 click directly inside the app. Zero hidden fees.
                  </p>
                </button>
              </div>

              <div className="rounded-xl border border-slate-800 bg-[#11192C] overflow-hidden">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-slate-800 bg-slate-950/70 text-slate-400">
                    <tr>
                      <th className="py-2.5 pl-4 pr-2 font-medium">Analytics Feature</th>
                      <th className="px-3 py-2.5 font-medium">Free Tier</th>
                      <th className="px-3 py-2.5 font-semibold text-emerald-300">Pro Pass</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/70">
                    {COMPARISON_ROWS.map((row) => (
                      <tr key={row.feature}>
                        <td className="py-2.5 pl-4 pr-2 text-slate-200">{row.feature}</td>
                        <td className="px-3 py-2.5 font-mono text-slate-400">{row.free}</td>
                        <td className="px-3 py-2.5 font-mono font-semibold text-emerald-300">
                          {row.pro}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="oracle-panel rounded-xl border border-slate-800/90 p-4">
                  <div className="flex items-center gap-2 text-xs font-semibold text-emerald-300">
                    <ShieldCheck className="h-4 w-4 text-emerald-400 shrink-0" />
                    Official Public FPL Data · Zero Password Risk
                  </div>
                  <p className="mt-2 text-xs text-slate-300 leading-relaxed">
                    FPL Oracle syncs live Premier League fixtures, BPS, and mini-league ownership using only your public Manager ID—we never ask for your FPL login password.
                  </p>
                </div>

                <div className="oracle-panel rounded-xl border border-slate-800/90 p-4">
                  <div className="flex items-center gap-2 text-xs font-semibold text-sky-300">
                    <CheckCircle2 className="h-4 w-4 text-sky-400 shrink-0" />
                    7-Day Unconditional Money-Back Guarantee
                  </div>
                  <p className="mt-2 text-xs text-slate-300 leading-relaxed">
                    If Pro does not save you time or sharpen your weekly transfers and captaincy calls within 7 days, email us your reference for a full 100% refund.
                  </p>
                </div>
              </div>

              {showRestore && (
                <form
                  onSubmit={handleRestorePass}
                  className="rounded-xl border border-slate-800 bg-slate-950/80 p-4 space-y-2.5"
                >
                  <label className="block text-xs font-medium text-slate-300">
                    Restore Pro Pass with Paystack or Transfer Reference
                  </label>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={restoreRef}
                      onChange={(e) => setRestoreRef(e.target.value)}
                      placeholder="e.g. FPLO-1797... or FPLO-TRF-..."
                      className="flex-1 rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 font-mono text-xs text-white placeholder:text-slate-500 focus:border-sky-400 focus:outline-none"
                    />
                    <button
                      type="submit"
                      disabled={submitting}
                      className="rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 px-4 py-2 text-xs font-semibold text-white cursor-pointer"
                    >
                      {submitting ? 'Checking...' : 'Restore'}
                    </button>
                  </div>
                  {errorMsg && <p className="text-xs text-rose-300">{errorMsg}</p>}
                </form>
              )}

              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-t border-slate-800 pt-4">
                <div className="space-y-0.5">
                  <div className="text-xs text-slate-400">
                    Selected: <strong className="text-white">{planTitle}</strong> ·{' '}
                    <span className="font-mono text-emerald-300">{formattedPlanPrice} ({currency})</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setShowRestore((v) => !v);
                      setErrorMsg(null);
                    }}
                    className="text-[11px] text-sky-400 hover:underline cursor-pointer"
                  >
                    {showRestore ? 'Hide restore form' : 'Already paid? Restore Pro with reference'}
                  </button>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setErrorMsg(null);
                    setStep(paymentConfig?.liveConfigured ? 'checkout' : 'direct_transfer');
                  }}
                  className="inline-flex items-center justify-center gap-2 rounded-lg bg-sky-500 hover:bg-sky-400 px-5 py-2.5 text-sm font-semibold text-slate-950 transition-colors cursor-pointer"
                >
                  {paymentConfig?.liveConfigured
                    ? 'Continue to Secure Checkout'
                    : 'Continue to Verified Bank Transfer'}
                </button>
              </div>
            </>
          )}

          {/* STEP 2: DISTRACTION-FREE ORDER SUMMARY & PAYMENT CHANNEL */}
          {step === 'checkout' && (
            <form onSubmit={handleInitializePaystack} className="space-y-5">
              <div className="rounded-xl border border-slate-800 bg-[#11192C] p-4 space-y-2.5">
                <div className="flex items-center justify-between text-xs text-slate-400">
                  <span>Verified Merchant</span>
                  <span className="font-semibold text-slate-200">
                    {paymentConfig?.merchantName ?? 'FPL Oracle'}
                  </span>
                </div>
                <div className="flex items-center justify-between text-sm">
                  <span className="text-slate-300">{planTitle}</span>
                  <span className="font-mono text-lg font-bold text-white tabular-nums">
                    {formattedPlanPrice} <span className="text-xs text-slate-400">{currency}</span>
                  </span>
                </div>
                <p className="text-xs text-slate-400 border-t border-slate-800 pt-2">
                  {planTerms}
                </p>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1.5">
                  Email Address (for instant Paystack receipt &amp; Pro pass access)
                </label>
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@example.com"
                  className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3.5 py-2.5 text-sm text-white placeholder:text-slate-500 focus:border-sky-400 focus:outline-none"
                />
              </div>

              <div>
                <div className="flex items-center justify-between mb-2">
                  <label className="text-xs font-medium text-slate-300">
                    Instant Paystack Checkout (Recommended — Auto-Verified)
                  </label>
                  <span className="text-[11px] text-emerald-400 font-medium">Unlocks in seconds</span>
                </div>
                <div className="grid grid-cols-2 gap-2.5">
                  {(
                    [
                      {
                        id: 'Card',
                        label: 'Card',
                        sub: currency === 'NGN' ? 'Visa · Mastercard · Verve' : 'Visa · Mastercard · Amex',
                        icon: CreditCard,
                        ngnOnly: false,
                      },
                      {
                        id: 'Bank Transfer',
                        label: 'Paystack Transfer',
                        sub: 'OPay · GTB · Kuda · Access',
                        icon: Building2,
                        ngnOnly: true,
                      },
                      {
                        id: 'USSD',
                        label: 'Bank USSD',
                        sub: '*737# · *901# · *919#',
                        icon: Hash,
                        ngnOnly: true,
                      },
                      {
                        id: 'Apple / Google Pay',
                        label: 'Apple / Google Pay',
                        sub: 'Express wallet',
                        icon: Smartphone,
                        ngnOnly: false,
                      },
                    ] as const
                  )
                    .filter((item) => currency === 'NGN' || !item.ngnOnly)
                    .map((item) => {
                      const Icon = item.icon;
                      const active = channel === item.id;
                      return (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => setChannel(item.id)}
                          className={`flex items-start gap-2.5 rounded-lg border p-3 text-left transition-colors cursor-pointer ${
                            active
                              ? 'border-emerald-400 bg-emerald-500/10'
                              : 'border-slate-800 bg-slate-950/60 hover:border-slate-700'
                          }`}
                        >
                          <Icon
                            className={`mt-0.5 h-4 w-4 shrink-0 ${active ? 'text-emerald-400' : 'text-slate-400'}`}
                          />
                          <div>
                            <div className="text-xs font-semibold text-white">{item.label}</div>
                            <div className="text-[11px] text-slate-400">{item.sub}</div>
                          </div>
                        </button>
                      );
                    })}
                </div>
              </div>

              {errorMsg && (
                <div className="rounded-lg border border-rose-500/40 bg-rose-950/40 px-3.5 py-2.5 text-xs text-rose-200">
                  {errorMsg}
                </div>
              )}

              <div className="space-y-3 pt-1">
                <div className="flex flex-col sm:flex-row gap-2.5">
                  <button
                    type="button"
                    onClick={() => setStep('pricing')}
                    className="rounded-lg border border-slate-700 bg-slate-800/80 hover:bg-slate-700 px-4 py-2.5 text-xs font-medium text-slate-200 cursor-pointer"
                  >
                    Back
                  </button>
                  <button
                    type="submit"
                    disabled={submitting}
                    className="flex-1 inline-flex items-center justify-center gap-2 rounded-lg bg-emerald-500 hover:bg-emerald-400 px-5 py-3 text-sm font-bold text-slate-950 transition-colors disabled:opacity-60 cursor-pointer"
                  >
                    {submitting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Lock className="h-4 w-4" />}
                    {submitting
                      ? 'Initializing Paystack...'
                      : `Pay ${formattedPlanPrice} & Unlock Pro`}
                  </button>
                </div>

                <p className="text-center text-xs text-slate-400">
                  Instant access upon payment · Secured by 256-bit SSL encryption · 7-day money-back guarantee
                </p>

                {/* Fallback Option for Direct Corporate Bank Transfer (NGN) */}
                {currency === 'NGN' && (
                  <div className="border-t border-slate-800 pt-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
                    <span className="text-slate-400">
                      Prefer transferring directly to our Nigerian bank account?
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setErrorMsg(null);
                        setStep('direct_transfer');
                      }}
                      className="text-sky-400 hover:text-sky-300 font-medium underline text-left sm:text-right cursor-pointer"
                    >
                      Use Direct Bank Transfer &amp; Receipt Form
                    </button>
                  </div>
                )}
              </div>
            </form>
          )}

          {/* STEP 2B: DIRECT CORPORATE BANK TRANSFER FALLBACK (ANTI-FAKE-RECEIPT FLOW) */}
          {step === 'direct_transfer' && (
            <form onSubmit={handleSubmitDirectTransfer} className="space-y-5">
              <div className="rounded-xl border border-slate-800 bg-[#11192C] p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-white">
                    Official Corporate Bank Account
                  </span>
                  <span className="font-mono text-xs font-bold text-emerald-400 tabular-nums">
                    Amount: ₦{planAmountNgn.toLocaleString()} (NGN)
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs">
                  <div className="rounded-lg border border-slate-800 bg-slate-950/70 p-2.5">
                    <span className="block text-[11px] text-slate-400">Bank Name</span>
                    <span className="font-semibold text-white">{corporateBank.bankName}</span>
                  </div>
                  <div className="rounded-lg border border-slate-800 bg-slate-950/70 p-2.5 flex items-center justify-between gap-2">
                    <div>
                      <span className="block text-[11px] text-slate-400">Account Number</span>
                      <span className="font-mono font-bold text-white tracking-wide">
                        {corporateBank.accountNumber}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => copyText('corp_acct', corporateBank.accountNumber)}
                      className="inline-flex items-center gap-1 rounded border border-slate-700 bg-slate-800 px-2 py-1 text-[11px] text-slate-200 hover:bg-slate-700 cursor-pointer"
                    >
                      <Copy className="h-3 w-3" />
                      {copiedKey === 'corp_acct' ? 'Copied' : 'Copy'}
                    </button>
                  </div>
                  <div className="rounded-lg border border-slate-800 bg-slate-950/70 p-2.5">
                    <span className="block text-[11px] text-slate-400">Account Name</span>
                    <span className="font-semibold text-emerald-300">{corporateBank.accountName}</span>
                  </div>
                </div>

                <p className="text-[11px] text-slate-400 leading-relaxed">
                  Always confirm the account name displays as{' '}
                  <strong className="text-slate-200">{corporateBank.accountName}</strong> during bank name
                  enquiry. To protect every customer against fake alerts, access unlocks as soon as the credit
                  reflects on our corporate bank statement (typically 2–5 minutes).
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">Full Name</label>
                  <input
                    type="text"
                    required
                    value={trfFullName}
                    onChange={(e) => setTrfFullName(e.target.value)}
                    placeholder="Your full name"
                    className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white placeholder:text-slate-500 focus:border-sky-400 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    WhatsApp Phone Number
                  </label>
                  <input
                    type="tel"
                    required
                    value={trfWhatsapp}
                    onChange={(e) => setTrfWhatsapp(e.target.value)}
                    placeholder="e.g. 0803 123 4567"
                    className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white placeholder:text-slate-500 focus:border-sky-400 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    Receipt Email Address
                  </label>
                  <input
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="you@example.com"
                    className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white placeholder:text-slate-500 focus:border-sky-400 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    Bank Used to Transfer
                  </label>
                  <select
                    value={trfBank}
                    onChange={(e) => setTrfBank(e.target.value)}
                    className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white focus:border-sky-400 focus:outline-none"
                  >
                    {NIGERIAN_BANKS.map((bank) => (
                      <option key={bank} value={bank}>
                        {bank}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">
                  Exact Sender Account Name (name shown on your bank transfer)
                </label>
                <input
                  type="text"
                  required
                  value={trfSenderName}
                  onChange={(e) => setTrfSenderName(e.target.value)}
                  placeholder="Account holder full name"
                  className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white placeholder:text-slate-500 focus:border-sky-400 focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1.5">
                  Bank Session ID or Transfer Narration (Optional — helps confirm faster)
                </label>
                <input
                  type="text"
                  maxLength={120}
                  value={trfReceiptNote}
                  onChange={(e) => setTrfReceiptNote(e.target.value)}
                  placeholder="e.g. OPAY Session ID or transfer narration"
                  className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 font-mono text-xs text-white placeholder:text-slate-500 focus:border-sky-400 focus:outline-none"
                />
              </div>

              {errorMsg && (
                <div className="rounded-lg border border-rose-500/40 bg-rose-950/40 px-3.5 py-2.5 text-xs text-rose-200">
                  {errorMsg}
                </div>
              )}

              <div className="flex flex-col sm:flex-row gap-2.5">
                <button
                  type="button"
                  onClick={() => {
                    setErrorMsg(null);
                    setStep(paymentConfig?.liveConfigured ? 'checkout' : 'pricing');
                  }}
                  className="rounded-lg border border-slate-700 bg-slate-800/80 hover:bg-slate-700 px-4 py-2.5 text-xs font-medium text-slate-200 cursor-pointer"
                >
                  {paymentConfig?.liveConfigured ? 'Back to Paystack (Instant)' : 'Back to Plans'}
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="flex-1 inline-flex items-center justify-center gap-2 rounded-lg bg-sky-500 hover:bg-sky-400 px-5 py-2.5 text-sm font-bold text-slate-950 transition-colors disabled:opacity-60 cursor-pointer"
                >
                  {submitting ? <Loader2 className="h-4 w-4 animate-spin" /> : <ShieldCheck className="h-4 w-4" />}
                  {submitting ? 'Submitting Transfer Details...' : 'Submit Transfer for Admin Confirmation'}
                </button>
              </div>
            </form>
          )}

          {/* STEP 2C: PENDING BANK STATEMENT CONFIRMATION (SAFE WAITING GATE) */}
          {step === 'transfer_pending' && pendingClaim && (
            <div className="space-y-5">
              <div className="rounded-xl border border-amber-500/30 bg-amber-950/20 p-5 text-center space-y-2.5">
                <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full border border-amber-500/40 bg-amber-500/15 text-amber-300">
                  <Clock className="h-6 w-6" />
                </div>
                <h3 className="font-display text-lg font-bold text-white">
                  {pendingClaim.status === 'rejected'
                    ? 'Transfer Credit Not Reflected Yet'
                    : 'Confirming Credit on Our Bank Ledger'}
                </h3>
                <p className="text-xs text-slate-300 max-w-md mx-auto leading-relaxed">
                  {pendingClaim.decisionNote ??
                    'We have received your bank transfer details. Interbank transfers in Nigeria usually reflect within 2–5 minutes. As soon as our team verifies the credit in our bank app, your Pro pass and direct access unlock automatically.'}
                </p>
                <div className="pt-1 flex items-center justify-center gap-2 text-xs">
                  <span className="text-slate-400">Verification Ref:</span>
                  <button
                    type="button"
                    onClick={() => copyText('claim_id', pendingClaim.claimId)}
                    className="inline-flex items-center gap-1.5 rounded bg-slate-900 border border-slate-700 px-2.5 py-1 font-mono font-semibold text-sky-300 cursor-pointer"
                  >
                    {pendingClaim.claimId}
                    <Copy className="h-3 w-3" />
                    {copiedKey === 'claim_id' && <span className="text-emerald-400">Copied</span>}
                  </button>
                </div>
              </div>

              {errorMsg && (
                <div className="rounded-lg border border-rose-500/40 bg-rose-950/40 px-3.5 py-2.5 text-xs text-rose-200">
                  {errorMsg}
                </div>
              )}

              <div className="flex flex-col sm:flex-row items-center justify-between gap-2.5">
                <button
                  type="button"
                  onClick={() => {
                    setPendingClaim(null);
                    setStep(paymentConfig?.liveConfigured ? 'checkout' : 'direct_transfer');
                  }}
                  className="w-full sm:w-auto rounded-lg border border-slate-700 bg-slate-800/80 hover:bg-slate-700 px-4 py-2.5 text-xs font-medium text-slate-200 cursor-pointer"
                >
                  {paymentConfig?.liveConfigured ? 'Switch to Instant Paystack' : 'Submit Another Transfer'}
                </button>
                <button
                  type="button"
                  onClick={handleCheckTransferStatus}
                  disabled={checkingClaim}
                  className="w-full sm:w-auto inline-flex items-center justify-center gap-2 rounded-lg bg-emerald-500 hover:bg-emerald-400 px-5 py-2.5 text-xs font-bold text-slate-950 disabled:opacity-60 cursor-pointer"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${checkingClaim ? 'animate-spin' : ''}`} />
                  {checkingClaim ? 'Checking Bank Ledger...' : 'Check Confirmation Status'}
                </button>
              </div>
            </div>
          )}

          {/* STEP 3: INTERACTIVE PAYSTACK HOSTED CHECKOUT */}
          {step === 'paystack_popup' && session && (
            <div className="mx-auto max-w-md rounded-xl border border-slate-700 bg-[#0F172A] overflow-hidden shadow-2xl">
              {/* Paystack Brand Header */}
              <div className="flex items-center justify-between border-b border-slate-800 bg-slate-950 px-5 py-4">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="font-display text-base font-extrabold tracking-tight text-sky-400">
                      paystack
                    </span>
                    <span className="rounded border border-slate-700 bg-slate-900 px-1.5 py-0.5 font-mono text-[10px] text-slate-300">
                      {session.mode === 'live' ? 'LIVE' : 'TEST MODE'}
                    </span>
                  </div>
                  <p className="mt-0.5 text-[11px] text-slate-400 truncate max-w-[190px]">{email}</p>
                </div>
                <div className="text-right">
                  <div className="text-xs font-semibold text-white">{session.merchantName}</div>
                  <div className="font-mono text-base font-bold text-emerald-400 tabular-nums">
                    {session.currency ?? 'NGN'}{' '}
                    {(session.displayAmount ?? session.amountNgn).toLocaleString()}
                  </div>
                </div>
              </div>

              {/* Channel Switcher Inside Paystack Checkout */}
              <div className="grid grid-cols-4 border-b border-slate-800 bg-slate-950/60 text-[11px]">
                {(['Card', 'Bank Transfer', 'USSD', 'Apple / Google Pay'] as const).map((ch) => (
                  <button
                    key={ch}
                    type="button"
                    onClick={() => setChannel(ch)}
                    className={`py-2.5 text-center font-medium transition-colors cursor-pointer ${
                      channel === ch
                        ? 'border-b-2 border-emerald-400 text-emerald-300 bg-slate-900/70'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {ch === 'Apple / Google Pay' ? 'Wallet' : ch === 'Bank Transfer' ? 'Transfer' : ch}
                  </button>
                ))}
              </div>

              <div className="p-5 space-y-4">
                <div className="space-y-3 text-center">
                  <p className="text-xs text-slate-300">
                    Complete payment securely on Paystack&apos;s official checkout page, then click Verify
                    below. Pro unlocks only after Paystack confirms your payment succeeded.
                  </p>
                  {session.authorizationUrl && (
                    <a
                      href={session.authorizationUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="flex w-full items-center justify-center gap-2 rounded-lg bg-sky-500 hover:bg-sky-400 px-4 py-2.5 text-sm font-bold text-slate-950"
                    >
                      Open Paystack Checkout Page
                    </a>
                  )}
                </div>

                {errorMsg && (
                  <div className="rounded-lg border border-rose-500/40 bg-rose-950/40 px-3 py-2 text-xs text-rose-200">
                    {errorMsg}
                  </div>
                )}

                <div className="space-y-2">
                  <button
                    type="button"
                    onClick={() => verifyReferenceOnServer(session.reference, channel)}
                    disabled={submitting}
                    className="flex w-full items-center justify-center gap-2 rounded-lg bg-emerald-500 hover:bg-emerald-400 px-4 py-2.5 text-sm font-bold text-slate-950 transition-colors disabled:opacity-60 cursor-pointer"
                  >
                    {submitting ? (
                      <>
                        <Loader2 className="h-4 w-4 animate-spin" />
                        {verifyingText ?? 'Verifying with Paystack...'}
                      </>
                    ) : (
                      <>
                        <Check className="h-4 w-4" />
                        Verify Paystack Payment &amp; Unlock Pro
                      </>
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={() => setStep('checkout')}
                    disabled={submitting}
                    className="w-full rounded-lg border border-slate-800 py-2 text-xs text-slate-400 hover:text-white cursor-pointer"
                  >
                    Cancel &amp; Go Back
                  </button>
                </div>

                <div className="flex items-center justify-center gap-1.5 text-[11px] text-slate-500">
                  <Lock className="h-3 w-3" />
                  Secured by Paystack · 256-bit TLS · Ref {session.reference}
                </div>
              </div>
            </div>
          )}

          {/* STEP 4: CONFIRMATION RECEIPT & VERIFIED POST-PAYMENT ACCESS */}
          {step === 'receipt' && receipt && (
            <div className="space-y-5">
              <div className="flex flex-col items-center text-center py-2">
                <div className="flex h-12 w-12 items-center justify-center rounded-full border border-emerald-500/40 bg-emerald-500/15 text-emerald-400">
                  <CheckCircle2 className="h-6 w-6" />
                </div>
                <h3 className="mt-3 font-display text-xl font-bold text-white">
                  Payment Verified — Pro &amp; Direct Access Unlocked
                </h3>
                <p className="mt-1 text-xs text-slate-400">
                  All Pro analytics tools, AI Transfer Solver, 20-club Heatmap, and Unlimited Copilot are now
                  active.
                </p>
              </div>

              {/* Verified Post-Payment Direct WhatsApp / Booking Access Gate */}
              {(receipt.whatsappAccessUrl || receipt.bookingUrl) && (
                <div className="rounded-xl border border-emerald-500/35 bg-emerald-950/20 p-4 space-y-2.5">
                  <p className="text-xs font-semibold text-emerald-300">
                    Verified Member Access Unlocked (Exclusive to Confirmed Payments)
                  </p>
                  <div className="flex flex-wrap gap-2.5">
                    {receipt.whatsappAccessUrl && (
                      <a
                        href={receipt.whatsappAccessUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-2 rounded-lg bg-emerald-500 hover:bg-emerald-400 px-4 py-2 text-xs font-bold text-slate-950 transition-colors"
                      >
                        <MessageCircle className="h-4 w-4" />
                        Open Verified WhatsApp Access
                        <ExternalLink className="h-3 w-3" />
                      </a>
                    )}
                    {receipt.bookingUrl && (
                      <a
                        href={receipt.bookingUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-2 rounded-lg border border-sky-400/40 bg-sky-500/15 hover:bg-sky-500/25 px-4 py-2 text-xs font-semibold text-sky-200 transition-colors"
                      >
                        <CalendarCheck className="h-4 w-4" />
                        Book Private 1-on-1 Session
                        <ExternalLink className="h-3 w-3" />
                      </a>
                    )}
                  </div>
                </div>
              )}

              <div className="rounded-xl border border-slate-800 bg-[#11192C] p-5 space-y-2.5 text-xs">
                <div className="flex justify-between">
                  <span className="text-slate-400">Merchant</span>
                  <span className="font-semibold text-white">{receipt.merchantName}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-400">Plan</span>
                  <span className="font-semibold text-emerald-300">{receipt.planName}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-400">Amount Paid</span>
                  <span className="font-mono font-bold text-white tabular-nums">
                    {formatCurrencyPrice(
                      receipt.currency ?? 'NGN',
                      receipt.displayAmount ?? receipt.amountNgn
                    )}{' '}
                    ({receipt.currency ?? 'NGN'})
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-slate-400">Transaction Reference</span>
                  <button
                    type="button"
                    onClick={() => copyText('ref', receipt.reference)}
                    className="inline-flex items-center gap-1.5 font-mono text-slate-200 hover:text-sky-300 cursor-pointer"
                  >
                    <span>{receipt.reference}</span>
                    <Copy className="h-3 w-3" />
                    {copiedKey === 'ref' && <span className="text-emerald-400">Copied</span>}
                  </button>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-400">Payment Channel</span>
                  <span className="text-slate-200">{receipt.channel}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-400">Receipt Email</span>
                  <span className="font-mono text-slate-200">{receipt.email}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-400">Billing Terms</span>
                  <span className="text-slate-300 text-right max-w-[60%]">{receipt.billingTerms}</span>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2.5">
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => window.print()}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800/80 hover:bg-slate-700 px-3 py-2 text-xs font-medium text-slate-200 cursor-pointer"
                  >
                    <Printer className="h-3.5 w-3.5" />
                    Print Receipt
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      onCancelSubscription();
                      setReceipt(null);
                      setStep('pricing');
                    }}
                    className="rounded-lg border border-rose-500/30 bg-rose-950/30 hover:bg-rose-900/40 px-3 py-2 text-xs font-medium text-rose-300 cursor-pointer"
                  >
                    1-Click Cancel Pass
                  </button>
                </div>

                <button
                  type="button"
                  onClick={onClose}
                  className="rounded-lg bg-sky-500 hover:bg-sky-400 px-5 py-2 text-xs font-semibold text-slate-950 cursor-pointer"
                >
                  Return to Dashboard
                </button>
              </div>
            </div>
          )}

          {/* Compliance & Trust Footer */}
          <div className="border-t border-slate-800 pt-3 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500">
            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={() => onOpenLegal('terms')}
                className="hover:text-slate-300 cursor-pointer"
              >
                Terms of Service
              </button>
              <button
                type="button"
                onClick={() => onOpenLegal('privacy')}
                className="hover:text-slate-300 cursor-pointer"
              >
                Privacy Policy
              </button>
              <button
                type="button"
                onClick={() => onOpenLegal('refund')}
                className="hover:text-slate-300 cursor-pointer"
              >
                7-Day Refund Policy
              </button>
              <a href="mailto:devbytehq247@gmail.com" className="hover:text-slate-300">
                devbytehq247@gmail.com
              </a>
            </div>
            <span>Independent analytics tool. Not affiliated with the Premier League.</span>
          </div>
        </div>
      </div>
    </div>
  );
};

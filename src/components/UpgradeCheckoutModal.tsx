import React, { useEffect, useState } from 'react';
import {
  Building2,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  CreditCard,
  ExternalLink,
  FlaskConical,
  Gift,
  Globe,
  Hash,
  Loader2,
  Lock,
  Printer,
  ShieldCheck,
  Smartphone,
  X,
} from 'lucide-react';
import { saveUserPaystackReference } from '../services/firestoreService.ts';
import type {
  BillingCurrency,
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
  canUsePaymentSim?: boolean;
  paymentSimEnabled?: boolean;
  onTogglePaymentSim?: (nextVal: boolean) => void;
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
type LemonSimMethod = 'Card' | 'Express Wallet' | 'PayPal';

interface InitSession {
  mode: 'live' | 'test';
  simulated?: boolean;
  gateway?: 'paystack' | 'lemonsqueezy';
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

const LEMON_TAX_COUNTRIES: Array<{ code: string; name: string; taxRate: number; taxLabel: string }> = [
  { code: 'US', name: 'United States', taxRate: 0, taxLabel: 'Sales Tax (0%)' },
  { code: 'GB', name: 'United Kingdom', taxRate: 0.2, taxLabel: 'UK VAT (20%)' },
  { code: 'DE', name: 'Germany', taxRate: 0.19, taxLabel: 'EU VAT (19%)' },
  { code: 'CA', name: 'Canada', taxRate: 0.05, taxLabel: 'GST (5%)' },
  { code: 'AU', name: 'Australia', taxRate: 0.1, taxLabel: 'GST (10%)' },
];

const PAYSTACK_USSD_BANKS = [
  { bank: 'GTBank', prefix: '*737*33*' },
  { bank: 'Access Bank', prefix: '*901*000*' },
  { bank: 'UBA', prefix: '*919*000*' },
  { bank: 'Zenith Bank', prefix: '*966*000*' },
] as const;

function formatCurrencyPrice(currency: BillingCurrency, amount: number): string {
  const sym = CURRENCY_PRICING[currency]?.symbol ?? '₦';
  const isWhole = Number.isInteger(amount);
  return `${sym}${amount.toLocaleString(undefined, {
    minimumFractionDigits: isWhole ? 0 : 2,
    maximumFractionDigits: 2,
  })}`;
}

const COMPARISON_ROWS: Array<{ feature: string; free: string; pro: string }> = [
  { feature: 'FPL Team ID Lookup, Interactive Pitch & Bench Subs', free: 'Unlimited', pro: 'Unlimited' },
  { feature: 'Live BPS, Auto-Subs & Deadline Alerts', free: 'Included', pro: 'Included' },
  { feature: '3-Option Best XI Optimizer (Current / FT / Hit)', free: 'Current XI', pro: 'All 3 scenarios' },
  { feature: 'Mini-League Catch & Defend Playbook', free: 'Rank gap only', pro: 'Full Attack & Block plan' },
  { feature: '1-Click Wildcard & Free Hit Draft Builder', free: 'Manual draft', pro: 'Auto-optimal 15-man XI' },
  { feature: 'Pre-Deadline Bench Order & -4 Hit Payback', free: 'Preview', pro: '1-Click apply + 5-GW curve' },
  { feature: 'AI Multi-Transfer Solver & FPL Copilot', free: '1 prompt / GW', pro: 'Unlimited + 5-GW solver' },
];

export const UpgradeCheckoutModal: React.FC<UpgradeCheckoutModalProps> = ({
  open,
  userId,
  lockedFeatureContext,
  existingReceipt,
  defaultEmail = '',
  canUsePaymentSim = false,
  paymentSimEnabled = false,
  onTogglePaymentSim,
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
    'pricing' | 'checkout' | 'paystack_popup' | 'lemonsqueezy_checkout' | 'receipt'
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

  // Payment Simulator interactive preview state (owner-only, never persisted)
  const [simUssdBankIdx, setSimUssdBankIdx] = useState(0);
  const [simLemonMethod, setSimLemonMethod] = useState<LemonSimMethod>('Card');
  const [simTaxCountryCode, setSimTaxCountryCode] = useState('US');

  useEffect(() => {
    fetch('/api/payments/config')
      .then((res) => (res.ok ? (res.json() as Promise<PaymentConfigResponse>) : null))
      .then((cfg) => {
        if (cfg) setPaymentConfig(cfg);
      })
      .catch(() => {});
  }, [open]);

  useEffect(() => {
    if (!open) return;
    setErrorMsg(null);
    setVerifyingText(null);
    setShowRestore(false);

    if (defaultEmail && !email) setEmail(defaultEmail);

    if (existingReceipt) {
      setReceipt(existingReceipt);
      setStep('receipt');
    } else {
      setStep('pricing');
    }
  }, [open, existingReceipt, defaultEmail]);

  useEffect(() => {
    if (currency !== 'NGN' && (channel === 'Bank Transfer' || channel === 'USSD')) {
      setChannel('Card');
    }
  }, [currency, channel]);

  if (!open) return null;

  const isSimActive = Boolean(canUsePaymentSim && paymentSimEnabled);
  const isInternational = currency !== 'NGN';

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

  const selectedTaxCountry =
    LEMON_TAX_COUNTRIES.find((c) => c.code === simTaxCountryCode) ?? LEMON_TAX_COUNTRIES[0];
  const simLemonTaxAmount = Number((planDisplayAmount * selectedTaxCountry.taxRate).toFixed(2));
  const simLemonTotalAmount = Number((planDisplayAmount + simLemonTaxAmount).toFixed(2));

  const copyText = (key: string, value: string) => {
    navigator.clipboard?.writeText(value).catch(() => {});
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(null), 1800);
  };

  const completeSimulatedPayment = async (
    gateway: 'paystack' | 'lemonsqueezy',
    activeChannel: PaymentChannel,
    finalAmount?: number
  ) => {
    if (!isSimActive || !session) return;
    setSubmitting(true);
    setErrorMsg(null);
    setVerifyingText(
      gateway === 'paystack'
        ? 'Confirming Paystack charge & webhook...'
        : 'Confirming Lemon Squeezy order & tax receipt...'
    );
    await new Promise((resolve) => setTimeout(resolve, 900));

    const simReceipt: PaymentReceipt = {
      reference: session.reference,
      planId: selectedPlan,
      planName: session.planName,
      amountNgn: session.amountNgn,
      displayAmount: finalAmount ?? session.displayAmount ?? planDisplayAmount,
      currency: session.currency ?? currency,
      email: email.trim().toLowerCase() || 'manager@fploracle.app',
      channel: activeChannel,
      gateway,
      merchantName: session.merchantName,
      paidAt: new Date().toISOString(),
      mode: 'test',
      billingTerms: session.billingTerms,
    };

    setReceipt(simReceipt);
    onUnlocked(simReceipt);
    setSubmitting(false);
    setVerifyingText(null);
    setStep('receipt');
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

    if (isSimActive) {
      const randomSuffix = Math.random().toString(36).slice(2, 8).toUpperCase();
      setSession({
        mode: 'test',
        simulated: true,
        gateway: 'paystack',
        reference: `FPLO-SIM-PS-${randomSuffix}`,
        accessCode: `SIM_${randomSuffix}`,
        planName: planTitle,
        amountNgn: planAmountNgn,
        displayAmount: planDisplayAmount,
        currency: 'NGN',
        billingTerms: planTerms,
        merchantName: paymentConfig?.merchantName ?? 'FPL Oracle',
      });
      setStep('paystack_popup');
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
      if (!res.ok || !data.reference) {
        throw new Error(data.error || 'Could not initialize Paystack checkout.');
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

  const verifyLemonSqueezyOnServer = async (reference: string) => {
    setSubmitting(true);
    setVerifyingText('Verifying order with Lemon Squeezy...');
    setErrorMsg(null);
    try {
      const res = await fetch('/api/payments/lemonsqueezy/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          reference,
          email: email.trim(),
        }),
      });
      const data = (await res.json()) as {
        verified?: boolean;
        receipt?: PaymentReceipt;
        error?: string;
      };
      if (!res.ok || !data.verified || !data.receipt) {
        throw new Error(
          data.error || 'Lemon Squeezy payment has not been confirmed yet. Please retry.'
        );
      }
      if (userId) {
        saveUserPaystackReference(userId, data.receipt.reference).catch(() => {});
      }
      setReceipt(data.receipt);
      onUnlocked(data.receipt);
      setStep('receipt');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to verify Lemon Squeezy order.');
    } finally {
      setSubmitting(false);
      setVerifyingText(null);
    }
  };

  const handleInitializeLemonSqueezy = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    const trimmedEmail = email.trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
      setErrorMsg('Please enter a valid email address for your international receipt.');
      return;
    }

    if (isSimActive) {
      const randomSuffix = Math.random().toString(36).slice(2, 8).toUpperCase();
      setSimTaxCountryCode(currency === 'GBP' ? 'GB' : 'US');
      setSession({
        mode: 'test',
        simulated: true,
        gateway: 'lemonsqueezy',
        reference: `FPLO-SIM-LS-${randomSuffix}`,
        accessCode: `SIM_LS_${randomSuffix}`,
        planName: planTitle,
        amountNgn: planAmountNgn,
        displayAmount: planDisplayAmount,
        currency,
        billingTerms: planTerms,
        merchantName: paymentConfig?.merchantName ?? 'FPL Oracle',
      });
      setStep('lemonsqueezy_checkout');
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch('/api/payments/lemonsqueezy/initialize', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          planId: selectedPlan,
          email: trimmedEmail,
          currency,
        }),
      });
      const data = (await res.json()) as InitSession & { error?: string; code?: string };
      if (!res.ok || !data.reference || !data.authorizationUrl) {
        throw new Error(data.error || 'Could not initialize Lemon Squeezy checkout.');
      }

      setSession({ ...data, gateway: 'lemonsqueezy' });
      setStep('lemonsqueezy_checkout');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to reach Lemon Squeezy.');
    } finally {
      setSubmitting(false);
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
        <div className="flex items-center justify-between gap-3 border-b border-slate-800 bg-[#0F172A] px-5 py-3.5">
          <div className="flex items-center gap-2.5 min-w-0">
            <ShieldCheck className="h-4.5 w-4.5 text-emerald-400 shrink-0" />
            <span className="font-display text-sm font-bold text-white truncate">
              {step === 'pricing' && 'Upgrade to FPL Oracle Pro'}
              {step === 'checkout' &&
                (isInternational
                  ? 'International Checkout (Lemon Squeezy)'
                  : 'Nigerian Checkout (Paystack)')}
              {step === 'paystack_popup' && 'Paystack Secured Checkout'}
              {step === 'lemonsqueezy_checkout' && 'Lemon Squeezy International Checkout'}
              {step === 'receipt' && 'Verified Payment & Unlocked Access'}
            </span>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {canUsePaymentSim && onTogglePaymentSim && (
              <button
                type="button"
                onClick={() => {
                  const next = !paymentSimEnabled;
                  onTogglePaymentSim(next);
                  setErrorMsg(null);
                  setSession(null);
                  setReceipt(null);
                  if (step === 'paystack_popup' || step === 'lemonsqueezy_checkout' || step === 'receipt') {
                    setStep('pricing');
                  }
                }}
                className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[11px] font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                  isSimActive
                    ? 'border-violet-400/60 bg-violet-500/25 text-violet-100 hover:bg-violet-500/35'
                    : 'border-slate-700 bg-slate-900 text-slate-300 hover:bg-slate-800'
                }`}
              >
                <FlaskConical className="h-3.5 w-3.5 text-violet-300" />
                {isSimActive ? 'Payment Sim: ON' : 'Payment Sim: OFF'}
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Close modal"
              className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white cursor-pointer"
            >
              <X className="h-4.5 w-4.5" />
            </button>
          </div>
        </div>

        {/* Scrollable Body */}
        <div className="overflow-y-auto p-5 sm:p-6 space-y-6">
          {isSimActive && (
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 rounded-xl border border-violet-400/40 bg-violet-950/35 px-4 py-3 text-xs text-violet-100">
              <div className="flex items-center gap-2">
                <FlaskConical className="h-4 w-4 text-violet-300 shrink-0" />
                <span>
                  <strong className="text-white">Payment Simulator Active</strong> · Preview Paystack
                  (NGN) &amp; Lemon Squeezy (USD/GBP) end-to-end with zero real charges.
                </span>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    setCurrency('NGN');
                    setErrorMsg(null);
                    setStep('checkout');
                  }}
                  className="rounded-md border border-emerald-400/45 bg-emerald-500/15 hover:bg-emerald-500/25 px-2.5 py-1 text-[11px] font-semibold text-emerald-200 whitespace-nowrap cursor-pointer"
                >
                  Try Paystack (₦)
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setCurrency('USD');
                    setChannel('Card');
                    setErrorMsg(null);
                    setStep('checkout');
                  }}
                  className="rounded-md border border-amber-400/45 bg-amber-500/15 hover:bg-amber-500/25 px-2.5 py-1 text-[11px] font-semibold text-amber-200 whitespace-nowrap cursor-pointer"
                >
                  Try Lemon Squeezy ($)
                </button>
              </div>
            </div>
          )}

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
                    {isInternational
                      ? 'International Checkout via Lemon Squeezy (Cards · Apple/Google Pay · PayPal) · 7-Day Refund Guarantee'
                      : 'Nigeria Checkout via Paystack (Card · Paystack Transfer · USSD) · 7-Day Refund Guarantee'}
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

              {/* 3-Step Transparent Payment Process */}
              {isInternational ? (
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                  <div className="rounded-lg border border-slate-800 bg-[#11192C] p-3">
                    <p className="font-semibold text-white">01. Global Lemon Squeezy</p>
                    <p className="mt-1 text-slate-400">
                      Pay worldwide in {currency} with Visa, Mastercard, Apple Pay, Google Pay, or PayPal.
                    </p>
                  </div>
                  <div className="rounded-lg border border-slate-800 bg-[#11192C] p-3">
                    <p className="font-semibold text-white">02. Automatic Tax &amp; Receipt</p>
                    <p className="mt-1 text-slate-400">
                      Lemon Squeezy handles global VAT/sales tax and sends an instant verified order receipt.
                    </p>
                  </div>
                  <div className="rounded-lg border border-slate-800 bg-[#11192C] p-3">
                    <p className="font-semibold text-white">03. Instant Pro Unlock</p>
                    <p className="mt-1 text-slate-400">
                      Return to FPL Oracle and all Pro tools, AI Solver, and Copilot unlock immediately.
                    </p>
                  </div>
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                  <div className="rounded-lg border border-slate-800 bg-[#11192C] p-3">
                    <p className="font-semibold text-white">01. Pay via Paystack</p>
                    <p className="mt-1 text-slate-400">
                      Pay safely in NGN with Card, Paystack Transfer, USSD, or Apple/Google Pay.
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
                      All Pro tools, AI Transfer Solver, and Unlimited Copilot unlock immediately.
                    </p>
                  </div>
                </div>
              )}

              {/* Currency Switcher (Local NGN via Paystack + International USD / GBP via Lemon Squeezy) */}
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                <div className="text-xs text-slate-400">
                  {currency === 'NGN'
                    ? 'Nigeria billing (NGN) · Powered by Paystack'
                    : `International billing (${activeCurrencySpec.region}) · Powered by Lemon Squeezy`}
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
                    Restore Pro Pass with Paystack or Lemon Squeezy Reference
                  </label>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={restoreRef}
                      onChange={(e) => setRestoreRef(e.target.value)}
                      placeholder="e.g. FPLO-1797..., FPLO-LS-..., or Order #"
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
                    setStep('checkout');
                  }}
                  className="inline-flex items-center justify-center gap-2 rounded-lg bg-sky-500 hover:bg-sky-400 px-5 py-2.5 text-sm font-semibold text-slate-950 transition-colors cursor-pointer"
                >
                  {isInternational
                    ? 'Continue with Lemon Squeezy'
                    : 'Continue to Paystack Checkout'}
                </button>
              </div>
            </>
          )}

          {/* STEP 2: DISTRACTION-FREE ORDER SUMMARY & PAYMENT GATEWAY */}
          {step === 'checkout' && (
            <form
              onSubmit={isInternational ? handleInitializeLemonSqueezy : handleInitializePaystack}
              className="space-y-5"
            >
              <div className="rounded-xl border border-slate-800 bg-[#11192C] p-4 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-400">
                  <span>Payment Processor</span>
                  <div className="flex items-center gap-2">
                    <span className="font-semibold text-emerald-300">
                      {isInternational ? 'Lemon Squeezy (International)' : 'Paystack (Nigeria)'}
                    </span>
                    <div className="inline-flex items-center rounded-md border border-slate-800 bg-slate-950 p-0.5">
                      {(['NGN', 'USD', 'GBP'] as const).map((code) => (
                        <button
                          key={code}
                          type="button"
                          onClick={() => {
                            setCurrency(code);
                            savePreferredCurrency(code);
                            setErrorMsg(null);
                            if (code !== 'NGN' && (channel === 'Bank Transfer' || channel === 'USSD')) {
                              setChannel('Card');
                            }
                          }}
                          className={`rounded px-2 py-0.5 font-mono text-[10px] font-semibold transition-colors cursor-pointer ${
                            currency === code
                              ? 'bg-emerald-500 text-slate-950'
                              : 'text-slate-400 hover:text-slate-200'
                          }`}
                        >
                          {code}
                        </button>
                      ))}
                    </div>
                  </div>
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
                  Email Address (for instant {isInternational ? 'Lemon Squeezy' : 'Paystack'} receipt &amp; Pro access)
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

              {isInternational ? (
                <div className="rounded-xl border border-slate-800 bg-slate-950/75 p-4 space-y-2.5">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2 text-xs font-semibold text-white">
                      <Globe className="h-4 w-4 text-sky-400 shrink-0" />
                      <span>Lemon Squeezy Global Checkout ({currency})</span>
                    </div>
                    <span className="text-[11px] text-emerald-400 font-medium">
                      {isSimActive ? 'Simulator Ready' : 'Auto-verified'}
                    </span>
                  </div>
                  <p className="text-xs text-slate-400 leading-relaxed">
                    Accepts international Visa, Mastercard, Amex, Apple Pay, Google Pay, and PayPal.
                    Applicable local VAT/sales tax is calculated automatically at checkout.
                  </p>
                  {!isSimActive && paymentConfig && !paymentConfig.lemonSqueezyConfigured && (
                    <div className="rounded-lg border border-amber-500/35 bg-amber-950/30 px-3 py-2 text-[11px] text-amber-200 leading-relaxed">
                      International Lemon Squeezy checkout is not active yet. Nigerian users can switch
                      to NGN above to pay via Paystack.
                    </div>
                  )}
                </div>
              ) : (
                <div className="space-y-3">
                  <div className="flex items-center justify-between">
                    <label className="text-xs font-medium text-slate-300">
                      Paystack Checkout Method (Auto-Verified)
                    </label>
                    <span className="text-[11px] text-emerald-400 font-medium">
                      {isSimActive ? 'Simulator Ready' : 'Unlocks in seconds'}
                    </span>
                  </div>
                  <div className="grid grid-cols-2 gap-2.5">
                    {(
                      [
                        {
                          id: 'Card',
                          label: 'Card',
                          sub: 'Visa · Mastercard · Verve',
                          icon: CreditCard,
                        },
                        {
                          id: 'Bank Transfer',
                          label: 'Paystack Transfer',
                          sub: 'Instant virtual account',
                          icon: Building2,
                        },
                        {
                          id: 'USSD',
                          label: 'Bank USSD',
                          sub: '*737# · *901# · *919#',
                          icon: Hash,
                        },
                        {
                          id: 'Apple / Google Pay',
                          label: 'Apple / Google Pay',
                          sub: 'Express wallet',
                          icon: Smartphone,
                        },
                      ] as const
                    ).map((item) => {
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
                  {!isSimActive && paymentConfig && !paymentConfig.liveConfigured && (
                    <div className="rounded-lg border border-amber-500/35 bg-amber-950/30 px-3 py-2 text-[11px] text-amber-200 leading-relaxed">
                      Nigerian Paystack checkout is awaiting activation. International users can switch
                      to USD or GBP above to pay via Lemon Squeezy.
                    </div>
                  )}
                </div>
              )}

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
                    disabled={
                      submitting ||
                      (!isSimActive &&
                        isInternational &&
                        Boolean(paymentConfig && !paymentConfig.lemonSqueezyConfigured)) ||
                      (!isSimActive &&
                        !isInternational &&
                        Boolean(paymentConfig && !paymentConfig.liveConfigured))
                    }
                    className="flex-1 inline-flex items-center justify-center gap-2 rounded-lg bg-emerald-500 hover:bg-emerald-400 px-5 py-3 text-sm font-bold text-slate-950 transition-colors disabled:opacity-60 cursor-pointer"
                  >
                    {submitting ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : isSimActive ? (
                      <FlaskConical className="h-4 w-4" />
                    ) : (
                      <Lock className="h-4 w-4" />
                    )}
                    {submitting
                      ? isInternational
                        ? 'Creating Lemon Squeezy Checkout...'
                        : 'Initializing Paystack...'
                      : isSimActive
                      ? `Open Simulated ${isInternational ? 'Lemon Squeezy' : 'Paystack'} (${formattedPlanPrice})`
                      : `Pay ${formattedPlanPrice} with ${isInternational ? 'Lemon Squeezy' : 'Paystack'}`}
                  </button>
                </div>

                <p className="text-center text-xs text-slate-400">
                  {isSimActive
                    ? 'Interactive Payment Simulator · Preview real gateway UI & Pro unlock without real charges'
                    : 'Instant access upon payment · Secured by 256-bit SSL encryption · 7-day money-back guarantee'}
                </p>
              </div>
            </form>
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
                {session.simulated ? (
                  <div className="space-y-3.5">
                    {channel === 'Card' && (
                      <div className="rounded-xl border border-slate-800 bg-slate-950/80 p-3.5 space-y-3 text-xs">
                        <div className="flex items-center justify-between text-slate-400">
                          <span>Paystack Test Card</span>
                          <span className="font-mono text-[11px] text-emerald-400">VISA · Instant</span>
                        </div>
                        <div className="rounded-lg border border-slate-800 bg-slate-900 px-3 py-2 font-mono text-sm text-white tracking-wider">
                          4084 0840 8408 4084
                        </div>
                        <div className="grid grid-cols-2 gap-2.5">
                          <div className="rounded-lg border border-slate-800 bg-slate-900 px-3 py-1.5">
                            <span className="block text-[10px] text-slate-500">VALID TILL</span>
                            <span className="font-mono text-xs text-white">12 / 29</span>
                          </div>
                          <div className="rounded-lg border border-slate-800 bg-slate-900 px-3 py-1.5">
                            <span className="block text-[10px] text-slate-500">CVV</span>
                            <span className="font-mono text-xs text-white">408</span>
                          </div>
                        </div>
                      </div>
                    )}

                    {channel === 'Bank Transfer' && (
                      <div className="rounded-xl border border-slate-800 bg-slate-950/80 p-3.5 space-y-2.5 text-xs">
                        <div className="flex items-center justify-between">
                          <span className="text-slate-400">One-Time Paystack Virtual Account</span>
                          <span className="font-mono text-[11px] text-amber-300">Expires 29:45</span>
                        </div>
                        <div className="space-y-1.5 rounded-lg border border-slate-800 bg-slate-900 p-3">
                          <div className="flex justify-between">
                            <span className="text-slate-400">Bank</span>
                            <span className="font-semibold text-white">Paystack-Titan / Wema</span>
                          </div>
                          <div className="flex items-center justify-between">
                            <span className="text-slate-400">Account Number</span>
                            <button
                              type="button"
                              onClick={() => copyText('sim_ps_acct', '7824190531')}
                              className="inline-flex items-center gap-1 font-mono font-bold text-emerald-300 cursor-pointer"
                            >
                              7824190531
                              <Copy className="h-3 w-3" />
                              {copiedKey === 'sim_ps_acct' && <span>Copied</span>}
                            </button>
                          </div>
                          <div className="flex justify-between">
                            <span className="text-slate-400">Exact Amount</span>
                            <span className="font-mono font-bold text-white">
                              ₦{(session.displayAmount ?? session.amountNgn).toLocaleString()}
                            </span>
                          </div>
                        </div>
                        <p className="text-[11px] text-slate-400">
                          Paystack auto-verifies transfers to this temporary account in seconds—no manual screenshot needed.
                        </p>
                      </div>
                    )}

                    {channel === 'USSD' && (
                      <div className="rounded-xl border border-slate-800 bg-slate-950/80 p-3.5 space-y-2.5 text-xs">
                        <label className="block text-slate-400">Select Nigerian Bank for USSD</label>
                        <div className="grid grid-cols-2 gap-1.5">
                          {PAYSTACK_USSD_BANKS.map((b, idx) => (
                            <button
                              key={b.bank}
                              type="button"
                              onClick={() => setSimUssdBankIdx(idx)}
                              className={`rounded-md border px-2.5 py-1.5 text-[11px] font-medium cursor-pointer ${
                                simUssdBankIdx === idx
                                  ? 'border-emerald-400 bg-emerald-500/15 text-emerald-200'
                                  : 'border-slate-800 bg-slate-900 text-slate-300 hover:border-slate-700'
                              }`}
                            >
                              {b.bank}
                            </button>
                          ))}
                        </div>
                        <div className="rounded-lg border border-slate-800 bg-slate-900 px-3 py-2.5 text-center font-mono text-sm font-bold text-emerald-300">
                          {PAYSTACK_USSD_BANKS[simUssdBankIdx].prefix}
                          {session.displayAmount ?? session.amountNgn}*104#
                        </div>
                      </div>
                    )}

                    {channel === 'Apple / Google Pay' && (
                      <div className="rounded-xl border border-slate-800 bg-slate-950/80 p-4 text-center space-y-1.5 text-xs">
                        <Smartphone className="mx-auto h-6 w-6 text-sky-400" />
                        <p className="font-semibold text-white">Express Biometric Wallet</p>
                        <p className="text-slate-400">
                          Confirms ₦{(session.displayAmount ?? session.amountNgn).toLocaleString()} instantly via Face ID / Touch ID on Paystack Checkout.
                        </p>
                      </div>
                    )}
                  </div>
                ) : (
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
                )}

                {errorMsg && (
                  <div className="rounded-lg border border-rose-500/40 bg-rose-950/40 px-3 py-2 text-xs text-rose-200">
                    {errorMsg}
                  </div>
                )}

                <div className="space-y-2">
                  <button
                    type="button"
                    onClick={() =>
                      session.simulated
                        ? completeSimulatedPayment('paystack', channel)
                        : verifyReferenceOnServer(session.reference, channel)
                    }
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
                        {session.simulated
                          ? `Pay ₦${(session.displayAmount ?? session.amountNgn).toLocaleString()} (Simulate Success)`
                          : 'Verify Paystack Payment & Unlock Pro'}
                      </>
                    )}
                  </button>

                  {session.simulated && (
                    <button
                      type="button"
                      disabled={submitting}
                      onClick={() =>
                        setErrorMsg(
                          'Simulated Decline: Your bank declined the test transaction (Insufficient funds). Try again or switch payment method.'
                        )
                      }
                      className="w-full rounded-lg border border-rose-500/35 bg-rose-950/25 hover:bg-rose-950/45 py-2 text-xs font-medium text-rose-300 cursor-pointer"
                    >
                      Simulate Declined Payment
                    </button>
                  )}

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
                  {session.simulated ? 'Simulated Paystack Preview' : 'Secured by Paystack'} · Ref {session.reference}
                </div>
              </div>
            </div>
          )}

          {/* STEP 3B: LEMON SQUEEZY INTERNATIONAL HOSTED CHECKOUT */}
          {step === 'lemonsqueezy_checkout' && session && (
            <div className="mx-auto max-w-md rounded-xl border border-slate-700 bg-[#0F172A] overflow-hidden shadow-2xl">
              <div className="flex items-center justify-between border-b border-slate-800 bg-slate-950 px-5 py-4">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="font-display text-base font-extrabold tracking-tight text-amber-300">
                      Lemon Squeezy
                    </span>
                    <span className="rounded border border-slate-700 bg-slate-900 px-1.5 py-0.5 font-mono text-[10px] text-slate-300">
                      {session.mode === 'live' ? 'LIVE' : 'SIMULATOR'}
                    </span>
                  </div>
                  <p className="mt-0.5 text-[11px] text-slate-400 truncate max-w-[190px]">{email}</p>
                </div>
                <div className="text-right">
                  <div className="text-xs font-semibold text-white">{session.merchantName}</div>
                  <div className="font-mono text-base font-bold text-emerald-400 tabular-nums">
                    {formatCurrencyPrice(
                      session.currency ?? 'USD',
                      session.simulated ? simLemonTotalAmount : (session.displayAmount ?? planDisplayAmount)
                    )}{' '}
                    ({session.currency ?? 'USD'})
                  </div>
                </div>
              </div>

              <div className="p-5 space-y-4">
                {session.simulated ? (
                  <div className="space-y-3.5 text-xs">
                    {/* Country & Automatic Merchant-of-Record Tax Preview */}
                    <div className="rounded-xl border border-slate-800 bg-slate-950/80 p-3.5 space-y-2.5">
                      <div className="flex items-center justify-between gap-2">
                        <label className="text-slate-400">Buyer Country (Auto Tax)</label>
                        <select
                          value={simTaxCountryCode}
                          onChange={(e) => setSimTaxCountryCode(e.target.value)}
                          className="rounded-md border border-slate-700 bg-slate-900 px-2.5 py-1 text-xs text-white focus:border-amber-400 focus:outline-none"
                        >
                          {LEMON_TAX_COUNTRIES.map((c) => (
                            <option key={c.code} value={c.code}>
                              {c.name}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div className="space-y-1 border-t border-slate-800 pt-2 font-mono text-[11px] tabular-nums">
                        <div className="flex justify-between text-slate-400">
                          <span>{session.planName}</span>
                          <span>
                            {formatCurrencyPrice(
                              session.currency ?? 'USD',
                              session.displayAmount ?? planDisplayAmount
                            )}
                          </span>
                        </div>
                        <div className="flex justify-between text-slate-400">
                          <span>{selectedTaxCountry.taxLabel}</span>
                          <span>
                            {formatCurrencyPrice(session.currency ?? 'USD', simLemonTaxAmount)}
                          </span>
                        </div>
                        <div className="flex justify-between font-bold text-white border-t border-slate-800/80 pt-1">
                          <span>Total Due</span>
                          <span className="text-emerald-400">
                            {formatCurrencyPrice(session.currency ?? 'USD', simLemonTotalAmount)}
                          </span>
                        </div>
                      </div>
                    </div>

                    {/* International Payment Method Tabs */}
                    <div className="grid grid-cols-3 gap-1.5 rounded-lg border border-slate-800 bg-slate-950 p-1">
                      {(['Card', 'Express Wallet', 'PayPal'] as const).map((m) => (
                        <button
                          key={m}
                          type="button"
                          onClick={() => setSimLemonMethod(m)}
                          className={`rounded-md py-1.5 text-[11px] font-medium transition-colors cursor-pointer ${
                            simLemonMethod === m
                              ? 'bg-amber-400 text-slate-950 font-semibold'
                              : 'text-slate-400 hover:text-slate-200'
                          }`}
                        >
                          {m}
                        </button>
                      ))}
                    </div>

                    {simLemonMethod === 'Card' && (
                      <div className="rounded-xl border border-slate-800 bg-slate-950/80 p-3 space-y-2.5">
                        <div className="flex items-center justify-between text-slate-400">
                          <span>Global Test Card</span>
                          <span className="font-mono text-[11px] text-amber-300">Stripe / LS Test</span>
                        </div>
                        <div className="rounded-lg border border-slate-800 bg-slate-900 px-3 py-2 font-mono text-sm text-white tracking-wider">
                          4242 4242 4242 4242
                        </div>
                        <div className="grid grid-cols-2 gap-2">
                          <div className="rounded-lg border border-slate-800 bg-slate-900 px-3 py-1.5">
                            <span className="block text-[10px] text-slate-500">EXPIRES</span>
                            <span className="font-mono text-xs text-white">12 / 29</span>
                          </div>
                          <div className="rounded-lg border border-slate-800 bg-slate-900 px-3 py-1.5">
                            <span className="block text-[10px] text-slate-500">CVC</span>
                            <span className="font-mono text-xs text-white">424</span>
                          </div>
                        </div>
                      </div>
                    )}

                    {simLemonMethod === 'Express Wallet' && (
                      <div className="rounded-xl border border-slate-800 bg-slate-950/80 p-4 text-center space-y-1">
                        <Smartphone className="mx-auto h-5 w-5 text-amber-300" />
                        <p className="font-semibold text-white">Apple Pay / Google Pay</p>
                        <p className="text-[11px] text-slate-400">
                          1-tap checkout in {session.currency ?? 'USD'} handled by Lemon Squeezy as Merchant of Record.
                        </p>
                      </div>
                    )}

                    {simLemonMethod === 'PayPal' && (
                      <div className="rounded-xl border border-slate-800 bg-slate-950/80 p-4 text-center space-y-1">
                        <Globe className="mx-auto h-5 w-5 text-sky-400" />
                        <p className="font-semibold text-white">PayPal Express Checkout</p>
                        <p className="text-[11px] text-slate-400">
                          Lemon Squeezy handles PayPal settlement globally and pays out directly to your USD account.
                        </p>
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="space-y-3 text-center">
                    <p className="text-xs text-slate-300 leading-relaxed">
                      Complete your international payment securely on Lemon Squeezy (Cards, Apple Pay,
                      Google Pay, or PayPal), then tap Verify below to unlock Pro immediately.
                    </p>
                    {session.authorizationUrl && (
                      <a
                        href={session.authorizationUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="flex w-full items-center justify-center gap-2 rounded-lg bg-amber-400 hover:bg-amber-300 px-4 py-2.5 text-sm font-bold text-slate-950 transition-colors"
                      >
                        <span>Open Lemon Squeezy Checkout</span>
                        <ExternalLink className="h-4 w-4 shrink-0" />
                      </a>
                    )}
                  </div>
                )}

                {errorMsg && (
                  <div className="rounded-lg border border-rose-500/40 bg-rose-950/40 px-3 py-2 text-xs text-rose-200">
                    {errorMsg}
                  </div>
                )}

                <div className="space-y-2">
                  <button
                    type="button"
                    onClick={() =>
                      session.simulated
                        ? completeSimulatedPayment(
                            'lemonsqueezy',
                            simLemonMethod === 'Express Wallet' ? 'Apple / Google Pay' : 'Card',
                            simLemonTotalAmount
                          )
                        : verifyLemonSqueezyOnServer(session.reference)
                    }
                    disabled={submitting}
                    className="flex w-full items-center justify-center gap-2 rounded-lg bg-emerald-500 hover:bg-emerald-400 px-4 py-2.5 text-sm font-bold text-slate-950 transition-colors disabled:opacity-60 cursor-pointer"
                  >
                    {submitting ? (
                      <>
                        <Loader2 className="h-4 w-4 animate-spin" />
                        {verifyingText ?? 'Verifying with Lemon Squeezy...'}
                      </>
                    ) : (
                      <>
                        <Check className="h-4 w-4" />
                        {session.simulated
                          ? `Complete Order · ${formatCurrencyPrice(
                              session.currency ?? 'USD',
                              simLemonTotalAmount
                            )} (Simulate Paid)`
                          : 'Verify Lemon Squeezy Payment & Unlock Pro'}
                      </>
                    )}
                  </button>

                  {session.simulated && (
                    <button
                      type="button"
                      disabled={submitting}
                      onClick={() =>
                        setErrorMsg(
                          'Simulated Decline: Card authentication failed (3D Secure test failure). Please try another payment method.'
                        )
                      }
                      className="w-full rounded-lg border border-rose-500/35 bg-rose-950/25 hover:bg-rose-950/45 py-2 text-xs font-medium text-rose-300 cursor-pointer"
                    >
                      Simulate Card Declined
                    </button>
                  )}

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
                  {session.simulated ? 'Simulated Lemon Squeezy Preview' : 'Secured by Lemon Squeezy'} · Ref {session.reference}
                </div>
              </div>
            </div>
          )}

          {/* STEP 4: CONFIRMATION RECEIPT & VERIFIED POST-PAYMENT ACCESS */}
          {step === 'receipt' && receipt && (
            <div className="space-y-5">
              {receipt.reference.startsWith('FPLO-SIM-') && (
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 rounded-xl border border-violet-400/40 bg-violet-950/35 px-4 py-2.5 text-xs text-violet-100">
                  <span>
                    <strong className="text-white">Simulated Receipt</strong> · No real payment was
                    charged and nothing was written to live revenue.
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      const nextCurrency: BillingCurrency =
                        receipt.gateway === 'lemonsqueezy' ? 'NGN' : 'USD';
                      onCancelSubscription();
                      setReceipt(null);
                      setCurrency(nextCurrency);
                      setChannel('Card');
                      setStep('checkout');
                    }}
                    className="rounded-md border border-violet-400/50 bg-violet-500/20 hover:bg-violet-500/30 px-2.5 py-1 text-[11px] font-semibold text-white whitespace-nowrap cursor-pointer"
                  >
                    {receipt.gateway === 'lemonsqueezy'
                      ? 'Test Paystack (NGN) Next'
                      : 'Test Lemon Squeezy ($) Next'}
                  </button>
                </div>
              )}

              <div className="flex flex-col items-center text-center py-2">
                <div className="flex h-12 w-12 items-center justify-center rounded-full border border-emerald-500/40 bg-emerald-500/15 text-emerald-400">
                  <CheckCircle2 className="h-6 w-6" />
                </div>
                <h3 className="mt-3 font-display text-xl font-bold text-white">
                  {receipt.reference.startsWith('FPLO-SIM-')
                    ? 'Simulated Payment Verified — Pro Unlocked'
                    : 'Payment Verified — Pro Unlocked'}
                </h3>
                <p className="mt-1 text-xs text-slate-400">
                  All Pro analytics tools, AI Transfer Solver, Chip Adviser, Mini-League Playbook, and
                  Unlimited Copilot are now active.
                </p>
              </div>

              <div className="rounded-xl border border-slate-800 bg-[#11192C] p-5 space-y-2.5 text-xs">
                <div className="flex justify-between">
                  <span className="text-slate-400">Merchant</span>
                  <span className="font-semibold text-white">{receipt.merchantName}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-400">Gateway</span>
                  <span className="font-semibold text-sky-300">
                    {receipt.gateway === 'lemonsqueezy' ? 'Lemon Squeezy' : 'Paystack'}
                    {receipt.mode === 'test' ? ' (Simulated)' : ''}
                  </span>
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
                    {receipt.reference.startsWith('FPLO-SIM-')
                      ? 'Reset Simulation'
                      : '1-Click Cancel Pass'}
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

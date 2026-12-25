import React, { useEffect, useState } from 'react';
import {
  Building2,
  CheckCircle2,
  Copy,
  CreditCard,
  Download,
  Laptop,
  Share,
  ShieldCheck,
  Smartphone,
  Sparkles,
} from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall.ts';
import type { PaymentConfigResponse } from '../types/fpl.ts';
import { detectDefaultCurrency, getLocalPriceChangeWindow } from '../utils/locale.ts';
import oracleCrestImg from '../assets/images/oracle_tactical_crest_1797342950111.jpg';

interface GuideAndPwaViewProps {
  onOpenUpgrade?: () => void;
}

export const GuideAndPwaView: React.FC<GuideAndPwaViewProps> = ({ onOpenUpgrade }) => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [installFeedback, setInstallFeedback] = useState<string | null>(null);
  const [imgFailed, setImgFailed] = useState(false);
  const [paymentConfig, setPaymentConfig] = useState<PaymentConfigResponse | null>(null);
  const [copiedAcct, setCopiedAcct] = useState(false);
  const detectedCurrency = detectDefaultCurrency();
  const [showNgnBankDetails, setShowNgnBankDetails] = useState(detectedCurrency === 'NGN');
  const localPriceWindow = getLocalPriceChangeWindow();

  useEffect(() => {
    fetch('/api/payments/config')
      .then((res) => (res.ok ? (res.json() as Promise<PaymentConfigResponse>) : null))
      .then((cfg) => {
        if (cfg) setPaymentConfig(cfg);
      })
      .catch(() => {});
  }, []);

  const handleInstallClick = async () => {
    if (isInstallable) {
      const accepted = await install();
      setInstallFeedback(
        accepted
          ? 'FPL Oracle has been added to your home screen / desktop apps.'
          : 'Installation dismissed — you can install anytime from this guide.'
      );
    } else if (isIOS) {
      setInstallFeedback(
        'On iPhone/iPad Safari: tap the Share icon at the bottom bar, scroll down, and tap "Add to Home Screen".'
      );
    } else {
      setInstallFeedback(
        'Open your browser menu (⋮ in Chrome or Edge) and select "Install FPL Oracle" or "Add to Home Screen".'
      );
    }
  };

  const bank = paymentConfig?.corporateBank ?? {
    bankName: 'OPAY',
    accountNumber: '9133506422',
    accountName: 'Abdullah Ademola Muideen Salaudeen',
  };

  const handleCopyAccount = () => {
    navigator.clipboard?.writeText(bank.accountNumber).catch(() => {});
    setCopiedAcct(true);
    setTimeout(() => setCopiedAcct(false), 1800);
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-xl sm:text-2xl font-bold text-white">
          Payment Guide, Analytics Manual &amp; Install App
        </h1>
        <p className="text-sm text-slate-400">
          Step-by-step instructions to pay and unlock Pro safely, plus how to install FPL Oracle on your phone or laptop
        </p>
      </div>

      {/* STEP-BY-STEP PAYMENT & PRO UNLOCK GUIDE FOR USERS */}
      <section className="rounded-xl border border-sky-500/30 bg-[#11192C] p-5 sm:p-6 space-y-5">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b border-slate-800 pb-4">
          <div className="space-y-1">
            <h2 className="font-display text-lg font-bold text-white flex items-center gap-2">
              <ShieldCheck className="h-5 w-5 text-emerald-400" />
              How to Complete Payment &amp; Unlock Your Pro Account
            </h2>
            <p className="text-xs sm:text-sm text-slate-300 max-w-2xl">
              Every payment is verified before Pro access is unlocked so your account and money stay 100% protected. Follow these 4 quick steps:
            </p>
          </div>
          {onOpenUpgrade && (
            <button
              type="button"
              onClick={onOpenUpgrade}
              className="inline-flex items-center justify-center gap-2 rounded-lg bg-sky-500 hover:bg-sky-400 px-4 py-2.5 text-xs font-bold text-slate-950 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <CreditCard className="h-4 w-4" />
              Start Pro Payment
            </button>
          )}
        </div>

        {/* 4-Step Visual Walkthrough */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5 text-xs">
          <div className="rounded-lg border border-slate-800 bg-slate-950/70 p-4 space-y-1.5">
            <p className="font-mono text-emerald-400 font-bold">01. Select Your Plan</p>
            <p className="font-semibold text-white">Choose Monthly or Season Pass</p>
            <p className="text-slate-400 leading-relaxed">
              Click <strong className="text-slate-200">Upgrade to Pro</strong> and pick Monthly (
              <span className="font-mono text-white">₦1,000 / $4 / £3</span>) or the one-time Full Season Pass (
              <span className="font-mono text-white">₦6,500 / $25 / £19</span>).
            </p>
          </div>

          <div className="rounded-lg border border-slate-800 bg-slate-950/70 p-4 space-y-1.5">
            <p className="font-mono text-emerald-400 font-bold">02. Send Exact Payment</p>
            <p className="font-semibold text-white">
              {paymentConfig?.liveConfigured ? 'Global Card, Wallet or Local Transfer' : 'Complete Verified Payment'}
            </p>
            <p className="text-slate-400 leading-relaxed">
              {paymentConfig?.liveConfigured
                ? 'Pay instantly in USD, GBP, or NGN using Visa, Mastercard, Apple Pay, or local Nigerian channels.'
                : 'Choose your currency at checkout (USD, GBP, or NGN) and follow the verified confirmation steps.'}
            </p>
          </div>

          <div className="rounded-lg border border-slate-800 bg-slate-950/70 p-4 space-y-1.5">
            <p className="font-mono text-emerald-400 font-bold">03. Instant Receipt Reference</p>
            <p className="font-semibold text-white">Keep Your FPLO Reference</p>
            <p className="text-slate-400 leading-relaxed">
              Every verified checkout generates a unique <span className="font-mono text-sky-300">FPLO-</span>{' '}
              reference you can use to restore Pro across phones, tablets, and laptops anytime.
            </p>
          </div>

          <div className="rounded-lg border border-slate-800 bg-slate-950/70 p-4 space-y-1.5">
            <p className="font-mono text-emerald-400 font-bold">04. Automatic Pro Unlock</p>
            <p className="font-semibold text-white">Synced Across Every Device</p>
            <p className="text-slate-400 leading-relaxed">
              Once confirmed, your Pro Pass unlocks across all tabs—including Catch &amp; Defend mini-league
              playbooks, 1-Click Wildcard drafts, and tonight&apos;s{' '}
              <span className="font-mono text-slate-200">{localPriceWindow}</span> price-change radar.
            </p>
          </div>
        </div>

        {/* Nigerian Corporate Bank Transfer Box (Shown by default for NGN locale; optional toggle globally) */}
        {showNgnBankDetails ? (
          <div className="rounded-lg border border-slate-800 bg-slate-950/80 p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
            <div className="flex items-start gap-3">
              <Building2 className="h-5 w-5 text-emerald-400 shrink-0 mt-0.5" />
              <div className="space-y-1 text-xs">
                <p className="font-semibold text-white">Nigeria Direct Bank Transfer Account (NGN Only)</p>
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-slate-300">
                  <span>
                    Bank: <strong className="text-white">{bank.bankName}</strong>
                  </span>
                  <span>
                    Account Number: <strong className="font-mono text-emerald-300">{bank.accountNumber}</strong>
                  </span>
                  <span>
                    Account Name: <strong className="text-white">{bank.accountName}</strong>
                  </span>
                </div>
                <p className="text-[11px] text-slate-400">
                  Important: Screenshots alone never unlock Pro—access activates only after real credit confirmation on our bank statement.
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={handleCopyAccount}
              className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 hover:bg-slate-700 px-3.5 py-2 text-xs font-medium text-slate-200 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Copy className="h-3.5 w-3.5" />
              {copiedAcct ? 'Account Number Copied' : 'Copy Account Number'}
            </button>
          </div>
        ) : (
          <div className="flex items-center justify-between rounded-lg border border-slate-800/80 bg-slate-950/60 px-4 py-2.5 text-xs text-slate-400">
            <span>Paying from Nigeria via local bank transfer (NGN)?</span>
            <button
              type="button"
              onClick={() => setShowNgnBankDetails(true)}
              className="text-sky-400 hover:text-sky-300 font-medium underline cursor-pointer"
            >
              Show NGN Bank Details
            </button>
          </div>
        )}
      </section>

      {/* Prominent PWA Download / Install From Web Card */}
      <section className="rounded-xl border border-emerald-500/30 bg-[#11192C] p-5 sm:p-6">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-5">
          <div className="flex items-start gap-4">
            <div className="h-16 w-16 shrink-0 overflow-hidden rounded-2xl border border-slate-700 bg-slate-950 flex items-center justify-center">
              {!imgFailed ? (
                <img
                  src={oracleCrestImg}
                  alt="FPL Oracle App Icon"
                  referrerPolicy="no-referrer"
                  onError={() => setImgFailed(true)}
                  className="h-full w-full object-cover"
                />
              ) : (
                <Sparkles className="h-7 w-7 text-emerald-400" />
              )}
            </div>

            <div>
              <h2 className="font-display text-lg font-bold text-white">
                Download FPL Oracle from Your Web Browser (No App Store Needed)
              </h2>
              <p className="mt-1 text-sm text-slate-300 max-w-2xl">
                FPL Oracle is built as a fast Progressive Web App (PWA). Install it directly to your
                phone home screen or desktop dock for full-screen live BPS tracking, instant launch,
                and cached offline squad access.
              </p>
            </div>
          </div>

          <div className="shrink-0">
            {isInstalled ? (
              <div className="inline-flex items-center gap-2 rounded-lg border border-emerald-500/40 bg-emerald-500/15 px-4 py-2.5 text-xs font-semibold text-emerald-300">
                <CheckCircle2 className="h-4 w-4" />
                Installed on This Device
              </div>
            ) : (
              <button
                type="button"
                onClick={handleInstallClick}
                className="inline-flex items-center justify-center gap-2 rounded-lg border border-slate-700 bg-slate-800 hover:bg-slate-700 px-4 py-2.5 text-sm font-semibold text-white transition-colors whitespace-nowrap cursor-pointer"
              >
                <Download className="h-4 w-4 text-emerald-400" />
                {isInstallable ? 'Install App Now' : 'How to Install App'}
              </button>
            )}
          </div>
        </div>

        {installFeedback && (
          <div className="mt-4 rounded-lg border border-sky-500/30 bg-sky-500/10 px-4 py-2.5 text-xs text-sky-200">
            {installFeedback}
          </div>
        )}

        {/* Step-by-Step Platform Download Instructions */}
        <div className="mt-6 grid grid-cols-1 md:grid-cols-3 gap-4">
          <div className="rounded-lg border border-slate-800 bg-slate-950/70 p-4">
            <div className="flex items-center gap-2 text-sm font-semibold text-white">
              <Smartphone className="h-4 w-4 text-emerald-400" />
              Android (Chrome / Edge)
            </div>
            <ol className="mt-2.5 space-y-1.5 text-xs text-slate-300 list-decimal list-inside leading-relaxed">
              <li>Open FPL Oracle in Chrome on your Android phone.</li>
              <li>Tap the <strong className="text-white">Install App Now</strong> button above, or tap the three-dot menu (<strong className="text-white">⋮</strong>) in the top-right corner.</li>
              <li>Select <strong className="text-white">Install app</strong> or <strong className="text-white">Add to Home screen</strong>.</li>
              <li>Confirm — FPL Oracle appears on your home screen like a native app.</li>
            </ol>
          </div>

          <div className="rounded-lg border border-slate-800 bg-slate-950/70 p-4">
            <div className="flex items-center gap-2 text-sm font-semibold text-white">
              <Share className="h-4 w-4 text-sky-400" />
              iPhone &amp; iPad (Safari)
            </div>
            <ol className="mt-2.5 space-y-1.5 text-xs text-slate-300 list-decimal list-inside leading-relaxed">
              <li>Open FPL Oracle in <strong className="text-white">Safari</strong> (iOS requires Safari for web app installs).</li>
              <li>Tap the <strong className="text-white">Share</strong> button (square with upward arrow) in the bottom toolbar.</li>
              <li>Scroll down and tap <strong className="text-white">Add to Home Screen</strong>.</li>
              <li>Tap <strong className="text-white">Add</strong> in the top-right to launch full-screen anytime.</li>
            </ol>
          </div>

          <div className="rounded-lg border border-slate-800 bg-slate-950/70 p-4">
            <div className="flex items-center gap-2 text-sm font-semibold text-white">
              <Laptop className="h-4 w-4 text-amber-400" />
              Desktop (Windows / Mac)
            </div>
            <ol className="mt-2.5 space-y-1.5 text-xs text-slate-300 list-decimal list-inside leading-relaxed">
              <li>Visit FPL Oracle in Chrome, Brave, or Microsoft Edge.</li>
              <li>Click the <strong className="text-white">Install</strong> monitor icon on the right side of your address bar.</li>
              <li>Click <strong className="text-white">Install</strong> to pin FPL Oracle to your Dock, Start Menu, or Taskbar.</li>
              <li>Enjoy instant standalone window access on matchdays.</li>
            </ol>
          </div>
        </div>
      </section>

      {/* FPL Analytics Reference Guide */}
      <section className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div className="rounded-xl border border-slate-800 bg-[#11192C] p-5 space-y-2">
          <h3 className="font-display text-sm font-semibold text-white">
            How Live Auto-Subs &amp; FT Detection Work
          </h3>
          <p className="text-xs text-slate-300 leading-relaxed">
            Matches marked either <span className="font-mono text-emerald-300">finished</span> or{' '}
            <span className="font-mono text-emerald-300">finished_provisional</span> immediately count
            as Full Time (FT). If any starter finishes FT with <span className="font-mono">0&apos;</span>{' '}
            played, FPL Oracle automatically brings in your highest-priority eligible bench player while
            enforcing official FPL formation rules (1 GKP, minimum 3 DEF, 2 MID, 1 FWD).
          </p>
        </div>

        <div className="rounded-xl border border-slate-800 bg-[#11192C] p-5 space-y-2">
          <h3 className="font-display text-sm font-semibold text-white">
            Effective Ownership (EO %) &amp; Rank Threat Alerts
          </h3>
          <p className="text-xs text-slate-300 leading-relaxed">
            League EO combines starting ownership plus +100% for every rival captaincy and +200% for
            Triple Captain. Whenever an unowned or non-captained player exceeds{' '}
            <span className="font-mono text-rose-300">100% EO</span> in your mini-league, Live BPS flags
            them in red so you know exactly who can hurt your rank.
          </p>
        </div>

        <div className="rounded-xl border border-slate-800 bg-[#11192C] p-5 space-y-2">
          <h3 className="font-display text-sm font-semibold text-white">
            Set-Piece Badges (PK1 / FK1 / CK1) &amp; Team News
          </h3>
          <p className="text-xs text-slate-300 leading-relaxed">
            Scout &amp; Prices highlights first-choice penalty (<span className="font-mono text-emerald-300">PK1</span>),
            direct free-kick (<span className="font-mono text-sky-300">FK1</span>), and corner takers (
            <span className="font-mono text-amber-300">CK1</span>) directly from official FPL data. Hover or
            tap any amber percentage or red <span className="font-mono text-rose-300">!</span> badge to read
            the exact deadline-day injury or suspension note.
          </p>
        </div>

        <div className="rounded-xl border border-slate-800 bg-[#11192C] p-5 space-y-2">
          <h3 className="font-display text-sm font-semibold text-white">
            Finding Your Public FPL Manager ID
          </h3>
          <p className="text-xs text-slate-300 leading-relaxed">
            Log into the official Fantasy Premier League site, click <strong className="text-white">Points</strong>,
            and copy the number between <span className="font-mono text-slate-200">/entry/</span> and{' '}
            <span className="font-mono text-slate-200">/event/</span> in your browser URL. Your ID is
            completely public — FPL Oracle never asks for your FPL password.
          </p>
        </div>
      </section>
    </div>
  );
};

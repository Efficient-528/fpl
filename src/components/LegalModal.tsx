import React from 'react';
import { ShieldCheck, X } from 'lucide-react';

export type LegalDocType = 'terms' | 'privacy' | 'refund';

interface LegalModalProps {
  doc: LegalDocType | null;
  onClose: () => void;
}

export const LegalModal: React.FC<LegalModalProps> = ({ doc, onClose }) => {
  if (!doc) return null;

  const content: Record<LegalDocType, { title: string; sections: Array<{ heading: string; body: string }> }> = {
    terms: {
      title: 'Terms of Service',
      sections: [
        {
          heading: '1. Independent Analytics Platform',
          body: 'FPL Oracle is an independent sports analytics web application operated by FPL Oracle Analytics Ltd. It is not affiliated with, endorsed by, or sponsored by the Premier League or Official Fantasy Premier League.',
        },
        {
          heading: '2. Public Data & Account Safety',
          body: 'FPL Oracle only reads publicly accessible FPL Manager IDs and public league standings. We never ask for, store, or process your Premier League login password.',
        },
        {
          heading: '3. Transparent Billing & 1-Click Cancellation',
          body: 'Monthly Pass (₦1,000/month) can be cancelled with 1 click at any time from your Billing & Receipt panel with zero cancellation fees. Full Season Pass (₦6,500) is a single one-time payment valid through Gameweek 38 with no automatic renewal.',
        },
      ],
    },
    privacy: {
      title: 'Privacy Policy',
      sections: [
        {
          heading: '1. Minimal Data Collection',
          body: 'We collect only the email address you provide at checkout to deliver payment receipts and restore your Pro Pass. Your public FPL Manager ID and saved Transfer Sim drafts stay stored locally in your browser.',
        },
        {
          heading: '2. Payment Security',
          body: 'All card, bank transfer, USSD, and wallet payments are processed exclusively through PCI-DSS Level 1 certified Paystack (or Stripe) hosted infrastructure. FPL Oracle never sees or stores raw card numbers or CVV codes.',
        },
        {
          heading: '3. Contact & Deletion Requests',
          body: 'To request deletion of your billing receipt record or ask privacy questions, email support@fploracle.app and we will respond within 24 hours.',
        },
      ],
    },
    refund: {
      title: '7-Day Money-Back Refund Policy',
      sections: [
        {
          heading: '1. Unconditional 7-Day Guarantee',
          body: 'If FPL Oracle Pro does not save you time or improve your Gameweek planning within 7 days of purchase, email support@fploracle.app with your Paystack receipt reference (FPLO-...) for a full 100% refund.',
        },
        {
          heading: '2. Fast Processing',
          body: 'Approved refunds are initiated directly through Paystack back to your original payment method within 1–3 business days, with zero hidden restocking or administrative fees.',
        },
      ],
    },
  };

  const active = content[doc];

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label={active.title}
    >
      <div className="w-full max-w-lg rounded-xl border border-slate-700 bg-[#0F172A] shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between border-b border-slate-800 px-5 py-4">
          <div className="flex items-center gap-2">
            <ShieldCheck className="h-4.5 w-4.5 text-emerald-400" />
            <h2 className="font-display text-base font-bold text-white">{active.title}</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close legal dialog"
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="max-h-[70vh] overflow-y-auto p-5 space-y-4">
          {active.sections.map((s) => (
            <div key={s.heading}>
              <h3 className="text-sm font-semibold text-white">{s.heading}</h3>
              <p className="mt-1 text-xs text-slate-300 leading-relaxed">{s.body}</p>
            </div>
          ))}
          <div className="rounded-lg border border-slate-800 bg-slate-950/70 p-3 text-xs text-slate-400">
            Support &amp; Billing Inquiries:{' '}
            <a href="mailto:support@fploracle.app" className="text-sky-400 hover:underline">
              support@fploracle.app
            </a>
          </div>
        </div>
        <div className="flex justify-end border-t border-slate-800 px-5 py-3">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 px-4 py-2 text-xs font-semibold text-slate-100 cursor-pointer"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
};

import React from 'react';
import { ShieldCheck, X } from 'lucide-react';

export type LegalDocType = 'terms' | 'privacy' | 'refund';

interface LegalModalProps {
  doc: LegalDocType | null;
  onClose: () => void;
  onOpenAccountPrivacy?: () => void;
}

export const LegalModal: React.FC<LegalModalProps> = ({ doc, onClose, onOpenAccountPrivacy }) => {
  if (!doc) return null;

  const content: Record<LegalDocType, { title: string; sections: Array<{ heading: string; body: string }> }> = {
    terms: {
      title: 'Terms of Service',
      sections: [
        {
          heading: '1. Independent Analytics Platform',
          body: 'FPL Oracle is an independent sports analytics web application. It is not affiliated with, endorsed by, or sponsored by the Premier League or Official Fantasy Premier League.',
        },
        {
          heading: '2. Public Data & Account Safety',
          body: 'FPL Oracle only reads publicly accessible FPL Manager IDs and public league standings. We never ask for, store, or process your Premier League login password.',
        },
        {
          heading: '3. Transparent Global Billing & 1-Click Cancellation',
          body: 'Monthly Pass (₦1,000 / $4 / £3 per month) can be cancelled with 1 click at any time from your Billing & Receipt panel with zero cancellation fees. Full Season Pass (₦6,500 / $25 / £19) is a single one-time payment valid through Gameweek 38 with no automatic renewal.',
        },
      ],
    },
    privacy: {
      title: 'Privacy Policy & GDPR Controls',
      sections: [
        {
          heading: '1. Minimal Data Collection',
          body: 'We collect only your sign-in email, display name, and linked public FPL Manager ID to sync your account across devices and deliver payment receipts. Transfer Sim drafts and deadline reminder settings stay stored locally in your browser.',
        },
        {
          heading: '2. Payment Security',
          body: 'All card, wallet, and local bank payments are processed exclusively through PCI-DSS Level 1 certified payment processors. FPL Oracle never sees or stores raw card numbers or CVV codes.',
        },
        {
          heading: '3. Self-Service Data Export & Account Deletion (UK/EU GDPR)',
          body: 'You can export a copy of your account profile and preferences in JSON format or permanently delete your FPL Oracle account directly from the Account & Privacy panel at any time.',
        },
      ],
    },
    refund: {
      title: '7-Day Money-Back Refund Policy',
      sections: [
        {
          heading: '1. Unconditional 7-Day Guarantee',
          body: 'If FPL Oracle Pro does not save you time or improve your Gameweek planning within 7 days of purchase, email devbytehq247@gmail.com with your receipt reference (FPLO-...) for a full 100% refund.',
        },
        {
          heading: '2. Fast Processing',
          body: 'Approved refunds are returned to your original payment method within 1–5 business days, with zero hidden restocking or administrative fees.',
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
            <a href="mailto:devbytehq247@gmail.com" className="text-sky-400 hover:underline">
              devbytehq247@gmail.com
            </a>
          </div>
        </div>
        <div className="flex items-center justify-between gap-2 border-t border-slate-800 px-5 py-3">
          {doc === 'privacy' && onOpenAccountPrivacy ? (
            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenAccountPrivacy();
              }}
              className="rounded-lg border border-sky-500/40 bg-sky-500/15 hover:bg-sky-500/25 px-3.5 py-2 text-xs font-semibold text-sky-300 cursor-pointer"
            >
              Export Data / Delete Account
            </button>
          ) : (
            <span />
          )}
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

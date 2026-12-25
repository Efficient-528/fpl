import React, { useState } from 'react';
import { deleteUser, signOut } from 'firebase/auth';
import { AlertTriangle, Download, Globe, Loader2, ShieldCheck, Trash2, X } from 'lucide-react';
import { auth } from '../firebase.ts';
import { deleteOwnUserProfile } from '../services/firestoreService.ts';
import type { AuthUser, PaymentReceipt } from '../types/fpl.ts';
import {
  detectDefaultCurrency,
  getLocalPriceChangeWindow,
  getLocalTimeZoneName,
} from '../utils/locale.ts';

interface AccountPrivacyModalProps {
  open: boolean;
  user: AuthUser;
  receipt: PaymentReceipt | null;
  onClose: () => void;
  onAccountDeleted: () => void;
}

export const AccountPrivacyModal: React.FC<AccountPrivacyModalProps> = ({
  open,
  user,
  receipt,
  onClose,
  onAccountDeleted,
}) => {
  const [confirmText, setConfirmText] = useState('');
  const [deleting, setDeleting] = useState(false);
  const [exported, setExported] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  if (!open) return null;

  const localTz = getLocalTimeZoneName();
  const localPriceWindow = getLocalPriceChangeWindow();
  const preferredCurrency = detectDefaultCurrency();

  const handleExportData = () => {
    const localPreferences: Record<string, unknown> = {};
    try {
      for (const key of [
        'fpl_oracle_preferred_currency_v1',
        'fpl_oracle_deadline_reminders_v1',
        'fpl_oracle_manager_id_v1',
      ]) {
        const val = window.localStorage.getItem(key);
        if (val !== null) localPreferences[key] = val;
      }
    } catch {
      // ignore storage access issues
    }

    const exportPayload = {
      exportedAt: new Date().toISOString(),
      service: 'FPL Oracle',
      account: {
        id: user.id,
        email: user.email,
        fullName: user.fullName,
        role: user.role,
        fplManagerId: user.fplManagerId,
        fplTeamName: user.fplTeamName,
        fplManagerName: user.fplManagerName,
        isPro: user.isPro,
        proPlanName: user.proPlanName,
        createdAt: user.createdAt,
      },
      billingReceipt: receipt
        ? {
            reference: receipt.reference,
            planId: receipt.planId,
            planName: receipt.planName,
            currency: receipt.currency,
            displayAmount: receipt.displayAmount ?? receipt.amountNgn,
            paidAt: receipt.paidAt,
            billingTerms: receipt.billingTerms,
          }
        : null,
      locale: {
        timeZone: localTz,
        preferredCurrency,
      },
      localPreferences,
    };

    const blob = new Blob([JSON.stringify(exportPayload, null, 2)], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `fpl-oracle-data-export-${new Date().toISOString().slice(0, 10)}.json`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    setExported(true);
    setTimeout(() => setExported(false), 3000);
  };

  const handleDeleteAccount = async () => {
    if (confirmText.trim().toUpperCase() !== 'DELETE') {
      setErrorMsg('Type DELETE in the box above to confirm permanent account removal.');
      return;
    }

    setDeleting(true);
    setErrorMsg(null);
    try {
      await deleteOwnUserProfile(user.id);
      try {
        window.localStorage.clear();
      } catch {
        // ignore storage access issues
      }

      if (auth.currentUser) {
        try {
          await deleteUser(auth.currentUser);
        } catch (authErr) {
          const code =
            typeof authErr === 'object' && authErr !== null && 'code' in authErr
              ? String((authErr as { code?: unknown }).code)
              : '';
          // Even if Firebase requires recent re-auth to delete the auth token itself,
          // profile data is already purged — sign out cleanly.
          await signOut(auth).catch(() => {});
          if (code === 'auth/requires-recent-login') {
            onAccountDeleted();
            return;
          }
        }
      }

      onAccountDeleted();
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'Unable to delete account right now. Please sign out, sign back in, and try again.'
      );
      setDeleting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label="Account and Privacy Controls"
    >
      <div className="w-full max-w-lg rounded-xl border border-slate-700 bg-[#0F172A] shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between border-b border-slate-800 px-5 py-4">
          <div className="flex items-center gap-2">
            <ShieldCheck className="h-4.5 w-4.5 text-emerald-400" />
            <h2 className="font-display text-base font-bold text-white">
              Account, Region &amp; Privacy Controls
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close account and privacy dialog"
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="max-h-[75vh] overflow-y-auto p-5 space-y-5">
          {/* Regional & Profile Overview */}
          <div className="rounded-xl border border-slate-800 bg-[#11192C] p-4 space-y-2 text-xs">
            <div className="flex items-center gap-2 font-semibold text-white">
              <Globe className="h-4 w-4 text-sky-400" />
              Profile &amp; Detected Global Region
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1 text-slate-300">
              <div>
                <span className="text-slate-500">Account:</span>{' '}
                <strong className="text-white">{user.email}</strong>
              </div>
              <div>
                <span className="text-slate-500">Linked FPL ID:</span>{' '}
                <span className="font-mono text-emerald-300">
                  {user.fplManagerId ? `#${user.fplManagerId}` : 'Not linked'}
                </span>
              </div>
              <div>
                <span className="text-slate-500">Timezone:</span>{' '}
                <span className="font-mono text-slate-200">{localTz}</span>
              </div>
              <div>
                <span className="text-slate-500">Price Change Window:</span>{' '}
                <span className="font-mono text-slate-200">{localPriceWindow}</span>
              </div>
            </div>
          </div>

          {/* GDPR Data Export */}
          <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="space-y-1">
              <h3 className="text-sm font-semibold text-white">Export My Data (GDPR)</h3>
              <p className="text-xs text-slate-400 leading-relaxed">
                Download a portable JSON copy of your profile, linked FPL Manager ID, receipt metadata, and saved preferences.
              </p>
            </div>
            <button
              type="button"
              onClick={handleExportData}
              className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-sky-500/40 bg-sky-500/15 hover:bg-sky-500/25 px-3.5 py-2 text-xs font-semibold text-sky-300 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Download className="h-3.5 w-3.5" />
              {exported ? 'JSON Downloaded' : 'Download JSON'}
            </button>
          </div>

          {/* Self-Service Permanent Account Deletion */}
          <div className="rounded-xl border border-rose-500/35 bg-rose-950/20 p-4 space-y-3">
            <div className="flex items-start gap-2.5">
              <AlertTriangle className="h-4 w-4 text-rose-400 shrink-0 mt-0.5" />
              <div className="space-y-1">
                <h3 className="text-sm font-semibold text-rose-200">Delete My Account</h3>
                <p className="text-xs text-slate-300 leading-relaxed">
                  Permanently deletes your FPL Oracle profile, linked FPL ID, and local preferences. This cannot be undone.
                </p>
              </div>
            </div>

            <div className="space-y-2">
              <label
                htmlFor="delete-account-confirm"
                className="block text-[11px] font-medium text-slate-300"
              >
                Type <span className="font-mono font-bold text-rose-300">DELETE</span> to confirm:
              </label>
              <div className="flex flex-col sm:flex-row gap-2">
                <input
                  id="delete-account-confirm"
                  type="text"
                  value={confirmText}
                  onChange={(e) => setConfirmText(e.target.value)}
                  placeholder="Type DELETE"
                  className="flex-1 rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 font-mono text-xs text-white placeholder:text-slate-500 focus:border-rose-400 focus:outline-none"
                />
                <button
                  type="button"
                  disabled={deleting || confirmText.trim().toUpperCase() !== 'DELETE'}
                  onClick={handleDeleteAccount}
                  className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-rose-600 hover:bg-rose-500 disabled:opacity-45 px-4 py-2 text-xs font-semibold text-white transition-colors whitespace-nowrap cursor-pointer"
                >
                  {deleting ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Trash2 className="h-3.5 w-3.5" />
                  )}
                  {deleting ? 'Deleting...' : 'Delete Permanently'}
                </button>
              </div>
            </div>

            {errorMsg && <p className="text-xs text-rose-300">{errorMsg}</p>}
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

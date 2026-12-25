import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, ArrowRight, Bell, BellRing, BookOpen, ChevronDown, Clock, ShieldCheck } from 'lucide-react';
import type { BootstrapPayload, FPLPlayer, ManagerProfile } from '../types/fpl.ts';
import { formatLocalDeadline } from '../utils/locale.ts';

interface DeadlineBannerProps {
  bootstrap: BootstrapPayload;
  manager: ManagerProfile;
  playersById: Map<number, FPLPlayer>;
  onJumpToSim: () => void;
  onOpenScoringRules?: () => void;
}

type ReminderKey = '24h' | '2h' | '30m';

const REMINDER_STORAGE_KEY = 'fpl_oracle_deadline_reminders_v1';

const REMINDER_WINDOWS: Array<{ key: ReminderKey; label: string; ms: number }> = [
  { key: '24h', label: '24h', ms: 24 * 60 * 60 * 1000 },
  { key: '2h', label: '2h', ms: 2 * 60 * 60 * 1000 },
  { key: '30m', label: '30m', ms: 30 * 60 * 1000 },
];

function loadSavedReminders(): Record<ReminderKey, boolean> {
  try {
    const raw = localStorage.getItem(REMINDER_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      return {
        '24h': Boolean(parsed['24h']),
        '2h': Boolean(parsed['2h']),
        '30m': Boolean(parsed['30m']),
      };
    }
  } catch {
    // ignore storage access issues
  }
  return { '24h': false, '2h': true, '30m': true };
}

function getNextTargetTimestamp(bootstrap: BootstrapPayload): number {
  const nextEvent = bootstrap.events.find((e) => e.id === bootstrap.nextGw);
  if (nextEvent?.deadlineTime) {
    const ts = new Date(nextEvent.deadlineTime).getTime();
    if (Number.isFinite(ts) && ts > Date.now() + 60_000) {
      return ts;
    }
  }
  // Fallback: upcoming Saturday 11:00 UTC so the countdown always ticks cleanly
  const now = new Date();
  const day = now.getUTCDay();
  const daysUntilSat = (6 - day + 7) % 7 || 7;
  const target = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + daysUntilSat, 11, 0, 0)
  );
  return target.getTime();
}

export const DeadlineBanner: React.FC<DeadlineBannerProps> = ({
  bootstrap,
  manager,
  playersById,
  onJumpToSim,
  onOpenScoringRules,
}) => {
  const targetTs = useMemo(() => getNextTargetTimestamp(bootstrap), [bootstrap]);
  const [remainingMs, setRemainingMs] = useState(() => Math.max(0, targetTs - Date.now()));
  const [reminders, setReminders] = useState<Record<ReminderKey, boolean>>(loadSavedReminders);
  const [reminderNotice, setReminderNotice] = useState<string | null>(null);
  const [mobileAlertsOpen, setMobileAlertsOpen] = useState(false);
  const firedRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    const tick = () => setRemainingMs(Math.max(0, targetTs - Date.now()));
    tick();
    const timer = window.setInterval(tick, 1000);
    return () => window.clearInterval(timer);
  }, [targetTs]);

  // Fire in-app + browser notification when an enabled reminder threshold is crossed
  useEffect(() => {
    if (remainingMs <= 0) return;
    for (const win of REMINDER_WINDOWS) {
      const fireId = `${bootstrap.nextGw}-${win.key}`;
      if (reminders[win.key] && remainingMs <= win.ms && !firedRef.current.has(fireId)) {
        firedRef.current.add(fireId);
        const msg = `GW ${bootstrap.nextGw} deadline is less than ${win.label} away — finalize your captain and bench order.`;
        setReminderNotice(msg);
        if (typeof window !== 'undefined' && 'Notification' in window && Notification.permission === 'granted') {
          try {
            new Notification(`FPL Oracle · GW ${bootstrap.nextGw} Deadline (${win.label})`, {
              body: msg,
              icon: '/pwa-192x192.png',
            });
          } catch {
            // ignore Notification constructor errors in restricted frames
          }
        }
      }
    }
  }, [remainingMs, reminders, bootstrap.nextGw]);

  const handleToggleReminder = async (key: ReminderKey) => {
    const nextVal = !reminders[key];
    const updated = { ...reminders, [key]: nextVal };
    setReminders(updated);
    try {
      localStorage.setItem(REMINDER_STORAGE_KEY, JSON.stringify(updated));
    } catch {
      // ignore storage errors
    }

    if (nextVal) {
      if (typeof window !== 'undefined' && 'Notification' in window && Notification.permission === 'default') {
        try {
          await Notification.requestPermission();
        } catch {
          // ignore permission prompt rejections
        }
      }
      setReminderNotice(`GW ${bootstrap.nextGw} ${key} deadline alert enabled.`);
    } else {
      setReminderNotice(`GW ${bootstrap.nextGw} ${key} deadline alert muted.`);
    }
  };

  const flaggedStarters = useMemo(() => {
    return manager.picks
      .filter((pk) => pk.position <= 11)
      .map((pk) => playersById.get(pk.playerId))
      .filter(
        (p): p is FPLPlayer =>
          p !== undefined &&
          (p.status !== 'a' ||
            (p.chanceOfPlayingNextRound !== null && p.chanceOfPlayingNextRound < 100))
      );
  }, [manager.picks, playersById]);

  const totalSecs = Math.floor(remainingMs / 1000);
  const days = Math.floor(totalSecs / 86400);
  const hours = Math.floor((totalSecs % 86400) / 3600);
  const mins = Math.floor((totalSecs % 3600) / 60);
  const secs = totalSecs % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  const activeReminderCount = REMINDER_WINDOWS.filter((w) => reminders[w.key]).length;
  const isUrgent = remainingMs > 0 && remainingMs <= 2 * 60 * 60 * 1000;
  const localDeadlineLabel = useMemo(() => formatLocalDeadline(targetTs), [targetTs]);

  return (
    <div
      className={`oracle-panel rounded-2xl sm:rounded-xl border px-3 py-2.5 sm:px-4 sm:py-3 space-y-2 ${
        isUrgent ? 'border-amber-500/45' : 'border-slate-800/90'
      }`}
    >
      {/* COMPACT MOBILE VIEW (< sm): 1 crisp countdown row + optional expandable alerts */}
      <div className="sm:hidden space-y-2">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <Clock className={`h-4 w-4 shrink-0 ${isUrgent ? 'text-amber-400' : 'text-emerald-400'}`} />
            <span className="font-display text-xs font-extrabold text-white whitespace-nowrap">
              GW {bootstrap.nextGw}
            </span>
            <div className="flex items-center gap-1 font-mono text-[11px] tabular-nums">
              <span className="oracle-clock-cell rounded-md border border-slate-700/80 px-1.5 py-0.5 font-bold text-white">
                {days}d
              </span>
              <span className="oracle-clock-cell rounded-md border border-slate-700/80 px-1.5 py-0.5 font-bold text-white">
                {pad(hours)}h
              </span>
              <span className="oracle-clock-cell rounded-md border border-slate-700/80 px-1.5 py-0.5 font-bold text-white">
                {pad(mins)}m
              </span>
              <span className="oracle-clock-cell rounded-md border border-emerald-500/35 px-1.5 py-0.5 font-bold text-emerald-300">
                {pad(secs)}s
              </span>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setMobileAlertsOpen((v) => !v)}
            aria-expanded={mobileAlertsOpen}
            className="inline-flex h-9 items-center gap-1 rounded-xl border border-slate-700/80 bg-slate-900/90 px-2.5 text-[11px] font-semibold text-slate-200 active:scale-95 shrink-0 cursor-pointer"
          >
            {activeReminderCount > 0 ? (
              <BellRing className="h-3.5 w-3.5 text-emerald-400" />
            ) : (
              <Bell className="h-3.5 w-3.5 text-slate-400" />
            )}
            <span>Alerts</span>
            <ChevronDown
              className={`h-3.5 w-3.5 text-slate-400 transition-transform ${
                mobileAlertsOpen ? 'rotate-180' : ''
              }`}
            />
          </button>
        </div>

        {/* Mobile Fitness / Flagged Starter Micro-Row */}
        {flaggedStarters.length > 0 ? (
          <div className="flex items-center justify-between gap-2 rounded-xl border border-amber-500/35 bg-amber-500/10 px-2.5 py-1.5 text-[11px]">
            <div className="flex items-center gap-1.5 text-amber-200 min-w-0">
              <AlertTriangle className="h-3.5 w-3.5 text-amber-400 shrink-0" />
              <span className="truncate">
                <strong className="text-amber-300">{flaggedStarters.length} Flagged:</strong>{' '}
                {flaggedStarters
                  .map((p) =>
                    p.status === 'd'
                      ? `${p.webName} (${p.chanceOfPlayingNextRound ?? 75}%)`
                      : `${p.webName} (OUT)`
                  )
                  .join(', ')}
              </span>
            </div>
            <button
              type="button"
              onClick={onJumpToSim}
              className="inline-flex h-7 items-center gap-1 rounded-lg bg-amber-400 px-2.5 text-[11px] font-bold text-slate-950 whitespace-nowrap shrink-0 active:scale-95 cursor-pointer"
            >
              Fix
              <ArrowRight className="h-3 w-3" />
            </button>
          </div>
        ) : (
          <div className="flex items-center justify-between gap-2 text-[11px] text-slate-400">
            <span className="inline-flex items-center gap-1.5 text-emerald-300 font-medium">
              <ShieldCheck className="h-3.5 w-3.5 text-emerald-400 shrink-0" />
              All 11 starters fit for GW {bootstrap.nextGw}
            </span>
            {localDeadlineLabel && (
              <span className="font-mono text-[10px] text-slate-500 truncate">{localDeadlineLabel}</span>
            )}
          </div>
        )}

        {/* Expandable Mobile Alerts & Points Guide Drawer */}
        {mobileAlertsOpen && (
          <div className="border-t border-slate-800/80 pt-2.5 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-slate-300">Deadline Reminders</span>
              <div className="flex items-center gap-1.5">
                {REMINDER_WINDOWS.map((win) => {
                  const enabled = reminders[win.key];
                  return (
                    <button
                      key={win.key}
                      type="button"
                      onClick={() => handleToggleReminder(win.key)}
                      aria-pressed={enabled}
                      className={`h-9 rounded-lg px-3 font-mono text-xs font-bold transition-colors whitespace-nowrap active:scale-95 cursor-pointer ${
                        enabled
                          ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/45'
                          : 'bg-slate-900 text-slate-400 border border-slate-700'
                      }`}
                    >
                      {win.label}
                    </button>
                  );
                })}
              </div>
            </div>
            {onOpenScoringRules && (
              <button
                type="button"
                onClick={onOpenScoringRules}
                className="flex h-10 w-full items-center justify-center gap-2 rounded-xl border border-slate-700 bg-slate-900/90 text-xs font-semibold text-slate-200 active:scale-[0.98] cursor-pointer"
              >
                <BookOpen className="h-3.5 w-3.5 text-emerald-400 shrink-0" />
                Open FPL Points &amp; Scoring Guide
              </button>
            )}
          </div>
        )}
      </div>

      {/* DESKTOP & TABLET VIEW (sm+): Full Single-Row Layout Preserved */}
      <div className="hidden sm:flex flex-col xl:flex-row xl:items-center justify-between gap-3">
        {/* Live GW Deadline Countdown + Local Timezone + Push Reminder Toggles */}
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-2 text-xs font-semibold text-slate-200">
            <Clock className={`h-4 w-4 shrink-0 ${isUrgent ? 'text-amber-400' : 'text-emerald-400'}`} />
            <span>GW {bootstrap.nextGw} Deadline</span>
            {localDeadlineLabel && (
              <span className="font-mono text-[11px] font-normal text-slate-400">({localDeadlineLabel})</span>
            )}
          </div>

          <div className="flex items-center gap-1.5 font-mono text-xs tabular-nums">
            <span className="oracle-clock-cell rounded-md border border-slate-700/80 px-2.5 py-1 font-bold text-white">
              {days}d
            </span>
            <span className="text-slate-600">:</span>
            <span className="oracle-clock-cell rounded-md border border-slate-700/80 px-2.5 py-1 font-bold text-white">
              {pad(hours)}h
            </span>
            <span className="text-slate-600">:</span>
            <span className="oracle-clock-cell rounded-md border border-slate-700/80 px-2.5 py-1 font-bold text-white">
              {pad(mins)}m
            </span>
            <span className="text-slate-600">:</span>
            <span className="oracle-clock-cell rounded-md border border-emerald-500/35 px-2.5 py-1 font-bold text-emerald-300">
              {pad(secs)}s
            </span>
          </div>

          {/* 24h / 2h / 30m Deadline Alert Controls */}
          <div className="flex items-center gap-1.5 border-l border-slate-800 pl-3">
            {activeReminderCount > 0 ? (
              <BellRing className="h-3.5 w-3.5 text-emerald-400 shrink-0" />
            ) : (
              <Bell className="h-3.5 w-3.5 text-slate-500 shrink-0" />
            )}
            <span className="text-[11px] text-slate-400 whitespace-nowrap">Alerts:</span>
            {REMINDER_WINDOWS.map((win) => {
              const enabled = reminders[win.key];
              return (
                <button
                  key={win.key}
                  type="button"
                  onClick={() => handleToggleReminder(win.key)}
                  aria-pressed={enabled}
                  className={`rounded px-2 py-0.5 font-mono text-[11px] font-medium transition-colors whitespace-nowrap cursor-pointer ${
                    enabled
                      ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                      : 'bg-slate-900 text-slate-400 border border-slate-700 hover:text-slate-200'
                  }`}
                >
                  {win.label}
                </button>
              );
            })}
          </div>

          {onOpenScoringRules && (
            <button
              type="button"
              onClick={onOpenScoringRules}
              className="inline-flex items-center gap-1.5 rounded-md border border-slate-700 bg-slate-900/90 hover:border-emerald-500/50 hover:text-emerald-300 px-2.5 py-1 text-[11px] font-medium text-slate-300 transition-colors whitespace-nowrap cursor-pointer"
            >
              <BookOpen className="h-3.5 w-3.5 text-emerald-400 shrink-0" />
              Points Guide
            </button>
          )}
        </div>

        {/* Automatic Deadline-Day Squad Injury Alert */}
        {flaggedStarters.length > 0 ? (
          <div className="flex flex-wrap items-center justify-between xl:justify-end gap-2.5">
            <div className="flex items-center gap-2 text-xs text-amber-200">
              <AlertTriangle className="h-4 w-4 text-amber-400 shrink-0" />
              <span>
                <strong className="text-amber-300">
                  {flaggedStarters.length} Flagged Starter{flaggedStarters.length > 1 ? 's' : ''}:
                </strong>{' '}
                {flaggedStarters
                  .map((p) =>
                    p.status === 'd'
                      ? `${p.webName} (${p.chanceOfPlayingNextRound ?? 75}%)`
                      : `${p.webName} (OUT)`
                  )
                  .join(' · ')}
              </span>
            </div>
            <button
              type="button"
              onClick={onJumpToSim}
              className="inline-flex items-center gap-1 rounded-md border border-amber-500/40 bg-amber-500/15 hover:bg-amber-500/25 px-2.5 py-1 text-xs font-semibold text-amber-200 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Fix in Sim
              <ArrowRight className="h-3 w-3" />
            </button>
          </div>
        ) : (
          <div className="flex items-center gap-1.5 text-xs text-emerald-300">
            <ShieldCheck className="h-4 w-4 text-emerald-400 shrink-0" />
            <span>All 11 starters fit and available for GW {bootstrap.nextGw}</span>
          </div>
        )}
      </div>

      {reminderNotice && (
        <div className="flex items-center justify-between gap-2 border-t border-slate-800/80 pt-2 text-xs text-sky-300">
          <span>{reminderNotice}</span>
          <button
            type="button"
            onClick={() => setReminderNotice(null)}
            className="text-slate-400 hover:text-white text-[11px] whitespace-nowrap cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}
    </div>
  );
};

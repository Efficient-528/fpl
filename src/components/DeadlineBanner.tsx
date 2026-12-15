import React, { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, ArrowRight, Clock, ShieldCheck } from 'lucide-react';
import type { BootstrapPayload, FPLPlayer, ManagerProfile } from '../types/fpl.ts';

interface DeadlineBannerProps {
  bootstrap: BootstrapPayload;
  manager: ManagerProfile;
  playersById: Map<number, FPLPlayer>;
  onJumpToSim: () => void;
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
}) => {
  const targetTs = useMemo(() => getNextTargetTimestamp(bootstrap), [bootstrap]);
  const [remainingMs, setRemainingMs] = useState(() => Math.max(0, targetTs - Date.now()));

  useEffect(() => {
    const tick = () => setRemainingMs(Math.max(0, targetTs - Date.now()));
    tick();
    const timer = window.setInterval(tick, 1000);
    return () => window.clearInterval(timer);
  }, [targetTs]);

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

  return (
    <div className="rounded-xl border border-slate-800/90 bg-gradient-to-r from-[#0F192E] via-[#111D35] to-[#0E1A2A] px-4 py-3">
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        {/* Live GW Deadline Countdown */}
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-2 text-xs font-medium text-slate-300">
            <Clock className="h-4 w-4 text-sky-400 shrink-0" />
            <span>GW {bootstrap.nextGw} Deadline</span>
          </div>

          <div className="flex items-center gap-1.5 font-mono text-xs tabular-nums">
            <span className="rounded-md border border-slate-700/80 bg-slate-950/90 px-2 py-1 font-bold text-white">
              {days}d
            </span>
            <span className="text-slate-600">:</span>
            <span className="rounded-md border border-slate-700/80 bg-slate-950/90 px-2 py-1 font-bold text-white">
              {pad(hours)}h
            </span>
            <span className="text-slate-600">:</span>
            <span className="rounded-md border border-slate-700/80 bg-slate-950/90 px-2 py-1 font-bold text-white">
              {pad(mins)}m
            </span>
            <span className="text-slate-600">:</span>
            <span className="rounded-md border border-sky-500/30 bg-sky-500/10 px-2 py-1 font-bold text-sky-300">
              {pad(secs)}s
            </span>
          </div>
        </div>

        {/* Automatic Deadline-Day Squad Injury Alert */}
        {flaggedStarters.length > 0 ? (
          <div className="flex flex-wrap items-center justify-between lg:justify-end gap-2.5">
            <div className="flex items-center gap-2 text-xs text-amber-200">
              <AlertTriangle className="h-4 w-4 text-amber-400 shrink-0" />
              <span>
                <strong className="text-amber-300">{flaggedStarters.length} Flagged Starter{flaggedStarters.length > 1 ? 's' : ''}:</strong>{' '}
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
    </div>
  );
};

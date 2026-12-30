import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  CalendarOff,
  CheckCircle2,
  CheckSquare,
  ClipboardCheck,
  Lock,
  Newspaper,
  ShieldAlert,
  Sparkles,
  Square,
} from 'lucide-react';
import type { FPLPlayer, FPLTeam } from '../types/fpl.ts';
import type { PreDeadlineAuditResult } from '../utils/fplEngine.ts';
import { formatWhole } from '../utils/fplEngine.ts';
import { TeamNewsBadge } from './PlayerBadges.tsx';

interface PreDeadlineCheckViewProps {
  nextGw: number;
  audit: PreDeadlineAuditResult;
  allPlayers: FPLPlayer[];
  teamsById: Map<number, FPLTeam>;
  isPro: boolean;
  onApplyOptimalBench: () => void;
  onFixOnPitch: () => void;
  onRequestPro: (featureLabel: string) => void;
}

const TEAM_LEAK_STEPS: Array<{ id: string; label: string; detail: string }> = [
  {
    id: 'pressers',
    label: 'Friday manager press conferences reviewed',
    detail: 'Confirm injury timelines for flagged 75% / 50% starters before pulling the trigger.',
  },
  {
    id: 'leaks',
    label: 'Early kickoff lineup leaks scanned (15m before lock)',
    detail: 'Check starting XI leaks for the first fixture of the Gameweek to dodge surprise benchings.',
  },
  {
    id: 'captain',
    label: 'Captain & Vice-Captain locked cleanly',
    detail: 'Ensure Vice-Captain plays in a separate match in case of late illness or postponement.',
  },
  {
    id: 'bench',
    label: 'Auto-sub bench priority #1 → #2 → #3 ordered',
    detail: 'Highest projected fit outfielder placed first on the bench for automatic cover.',
  },
  {
    id: 'transfers',
    label: 'Free Transfers & any -4 hit verified',
    detail: 'Avoid losing banked Free Transfers (max 5) or taking unforced hits without payback.',
  },
];

function loadChecklist(gw: number): Record<string, boolean> {
  try {
    const raw = localStorage.getItem(`fpl_oracle_leak_checklist_gw_${gw}`);
    if (raw) return JSON.parse(raw);
  } catch {
    // ignore storage access issues
  }
  return {};
}

export const PreDeadlineCheckView: React.FC<PreDeadlineCheckViewProps> = ({
  nextGw,
  audit,
  allPlayers,
  teamsById,
  isPro,
  onApplyOptimalBench,
  onFixOnPitch,
  onRequestPro,
}) => {
  const allClear = audit.totalIssues === 0;
  const [checkedSteps, setCheckedSteps] = useState<Record<string, boolean>>(() =>
    loadChecklist(nextGw)
  );

  const toggleStep = (id: string) => {
    setCheckedSteps((prev) => {
      const next = { ...prev, [id]: !prev[id] };
      try {
        localStorage.setItem(`fpl_oracle_leak_checklist_gw_${nextGw}`, JSON.stringify(next));
      } catch {
        // ignore storage errors
      }
      return next;
    });
  };

  const completedCount = TEAM_LEAK_STEPS.filter((s) => checkedSteps[s.id]).length;

  // High-impact Premier League team news & injury updates (sorted by ownership)
  const breakingNews = useMemo(() => {
    return allPlayers
      .filter((p) => p.news && p.news.trim().length > 0 && (p.status !== 'a' || p.selectedByPercent >= 5))
      .sort((a, b) => b.selectedByPercent - a.selectedByPercent)
      .slice(0, 6);
  }, [allPlayers]);

  return (
    <div className="space-y-5">
      {/* Readiness Header */}
      <section className="rounded-xl border border-slate-800/90 bg-[#11192C] p-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <ClipboardCheck
              className={`h-5 w-5 mt-0.5 shrink-0 ${
                allClear ? 'text-emerald-400' : 'text-amber-400'
              }`}
            />
            <div>
              <h2 className="font-display text-base font-bold text-white">
                GW {nextGw} Pre-Deadline Team Check
              </h2>
              <p className="mt-0.5 text-xs text-slate-400">
                {allClear
                  ? 'All 11 starters fit, no blank starters, and your bench auto-sub order is optimal.'
                  : `${audit.totalIssues} item${audit.totalIssues === 1 ? '' : 's'} to verify before GW ${nextGw} deadline locks.`}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {audit.benchOrderNeedsFix && (
              <button
                type="button"
                onClick={() => {
                  if (!isPro) {
                    onRequestPro('1-Click Bench Order Optimizer');
                    return;
                  }
                  onApplyOptimalBench();
                }}
                className="inline-flex items-center gap-1.5 rounded-lg bg-sky-500 hover:bg-sky-400 px-3.5 py-2 text-xs font-semibold text-slate-950 transition-colors whitespace-nowrap cursor-pointer"
              >
                {!isPro && <Lock className="h-3.5 w-3.5" />}
                <Sparkles className="h-3.5 w-3.5" />
                Apply Optimal Bench
              </button>
            )}
            {(audit.flaggedStarters.length > 0 || audit.blankStarters.length > 0) && (
              <button
                type="button"
                onClick={onFixOnPitch}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800/80 hover:bg-slate-700 px-3.5 py-2 text-xs font-medium text-slate-200 transition-colors whitespace-nowrap cursor-pointer"
              >
                Fix on Pitch
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        </div>
      </section>

      {/* 3-Column Friday Risk Checks */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        {/* 1. Injured & Suspended Starters */}
        <section className="rounded-xl border border-slate-800/90 bg-[#11192C] p-4 space-y-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <AlertTriangle
                className={`h-4 w-4 shrink-0 ${
                  audit.flaggedStarters.length > 0 ? 'text-rose-400' : 'text-emerald-400'
                }`}
              />
              <h3 className="font-display text-sm font-semibold text-white">
                Starter Fitness
              </h3>
            </div>
            <span className="font-mono text-xs text-slate-400 tabular-nums">
              {audit.flaggedStarters.length} flagged
            </span>
          </div>

          {audit.flaggedStarters.length === 0 ? (
            <div className="flex items-center gap-2 text-xs text-emerald-300 pt-1">
              <CheckCircle2 className="h-4 w-4 shrink-0" />
              <span>All 11 starters fit &amp; available.</span>
            </div>
          ) : (
            <div className="divide-y divide-slate-800/80">
              {audit.flaggedStarters.map((item) => (
                <div key={item.player.id} className="py-2.5 first:pt-0 last:pb-0">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <TeamNewsBadge player={item.player} compact />
                      <span className="text-sm font-medium text-white truncate">
                        {item.player.webName}
                      </span>
                      <span className="font-mono text-xs text-slate-400">{item.teamShort}</span>
                    </div>
                    <span
                      className={`font-mono text-xs font-semibold shrink-0 ${
                        item.severity === 'out' ? 'text-rose-400' : 'text-amber-300'
                      }`}
                    >
                      {item.severity === 'out' ? 'OUT' : `${item.player.chanceOfPlayingNextRound ?? 75}%`}
                    </span>
                  </div>
                  <p className="mt-1 text-xs text-slate-400 leading-relaxed">{item.detail}</p>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* 2. Yellow Card Suspension Risk */}
        <section className="rounded-xl border border-slate-800/90 bg-[#11192C] p-4 space-y-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <ShieldAlert
                className={`h-4 w-4 shrink-0 ${
                  audit.yellowCardRisks.length > 0 ? 'text-amber-400' : 'text-emerald-400'
                }`}
              />
              <h3 className="font-display text-sm font-semibold text-white">
                Booking Ban Watch
              </h3>
            </div>
            <span className="font-mono text-xs text-slate-400 tabular-nums">
              {audit.yellowCardRisks.length} on tightrope
            </span>
          </div>

          {audit.yellowCardRisks.length === 0 ? (
            <div className="flex items-center gap-2 text-xs text-emerald-300 pt-1">
              <CheckCircle2 className="h-4 w-4 shrink-0" />
              <span>No squad players 1 booking from a ban.</span>
            </div>
          ) : (
            <div className="divide-y divide-slate-800/80">
              {audit.yellowCardRisks.map((item) => (
                <div key={item.player.id} className="py-2.5 first:pt-0 last:pb-0">
                  <div className="flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <span className="text-sm font-medium text-white truncate">
                        {item.player.webName}
                      </span>{' '}
                      <span className="font-mono text-xs text-slate-400">
                        {item.teamShort} · {item.isStarter ? 'XI' : 'Bench'}
                      </span>
                    </div>
                    <span className="font-mono text-xs font-semibold text-amber-300 tabular-nums shrink-0">
                      {item.yellowCards}/{item.threshold} YC
                    </span>
                  </div>
                  <p className="mt-1 text-xs text-slate-400">
                    1 more yellow triggers an automatic {item.threshold === 5 ? '1-match' : '2-match'} ban.
                  </p>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* 3. Blank Gameweek Starters */}
        <section className="rounded-xl border border-slate-800/90 bg-[#11192C] p-4 space-y-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <CalendarOff
                className={`h-4 w-4 shrink-0 ${
                  audit.blankStarters.length > 0 ? 'text-rose-400' : 'text-emerald-400'
                }`}
              />
              <h3 className="font-display text-sm font-semibold text-white">
                GW {nextGw} Blanks
              </h3>
            </div>
            <span className="font-mono text-xs text-slate-400 tabular-nums">
              {audit.blankStarters.length} blanking
            </span>
          </div>

          {audit.blankStarters.length === 0 ? (
            <div className="flex items-center gap-2 text-xs text-emerald-300 pt-1">
              <CheckCircle2 className="h-4 w-4 shrink-0" />
              <span>Every starter has a GW {nextGw} fixture.</span>
            </div>
          ) : (
            <div className="divide-y divide-slate-800/80">
              {audit.blankStarters.map((item) => (
                <div key={item.player.id} className="py-2.5 first:pt-0 last:pb-0 flex items-center justify-between">
                  <div>
                    <span className="text-sm font-medium text-white">{item.player.webName}</span>{' '}
                    <span className="font-mono text-xs text-slate-400">{item.teamShort}</span>
                  </div>
                  <span className="font-mono text-xs font-semibold text-rose-400">No Fixture</span>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>

      {/* Bench Order Optimizer (Auto-Sub Priority #1 -> #2 -> #3) */}
      <section className="rounded-xl border border-slate-800/90 bg-[#11192C] p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <h3 className="font-display text-sm font-bold text-white">
              Auto-Sub Bench Order Optimizer (Outfield Subs #1–#3)
            </h3>
            <p className="text-xs text-slate-400">
              Ranked by GW {nextGw} fixture-adjusted xPts, availability, and minutes security
            </p>
          </div>
          <span
            className={`font-mono text-xs font-semibold ${
              audit.benchOrderNeedsFix ? 'text-amber-300' : 'text-emerald-400'
            }`}
          >
            {audit.benchOrderNeedsFix ? 'Re-order Recommended' : 'Already Optimal'}
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {/* Current Bench Order */}
          <div className="rounded-lg border border-slate-800 bg-slate-950/60 p-4 space-y-2.5">
            <p className="text-xs font-medium text-slate-400">Your Current Bench Order</p>
            <div className="divide-y divide-slate-800/80">
              {audit.currentBenchOutfield.map((slot, idx) => (
                <div
                  key={`cur-${slot.player.id}`}
                  className="flex items-center justify-between py-2 first:pt-0 last:pb-0 text-xs"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="font-mono text-slate-500 w-9 shrink-0">Sub #{idx + 1}</span>
                    <TeamNewsBadge player={slot.player} compact />
                    <span className="font-medium text-white truncate">{slot.player.webName}</span>
                    <span className="font-mono text-slate-400">{slot.teamShort}</span>
                  </div>
                  <div className="flex items-center gap-3 font-mono tabular-nums shrink-0">
                    <span className={slot.isBlank ? 'text-rose-400' : 'text-slate-400'}>
                      {slot.fixtureLabel}
                    </span>
                    <span className="font-semibold text-sky-400">{formatWhole(slot.score)} xP</span>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Optimal Recommended Bench Order */}
          <div className="relative rounded-lg border border-slate-800 bg-slate-950/80 p-4 space-y-2.5 overflow-hidden">
            <p className="text-xs font-medium text-emerald-400">
              Recommended Auto-Sub Order
            </p>
            <div className="divide-y divide-slate-800/80">
              {audit.optimalBenchOutfield.map((slot, idx) => {
                const locked = !isPro && idx > 0;
                return (
                  <div
                    key={`opt-${slot.player.id}`}
                    className={`flex items-center justify-between py-2 first:pt-0 last:pb-0 text-xs ${
                      locked ? 'blur-sm select-none pointer-events-none' : ''
                    }`}
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="font-mono text-emerald-400 font-semibold w-9 shrink-0">
                        Sub #{idx + 1}
                      </span>
                      <TeamNewsBadge player={slot.player} compact />
                      <span className="font-medium text-white truncate">{slot.player.webName}</span>
                      <span className="font-mono text-slate-400">{slot.teamShort}</span>
                    </div>
                    <div className="flex items-center gap-3 font-mono tabular-nums shrink-0">
                      <span className={slot.isBlank ? 'text-rose-400' : 'text-slate-300'}>
                        {slot.fixtureLabel}
                      </span>
                      <span className="font-bold text-emerald-400">
                        {formatWhole(slot.score)} xP
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>

            {!isPro && audit.optimalBenchOutfield.length > 1 && (
              <div className="pt-2 flex items-center justify-between gap-2 border-t border-slate-800">
                <span className="text-[11px] text-slate-400">
                  Unlock full Sub #1–#3 order &amp; 1-click auto-apply
                </span>
                <button
                  type="button"
                  onClick={() => onRequestPro('Pre-Deadline Bench Order Optimizer')}
                  className="inline-flex items-center gap-1 rounded-md border border-indigo-400/40 bg-indigo-600/90 hover:bg-indigo-500 px-2.5 py-1 text-xs font-semibold text-white whitespace-nowrap cursor-pointer"
                >
                  <Lock className="h-3 w-3" />
                  Unlock Pro
                </button>
              </div>
            )}
          </div>
        </div>
      </section>

      {/* Friday Press Conference & Team Leak Checklist + Live PL Injury News Feed */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <section className="rounded-xl border border-slate-800/90 bg-[#11192C] p-5 space-y-3.5">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h3 className="font-display text-sm font-bold text-white">
                Friday Press Conference &amp; Team Leak Checklist
              </h3>
              <p className="text-xs text-slate-400">
                Tick off your final GW {nextGw} checks before deadline locks
              </p>
            </div>
            <span className="font-mono text-xs font-semibold text-emerald-400 tabular-nums shrink-0">
              {completedCount}/{TEAM_LEAK_STEPS.length} done
            </span>
          </div>

          <div className="divide-y divide-slate-800/80">
            {TEAM_LEAK_STEPS.map((step) => {
              const checked = Boolean(checkedSteps[step.id]);
              return (
                <button
                  key={step.id}
                  type="button"
                  onClick={() => toggleStep(step.id)}
                  className="w-full py-2.5 first:pt-0 last:pb-0 flex items-start gap-2.5 text-left hover:bg-slate-800/30 rounded-md px-1 -mx-1 transition-colors cursor-pointer"
                >
                  {checked ? (
                    <CheckSquare className="h-4 w-4 text-emerald-400 mt-0.5 shrink-0" />
                  ) : (
                    <Square className="h-4 w-4 text-slate-500 mt-0.5 shrink-0" />
                  )}
                  <div className="min-w-0">
                    <p
                      className={`text-xs font-medium ${
                        checked ? 'text-slate-400 line-through' : 'text-white'
                      }`}
                    >
                      {step.label}
                    </p>
                    <p className="mt-0.5 text-[11px] text-slate-500">{step.detail}</p>
                  </div>
                </button>
              );
            })}
          </div>
        </section>

        <section className="rounded-xl border border-slate-800/90 bg-[#11192C] p-5 space-y-3.5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Newspaper className="h-4 w-4 text-amber-400 shrink-0" />
              <div>
                <h3 className="font-display text-sm font-bold text-white">
                  Live Premier League Team News Feed
                </h3>
                <p className="text-xs text-slate-400">
                  Highest-owned players with active injury, illness, or suspension updates
                </p>
              </div>
            </div>
            <span className="font-mono text-xs text-slate-400 tabular-nums shrink-0">
              Top {breakingNews.length}
            </span>
          </div>

          {breakingNews.length === 0 ? (
            <p className="text-xs text-emerald-300">
              No major injury or suspension flags across high-owned Premier League assets.
            </p>
          ) : (
            <div className="divide-y divide-slate-800/80">
              {breakingNews.map((p) => (
                <div key={p.id} className="py-2.5 first:pt-0 last:pb-0 space-y-1">
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <div className="flex items-center gap-2 min-w-0">
                      <TeamNewsBadge player={p} compact />
                      <span className="font-semibold text-white truncate">{p.webName}</span>
                      <span className="font-mono text-slate-400">
                        {teamsById.get(p.teamId)?.shortName ?? 'PL'}
                      </span>
                    </div>
                    <span className="font-mono text-slate-400 tabular-nums shrink-0">
                      {formatWhole(p.selectedByPercent)}% TSB
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-400 leading-relaxed">{p.news}</p>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
};

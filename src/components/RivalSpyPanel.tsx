import React, { useEffect, useMemo, useState } from 'react';
import { Crown, Eye, Shield, Swords } from 'lucide-react';
import type {
  BootstrapPayload,
  FPLPlayer,
  FPLTeam,
  ManagerProfile,
} from '../types/fpl.ts';
import { formatWhole } from '../utils/fplEngine.ts';
import { TeamNewsBadge } from './PlayerBadges.tsx';

interface RivalSpyPanelProps {
  bootstrap: BootstrapPayload;
  manager: ManagerProfile;
  playersById: Map<number, FPLPlayer>;
  teamsById: Map<number, FPLTeam>;
  userStarterIds: number[];
  userCaptainId: number;
  initialRivalId?: number | null;
}

export const RivalSpyPanel: React.FC<RivalSpyPanelProps> = ({
  bootstrap,
  manager,
  playersById,
  teamsById,
  userStarterIds,
  userCaptainId,
  initialRivalId = null,
}) => {
  const rivalChoices = useMemo(
    () => manager.miniLeague.rivals.filter((r) => r.entryId !== manager.id),
    [manager.miniLeague.rivals, manager.id]
  );

  const [selectedRivalId, setSelectedRivalId] = useState<number>(
    initialRivalId ?? rivalChoices[0]?.entryId ?? 0
  );

  useEffect(() => {
    if (initialRivalId && rivalChoices.some((r) => r.entryId === initialRivalId)) {
      setSelectedRivalId(initialRivalId);
    }
  }, [initialRivalId, rivalChoices]);

  const rival =
    rivalChoices.find((r) => r.entryId === selectedRivalId) ?? rivalChoices[0] ?? null;

  const comparison = useMemo(() => {
    if (!rival) return null;
    const userSet = new Set(userStarterIds);
    const rivalSet = new Set(rival.starterIds);

    const onlyUser = userStarterIds
      .filter((id) => !rivalSet.has(id))
      .map((id) => playersById.get(id))
      .filter((p): p is FPLPlayer => Boolean(p));

    const onlyRival = rival.starterIds
      .filter((id) => !userSet.has(id))
      .map((id) => playersById.get(id))
      .filter((p): p is FPLPlayer => Boolean(p));

    const shared = userStarterIds
      .filter((id) => rivalSet.has(id))
      .map((id) => playersById.get(id))
      .filter((p): p is FPLPlayer => Boolean(p));

    const userDiffLive = onlyUser.reduce((s, p) => s + p.livePoints + p.provisionalBonus, 0);
    const rivalDiffLive = onlyRival.reduce((s, p) => s + p.livePoints + p.provisionalBonus, 0);

    const userCap = playersById.get(userCaptainId);
    const rivalCap = playersById.get(rival.captainId);

    const capSwingLive =
      userCap && rivalCap && userCap.id !== rivalCap.id
        ? userCap.livePoints + userCap.provisionalBonus - (rivalCap.livePoints + rivalCap.provisionalBonus)
        : 0;

    const totalLiveSwing = userDiffLive - rivalDiffLive + capSwingLive;

    const userDiffXpts = onlyUser.reduce((s, p) => s + p.xPts, 0);
    const rivalDiffXpts = onlyRival.reduce((s, p) => s + p.xPts, 0);
    const capXptsEdge =
      userCap && rivalCap && userCap.id !== rivalCap.id
        ? userCap.xPts - rivalCap.xPts
        : 0;
    const projectedNextGwEdge = Math.round(userDiffXpts - rivalDiffXpts + capXptsEdge);

    return {
      onlyUser,
      onlyRival,
      shared,
      userCap,
      rivalCap,
      userDiffLive,
      rivalDiffLive,
      totalLiveSwing,
      userDiffXpts,
      rivalDiffXpts,
      projectedNextGwEdge,
    };
  }, [rival, userStarterIds, userCaptainId, playersById]);

  if (!rival || !comparison) {
    return (
      <div className="rounded-xl border border-slate-800 bg-[#11192C] p-6 text-center text-sm text-slate-400">
        No rival managers found in your mini-league to compare against.
      </div>
    );
  }

  const ptsGap = manager.overallPoints - rival.totalPoints;
  const overtakeSwingNeeded = ptsGap <= 0 ? Math.abs(ptsGap) + 1 : 0;

  return (
    <div className="space-y-5">
      {/* Rival Picker Strip */}
      <section className="rounded-xl border border-slate-800 bg-[#11192C] p-4 space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Eye className="h-4.5 w-4.5 text-sky-400" />
            <h2 className="font-display text-sm font-bold text-white">
              Select Mini-League Rival to Spy
            </h2>
          </div>
          <span className="text-xs text-slate-400 font-mono">
            {comparison.shared.length} shared starters · {comparison.onlyUser.length} vs {comparison.onlyRival.length} differentials
          </span>
        </div>

        <div className="flex flex-wrap gap-2">
          {rivalChoices.map((r) => {
            const active = r.entryId === rival.entryId;
            return (
              <button
                key={r.entryId}
                type="button"
                onClick={() => setSelectedRivalId(r.entryId)}
                className={`rounded-lg border px-3 py-1.5 text-xs transition-colors cursor-pointer ${
                  active
                    ? 'border-sky-400 bg-sky-500/15 text-white font-semibold'
                    : 'border-slate-800 bg-slate-950/70 text-slate-300 hover:border-slate-600'
                }`}
              >
                <span className="font-mono text-slate-400 mr-1.5">#{r.rank}</span>
                {r.teamName}
              </button>
            );
          })}
        </div>
      </section>

      {/* Head-to-Head Swing & Overtake Calculator */}
      <section className="rounded-xl border border-slate-800 bg-gradient-to-r from-[#0F1B2E] via-[#11192C] to-[#1A1324] p-5">
        <div className="grid grid-cols-1 md:grid-cols-3 items-center gap-4 text-center">
          <div>
            <p className="text-xs text-emerald-300 font-semibold">Your Squad</p>
            <p className="mt-1 font-display text-lg font-bold text-white">{manager.teamName}</p>
            <p className="font-mono text-xs text-slate-400 tabular-nums">
              {manager.overallPoints.toLocaleString()} pts · Diff xPts {formatWhole(comparison.userDiffXpts)}
            </p>
          </div>

          <div className="flex flex-col items-center justify-center rounded-xl border border-slate-700/80 bg-slate-950/80 px-4 py-3">
            <div className="flex items-center gap-1.5 text-[11px] text-slate-400">
              <Swords className="h-3.5 w-3.5 text-sky-400" />
              GW {bootstrap.currentGw} Live Swing
            </div>
            <p
              className={`mt-1 font-mono text-2xl font-extrabold tabular-nums ${
                comparison.totalLiveSwing >= 0 ? 'text-emerald-400' : 'text-rose-400'
              }`}
            >
              {comparison.totalLiveSwing >= 0 ? '+' : ''}
              {Math.round(comparison.totalLiveSwing)} pts
            </p>
            <p
              className={`mt-1 text-xs font-mono font-semibold tabular-nums ${
                overtakeSwingNeeded > 0 ? 'text-amber-300' : 'text-emerald-400'
              }`}
            >
              {overtakeSwingNeeded > 0
                ? `Need +${overtakeSwingNeeded} net pts to overtake`
                : `Lead protected by +${ptsGap} pts`}
            </p>
            <p className="mt-0.5 text-[11px] font-mono text-slate-400 tabular-nums">
              GW {bootstrap.nextGw} Projected Edge:{' '}
              <span
                className={
                  comparison.projectedNextGwEdge >= 0 ? 'text-sky-300 font-semibold' : 'text-rose-300 font-semibold'
                }
              >
                {comparison.projectedNextGwEdge >= 0 ? '+' : ''}
                {comparison.projectedNextGwEdge} xP
              </span>
            </p>
          </div>

          <div>
            <p className="text-xs text-rose-300 font-semibold">Rival (#{rival.rank})</p>
            <p className="mt-1 font-display text-lg font-bold text-white">{rival.teamName}</p>
            <p className="font-mono text-xs text-slate-400 tabular-nums">
              {rival.totalPoints.toLocaleString()} pts · Diff xPts {formatWhole(comparison.rivalDiffXpts)}
            </p>
          </div>
        </div>

        {/* Captaincy Split Banner */}
        <div className="mt-4 flex flex-wrap items-center justify-center gap-4 border-t border-slate-800/90 pt-3 text-xs">
          <span className="inline-flex items-center gap-1.5 text-slate-300">
            <Crown className="h-3.5 w-3.5 text-emerald-400" />
            Your (C): <strong className="text-white">{comparison.userCap?.webName ?? '—'}</strong>
          </span>
          <span className="text-slate-600">vs</span>
          <span className="inline-flex items-center gap-1.5 text-slate-300">
            <Crown className="h-3.5 w-3.5 text-rose-400" />
            Rival (C): <strong className="text-white">{comparison.rivalCap?.webName ?? '—'}</strong>
            {rival.activeChip === '3xc' && (
              <span className="font-mono text-[11px] font-bold text-rose-300">· 3xC</span>
            )}
          </span>
          {comparison.userCap && comparison.rivalCap && comparison.userCap.id !== comparison.rivalCap.id && (
            <span className="text-amber-300 font-medium">
              Split Captaincy Swing Active
            </span>
          )}
        </div>
      </section>

      {/* Pure Differentials Side-by-Side */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <section className="rounded-xl border border-emerald-500/30 bg-[#11192C] p-4 space-y-2.5">
          <div className="flex items-center justify-between">
            <h3 className="font-display text-sm font-semibold text-emerald-300">
              Only You Own ({comparison.onlyUser.length})
            </h3>
            <span className="font-mono text-xs font-bold text-emerald-400 tabular-nums">
              {comparison.userDiffLive} live pts
            </span>
          </div>
          <div className="space-y-2">
            {comparison.onlyUser.map((p) => {
              const team = teamsById.get(p.teamId);
              return (
                <div
                  key={p.id}
                  className="flex items-center justify-between rounded-lg border border-slate-800 bg-slate-950/75 px-3 py-2 text-xs"
                >
                  <div className="flex items-center gap-2">
                    <TeamNewsBadge player={p} compact />
                    <span className="font-medium text-white">{p.webName}</span>
                    <span className="font-mono text-slate-400">
                      {team?.shortName} · {p.position}
                    </span>
                  </div>
                  <div className="flex items-center gap-3 font-mono tabular-nums">
                    <span className="text-sky-400">{formatWhole(p.xPts)} xP</span>
                    <span className="font-bold text-emerald-400">
                      {p.livePoints + p.provisionalBonus} pts
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        <section className="rounded-xl border border-rose-500/30 bg-[#11192C] p-4 space-y-2.5">
          <div className="flex items-center justify-between">
            <h3 className="font-display text-sm font-semibold text-rose-300">
              Only {rival.managerName.split(' ')[0]} Owns ({comparison.onlyRival.length})
            </h3>
            <span className="font-mono text-xs font-bold text-rose-400 tabular-nums">
              {comparison.rivalDiffLive} live pts
            </span>
          </div>
          <div className="space-y-2">
            {comparison.onlyRival.map((p) => {
              const team = teamsById.get(p.teamId);
              return (
                <div
                  key={p.id}
                  className="flex items-center justify-between rounded-lg border border-slate-800 bg-slate-950/75 px-3 py-2 text-xs"
                >
                  <div className="flex items-center gap-2">
                    <TeamNewsBadge player={p} compact />
                    <span className="font-medium text-white">{p.webName}</span>
                    <span className="font-mono text-slate-400">
                      {team?.shortName} · {p.position}
                    </span>
                  </div>
                  <div className="flex items-center gap-3 font-mono tabular-nums">
                    <span className="text-sky-400">{formatWhole(p.xPts)} xP</span>
                    <span className="font-bold text-rose-300">
                      {p.livePoints + p.provisionalBonus} pts
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      </div>

      {/* Shared Shield Players */}
      <section className="rounded-xl border border-slate-800 bg-[#11192C] p-4">
        <div className="flex items-center gap-2 text-xs font-semibold text-slate-300 mb-2.5">
          <Shield className="h-3.5 w-3.5 text-slate-400" />
          Shared Template Players ({comparison.shared.length}) — Cancel Each Other Out
        </div>
        <div className="flex flex-wrap gap-2">
          {comparison.shared.map((p) => (
            <span
              key={p.id}
              className="rounded-md border border-slate-800 bg-slate-950/70 px-2.5 py-1 text-xs text-slate-300 font-mono"
            >
              {p.webName} ({p.livePoints + p.provisionalBonus})
            </span>
          ))}
        </div>
      </section>
    </div>
  );
};

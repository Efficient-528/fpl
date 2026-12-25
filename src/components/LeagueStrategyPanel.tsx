import React, { useMemo, useState } from 'react';
import {
  Crosshair,
  Lock,
  Shield,
  Swords,
  TrendingUp,
} from 'lucide-react';
import type { BootstrapPayload, FPLPlayer, FPLTeam, ManagerProfile } from '../types/fpl.ts';
import { computeLeagueClimbStrategy, formatWhole } from '../utils/fplEngine.ts';

interface LeagueStrategyPanelProps {
  bootstrap: BootstrapPayload;
  manager: ManagerProfile;
  playersById: Map<number, FPLPlayer>;
  teamsById: Map<number, FPLTeam>;
  userStarterIds: number[];
  userCaptainId: number;
  isPro: boolean;
  onRequestPro: (featureLabel: string) => void;
}

export const LeagueStrategyPanel: React.FC<LeagueStrategyPanelProps> = ({
  bootstrap,
  manager,
  playersById,
  teamsById,
  userStarterIds,
  userCaptainId,
  isPro,
  onRequestPro,
}) => {
  const sortedRivals = useMemo(
    () =>
      [...manager.miniLeague.rivals].sort(
        (a, b) => a.rank - b.rank || b.totalPoints - a.totalPoints
      ),
    [manager.miniLeague.rivals]
  );

  const userIdx = sortedRivals.findIndex((r) => r.entryId === manager.id);
  const userPoints =
    (userIdx >= 0 ? sortedRivals[userIdx].totalPoints : manager.overallPoints) ??
    manager.overallPoints;

  const rivalsAbove = useMemo(() => {
    if (userIdx > 0) return sortedRivals.slice(0, userIdx);
    return sortedRivals.filter((r) => r.entryId !== manager.id && r.totalPoints > userPoints);
  }, [sortedRivals, userIdx, manager.id, userPoints]);

  const rivalsBelow = useMemo(() => {
    if (userIdx >= 0) return sortedRivals.slice(userIdx + 1);
    return sortedRivals.filter((r) => r.entryId !== manager.id && r.totalPoints <= userPoints);
  }, [sortedRivals, userIdx, manager.id, userPoints]);

  const [selectedTargetId, setSelectedTargetId] = useState<number | null>(null);
  const [selectedChaserId, setSelectedChaserId] = useState<number | null>(null);

  const userSquadIds = useMemo(() => manager.picks.map((p) => p.playerId), [manager.picks]);

  const strategy = useMemo(
    () =>
      computeLeagueClimbStrategy({
        miniLeague: manager.miniLeague,
        managerId: manager.id,
        userPoints,
        userStarterIds,
        userSquadIds,
        userCaptainId,
        userBank: manager.bank,
        allPlayers: bootstrap.players,
        fixtures: bootstrap.fixtures,
        playersById,
        teamsById,
        currentGw: bootstrap.currentGw,
        nextGw: bootstrap.nextGw,
        selectedTargetId,
        selectedChaserId,
      }),
    [
      manager.miniLeague,
      manager.id,
      manager.bank,
      userPoints,
      userStarterIds,
      userSquadIds,
      userCaptainId,
      bootstrap.players,
      bootstrap.fixtures,
      playersById,
      teamsById,
      bootstrap.currentGw,
      bootstrap.nextGw,
      selectedTargetId,
      selectedChaserId,
    ]
  );

  const threatTone =
    strategy.defenseThreatLevel === 'Danger Zone'
      ? 'text-rose-400'
      : strategy.defenseThreatLevel === 'Watch Closely'
      ? 'text-amber-300'
      : 'text-emerald-400';

  return (
    <div className="space-y-5">
      {/* Top Tactical Runway Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <div className="rounded-xl border border-slate-800 bg-[#11192C] p-4">
          <p className="text-xs text-slate-400">Your League Rank</p>
          <p className="mt-1 font-mono text-xl font-bold text-white tabular-nums">
            #{strategy.userRank}
          </p>
          <p className="mt-0.5 text-xs text-slate-400 font-mono tabular-nums">
            {strategy.userPoints.toLocaleString()} pts · {strategy.remainingGws} GWs left
          </p>
        </div>

        <div className="rounded-xl border border-slate-800 bg-[#11192C] p-4">
          <p className="text-xs text-slate-400">Gap to Catch Above</p>
          <p className="mt-1 font-mono text-xl font-bold text-emerald-400 tabular-nums">
            {strategy.targetRival ? `-${strategy.gapToTarget} pts` : '1st Place'}
          </p>
          <p className="mt-0.5 text-xs text-slate-400 font-mono tabular-nums truncate">
            {strategy.targetRival
              ? `Need +${strategy.ptsPerGwToCatch} pts / GW vs #${strategy.targetRival.rank}`
              : 'Leading the mini-league'}
          </p>
        </div>

        <div className="rounded-xl border border-slate-800 bg-[#11192C] p-4">
          <p className="text-xs text-slate-400">Lead Over Chaser Below</p>
          <p className={`mt-1 font-mono text-xl font-bold tabular-nums ${threatTone}`}>
            {strategy.chaserRival ? `+${strategy.leadOverChaser} pts` : 'No Chasers'}
          </p>
          <p className="mt-0.5 text-xs text-slate-400 font-mono tabular-nums truncate">
            {strategy.chaserRival
              ? `They need +${strategy.ptsPerGwChaserNeeds} pts / GW`
              : 'Focus on climbing above'}
          </p>
        </div>

        <div className="rounded-xl border border-slate-800 bg-[#11192C] p-4">
          <p className="text-xs text-slate-400">Recommended Posture</p>
          <p className="mt-1 font-display text-base font-bold text-sky-400 truncate">
            {strategy.attackMode}
          </p>
          <p className="mt-0.5 text-xs text-slate-400 truncate">
            Defense: {strategy.defenseThreatLevel}
          </p>
        </div>
      </div>

      {/* Pro Upgrade Banner for Free Users */}
      {!isPro && (
        <section className="rounded-xl border border-indigo-500/35 bg-indigo-950/25 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-sm font-bold text-white flex items-center gap-2">
              <Lock className="h-4 w-4 text-indigo-300 shrink-0" />
              Pro Mini-League Climb &amp; Defend Playbook
            </h2>
            <p className="mt-0.5 text-xs text-slate-300">
              Unlock exact unowned differential buys to overtake rivals above you, block transfers to shut down chasers below you, and custom rival targeting.
            </p>
          </div>
          <button
            type="button"
            onClick={() => onRequestPro('Mini-League Catch & Defend Strategy Playbook')}
            className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 px-4 py-2 text-xs font-semibold text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Lock className="h-3.5 w-3.5" />
            Unlock Pro Playbook
          </button>
        </section>
      )}

      {/* Main 2-Column Attack vs. Defend Playbooks */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-5">
        {/* LEFT: ATTACK PLAYBOOK — CATCH PEOPLE ABOVE YOU */}
        <section className="rounded-xl border border-slate-800 bg-[#11192C] p-5 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 border-b border-slate-800 pb-3.5">
            <div>
              <h2 className="font-display text-base font-bold text-white flex items-center gap-2">
                <Swords className="h-4 w-4 text-emerald-400 shrink-0" />
                Attack Playbook — Catch Rivals Above You
              </h2>
              <p className="text-xs text-slate-400">
                Differential transfers, split captaincy, and pace math to climb the table
              </p>
            </div>
            <span className="font-mono text-xs font-semibold text-emerald-400 shrink-0">
              {strategy.attackMode}
            </span>
          </div>

          {/* Target Above Selector */}
          {rivalsAbove.length > 0 ? (
            <div className="space-y-1.5">
              <label htmlFor="target-above-select" className="text-xs font-medium text-slate-300">
                Hunting Rival Above You
              </label>
              <select
                id="target-above-select"
                value={strategy.targetRival?.entryId ?? ''}
                onChange={(e) => {
                  if (!isPro) {
                    onRequestPro('Custom Rival Target Selector');
                    return;
                  }
                  setSelectedTargetId(Number(e.target.value));
                }}
                className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white focus:border-emerald-500 focus:outline-none"
              >
                {rivalsAbove.map((r) => (
                  <option key={r.entryId} value={r.entryId}>
                    #{r.rank} {r.teamName} ({r.managerName}) · +{r.totalPoints - strategy.userPoints} pts ahead
                  </option>
                ))}
              </select>
            </div>
          ) : (
            <div className="rounded-lg border border-emerald-500/25 bg-emerald-950/20 p-3 text-xs text-emerald-200">
              You are already <strong>#1</strong> in {manager.miniLeague.name}. Focus on stretching your lead with high-floor picks while neutralizing chasers in the Defend Playbook.
            </div>
          )}

          {/* Split Captaincy Recommendation */}
          {strategy.attackCaptainPick && (
            <div className="rounded-lg border border-slate-800 bg-slate-950/60 p-3.5 space-y-1.5">
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="font-semibold text-emerald-400 inline-flex items-center gap-1.5">
                  <Crosshair className="h-3.5 w-3.5" />
                  Sword Captain Pick (GW {bootstrap.nextGw})
                </span>
                <span className="font-mono font-bold text-white tabular-nums">
                  {strategy.attackCaptainPick.player.webName} ({strategy.attackCaptainPick.teamShort}) ·{' '}
                  {formatWhole(strategy.attackCaptainPick.doubledXpts)} xP
                </span>
              </div>
              <p className="text-xs text-slate-400 leading-relaxed">
                {strategy.attackCaptainPick.note}
              </p>
            </div>
          )}

          {/* Differential Buys Unowned by Rival Above */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between text-xs">
              <span className="font-semibold text-white">
                Top Differential Buys (Unowned by You &amp; Target)
              </span>
              <span className="font-mono text-slate-400">5-GW xP</span>
            </div>
            <div className="divide-y divide-slate-800/80 rounded-lg border border-slate-800 bg-slate-950/50 px-3.5 py-1">
              {strategy.attackBuyTargets.map((item, idx) => {
                const locked = !isPro && idx > 0;
                return (
                  <div
                    key={item.player.id}
                    className={`py-2.5 flex items-center justify-between gap-3 text-xs ${
                      locked ? 'blur-sm select-none pointer-events-none' : ''
                    }`}
                  >
                    <div className="min-w-0">
                      <p className="font-semibold text-white truncate">
                        {item.player.webName}{' '}
                        <span className="font-mono text-slate-400 font-normal">
                          {item.teamShort} · {item.player.position}
                        </span>
                      </p>
                      <p className="text-[11px] text-slate-400 truncate">{item.reason}</p>
                    </div>
                    <span className="font-mono font-bold text-emerald-400 tabular-nums shrink-0">
                      {formatWhole(item.projected5Gw)} xP
                    </span>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Your Existing Attacking Weapons */}
          {strategy.existingAttackWeapons.length > 0 && (
            <div className="space-y-2">
              <p className="text-xs font-semibold text-slate-300">
                Your Current XI Weapons They Don&apos;t Own
              </p>
              <div
                className={`divide-y divide-slate-800/80 text-xs ${
                  !isPro ? 'blur-sm select-none pointer-events-none' : ''
                }`}
              >
                {strategy.existingAttackWeapons.map((item) => (
                  <div key={item.player.id} className="py-2 flex items-center justify-between gap-2">
                    <span className="text-white font-medium">
                      {item.player.webName}{' '}
                      <span className="font-mono text-slate-400">{item.teamShort}</span>
                    </span>
                    <span className="font-mono text-sky-400 tabular-nums">
                      {formatWhole(item.projected5Gw)} 5-GW xP
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Actionable Climb Strategy Rules */}
          <div className="border-t border-slate-800 pt-3.5 space-y-2">
            <p className="text-xs font-semibold text-white inline-flex items-center gap-1.5">
              <TrendingUp className="h-3.5 w-3.5 text-emerald-400" />
              How to Overtake Them — Game Plan
            </p>
            <ul className="space-y-1.5 text-xs text-slate-300 list-disc pl-4">
              {strategy.attackRules.map((rule, idx) => (
                <li
                  key={idx}
                  className={!isPro && idx > 0 ? 'blur-sm select-none pointer-events-none' : ''}
                >
                  {rule}
                </li>
              ))}
            </ul>
          </div>
        </section>

        {/* RIGHT: DEFEND PLAYBOOK — STOP PEOPLE BELOW YOU FROM CATCHING YOU */}
        <section className="rounded-xl border border-slate-800 bg-[#11192C] p-5 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 border-b border-slate-800 pb-3.5">
            <div>
              <h2 className="font-display text-base font-bold text-white flex items-center gap-2">
                <Shield className="h-4 w-4 text-sky-400 shrink-0" />
                Defend Playbook — Block Chasers Below You
              </h2>
              <p className="text-xs text-slate-400">
                Neutralize rival differentials, lock Shield captaincy, and protect your points cushion
              </p>
            </div>
            <span className={`font-mono text-xs font-semibold shrink-0 ${threatTone}`}>
              {strategy.defenseThreatLevel}
            </span>
          </div>

          {/* Chaser Below Selector */}
          {rivalsBelow.length > 0 ? (
            <div className="space-y-1.5">
              <label htmlFor="chaser-below-select" className="text-xs font-medium text-slate-300">
                Closest Chaser Below You
              </label>
              <select
                id="chaser-below-select"
                value={strategy.chaserRival?.entryId ?? ''}
                onChange={(e) => {
                  if (!isPro) {
                    onRequestPro('Custom Chaser Threat Selector');
                    return;
                  }
                  setSelectedChaserId(Number(e.target.value));
                }}
                className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white focus:border-sky-500 focus:outline-none"
              >
                {rivalsBelow.map((r) => (
                  <option key={r.entryId} value={r.entryId}>
                    #{r.rank} {r.teamName} ({r.managerName}) · -{strategy.userPoints - r.totalPoints} pts behind
                  </option>
                ))}
              </select>
            </div>
          ) : (
            <div className="rounded-lg border border-slate-800 bg-slate-950/60 p-3 text-xs text-slate-300">
              No rivals sit below you in this tracked view — put all transfer aggression into the Attack Playbook.
            </div>
          )}

          {/* Shield Captaincy Lock */}
          {strategy.shieldCaptainPick && (
            <div className="rounded-lg border border-slate-800 bg-slate-950/60 p-3.5 space-y-1.5">
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="font-semibold text-sky-400 inline-flex items-center gap-1.5">
                  <Shield className="h-3.5 w-3.5" />
                  Shield Captain Lock (GW {bootstrap.nextGw})
                </span>
                <span className="font-mono font-bold text-white tabular-nums">
                  {strategy.shieldCaptainPick.player.webName} ({strategy.shieldCaptainPick.teamShort}) ·{' '}
                  {formatWhole(strategy.shieldCaptainPick.doubledXpts)} xP
                </span>
              </div>
              <p className="text-xs text-slate-400 leading-relaxed">
                {strategy.shieldCaptainPick.note}
              </p>
            </div>
          )}

          {/* Block Transfers — Neutralize Chaser Weapons */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between text-xs">
              <span className="font-semibold text-white">
                Block Transfers — Chasers&apos; Biggest Threats You Don&apos;t Own
              </span>
              <span className="font-mono text-slate-400">5-GW xP</span>
            </div>

            {strategy.chaserBiggestWeapons.length === 0 ? (
              <div className="rounded-lg border border-slate-800 bg-slate-950/50 p-3.5 text-xs text-emerald-300">
                You already cover every major starter owned by your closest chasers below you.
              </div>
            ) : (
              <div className="divide-y divide-slate-800/80 rounded-lg border border-slate-800 bg-slate-950/50 px-3.5 py-1">
                {strategy.chaserBiggestWeapons.map((item, idx) => {
                  const locked = !isPro && idx > 0;
                  return (
                    <div
                      key={item.player.id}
                      className={`py-2.5 flex items-center justify-between gap-3 text-xs ${
                        locked ? 'blur-sm select-none pointer-events-none' : ''
                      }`}
                    >
                      <div className="min-w-0">
                        <p className="font-semibold text-white truncate">
                          {item.player.webName}{' '}
                          <span className="font-mono text-slate-400 font-normal">
                            {item.teamShort} · {item.player.position}
                          </span>
                        </p>
                        <p className="text-[11px] text-rose-300/90 truncate">{item.reason}</p>
                      </div>
                      <span className="font-mono font-bold text-amber-300 tabular-nums shrink-0">
                        {formatWhole(item.projected5Gw)} xP
                      </span>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Actionable Defense Rules */}
          <div className="border-t border-slate-800 pt-3.5 space-y-2">
            <p className="text-xs font-semibold text-white inline-flex items-center gap-1.5">
              <Shield className="h-3.5 w-3.5 text-sky-400" />
              How to Protect Your Spot — Game Plan
            </p>
            <ul className="space-y-1.5 text-xs text-slate-300 list-disc pl-4">
              {strategy.defenseRules.map((rule, idx) => (
                <li
                  key={idx}
                  className={!isPro && idx > 0 ? 'blur-sm select-none pointer-events-none' : ''}
                >
                  {rule}
                </li>
              ))}
            </ul>
          </div>
        </section>
      </div>
    </div>
  );
};

import React, { useMemo } from 'react';
import { AlertTriangle, ArrowRightLeft, CheckCircle2, Clock, RefreshCw } from 'lucide-react';
import type {
  BootstrapPayload,
  FPLPlayer,
  FPLTeam,
  ManagerProfile,
} from '../types/fpl.ts';
import {
  computeMiniLeagueEO,
  evaluateLiveAutoSubs,
  getFixtureMatchStatus,
  getTeamGwMatchStatus,
} from '../utils/fplEngine.ts';
import { TeamNewsBadge } from './PlayerBadges.tsx';

interface LiveBpsViewProps {
  bootstrap: BootstrapPayload;
  manager: ManagerProfile;
  playersById: Map<number, FPLPlayer>;
  teamsById: Map<number, FPLTeam>;
  onSyncLive: () => void;
}

export const LiveBpsView: React.FC<LiveBpsViewProps> = ({
  bootstrap,
  manager,
  playersById,
  teamsById,
  onSyncLive,
}) => {
  const autoSubEval = useMemo(
    () =>
      evaluateLiveAutoSubs(
        manager.picks,
        playersById,
        bootstrap.fixtures,
        bootstrap.currentGw
      ),
    [manager.picks, playersById, bootstrap.fixtures, bootstrap.currentGw]
  );

  const eoMap = useMemo(
    () => computeMiniLeagueEO(manager.miniLeague, autoSubEval.effectivePicks),
    [manager.miniLeague, autoSubEval.effectivePicks]
  );

  const rankThreats = useMemo(() => {
    return Array.from(eoMap.values())
      .filter((m) => m.isRankThreat)
      .sort((a, b) => b.leagueEO - a.leagueEO);
  }, [eoMap]);

  const currentGwFixtures = useMemo(
    () => bootstrap.fixtures.filter((f) => f.event === bootstrap.currentGw),
    [bootstrap.fixtures, bootstrap.currentGw]
  );

  const subbedInIds = new Set(autoSubEval.subsMade.map((s) => s.inPlayerId));
  const subbedOutIds = new Set(autoSubEval.subsMade.map((s) => s.outPlayerId));

  return (
    <div className="space-y-6">
      {/* Header Row */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="font-display text-xl sm:text-2xl font-bold text-white">
            Live BPS &amp; Auto-Sub Tracker
          </h1>
          <p className="text-sm text-slate-400">
            GW {bootstrap.currentGw} · Provisional bonus, full-time auto-subs, and{' '}
            <span className="text-slate-200">{manager.miniLeague.name}</span> EO%
          </p>
        </div>

        <button
          type="button"
          onClick={onSyncLive}
          className="inline-flex items-center justify-center gap-2 rounded-lg bg-slate-800/80 hover:bg-slate-700 border border-slate-700 px-3.5 py-2 text-xs font-medium text-slate-200 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          <RefreshCw className="h-3.5 w-3.5" />
          Sync Live
        </button>
      </div>

      {/* Live Summary KPI Grid (2 cols on mobile, 4 on desktop) */}
      <section className="grid grid-cols-2 md:grid-cols-4 gap-3 sm:gap-4">
        <div className="rounded-xl border border-slate-800 bg-[#11192C] p-4">
          <p className="text-xs text-slate-400">Projected Live Score</p>
          <p className="mt-1 font-mono text-2xl font-bold text-emerald-400 tabular-nums">
            {autoSubEval.totalLivePoints} pts
          </p>
          <p className="mt-1 text-xs text-slate-400">Includes BPS bonus &amp; auto-subs</p>
        </div>

        <div className="rounded-xl border border-slate-800 bg-[#11192C] p-4">
          <p className="text-xs text-slate-400">Match Completion</p>
          <p className="mt-1 font-mono text-2xl font-bold text-white tabular-nums">
            {autoSubEval.ftStartersCount}/11 FT
          </p>
          <p className="mt-1 text-xs text-slate-400 font-mono tabular-nums">
            {autoSubEval.liveStartersCount} Live · {autoSubEval.upcomingStartersCount} Upcoming
          </p>
        </div>

        <div className="rounded-xl border border-slate-800 bg-[#11192C] p-4">
          <p className="text-xs text-slate-400">Auto-Subs Triggered</p>
          <p className="mt-1 font-mono text-2xl font-bold text-sky-400 tabular-nums">
            {autoSubEval.subsMade.length}
          </p>
          <p className="mt-1 text-xs text-slate-400">Formation rules verified</p>
        </div>

        <div className="rounded-xl border border-slate-800 bg-[#11192C] p-4">
          <p className="text-xs text-slate-400">League Rank Threats</p>
          <p
            className={`mt-1 font-mono text-2xl font-bold tabular-nums ${
              rankThreats.length > 0 ? 'text-rose-400' : 'text-emerald-400'
            }`}
          >
            {rankThreats.length}
          </p>
          <p className="mt-1 text-xs text-slate-400">EO &gt; 100% unowned / non-(C)</p>
        </div>
      </section>

      {/* Auto-Sub Triggered Notification */}
      {autoSubEval.subsMade.length > 0 && (
        <section className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-4">
          <div className="flex items-start gap-3">
            <ArrowRightLeft className="mt-0.5 h-5 w-5 shrink-0 text-emerald-400" />
            <div className="space-y-1.5">
              <h2 className="font-display text-sm font-semibold text-emerald-200">
                Automatic Substitution Active (Valid FPL Formation Verified)
              </h2>
              {autoSubEval.subsMade.map((sub) => {
                const outP = playersById.get(sub.outPlayerId);
                const inP = playersById.get(sub.inPlayerId);
                if (!outP || !inP) return null;
                return (
                  <p key={`${sub.outPlayerId}-${sub.inPlayerId}`} className="text-xs text-emerald-100/90">
                    <span className="font-semibold text-rose-300">{outP.webName}</span> (0&apos; FT) automatically replaced by{' '}
                    <span className="font-semibold text-emerald-300">{inP.webName}</span> (
                    <span className="font-mono font-bold tabular-nums">
                      +{inP.livePoints + inP.provisionalBonus} pts
                    </span>
                    ) — maintains ≥3 DEF, ≥2 MID, ≥1 FWD.
                  </p>
                );
              })}
            </div>
          </div>
        </section>
      )}

      {/* Rank Threat Gauge Alerts (>100% Mini-League EO) */}
      {rankThreats.length > 0 && (
        <section className="rounded-xl border border-rose-500/35 bg-rose-950/25 p-4">
          <div className="flex items-center gap-2 text-rose-300">
            <AlertTriangle className="h-4 w-4 shrink-0" />
            <h2 className="font-display text-sm font-semibold">
              Rank Threat Alert — High Mini-League Effective Ownership (&gt;100% EO)
            </h2>
          </div>
          <div className="mt-3 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
            {rankThreats.map((threat) => {
              const p = playersById.get(threat.playerId);
              if (!p) return null;
              const team = teamsById.get(p.teamId);
              return (
                <div
                  key={threat.playerId}
                  className="flex items-center justify-between rounded-lg border border-rose-500/30 bg-slate-950/75 px-3 py-2.5"
                >
                  <div>
                    <div className="flex items-center gap-1.5">
                      <span className="font-medium text-white text-sm">{p.webName}</span>
                      <span className="font-mono text-[11px] text-slate-400">
                        {team?.shortName ?? 'PL'}
                      </span>
                    </div>
                    <p className="text-[11px] text-rose-300">
                      {!threat.ownedByUser ? 'Unowned by you' : 'Owned, not captained'} · Net{' '}
                      <span className="font-mono tabular-nums">{Math.round(threat.netExposure)}%</span>
                    </p>
                  </div>
                  <div className="text-right">
                    <span className="inline-block rounded border border-rose-500/40 bg-rose-500/20 px-2 py-0.5 font-mono text-xs font-bold text-rose-200 tabular-nums">
                      {Math.round(threat.leagueEO)}% EO
                    </span>
                    <p className="mt-0.5 font-mono text-[11px] text-slate-300 tabular-nums">
                      {p.livePoints + p.provisionalBonus} live pts
                    </p>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Live BPS & EO Data Table (sticky first column for smooth mobile swiping) */}
      <section className="rounded-xl border border-slate-800 bg-[#11192C] overflow-hidden">
        <div className="border-b border-slate-800 px-4 py-3 flex items-center justify-between">
          <h2 className="font-display text-sm font-semibold text-white">
            Effective Starting XI &amp; Bench Breakdown
          </h2>
          <span className="text-xs text-slate-400">Swipe horizontally on mobile</span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full min-w-[740px] text-left text-sm">
            <thead className="border-b border-slate-800 bg-slate-950/60 text-xs text-slate-400">
              <tr>
                <th className="sticky left-0 z-10 bg-[#0D1424] py-3 pl-4 pr-3 font-medium">Player</th>
                <th className="px-3 py-3 font-medium">Match Status</th>
                <th className="px-3 py-3 text-right font-medium">Min</th>
                <th className="px-3 py-3 text-right font-medium">BPS</th>
                <th className="px-3 py-3 text-right font-medium">Bonus</th>
                <th className="px-3 py-3 text-right font-medium">League EO %</th>
                <th className="px-3 py-3 text-right font-medium">Live Pts</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70">
              {autoSubEval.effectivePicks.map((pick) => {
                const player = playersById.get(pick.playerId);
                if (!player) return null;
                const team = teamsById.get(player.teamId);
                const matchInfo = getTeamGwMatchStatus(
                  player.teamId,
                  bootstrap.fixtures,
                  bootstrap.currentGw
                );
                const eo = eoMap.get(player.id);
                const isBench = pick.position > 11;
                const wasSubbedIn = subbedInIds.has(player.id);
                const wasSubbedOut = subbedOutIds.has(player.id);
                const effectivePts = (player.livePoints + player.provisionalBonus) * (isBench ? 1 : pick.multiplier);

                return (
                  <tr
                    key={pick.playerId}
                    className={`hover:bg-slate-800/40 ${
                      isBench ? 'bg-slate-950/35 opacity-75' : ''
                    } ${wasSubbedIn ? 'bg-emerald-500/5' : ''}`}
                  >
                    <td className="sticky left-0 z-10 bg-[#11192C] py-2.5 pl-4 pr-3">
                      <div className="flex items-center gap-2">
                        <TeamNewsBadge player={player} compact />
                        <div>
                          <div className="flex items-center gap-1.5">
                            <span className="font-medium text-white">{player.webName}</span>
                            {pick.multiplier === 2 && !isBench && (
                              <span className="rounded bg-emerald-500 px-1.5 py-0.5 font-mono text-[10px] font-bold text-slate-950">
                                C
                              </span>
                            )}
                            {wasSubbedIn && (
                              <span className="rounded border border-emerald-500/40 bg-emerald-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-300">
                                Auto-In
                              </span>
                            )}
                            {wasSubbedOut && (
                              <span className="rounded border border-rose-500/40 bg-rose-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-rose-300">
                                Auto-Out
                              </span>
                            )}
                          </div>
                          <span className="font-mono text-[11px] text-slate-400">
                            {team?.shortName ?? 'PL'} · {player.position}
                            {isBench ? ' · Bench' : ''}
                          </span>
                        </div>
                      </div>
                    </td>
                    <td className="px-3 py-2.5">
                      {matchInfo.status === 'FT' ? (
                        <span className="inline-flex items-center gap-1 text-xs font-mono font-semibold text-slate-300">
                          <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" />
                          FT ({matchInfo.scoreLabel})
                        </span>
                      ) : matchInfo.status === 'LIVE' ? (
                        <span className="inline-flex items-center gap-1 text-xs font-mono font-semibold text-amber-300">
                          <Clock className="h-3.5 w-3.5" />
                          LIVE {matchInfo.minuteLabel} ({matchInfo.scoreLabel})
                        </span>
                      ) : (
                        <span className="text-xs font-mono text-slate-500">Upcoming</span>
                      )}
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono text-slate-300 tabular-nums">
                      {player.minutes}&apos;
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono text-slate-200 tabular-nums">
                      {player.bps}
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono tabular-nums">
                      {player.provisionalBonus > 0 ? (
                        <span className="font-semibold text-emerald-400">+{player.provisionalBonus}</span>
                      ) : (
                        <span className="text-slate-500">0</span>
                      )}
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono tabular-nums">
                      {eo ? (
                        <span
                          className={
                            eo.isRankThreat
                              ? 'rounded border border-rose-500/40 bg-rose-500/20 px-1.5 py-0.5 font-semibold text-rose-200'
                              : eo.netExposure > 20
                              ? 'text-emerald-400 font-semibold'
                              : 'text-slate-300'
                          }
                        >
                          {Math.round(eo.leagueEO)}%
                        </span>
                      ) : (
                        <span className="text-slate-500">0%</span>
                      )}
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono font-bold tabular-nums">
                      <span className={isBench ? 'text-slate-400' : 'text-white'}>
                        {effectivePts}
                      </span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      {/* GW Match Status Strip */}
      <section className="rounded-xl border border-slate-800 bg-[#11192C] p-4">
        <h2 className="font-display text-sm font-semibold text-slate-200 mb-3">
          GW {bootstrap.currentGw} Premier League Match Feed
        </h2>
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2.5">
          {currentGwFixtures.map((fix) => {
            const home = teamsById.get(fix.teamH)?.shortName ?? `T${fix.teamH}`;
            const away = teamsById.get(fix.teamA)?.shortName ?? `T${fix.teamA}`;
            const st = getFixtureMatchStatus(fix);
            return (
              <div
                key={fix.id}
                className="flex items-center justify-between rounded-lg border border-slate-800 bg-slate-950/70 px-3 py-2 text-xs font-mono tabular-nums"
              >
                <span className="font-semibold text-slate-200">
                  {home} {fix.teamHScore !== null ? fix.teamHScore : '-'}–
                  {fix.teamAScore !== null ? fix.teamAScore : '-'} {away}
                </span>
                <span
                  className={
                    st === 'FT'
                      ? 'text-emerald-400 font-semibold'
                      : st === 'LIVE'
                      ? 'text-amber-300 font-semibold'
                      : 'text-slate-500'
                  }
                >
                  {st === 'FT' ? 'FT' : st === 'LIVE' ? `${fix.minutes}'` : 'SOON'}
                </span>
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
};

import React, { useMemo, useState } from 'react';
import {
  ArrowDownRight,
  ArrowUpRight,
  Download,
  LayoutGrid,
  LineChart,
  List,
  RefreshCw,
  Search,
  Share2,
  Sparkles,
  Users,
} from 'lucide-react';
import type {
  BootstrapPayload,
  FPLPlayer,
  FPLTeam,
  ManagerProfile,
  SquadPick,
} from '../types/fpl.ts';
import {
  exportSquadSummaryPng,
  formatOneDecimal,
  getUpcomingFixturesForTeam,
} from '../utils/fplEngine.ts';
import { getClubKit } from '../utils/clubColors.ts';
import { buildSquadWhatsAppUrl } from '../utils/shareCard.ts';
import { FdrBadge, SetPieceBadges, TeamNewsBadge } from './PlayerBadges.tsx';
import { HistoryChartView } from './HistoryChartView.tsx';

interface MySquadViewProps {
  bootstrap: BootstrapPayload;
  manager: ManagerProfile;
  playersById: Map<number, FPLPlayer>;
  teamsById: Map<number, FPLTeam>;
  loadingManager: boolean;
  lookupError: string | null;
  onLookupManager: (id: number) => void;
  onSyncLive: () => void;
  onUpdatePicks: (picks: SquadPick[]) => void;
  onOpenSim: () => void;
}

export const MySquadView: React.FC<MySquadViewProps> = ({
  bootstrap,
  manager,
  playersById,
  teamsById,
  loadingManager,
  lookupError,
  onLookupManager,
  onSyncLive,
  onUpdatePicks,
  onOpenSim,
}) => {
  const [teamIdInput, setTeamIdInput] = useState(String(manager.id));
  const [viewMode, setViewMode] = useState<'pitch' | 'list' | 'history'>('pitch');
  const [statusNotice, setStatusNotice] = useState<string | null>(null);

  const starters = useMemo(
    () =>
      [...manager.picks]
        .filter((p) => p.position <= 11)
        .sort((a, b) => a.position - b.position),
    [manager.picks]
  );

  const bench = useMemo(
    () =>
      [...manager.picks]
        .filter((p) => p.position > 11)
        .sort((a, b) => a.position - b.position),
    [manager.picks]
  );

  const projectedXI = useMemo(() => {
    return starters.reduce((acc, pick) => {
      const p = playersById.get(pick.playerId);
      if (!p) return acc;
      const mult = pick.isCaptain ? 2 : 1;
      return acc + p.xPts * mult;
    }, 0);
  }, [starters, playersById]);

  const captainPick = starters.find((p) => p.isCaptain);
  const captainPlayer = captainPick ? playersById.get(captainPick.playerId) : null;

  const groupedStarters = useMemo(() => {
    return {
      GKP: starters.filter((s) => playersById.get(s.playerId)?.elementType === 1),
      DEF: starters.filter((s) => playersById.get(s.playerId)?.elementType === 2),
      MID: starters.filter((s) => playersById.get(s.playerId)?.elementType === 3),
      FWD: starters.filter((s) => playersById.get(s.playerId)?.elementType === 4),
    };
  }, [starters, playersById]);

  const handleLookupSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = Number.parseInt(teamIdInput.trim(), 10);
    if (!Number.isFinite(parsed) || parsed <= 0) return;
    onLookupManager(parsed);
  };

  const handleSetCaptain = (playerId: number) => {
    const updated: SquadPick[] = manager.picks.map((pick) => {
      if (pick.position > 11) return pick;
      if (pick.playerId === playerId) {
        return { ...pick, isCaptain: true, isViceCaptain: false, multiplier: 2 };
      }
      if (pick.isCaptain) {
        return { ...pick, isCaptain: false, isViceCaptain: true, multiplier: 1 };
      }
      return { ...pick, isViceCaptain: false, multiplier: 1 };
    });
    onUpdatePicks(updated);
    const p = playersById.get(playerId);
    if (p) {
      setStatusNotice(`Captain switched to ${p.webName} (${formatOneDecimal(p.xPts * 2)} xPts doubled).`);
    }
  };

  const handleOptimizeBestXI = () => {
    const allPlayers = manager.picks
      .map((pk) => ({ pk, pl: playersById.get(pk.playerId) }))
      .filter((x): x is { pk: SquadPick; pl: FPLPlayer } => Boolean(x.pl));

    const gkps = allPlayers.filter((x) => x.pl.elementType === 1).sort((a, b) => b.pl.xPts - a.pl.xPts);
    const defs = allPlayers.filter((x) => x.pl.elementType === 2).sort((a, b) => b.pl.xPts - a.pl.xPts);
    const mids = allPlayers.filter((x) => x.pl.elementType === 3).sort((a, b) => b.pl.xPts - a.pl.xPts);
    const fwds = allPlayers.filter((x) => x.pl.elementType === 4).sort((a, b) => b.pl.xPts - a.pl.xPts);

    if (gkps.length < 1 || defs.length < 3 || mids.length < 2 || fwds.length < 1) return;

    const chosenGk = gkps[0];
    const benchGk = gkps[1];
    const mustOutfield = [...defs.slice(0, 3), ...mids.slice(0, 2), ...fwds.slice(0, 1)];
    const mustIds = new Set(mustOutfield.map((x) => x.pl.id));
    const remainingOutfield = [...defs, ...mids, ...fwds]
      .filter((x) => !mustIds.has(x.pl.id))
      .sort((a, b) => b.pl.xPts - a.pl.xPts);

    const bestOutfield10 = [...mustOutfield, ...remainingOutfield.slice(0, 4)].sort(
      (a, b) => a.pl.elementType - b.pl.elementType || b.pl.xPts - a.pl.xPts
    );
    const benchOutfield = remainingOutfield.slice(4);

    const bestCap = [...bestOutfield10].sort((a, b) => b.pl.xPts - a.pl.xPts)[0];
    const bestVc = [...bestOutfield10].sort((a, b) => b.pl.xPts - a.pl.xPts)[1];

    const newPicks: SquadPick[] = [
      {
        playerId: chosenGk.pl.id,
        position: 1,
        multiplier: 1,
        isCaptain: false,
        isViceCaptain: false,
      },
      ...bestOutfield10.map((item, idx) => ({
        playerId: item.pl.id,
        position: idx + 2,
        multiplier: (item.pl.id === bestCap?.pl.id ? 2 : 1) as 1 | 2,
        isCaptain: item.pl.id === bestCap?.pl.id,
        isViceCaptain: item.pl.id === bestVc?.pl.id,
      })),
      ...(benchGk
        ? [
            {
              playerId: benchGk.pl.id,
              position: 12,
              multiplier: 0 as const,
              isCaptain: false,
              isViceCaptain: false,
            },
          ]
        : []),
      ...benchOutfield.map((item, idx) => ({
        playerId: item.pl.id,
        position: 13 + idx,
        multiplier: 0 as const,
        isCaptain: false,
        isViceCaptain: false,
      })),
    ];

    onUpdatePicks(newPicks);
    setStatusNotice(
      `Best XI applied by GW ${bootstrap.nextGw} xPts — Captain: ${bestCap?.pl.webName} (${formatOneDecimal(
        (bestCap?.pl.xPts ?? 0) * 2
      )} xPts).`
    );
  };

  const handleExportPng = () => {
    exportSquadSummaryPng({
      manager,
      seasonLabel: bootstrap.seasonLabel,
      currentGw: bootstrap.nextGw,
      playersById,
      teamsById,
    });
    setStatusNotice('Exported high-resolution PNG summary card with doubled Captain xPts.');
  };

  const squadWhatsAppUrl = useMemo(
    () =>
      buildSquadWhatsAppUrl({
        manager,
        nextGw: bootstrap.nextGw,
        projectedXI,
        playersById,
        teamsById,
      }),
    [manager, bootstrap.nextGw, projectedXI, playersById, teamsById]
  );

  const rankImproved = manager.overallRank <= manager.lastOverallRank;
  const rankDelta = Math.abs(manager.lastOverallRank - manager.overallRank);

  return (
    <div className="space-y-6">
      {/* FPL Team ID Lookup Hero Panel */}
      <section className="rounded-xl border border-slate-800/90 bg-gradient-to-br from-[#121C32] via-[#10182B] to-[#0E1727] p-4 sm:p-5 shadow-lg shadow-black/20">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <div className="flex items-center gap-2 text-xs text-slate-400">
              <span>Season {bootstrap.seasonLabel}</span>
              <span aria-hidden="true">·</span>
              <span>GW {bootstrap.currentGw} Active</span>
              <span aria-hidden="true">·</span>
              <span>{bootstrap.isLiveApi ? 'Official FPL Feed' : 'Interactive Snapshot'}</span>
            </div>
            <h1 className="mt-1 font-display text-xl sm:text-2xl font-extrabold tracking-tight text-white">
              {manager.teamName}
            </h1>
            <p className="text-sm text-slate-400">
              {manager.managerName} · Entry ID{' '}
              <span className="font-mono text-slate-300 tabular-nums">{manager.id}</span>
            </p>
          </div>

          <form onSubmit={handleLookupSubmit} className="flex flex-col sm:flex-row gap-2.5 sm:items-center">
            <div className="relative flex-1 sm:w-56">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                inputMode="numeric"
                value={teamIdInput}
                onChange={(e) => setTeamIdInput(e.target.value.replace(/[^\d]/g, ''))}
                placeholder="Enter FPL Manager ID"
                aria-label="FPL Manager ID"
                className="w-full rounded-lg border border-slate-700 bg-slate-950/90 py-2.5 pl-9 pr-3 font-mono text-sm text-slate-100 placeholder:text-slate-500 focus:border-sky-400 focus:outline-none"
              />
            </div>
            {/* Single Primary Cyan CTA on this screen */}
            <button
              type="submit"
              disabled={loadingManager}
              className="inline-flex items-center justify-center gap-2 rounded-lg bg-sky-500 hover:bg-sky-400 px-4 py-2.5 text-sm font-semibold text-slate-950 transition-colors disabled:opacity-60 whitespace-nowrap shrink-0 cursor-pointer"
            >
              {loadingManager ? 'Loading...' : 'Analyze My Squad'}
            </button>
          </form>
        </div>

        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-slate-800/80 pt-3 text-xs text-slate-400">
          <div className="flex flex-wrap items-center gap-2">
            <span>Quick switch:</span>
            {[
              { id: 123456, label: '123456 (Top 20k)' },
              { id: 777777, label: '777777 (Top 10k)' },
              { id: 482910, label: '482910 (Top 50k)' },
            ].map((sample) => (
              <button
                key={sample.id}
                type="button"
                onClick={() => {
                  setTeamIdInput(String(sample.id));
                  onLookupManager(sample.id);
                }}
                className="rounded border border-slate-700/80 bg-slate-900/70 px-2 py-0.5 font-mono text-[11px] text-slate-300 hover:border-slate-500 hover:text-white transition-colors cursor-pointer"
              >
                {sample.label}
              </button>
            ))}
          </div>
          {lookupError && <span className="text-rose-300">{lookupError}</span>}
        </div>
      </section>

      {/* Summary Metric Cards — grid-cols-2 md:grid-cols-4 */}
      <section className="grid grid-cols-2 md:grid-cols-4 gap-3 sm:gap-4">
        <div className="rounded-xl border border-slate-800/90 bg-[#11192C] p-4">
          <p className="text-xs text-slate-400">Overall Rank</p>
          <p className="mt-1 font-mono text-xl sm:text-2xl font-bold text-white tabular-nums">
            #{manager.overallRank.toLocaleString()}
          </p>
          <p
            className={`mt-1 inline-flex items-center gap-1 text-xs font-mono tabular-nums ${
              rankImproved ? 'text-emerald-400' : 'text-rose-400'
            }`}
          >
            {rankImproved ? (
              <ArrowUpRight className="h-3.5 w-3.5" />
            ) : (
              <ArrowDownRight className="h-3.5 w-3.5" />
            )}
            {rankDelta > 0 ? `${rankDelta.toLocaleString()} places` : 'Steady'}
          </p>
        </div>

        <div className="rounded-xl border border-slate-800/90 bg-[#11192C] p-4">
          <p className="text-xs text-slate-400">GW {bootstrap.currentGw} Points</p>
          <p className="mt-1 font-mono text-xl sm:text-2xl font-bold text-emerald-400 tabular-nums">
            {manager.gameweekPoints}
          </p>
          <p className="mt-1 text-xs text-slate-400 font-mono tabular-nums">
            Total {manager.overallPoints.toLocaleString()} pts
          </p>
        </div>

        <div className="rounded-xl border border-slate-800/90 bg-[#11192C] p-4">
          <p className="text-xs text-slate-400">GW {bootstrap.nextGw} Projected xPts</p>
          <p className="mt-1 font-mono text-xl sm:text-2xl font-bold text-sky-400 tabular-nums">
            {formatOneDecimal(projectedXI)}
          </p>
          <p className="mt-1 text-xs text-slate-400 truncate">
            (C) {captainPlayer?.webName ?? '—'}{' '}
            <span className="font-mono text-emerald-300 tabular-nums">
              {captainPlayer ? `${formatOneDecimal(captainPlayer.xPts * 2)}` : ''}
            </span>
          </p>
        </div>

        <div className="rounded-xl border border-slate-800/90 bg-[#11192C] p-4">
          <p className="text-xs text-slate-400">Team Value &amp; Bank</p>
          <p className="mt-1 font-mono text-xl sm:text-2xl font-bold text-white tabular-nums">
            £{manager.teamValue.toFixed(1)}m
          </p>
          <p className="mt-1 text-xs text-slate-400 font-mono tabular-nums">
            ITB £{manager.bank.toFixed(1)}m · {manager.freeTransfers} FT
          </p>
        </div>
      </section>

      {/* Secondary Utility Toolbar + 3-way View Mode Switcher */}
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleOptimizeBestXI}
            className="inline-flex items-center gap-1.5 rounded-lg bg-slate-800/80 hover:bg-slate-700 border border-slate-700 px-3 py-2 text-xs font-medium text-slate-200 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Sparkles className="h-3.5 w-3.5 text-emerald-400" />
            Best XI
          </button>
          <button
            type="button"
            onClick={onSyncLive}
            className="inline-flex items-center gap-1.5 rounded-lg bg-slate-800/80 hover:bg-slate-700 border border-slate-700 px-3 py-2 text-xs font-medium text-slate-200 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Sync Live
          </button>
          <button
            type="button"
            onClick={onOpenSim}
            className="inline-flex items-center gap-1.5 rounded-lg bg-slate-800/80 hover:bg-slate-700 border border-slate-700 px-3 py-2 text-xs font-medium text-slate-200 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Users className="h-3.5 w-3.5" />
            Edit / Import XI
          </button>
          <button
            type="button"
            onClick={handleExportPng}
            className="inline-flex items-center gap-1.5 rounded-lg bg-slate-800/80 hover:bg-slate-700 border border-slate-700 px-3 py-2 text-xs font-medium text-slate-200 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Download className="h-3.5 w-3.5" />
            Team Card PNG
          </button>
          <a
            href={squadWhatsAppUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-500/10 hover:bg-emerald-500/20 border border-emerald-500/35 px-3 py-2 text-xs font-medium text-emerald-300 transition-colors whitespace-nowrap shrink-0"
          >
            <Share2 className="h-3.5 w-3.5" />
            Share WhatsApp
          </a>
        </div>

        <div className="inline-flex items-center rounded-lg border border-slate-800 bg-slate-900/90 p-1">
          <button
            type="button"
            onClick={() => setViewMode('pitch')}
            className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium transition-colors cursor-pointer ${
              viewMode === 'pitch'
                ? 'bg-slate-700 text-white'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <LayoutGrid className="h-3.5 w-3.5" />
            Pitch
          </button>
          <button
            type="button"
            onClick={() => setViewMode('list')}
            className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium transition-colors cursor-pointer ${
              viewMode === 'list'
                ? 'bg-slate-700 text-white'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <List className="h-3.5 w-3.5" />
            List
          </button>
          <button
            type="button"
            onClick={() => setViewMode('history')}
            className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium transition-colors cursor-pointer ${
              viewMode === 'history'
                ? 'bg-slate-700 text-white'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <LineChart className="h-3.5 w-3.5" />
            Rank History
          </button>
        </div>
      </div>

      {statusNotice && (
        <div className="flex items-center justify-between rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-4 py-2.5 text-xs text-emerald-200">
          <span>{statusNotice}</span>
          <button
            type="button"
            onClick={() => setStatusNotice(null)}
            className="text-emerald-300 hover:text-white ml-4 cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* SEASON HISTORY & RANK PROGRESSION VIEW */}
      {viewMode === 'history' ? (
        <HistoryChartView manager={manager} seasonLabel={bootstrap.seasonLabel} />
      ) : viewMode === 'pitch' ? (
        /* ENHANCED STADIUM TACTICAL PITCH VIEW */
        <div className="space-y-4">
          <div
            className="relative overflow-hidden rounded-2xl border border-emerald-500/20 p-4 sm:p-6 shadow-xl shadow-black/30"
            style={{
              backgroundImage:
                'repeating-linear-gradient(180deg, rgba(16, 185, 129, 0.08) 0px, rgba(16, 185, 129, 0.08) 54px, rgba(11, 23, 36, 0.92) 54px, rgba(11, 23, 36, 0.92) 108px), radial-gradient(circle at 50% 0%, rgba(16, 185, 129, 0.16), rgba(9, 18, 30, 0.98) 72%)',
            }}
          >
            {/* Authentic Tactical Pitch Markings */}
            <div className="pointer-events-none absolute inset-4 rounded-xl border border-emerald-400/15" />
            <div className="pointer-events-none absolute left-1/2 top-4 h-16 w-48 -translate-x-1/2 rounded-b-lg border-x border-b border-emerald-400/15" />
            <div className="pointer-events-none absolute left-1/2 bottom-4 h-16 w-48 -translate-x-1/2 rounded-t-lg border-x border-t border-emerald-400/15" />
            <div className="pointer-events-none absolute inset-x-4 top-1/2 h-px bg-emerald-400/15" />
            <div className="pointer-events-none absolute left-1/2 top-1/2 h-28 w-28 -translate-x-1/2 -translate-y-1/2 rounded-full border border-emerald-400/15" />

            <div className="relative space-y-5">
              {(['GKP', 'DEF', 'MID', 'FWD'] as const).map((pos) => (
                <div
                  key={pos}
                  className="flex flex-wrap items-stretch justify-center gap-2.5 sm:gap-3.5"
                >
                  {groupedStarters[pos].map((pick) => {
                    const player = playersById.get(pick.playerId);
                    if (!player) return null;
                    const team = teamsById.get(player.teamId);
                    const kit = getClubKit(team?.shortName);
                    const nextFix = getUpcomingFixturesForTeam(
                      player.teamId,
                      bootstrap.fixtures,
                      teamsById,
                      bootstrap.nextGw,
                      1
                    )[0];
                    const displayedXpts = pick.isCaptain ? player.xPts * 2 : player.xPts;

                    return (
                      <div
                        key={pick.playerId}
                        className={`group flex w-[134px] sm:w-[156px] flex-col justify-between rounded-xl border p-2.5 backdrop-blur-md transition-transform duration-150 hover:-translate-y-0.5 ${
                          pick.isCaptain
                            ? 'border-emerald-400/70 bg-slate-950/95 shadow-md shadow-emerald-950/50'
                            : 'border-slate-700/70 bg-slate-950/85 hover:border-slate-500'
                        }`}
                      >
                        {/* Club Kit Accent Bar */}
                        <div
                          className="h-1 w-full rounded-full mb-2"
                          style={{
                            background: `linear-gradient(90deg, ${kit.primary} 0%, ${kit.primary} 68%, ${kit.trim} 100%)`,
                          }}
                        />

                        <div className="flex items-center justify-between gap-1">
                          <span className="font-mono text-[10px] font-semibold text-slate-300">
                            {team?.shortName ?? 'PL'} · {player.position}
                          </span>
                          <div className="flex items-center gap-1">
                            <TeamNewsBadge player={player} compact />
                            <button
                              type="button"
                              onClick={() => handleSetCaptain(player.id)}
                              title="Click to assign Captain (2x xPts)"
                              className={`rounded px-1.5 py-0.5 font-mono text-[10px] font-bold transition-colors cursor-pointer ${
                                pick.isCaptain
                                  ? 'bg-emerald-500 text-slate-950'
                                  : pick.isViceCaptain
                                  ? 'bg-slate-700 text-slate-200'
                                  : 'bg-slate-800/80 text-slate-500 hover:bg-slate-700 hover:text-slate-200'
                              }`}
                            >
                              {pick.isCaptain ? 'C' : pick.isViceCaptain ? 'VC' : 'C'}
                            </button>
                          </div>
                        </div>

                        <div className="mt-1.5">
                          <p className="truncate font-display text-sm font-bold text-white">
                            {player.webName}
                          </p>
                          <div className="mt-1 flex items-center justify-between text-xs font-mono tabular-nums">
                            <span className="text-slate-400">£{player.price.toFixed(1)}m</span>
                            <span
                              className={
                                pick.isCaptain
                                  ? 'font-bold text-emerald-400'
                                  : 'font-semibold text-sky-400'
                              }
                            >
                              {formatOneDecimal(displayedXpts)} xP
                            </span>
                          </div>
                        </div>

                        <div className="mt-2 flex items-center justify-between border-t border-slate-800/80 pt-1.5">
                          {nextFix ? (
                            <FdrBadge
                              opponentShort={nextFix.opponentShort}
                              isHome={nextFix.isHome}
                              difficulty={nextFix.difficulty}
                              isBlank={nextFix.isBlank}
                            />
                          ) : (
                            <span className="text-[11px] text-slate-500">TBD</span>
                          )}
                          <span className="font-mono text-[10px] text-slate-400 tabular-nums">
                            F {formatOneDecimal(player.form)}
                          </span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              ))}
            </div>
          </div>

          {/* Substitutes Bench */}
          <div className="rounded-xl border border-slate-800/90 bg-[#11192C] p-4">
            <div className="mb-3 flex items-center justify-between">
              <h2 className="font-display text-sm font-semibold text-slate-200">
                Substitutes Bench (Auto-Sub Priority Order)
              </h2>
              <span className="text-xs text-slate-400">
                Click any starter&apos;s C button above to preview Captain xPts
              </span>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              {bench.map((pick, index) => {
                const player = playersById.get(pick.playerId);
                if (!player) return null;
                const team = teamsById.get(player.teamId);
                const kit = getClubKit(team?.shortName);
                const nextFix = getUpcomingFixturesForTeam(
                  player.teamId,
                  bootstrap.fixtures,
                  teamsById,
                  bootstrap.nextGw,
                  1
                )[0];
                return (
                  <div
                    key={pick.playerId}
                    className="rounded-lg border border-slate-800 bg-slate-950/75 p-3"
                  >
                    <div
                      className="h-1 w-10 rounded-full mb-2"
                      style={{ background: kit.primary }}
                    />
                    <div className="flex items-center justify-between text-[11px] text-slate-400 font-mono">
                      <span>{index === 0 ? 'GK Sub' : `Sub #${index}`}</span>
                      <div className="flex items-center gap-1.5">
                        <TeamNewsBadge player={player} compact />
                        <span>{team?.shortName ?? 'PL'}</span>
                      </div>
                    </div>
                    <p className="mt-1 truncate font-display text-sm font-semibold text-slate-100">
                      {player.webName}
                    </p>
                    <div className="mt-1.5 flex items-center justify-between">
                      {nextFix && (
                        <FdrBadge
                          opponentShort={nextFix.opponentShort}
                          isHome={nextFix.isHome}
                          difficulty={nextFix.difficulty}
                          isBlank={nextFix.isBlank}
                        />
                      )}
                      <span className="font-mono text-xs text-sky-400 tabular-nums">
                        {formatOneDecimal(player.xPts)} xP
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      ) : (
        /* LIST VIEW WITH 1-DECIMAL PRECISION & STICKY PLAYER COLUMN */
        <div className="rounded-xl border border-slate-800 bg-[#11192C] overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[680px] text-left text-sm">
              <thead className="border-b border-slate-800 bg-slate-950/60 text-xs text-slate-400">
                <tr>
                  <th className="sticky left-0 z-10 bg-[#0D1424] py-3 pl-4 pr-3 font-medium">Player</th>
                  <th className="px-3 py-3 font-medium">Role</th>
                  <th className="px-3 py-3 font-medium">Next Fixture</th>
                  <th className="px-3 py-3 text-right font-medium">Price</th>
                  <th className="px-3 py-3 text-right font-medium">Form</th>
                  <th className="px-3 py-3 text-right font-medium">epNext</th>
                  <th className="px-3 py-3 text-right font-medium">GW {bootstrap.nextGw} xPts</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70">
                {[...starters, ...bench].map((pick) => {
                  const player = playersById.get(pick.playerId);
                  if (!player) return null;
                  const team = teamsById.get(player.teamId);
                  const nextFix = getUpcomingFixturesForTeam(
                    player.teamId,
                    bootstrap.fixtures,
                    teamsById,
                    bootstrap.nextGw,
                    1
                  )[0];
                  const isBench = pick.position > 11;
                  const displayXpts = pick.isCaptain ? player.xPts * 2 : player.xPts;

                  return (
                    <tr
                      key={pick.playerId}
                      className={`hover:bg-slate-800/40 ${isBench ? 'opacity-75 bg-slate-950/30' : ''}`}
                    >
                      <td className="sticky left-0 z-10 bg-[#11192C] py-2.5 pl-4 pr-3">
                        <div className="flex items-center gap-2">
                          <TeamNewsBadge player={player} compact />
                          <div>
                            <div className="flex items-center gap-1.5">
                              <span className="font-medium text-white">{player.webName}</span>
                              {pick.isCaptain && (
                                <span className="rounded bg-emerald-500 px-1.5 py-0.5 font-mono text-[10px] font-bold text-slate-950">
                                  C
                                </span>
                              )}
                              {pick.isViceCaptain && (
                                <span className="rounded bg-slate-700 px-1.5 py-0.5 font-mono text-[10px] font-bold text-slate-200">
                                  VC
                                </span>
                              )}
                              <SetPieceBadges player={player} />
                            </div>
                            <span className="font-mono text-[11px] text-slate-400">
                              {team?.shortName ?? 'PL'} · {player.position}
                            </span>
                          </div>
                        </div>
                      </td>
                      <td className="px-3 py-2.5 text-xs text-slate-400">
                        {isBench ? `Bench #${pick.position - 11}` : 'Starter'}
                      </td>
                      <td className="px-3 py-2.5">
                        {nextFix && (
                          <FdrBadge
                            opponentShort={nextFix.opponentShort}
                            isHome={nextFix.isHome}
                            difficulty={nextFix.difficulty}
                            isBlank={nextFix.isBlank}
                          />
                        )}
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono text-slate-300 tabular-nums">
                        £{player.price.toFixed(1)}m
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono text-slate-200 tabular-nums">
                        {formatOneDecimal(player.form)}
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono text-slate-200 tabular-nums">
                        {formatOneDecimal(player.epNext)}
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono font-bold text-sky-400 tabular-nums">
                        {formatOneDecimal(displayXpts)}
                        {pick.isCaptain && (
                          <span className="ml-1 text-[11px] text-emerald-400">(2x)</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
};

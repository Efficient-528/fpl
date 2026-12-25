import React, { useMemo, useState } from 'react';
import {
  ArrowRight,
  CalendarRange,
  ChevronDown,
  ChevronUp,
  Lock,
  RotateCcw,
  Search,
  Sparkles,
  X,
} from 'lucide-react';
import type {
  BootstrapPayload,
  FPLPlayer,
  FPLTeam,
  ManagerProfile,
  Position,
} from '../types/fpl.ts';
import {
  computeBgwDgwMatrix,
  formatPointsRange,
  formatSignedWhole,
  formatWhole,
  getUpcomingFixturesForTeam,
} from '../utils/fplEngine.ts';
import { FdrBadge, SetPieceBadges, TeamNewsBadge } from './PlayerBadges.tsx';
import { WildcardBuilderView } from './WildcardBuilderView.tsx';
import { HitCalculatorPanel } from './HitCalculatorPanel.tsx';

interface TransferSimViewProps {
  bootstrap: BootstrapPayload;
  manager: ManagerProfile;
  playersById: Map<number, FPLPlayer>;
  teamsById: Map<number, FPLTeam>;
  isPro: boolean;
  onRequestPro: (featureLabel: string) => void;
}

interface PlannedTransfer {
  outId: number;
  inId: number;
}

type PosFilter = 'ALL' | Position;
type SortKey = 'xPts' | 'priceAsc' | 'priceDesc' | 'form' | 'totalPoints';

const POS_TO_TYPE: Record<Position, 1 | 2 | 3 | 4> = {
  GKP: 1,
  DEF: 2,
  MID: 3,
  FWD: 4,
};

export const TransferSimView: React.FC<TransferSimViewProps> = ({
  bootstrap,
  manager,
  playersById,
  teamsById,
  isPro,
  onRequestPro,
}) => {
  const [simMode, setSimMode] = useState<'transfers' | 'hits' | 'wildcard'>('transfers');
  const [activePlan, setActivePlan] = useState<'A' | 'B'>('A');
  const [planTransfers, setPlanTransfers] = useState<Record<'A' | 'B', PlannedTransfer[]>>({
    A: [],
    B: [],
  });
  const [selectedOutId, setSelectedOutId] = useState<number | null>(null);
  const [pendingInId, setPendingInId] = useState<number | null>(null);
  const [chipPanelOpen, setChipPanelOpen] = useState(false);

  // Full Premier League Player Search & Filter Controls
  const [searchQuery, setSearchQuery] = useState('');
  const [posFilter, setPosFilter] = useState<PosFilter>('ALL');
  const [clubFilter, setClubFilter] = useState<number | 'ALL'>('ALL');
  const [sortBy, setSortBy] = useState<SortKey>('xPts');
  const [inBudgetOnly, setInBudgetOnly] = useState(false);
  const [visibleLimit, setVisibleLimit] = useState(60);

  const transfers = planTransfers[activePlan];

  // Current simulated 15-man squad (preserving slot order, starters 1..11, captain)
  const simPicks = useMemo(() => {
    const picks = manager.picks.map((p) => ({ ...p }));
    for (const tr of transfers) {
      const idx = picks.findIndex((p) => p.playerId === tr.outId);
      if (idx !== -1) {
        picks[idx] = { ...picks[idx], playerId: tr.inId };
      }
    }
    return picks;
  }, [manager.picks, transfers]);

  const simSquadIds = useMemo(() => simPicks.map((p) => p.playerId), [simPicks]);

  const simBank = useMemo(() => {
    let bank = manager.bank;
    for (const tr of transfers) {
      const outP = playersById.get(tr.outId);
      const inP = playersById.get(tr.inId);
      if (outP && inP) {
        bank += outP.price - inP.price;
      }
    }
    return Number(bank.toFixed(1));
  }, [manager.bank, transfers, playersById]);

  const hitsCost = Math.max(0, transfers.length - manager.freeTransfers) * 4;

  // Compute exact baseline vs simulated Starting XI Projected Points for GW {nextGw}
  const { baselineXiXpts, simXiXpts } = useMemo(() => {
    const calcXi = (picks: typeof manager.picks) =>
      picks
        .filter((pk) => pk.position <= 11)
        .reduce((sum, pk) => {
          const p = playersById.get(pk.playerId);
          if (!p) return sum;
          const mult = pk.isCaptain ? 2 : 1;
          return sum + p.xPts * mult;
        }, 0);

    return {
      baselineXiXpts: calcXi(manager.picks),
      simXiXpts: calcXi(simPicks),
    };
  }, [manager.picks, simPicks, playersById]);

  const xPtsDelta = useMemo(() => {
    let delta = 0;
    for (const tr of transfers) {
      const outP = playersById.get(tr.outId);
      const inP = playersById.get(tr.inId);
      if (outP && inP) {
        delta += inP.xPts - outP.xPts;
      }
    }
    return delta;
  }, [transfers, playersById]);

  const netGainAfterHit = xPtsDelta - hitsCost;

  // Club counts in simulated squad (FPL 3-per-club rule helper)
  const clubCounts = useMemo(() => {
    const counts = new Map<number, number>();
    for (const pid of simSquadIds) {
      const p = playersById.get(pid);
      if (!p) continue;
      counts.set(p.teamId, (counts.get(p.teamId) ?? 0) + 1);
    }
    return counts;
  }, [simSquadIds, playersById]);

  // BGW / DGW & Chip Strategy Matrix scanning next 6 Gameweeks
  const matrix = useMemo(
    () =>
      computeBgwDgwMatrix(
        bootstrap.teams,
        bootstrap.fixtures,
        bootstrap.nextGw,
        simSquadIds,
        playersById
      ),
    [bootstrap.teams, bootstrap.fixtures, bootstrap.nextGw, simSquadIds, playersById]
  );

  const selectedOutPlayer = selectedOutId ? playersById.get(selectedOutId) ?? null : null;
  const pendingInPlayer = pendingInId ? playersById.get(pendingInId) ?? null : null;

  // All squad players eligible to be swapped out when user searched & picked a target player FIRST
  const swapOutOptionsForPendingIn = useMemo(() => {
    if (!pendingInPlayer) return [];
    return simSquadIds
      .map((id) => playersById.get(id))
      .filter((p): p is FPLPlayer => Boolean(p) && p !== undefined && p.elementType === pendingInPlayer.elementType);
  }, [pendingInPlayer, simSquadIds, playersById]);

  const maxBudgetForOut = selectedOutPlayer
    ? Number((simBank + selectedOutPlayer.price).toFixed(1))
    : null;

  // Full searchable Premier League database (all ~686 players across all positions)
  const allFilteredPlayers = useMemo(() => {
    const ownedSet = new Set(simSquadIds);
    const q = searchQuery.trim().toLowerCase();

    return bootstrap.players
      .filter((p) => {
        if (ownedSet.has(p.id)) return false;

        // Position filter
        if (posFilter !== 'ALL' && p.elementType !== POS_TO_TYPE[posFilter]) {
          return false;
        }

        // Club filter
        if (clubFilter !== 'ALL' && p.teamId !== clubFilter) {
          return false;
        }

        // Optional budget filter (only applies when a squad player is selected to sell)
        if (inBudgetOnly && maxBudgetForOut !== null && p.price > maxBudgetForOut + 0.001) {
          return false;
        }

        // Search by player webName, fullName, club name, or club shortName
        if (q) {
          const team = teamsById.get(p.teamId);
          const haystack = `${p.webName} ${p.fullName} ${team?.name ?? ''} ${team?.shortName ?? ''} ${p.position}`.toLowerCase();
          if (!haystack.includes(q)) return false;
        }

        return true;
      })
      .sort((a, b) => {
        if (sortBy === 'xPts') return b.xPts - a.xPts || b.totalPoints - a.totalPoints;
        if (sortBy === 'priceAsc') return a.price - b.price || b.xPts - a.xPts;
        if (sortBy === 'priceDesc') return b.price - a.price || b.xPts - a.xPts;
        if (sortBy === 'form') return b.form - a.form || b.xPts - a.xPts;
        return b.totalPoints - a.totalPoints || b.xPts - a.xPts;
      });
  }, [
    bootstrap.players,
    simSquadIds,
    posFilter,
    clubFilter,
    inBudgetOnly,
    maxBudgetForOut,
    searchQuery,
    teamsById,
    sortBy,
  ]);

  const displayedPlayers = useMemo(
    () => (searchQuery.trim() ? allFilteredPlayers.slice(0, 120) : allFilteredPlayers.slice(0, visibleLimit)),
    [allFilteredPlayers, searchQuery, visibleLimit]
  );

  const sortedTeams = useMemo(
    () => [...bootstrap.teams].sort((a, b) => a.name.localeCompare(b.name)),
    [bootstrap.teams]
  );

  const handleSelectSquadOut = (player: FPLPlayer) => {
    if (selectedOutId === player.id) {
      setSelectedOutId(null);
      setPosFilter('ALL');
      setInBudgetOnly(false);
    } else {
      setSelectedOutId(player.id);
      setPendingInId(null);
      setPosFilter(player.position);
      setVisibleLimit(60);
    }
  };

  const handleConfirmTransfer = (outId: number, inId: number) => {
    setPlanTransfers((prev) => ({
      ...prev,
      [activePlan]: [...prev[activePlan], { outId, inId }],
    }));
    setSelectedOutId(null);
    setPendingInId(null);
    setPosFilter('ALL');
    setSearchQuery('');
  };

  const handleRemoveTransfer = (index: number) => {
    setPlanTransfers((prev) => ({
      ...prev,
      [activePlan]: prev[activePlan].filter((_, idx) => idx !== index),
    }));
  };

  const handleResetPlan = () => {
    setPlanTransfers((prev) => ({ ...prev, [activePlan]: [] }));
    setSelectedOutId(null);
    setPendingInId(null);
    setPosFilter('ALL');
    setSearchQuery('');
  };

  const handleAutoSolve = () => {
    if (!isPro) {
      onRequestPro('AI Multi-GW Transfer Solver');
      return;
    }
    const candidatesOut = simSquadIds
      .map((id) => playersById.get(id))
      .filter((p): p is FPLPlayer => Boolean(p))
      .sort((a, b) => {
        const aFlag = a.status !== 'a' ? -5 : 0;
        const bFlag = b.status !== 'a' ? -5 : 0;
        return a.xPts + aFlag - (b.xPts + bFlag);
      });

    const outPlayer = candidatesOut[0];
    if (!outPlayer) return;
    const budget = simBank + outPlayer.price;
    const ownedSet = new Set(simSquadIds);
    const bestIn = bootstrap.players
      .filter(
        (p) =>
          p.elementType === outPlayer.elementType &&
          !ownedSet.has(p.id) &&
          p.status === 'a' &&
          p.price <= budget + 0.001
      )
      .sort((a, b) => b.xPts - a.xPts)[0];

    if (bestIn && bestIn.xPts > outPlayer.xPts) {
      handleConfirmTransfer(outPlayer.id, bestIn.id);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header + Mode Switcher */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="font-display text-xl sm:text-2xl font-bold text-white">
            Transfer Simulator &amp; Chip Planner
          </h1>
          <p className="text-sm text-slate-400">
            Search all {bootstrap.players.length} Premier League players across every position and see exact GW {bootstrap.nextGw} projected points
          </p>
        </div>

        <div className="grid grid-cols-3 sm:inline-flex items-center gap-1 sm:gap-0 rounded-xl sm:rounded-lg border border-slate-800 bg-slate-950/90 p-1 w-full sm:w-auto">
          <button
            type="button"
            onClick={() => setSimMode('transfers')}
            className={`min-h-[40px] sm:min-h-0 rounded-lg sm:rounded-md px-2 sm:px-3 py-1.5 text-xs font-bold sm:font-medium transition-colors whitespace-nowrap cursor-pointer ${
              simMode === 'transfers'
                ? 'bg-emerald-500/20 sm:bg-slate-700 text-emerald-300 sm:text-white border border-emerald-500/35 sm:border-transparent sm:font-semibold'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <span className="sm:hidden">Transfers</span>
            <span className="hidden sm:inline">Plan A / B Transfers</span>
          </button>
          <button
            type="button"
            onClick={() => setSimMode('hits')}
            className={`min-h-[40px] sm:min-h-0 rounded-lg sm:rounded-md px-2 sm:px-3 py-1.5 text-xs font-bold sm:font-medium transition-colors whitespace-nowrap cursor-pointer ${
              simMode === 'hits'
                ? 'bg-emerald-500/20 sm:bg-slate-700 text-emerald-300 sm:text-white border border-emerald-500/35 sm:border-transparent sm:font-semibold'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <span className="sm:hidden">Hits (-4)</span>
            <span className="hidden sm:inline">Hit Calculator (-4)</span>
          </button>
          <button
            type="button"
            onClick={() => setSimMode('wildcard')}
            className={`min-h-[40px] sm:min-h-0 rounded-lg sm:rounded-md px-2 sm:px-3 py-1.5 text-xs font-bold sm:font-medium transition-colors whitespace-nowrap cursor-pointer ${
              simMode === 'wildcard'
                ? 'bg-emerald-500/20 sm:bg-slate-700 text-emerald-300 sm:text-white border border-emerald-500/35 sm:border-transparent sm:font-semibold'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <span className="sm:hidden">Wildcard</span>
            <span className="hidden sm:inline">Wildcard / Free Hit Builder</span>
          </button>
        </div>
      </div>

      {simMode === 'wildcard' ? (
        <WildcardBuilderView
          bootstrap={bootstrap}
          manager={manager}
          playersById={playersById}
          teamsById={teamsById}
          isPro={isPro}
          onRequestPro={onRequestPro}
        />
      ) : simMode === 'hits' ? (
        <HitCalculatorPanel
          bootstrap={bootstrap}
          manager={manager}
          playersById={playersById}
          teamsById={teamsById}
          isPro={isPro}
          onRequestPro={onRequestPro}
        />
      ) : (
        <>
          {/* Active Plan A / B Toggle */}
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setActivePlan('A');
                setSelectedOutId(null);
                setPendingInId(null);
              }}
              className={`rounded-lg px-3.5 py-2 text-xs transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                activePlan === 'A'
                  ? 'bg-sky-500 hover:bg-sky-400 text-slate-950 font-semibold'
                  : 'bg-slate-800/80 hover:bg-slate-700 text-slate-200 border border-slate-700 font-medium'
              }`}
            >
              Edit Plan A ({planTransfers.A.length})
            </button>
            <button
              type="button"
              onClick={() => {
                setActivePlan('B');
                setSelectedOutId(null);
                setPendingInId(null);
              }}
              className={`rounded-lg px-3.5 py-2 text-xs transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                activePlan === 'B'
                  ? 'bg-sky-500 hover:bg-sky-400 text-slate-950 font-semibold'
                  : 'bg-slate-800/80 hover:bg-slate-700 text-slate-200 border border-slate-700 font-medium'
              }`}
            >
              Edit Plan B ({planTransfers.B.length})
            </button>
            <button
              type="button"
              onClick={handleResetPlan}
              className="inline-flex items-center gap-1.5 rounded-lg bg-slate-800/80 hover:bg-slate-700 border border-slate-700 px-3 py-2 text-xs font-medium text-slate-200 transition-colors cursor-pointer"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Reset
            </button>
          </div>

          {/* Budget & GW Projected Points KPI Row */}
          <section className="grid grid-cols-2 md:grid-cols-4 gap-3 sm:gap-4">
            <div className="rounded-xl border border-slate-800 bg-[#11192C] p-4">
              <p className="text-xs text-slate-400">GW {bootstrap.nextGw} Projected XI</p>
              <div className="mt-1 flex items-baseline gap-2 font-mono tabular-nums">
                <span className="text-xl font-bold text-white">
                  {formatPointsRange(simXiXpts, 'team')}
                </span>
                {transfers.length > 0 && (
                  <span
                    className={`text-xs font-semibold ${
                      simXiXpts - baselineXiXpts >= 0 ? 'text-emerald-400' : 'text-rose-400'
                    }`}
                  >
                    {formatSignedWhole(simXiXpts - baselineXiXpts)}
                  </span>
                )}
              </div>
              <p className="mt-0.5 text-[11px] font-mono text-slate-500 tabular-nums">
                Before: {formatPointsRange(baselineXiXpts, 'team')} xPts
              </p>
            </div>

            <div className="rounded-xl border border-slate-800 bg-[#11192C] p-4">
              <p className="text-xs text-slate-400">Remaining Bank</p>
              <p
                className={`mt-1 font-mono text-xl font-bold tabular-nums ${
                  simBank < 0 ? 'text-rose-400' : 'text-white'
                }`}
              >
                £{simBank.toFixed(1)}m
              </p>
              <p className="mt-0.5 text-[11px] text-slate-500">
                {simBank < 0 ? 'Over budget — downgrade a slot' : `${manager.freeTransfers} Free Transfer${manager.freeTransfers === 1 ? '' : 's'}`}
              </p>
            </div>

            <div className="rounded-xl border border-slate-800 bg-[#11192C] p-4">
              <p className="text-xs text-slate-400">GW {bootstrap.nextGw} Transfer Gain</p>
              <p
                className={`mt-1 font-mono text-xl font-bold tabular-nums ${
                  xPtsDelta >= 0 ? 'text-emerald-400' : 'text-rose-400'
                }`}
              >
                {formatSignedWhole(xPtsDelta)} xPts
              </p>
              <p className="mt-0.5 text-[11px] font-mono text-slate-500 tabular-nums">
                {transfers.length} move{transfers.length === 1 ? '' : 's'} {hitsCost > 0 ? `(-${hitsCost} hit)` : '(Free)'}
              </p>
            </div>

            <div className="rounded-xl border border-slate-800 bg-[#11192C] p-4">
              <p className="text-xs text-slate-400">Net GW {bootstrap.nextGw} After Hit</p>
              <p
                className={`mt-1 font-mono text-xl font-bold tabular-nums ${
                  netGainAfterHit >= 0 ? 'text-sky-400' : 'text-rose-400'
                }`}
              >
                {formatSignedWhole(netGainAfterHit)} pts
              </p>
              <p className="mt-0.5 text-[11px] text-slate-500">
                Direct GW {bootstrap.nextGw} impact
              </p>
            </div>
          </section>

          {/* Staged Transfers Strip (when at least 1 transfer is queued) */}
          {transfers.length > 0 && (
            <section className="rounded-xl border border-emerald-500/30 bg-emerald-500/5 p-3.5 space-y-2.5">
              <div className="flex items-center justify-between">
                <h2 className="font-display text-xs font-bold text-emerald-300 uppercase tracking-wider">
                  Staged Plan {activePlan} Moves ({transfers.length})
                </h2>
                <span className="font-mono text-xs text-slate-300 tabular-nums">
                  GW {bootstrap.nextGw} Total: {formatSignedWhole(xPtsDelta)} xPts
                </span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {transfers.map((tr, idx) => {
                  const outP = playersById.get(tr.outId);
                  const inP = playersById.get(tr.inId);
                  if (!outP || !inP) return null;
                  const delta = inP.xPts - outP.xPts;
                  return (
                    <div
                      key={`${tr.outId}-${tr.inId}-${idx}`}
                      className="flex items-center justify-between gap-2 rounded-lg border border-slate-800 bg-slate-950/80 px-3 py-2 text-xs"
                    >
                      <div className="flex items-center gap-1.5 min-w-0 font-medium">
                        <span className="text-rose-300 truncate">
                          {outP.webName} ({formatPointsRange(outP.xPts)})
                        </span>
                        <ArrowRight className="h-3.5 w-3.5 text-slate-500 shrink-0" />
                        <span className="text-emerald-300 truncate">
                          {inP.webName} ({formatPointsRange(inP.xPts)})
                        </span>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <span
                          className={`font-mono font-semibold tabular-nums ${
                            delta >= 0 ? 'text-emerald-400' : 'text-rose-400'
                          }`}
                        >
                          {formatSignedWhole(delta)}
                        </span>
                        <button
                          type="button"
                          onClick={() => handleRemoveTransfer(idx)}
                          aria-label={`Undo transfer ${outP.webName} to ${inP.webName}`}
                          className="rounded p-0.5 text-slate-400 hover:bg-slate-800 hover:text-white cursor-pointer"
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          )}

          {/* Interactive 2-Column Transfer Builder: Left = Your Squad, Right = Full PL Player Search */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
            {/* Left 5 cols: Current Squad — Click player to sell */}
            <section className="lg:col-span-5 rounded-xl border border-slate-800 bg-[#11192C] p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h2 className="font-display text-sm font-semibold text-white">
                    Plan {activePlan} Squad (15 Players)
                  </h2>
                  <p className="text-[11px] text-slate-400">
                    Click any player to replace, or search any PL player on the right
                  </p>
                </div>
                <button
                  type="button"
                  onClick={handleAutoSolve}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-slate-800/80 hover:bg-slate-700 border border-slate-700 px-2.5 py-1.5 text-xs font-medium text-slate-200 transition-colors shrink-0 cursor-pointer"
                >
                  {!isPro && <Lock className="h-3 w-3 text-indigo-300" />}
                  <Sparkles className="h-3.5 w-3.5 text-emerald-400" />
                  Auto-Solve
                </button>
              </div>

              <div className="divide-y divide-slate-800/70 rounded-lg border border-slate-800 bg-slate-950/50">
                {simPicks.map((pick) => {
                  const p = playersById.get(pick.playerId);
                  if (!p) return null;
                  const team = teamsById.get(p.teamId);
                  const nextFix = getUpcomingFixturesForTeam(
                    p.teamId,
                    bootstrap.fixtures,
                    teamsById,
                    bootstrap.nextGw,
                    1
                  )[0];
                  const isSelected = selectedOutId === p.id;
                  const isBench = pick.position > 11;

                  return (
                    <button
                      key={`${pick.position}-${p.id}`}
                      type="button"
                      onClick={() => handleSelectSquadOut(p)}
                      className={`flex w-full items-center justify-between px-3 py-2 text-left transition-colors cursor-pointer ${
                        isSelected
                          ? 'bg-sky-500/18 text-white ring-1 ring-inset ring-sky-400/45'
                          : 'hover:bg-slate-800/40 text-slate-200'
                      }`}
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <TeamNewsBadge player={p} compact />
                        <span className="font-mono text-[10px] text-slate-400 w-8 shrink-0">
                          {p.position}
                        </span>
                        <span className="text-xs font-medium truncate">
                          {p.webName}
                          {pick.isCaptain ? ' (C)' : isBench ? ' · Sub' : ''}
                        </span>
                        <span className="font-mono text-[10px] text-slate-500 shrink-0">
                          {team?.shortName}
                        </span>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        {nextFix && (
                          <FdrBadge
                            opponentShort={nextFix.opponentShort}
                            isHome={nextFix.isHome}
                            difficulty={nextFix.difficulty}
                            isBlank={nextFix.isBlank}
                          />
                        )}
                        <span className="font-mono text-[11px] text-slate-300 tabular-nums w-12 text-right">
                          £{p.price.toFixed(1)}m
                        </span>
                        <span className="font-mono text-xs font-semibold text-sky-400 tabular-nums w-12 text-right">
                          {formatPointsRange(p.xPts)}
                        </span>
                      </div>
                    </button>
                  );
                })}
              </div>
            </section>

            {/* Right 7 cols: Full Searchable Premier League Player Pool (All Positions & All Players) */}
            <section className="lg:col-span-7 rounded-xl border border-slate-800 bg-[#11192C] p-4 space-y-3.5">
              {/* Context Banner */}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="font-display text-sm font-semibold text-white">
                    {selectedOutPlayer
                      ? `Replace ${selectedOutPlayer.webName} (${selectedOutPlayer.position} · ${formatPointsRange(selectedOutPlayer.xPts)} xPts)`
                      : `All Premier League Players — GW ${bootstrap.nextGw} Projected Points`}
                  </h2>
                  <p className="text-xs text-slate-400 font-mono tabular-nums">
                    {selectedOutPlayer
                      ? `Available budget: £${(simBank + selectedOutPlayer.price).toFixed(1)}m · Showing ${allFilteredPlayers.length} players`
                      : `Search or filter all ${allFilteredPlayers.length} unowned players across GKP, DEF, MID & FWD`}
                  </p>
                </div>
                {selectedOutPlayer && (
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedOutId(null);
                      setPosFilter('ALL');
                      setInBudgetOnly(false);
                    }}
                    className="rounded-lg border border-slate-700 bg-slate-900 hover:bg-slate-800 px-2.5 py-1 text-xs text-slate-300 hover:text-white cursor-pointer"
                  >
                    Clear Selection
                  </button>
                )}
              </div>

              {/* Search Input + Club & Sort Row */}
              <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
                <div className="sm:col-span-6 relative">
                  <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-slate-400" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => {
                      setSearchQuery(e.target.value);
                      setVisibleLimit(60);
                    }}
                    placeholder="Search any player or club (e.g. Salah, Isak, ARS)..."
                    className="w-full min-h-[44px] sm:min-h-0 rounded-xl sm:rounded-lg border border-slate-700 bg-slate-950 pl-9 sm:pl-8 pr-9 py-2.5 sm:py-2 text-base sm:text-xs text-white placeholder:text-slate-500 focus:border-emerald-400 focus:outline-none"
                  />
                  {searchQuery && (
                    <button
                      type="button"
                      onClick={() => setSearchQuery('')}
                      aria-label="Clear search"
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 flex h-7 w-7 items-center justify-center rounded-lg text-slate-400 hover:text-white cursor-pointer"
                    >
                      <X className="h-4 w-4 sm:h-3.5 sm:w-3.5" />
                    </button>
                  )}
                </div>

                <div className="sm:col-span-3">
                  <select
                    aria-label="Filter by club"
                    value={clubFilter}
                    onChange={(e) => {
                      const val = e.target.value;
                      setClubFilter(val === 'ALL' ? 'ALL' : Number(val));
                      setVisibleLimit(60);
                    }}
                    className="w-full min-h-[42px] sm:min-h-0 rounded-xl sm:rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-2 text-xs text-slate-200 focus:border-emerald-400 focus:outline-none"
                  >
                    <option value="ALL">All 20 Clubs</option>
                    {sortedTeams.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.name} ({t.shortName})
                      </option>
                    ))}
                  </select>
                </div>

                <div className="sm:col-span-3">
                  <select
                    aria-label="Sort players"
                    value={sortBy}
                    onChange={(e) => setSortBy(e.target.value as SortKey)}
                    className="w-full min-h-[42px] sm:min-h-0 rounded-xl sm:rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-2 text-xs text-slate-200 focus:border-emerald-400 focus:outline-none"
                  >
                    <option value="xPts">Sort: GW {bootstrap.nextGw} xPts</option>
                    <option value="priceDesc">Price: High → Low</option>
                    <option value="priceAsc">Price: Low → High</option>
                    <option value="form">Form (Recent)</option>
                    <option value="totalPoints">Total Season Pts</option>
                  </select>
                </div>
              </div>

              {/* Position Filter Buttons + Budget Toggle */}
              <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center justify-between gap-2">
                <div className="grid grid-cols-5 sm:inline-flex items-center gap-1 sm:gap-0 rounded-xl sm:rounded-lg border border-slate-800 bg-slate-950 p-1">
                  {(['ALL', 'GKP', 'DEF', 'MID', 'FWD'] as const).map((pos) => (
                    <button
                      key={pos}
                      type="button"
                      onClick={() => {
                        setPosFilter(pos);
                        setVisibleLimit(60);
                      }}
                      className={`min-h-[38px] sm:min-h-0 rounded-lg sm:rounded-md px-2 sm:px-2.5 py-1.5 sm:py-1 text-[11px] font-mono font-bold transition-colors cursor-pointer ${
                        posFilter === pos
                          ? 'bg-emerald-400 sm:bg-emerald-500 text-slate-950'
                          : 'text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      {pos === 'ALL' ? 'All' : pos}
                    </button>
                  ))}
                </div>

                {selectedOutPlayer && (
                  <label className="inline-flex items-center gap-1.5 text-xs text-slate-300 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={inBudgetOnly}
                      onChange={(e) => setInBudgetOnly(e.target.checked)}
                      className="rounded border-slate-700 bg-slate-950 accent-emerald-400 cursor-pointer"
                    />
                    In budget only (≤ £{(simBank + selectedOutPlayer.price).toFixed(1)}m)
                  </label>
                )}
              </div>

              {/* Inline Swap-Out Chooser when user picks a Buy target BEFORE picking who to sell */}
              {pendingInPlayer && !selectedOutPlayer && (
                <div className="rounded-xl border border-emerald-500/45 bg-emerald-500/10 p-3.5 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-xs font-semibold text-white">
                      Bring in{' '}
                      <span className="text-emerald-300">
                        {pendingInPlayer.webName} (£{pendingInPlayer.price.toFixed(1)}m ·{' '}
                        {formatPointsRange(pendingInPlayer.xPts)} GW {bootstrap.nextGw} xPts)
                      </span>{' '}
                      — choose which {pendingInPlayer.position} to transfer out:
                    </p>
                    <button
                      type="button"
                      onClick={() => setPendingInId(null)}
                      className="rounded p-1 text-slate-300 hover:text-white cursor-pointer"
                      aria-label="Cancel player swap"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {swapOutOptionsForPendingIn.map((outCand) => {
                      const remaining = Number((simBank + outCand.price - pendingInPlayer.price).toFixed(1));
                      const gain = pendingInPlayer.xPts - outCand.xPts;
                      return (
                        <button
                          key={outCand.id}
                          type="button"
                          onClick={() => handleConfirmTransfer(outCand.id, pendingInPlayer.id)}
                          className="flex items-center justify-between rounded-lg border border-slate-700 bg-slate-950/90 hover:border-emerald-400 px-3 py-2 text-left text-xs transition-colors cursor-pointer"
                        >
                          <div className="min-w-0">
                            <p className="font-semibold text-white truncate">
                              Sell {outCand.webName} (£{outCand.price.toFixed(1)}m)
                            </p>
                            <p className="font-mono text-[11px] text-slate-400 tabular-nums">
                              {formatPointsRange(outCand.xPts)} → {formatPointsRange(pendingInPlayer.xPts)} xPts · Bank:{' '}
                              <span className={remaining < 0 ? 'text-rose-400' : 'text-slate-300'}>
                                £{remaining.toFixed(1)}m
                              </span>
                            </p>
                          </div>
                          <span
                            className={`font-mono text-xs font-bold tabular-nums shrink-0 ml-2 ${
                              gain >= 0 ? 'text-emerald-400' : 'text-rose-400'
                            }`}
                          >
                            {formatSignedWhole(gain)}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Full Scrollable Searchable Player List */}
              <div className="divide-y divide-slate-800/70 rounded-lg border border-slate-800 bg-slate-950/50 max-h-[470px] overflow-y-auto">
                {displayedPlayers.length === 0 ? (
                  <div className="p-6 text-center text-xs text-slate-400">
                    No players match your search/filters. Try clearing the search or unchecking "In budget only".
                  </div>
                ) : (
                  displayedPlayers.map((cand) => {
                    const team = teamsById.get(cand.teamId);
                    const nextFix = getUpcomingFixturesForTeam(
                      cand.teamId,
                      bootstrap.fixtures,
                      teamsById,
                      bootstrap.nextGw,
                      1
                    )[0];

                    const matchesSelectedPos =
                      !selectedOutPlayer || cand.elementType === selectedOutPlayer.elementType;
                    const diffXpts = selectedOutPlayer
                      ? cand.xPts - selectedOutPlayer.xPts
                      : null;
                    const budgetLeft = selectedOutPlayer
                      ? Number((simBank + selectedOutPlayer.price - cand.price).toFixed(1))
                      : null;
                    const clubCountAfter =
                      (clubCounts.get(cand.teamId) ?? 0) +
                      (selectedOutPlayer && selectedOutPlayer.teamId === cand.teamId ? 0 : 1);
                    const exceedsClubLimit = selectedOutPlayer && clubCountAfter > 3;

                    return (
                      <div
                        key={cand.id}
                        className="flex items-center justify-between gap-2 px-3 py-2.5 hover:bg-slate-800/40"
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <TeamNewsBadge player={cand} compact />
                          <span className="font-mono text-[10px] font-semibold text-slate-400 w-7 shrink-0">
                            {cand.position}
                          </span>
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5">
                              <span className="text-xs sm:text-sm font-medium text-white truncate">
                                {cand.webName}
                              </span>
                              <SetPieceBadges player={cand} />
                            </div>
                            <span className="font-mono text-[11px] text-slate-400 tabular-nums">
                              {team?.shortName} · £{cand.price.toFixed(1)}m · Form {formatWhole(cand.form)}
                              {budgetLeft !== null && budgetLeft < 0 && (
                                <span className="text-rose-400"> · +£{Math.abs(budgetLeft).toFixed(1)}m needed</span>
                              )}
                              {exceedsClubLimit && (
                                <span className="text-amber-300"> · 3/club max</span>
                              )}
                            </span>
                          </div>
                        </div>

                        <div className="flex items-center gap-2 shrink-0">
                          {nextFix && (
                            <FdrBadge
                              opponentShort={nextFix.opponentShort}
                              isHome={nextFix.isHome}
                              difficulty={nextFix.difficulty}
                              isBlank={nextFix.isBlank}
                            />
                          )}

                          {/* Projected Points for GW {nextGw} */}
                          <div className="text-right font-mono tabular-nums min-w-[60px]">
                            <div className="text-xs font-bold text-sky-400">
                              {formatPointsRange(cand.xPts)} xP
                            </div>
                            {diffXpts !== null && matchesSelectedPos && (
                              <div
                                className={`text-[10px] font-semibold ${
                                  diffXpts >= 0 ? 'text-emerald-400' : 'text-rose-400'
                                }`}
                              >
                                {formatSignedWhole(diffXpts)}
                              </div>
                            )}
                          </div>

                          <button
                            type="button"
                            onClick={() => {
                              if (selectedOutPlayer && matchesSelectedPos) {
                                handleConfirmTransfer(selectedOutPlayer.id, cand.id);
                              } else {
                                setSelectedOutId(null);
                                setPendingInId(cand.id);
                              }
                            }}
                            className="rounded-md bg-slate-800 hover:bg-emerald-500 hover:text-slate-950 border border-slate-700 px-2.5 py-1.5 text-[11px] font-semibold text-slate-200 transition-colors whitespace-nowrap cursor-pointer"
                          >
                            {selectedOutPlayer && matchesSelectedPos ? 'Bring In' : 'Transfer In'}
                          </button>
                        </div>
                      </div>
                    );
                  })
                )}

                {!searchQuery.trim() && allFilteredPlayers.length > visibleLimit && (
                  <div className="p-3 flex items-center justify-center gap-2 bg-slate-950/80">
                    <button
                      type="button"
                      onClick={() => setVisibleLimit((v) => v + 100)}
                      className="rounded-lg border border-slate-700 bg-slate-900 hover:bg-slate-800 px-3.5 py-1.5 text-xs font-medium text-slate-200 cursor-pointer"
                    >
                      Show More ({allFilteredPlayers.length - visibleLimit} remaining)
                    </button>
                    <button
                      type="button"
                      onClick={() => setVisibleLimit(allFilteredPlayers.length)}
                      className="rounded-lg border border-emerald-500/35 bg-emerald-500/10 hover:bg-emerald-500/20 px-3.5 py-1.5 text-xs font-semibold text-emerald-300 cursor-pointer"
                    >
                      Load All {allFilteredPlayers.length}
                    </button>
                  </div>
                )}
              </div>
            </section>
          </div>

          {/* Collapsible BGW / DGW & Chip Strategy Matrix */}
          <section className="rounded-xl border border-slate-800 bg-[#11192C] overflow-hidden">
            <button
              type="button"
              onClick={() => setChipPanelOpen((v) => !v)}
              className="flex w-full flex-col sm:flex-row sm:items-center justify-between gap-3 px-4 py-3.5 text-left hover:bg-slate-800/30 transition-colors cursor-pointer"
            >
              <div className="flex items-center gap-2.5">
                <CalendarRange className="h-4.5 w-4.5 text-emerald-400 shrink-0" />
                <div>
                  <h2 className="font-display text-sm font-semibold text-white">
                    BGW / DGW &amp; Chip Planner (Next 6 Gameweeks)
                  </h2>
                  <p className="text-xs text-slate-400">
                    Scans fixture counts per club and scores your simulated 15-man squad exposure
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2.5 self-start sm:self-center">
                <span className="inline-flex items-center gap-1.5 rounded-md border border-emerald-500/40 bg-emerald-500/15 px-2.5 py-1 text-xs font-semibold text-emerald-300 whitespace-nowrap">
                  <Sparkles className="h-3.5 w-3.5" />
                  {matrix.recommendation.pillLabel}
                </span>
                {chipPanelOpen ? (
                  <ChevronUp className="h-4 w-4 text-slate-400 shrink-0" />
                ) : (
                  <ChevronDown className="h-4 w-4 text-slate-400 shrink-0" />
                )}
              </div>
            </button>

            {chipPanelOpen && (
              <div className="border-t border-slate-800 p-4 space-y-4">
                <div className="rounded-lg border border-slate-800 bg-slate-950/70 p-3.5 flex flex-col md:flex-row md:items-center md:justify-between gap-3">
                  <div className="text-xs text-slate-300 leading-relaxed">
                    <span className="font-semibold text-emerald-300">{matrix.recommendation.chip}: </span>
                    {matrix.recommendation.rationale}
                  </div>
                  <div className="flex items-center gap-3 text-[11px] font-mono shrink-0">
                    <span className="inline-flex items-center gap-1 text-rose-300">
                      <span className="h-2.5 w-2.5 rounded-sm bg-rose-500/40 border border-rose-500/60" />
                      BGW (0)
                    </span>
                    <span className="inline-flex items-center gap-1 text-emerald-300">
                      <span className="h-2.5 w-2.5 rounded-sm bg-emerald-500/40 border border-emerald-500/60" />
                      DGW (2)
                    </span>
                  </div>
                </div>

                <div className="grid grid-cols-3 sm:grid-cols-6 gap-2">
                  {matrix.gwSummary.map((s) => (
                    <div
                      key={s.gw}
                      className={`rounded-lg border p-2.5 text-center font-mono tabular-nums ${
                        s.squadDoubles >= 4
                          ? 'border-emerald-500/40 bg-emerald-500/10'
                          : s.squadBlanks >= 3
                          ? 'border-rose-500/40 bg-rose-500/10'
                          : 'border-slate-800 bg-slate-950/60'
                      }`}
                    >
                      <div className="text-xs font-bold text-white">GW {s.gw}</div>
                      <div className="mt-1 text-[11px]">
                        {s.squadDoubles > 0 ? (
                          <span className="font-semibold text-emerald-300">{s.squadDoubles} DGW</span>
                        ) : s.squadBlanks > 0 ? (
                          <span className="font-semibold text-rose-300">{s.squadBlanks} BGW</span>
                        ) : (
                          <span className="text-slate-500">Standard</span>
                        )}
                      </div>
                    </div>
                  ))}
                </div>

                <div className="overflow-x-auto rounded-lg border border-slate-800">
                  <table className="w-full min-w-[680px] text-left text-xs">
                    <thead className="border-b border-slate-800 bg-slate-950/80 text-slate-400">
                      <tr>
                        <th className="sticky left-0 z-10 bg-[#0B1221] py-2.5 pl-3 pr-2 font-medium">
                          Club (Your Players)
                        </th>
                        {matrix.gws.map((gw) => (
                          <th key={gw} className="px-2 py-2.5 text-center font-mono font-semibold">
                            GW {gw}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-800/70">
                      {matrix.rows.slice(0, 12).map((row) => (
                        <tr key={row.team.id} className="hover:bg-slate-800/30">
                          <td className="sticky left-0 z-10 bg-[#11192C] py-2 pl-3 pr-2 font-mono">
                            <span className="font-semibold text-white">{row.team.shortName}</span>
                            {row.squadPlayersCount > 0 && (
                              <span className="ml-1.5 text-[10px] text-sky-400">
                                ({row.squadPlayersCount})
                              </span>
                            )}
                          </td>
                          {row.cells.map((cell) => {
                            if (cell.count === 0) {
                              return (
                                <td key={cell.gw} className="px-1.5 py-1.5 text-center">
                                  <span className="inline-block w-full rounded border border-rose-500/40 bg-rose-500/20 px-1.5 py-1 font-mono text-[11px] font-bold text-rose-300">
                                    BGW
                                  </span>
                                </td>
                              );
                            }
                            if (cell.count >= 2) {
                              return (
                                <td key={cell.gw} className="px-1.5 py-1.5 text-center">
                                  <span className="inline-block w-full rounded border border-emerald-500/40 bg-emerald-500/20 px-1.5 py-1 font-mono text-[10px] font-bold text-emerald-200">
                                    DGW · {cell.opponents.map((o) => o.shortName).join('+')}
                                  </span>
                                </td>
                              );
                            }
                            const opp = cell.opponents[0];
                            return (
                              <td key={cell.gw} className="px-1.5 py-1.5 text-center font-mono text-slate-300">
                                {opp.shortName} {opp.isHome ? '(H)' : '(A)'}
                              </td>
                            );
                          })}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </section>
        </>
      )}
    </div>
  );
};

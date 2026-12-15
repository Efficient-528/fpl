import React, { useMemo, useState } from 'react';
import {
  ArrowRight,
  CalendarRange,
  ChevronDown,
  ChevronUp,
  Lock,
  RotateCcw,
  Sparkles,
} from 'lucide-react';
import type {
  BootstrapPayload,
  FPLPlayer,
  FPLTeam,
  ManagerProfile,
} from '../types/fpl.ts';
import {
  computeBgwDgwMatrix,
  formatOneDecimal,
  getUpcomingFixturesForTeam,
} from '../utils/fplEngine.ts';
import { FdrBadge, SetPieceBadges, TeamNewsBadge } from './PlayerBadges.tsx';
import { WildcardBuilderView } from './WildcardBuilderView.tsx';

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

export const TransferSimView: React.FC<TransferSimViewProps> = ({
  bootstrap,
  manager,
  playersById,
  teamsById,
  isPro,
  onRequestPro,
}) => {
  const [simMode, setSimMode] = useState<'transfers' | 'wildcard'>('transfers');
  const [activePlan, setActivePlan] = useState<'A' | 'B'>('A');
  const [planTransfers, setPlanTransfers] = useState<Record<'A' | 'B', PlannedTransfer[]>>({
    A: [],
    B: [],
  });
  const [selectedOutId, setSelectedOutId] = useState<number | null>(null);
  const [chipPanelOpen, setChipPanelOpen] = useState(true);

  const transfers = planTransfers[activePlan];

  // Current simulated 15-man squad for the active plan
  const simSquadIds = useMemo(() => {
    const ids = manager.picks.map((p) => p.playerId);
    for (const tr of transfers) {
      const idx = ids.indexOf(tr.outId);
      if (idx !== -1) ids[idx] = tr.inId;
    }
    return ids;
  }, [manager.picks, transfers]);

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

  const replacementCandidates = useMemo(() => {
    if (!selectedOutPlayer) return [];
    const maxBudget = Number((simBank + selectedOutPlayer.price).toFixed(1));
    const ownedSet = new Set(simSquadIds);

    return bootstrap.players
      .filter(
        (p) =>
          p.elementType === selectedOutPlayer.elementType &&
          !ownedSet.has(p.id) &&
          p.price <= maxBudget
      )
      .sort((a, b) => b.xPts - a.xPts)
      .slice(0, 12);
  }, [selectedOutPlayer, simBank, simSquadIds, bootstrap.players]);

  const handleConfirmTransfer = (inPlayerId: number) => {
    if (!selectedOutId) return;
    setPlanTransfers((prev) => ({
      ...prev,
      [activePlan]: [...prev[activePlan], { outId: selectedOutId, inId: inPlayerId }],
    }));
    setSelectedOutId(null);
  };

  const handleResetPlan = () => {
    setPlanTransfers((prev) => ({ ...prev, [activePlan]: [] }));
    setSelectedOutId(null);
  };

  const handleAutoSolve = () => {
    if (!isPro) {
      onRequestPro('AI Multi-GW Transfer Solver');
      return;
    }
    // Find lowest-xPts or injured/doubtful starter and recommend best in-budget upgrade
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
          p.price <= budget
      )
      .sort((a, b) => b.xPts - a.xPts)[0];

    if (bestIn && bestIn.xPts > outPlayer.xPts) {
      setPlanTransfers((prev) => ({
        ...prev,
        [activePlan]: [...prev[activePlan], { outId: outPlayer.id, inId: bestIn.id }],
      }));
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
            Draft Plan A/B transfers, build 15-man Wildcard &amp; Free Hit drafts, and map BGW/DGW windows
          </p>
        </div>

        <div className="inline-flex items-center rounded-lg border border-slate-800 bg-slate-950/90 p-1 self-start">
          <button
            type="button"
            onClick={() => setSimMode('transfers')}
            className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
              simMode === 'transfers'
                ? 'bg-slate-700 text-white font-semibold'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            Plan A / B Transfers
          </button>
          <button
            type="button"
            onClick={() => setSimMode('wildcard')}
            className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
              simMode === 'wildcard'
                ? 'bg-slate-700 text-white font-semibold'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            Wildcard / Free Hit Builder
          </button>
        </div>
      </div>

      {simMode === 'wildcard' ? (
        <WildcardBuilderView
          bootstrap={bootstrap}
          manager={manager}
          playersById={playersById}
          teamsById={teamsById}
        />
      ) : (
        <>
          {/* Single primary cyan CTA reserved for active Plan A / Plan B toggle */}
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setActivePlan('A');
                setSelectedOutId(null);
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
                Scans fixture counts per club and scores your current 15-man squad exposure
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
            {/* AI Chip Rationale Strip */}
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

            {/* 6-GW Squad Exposure Summary Row */}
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

            {/* Club x 6-GW Matrix Table */}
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

      {/* Budget & Projection KPI Row */}
      <section className="grid grid-cols-2 md:grid-cols-4 gap-3 sm:gap-4">
        <div className="rounded-xl border border-slate-800 bg-[#11192C] p-4">
          <p className="text-xs text-slate-400">Remaining Bank</p>
          <p className="mt-1 font-mono text-xl font-bold text-white tabular-nums">
            £{simBank.toFixed(1)}m
          </p>
        </div>
        <div className="rounded-xl border border-slate-800 bg-[#11192C] p-4">
          <p className="text-xs text-slate-400">Transfers &amp; Hit Cost</p>
          <p className="mt-1 font-mono text-xl font-bold text-white tabular-nums">
            {transfers.length} <span className="text-sm text-rose-400">{hitsCost > 0 ? `(-${hitsCost} pts)` : '(Free)'}</span>
          </p>
        </div>
        <div className="rounded-xl border border-slate-800 bg-[#11192C] p-4">
          <p className="text-xs text-slate-400">GW {bootstrap.nextGw} xPts Gain</p>
          <p className={`mt-1 font-mono text-xl font-bold tabular-nums ${xPtsDelta >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
            {xPtsDelta >= 0 ? '+' : ''}{formatOneDecimal(xPtsDelta)}
          </p>
        </div>
        <div className="rounded-xl border border-slate-800 bg-[#11192C] p-4">
          <p className="text-xs text-slate-400">Net Gain After Hit</p>
          <p className={`mt-1 font-mono text-xl font-bold tabular-nums ${netGainAfterHit >= 0 ? 'text-sky-400' : 'text-rose-400'}`}>
            {netGainAfterHit >= 0 ? '+' : ''}{formatOneDecimal(netGainAfterHit)}
          </p>
        </div>
      </section>

      {/* Interactive Transfer Builder */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Left: Current Squad — Click player to sell */}
        <section className="rounded-xl border border-slate-800 bg-[#11192C] p-4 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-sm font-semibold text-white">
              Plan {activePlan} Squad — Select Player to Transfer Out
            </h2>
            <button
              type="button"
              onClick={handleAutoSolve}
              className="inline-flex items-center gap-1.5 rounded-lg bg-slate-800/80 hover:bg-slate-700 border border-slate-700 px-2.5 py-1.5 text-xs font-medium text-slate-200 transition-colors cursor-pointer"
            >
              {!isPro && <Lock className="h-3 w-3 text-indigo-300" />}
              <Sparkles className="h-3.5 w-3.5 text-emerald-400" />
              Auto-Solve
            </button>
          </div>

          <div className="divide-y divide-slate-800/70 rounded-lg border border-slate-800 bg-slate-950/50">
            {simSquadIds.map((pid) => {
              const p = playersById.get(pid);
              if (!p) return null;
              const team = teamsById.get(p.teamId);
              const nextFix = getUpcomingFixturesForTeam(
                p.teamId,
                bootstrap.fixtures,
                teamsById,
                bootstrap.nextGw,
                1
              )[0];
              const isSelected = selectedOutId === pid;
              return (
                <button
                  key={pid}
                  type="button"
                  onClick={() => setSelectedOutId(isSelected ? null : pid)}
                  className={`flex w-full items-center justify-between px-3 py-2.5 text-left transition-colors cursor-pointer ${
                    isSelected
                      ? 'bg-sky-500/15 text-white'
                      : 'hover:bg-slate-800/40 text-slate-200'
                  }`}
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <TeamNewsBadge player={p} compact />
                    <span className="font-mono text-[11px] text-slate-400 w-9">{p.position}</span>
                    <span className="font-medium truncate">{p.webName}</span>
                    <span className="font-mono text-[11px] text-slate-400">{team?.shortName}</span>
                  </div>
                  <div className="flex items-center gap-2.5 shrink-0">
                    {nextFix && (
                      <FdrBadge
                        opponentShort={nextFix.opponentShort}
                        isHome={nextFix.isHome}
                        difficulty={nextFix.difficulty}
                        isBlank={nextFix.isBlank}
                      />
                    )}
                    <span className="font-mono text-xs text-slate-300 tabular-nums w-12 text-right">
                      £{p.price.toFixed(1)}m
                    </span>
                    <span className="font-mono text-xs font-semibold text-sky-400 tabular-nums w-10 text-right">
                      {formatOneDecimal(p.xPts)}
                    </span>
                  </div>
                </button>
              );
            })}
          </div>
        </section>

        {/* Right: Replacement Picker + Staged Moves */}
        <section className="rounded-xl border border-slate-800 bg-[#11192C] p-4 space-y-4">
          {selectedOutPlayer ? (
            <>
              <div className="flex items-center justify-between">
                <div>
                  <h2 className="font-display text-sm font-semibold text-white">
                    Replace {selectedOutPlayer.webName} ({selectedOutPlayer.position})
                  </h2>
                  <p className="text-xs text-slate-400 font-mono">
                    Max budget: £{(simBank + selectedOutPlayer.price).toFixed(1)}m
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedOutId(null)}
                  className="text-xs text-slate-400 hover:text-white cursor-pointer"
                >
                  Cancel
                </button>
              </div>

              <div className="divide-y divide-slate-800/70 rounded-lg border border-slate-800 bg-slate-950/50 max-h-[420px] overflow-y-auto">
                {replacementCandidates.map((cand) => {
                  const team = teamsById.get(cand.teamId);
                  const diffXpts = cand.xPts - selectedOutPlayer.xPts;
                  const nextFix = getUpcomingFixturesForTeam(
                    cand.teamId,
                    bootstrap.fixtures,
                    teamsById,
                    bootstrap.nextGw,
                    1
                  )[0];

                  return (
                    <div
                      key={cand.id}
                      className="flex items-center justify-between px-3 py-2.5 hover:bg-slate-800/40"
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <TeamNewsBadge player={cand} compact />
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <span className="font-medium text-white truncate">{cand.webName}</span>
                            <SetPieceBadges player={cand} />
                          </div>
                          <span className="font-mono text-[11px] text-slate-400">
                            {team?.shortName} · £{cand.price.toFixed(1)}m · {formatOneDecimal(cand.xPts)} xPts
                          </span>
                        </div>
                      </div>
                      <div className="flex items-center gap-2.5 shrink-0">
                        {nextFix && (
                          <FdrBadge
                            opponentShort={nextFix.opponentShort}
                            isHome={nextFix.isHome}
                            difficulty={nextFix.difficulty}
                            isBlank={nextFix.isBlank}
                          />
                        )}
                        <span
                          className={`font-mono text-xs font-semibold tabular-nums ${
                            diffXpts >= 0 ? 'text-emerald-400' : 'text-rose-400'
                          }`}
                        >
                          {diffXpts >= 0 ? '+' : ''}
                          {formatOneDecimal(diffXpts)}
                        </span>
                        <button
                          type="button"
                          onClick={() => handleConfirmTransfer(cand.id)}
                          className="rounded-md bg-slate-800 hover:bg-emerald-500 hover:text-slate-950 border border-slate-700 px-2.5 py-1 text-xs font-semibold text-slate-200 transition-colors cursor-pointer"
                        >
                          Bring In
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </>
          ) : (
            <div className="space-y-4">
              <h2 className="font-display text-sm font-semibold text-white">
                Staged Transfers — Plan {activePlan}
              </h2>
              {transfers.length === 0 ? (
                <div className="rounded-lg border border-dashed border-slate-700 bg-slate-950/40 p-6 text-center">
                  <p className="text-sm font-medium text-slate-200">
                    Click any player on the left to simulate a transfer
                  </p>
                  <p className="mt-1 text-xs text-slate-400">
                    Compare Plan A vs Plan B projected xPts, budget impact, and BGW/DGW coverage before confirming in FPL.
                  </p>
                </div>
              ) : (
                <div className="space-y-2.5">
                  {transfers.map((tr, idx) => {
                    const outP = playersById.get(tr.outId);
                    const inP = playersById.get(tr.inId);
                    if (!outP || !inP) return null;
                    const delta = inP.xPts - outP.xPts;
                    return (
                      <div
                        key={`${tr.outId}-${tr.inId}-${idx}`}
                        className="flex items-center justify-between rounded-lg border border-slate-800 bg-slate-950/70 px-3.5 py-2.5 text-sm"
                      >
                        <div className="flex items-center gap-2 font-medium">
                          <span className="text-rose-300">{outP.webName}</span>
                          <ArrowRight className="h-3.5 w-3.5 text-slate-500" />
                          <span className="text-emerald-300">{inP.webName}</span>
                        </div>
                        <span
                          className={`font-mono text-xs font-semibold tabular-nums ${
                            delta >= 0 ? 'text-emerald-400' : 'text-rose-400'
                          }`}
                        >
                          {delta >= 0 ? '+' : ''}
                          {formatOneDecimal(delta)} xPts
                        </span>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </section>
      </div>
        </>
      )}
    </div>
  );
};

import React, { useMemo, useState } from 'react';
import { ArrowRight, Calculator, Lock, Search, X } from 'lucide-react';
import type { BootstrapPayload, FPLPlayer, FPLTeam, ManagerProfile } from '../types/fpl.ts';
import { computeHitPayback, formatPointsRange, formatSignedWhole } from '../utils/fplEngine.ts';

interface HitCalculatorPanelProps {
  bootstrap: BootstrapPayload;
  manager: ManagerProfile;
  playersById: Map<number, FPLPlayer>;
  teamsById: Map<number, FPLTeam>;
  isPro: boolean;
  onRequestPro: (featureLabel: string) => void;
}

export const HitCalculatorPanel: React.FC<HitCalculatorPanelProps> = ({
  bootstrap,
  manager,
  playersById,
  teamsById,
  isPro,
  onRequestPro,
}) => {
  const squadPlayers = useMemo(() => {
    return manager.picks
      .map((pk) => playersById.get(pk.playerId))
      .filter((p): p is FPLPlayer => Boolean(p))
      .sort((a, b) => {
        const aFlag = a.status !== 'a' ? -10 : 0;
        const bFlag = b.status !== 'a' ? -10 : 0;
        return a.xPts + aFlag - (b.xPts + bFlag);
      });
  }, [manager.picks, playersById]);

  const [outId, setOutId] = useState<number>(squadPlayers[0]?.id ?? 0);
  const [hitCost, setHitCost] = useState<4 | 8>(4);
  const [buySearch, setBuySearch] = useState('');
  const [allowOverBudget, setAllowOverBudget] = useState(false);

  const outPlayer = playersById.get(outId) ?? squadPlayers[0] ?? null;

  // All eligible players across the entire Premier League (no 30-player cap!)
  const replacementOptions = useMemo(() => {
    if (!outPlayer) return [];
    const ownedSet = new Set(manager.picks.map((pk) => pk.playerId));
    const maxBudget = outPlayer.price + manager.bank;
    const q = buySearch.trim().toLowerCase();

    return bootstrap.players
      .filter((p) => {
        if (p.elementType !== outPlayer.elementType) return false;
        if (ownedSet.has(p.id)) return false;
        if (!allowOverBudget && p.price > maxBudget + 0.01) return false;
        if (q) {
          const team = teamsById.get(p.teamId);
          const hay = `${p.webName} ${p.fullName} ${team?.name ?? ''} ${team?.shortName ?? ''}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      })
      .sort((a, b) => b.xPts - a.xPts);
  }, [outPlayer, manager.picks, manager.bank, bootstrap.players, allowOverBudget, buySearch, teamsById]);

  const [inId, setInId] = useState<number>(0);

  const effectiveInPlayer = useMemo(() => {
    const found = replacementOptions.find((p) => p.id === inId);
    if (found) return found;
    // If user typed a search and hasn't clicked yet, preview the top search match
    return replacementOptions[0] ?? null;
  }, [replacementOptions, inId]);

  const result = useMemo(() => {
    if (!outPlayer || !effectiveInPlayer) return null;
    return computeHitPayback({
      outPlayer,
      inPlayer: effectiveInPlayer,
      hitCost,
      fixtures: bootstrap.fixtures,
      teamsById,
      nextGw: bootstrap.nextGw,
    });
  }, [outPlayer, effectiveInPlayer, hitCost, bootstrap.fixtures, teamsById, bootstrap.nextGw]);

  const verdictTone =
    result?.verdict === 'Worth the Hit'
      ? 'text-emerald-400'
      : result?.verdict === 'Borderline — Wait for FT'
      ? 'text-amber-300'
      : 'text-rose-400';

  return (
    <div className="space-y-5">
      {/* Controls & Instant Verdict */}
      <section className="rounded-xl border border-slate-800/90 bg-[#11192C] p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-base font-bold text-white flex items-center gap-2">
              <Calculator className="h-4 w-4 text-sky-400 shrink-0" />
              Worth Taking a -{hitCost} Hit? Payback Calculator
            </h2>
            <p className="text-xs text-slate-400">
              Search any Premier League player and see the exact Gameweek your transfer pays back a -{hitCost} hit
            </p>
          </div>

          <div className="inline-flex items-center rounded-lg border border-slate-800 bg-slate-950/90 p-1 self-start">
            <button
              type="button"
              onClick={() => setHitCost(4)}
              className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                hitCost === 4
                  ? 'bg-sky-500 text-slate-950 font-semibold'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              -4 Hit (1 extra)
            </button>
            <button
              type="button"
              onClick={() => setHitCost(8)}
              className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                hitCost === 8
                  ? 'bg-sky-500 text-slate-950 font-semibold'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              -8 Hit (2 extra)
            </button>
          </div>
        </div>

        {/* Sell -> Searchable Full-Database Buy Picker */}
        {outPlayer && (
          <div className="grid grid-cols-1 md:grid-cols-[1fr_auto_1fr] items-start gap-3">
            <div className="space-y-1.5">
              <label htmlFor="hit-out-select" className="text-xs font-medium text-rose-400">
                Sell from Your Squad
              </label>
              <select
                id="hit-out-select"
                value={outPlayer.id}
                onChange={(e) => {
                  setOutId(Number(e.target.value));
                  setInId(0);
                  setBuySearch('');
                }}
                className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white focus:border-sky-500 focus:outline-none"
              >
                {squadPlayers.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.webName} ({teamsById.get(p.teamId)?.shortName} · {p.position}) · £{p.price.toFixed(1)}m · {formatPointsRange(p.xPts)} xP
                    {p.status !== 'a' ? ' [FLAGGED]' : ''}
                  </option>
                ))}
              </select>
            </div>

            <div className="hidden md:flex justify-center pt-7">
              <ArrowRight className="h-4 w-4 text-slate-500" />
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <label htmlFor="hit-in-search" className="text-xs font-medium text-emerald-400">
                  Buy Any {outPlayer.position} ({replacementOptions.length} players)
                </label>
                <label className="inline-flex items-center gap-1 text-[11px] text-slate-400 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={allowOverBudget}
                    onChange={(e) => setAllowOverBudget(e.target.checked)}
                    className="accent-emerald-400 cursor-pointer"
                  />
                  Show over £{(outPlayer.price + manager.bank).toFixed(1)}m
                </label>
              </div>

              <div className="relative">
                <Search className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-slate-400" />
                <input
                  id="hit-in-search"
                  type="text"
                  value={buySearch}
                  onChange={(e) => setBuySearch(e.target.value)}
                  placeholder={`Search all ${outPlayer.position}s by name or club...`}
                  className="w-full rounded-lg border border-slate-700 bg-slate-950 pl-8 pr-8 py-2 text-xs text-white placeholder:text-slate-500 focus:border-emerald-400 focus:outline-none"
                />
                {buySearch && (
                  <button
                    type="button"
                    onClick={() => setBuySearch('')}
                    aria-label="Clear replacement search"
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white cursor-pointer"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>

              <select
                aria-label="Select replacement player"
                value={effectiveInPlayer?.id ?? ''}
                onChange={(e) => setInId(Number(e.target.value))}
                className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white focus:border-emerald-500 focus:outline-none"
              >
                {replacementOptions.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.webName} ({teamsById.get(p.teamId)?.shortName}) · £{p.price.toFixed(1)}m · GW {bootstrap.nextGw}: {formatPointsRange(p.xPts)} xP
                    {p.status !== 'a' ? ' [FLAG]' : ''}
                  </option>
                ))}
              </select>
            </div>
          </div>
        )}

        {!result || !outPlayer || !effectiveInPlayer ? (
          <div className="rounded-lg border border-slate-800 bg-slate-950/60 p-4 text-xs text-slate-400">
            No matching player found. Clear your search or toggle "Show over budget" to browse all players in this position.
          </div>
        ) : (
          <>
            {/* 3-Metric Verdict Strip */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 border-t border-slate-800/80 pt-4">
              <div>
                <p className="text-xs text-slate-400">Verdict</p>
                <p className={`mt-0.5 font-display text-lg font-bold ${verdictTone}`}>
                  {result.verdict}
                </p>
              </div>
              <div>
                <p className="text-xs text-slate-400">Break-Even Point</p>
                <p className="mt-0.5 font-mono text-lg font-bold text-white tabular-nums">
                  {result.breakEvenGw
                    ? `GW ${result.breakEvenGw} (${result.breakEvenWeeks} GW${result.breakEvenWeeks === 1 ? '' : 's'})`
                    : 'Not in 5 GWs'}
                </p>
              </div>
              <div>
                <p className="text-xs text-slate-400">5-GW Net Profit (After -{hitCost})</p>
                <p
                  className={`mt-0.5 font-mono text-lg font-bold tabular-nums ${
                    result.net5GwProfit >= 0 ? 'text-emerald-400' : 'text-rose-400'
                  }`}
                >
                  {formatSignedWhole(result.net5GwProfit)} pts
                </p>
              </div>
            </div>

            <p className="text-xs text-slate-300 border-t border-slate-800/80 pt-3">
              {result.reason}
            </p>
          </>
        )}
      </section>

      {/* GW-by-GW Payback Breakdown Table */}
      {result && outPlayer && effectiveInPlayer && (
        <section className="rounded-xl border border-slate-800/90 bg-[#11192C] overflow-hidden">
          <div className="flex items-center justify-between border-b border-slate-800 px-5 py-3.5">
            <h3 className="font-display text-sm font-bold text-white">
              Gameweek-by-Gameweek Hit Payback Curve
            </h3>
            <span className="font-mono text-xs text-slate-400 tabular-nums">
              Starting deficit: -{hitCost} pts
            </span>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full min-w-[540px] text-left text-xs">
              <thead className="border-b border-slate-800 bg-slate-950/60 text-slate-400">
                <tr>
                  <th className="py-2.5 pl-5 pr-3 font-medium">Gameweek</th>
                  <th className="px-3 py-2.5 font-medium">{outPlayer.webName} (Out)</th>
                  <th className="px-3 py-2.5 font-medium">{effectiveInPlayer.webName} (In)</th>
                  <th className="px-3 py-2.5 text-right font-medium">Weekly Gain</th>
                  <th className="py-2.5 pl-3 pr-5 text-right font-medium">Cumulative After -{hitCost}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70 font-mono tabular-nums">
                {result.weeks.map((row, idx) => {
                  const locked = !isPro && idx >= 2;
                  return (
                    <tr
                      key={row.gw}
                      className={locked ? 'blur-sm select-none pointer-events-none opacity-65' : 'hover:bg-slate-800/30'}
                    >
                      <td className="py-2.5 pl-5 pr-3 font-semibold text-white">GW {row.gw}</td>
                      <td className="px-3 py-2.5 text-slate-300">
                        {row.outFixture} · {formatPointsRange(row.outXpts)} xP
                      </td>
                      <td className="px-3 py-2.5 text-emerald-300">
                        {row.inFixture} · {formatPointsRange(row.inXpts)} xP
                      </td>
                      <td
                        className={`px-3 py-2.5 text-right font-semibold ${
                          row.weekDelta >= 0 ? 'text-emerald-400' : 'text-rose-400'
                        }`}
                      >
                        {formatSignedWhole(row.weekDelta)}
                      </td>
                      <td
                        className={`py-2.5 pl-3 pr-5 text-right font-bold ${
                          row.cumulativeNetAfterHit >= 0 ? 'text-emerald-400' : 'text-rose-400'
                        }`}
                      >
                        {formatSignedWhole(row.cumulativeNetAfterHit)} pts
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {!isPro && (
            <div className="border-t border-slate-800 px-5 py-3 flex items-center justify-between gap-2 text-xs">
              <span className="text-slate-400">
                Unlock full 5-Gameweek hit payback horizon &amp; multi-hit comparison
              </span>
              <button
                type="button"
                onClick={() => onRequestPro('5-Gameweek Hit Payback Calculator')}
                className="inline-flex items-center gap-1 rounded-md border border-indigo-400/40 bg-indigo-600/90 hover:bg-indigo-500 px-3 py-1.5 text-xs font-semibold text-white whitespace-nowrap cursor-pointer"
              >
                <Lock className="h-3.5 w-3.5" />
                Unlock Pro
              </button>
            </div>
          )}
        </section>
      )}
    </div>
  );
};

import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowUpDown,
  Bookmark,
  Crosshair,
  GitCompare,
  Search,
  TrendingDown,
  TrendingUp,
  X,
} from 'lucide-react';
import type { BootstrapPayload, FPLPlayer, FPLTeam, Position } from '../types/fpl.ts';
import { formatOneDecimal, getUpcomingFixturesForTeam } from '../utils/fplEngine.ts';
import { FdrBadge, SetPieceBadges, TeamNewsBadge } from './PlayerBadges.tsx';

interface ScoutPricesViewProps {
  bootstrap: BootstrapPayload;
  teamsById: Map<number, FPLTeam>;
  ownedPlayerIds: Set<number>;
  userBank: number;
}

type SortKey =
  | 'xPts'
  | 'epNext'
  | 'form'
  | 'price'
  | 'totalPoints'
  | 'selectedByPercent'
  | 'priceChangeProbability';

const WATCHLIST_KEY = 'fpl_oracle_price_watchlist_v1';
const DEFAULT_WATCHLIST_IDS = [303, 209, 202]; // Saka (+96%), Muñoz (+94%), Alexander-Arnold (-82%)

export const ScoutPricesView: React.FC<ScoutPricesViewProps> = ({
  bootstrap,
  teamsById,
  ownedPlayerIds,
  userBank,
}) => {
  const [search, setSearch] = useState('');
  const [posFilter, setPosFilter] = useState<'ALL' | Position>('ALL');
  const [maxPrice, setMaxPrice] = useState<number>(15.5);
  const [setPieceOnly, setSetPieceOnly] = useState(false);
  const [watchlistOnly, setWatchlistOnly] = useState(false);
  const [sortKey, setSortKey] = useState<SortKey>('xPts');
  const [sortDesc, setSortDesc] = useState(true);
  const [compareIds, setCompareIds] = useState<number[]>([]);

  const [watchlistIds, setWatchlistIds] = useState<number[]>(() => {
    try {
      const saved = localStorage.getItem(WATCHLIST_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) return parsed.map(Number);
      }
    } catch {
      // ignore
    }
    return DEFAULT_WATCHLIST_IDS;
  });

  useEffect(() => {
    try {
      localStorage.setItem(WATCHLIST_KEY, JSON.stringify(watchlistIds));
    } catch {
      // ignore
    }
  }, [watchlistIds]);

  const toggleWatchlist = (playerId: number) => {
    setWatchlistIds((prev) =>
      prev.includes(playerId) ? prev.filter((id) => id !== playerId) : [...prev, playerId]
    );
  };

  const handleSort = (key: SortKey) => {
    if (sortKey === key) {
      setSortDesc((prev) => !prev);
    } else {
      setSortKey(key);
      setSortDesc(true);
    }
  };

  const toggleCompare = (playerId: number) => {
    setCompareIds((prev) => {
      if (prev.includes(playerId)) return prev.filter((id) => id !== playerId);
      if (prev.length >= 2) return [prev[1], playerId];
      return [...prev, playerId];
    });
  };

  const watchedPlayers = useMemo(
    () =>
      watchlistIds
        .map((id) => bootstrap.players.find((p) => p.id === id))
        .filter((p): p is FPLPlayer => Boolean(p))
        .sort((a, b) => Math.abs(b.priceChangeProbability) - Math.abs(a.priceChangeProbability)),
    [watchlistIds, bootstrap.players]
  );

  const filteredPlayers = useMemo(() => {
    const q = search.trim().toLowerCase();
    const watchSet = new Set(watchlistIds);
    return bootstrap.players
      .filter((p) => {
        if (posFilter !== 'ALL' && p.position !== posFilter) return false;
        if (p.price > maxPrice) return false;
        if (watchlistOnly && !watchSet.has(p.id)) return false;
        if (setPieceOnly) {
          const isTaker =
            p.penaltiesOrder === 1 || p.directFreekicksOrder === 1 || p.cornersOrder === 1;
          if (!isTaker) return false;
        }
        if (q) {
          const team = teamsById.get(p.teamId);
          const matchName =
            p.webName.toLowerCase().includes(q) || p.fullName.toLowerCase().includes(q);
          const matchTeam =
            team?.shortName.toLowerCase().includes(q) || team?.name.toLowerCase().includes(q);
          if (!matchName && !matchTeam) return false;
        }
        return true;
      })
      .sort((a, b) => {
        const va = Number(a[sortKey] ?? 0);
        const vb = Number(b[sortKey] ?? 0);
        return sortDesc ? vb - va : va - vb;
      });
  }, [
    bootstrap.players,
    posFilter,
    maxPrice,
    setPieceOnly,
    watchlistOnly,
    watchlistIds,
    search,
    teamsById,
    sortKey,
    sortDesc,
  ]);

  const comparePlayers = useMemo(
    () =>
      compareIds
        .map((id) => bootstrap.players.find((p) => p.id === id))
        .filter((p): p is FPLPlayer => Boolean(p)),
    [compareIds, bootstrap.players]
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="font-display text-xl sm:text-2xl font-bold text-white">
            Scout &amp; Price Change Watchlist
          </h1>
          <p className="text-sm text-slate-400">
            GW {bootstrap.nextGw} xPts, set-piece duties (PK1/FK1/CK1), pinned price alerts, and 5-GW FDR ticker
          </p>
        </div>
        <div className="flex items-center gap-2 text-xs text-slate-400">
          <span>FDR Key:</span>
          <span className="rounded bg-emerald-500/20 text-emerald-300 border border-emerald-500/30 px-1.5 py-0.5 font-semibold">
            1–2
          </span>
          <span className="rounded bg-slate-700/60 text-slate-200 border border-slate-600/40 px-1.5 py-0.5 font-semibold">
            3
          </span>
          <span className="rounded bg-rose-500/20 text-rose-300 border border-rose-500/30 px-1.5 py-0.5 font-semibold">
            4
          </span>
          <span className="rounded bg-red-900/50 text-red-200 border border-red-500/50 px-1.5 py-0.5 font-semibold">
            5
          </span>
        </div>
      </div>

      {/* Price Change Watchlist Radar */}
      {watchedPlayers.length > 0 && (
        <section className="rounded-xl border border-slate-800 bg-[#11192C] p-4 space-y-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Bookmark className="h-4 w-4 text-amber-400 fill-amber-400" />
              <h2 className="font-display text-sm font-semibold text-white">
                Price Change Watchlist ({watchedPlayers.length} pinned)
              </h2>
            </div>
            <span className="text-xs font-mono text-slate-400">
              Your Bank: £{userBank.toFixed(1)}m
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {watchedPlayers.map((p) => {
              const team = teamsById.get(p.teamId);
              const prob = p.priceChangeProbability;
              const risingTonight = prob >= 80;
              const fallingTonight = prob <= -75;
              const projectedPrice = risingTonight
                ? Number((p.price + 0.1).toFixed(1))
                : fallingTonight
                ? Number((p.price - 0.1).toFixed(1))
                : p.price;
              const isOwned = ownedPlayerIds.has(p.id);
              const progressPct = Math.min(100, Math.abs(prob));

              return (
                <div
                  key={p.id}
                  className="rounded-lg border border-slate-800 bg-slate-950/75 p-3 space-y-2"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <TeamNewsBadge player={p} compact />
                      <span className="font-semibold text-xs text-white truncate">
                        {p.webName}
                      </span>
                      <span className="font-mono text-[11px] text-slate-400">
                        {team?.shortName}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => toggleWatchlist(p.id)}
                      aria-label={`Unpin ${p.webName}`}
                      className="text-slate-500 hover:text-white cursor-pointer"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>

                  <div className="flex items-center justify-between font-mono text-xs tabular-nums">
                    <span className="text-slate-300">
                      £{p.price.toFixed(1)}m
                      {projectedPrice !== p.price && (
                        <span
                          className={
                            risingTonight ? 'text-emerald-400 font-bold' : 'text-rose-400 font-bold'
                          }
                        >
                          {' '}
                          → £{projectedPrice.toFixed(1)}m
                        </span>
                      )}
                    </span>
                    <span
                      className={`font-semibold ${
                        prob >= 50
                          ? 'text-emerald-400'
                          : prob <= -40
                          ? 'text-rose-400'
                          : 'text-slate-400'
                      }`}
                    >
                      {prob >= 0 ? `+${prob}%` : `${prob}%`}
                    </span>
                  </div>

                  {/* Velocity Progress Bar */}
                  <div className="h-1.5 w-full rounded-full bg-slate-800 overflow-hidden">
                    <div
                      className={`h-full rounded-full ${
                        prob >= 0 ? 'bg-emerald-400' : 'bg-rose-400'
                      }`}
                      style={{ width: `${progressPct}%` }}
                    />
                  </div>

                  <div className="flex items-center justify-between text-[11px]">
                    {risingTonight && !isOwned ? (
                      <span className="inline-flex items-center gap-1 text-amber-300">
                        <AlertTriangle className="h-3 w-3" />
                        Buy before 01:30 GMT rise
                      </span>
                    ) : fallingTonight && isOwned ? (
                      <span className="inline-flex items-center gap-1 text-rose-300">
                        <AlertTriangle className="h-3 w-3" />
                        Owned — likely -£0.1m drop
                      </span>
                    ) : (
                      <span className="text-slate-500">
                        {isOwned ? 'In your squad' : 'Watching target'}
                      </span>
                    )}
                    <span className="font-mono text-sky-400">{formatOneDecimal(p.xPts)} xP</span>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Filters Toolbar */}
      <section className="rounded-xl border border-slate-800 bg-[#11192C] p-4 space-y-3">
        <div className="flex flex-col lg:flex-row gap-3 lg:items-center lg:justify-between">
          <div className="relative flex-1 max-w-sm">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search player or club (e.g. Salah, ARS, NEW)..."
              className="w-full rounded-lg border border-slate-700 bg-slate-950/90 py-2 pl-9 pr-3 text-sm text-slate-100 placeholder:text-slate-500 focus:border-sky-400 focus:outline-none"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex items-center rounded-lg border border-slate-800 bg-slate-950/80 p-1">
              {(['ALL', 'GKP', 'DEF', 'MID', 'FWD'] as const).map((pos) => (
                <button
                  key={pos}
                  type="button"
                  onClick={() => setPosFilter(pos)}
                  className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors cursor-pointer ${
                    posFilter === pos
                      ? 'bg-slate-700 text-white'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {pos}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={() => setSetPieceOnly((v) => !v)}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                setPieceOnly
                  ? 'border-emerald-500/50 bg-emerald-500/15 text-emerald-300'
                  : 'border-slate-700 bg-slate-800/80 text-slate-200 hover:bg-slate-700'
              }`}
            >
              <Crosshair className="h-3.5 w-3.5" />
              Set-Piece Takers
            </button>

            <button
              type="button"
              onClick={() => setWatchlistOnly((v) => !v)}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                watchlistOnly
                  ? 'border-amber-500/50 bg-amber-500/15 text-amber-300'
                  : 'border-slate-700 bg-slate-800/80 text-slate-200 hover:bg-slate-700'
              }`}
            >
              <Bookmark className="h-3.5 w-3.5" />
              Watchlist ({watchlistIds.length})
            </button>

            <label className="inline-flex items-center gap-2 rounded-lg border border-slate-800 bg-slate-950/80 px-3 py-1.5 text-xs text-slate-300">
              <span>Max £{maxPrice.toFixed(1)}m</span>
              <input
                type="range"
                min={4.0}
                max={15.5}
                step={0.5}
                value={maxPrice}
                onChange={(e) => setMaxPrice(Number(e.target.value))}
                className="w-20 accent-sky-400"
              />
            </label>
          </div>
        </div>
      </section>

      {/* Side-by-side Player Compare Drawer */}
      {comparePlayers.length > 0 && (
        <section className="rounded-xl border border-sky-500/30 bg-[#11192C] p-4">
          <div className="flex items-center justify-between mb-3">
            <div className="flex items-center gap-2 text-sm font-semibold text-white">
              <GitCompare className="h-4 w-4 text-sky-400" />
              Head-to-Head Player Comparison ({comparePlayers.length}/2)
            </div>
            <button
              type="button"
              onClick={() => setCompareIds([])}
              className="inline-flex items-center gap-1 text-xs text-slate-400 hover:text-white cursor-pointer"
            >
              <X className="h-3.5 w-3.5" /> Clear
            </button>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {comparePlayers.map((p) => {
              const team = teamsById.get(p.teamId);
              const next5 = getUpcomingFixturesForTeam(
                p.teamId,
                bootstrap.fixtures,
                teamsById,
                bootstrap.nextGw,
                5
              );
              return (
                <div key={p.id} className="rounded-lg border border-slate-800 bg-slate-950/75 p-3.5">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <TeamNewsBadge player={p} />
                      <span className="font-display font-bold text-white">{p.webName}</span>
                      <span className="font-mono text-xs text-slate-400">
                        {team?.shortName} · {p.position}
                      </span>
                      <SetPieceBadges player={p} />
                    </div>
                    <span className="font-mono text-sm font-semibold text-slate-200 tabular-nums">
                      £{p.price.toFixed(1)}m
                    </span>
                  </div>
                  <div className="mt-3 grid grid-cols-4 gap-2 text-center font-mono text-xs tabular-nums">
                    <div className="rounded bg-slate-900 p-2">
                      <span className="block text-[10px] text-slate-400">xPts</span>
                      <span className="font-bold text-sky-400">{formatOneDecimal(p.xPts)}</span>
                    </div>
                    <div className="rounded bg-slate-900 p-2">
                      <span className="block text-[10px] text-slate-400">Form</span>
                      <span className="font-bold text-white">{formatOneDecimal(p.form)}</span>
                    </div>
                    <div className="rounded bg-slate-900 p-2">
                      <span className="block text-[10px] text-slate-400">epNext</span>
                      <span className="font-bold text-emerald-400">{formatOneDecimal(p.epNext)}</span>
                    </div>
                    <div className="rounded bg-slate-900 p-2">
                      <span className="block text-[10px] text-slate-400">xG + xA</span>
                      <span className="font-bold text-slate-200">
                        {formatOneDecimal(p.xG + p.xA)}
                      </span>
                    </div>
                  </div>
                  <div className="mt-3 flex flex-wrap gap-1.5">
                    {next5.map((f, idx) => (
                      <FdrBadge
                        key={`${p.id}-${f.gw}-${idx}`}
                        opponentShort={f.opponentShort}
                        isHome={f.isHome}
                        difficulty={f.difficulty}
                        isBlank={f.isBlank}
                      />
                    ))}
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Main Scout Table with Sticky Player Column */}
      <section className="rounded-xl border border-slate-800 bg-[#11192C] overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[1020px] text-left text-sm">
            <thead className="border-b border-slate-800 bg-slate-950/60 text-xs text-slate-400">
              <tr>
                <th className="sticky left-0 z-10 bg-[#0D1424] py-3 pl-4 pr-3 font-medium">Player</th>
                <th className="px-3 py-3 font-medium">Next Fixture</th>
                <th className="px-3 py-3 font-medium">5-GW Ticker</th>
                <th className="px-3 py-3 text-right font-medium">
                  <button
                    type="button"
                    onClick={() => handleSort('price')}
                    className="inline-flex items-center gap-1 hover:text-white cursor-pointer"
                  >
                    Price <ArrowUpDown className="h-3 w-3" />
                  </button>
                </th>
                <th className="px-3 py-3 text-right font-medium">
                  <button
                    type="button"
                    onClick={() => handleSort('form')}
                    className="inline-flex items-center gap-1 hover:text-white cursor-pointer"
                  >
                    Form <ArrowUpDown className="h-3 w-3" />
                  </button>
                </th>
                <th className="px-3 py-3 text-right font-medium">
                  <button
                    type="button"
                    onClick={() => handleSort('epNext')}
                    className="inline-flex items-center gap-1 hover:text-white cursor-pointer"
                  >
                    epNext <ArrowUpDown className="h-3 w-3" />
                  </button>
                </th>
                <th className="px-3 py-3 text-right font-medium">
                  <button
                    type="button"
                    onClick={() => handleSort('xPts')}
                    className="inline-flex items-center gap-1 hover:text-white cursor-pointer"
                  >
                    xPts <ArrowUpDown className="h-3 w-3" />
                  </button>
                </th>
                <th className="px-3 py-3 text-right font-medium">
                  <button
                    type="button"
                    onClick={() => handleSort('priceChangeProbability')}
                    className="inline-flex items-center gap-1 hover:text-white cursor-pointer"
                  >
                    Price Δ <ArrowUpDown className="h-3 w-3" />
                  </button>
                </th>
                <th className="px-3 py-3 text-right font-medium">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70">
              {filteredPlayers.slice(0, 45).map((player) => {
                const team = teamsById.get(player.teamId);
                const next5 = getUpcomingFixturesForTeam(
                  player.teamId,
                  bootstrap.fixtures,
                  teamsById,
                  bootstrap.nextGw,
                  5
                );
                const nextFix = next5[0];
                const isOwned = ownedPlayerIds.has(player.id);
                const isCompared = compareIds.includes(player.id);
                const isWatched = watchlistIds.includes(player.id);

                return (
                  <tr key={player.id} className="hover:bg-slate-800/40">
                    <td className="sticky left-0 z-10 bg-[#11192C] py-2.5 pl-4 pr-3">
                      <div className="flex items-center gap-2">
                        <TeamNewsBadge player={player} compact />
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <span className="font-medium text-white truncate">{player.webName}</span>
                            {isOwned && (
                              <span className="font-mono text-[10px] font-semibold text-emerald-400">
                                IN XI
                              </span>
                            )}
                            <SetPieceBadges player={player} />
                          </div>
                          <span className="font-mono text-[11px] text-slate-400">
                            {team?.shortName ?? 'PL'} · {player.position} ·{' '}
                            {player.selectedByPercent.toFixed(1)}% TSB
                          </span>
                        </div>
                      </div>
                    </td>
                    <td className="px-3 py-2.5">
                      {nextFix && (
                        <FdrBadge
                          opponentShort={nextFix.opponentShort}
                          isHome={nextFix.isHome}
                          difficulty={nextFix.difficulty}
                          isBlank={nextFix.isBlank}
                          showDifficultyNumber
                        />
                      )}
                    </td>
                    <td className="px-3 py-2.5">
                      <div className="flex items-center gap-1">
                        {next5.map((f, idx) => (
                          <FdrBadge
                            key={`${player.id}-${f.gw}-${idx}`}
                            opponentShort={f.opponentShort}
                            isHome={f.isHome}
                            difficulty={f.difficulty}
                            isBlank={f.isBlank}
                          />
                        ))}
                      </div>
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono text-slate-200 tabular-nums">
                      £{player.price.toFixed(1)}m
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono text-slate-200 tabular-nums">
                      {formatOneDecimal(player.form)}
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono text-slate-200 tabular-nums">
                      {formatOneDecimal(player.epNext)}
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono font-bold text-sky-400 tabular-nums">
                      {formatOneDecimal(player.xPts)}
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono text-xs tabular-nums">
                      {player.priceChangeProbability >= 50 ? (
                        <span className="inline-flex items-center gap-0.5 text-emerald-400 font-semibold">
                          <TrendingUp className="h-3.5 w-3.5" />+{player.priceChangeProbability}%
                        </span>
                      ) : player.priceChangeProbability <= -40 ? (
                        <span className="inline-flex items-center gap-0.5 text-rose-400 font-semibold">
                          <TrendingDown className="h-3.5 w-3.5" />
                          {player.priceChangeProbability}%
                        </span>
                      ) : (
                        <span className="text-slate-500">{player.priceChangeProbability}%</span>
                      )}
                    </td>
                    <td className="px-3 py-2.5 text-right">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => toggleWatchlist(player.id)}
                          title={isWatched ? 'Remove from Price Watchlist' : 'Pin to Price Watchlist'}
                          className={`rounded-md border p-1.5 transition-colors cursor-pointer ${
                            isWatched
                              ? 'border-amber-500/50 bg-amber-500/15 text-amber-300'
                              : 'border-slate-700 bg-slate-800/80 text-slate-400 hover:text-slate-200'
                          }`}
                        >
                          <Bookmark className={`h-3.5 w-3.5 ${isWatched ? 'fill-amber-300' : ''}`} />
                        </button>
                        <button
                          type="button"
                          onClick={() => toggleCompare(player.id)}
                          className={`rounded-md border px-2.5 py-1 text-xs font-medium transition-colors cursor-pointer ${
                            isCompared
                              ? 'border-sky-400/60 bg-sky-500/20 text-sky-200'
                              : 'border-slate-700 bg-slate-800/80 text-slate-200 hover:bg-slate-700'
                          }`}
                        >
                          {isCompared ? 'Selected' : 'Compare'}
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
              {filteredPlayers.length === 0 && (
                <tr>
                  <td colSpan={9} className="py-10 text-center text-sm text-slate-400">
                    No players match your active filters. Try clearing search or toggling Watchlist off.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
};

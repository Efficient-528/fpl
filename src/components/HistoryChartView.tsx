import React, { useEffect, useMemo, useState } from 'react';
import { Award, Layers, Lock, Scale, TrendingUp } from 'lucide-react';
import { fetchManagerHistoryWithFallback } from '../utils/clientFplFallback.ts';
import { computePostGwReview, formatWhole } from '../utils/fplEngine.ts';
import type { FPLPlayer, FPLTeam, GameweekHistoryEntry, ManagerProfile } from '../types/fpl.ts';

interface HistoryChartViewProps {
  manager: ManagerProfile;
  seasonLabel: string;
  playersById: Map<number, FPLPlayer>;
  teamsById: Map<number, FPLTeam>;
  isPro: boolean;
  onRequestPro: (featureLabel: string) => void;
}

const CHIP_LABELS: Record<string, string> = {
  wildcard: 'WC',
  '3xc': 'TC',
  bboost: 'BB',
  freehit: 'FH',
};

export const HistoryChartView: React.FC<HistoryChartViewProps> = ({
  manager,
  seasonLabel,
  playersById,
  teamsById,
  isPro,
  onRequestPro,
}) => {
  const [history, setHistory] = useState<GameweekHistoryEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [chartMode, setChartMode] = useState<'rank' | 'points'>('rank');
  const [hoveredGw, setHoveredGw] = useState<number | null>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    fetchManagerHistoryWithFallback(manager.id)
      .then((data) => {
        if (active && Array.isArray(data.history)) {
          setHistory(data.history);
          setHoveredGw(data.history[data.history.length - 1]?.event ?? null);
        }
      })
      .catch(() => {})
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [manager.id]);

  const stats = useMemo(() => {
    if (history.length === 0) {
      return {
        bestGw: null as GameweekHistoryEntry | null,
        greenArrows: 0,
        totalBenchPts: 0,
        totalHits: 0,
        chipsUsed: [] as GameweekHistoryEntry[],
      };
    }
    let best = history[0];
    let green = 0;
    let bench = 0;
    let hits = 0;
    const chips: GameweekHistoryEntry[] = [];

    history.forEach((entry, idx) => {
      if (entry.points > best.points) best = entry;
      if (idx > 0 && entry.overallRank < history[idx - 1].overallRank) green++;
      bench += entry.pointsOnBench;
      hits += entry.transfersCost;
      if (entry.chipPlayed) chips.push(entry);
    });

    return {
      bestGw: best,
      greenArrows: green,
      totalBenchPts: bench,
      totalHits: hits,
      chipsUsed: chips,
    };
  }, [history]);

  const activePoint =
    history.find((h) => h.event === hoveredGw) ?? history[history.length - 1] ?? null;

  const postGwReport = useMemo(
    () =>
      computePostGwReview({
        selectedGwEntry: activePoint,
        picks: manager.picks,
        playersById,
        teamsById,
      }),
    [activePoint, manager.picks, playersById, teamsById]
  );

  if (loading) {
    return (
      <div className="rounded-xl border border-slate-800 bg-[#11192C] p-6 space-y-4 animate-pulse">
        <div className="h-5 w-52 rounded bg-slate-800" />
        <div className="h-56 w-full rounded-lg bg-slate-900" />
      </div>
    );
  }

  // SVG chart dimensions
  const width = 920;
  const height = 270;
  const padL = 56;
  const padR = 24;
  const padT = 26;
  const padB = 34;
  const innerW = width - padL - padR;
  const innerH = height - padT - padB;

  const minRank = Math.min(...history.map((h) => Math.max(1, h.overallRank)));
  const maxRank = Math.max(...history.map((h) => Math.max(10, h.overallRank)));
  const maxPts = Math.max(100, ...history.map((h) => Math.max(h.points, h.averagePoints)));

  const xForIdx = (idx: number) =>
    history.length <= 1 ? padL : padL + (idx / (history.length - 1)) * innerW;

  // Inverted Y-axis for rank so Rank #1 is at the top!
  const yForRank = (rank: number) => {
    const safeMin = Math.log10(Math.max(1, minRank));
    const safeMax = Math.log10(Math.max(minRank + 10, maxRank));
    const cur = Math.log10(Math.max(1, rank));
    const ratio = safeMax === safeMin ? 0.5 : (cur - safeMin) / (safeMax - safeMin);
    return padT + ratio * innerH;
  };

  const yForPoints = (pts: number) => padT + innerH - (pts / maxPts) * innerH;

  const rankPolyline = history
    .map((h, i) => `${xForIdx(i).toFixed(1)},${yForRank(h.overallRank).toFixed(1)}`)
    .join(' ');

  const rankArea =
    history.length > 0
      ? `${padL},${padT + innerH} ${rankPolyline} ${xForIdx(history.length - 1).toFixed(1)},${padT + innerH}`
      : '';

  const avgPolyline = history
    .map((h, i) => `${xForIdx(i).toFixed(1)},${yForPoints(h.averagePoints).toFixed(1)}`)
    .join(' ');

  return (
    <div className="space-y-5">
      {/* KPI Summary Strip */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3 sm:gap-4">
        <div className="rounded-xl border border-slate-800 bg-[#11192C] p-4">
          <p className="text-xs text-slate-400">Best Gameweek</p>
          <p className="mt-1 font-mono text-xl font-bold text-emerald-400 tabular-nums">
            {stats.bestGw ? `${stats.bestGw.points} pts` : '—'}
          </p>
          <p className="mt-0.5 text-xs text-slate-400 font-mono">
            {stats.bestGw ? `GW ${stats.bestGw.event}` : ''}
          </p>
        </div>

        <div className="rounded-xl border border-slate-800 bg-[#11192C] p-4">
          <p className="text-xs text-slate-400">Green Arrows</p>
          <p className="mt-1 font-mono text-xl font-bold text-sky-400 tabular-nums">
            {stats.greenArrows} / {Math.max(1, history.length - 1)}
          </p>
          <p className="mt-0.5 text-xs text-slate-400 font-mono">
            {Math.round((stats.greenArrows / Math.max(1, history.length - 1)) * 100)}% climb rate
          </p>
        </div>

        <div className="rounded-xl border border-slate-800 bg-[#11192C] p-4">
          <p className="text-xs text-slate-400">Points Left on Bench</p>
          <p className="mt-1 font-mono text-xl font-bold text-amber-300 tabular-nums">
            {stats.totalBenchPts} pts
          </p>
          <p className="mt-0.5 text-xs text-slate-400 font-mono">
            Avg {Math.round(stats.totalBenchPts / Math.max(1, history.length))} / GW
          </p>
        </div>

        <div className="rounded-xl border border-slate-800 bg-[#11192C] p-4">
          <p className="text-xs text-slate-400">Transfer Hits Taken</p>
          <p className="mt-1 font-mono text-xl font-bold text-rose-300 tabular-nums">
            -{stats.totalHits} pts
          </p>
          <p className="mt-0.5 text-xs text-slate-400">
            {stats.chipsUsed.length} chip{stats.chipsUsed.length === 1 ? '' : 's'} deployed
          </p>
        </div>
      </div>

      {/* Main Interactive SVG Chart Card */}
      <section className="rounded-xl border border-slate-800 bg-[#11192C] p-4 sm:p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-base font-bold text-white flex items-center gap-2">
              <TrendingUp className="h-4.5 w-4.5 text-emerald-400" />
              Season {seasonLabel} Trajectory — {manager.teamName}
            </h2>
            <p className="text-xs text-slate-400">
              Hover or tap any Gameweek node to inspect rank swing, chip ROI, and bench points
            </p>
          </div>

          <div className="inline-flex items-center rounded-lg border border-slate-800 bg-slate-950/90 p-1 self-start">
            <button
              type="button"
              onClick={() => setChartMode('rank')}
              className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer ${
                chartMode === 'rank'
                  ? 'bg-sky-500 text-slate-950 font-semibold'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              Overall Rank
            </button>
            <button
              type="button"
              onClick={() => setChartMode('points')}
              className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer ${
                chartMode === 'points'
                  ? 'bg-sky-500 text-slate-950 font-semibold'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              GW Points vs Avg
            </button>
          </div>
        </div>

        {/* Live Inspected Gameweek Readout */}
        {activePoint && (
          <div className="flex flex-wrap items-center gap-x-5 gap-y-2 rounded-lg border border-slate-800 bg-slate-950/80 px-4 py-2.5 text-xs font-mono tabular-nums">
            <span className="font-bold text-white">GW {activePoint.event}</span>
            <span className="text-emerald-400 font-semibold">
              {activePoint.points} pts{' '}
              <span className="text-slate-400 font-normal">(Avg {activePoint.averagePoints})</span>
            </span>
            <span className="text-sky-400 font-semibold">
              OR #{activePoint.overallRank.toLocaleString()}
            </span>
            <span className="text-amber-300">Bench: {activePoint.pointsOnBench} pts</span>
            {activePoint.transfersCost > 0 && (
              <span className="text-rose-400">Hit: -{activePoint.transfersCost}</span>
            )}
            {activePoint.chipPlayed && (
              <span className="rounded border border-emerald-500/40 bg-emerald-500/15 px-1.5 py-0.5 text-emerald-300 font-bold">
                Chip: {CHIP_LABELS[activePoint.chipPlayed] ?? activePoint.chipPlayed.toUpperCase()}
              </span>
            )}
          </div>
        )}

        {/* Responsive SVG Viewport */}
        <div className="w-full overflow-x-auto">
          <svg
            viewBox={`0 0 ${width} ${height}`}
            className="w-full min-w-[600px] h-auto select-none"
            role="img"
            aria-label="Season rank and points progression chart"
          >
            <defs>
              <linearGradient id="rankFill" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#10B981" stopOpacity="0.32" />
                <stop offset="100%" stopColor="#10B981" stopOpacity="0.01" />
              </linearGradient>
            </defs>

            {/* Horizontal grid lines */}
            {[0, 0.25, 0.5, 0.75, 1].map((frac) => {
              const y = padT + frac * innerH;
              const label =
                chartMode === 'rank'
                  ? `#${Math.round(
                      Math.pow(
                        10,
                        Math.log10(Math.max(1, minRank)) +
                          frac * (Math.log10(Math.max(minRank + 10, maxRank)) - Math.log10(Math.max(1, minRank)))
                      )
                    ).toLocaleString()}`
                  : `${Math.round(maxPts * (1 - frac))}`;
              return (
                <g key={frac}>
                  <line
                    x1={padL}
                    y1={y}
                    x2={width - padR}
                    y2={y}
                    stroke="#1E293B"
                    strokeDasharray="3 4"
                  />
                  <text
                    x={padL - 8}
                    y={y + 4}
                    textAnchor="end"
                    fill="#64748B"
                    fontSize="10"
                    fontFamily="JetBrains Mono, monospace"
                  >
                    {label}
                  </text>
                </g>
              );
            })}

            {chartMode === 'rank' ? (
              <>
                <polygon points={rankArea} fill="url(#rankFill)" />
                <polyline
                  points={rankPolyline}
                  fill="none"
                  stroke="#10B981"
                  strokeWidth="2.5"
                  strokeLinejoin="round"
                  strokeLinecap="round"
                />
                {history.map((h, i) => {
                  const cx = xForIdx(i);
                  const cy = yForRank(h.overallRank);
                  const isActive = activePoint?.event === h.event;
                  return (
                    <g
                      key={h.event}
                      onMouseEnter={() => setHoveredGw(h.event)}
                      onClick={() => setHoveredGw(h.event)}
                      className="cursor-pointer"
                    >
                      <circle cx={cx} cy={cy} r={12} fill="transparent" />
                      <circle
                        cx={cx}
                        cy={cy}
                        r={isActive ? 5.5 : h.chipPlayed ? 4.5 : 3}
                        fill={h.chipPlayed ? '#38BDF8' : isActive ? '#34D399' : '#10B981'}
                        stroke="#0B1120"
                        strokeWidth="1.5"
                      />
                      {h.chipPlayed && (
                        <text
                          x={cx}
                          y={cy - 10}
                          textAnchor="middle"
                          fill="#38BDF8"
                          fontSize="9"
                          fontWeight="700"
                          fontFamily="JetBrains Mono, monospace"
                        >
                          {CHIP_LABELS[h.chipPlayed] ?? 'CHIP'}
                        </text>
                      )}
                    </g>
                  );
                })}
              </>
            ) : (
              <>
                {history.map((h, i) => {
                  const cx = xForIdx(i);
                  const barW = Math.max(8, Math.min(20, innerW / Math.max(1, history.length) - 5));
                  const barTop = yForPoints(h.points);
                  const barH = Math.max(2, padT + innerH - barTop);
                  const beatAvg = h.points >= h.averagePoints;
                  const isActive = activePoint?.event === h.event;
                  return (
                    <g
                      key={h.event}
                      onMouseEnter={() => setHoveredGw(h.event)}
                      onClick={() => setHoveredGw(h.event)}
                      className="cursor-pointer"
                    >
                      <rect
                        x={cx - barW / 2}
                        y={barTop}
                        width={barW}
                        height={barH}
                        rx={3}
                        fill={beatAvg ? (isActive ? '#34D399' : '#10B981') : isActive ? '#FB7185' : '#475569'}
                        fillOpacity={isActive ? 1 : 0.78}
                      />
                    </g>
                  );
                })}
                <polyline
                  points={avgPolyline}
                  fill="none"
                  stroke="#38BDF8"
                  strokeWidth="2"
                  strokeDasharray="5 4"
                />
              </>
            )}

            {/* X-axis GW labels */}
            {history.map((h, i) => {
              if (history.length > 16 && i % 2 !== 0 && i !== history.length - 1) return null;
              return (
                <text
                  key={`x-${h.event}`}
                  x={xForIdx(i)}
                  y={height - 10}
                  textAnchor="middle"
                  fill={activePoint?.event === h.event ? '#F8FAFC' : '#64748B'}
                  fontSize="10"
                  fontFamily="JetBrains Mono, monospace"
                >
                  {h.event}
                </text>
              );
            })}
          </svg>
        </div>

        {/* Chip Impact Log */}
        {stats.chipsUsed.length > 0 && (
          <div className="border-t border-slate-800 pt-3 flex flex-wrap items-center gap-3 text-xs">
            <span className="inline-flex items-center gap-1.5 text-slate-400">
              <Award className="h-3.5 w-3.5 text-sky-400" />
              Chip Impact:
            </span>
            {stats.chipsUsed.map((c) => (
              <span
                key={c.event}
                className="inline-flex items-center gap-1.5 rounded-md border border-slate-700/80 bg-slate-950/70 px-2.5 py-1 font-mono text-[11px] text-slate-200"
              >
                <Layers className="h-3 w-3 text-emerald-400" />
                {CHIP_LABELS[c.chipPlayed ?? ''] ?? c.chipPlayed} (GW {c.event}):{' '}
                <strong className="text-emerald-400">{c.points} pts</strong>
              </span>
            ))}
          </div>
        )}
      </section>

      {/* Post-Gameweek Luck & Hindsight Report */}
      {postGwReport && (
        <section className="rounded-xl border border-slate-800 bg-[#11192C] p-5 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <h3 className="font-display text-base font-bold text-white flex items-center gap-2">
                <Scale className="h-4 w-4 text-sky-400 shrink-0" />
                GW {postGwReport.gw} Post-Gameweek Luck &amp; Hindsight Report
              </h3>
              <p className="text-xs text-slate-400">
                Actual return vs. squad expected baseline, bench regret, and hold-or-sell xGI signals
              </p>
            </div>
            <span
              className={`font-mono text-xs font-semibold ${
                postGwReport.luckLabel === 'Clinical Overperformance'
                  ? 'text-emerald-400'
                  : postGwReport.luckLabel === 'Unlucky Variance — Hold'
                  ? 'text-amber-300'
                  : 'text-sky-400'
              }`}
            >
              {postGwReport.luckLabel}
            </span>
          </div>

          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 border-t border-slate-800/80 pt-3.5">
            <div>
              <p className="text-xs text-slate-400">Actual vs Expected</p>
              <p className="mt-0.5 font-mono text-lg font-bold text-white tabular-nums">
                {postGwReport.actualPoints} vs {postGwReport.expectedSquadBaseline}
              </p>
              <p
                className={`text-[11px] font-mono tabular-nums ${
                  postGwReport.luckDelta >= 0 ? 'text-emerald-400' : 'text-amber-300'
                }`}
              >
                {postGwReport.luckDelta >= 0 ? '+' : ''}
                {postGwReport.luckDelta} luck variance
              </p>
            </div>

            <div>
              <p className="text-xs text-slate-400">Bench Regret</p>
              <p className="mt-0.5 font-mono text-lg font-bold text-amber-300 tabular-nums">
                {postGwReport.pointsOnBench} pts
              </p>
              <p className="text-[11px] text-slate-500">
                {postGwReport.pointsOnBench >= 12 ? 'Heavy bench haul — check Bench Order' : 'Clean starting XI selection'}
              </p>
            </div>

            <div>
              <p className="text-xs text-slate-400">Captaincy Hindsight</p>
              <p className="mt-0.5 font-mono text-lg font-bold text-sky-400 tabular-nums">
                {postGwReport.missedCaptainPts === 0
                  ? 'Optimal!'
                  : `-${postGwReport.missedCaptainPts} pts`}
              </p>
              <p className="text-[11px] text-slate-500 truncate">
                {postGwReport.captainName} ({postGwReport.captainEventPts}) vs {postGwReport.bestXiName} ({postGwReport.bestXiEventPts})
              </p>
            </div>

            <div>
              <p className="text-xs text-slate-400">Hits &amp; Vs Average</p>
              <p
                className={`mt-0.5 font-mono text-lg font-bold tabular-nums ${
                  postGwReport.actualPoints - postGwReport.hitsTaken >= postGwReport.gwAverage
                    ? 'text-emerald-400'
                    : 'text-rose-400'
                }`}
              >
                {postGwReport.actualPoints - postGwReport.hitsTaken - postGwReport.gwAverage >= 0 ? '+' : ''}
                {postGwReport.actualPoints - postGwReport.hitsTaken - postGwReport.gwAverage} vs Avg
              </p>
              <p className="text-[11px] text-slate-500">
                GW Avg {postGwReport.gwAverage} · Hits -{postGwReport.hitsTaken}
              </p>
            </div>
          </div>

          {/* Unlucky Holds vs Sell Candidates */}
          <div className="relative grid grid-cols-1 md:grid-cols-2 gap-4 border-t border-slate-800/80 pt-4">
            <div className={`space-y-2 ${!isPro ? 'blur-sm select-none pointer-events-none' : ''}`}>
              <p className="text-xs font-semibold text-emerald-400">
                Unlucky Variance — Hold (Strong xGI / xP, Low Recent Output)
              </p>
              {postGwReport.unluckyHolds.length === 0 ? (
                <p className="text-xs text-slate-400">No major xGI underperformers in your current squad.</p>
              ) : (
                <div className="divide-y divide-slate-800/80 text-xs">
                  {postGwReport.unluckyHolds.map((item) => (
                    <div key={item.player.id} className="flex items-center justify-between py-2 first:pt-0 last:pb-0">
                      <span className="text-white font-medium">
                        {item.player.webName}{' '}
                        <span className="font-mono text-slate-400">{item.teamShort}</span>
                      </span>
                      <span className="font-mono text-emerald-400 tabular-nums">
                        {formatWhole(item.expectedGi)} xGI · Last GW {item.actualPts} pts
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className={`space-y-2 ${!isPro ? 'blur-sm select-none pointer-events-none' : ''}`}>
              <p className="text-xs font-semibold text-rose-400">
                Cold / Flagged — Review to Sell
              </p>
              {postGwReport.sellSignals.length === 0 ? (
                <p className="text-xs text-slate-400">Every outfield player holds solid form &amp; availability.</p>
              ) : (
                <div className="divide-y divide-slate-800/80 text-xs">
                  {postGwReport.sellSignals.map((item) => (
                    <div key={item.player.id} className="flex items-center justify-between py-2 first:pt-0 last:pb-0">
                      <span className="text-white font-medium">
                        {item.player.webName}{' '}
                        <span className="font-mono text-slate-400">{item.teamShort}</span>
                      </span>
                      <span className="font-mono text-rose-300 tabular-nums">
                        Form {formatWhole(item.form)} · {formatWhole(item.xPts)} xP
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {!isPro && (
              <div className="md:col-span-2 flex items-center justify-between gap-2 border-t border-slate-800 pt-3 text-xs">
                <span className="text-slate-400">
                  Unlock Hold vs. Sell xGI variance breakdown for your entire 15-man squad
                </span>
                <button
                  type="button"
                  onClick={() => onRequestPro('Post-Gameweek Luck & xGI Variance Report')}
                  className="inline-flex items-center gap-1 rounded-md border border-indigo-400/40 bg-indigo-600/90 hover:bg-indigo-500 px-3 py-1.5 text-xs font-semibold text-white whitespace-nowrap cursor-pointer"
                >
                  <Lock className="h-3.5 w-3.5" />
                  Unlock Pro
                </button>
              </div>
            )}
          </div>
        </section>
      )}
    </div>
  );
};

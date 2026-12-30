import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeftRight,
  CheckCircle2,
  Crown,
  Loader2,
  RotateCcw,
  ShieldAlert,
  Swords,
  Trash2,
  X,
  XCircle,
} from 'lucide-react';
import type { FPLPlayer, FPLTeam, H2HVerdictTone, PlayerH2HReport } from '../types/fpl.ts';
import { buildTransferH2HComparison, fetchPlayerH2H } from '../services/playerH2hService.ts';
import { getClubKit } from '../utils/clubColors.ts';
import { formatPointsRange, formatWhole } from '../utils/fplEngine.ts';
import { FdrBadge, SetPieceBadges, TeamNewsBadge } from './PlayerBadges.tsx';

export interface PlayerH2HModalSquadActions {
  isStarter: boolean;
  isCaptain: boolean;
  isViceCaptain: boolean;
  isNewTransfer?: boolean;
  removedPlayerName?: string;
  onMakeCaptain?: () => void;
  onStartSub?: () => void;
  onRemoveAndReplace?: () => void;
  onUndoTransfer?: () => void;
}

interface PlayerH2HModalProps {
  open: boolean;
  player: FPLPlayer | null;
  compareWithPlayer?: FPLPlayer | null; // Current player OUT when evaluating a Transfer IN
  teamsById: Map<number, FPLTeam>;
  nextGw: number;
  squadActions?: PlayerH2HModalSquadActions;
  confirmTransferLabel?: string;
  confirmTransferDisabled?: boolean;
  onConfirmTransfer?: () => void;
  onClose: () => void;
}

function verdictBannerStyle(tone: H2HVerdictTone): {
  container: string;
  badgeText: string;
  icon: React.ReactNode;
} {
  if (tone === 'strong_pick') {
    return {
      container: 'border-emerald-500/40 bg-emerald-500/12 text-emerald-100',
      badgeText: 'text-emerald-300',
      icon: <CheckCircle2 className="h-4 w-4 text-emerald-400 shrink-0" />,
    };
  }
  if (tone === 'solid_pick') {
    return {
      container: 'border-sky-500/40 bg-sky-500/12 text-sky-100',
      badgeText: 'text-sky-300',
      icon: <CheckCircle2 className="h-4 w-4 text-sky-400 shrink-0" />,
    };
  }
  if (tone === 'risky_pick') {
    return {
      container: 'border-amber-500/40 bg-amber-500/12 text-amber-100',
      badgeText: 'text-amber-300',
      icon: <AlertTriangle className="h-4 w-4 text-amber-400 shrink-0" />,
    };
  }
  return {
    container: 'border-rose-500/45 bg-rose-500/15 text-rose-100',
    badgeText: 'text-rose-300',
    icon: <XCircle className="h-4 w-4 text-rose-400 shrink-0" />,
  };
}

function resultLetterClass(res: 'W' | 'D' | 'L'): string {
  if (res === 'W') return 'text-emerald-400';
  if (res === 'D') return 'text-amber-300';
  return 'text-rose-400';
}

export const PlayerH2HModal: React.FC<PlayerH2HModalProps> = ({
  open,
  player,
  compareWithPlayer = null,
  teamsById,
  nextGw,
  squadActions,
  confirmTransferLabel,
  confirmTransferDisabled = false,
  onConfirmTransfer,
  onClose,
}) => {
  const [report, setReport] = useState<PlayerH2HReport | null>(null);
  const [compareReport, setCompareReport] = useState<PlayerH2HReport | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [activeLogTab, setActiveLogTab] = useState<'in' | 'out'>('in');

  const isTransferCompare = Boolean(compareWithPlayer && player && compareWithPlayer.id !== player.id);

  useEffect(() => {
    if (!open || !player) return;
    let cancelled = false;
    setLoading(true);
    setError(null);
    setActiveLogTab('in');

    const targetPromise = fetchPlayerH2H(player.id);
    const comparePromise =
      compareWithPlayer && compareWithPlayer.id !== player.id
        ? fetchPlayerH2H(compareWithPlayer.id)
        : Promise.resolve(null);

    Promise.all([targetPromise, comparePromise])
      .then(([mainRes, compRes]) => {
        if (cancelled) return;
        setReport(mainRes);
        setCompareReport(compRes);
        setLoading(false);
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setError(err instanceof Error ? err.message : 'Unable to load Head-to-Head stats right now.');
        setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [open, player?.id, compareWithPlayer?.id]);

  // Close on Escape
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  const transferComparison = useMemo(() => {
    if (!isTransferCompare || !player || !compareWithPlayer) return null;
    return buildTransferH2HComparison(player, report, compareWithPlayer, compareReport);
  }, [isTransferCompare, player, report, compareWithPlayer, compareReport]);

  if (!open || !player) return null;

  const team = teamsById.get(player.teamId);
  const kit = getClubKit(team?.shortName);
  const compareTeam = compareWithPlayer ? teamsById.get(compareWithPlayer.teamId) : undefined;

  const inspectedPlayer = isTransferCompare && activeLogTab === 'out' && compareWithPlayer
    ? compareWithPlayer
    : player;
  const inspectedReport = isTransferCompare && activeLogTab === 'out' ? compareReport : report;

  const verdictStyle = inspectedReport ? verdictBannerStyle(inspectedReport.verdict) : null;

  return (
    <div
      className="fixed inset-0 z-[60] flex items-end sm:items-center justify-center bg-black/75 backdrop-blur-sm p-0 sm:p-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label={`Head to Head performance for ${player.webName}`}
    >
      <div
        className="mobile-sheet-enter w-full sm:max-w-2xl rounded-t-3xl sm:rounded-2xl border-t sm:border border-slate-700/90 bg-[#0B1222] shadow-2xl overflow-hidden flex flex-col max-h-[92vh] sm:max-h-[88vh]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Mobile Drag Handle */}
        <div className="sm:hidden pt-2.5 pb-1 flex justify-center shrink-0">
          <div className="h-1.5 w-10 rounded-full bg-slate-700" />
        </div>

        {/* Club Kit Accent Bar */}
        <div
          className="h-1 w-full shrink-0"
          style={{
            background: `linear-gradient(90deg, ${kit.primary} 0%, ${kit.primary} 65%, ${kit.trim} 100%)`,
          }}
        />

        {/* Header */}
        <div className="flex items-start justify-between gap-3 border-b border-slate-800 px-4 sm:px-5 py-3.5 shrink-0">
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <Swords className="h-4 w-4 text-emerald-400 shrink-0" />
              <h2 className="font-display text-base sm:text-lg font-extrabold text-white truncate">
                {isTransferCompare && compareWithPlayer
                  ? `H2H Transfer Check: ${player.webName} vs ${compareWithPlayer.webName}`
                  : `${player.webName} — Head-to-Head`}
              </h2>
              {squadActions?.isCaptain && (
                <span className="rounded bg-emerald-400 px-1.5 py-0.5 font-mono text-[10px] font-extrabold text-slate-950">
                  C 2x
                </span>
              )}
              <TeamNewsBadge player={player} compact />
              <SetPieceBadges player={player} />
            </div>
            <p className="mt-1 font-mono text-xs text-slate-400 tabular-nums">
              {team?.name ?? 'PL'} · {player.position} · £{player.price.toFixed(1)}m · Form{' '}
              {formatWhole(player.form)} · GW {nextGw}{' '}
              <span className="text-sky-400 font-bold">
                {formatPointsRange(squadActions?.isCaptain ? player.xPts * 2 : player.xPts)} xP
              </span>
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Head-to-Head dialog"
            className="flex h-10 w-10 sm:h-8 sm:w-8 items-center justify-center rounded-xl sm:rounded-lg border border-slate-800 sm:border-transparent bg-slate-900 sm:bg-transparent text-slate-300 sm:text-slate-400 hover:bg-slate-800 hover:text-white active:scale-95 shrink-0 cursor-pointer"
          >
            <X className="h-5 w-5 sm:h-4.5 sm:w-4.5" />
          </button>
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 overflow-y-auto px-4 sm:px-5 py-4 space-y-4">
          {loading ? (
            <div className="py-12 flex flex-col items-center justify-center gap-2.5 text-slate-400">
              <Loader2 className="h-6 w-6 animate-spin text-emerald-400" />
              <p className="text-xs font-medium">
                Loading official Premier League H2H &amp; match history...
              </p>
            </div>
          ) : error ? (
            <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 p-4 text-xs text-rose-200 flex items-center gap-2.5">
              <ShieldAlert className="h-4 w-4 text-rose-400 shrink-0" />
              <span>{error}</span>
            </div>
          ) : (
            <>
              {/* TRANSFER COMPARISON SECTION (when evaluating a Transfer IN vs Current Player OUT) */}
              {isTransferCompare && compareWithPlayer && transferComparison && (
                <section className="space-y-3">
                  {/* Transfer Verdict Banner */}
                  <div
                    className={`rounded-xl border px-4 py-3 ${
                      transferComparison.verdict === 'strong_transfer'
                        ? 'border-emerald-500/45 bg-emerald-500/12 text-emerald-100'
                        : transferComparison.verdict === 'upgrade'
                        ? 'border-sky-500/45 bg-sky-500/12 text-sky-100'
                        : transferComparison.verdict === 'marginal'
                        ? 'border-amber-500/45 bg-amber-500/12 text-amber-100'
                        : 'border-rose-500/45 bg-rose-500/12 text-rose-100'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-display text-sm font-extrabold">
                        Transfer Verdict: {transferComparison.label}
                      </span>
                      <span className="font-mono text-xs font-bold tabular-nums">
                        {transferComparison.inEdges}–{transferComparison.outEdges} H2H edge
                      </span>
                    </div>
                    <p className="mt-1 text-xs text-slate-200 leading-relaxed">
                      {transferComparison.summary}
                    </p>
                  </div>

                  {/* Side-by-Side H2H Tale-of-the-Tape Table */}
                  <div className="rounded-xl border border-slate-800 bg-slate-950/75 overflow-hidden">
                    <div className="grid grid-cols-12 border-b border-slate-800 bg-slate-900/90 px-3 py-2 text-[11px] font-semibold">
                      <div className="col-span-4 text-slate-400">Metric</div>
                      <div className="col-span-4 text-right text-rose-300 truncate">
                        OUT: {compareWithPlayer.webName} ({compareTeam?.shortName})
                      </div>
                      <div className="col-span-4 text-right text-emerald-300 truncate">
                        IN: {player.webName} ({team?.shortName})
                      </div>
                    </div>
                    <div className="divide-y divide-slate-800/70">
                      {transferComparison.rows.map((r) => (
                        <div
                          key={r.metric}
                          className="grid grid-cols-12 items-center px-3 py-2 text-xs font-mono tabular-nums"
                        >
                          <div className="col-span-4 font-sans text-slate-400 text-[11px]">
                            {r.metric}
                          </div>
                          <div
                            className={`col-span-4 text-right truncate ${
                              r.winner === 'out'
                                ? 'font-bold text-amber-300'
                                : 'text-slate-400'
                            }`}
                          >
                            {r.outValue}
                          </div>
                          <div
                            className={`col-span-4 text-right truncate ${
                              r.winner === 'in'
                                ? 'font-bold text-emerald-300'
                                : 'text-slate-300'
                            }`}
                          >
                            {r.inValue}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>

                  {/* Switcher to inspect either player's full H2H match log */}
                  <div className="grid grid-cols-2 gap-1 rounded-xl border border-slate-800 bg-slate-900/90 p-1">
                    <button
                      type="button"
                      onClick={() => setActiveLogTab('in')}
                      className={`min-h-[38px] rounded-lg px-3 py-1.5 text-xs font-bold transition-colors whitespace-nowrap truncate cursor-pointer ${
                        activeLogTab === 'in'
                          ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/35'
                          : 'text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      Target: {player.webName} H2H
                    </button>
                    <button
                      type="button"
                      onClick={() => setActiveLogTab('out')}
                      className={`min-h-[38px] rounded-lg px-3 py-1.5 text-xs font-bold transition-colors whitespace-nowrap truncate cursor-pointer ${
                        activeLogTab === 'out'
                          ? 'bg-slate-800 text-white border border-slate-700'
                          : 'text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      Current: {compareWithPlayer.webName} H2H
                    </button>
                  </div>
                </section>
              )}

              {/* SINGLE-PLAYER PICK VERDICT & H2H BREAKDOWN */}
              {inspectedReport && verdictStyle && (
                <div className="space-y-4">
                  {/* Pick Verdict Card */}
                  <div className={`rounded-xl border px-4 py-3 space-y-2 ${verdictStyle.container}`}>
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        {verdictStyle.icon}
                        <span className={`font-display text-sm font-extrabold ${verdictStyle.badgeText}`}>
                          {inspectedReport.verdictLabel}
                        </span>
                        <span className="text-xs text-slate-300">
                          · {inspectedPlayer.webName} for GW {nextGw}
                        </span>
                      </div>
                      {inspectedReport.nextFixture && (
                        <FdrBadge
                          opponentShort={inspectedReport.nextFixture.opponentShort}
                          isHome={inspectedReport.nextFixture.isHome}
                          difficulty={inspectedReport.nextFixture.difficulty}
                          isBlank={inspectedReport.nextFixture.isBlank}
                          compact
                        />
                      )}
                    </div>
                    <p className="text-xs text-slate-200 leading-relaxed">
                      {inspectedReport.verdictSummary}
                    </p>
                    <ul className="space-y-1 pt-1 border-t border-white/10">
                      {inspectedReport.reasons.map((reason, idx) => (
                        <li key={idx} className="text-[11px] text-slate-200 flex items-start gap-1.5">
                          <span className="text-slate-400 select-none">•</span>
                          <span>{reason}</span>
                        </li>
                      ))}
                    </ul>
                  </div>

                  {/* Key H2H & Split KPI Strip */}
                  <div className="grid grid-cols-3 gap-2">
                    <div className="rounded-xl border border-slate-800 bg-slate-900/80 px-3 py-2.5">
                      <span className="block text-[11px] text-slate-400 truncate">
                        {inspectedReport.h2hSummary.matchesPlayed > 0
                          ? `H2H vs ${inspectedReport.nextFixture?.opponentShort ?? 'Opp'}`
                          : `vs FDR ${inspectedReport.fdrTierSplit.targetDifficulty} Clubs`}
                      </span>
                      <span className="mt-0.5 block font-mono text-base font-extrabold text-white tabular-nums">
                        {inspectedReport.h2hSummary.matchesPlayed > 0
                          ? `${inspectedReport.h2hSummary.avgPoints.toFixed(1)} pts`
                          : inspectedReport.fdrTierSplit.matchesPlayed > 0
                          ? `${inspectedReport.fdrTierSplit.avgPoints.toFixed(1)} pts`
                          : '—'}
                      </span>
                      <span className="block font-mono text-[10px] text-slate-400 tabular-nums">
                        {inspectedReport.h2hSummary.matchesPlayed > 0
                          ? `${inspectedReport.h2hSummary.matchesPlayed} match${inspectedReport.h2hSummary.matchesPlayed > 1 ? 'es' : ''} · ${inspectedReport.h2hSummary.goals}G ${inspectedReport.h2hSummary.assists}A`
                          : `${inspectedReport.fdrTierSplit.matchesPlayed} season games`}
                      </span>
                    </div>

                    <div className="rounded-xl border border-slate-800 bg-slate-900/80 px-3 py-2.5">
                      <span className="block text-[11px] text-slate-400 truncate">
                        {inspectedReport.venueSplit.nextVenueLabel} Avg
                      </span>
                      <span className="mt-0.5 block font-mono text-base font-extrabold text-sky-400 tabular-nums">
                        {inspectedReport.venueSplit.nextVenueAvgPts > 0
                          ? `${inspectedReport.venueSplit.nextVenueAvgPts.toFixed(1)} pts`
                          : '—'}
                      </span>
                      <span className="block font-mono text-[10px] text-slate-400 tabular-nums">
                        H {inspectedReport.venueSplit.homeAvgPts.toFixed(1)} · A{' '}
                        {inspectedReport.venueSplit.awayAvgPts.toFixed(1)}
                      </span>
                    </div>

                    <div className="rounded-xl border border-slate-800 bg-slate-900/80 px-3 py-2.5">
                      <span className="block text-[11px] text-slate-400 truncate">Last 5 Avg</span>
                      <span className="mt-0.5 block font-mono text-base font-extrabold text-emerald-400 tabular-nums">
                        {inspectedReport.last5AvgPts.toFixed(1)} pts
                      </span>
                      <span className="block font-mono text-[10px] text-slate-400 tabular-nums">
                        Season {inspectedReport.seasonAvgPts.toFixed(1)} ({inspectedReport.seasonMatchesPlayed}g)
                      </span>
                    </div>
                  </div>

                  {/* Direct Head-to-Head vs Next Opponent Section */}
                  <div className="space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="font-display text-xs font-bold text-slate-200">
                        Head-to-Head vs {inspectedReport.nextFixture?.opponentName ?? 'Next Opponent'}
                      </h3>
                      <span className="font-mono text-[11px] text-slate-400">
                        {inspectedReport.isLive ? 'Official FPL Match Data' : 'Fixture Model'}
                      </span>
                    </div>

                    {inspectedReport.h2hMatches.length > 0 ? (
                      <div className="rounded-xl border border-slate-800 bg-slate-950/75 overflow-hidden">
                        <div className="overflow-x-auto">
                          <table className="w-full text-left text-xs font-mono tabular-nums">
                            <thead className="border-b border-slate-800 bg-slate-900/80 text-[11px] font-sans text-slate-400">
                              <tr>
                                <th className="py-2 pl-3 pr-2 font-medium">GW</th>
                                <th className="px-2 py-2 font-medium">Match</th>
                                <th className="px-2 py-2 text-right font-medium">Mins</th>
                                <th className="px-2 py-2 text-right font-medium">G / A</th>
                                <th className="px-2 py-2 text-right font-medium">xGI</th>
                                <th className="px-2 py-2 text-right font-medium">BPS</th>
                                <th className="py-2 pl-2 pr-3 text-right font-medium">Pts</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-800/70">
                              {inspectedReport.h2hMatches.map((m) => (
                                <tr key={`h2h-${m.round}-${m.opponentId}`} className="hover:bg-slate-800/35">
                                  <td className="py-2 pl-3 pr-2 text-slate-400">GW {m.round}</td>
                                  <td className="px-2 py-2 text-slate-200 whitespace-nowrap">
                                    {m.wasHome ? 'H' : 'A'} vs {m.opponentShort}{' '}
                                    <span className={`font-bold ${resultLetterClass(m.result)}`}>
                                      ({m.result} {m.scoreline})
                                    </span>
                                  </td>
                                  <td className="px-2 py-2 text-right text-slate-300">{m.minutes}&apos;</td>
                                  <td className="px-2 py-2 text-right text-slate-200">
                                    {m.goals}/{m.assists}
                                  </td>
                                  <td className="px-2 py-2 text-right text-slate-300">{m.xGI.toFixed(2)}</td>
                                  <td className="px-2 py-2 text-right text-slate-400">
                                    {m.bps}
                                    {m.bonus > 0 ? (
                                      <span className="text-amber-300"> (+{m.bonus})</span>
                                    ) : null}
                                  </td>
                                  <td className="py-2 pl-2 pr-3 text-right font-extrabold text-emerald-400">
                                    {m.points}
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      </div>
                    ) : (
                      <div className="rounded-xl border border-slate-800 bg-slate-950/60 px-3.5 py-3 text-xs text-slate-400 space-y-1.5">
                        <p>
                          {inspectedPlayer.webName} has not recorded a Premier League appearance against{' '}
                          <span className="text-slate-200 font-semibold">
                            {inspectedReport.nextFixture?.opponentName ?? 'this club'}
                          </span>{' '}
                          yet this season.
                        </p>
                        {inspectedReport.clubH2hMatches.length > 0 && (
                          <p className="font-mono text-[11px] text-slate-300">
                            Club reverse fixture:{' '}
                            {inspectedReport.clubH2hMatches
                              .map(
                                (cm) =>
                                  `GW ${cm.round} (${cm.wasHome ? 'H' : 'A'}) ${cm.result} ${cm.scoreline}`
                              )
                              .join(' · ')}
                          </p>
                        )}
                      </div>
                    )}
                  </div>

                  {/* Last 5 Matches Form Log */}
                  {inspectedReport.recentMatches.length > 0 && (
                    <div className="space-y-2">
                      <h3 className="font-display text-xs font-bold text-slate-200">
                        Last {inspectedReport.recentMatches.length} Matches Form Log
                      </h3>
                      <div className="rounded-xl border border-slate-800 bg-slate-950/75 overflow-hidden">
                        <div className="overflow-x-auto">
                          <table className="w-full text-left text-xs font-mono tabular-nums">
                            <thead className="border-b border-slate-800 bg-slate-900/80 text-[11px] font-sans text-slate-400">
                              <tr>
                                <th className="py-2 pl-3 pr-2 font-medium">GW</th>
                                <th className="px-2 py-2 font-medium">Opponent</th>
                                <th className="px-2 py-2 text-right font-medium">Mins</th>
                                <th className="px-2 py-2 text-right font-medium">G / A</th>
                                <th className="px-2 py-2 text-right font-medium">xGI</th>
                                <th className="py-2 pl-2 pr-3 text-right font-medium">Pts</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-800/70">
                              {inspectedReport.recentMatches.map((m) => (
                                <tr
                                  key={`rec-${m.round}-${m.opponentId}-${m.kickoffTime}`}
                                  className="hover:bg-slate-800/35"
                                >
                                  <td className="py-2 pl-3 pr-2 text-slate-400">GW {m.round}</td>
                                  <td className="px-2 py-2 text-slate-200 whitespace-nowrap">
                                    {m.opponentShort} ({m.wasHome ? 'H' : 'A'}){' '}
                                    <span className={`font-bold ${resultLetterClass(m.result)}`}>
                                      {m.scoreline}
                                    </span>
                                  </td>
                                  <td className="px-2 py-2 text-right text-slate-300">{m.minutes}&apos;</td>
                                  <td className="px-2 py-2 text-right text-slate-200">
                                    {m.goals}/{m.assists}
                                  </td>
                                  <td className="px-2 py-2 text-right text-slate-300">{m.xGI.toFixed(2)}</td>
                                  <td
                                    className={`py-2 pl-2 pr-3 text-right font-extrabold ${
                                      m.points >= 6
                                        ? 'text-emerald-400'
                                        : m.points <= 2
                                        ? 'text-rose-400'
                                        : 'text-sky-300'
                                    }`}
                                  >
                                    {m.points}
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      </div>
                    </div>
                  )}

                  {/* Past Seasons Quick Context */}
                  {inspectedReport.pastSeasons.length > 0 && (
                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-slate-400 font-mono tabular-nums pt-1">
                      <span className="font-sans text-slate-500">Previous PL seasons:</span>
                      {inspectedReport.pastSeasons.map((ps) => (
                        <span key={ps.seasonName}>
                          {ps.seasonName}: <strong className="text-slate-200">{ps.totalPoints} pts</strong> ({ps.goals}G {ps.assists}A)
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </>
          )}
        </div>

        {/* Footer Actions: Transfer Confirmation OR Squad Pitch Actions */}
        {(onConfirmTransfer || squadActions) && (
          <div className="border-t border-slate-800 bg-slate-950/90 px-4 sm:px-5 py-3 pb-safe shrink-0">
            {onConfirmTransfer ? (
              <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={onClose}
                  className="min-h-[44px] sm:min-h-0 rounded-xl sm:rounded-lg border border-slate-700 bg-slate-900 hover:bg-slate-800 px-4 py-2 text-xs font-semibold text-slate-200 transition-colors cursor-pointer"
                >
                  Back to Players
                </button>
                <button
                  type="button"
                  disabled={confirmTransferDisabled}
                  onClick={onConfirmTransfer}
                  className={`min-h-[44px] sm:min-h-0 rounded-xl sm:rounded-lg px-5 py-2.5 sm:py-2 text-xs font-extrabold transition-colors whitespace-nowrap ${
                    confirmTransferDisabled
                      ? 'bg-slate-800 text-slate-500 cursor-not-allowed'
                      : 'bg-emerald-400 hover:bg-emerald-300 text-slate-950 active:scale-[0.98] cursor-pointer'
                  }`}
                >
                  {confirmTransferLabel ?? `Confirm Transfer In (${player.webName})`}
                </button>
              </div>
            ) : squadActions ? (
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                {squadActions.isStarter && !squadActions.isCaptain && squadActions.onMakeCaptain && (
                  <button
                    type="button"
                    onClick={squadActions.onMakeCaptain}
                    className="flex min-h-[44px] sm:min-h-[40px] items-center justify-center gap-1.5 rounded-xl sm:rounded-lg border border-amber-400/45 bg-amber-500/15 hover:bg-amber-500/25 px-3 py-2 text-xs font-extrabold text-amber-200 transition-colors whitespace-nowrap cursor-pointer"
                  >
                    <Crown className="h-4 w-4 text-amber-400 shrink-0" />
                    Make Captain (2x)
                  </button>
                )}

                {squadActions.onStartSub && (
                  <button
                    type="button"
                    onClick={squadActions.onStartSub}
                    className={`flex min-h-[44px] sm:min-h-[40px] items-center justify-center gap-1.5 rounded-xl sm:rounded-lg px-3 py-2 text-xs font-extrabold transition-colors whitespace-nowrap cursor-pointer ${
                      squadActions.isStarter
                        ? 'bg-sky-400 hover:bg-sky-300 text-slate-950'
                        : 'bg-emerald-400 hover:bg-emerald-300 text-slate-950'
                    }`}
                  >
                    <ArrowLeftRight className="h-4 w-4 shrink-0" />
                    {squadActions.isStarter ? 'Sub to Bench' : 'Sub Into XI'}
                  </button>
                )}

                {squadActions.onRemoveAndReplace && (
                  <button
                    type="button"
                    onClick={squadActions.onRemoveAndReplace}
                    className="flex min-h-[44px] sm:min-h-[40px] items-center justify-center gap-1.5 rounded-xl sm:rounded-lg bg-rose-500 hover:bg-rose-400 px-3 py-2 text-xs font-extrabold text-white transition-colors whitespace-nowrap cursor-pointer"
                  >
                    <Trash2 className="h-4 w-4 shrink-0" />
                    Transfer Out
                  </button>
                )}

                {squadActions.isNewTransfer && squadActions.removedPlayerName && squadActions.onUndoTransfer && (
                  <button
                    type="button"
                    onClick={squadActions.onUndoTransfer}
                    className="sm:col-span-3 flex min-h-[40px] items-center justify-center gap-1.5 rounded-xl sm:rounded-lg border border-slate-700 bg-slate-900 hover:bg-slate-800 px-3 py-2 text-xs font-bold text-amber-300 transition-colors cursor-pointer"
                  >
                    <RotateCcw className="h-3.5 w-3.5 shrink-0" />
                    Undo Transfer (Restore {squadActions.removedPlayerName})
                  </button>
                )}
              </div>
            ) : null}
          </div>
        )}
      </div>
    </div>
  );
};

import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  CalendarClock,
  Check,
  Crown,
  Download,
  Flame,
  Grid3X3,
  Lock,
  RefreshCw,
  RotateCcw,
  Share2,
  Sparkles,
} from 'lucide-react';
import type {
  BootstrapPayload,
  FPLPlayer,
  FPLTeam,
  GameweekHistoryEntry,
  ManagerProfile,
} from '../types/fpl.ts';
import {
  computeChipAdvisor,
  formatOneDecimal,
  getUpcomingFixturesForTeam,
  type ChipKey,
} from '../utils/fplEngine.ts';
import { buildChipPlanWhatsAppUrl, exportChipRoadmapPng } from '../utils/shareCard.ts';
import { FdrBadge, TeamNewsBadge } from './PlayerBadges.tsx';

interface AiPlannerViewProps {
  bootstrap: BootstrapPayload;
  manager: ManagerProfile;
  playersById: Map<number, FPLPlayer>;
  teamsById: Map<number, FPLTeam>;
  isPro: boolean;
  onRequestPro: (featureLabel: string) => void;
  onSyncLive?: () => Promise<void>;
}

const DEFAULT_AVAILABLE_CHIPS: Record<ChipKey, boolean> = {
  wildcard: true,
  bboost: true,
  '3xc': true,
  freehit: true,
};

const CHIP_TOGGLE_LABELS: Array<{ key: ChipKey; label: string; short: string }> = [
  { key: 'wildcard', label: 'Wildcard', short: 'WC' },
  { key: 'bboost', label: 'Bench Boost', short: 'BB' },
  { key: '3xc', label: 'Triple Captain', short: 'TC' },
  { key: 'freehit', label: 'Free Hit', short: 'FH' },
];

function normalizeChipKey(raw: string | null | undefined): ChipKey | null {
  if (!raw) return null;
  const val = raw.toLowerCase();
  if (val === 'wildcard') return 'wildcard';
  if (val === 'bboost') return 'bboost';
  if (val === '3xc') return '3xc';
  if (val === 'freehit') return 'freehit';
  return null;
}

export const AiPlannerView: React.FC<AiPlannerViewProps> = ({
  bootstrap,
  manager,
  playersById,
  teamsById,
  isPro,
  onRequestPro,
  onSyncLive,
}) => {
  const [generatedNote, setGeneratedNote] = useState<string | null>(null);
  const [syncingPl, setSyncingPl] = useState(false);
  const [availableChips, setAvailableChips] = useState<Record<ChipKey, boolean>>(DEFAULT_AVAILABLE_CHIPS);
  const [officialChips, setOfficialChips] = useState<Record<ChipKey, boolean> | null>(null);
  const [playedChipGw, setPlayedChipGw] = useState<Partial<Record<ChipKey, number>>>({});
  const [chipHistorySource, setChipHistorySource] = useState<'loading' | 'live' | 'snapshot'>('loading');

  // Auto-detect used chips directly from the manager's official FPL season history
  useEffect(() => {
    let active = true;
    setChipHistorySource('loading');

    fetch(`/api/fpl/manager/${manager.id}/history`, { cache: 'no-store' })
      .then((res) => (res.ok ? res.json() : null))
      .then((payload: { history?: GameweekHistoryEntry[]; isLive?: boolean } | null) => {
        if (!active || !payload || !Array.isArray(payload.history)) {
          if (active) setChipHistorySource('snapshot');
          return;
        }

        const detected: Record<ChipKey, boolean> = { ...DEFAULT_AVAILABLE_CHIPS };
        const usedAt: Partial<Record<ChipKey, number>> = {};
        const secondHalfWildcardWindow = bootstrap.nextGw >= 20;

        for (const row of payload.history) {
          const key = normalizeChipKey(row.chipPlayed);
          if (!key) continue;
          if (key === 'wildcard') {
            // FPL grants 2 Wildcards: WC1 (GW 1–19) and WC2 (GW 20–38)
            if (secondHalfWildcardWindow ? row.event >= 20 : row.event <= 19) {
              detected.wildcard = false;
              usedAt.wildcard = row.event;
            }
          } else {
            detected[key] = false;
            usedAt[key] = row.event;
          }
        }

        // Also account for any chip active right now in currentGw
        const activeKey = normalizeChipKey(manager.activeChip);
        if (activeKey) {
          if (
            activeKey !== 'wildcard' ||
            (secondHalfWildcardWindow ? bootstrap.currentGw >= 20 : bootstrap.currentGw <= 19)
          ) {
            detected[activeKey] = false;
            usedAt[activeKey] = bootstrap.currentGw;
          }
        }

        setOfficialChips(detected);
        setAvailableChips(detected);
        setPlayedChipGw(usedAt);
        setChipHistorySource(payload.isLive ? 'live' : 'snapshot');
      })
      .catch(() => {
        if (active) setChipHistorySource('snapshot');
      });

    return () => {
      active = false;
    };
  }, [manager.id, manager.activeChip, bootstrap.currentGw, bootstrap.nextGw]);

  const hasManualOverride = useMemo(() => {
    if (!officialChips) return false;
    return (Object.keys(DEFAULT_AVAILABLE_CHIPS) as ChipKey[]).some(
      (k) => availableChips[k] !== officialChips[k]
    );
  }, [availableChips, officialChips]);

  const toggleChipAvailability = (key: ChipKey) => {
    setAvailableChips((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const handleResetOfficialChips = () => {
    if (officialChips) {
      setAvailableChips(officialChips);
    }
  };

  const handleManualPlSync = async () => {
    if (!onSyncLive || syncingPl) return;
    setSyncingPl(true);
    try {
      await onSyncLive();
    } finally {
      setSyncingPl(false);
    }
  };

  const formattedUpdatedTime = useMemo(() => {
    if (!bootstrap.lastUpdated) return 'Just now';
    const d = new Date(bootstrap.lastUpdated);
    if (Number.isNaN(d.getTime())) return 'Live';
    return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  }, [bootstrap.lastUpdated]);

  const ownedSet = useMemo(() => new Set(manager.picks.map((p) => p.playerId)), [manager.picks]);

  // Interactive Premier League Chip Adviser (Best Week + Best Upcoming Backup Week)
  const chipAdvisor = useMemo(
    () =>
      computeChipAdvisor(
        bootstrap.teams,
        bootstrap.fixtures,
        bootstrap.players,
        manager.picks,
        playersById,
        teamsById,
        bootstrap.nextGw,
        availableChips
      ),
    [
      bootstrap.teams,
      bootstrap.fixtures,
      bootstrap.players,
      manager.picks,
      playersById,
      teamsById,
      bootstrap.nextGw,
      availableChips,
    ]
  );

  const chipWhatsAppUrl = useMemo(
    () =>
      buildChipPlanWhatsAppUrl({
        manager,
        advisor: chipAdvisor,
        availableChips,
      }),
    [manager, chipAdvisor, availableChips]
  );

  const handleDownloadChipCard = () => {
    exportChipRoadmapPng({
      manager,
      seasonLabel: bootstrap.seasonLabel,
      advisor: chipAdvisor,
      availableChips,
      playedChipGw,
    });
    setGeneratedNote('Downloaded your high-resolution FPL Oracle Chip Roadmap card (PNG).');
  };

  // Top AI Transfer Recommendations
  const transferRecs = useMemo(() => {
    const squadPlayers = manager.picks
      .map((pk) => playersById.get(pk.playerId))
      .filter((p): p is FPLPlayer => Boolean(p))
      .sort((a, b) => {
        const aScore = a.xPts - (a.status !== 'a' ? 3.5 : 0);
        const bScore = b.xPts - (b.status !== 'a' ? 3.5 : 0);
        return aScore - bScore;
      });

    const recs: Array<{
      outPlayer: FPLPlayer;
      inPlayer: FPLPlayer;
      gain1Gw: number;
      gain5Gw: number;
      reason: string;
    }> = [];

    for (const outP of squadPlayers.slice(0, 5)) {
      const budget = manager.bank + outP.price;
      const bestIn = bootstrap.players
        .filter(
          (cand) =>
            cand.elementType === outP.elementType &&
            !ownedSet.has(cand.id) &&
            cand.status === 'a' &&
            cand.price <= budget &&
            cand.xPts > outP.xPts + 0.3
        )
        .sort((a, b) => b.xPts - a.xPts)[0];

      if (bestIn) {
        const g1 = bestIn.xPts - outP.xPts;
        recs.push({
          outPlayer: outP,
          inPlayer: bestIn,
          gain1Gw: g1,
          gain5Gw: g1 * 4.4,
          reason:
            outP.status !== 'a'
              ? `${outP.webName} flagged (${outP.news || 'injury doubt'}) — switch to nailed ${bestIn.webName}`
              : `Superior 5-GW xPts trajectory (+${formatOneDecimal(g1 * 4.4)} xPts) within £${budget.toFixed(1)}m`,
        });
      }
      if (recs.length >= 3) break;
    }

    return recs;
  }, [manager.picks, manager.bank, playersById, bootstrap.players, ownedSet]);

  // Captaincy Predictor Top 5
  const captainCandidates = useMemo(() => {
    return manager.picks
      .filter((pk) => pk.position <= 11)
      .map((pk) => playersById.get(pk.playerId))
      .filter((p): p is FPLPlayer => Boolean(p))
      .sort((a, b) => b.xPts - a.xPts)
      .slice(0, 5)
      .map((p, idx) => ({
        player: p,
        doubledXpts: p.xPts * 2,
        haulProb: Math.min(82, Math.round(p.xPts * 7.2 - idx * 3)),
        effectiveSafety: p.selectedByPercent > 45 ? 'High Shield' : 'Differential Sword',
      }));
  }, [manager.picks, playersById]);

  // 5-GW Fixture Difficulty Heatmap (sorted easiest avg FDR first)
  const heatmapRows = useMemo(() => {
    return bootstrap.teams
      .map((team) => {
        const next5 = getUpcomingFixturesForTeam(
          team.id,
          bootstrap.fixtures,
          teamsById,
          bootstrap.nextGw,
          5
        );
        const avgFdr =
          next5.reduce((acc, f) => acc + (f.isBlank ? 5 : f.difficulty), 0) /
          Math.max(1, next5.length);
        return { team, next5, avgFdr };
      })
      .sort((a, b) => a.avgFdr - b.avgFdr);
  }, [bootstrap.teams, bootstrap.fixtures, teamsById, bootstrap.nextGw]);

  const handleGenerateBestXI = () => {
    if (!isPro) {
      onRequestPro('AI Optimal XI & Multi-GW Transfer Engine');
      return;
    }
    const topCap = captainCandidates[0];
    setGeneratedNote(
      `Optimal GW ${bootstrap.nextGw} strategy locked: Captain ${topCap?.player.webName ?? 'top mid'} (${formatOneDecimal(
        topCap?.doubledXpts ?? 0
      )} xPts) and execute ${transferRecs[0]?.outPlayer.webName ?? 'weakest slot'} → ${
        transferRecs[0]?.inPlayer.webName ?? 'top upgrade'
      } (+${formatOneDecimal(transferRecs[0]?.gain5Gw ?? 0)} 5-GW xPts).`
    );
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="font-display text-xl sm:text-2xl font-bold text-white">
            AI Planner &amp; Chip Adviser
          </h1>
          <p className="text-sm text-slate-400">
            Best chip windows, xP transfer planner, Captaincy Predictor ·{' '}
            <span className="font-mono text-xs text-slate-300">
              {bootstrap.isLiveApi ? 'Official PL Live' : 'PL Feed'} · Synced {formattedUpdatedTime}
            </span>
          </p>
        </div>

        <div className="flex items-center gap-2.5 shrink-0">
          {onSyncLive && (
            <button
              type="button"
              onClick={handleManualPlSync}
              disabled={syncingPl}
              className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 hover:bg-slate-800 px-3 py-2 text-xs font-medium text-slate-200 transition-colors whitespace-nowrap cursor-pointer disabled:opacity-60"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${syncingPl ? 'animate-spin' : ''}`} />
              {syncingPl ? 'Syncing PL…' : 'Sync PL Now'}
            </button>
          )}

          {/* Single primary sky-cyan CTA on this screen */}
          <button
            type="button"
            onClick={handleGenerateBestXI}
            className="inline-flex items-center justify-center gap-2 rounded-lg bg-sky-500 hover:bg-sky-400 px-4 py-2 text-sm font-semibold text-slate-950 transition-colors whitespace-nowrap cursor-pointer"
          >
            <Sparkles className="h-4 w-4" />
            Generate Best XI
          </button>
        </div>
      </div>

      {generatedNote && (
        <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-xs text-emerald-200">
          {generatedNote}
        </div>
      )}

      {/* 0. Interactive Premier League Chip Adviser */}
      <section className="rounded-xl border border-slate-800 bg-[#11192C] p-5 space-y-4">
        <div className="flex flex-col xl:flex-row xl:items-center xl:justify-between gap-3">
          <div className="flex items-start gap-2.5">
            <CalendarClock className="h-5 w-5 text-sky-400 mt-0.5 shrink-0" />
            <div>
              <h2 className="font-display text-base font-semibold text-white">
                Chip Adviser · GW {chipAdvisor.horizonStartGw}–{chipAdvisor.horizonEndGw}
              </h2>
              <p className="text-xs text-slate-400">
                {chipHistorySource === 'live'
                  ? `Auto-synced from your official GW 1–${bootstrap.currentGw} FPL history · Click any chip to simulate scenarios`
                  : chipHistorySource === 'loading'
                  ? 'Checking your official FPL chip history…'
                  : 'Calculated live from Premier League fixtures & your 15-man squad'}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleDownloadChipCard}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 hover:bg-slate-800 px-3 py-1.5 text-xs font-medium text-slate-200 transition-colors cursor-pointer"
            >
              <Download className="h-3.5 w-3.5 text-sky-400" />
              Chip Card PNG
            </button>
            <a
              href={chipWhatsAppUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-500/35 bg-emerald-500/10 hover:bg-emerald-500/20 px-3 py-1.5 text-xs font-medium text-emerald-300 transition-colors"
            >
              <Share2 className="h-3.5 w-3.5" />
              Share to WhatsApp
            </a>
          </div>
        </div>

        {/* Interactive Chip Availability Toggles */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-800/80 pt-3">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[11px] uppercase tracking-wider text-slate-500 mr-1">
              Your Chips:
            </span>
            {CHIP_TOGGLE_LABELS.map((item) => {
              const active = availableChips[item.key];
              const usedGw = playedChipGw[item.key];
              return (
                <button
                  key={item.key}
                  type="button"
                  onClick={() => toggleChipAvailability(item.key)}
                  aria-pressed={active}
                  className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs font-medium transition-colors cursor-pointer ${
                    active
                      ? 'border-sky-500/50 bg-sky-500/15 text-sky-200 hover:bg-sky-500/20'
                      : 'border-slate-800 bg-slate-950/60 text-slate-500 hover:text-slate-300'
                  }`}
                >
                  {active && <Check className="h-3 w-3 text-sky-400" />}
                  <span className={active ? '' : 'line-through'}>{item.label}</span>
                  {!active && usedGw && (
                    <span className="font-mono text-[10px] text-slate-500">GW {usedGw}</span>
                  )}
                </button>
              );
            })}
          </div>

          {hasManualOverride && (
            <button
              type="button"
              onClick={handleResetOfficialChips}
              className="inline-flex items-center gap-1 text-xs text-sky-400 hover:text-sky-300 cursor-pointer"
            >
              <RotateCcw className="h-3 w-3" />
              Reset to Official FPL
            </button>
          )}
        </div>

        {/* Immediate Next GW Action & Chronological Season Roadmap */}
        <div className="rounded-lg border border-slate-800 bg-slate-950/80 p-3.5 space-y-2.5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <p className="text-xs sm:text-sm text-slate-100 font-medium">
              <span className="font-mono text-xs font-semibold uppercase tracking-wider text-emerald-400 mr-2">
                GW {chipAdvisor.horizonStartGw} Verdict
              </span>
              {chipAdvisor.nextGwAction}
            </p>
          </div>

          {chipAdvisor.roadmap.length > 0 && (
            <div className="flex flex-wrap items-center gap-y-1.5 gap-x-2 pt-2 border-t border-slate-800/80 text-xs">
              <span className="text-[11px] uppercase tracking-wider text-slate-500 font-medium mr-1">
                Season Roadmap:
              </span>
              {chipAdvisor.roadmap.map((step, idx) => (
                <React.Fragment key={step.chipKey}>
                  <span className="font-mono text-slate-200">
                    <span className="text-sky-400 font-semibold">GW {step.gw}</span>{' '}
                    {step.chipName}
                  </span>
                  {idx < chipAdvisor.roadmap.length - 1 && (
                    <ArrowRight className="h-3 w-3 text-slate-600 shrink-0" />
                  )}
                </React.Fragment>
              ))}
            </div>
          )}
        </div>

        {/* 2x2 Chip Cards: Best Week to Play + Best Upcoming Backup Week */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {chipAdvisor.chips.map((chip) => {
            const isAvailable = availableChips[chip.key];
            const verdictColor = !isAvailable
              ? 'text-slate-500'
              : chip.playNowVerdict === 'Play This GW'
              ? 'text-emerald-400'
              : chip.playNowVerdict === 'Prepare Now'
              ? 'text-sky-400'
              : 'text-slate-400';

            return (
              <div
                key={chip.key}
                className={`rounded-lg border border-slate-800 bg-slate-950/75 p-4 flex flex-col justify-between transition-opacity ${
                  isAvailable ? '' : 'opacity-55'
                }`}
              >
                <div>
                  <div className="flex items-center justify-between gap-2 mb-3">
                    <div className="flex items-center gap-2 min-w-0">
                      <h3 className="font-display text-sm font-semibold text-white">
                        {chip.name}
                      </h3>
                      <span className="text-slate-700">·</span>
                      <span className={`text-xs font-medium ${verdictColor}`}>
                        {isAvailable ? chip.playNowVerdict : 'Marked Used'}
                      </span>
                    </div>
                    <span className="font-mono text-[11px] text-slate-400 shrink-0">
                      {chip.confidence} Confidence
                    </span>
                  </div>

                  {/* #1 Best Week to Play */}
                  <div className="rounded-md border border-slate-800/90 bg-[#0D1424] p-3">
                    <div className="flex items-baseline justify-between gap-2">
                      <span className="text-[11px] font-medium uppercase tracking-wider text-emerald-400">
                        Best Week to Play
                      </span>
                      <div className="flex items-baseline gap-2 font-mono tabular-nums">
                        <span className="text-sm font-bold text-white">
                          GW {chip.bestWeek.gw}
                        </span>
                        <span className="text-xs font-semibold text-emerald-400">
                          +{formatOneDecimal(chip.bestWeek.projectedGain)} xP
                        </span>
                      </div>
                    </div>
                    <p className="mt-1.5 text-xs font-medium text-slate-100">
                      {chip.bestWeek.headline}
                    </p>
                    <p className="mt-1 text-xs text-slate-400 leading-relaxed">
                      {chip.bestWeek.detail}
                    </p>
                    {chip.bestWeek.featuredClubs.length > 0 && (
                      <p className="mt-1.5 font-mono text-[11px] text-slate-400">
                        Key Clubs: {chip.bestWeek.featuredClubs.join(', ')}
                      </p>
                    )}
                  </div>

                  {/* #2 Best Upcoming Backup Week */}
                  <div className="mt-3 pt-3 border-t border-slate-800/80">
                    <div className="flex items-baseline justify-between gap-2">
                      <span className="text-[11px] font-medium uppercase tracking-wider text-sky-400">
                        Best Upcoming Backup
                      </span>
                      <div className="flex items-baseline gap-2 font-mono tabular-nums">
                        <span className="text-xs font-bold text-slate-200">
                          GW {chip.backupWeek.gw}
                        </span>
                        <span className="text-xs text-sky-300">
                          +{formatOneDecimal(chip.backupWeek.projectedGain)} xP
                        </span>
                      </div>
                    </div>
                    <p className="mt-1 text-xs text-slate-300">
                      {chip.backupWeek.headline}
                    </p>
                    <p className="mt-0.5 text-[11px] text-slate-400 leading-relaxed">
                      {chip.backupWeek.detail}
                    </p>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* Grid: AI Transfer Planner + Captaincy Predictor */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* 1. AI Transfer Planner (1st recommendation visible free; full list Pro-gated) */}
        <section className="rounded-xl border border-slate-800 bg-[#11192C] p-5 flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between mb-4">
              <div className="flex items-center gap-2">
                <Flame className="h-4.5 w-4.5 text-emerald-400" />
                <h2 className="font-display text-base font-semibold text-white">
                  AI Transfer Planner
                </h2>
              </div>
              <span className="text-xs text-slate-400 font-mono">
                Budget £{manager.bank.toFixed(1)}m · {manager.freeTransfers} FT
              </span>
            </div>

            <div className="space-y-3">
              {transferRecs.map((rec, idx) => {
                const locked = !isPro && idx > 0;
                return (
                  <div
                    key={`${rec.outPlayer.id}-${rec.inPlayer.id}`}
                    className="relative rounded-lg border border-slate-800 bg-slate-950/75 p-3.5 overflow-hidden"
                  >
                    <div className={locked ? 'blur-sm select-none pointer-events-none' : ''}>
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2 text-sm font-semibold">
                          <TeamNewsBadge player={rec.outPlayer} compact />
                          <span className="text-rose-300">{rec.outPlayer.webName}</span>
                          <ArrowRight className="h-3.5 w-3.5 text-slate-500" />
                          <span className="text-emerald-300">{rec.inPlayer.webName}</span>
                        </div>
                        <span className="font-mono text-xs font-bold text-emerald-400 tabular-nums">
                          +{formatOneDecimal(rec.gain5Gw)} 5-GW xP
                        </span>
                      </div>
                      <p className="mt-1.5 text-xs text-slate-400">{rec.reason}</p>
                    </div>

                    {locked && (
                      <div className="absolute inset-0 flex items-center justify-center bg-slate-950/55">
                        <button
                          type="button"
                          onClick={() => onRequestPro('Full AI Transfer Planner')}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-400/40 bg-indigo-600/90 hover:bg-indigo-500 px-3 py-1.5 text-xs font-semibold text-white shadow-lg transition-colors cursor-pointer"
                        >
                          <Lock className="h-3.5 w-3.5" />
                          Unlock with Pro
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </section>

        {/* 2. Captaincy Predictor */}
        <section className="rounded-xl border border-slate-800 bg-[#11192C] p-5">
          <div className="flex items-center justify-between mb-4">
            <div className="flex items-center gap-2">
              <Crown className="h-4.5 w-4.5 text-amber-400" />
              <h2 className="font-display text-base font-semibold text-white">
                Captaincy Predictor (GW {bootstrap.nextGw})
              </h2>
            </div>
            <span className="text-xs text-slate-400">Doubled 2x xPts</span>
          </div>

          <div className="relative space-y-2.5">
            {captainCandidates.map((item, idx) => {
              const locked = !isPro && idx >= 2;
              const team = teamsById.get(item.player.teamId);
              const nextFix = getUpcomingFixturesForTeam(
                item.player.teamId,
                bootstrap.fixtures,
                teamsById,
                bootstrap.nextGw,
                1
              )[0];
              return (
                <div
                  key={item.player.id}
                  className="relative flex items-center justify-between rounded-lg border border-slate-800 bg-slate-950/75 px-3.5 py-2.5 overflow-hidden"
                >
                  <div
                    className={`flex flex-1 items-center justify-between gap-2 ${
                      locked ? 'blur-sm select-none pointer-events-none' : ''
                    }`}
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span className="font-mono text-xs font-bold text-slate-500 w-4">
                        #{idx + 1}
                      </span>
                      <TeamNewsBadge player={item.player} compact />
                      <div className="min-w-0">
                        <p className="font-medium text-sm text-white truncate">
                          {item.player.webName}{' '}
                          <span className="font-mono text-xs text-slate-400">{team?.shortName}</span>
                        </p>
                        <p className="text-[11px] text-slate-400">
                          {item.haulProb}% haul odds · {item.effectiveSafety}
                        </p>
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
                      <span className="font-mono text-sm font-bold text-emerald-400 tabular-nums">
                        {formatOneDecimal(item.doubledXpts)} xP
                      </span>
                    </div>
                  </div>
                </div>
              );
            })}

            {!isPro && (
              <div className="pt-1 flex items-center justify-between rounded-lg border border-slate-800 bg-slate-900/70 px-3.5 py-2.5">
                <span className="text-xs text-slate-300">
                  Unlock full 5-candidate Captaincy Monte Carlo simulations &amp; EO shield splits
                </span>
                <button
                  type="button"
                  onClick={() => onRequestPro('Captaincy Predictor & Haul Simulations')}
                  className="inline-flex items-center gap-1.5 rounded-md border border-indigo-400/40 bg-indigo-600/90 hover:bg-indigo-500 px-3 py-1 text-xs font-semibold text-white transition-colors whitespace-nowrap ml-3 cursor-pointer"
                >
                  <Lock className="h-3 w-3" />
                  Unlock Pro
                </button>
              </div>
            )}
          </div>
        </section>
      </div>

      {/* 3. 5-GW Fixture Difficulty Heatmap */}
      <section className="rounded-xl border border-slate-800 bg-[#11192C] overflow-hidden">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-800 px-5 py-4">
          <div className="flex items-center gap-2">
            <Grid3X3 className="h-4.5 w-4.5 text-sky-400" />
            <div>
              <h2 className="font-display text-base font-semibold text-white">
                5-Gameweek Fixture Difficulty Heatmap
              </h2>
              <p className="text-xs text-slate-400">
                Ranked from easiest to hardest upcoming schedule (GW {bootstrap.nextGw}–{bootstrap.nextGw + 4})
              </p>
            </div>
          </div>
          {!isPro && (
            <button
              type="button"
              onClick={() => onRequestPro('Full 20-Club Fixture Difficulty Heatmap')}
              className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-400/30 bg-indigo-600/90 hover:bg-indigo-500 px-3 py-1.5 text-xs font-semibold text-white transition-colors self-start sm:self-center cursor-pointer"
            >
              <Lock className="h-3.5 w-3.5" />
              Unlock All 20 Clubs
            </button>
          )}
        </div>

        <div className="relative overflow-x-auto">
          <table className="w-full min-w-[680px] text-left text-xs">
            <thead className="border-b border-slate-800 bg-slate-950/60 text-slate-400">
              <tr>
                <th className="sticky left-0 z-10 bg-[#0D1424] py-2.5 pl-5 pr-3 font-medium">Club</th>
                <th className="px-3 py-2.5 text-right font-medium">Avg FDR</th>
                {[0, 1, 2, 3, 4].map((offset) => (
                  <th key={offset} className="px-2 py-2.5 text-center font-mono">
                    GW {bootstrap.nextGw + offset}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70">
              {(isPro ? heatmapRows : heatmapRows.slice(0, 8)).map((row, idx) => {
                const blurRow = !isPro && idx >= 5;
                return (
                  <tr
                    key={row.team.id}
                    className={`hover:bg-slate-800/40 ${blurRow ? 'blur-[3px] select-none opacity-65' : ''}`}
                  >
                    <td className="sticky left-0 z-10 bg-[#11192C] py-2.5 pl-5 pr-3 font-medium text-white">
                      {row.team.name}{' '}
                      <span className="font-mono text-[11px] text-slate-400">
                        ({row.team.shortName})
                      </span>
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono font-semibold text-slate-200 tabular-nums">
                      {row.avgFdr.toFixed(1)}
                    </td>
                    {row.next5.map((f, fIdx) => (
                      <td key={`${row.team.id}-${f.gw}-${fIdx}`} className="px-2 py-2 text-center">
                        <FdrBadge
                          opponentShort={f.opponentShort}
                          isHome={f.isHome}
                          difficulty={f.difficulty}
                          isBlank={f.isBlank}
                        />
                      </td>
                    ))}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
};

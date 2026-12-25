import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowDownRight,
  ArrowUpRight,
  Check,
  Copy,
  Eye,
  Loader2,
  Share2,
  ShieldCheck,
  Trophy,
} from 'lucide-react';
import type { BootstrapPayload, FPLPlayer, FPLTeam, ManagerProfile } from '../types/fpl.ts';
import { computeMiniLeagueEO, evaluateLiveAutoSubs } from '../utils/fplEngine.ts';
import { buildMiniLeagueInviteWhatsAppUrl } from '../utils/shareCard.ts';
import { RivalSpyPanel } from './RivalSpyPanel.tsx';
import { LeagueStrategyPanel } from './LeagueStrategyPanel.tsx';

interface MiniLeaguesViewProps {
  bootstrap: BootstrapPayload;
  manager: ManagerProfile;
  playersById: Map<number, FPLPlayer>;
  teamsById: Map<number, FPLTeam>;
  isPro: boolean;
  onRequestPro: (featureLabel: string) => void;
  onSelectLeague: (leagueId: number) => Promise<void>;
  loadingLeague?: boolean;
  leagueError?: string | null;
}

export const MiniLeaguesView: React.FC<MiniLeaguesViewProps> = ({
  bootstrap,
  manager,
  playersById,
  teamsById,
  isPro,
  onRequestPro,
  onSelectLeague,
  loadingLeague = false,
  leagueError = null,
}) => {
  const [leagueTab, setLeagueTab] = useState<'standings' | 'strategy' | 'spy'>('standings');
  const [spyTargetRivalId, setSpyTargetRivalId] = useState<number | null>(null);
  const [showPublicQuickButtons, setShowPublicQuickButtons] = useState(false);
  const [linkCopied, setLinkCopied] = useState(false);

  const allLeagues = useMemo(() => {
    if (Array.isArray(manager.leagues) && manager.leagues.length > 0) {
      return manager.leagues;
    }
    return [
      {
        id: manager.miniLeague.id,
        name: manager.miniLeague.name,
        leagueType: 'private' as const,
        rank:
          manager.miniLeague.rivals.find((r) => r.entryId === manager.id)?.rank ?? 1,
        lastRank:
          manager.miniLeague.rivals.find((r) => r.entryId === manager.id)?.lastRank ?? 1,
        entryCount: manager.miniLeague.managerCount,
      },
    ];
  }, [manager.leagues, manager.miniLeague, manager.id]);

  const privateLeagues = useMemo(
    () => allLeagues.filter((l) => l.leagueType === 'private'),
    [allLeagues]
  );
  const publicLeagues = useMemo(
    () => allLeagues.filter((l) => l.leagueType === 'public'),
    [allLeagues]
  );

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

  const eoSorted = useMemo(
    () => Array.from(eoMap.values()).sort((a, b) => b.leagueEO - a.leagueEO),
    [eoMap]
  );

  const rankThreats = eoSorted.filter((e) => e.isRankThreat);
  const myDifferentials = eoSorted
    .filter((e) => e.ownedByUser && e.netExposure >= 25)
    .sort((a, b) => b.netExposure - a.netExposure)
    .slice(0, 4);

  const sortedRivals = [...manager.miniLeague.rivals].sort((a, b) => a.rank - b.rank);
  const leaderPts = sortedRivals[0]?.totalPoints ?? manager.overallPoints;

  const userStarterIds = useMemo(
    () => autoSubEval.effectivePicks.filter((p) => p.position <= 11).map((p) => p.playerId),
    [autoSubEval.effectivePicks]
  );
  const userCaptainId =
    autoSubEval.effectivePicks.find((p) => p.multiplier >= 2)?.playerId ??
    autoSubEval.effectivePicks.find((p) => p.isCaptain)?.playerId ??
    0;

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-xl sm:text-2xl font-bold text-white">
            Mini-Leagues &amp; Effective Ownership (EO %)
          </h1>
          <p className="text-sm text-slate-400">
            {manager.miniLeague.name} · {manager.miniLeague.rivals.length} tracked rivals · EO threats &amp; H2H Rival Spy
          </p>
        </div>

        <div className="inline-flex flex-wrap items-center rounded-lg border border-slate-800 bg-slate-950/90 p-1 self-start">
          <button
            type="button"
            onClick={() => setLeagueTab('standings')}
            className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
              leagueTab === 'standings'
                ? 'bg-slate-700 text-white font-semibold'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            Standings &amp; EO
          </button>
          <button
            type="button"
            onClick={() => setLeagueTab('strategy')}
            className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
              leagueTab === 'strategy'
                ? 'bg-emerald-500 text-slate-950 font-semibold'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            Catch &amp; Defend {!isPro ? '(Pro)' : ''}
          </button>
          <button
            type="button"
            onClick={() => setLeagueTab('spy')}
            className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
              leagueTab === 'spy'
                ? 'bg-sky-500 text-slate-950 font-semibold'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            Head-to-Head Rival Spy
          </button>
        </div>
      </div>

      {/* All Manager Leagues Switcher (Private Mini-Leagues + Public/Global Leagues) */}
      <section className="rounded-xl border border-slate-800 bg-[#11192C] p-4 space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="min-w-0">
            <h2 className="font-display text-sm font-semibold text-white">
              Your FPL Leagues ({allLeagues.length})
            </h2>
            <p className="text-xs text-slate-400">
              {privateLeagues.length} Private Mini-League{privateLeagues.length === 1 ? '' : 's'} ·{' '}
              {publicLeagues.length} Public / Global League{publicLeagues.length === 1 ? '' : 's'}
            </p>
          </div>

          <div className="flex items-center gap-2.5">
            {loadingLeague && (
              <span className="inline-flex items-center gap-1.5 text-xs text-sky-400 font-mono whitespace-nowrap">
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                Loading league…
              </span>
            )}
            <label htmlFor="league-switcher-select" className="sr-only">
              Select League
            </label>
            <select
              id="league-switcher-select"
              value={manager.miniLeague.id}
              disabled={loadingLeague}
              onChange={(e) => {
                const nextId = Number(e.target.value);
                if (nextId && nextId !== manager.miniLeague.id) {
                  onSelectLeague(nextId);
                }
              }}
              className="w-full sm:w-72 rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs font-medium text-slate-100 focus:border-sky-500 focus:outline-none cursor-pointer disabled:opacity-60"
            >
              {privateLeagues.length > 0 && (
                <optgroup label="Private Mini-Leagues">
                  {privateLeagues.map((lg) => (
                    <option key={lg.id} value={lg.id}>
                      {lg.name} {lg.rank > 0 ? `(#${lg.rank.toLocaleString()})` : ''}
                    </option>
                  ))}
                </optgroup>
              )}
              {publicLeagues.length > 0 && (
                <optgroup label="Public & Global Leagues">
                  {publicLeagues.map((lg) => (
                    <option key={lg.id} value={lg.id}>
                      {lg.name} {lg.rank > 0 ? `(#${lg.rank.toLocaleString()})` : ''}
                    </option>
                  ))}
                </optgroup>
              )}
            </select>
          </div>
        </div>

        {leagueError && (
          <div className="rounded-lg border border-rose-500/35 bg-rose-950/30 px-3 py-2 text-xs text-rose-200">
            {leagueError}
          </div>
        )}

        {/* Quick-Click Private Mini-League Switcher */}
        {privateLeagues.length > 0 && (
          <div className="flex flex-wrap gap-2 pt-1">
            {privateLeagues.map((lg) => {
              const isSelected = lg.id === manager.miniLeague.id;
              const improved = lg.rank > 0 && lg.lastRank > 0 && lg.rank <= lg.lastRank;
              return (
                <button
                  key={lg.id}
                  type="button"
                  disabled={loadingLeague}
                  onClick={() => {
                    if (!isSelected) onSelectLeague(lg.id);
                  }}
                  className={`inline-flex items-center gap-2 rounded-lg border px-3 py-1.5 text-xs transition-colors cursor-pointer disabled:opacity-60 ${
                    isSelected
                      ? 'border-sky-500/60 bg-sky-500/15 text-white font-semibold'
                      : 'border-slate-800 bg-slate-950/75 text-slate-300 hover:border-slate-700 hover:text-white'
                  }`}
                >
                  <span className="truncate max-w-[190px]">{lg.name}</span>
                  {lg.rank > 0 && (
                    <span className="inline-flex items-center gap-0.5 font-mono text-[11px] text-slate-400 tabular-nums">
                      #{lg.rank.toLocaleString()}
                      {improved ? (
                        <ArrowUpRight className="h-3 w-3 text-emerald-400" />
                      ) : (
                        <ArrowDownRight className="h-3 w-3 text-rose-400" />
                      )}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        )}

        {/* Optional Toggle for Public / Global Leagues Quick Switch */}
        {publicLeagues.length > 0 && (
          <div className="pt-1 border-t border-slate-800/70">
            <button
              type="button"
              onClick={() => setShowPublicQuickButtons((v) => !v)}
              className="text-[11px] font-medium text-slate-400 hover:text-slate-200 cursor-pointer"
            >
              {showPublicQuickButtons
                ? 'Hide Public & Global Leagues'
                : `Show ${publicLeagues.length} Public & Global Leagues (Overall, Country, Club)`}
            </button>
            {showPublicQuickButtons && (
              <div className="mt-2 flex flex-wrap gap-2">
                {publicLeagues.map((lg) => {
                  const isSelected = lg.id === manager.miniLeague.id;
                  return (
                    <button
                      key={lg.id}
                      type="button"
                      disabled={loadingLeague}
                      onClick={() => {
                        if (!isSelected) onSelectLeague(lg.id);
                      }}
                      className={`inline-flex items-center gap-2 rounded-lg border px-2.5 py-1 text-xs transition-colors cursor-pointer disabled:opacity-60 ${
                        isSelected
                          ? 'border-sky-500/60 bg-sky-500/15 text-white font-semibold'
                          : 'border-slate-800 bg-slate-950/60 text-slate-400 hover:border-slate-700 hover:text-slate-200'
                      }`}
                    >
                      <span className="truncate max-w-[180px]">{lg.name}</span>
                      {lg.rank > 0 && (
                        <span className="font-mono text-[11px] text-slate-500 tabular-nums">
                          #{lg.rank.toLocaleString()}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* Built-in Mini-League Share & Referral Bar */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 border-t border-slate-800/80 pt-3">
          <div className="text-xs text-slate-400">
            <span className="font-medium text-slate-200">
              Challenge your {manager.miniLeague.name} group
            </span>{' '}
            — share live EO, Rival Spy &amp; GW {bootstrap.nextGw} captaincy radar with your league chat.
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <a
              href={buildMiniLeagueInviteWhatsAppUrl({
                leagueName: manager.miniLeague.name,
                teamName: manager.teamName,
                nextGw: bootstrap.nextGw,
                userRank:
                  sortedRivals.find((r) => r.entryId === manager.id)?.rank ?? undefined,
              })}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/35 px-3 py-1.5 text-xs font-semibold text-emerald-300 transition-colors whitespace-nowrap"
            >
              <Share2 className="h-3.5 w-3.5" />
              Share to League WhatsApp
            </a>
            <button
              type="button"
              onClick={() => {
                const shareUrl =
                  typeof window !== 'undefined' && window.location?.origin
                    ? window.location.origin
                    : 'https://fploracle.app';
                navigator.clipboard?.writeText(shareUrl).catch(() => {});
                setLinkCopied(true);
                setTimeout(() => setLinkCopied(false), 2000);
              }}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 hover:bg-slate-800 px-3 py-1.5 text-xs font-medium text-slate-200 transition-colors whitespace-nowrap cursor-pointer"
            >
              {linkCopied ? (
                <>
                  <Check className="h-3.5 w-3.5 text-emerald-400" />
                  Link Copied
                </>
              ) : (
                <>
                  <Copy className="h-3.5 w-3.5 text-slate-400" />
                  Copy App Link
                </>
              )}
            </button>
          </div>
        </div>
      </section>

      {leagueTab === 'spy' ? (
        <RivalSpyPanel
          bootstrap={bootstrap}
          manager={manager}
          playersById={playersById}
          teamsById={teamsById}
          userStarterIds={userStarterIds}
          userCaptainId={userCaptainId}
          initialRivalId={spyTargetRivalId}
        />
      ) : leagueTab === 'strategy' ? (
        <LeagueStrategyPanel
          bootstrap={bootstrap}
          manager={manager}
          playersById={playersById}
          teamsById={teamsById}
          userStarterIds={userStarterIds}
          userCaptainId={userCaptainId}
          isPro={isPro}
          onRequestPro={onRequestPro}
        />
      ) : (
        <>

      {/* Rank Threat vs Differential Gauge Cards */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <section className="rounded-xl border border-rose-500/35 bg-rose-950/20 p-4">
          <div className="flex items-center justify-between mb-3">
            <div className="flex items-center gap-2 text-rose-300">
              <AlertTriangle className="h-4 w-4" />
              <h2 className="font-display text-sm font-semibold">
                League Rank Threats (EO &gt; 100%)
              </h2>
            </div>
            <span className="font-mono text-xs text-rose-200 tabular-nums">
              {rankThreats.length} active
            </span>
          </div>

          {rankThreats.length === 0 ? (
            <p className="text-xs text-slate-400">
              No unowned or non-captained player exceeds 100% EO in your mini-league this Gameweek.
            </p>
          ) : (
            <div className="space-y-2">
              {rankThreats.map((item) => {
                const p = playersById.get(item.playerId);
                if (!p) return null;
                const team = teamsById.get(p.teamId);
                return (
                  <div
                    key={item.playerId}
                    className="flex items-center justify-between rounded-lg border border-rose-500/30 bg-slate-950/80 px-3 py-2 text-xs"
                  >
                    <div>
                      <span className="font-semibold text-white">{p.webName}</span>{' '}
                      <span className="font-mono text-slate-400">{team?.shortName}</span>
                      <span className="ml-2 text-rose-300">
                        {!item.ownedByUser ? 'Unowned' : 'Not Captained'}
                      </span>
                    </div>
                    <div className="flex items-center gap-2 font-mono tabular-nums">
                      <span className="text-rose-300 font-bold">{Math.round(item.leagueEO)}% EO</span>
                      <span className="text-slate-400">({Math.round(item.netExposure)}%)</span>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        <section className="rounded-xl border border-emerald-500/30 bg-emerald-950/15 p-4">
          <div className="flex items-center justify-between mb-3">
            <div className="flex items-center gap-2 text-emerald-300">
              <ShieldCheck className="h-4 w-4" />
              <h2 className="font-display text-sm font-semibold">
                Your Biggest Rank Climbers (Positive Net EO)
              </h2>
            </div>
            <span className="font-mono text-xs text-emerald-200 tabular-nums">Top 4</span>
          </div>

          <div className="space-y-2">
            {myDifferentials.map((item) => {
              const p = playersById.get(item.playerId);
              if (!p) return null;
              const team = teamsById.get(p.teamId);
              return (
                <div
                  key={item.playerId}
                  className="flex items-center justify-between rounded-lg border border-emerald-500/25 bg-slate-950/80 px-3 py-2 text-xs"
                >
                  <div>
                    <span className="font-semibold text-white">{p.webName}</span>{' '}
                    <span className="font-mono text-slate-400">{team?.shortName}</span>
                    {item.captainedByUser && (
                      <span className="ml-1.5 rounded bg-emerald-500 px-1 py-0.5 font-mono text-[10px] font-bold text-slate-950">
                        C
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-2 font-mono tabular-nums">
                    <span className="text-slate-300">{Math.round(item.leagueEO)}% EO</span>
                    <span className="font-bold text-emerald-400">+{Math.round(item.netExposure)}%</span>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      </div>

      {/* Synced Mini-League Standings Table (sticky Rank column on mobile) */}
      <section className="rounded-xl border border-slate-800 bg-[#11192C] overflow-hidden">
        <div className="flex items-center justify-between border-b border-slate-800 px-4 py-3">
          <div className="flex items-center gap-2">
            <Trophy className="h-4 w-4 text-amber-400" />
            <h2 className="font-display text-sm font-semibold text-white">
              Live Mini-League Standings
            </h2>
          </div>
          <span className="text-xs text-slate-400">GW {bootstrap.currentGw} Live</span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full min-w-[680px] text-left text-sm">
            <thead className="border-b border-slate-800 bg-slate-950/60 text-xs text-slate-400">
              <tr>
                <th className="sticky left-0 z-10 bg-[#0D1424] py-3 pl-4 pr-3 font-medium">
                  Rank &amp; Manager
                </th>
                <th className="px-3 py-3 font-medium">Captain</th>
                <th className="px-3 py-3 font-medium">Chip</th>
                <th className="px-3 py-3 text-right font-medium">GW {bootstrap.currentGw}</th>
                <th className="px-3 py-3 text-right font-medium">Total</th>
                <th className="px-3 py-3 text-right font-medium">Gap to 1st</th>
                <th className="px-3 py-3 text-right font-medium">H2H</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70">
              {sortedRivals.map((rival) => {
                const isUser = rival.entryId === manager.id;
                const cap = playersById.get(rival.captainId);
                const improved = rival.rank <= rival.lastRank;
                const gap = rival.totalPoints - leaderPts;
                return (
                  <tr
                    key={rival.entryId}
                    className={`hover:bg-slate-800/40 ${isUser ? 'bg-sky-500/10' : ''}`}
                  >
                    <td className="sticky left-0 z-10 bg-[#11192C] py-2.5 pl-4 pr-3">
                      <div className="flex items-center gap-2.5">
                        <span className="font-mono text-xs font-bold text-slate-300 w-5 tabular-nums">
                          #{rival.rank}
                        </span>
                        {improved ? (
                          <ArrowUpRight className="h-3.5 w-3.5 text-emerald-400 shrink-0" />
                        ) : (
                          <ArrowDownRight className="h-3.5 w-3.5 text-rose-400 shrink-0" />
                        )}
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <span className="font-medium text-white truncate">{rival.teamName}</span>
                            {isUser && (
                              <span className="font-mono text-[10px] font-semibold text-sky-400">
                                YOU
                              </span>
                            )}
                          </div>
                          <span className="text-xs text-slate-400">{rival.managerName}</span>
                        </div>
                      </div>
                    </td>
                    <td className="px-3 py-2.5 text-xs font-medium text-slate-200">
                      {cap?.webName ?? '—'}
                    </td>
                    <td className="px-3 py-2.5 text-xs font-mono text-slate-400">
                      {rival.activeChip === '3xc'
                        ? 'Triple (C)'
                        : rival.activeChip ?? '—'}
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono font-semibold text-emerald-400 tabular-nums">
                      {rival.gwPoints}
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono font-bold text-white tabular-nums">
                      {rival.totalPoints.toLocaleString()}
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono text-xs text-slate-400 tabular-nums">
                      {gap === 0 ? 'Leader' : `${gap} pts`}
                    </td>
                    <td className="px-3 py-2.5 text-right">
                      {isUser ? (
                        <span className="text-xs text-slate-600">—</span>
                      ) : (
                        <button
                          type="button"
                          onClick={() => {
                            setSpyTargetRivalId(rival.entryId);
                            setLeagueTab('spy');
                          }}
                          className="inline-flex items-center gap-1 rounded-md border border-slate-700 bg-slate-800/80 hover:border-sky-500/50 hover:text-sky-300 px-2.5 py-1 text-xs font-medium text-slate-200 transition-colors whitespace-nowrap cursor-pointer"
                        >
                          <Eye className="h-3 w-3" />
                          Spy
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>
        </>
      )}
    </div>
  );
};

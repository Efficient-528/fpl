import React, { useMemo, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Lock,
  Plus,
  RotateCcw,
  Search,
  Sparkles,
  Trash2,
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
  buildOptimalChipDraft,
  formatPointsRange,
  formatSignedWhole,
  formatWhole,
  getUpcomingFixturesForTeam,
} from '../utils/fplEngine.ts';
import { getClubKit } from '../utils/clubColors.ts';
import { FdrBadge, SetPieceBadges, TeamNewsBadge } from './PlayerBadges.tsx';

interface WildcardBuilderViewProps {
  bootstrap: BootstrapPayload;
  manager: ManagerProfile;
  playersById: Map<number, FPLPlayer>;
  teamsById: Map<number, FPLTeam>;
  isPro: boolean;
  onRequestPro: (featureLabel: string) => void;
}

const POSITION_QUOTAS: Array<{ pos: Position; elementType: 1 | 2 | 3 | 4; limit: number }> = [
  { pos: 'GKP', elementType: 1, limit: 2 },
  { pos: 'DEF', elementType: 2, limit: 5 },
  { pos: 'MID', elementType: 3, limit: 5 },
  { pos: 'FWD', elementType: 4, limit: 3 },
];

export const WildcardBuilderView: React.FC<WildcardBuilderViewProps> = ({
  bootstrap,
  manager,
  playersById,
  teamsById,
  isPro,
  onRequestPro,
}) => {
  const [chipMode, setChipMode] = useState<'wildcard' | 'freehit'>('wildcard');
  const [draftIds, setDraftIds] = useState<number[]>(() =>
    manager.picks.map((p) => p.playerId)
  );
  const [pickerPos, setPickerPos] = useState<Position>('MID');
  const [search, setSearch] = useState('');
  const [draftNote, setDraftNote] = useState<string | null>(null);

  // Total available budget = Team Value + Bank
  const totalBudget = Number((manager.teamValue + manager.bank).toFixed(1));

  const draftPlayers = useMemo(
    () =>
      draftIds
        .map((id) => playersById.get(id))
        .filter((p): p is FPLPlayer => Boolean(p)),
    [draftIds, playersById]
  );

  const spent = useMemo(
    () => Number(draftPlayers.reduce((sum, p) => sum + p.price, 0).toFixed(1)),
    [draftPlayers]
  );
  const remainingBudget = Number((totalBudget - spent).toFixed(1));

  const clubCounts = useMemo(() => {
    const counts = new Map<number, number>();
    for (const p of draftPlayers) {
      counts.set(p.teamId, (counts.get(p.teamId) ?? 0) + 1);
    }
    return counts;
  }, [draftPlayers]);

  const overClubLimit = useMemo(
    () =>
      Array.from(clubCounts.entries())
        .filter(([, count]) => count > 3)
        .map(([tid]) => teamsById.get(tid)?.shortName ?? `T${tid}`),
    [clubCounts, teamsById]
  );

  // Projected Best XI xPts of Draft vs Current Squad
  const computeBestXiXpts = (players: FPLPlayer[]) => {
    const gkps = players.filter((p) => p.elementType === 1).sort((a, b) => b.xPts - a.xPts);
    const defs = players.filter((p) => p.elementType === 2).sort((a, b) => b.xPts - a.xPts);
    const mids = players.filter((p) => p.elementType === 3).sort((a, b) => b.xPts - a.xPts);
    const fwds = players.filter((p) => p.elementType === 4).sort((a, b) => b.xPts - a.xPts);

    const chosen: FPLPlayer[] = [];
    if (gkps[0]) chosen.push(gkps[0]);
    chosen.push(...defs.slice(0, 3), ...mids.slice(0, 2), ...fwds.slice(0, 1));
    const chosenSet = new Set(chosen.map((p) => p.id));
    const flex = [...defs, ...mids, ...fwds]
      .filter((p) => !chosenSet.has(p.id))
      .sort((a, b) => b.xPts - a.xPts)
      .slice(0, Math.max(0, 11 - chosen.length));
    const xi = [...chosen, ...flex];
    const topCap = [...xi].sort((a, b) => b.xPts - a.xPts)[0];
    const sum = xi.reduce((acc, p) => acc + p.xPts, 0) + (topCap?.xPts ?? 0);
    return { xPts: sum, captainName: topCap?.webName ?? '—' };
  };

  const currentSquadPlayers = useMemo(
    () =>
      manager.picks
        .map((p) => playersById.get(p.playerId))
        .filter((p): p is FPLPlayer => Boolean(p)),
    [manager.picks, playersById]
  );

  const currentProj = useMemo(() => computeBestXiXpts(currentSquadPlayers), [currentSquadPlayers]);
  const draftProj = useMemo(() => computeBestXiXpts(draftPlayers), [draftPlayers]);
  const xPtsDiff = draftProj.xPts - currentProj.xPts;

  const handleAutoFillOptimal = () => {
    if (!isPro) {
      onRequestPro('1-Click Wildcard & Free Hit Draft Builder');
      return;
    }

    const result = buildOptimalChipDraft({
      mode: chipMode,
      totalBudget,
      players: bootstrap.players,
      fixtures: bootstrap.fixtures,
      teamsById,
      nextGw: bootstrap.nextGw,
    });

    setDraftIds(result.draftIds);
    setDraftNote(
      chipMode === 'wildcard'
        ? `Optimal 5-GW Wildcard built within £${formatWhole(totalBudget)}m — ${result.dgwPlayerCount} DGW-horizon players, ${formatWhole(result.projected5GwXpts)} projected 5-GW xPts, Captain ${result.captainName}.`
        : `Optimal GW ${bootstrap.nextGw} Free Hit XI built within £${formatWhole(totalBudget)}m — ${result.dgwPlayerCount} DGW starters, ${formatWhole(result.projected1GwXpts)} projected xPts, Captain ${result.captainName}.`
    );
  };

  const handleAddPlayer = (player: FPLPlayer) => {
    const quota = POSITION_QUOTAS.find((q) => q.elementType === player.elementType);
    if (!quota) return;
    const currentInPos = draftPlayers.filter((p) => p.elementType === player.elementType).length;
    if (currentInPos >= quota.limit) return;
    if (draftIds.includes(player.id)) return;
    if ((clubCounts.get(player.teamId) ?? 0) >= 3) return;
    setDraftIds((prev) => [...prev, player.id]);
  };

  const handleRemovePlayer = (playerId: number) => {
    setDraftIds((prev) => prev.filter((id) => id !== playerId));
  };

  const pickerCandidates = useMemo(() => {
    const q = search.trim().toLowerCase();
    const owned = new Set(draftIds);
    return bootstrap.players
      .filter((p) => {
        if (p.position !== pickerPos) return false;
        if (owned.has(p.id)) return false;
        if (q) {
          const team = teamsById.get(p.teamId);
          return (
            p.webName.toLowerCase().includes(q) ||
            (team?.shortName.toLowerCase().includes(q) ?? false)
          );
        }
        return true;
      })
      .sort((a, b) => b.xPts - a.xPts);
  }, [bootstrap.players, pickerPos, draftIds, search, teamsById]);

  const activePosCount = draftPlayers.filter((p) => p.position === pickerPos).length;
  const activePosLimit = POSITION_QUOTAS.find((q) => q.pos === pickerPos)?.limit ?? 5;
  const isValidSquad =
    draftPlayers.length === 15 && remainingBudget >= 0 && overClubLimit.length === 0;

  return (
    <div className="space-y-5">
      {/* Top Chip Controls & Validation Summary */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 rounded-xl border border-slate-800 bg-[#11192C] p-4">
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-lg border border-slate-800 bg-slate-950/80 p-1">
            <button
              type="button"
              onClick={() => setChipMode('wildcard')}
              className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer ${
                chipMode === 'wildcard'
                  ? 'bg-emerald-500 text-slate-950 font-semibold'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              Wildcard Draft
            </button>
            <button
              type="button"
              onClick={() => setChipMode('freehit')}
              className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer ${
                chipMode === 'freehit'
                  ? 'bg-emerald-500 text-slate-950 font-semibold'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              Free Hit GW {bootstrap.nextGw}
            </button>
          </div>

          <button
            type="button"
            onClick={handleAutoFillOptimal}
            className="inline-flex items-center gap-1.5 rounded-lg bg-sky-500 hover:bg-sky-400 px-3.5 py-2 text-xs font-semibold text-slate-950 transition-colors whitespace-nowrap cursor-pointer"
          >
            {!isPro && <Lock className="h-3.5 w-3.5" />}
            <Sparkles className="h-3.5 w-3.5" />
            1-Click Optimal {chipMode === 'wildcard' ? 'Wildcard' : 'Free Hit'}
          </button>

          <button
            type="button"
            onClick={() => setDraftIds(manager.picks.map((p) => p.playerId))}
            className="inline-flex items-center gap-1.5 rounded-lg bg-slate-800/80 hover:bg-slate-700 border border-slate-700 px-3 py-2 text-xs font-medium text-slate-200 cursor-pointer"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            Load Current XI
          </button>

          <button
            type="button"
            onClick={() => setDraftIds([])}
            className="inline-flex items-center gap-1.5 rounded-lg bg-slate-800/80 hover:bg-slate-700 border border-slate-700 px-3 py-2 text-xs font-medium text-slate-200 cursor-pointer"
          >
            <Trash2 className="h-3.5 w-3.5" />
            Clear All
          </button>
        </div>

        <div className="flex items-center gap-2 text-xs font-mono">
          {isValidSquad ? (
            <span className="inline-flex items-center gap-1.5 text-emerald-400 font-semibold">
              <CheckCircle2 className="h-4 w-4" />
              Valid 15-Man Draft
            </span>
          ) : (
            <span className="inline-flex items-center gap-1.5 text-amber-300">
              <AlertCircle className="h-4 w-4" />
              {draftPlayers.length}/15 picked
              {remainingBudget < 0 ? ' · Over Budget' : ''}
              {overClubLimit.length > 0 ? ` · >3 from ${overClubLimit.join(', ')}` : ''}
            </span>
          )}
        </div>
      </div>

      {draftNote && (
        <div className="flex items-center justify-between rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-4 py-2.5 text-xs text-emerald-200">
          <span>{draftNote}</span>
          <button
            type="button"
            onClick={() => setDraftNote(null)}
            className="ml-3 text-emerald-300 hover:text-white cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Budget & Live vs Current Comparison Strip */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3 sm:gap-4">
        <div className="rounded-xl border border-slate-800 bg-[#11192C] p-4">
          <p className="text-xs text-slate-400">Draft Budget Left</p>
          <p
            className={`mt-1 font-mono text-xl font-bold tabular-nums ${
              remainingBudget < 0 ? 'text-rose-400' : 'text-white'
            }`}
          >
            £{formatWhole(remainingBudget)}m
          </p>
          <p className="mt-0.5 text-xs text-slate-400 font-mono tabular-nums">
            of £{formatWhole(totalBudget)}m total
          </p>
        </div>

        <div className="rounded-xl border border-slate-800 bg-[#11192C] p-4">
          <p className="text-xs text-slate-400">Draft Best XI xPts</p>
          <p className="mt-1 font-mono text-xl font-bold text-sky-400 tabular-nums">
            {formatPointsRange(draftProj.xPts, 'team')}
          </p>
          <p className="mt-0.5 text-xs text-slate-400 truncate">
            (C) {draftProj.captainName}
          </p>
        </div>

        <div className="rounded-xl border border-slate-800 bg-[#11192C] p-4">
          <p className="text-xs text-slate-400">Current Squad xPts</p>
          <p className="mt-1 font-mono text-xl font-bold text-slate-300 tabular-nums">
            {formatPointsRange(currentProj.xPts, 'team')}
          </p>
          <p className="mt-0.5 text-xs text-slate-400 truncate">
            (C) {currentProj.captainName}
          </p>
        </div>

        <div className="rounded-xl border border-slate-800 bg-[#11192C] p-4">
          <p className="text-xs text-slate-400">Net Chip xPts Swing</p>
          <p
            className={`mt-1 font-mono text-xl font-bold tabular-nums ${
              xPtsDiff >= 0 ? 'text-emerald-400' : 'text-rose-400'
            }`}
          >
            {formatSignedWhole(xPtsDiff)}
          </p>
          <p className="mt-0.5 text-xs text-slate-400">GW {bootstrap.nextGw} Best XI</p>
        </div>
      </div>

      {/* Main Split: 15-Man Draft Canvas + Player Pool Picker */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Left 7 cols: 15-Slot Draft Canvas grouped by Position */}
        <section className="lg:col-span-7 rounded-xl border border-slate-800 bg-[#11192C] p-4 space-y-4">
          {POSITION_QUOTAS.map(({ pos, elementType, limit }) => {
            const posPlayers = draftPlayers.filter((p) => p.elementType === elementType);
            const emptySlots = Math.max(0, limit - posPlayers.length);
            return (
              <div key={pos} className="space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-mono font-bold text-slate-300">
                    {pos} ({posPlayers.length}/{limit})
                  </span>
                  {emptySlots > 0 && (
                    <button
                      type="button"
                      onClick={() => setPickerPos(pos)}
                      className="text-sky-400 hover:underline cursor-pointer"
                    >
                      + Fill {pos}
                    </button>
                  )}
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                  {posPlayers.map((p) => {
                    const team = teamsById.get(p.teamId);
                    const kit = getClubKit(team?.shortName);
                    const nextFix = getUpcomingFixturesForTeam(
                      p.teamId,
                      bootstrap.fixtures,
                      teamsById,
                      bootstrap.nextGw,
                      1
                    )[0];
                    return (
                      <div
                        key={p.id}
                        className="relative rounded-lg border border-slate-800 bg-slate-950/80 p-2.5 overflow-hidden"
                      >
                        <div
                          className="h-1 w-full rounded-full mb-2"
                          style={{ background: `linear-gradient(90deg, ${kit.primary}, ${kit.trim})` }}
                        />
                        <div className="flex items-start justify-between gap-1">
                          <div className="flex items-center gap-1.5 min-w-0">
                            <TeamNewsBadge player={p} compact />
                            <span className="font-medium text-xs text-white truncate">
                              {p.webName}
                            </span>
                          </div>
                          <button
                            type="button"
                            onClick={() => handleRemovePlayer(p.id)}
                            aria-label={`Remove ${p.webName}`}
                            className="rounded p-0.5 text-slate-500 hover:bg-slate-800 hover:text-rose-300 cursor-pointer"
                          >
                            <X className="h-3.5 w-3.5" />
                          </button>
                        </div>
                        <div className="mt-1.5 flex items-center justify-between text-[11px] font-mono tabular-nums">
                          <span className="text-slate-400">
                            {team?.shortName} · £{formatWhole(p.price)}m
                          </span>
                          <span className="font-semibold text-sky-400">
                            {formatPointsRange(p.xPts)} xP
                          </span>
                        </div>
                        {nextFix && (
                          <div className="mt-1.5">
                            <FdrBadge
                              opponentShort={nextFix.opponentShort}
                              isHome={nextFix.isHome}
                              difficulty={nextFix.difficulty}
                              isBlank={nextFix.isBlank}
                            />
                          </div>
                        )}
                      </div>
                    );
                  })}

                  {Array.from({ length: emptySlots }).map((_, i) => (
                    <button
                      key={`empty-${pos}-${i}`}
                      type="button"
                      onClick={() => setPickerPos(pos)}
                      className={`flex flex-col items-center justify-center rounded-lg border border-dashed p-3 text-xs transition-colors cursor-pointer ${
                        pickerPos === pos
                          ? 'border-sky-400/60 bg-sky-500/10 text-sky-300'
                          : 'border-slate-700 bg-slate-950/40 text-slate-500 hover:border-slate-500 hover:text-slate-300'
                      }`}
                    >
                      <Plus className="h-4 w-4 mb-1" />
                      Add {pos}
                    </button>
                  ))}
                </div>
              </div>
            );
          })}
        </section>

        {/* Right 5 cols: Position Player Pool */}
        <section className="lg:col-span-5 rounded-xl border border-slate-800 bg-[#11192C] p-4 flex flex-col space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="font-display text-sm font-semibold text-white">
              Add {pickerPos} ({activePosCount}/{activePosLimit})
            </h3>
            <div className="inline-flex rounded-lg border border-slate-800 bg-slate-950 p-0.5">
              {(['GKP', 'DEF', 'MID', 'FWD'] as const).map((p) => (
                <button
                  key={p}
                  type="button"
                  onClick={() => setPickerPos(p)}
                  className={`rounded px-2 py-1 text-[11px] font-medium cursor-pointer ${
                    pickerPos === p ? 'bg-slate-700 text-white' : 'text-slate-400'
                  }`}
                >
                  {p}
                </button>
              ))}
            </div>
          </div>

          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={`Search ${pickerPos} or club...`}
              className="w-full rounded-lg border border-slate-700 bg-slate-950 py-2 pl-8 pr-3 text-xs text-white placeholder:text-slate-500 focus:border-sky-400 focus:outline-none"
            />
          </div>

          <div className="divide-y divide-slate-800/70 rounded-lg border border-slate-800 bg-slate-950/60 max-h-[500px] overflow-y-auto">
            {pickerCandidates.slice(0, 20).map((cand) => {
              const team = teamsById.get(cand.teamId);
              const clubFull = (clubCounts.get(cand.teamId) ?? 0) >= 3;
              const posFull = activePosCount >= activePosLimit;
              const disabled = clubFull || posFull;

              return (
                <div
                  key={cand.id}
                  className="flex items-center justify-between px-3 py-2.5 hover:bg-slate-800/40"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <TeamNewsBadge player={cand} compact />
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span className="font-medium text-xs text-white truncate">
                          {cand.webName}
                        </span>
                        <SetPieceBadges player={cand} />
                      </div>
                      <span className="font-mono text-[11px] text-slate-400 tabular-nums">
                        {team?.shortName} · £{formatWhole(cand.price)}m ·{' '}
                        <strong className="text-sky-400">{formatPointsRange(cand.xPts)} xP</strong>
                      </span>
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={disabled}
                    onClick={() => handleAddPlayer(cand)}
                    className="rounded-md border border-slate-700 bg-slate-800 hover:bg-emerald-500 hover:text-slate-950 px-2.5 py-1 text-[11px] font-semibold text-slate-200 transition-colors disabled:opacity-40 cursor-pointer shrink-0"
                  >
                    {clubFull ? 'Max 3' : posFull ? 'Full' : '+ Add'}
                  </button>
                </div>
              );
            })}
          </div>
        </section>
      </div>
    </div>
  );
};

import React, { useMemo, useState } from 'react';
import { ArrowDownRight, ArrowUpRight, Lock, Repeat } from 'lucide-react';
import type { BootstrapPayload, FPLTeam } from '../types/fpl.ts';
import { computeFixtureSwingsAndRotations, formatWhole } from '../utils/fplEngine.ts';
import { FdrBadge } from './PlayerBadges.tsx';

interface FixtureSwingRotationPanelProps {
  bootstrap: BootstrapPayload;
  teamsById: Map<number, FPLTeam>;
  isPro: boolean;
  onRequestPro: (featureLabel: string) => void;
}

function parseFixtureBadge(label: string, difficulty: number) {
  const isBlank = label === 'BGW';
  const isHome = label.includes('(H)');
  const opponentShort = label.replace('(H)', '').replace('(A)', '').trim() || 'PL';
  const clampedDiff = Math.max(1, Math.min(5, Math.round(difficulty))) as 1 | 2 | 3 | 4 | 5;
  return { opponentShort, isHome, isBlank, difficulty: clampedDiff };
}

export const FixtureSwingRotationPanel: React.FC<FixtureSwingRotationPanelProps> = ({
  bootstrap,
  teamsById,
  isPro,
  onRequestPro,
}) => {
  const [rotPos, setRotPos] = useState<'DEF' | 'GKP'>('DEF');

  const data = useMemo(
    () =>
      computeFixtureSwingsAndRotations({
        teams: bootstrap.teams,
        fixtures: bootstrap.fixtures,
        players: bootstrap.players,
        teamsById,
        nextGw: bootstrap.nextGw,
      }),
    [bootstrap.teams, bootstrap.fixtures, bootstrap.players, teamsById, bootstrap.nextGw]
  );

  const activePairs = rotPos === 'DEF' ? data.defPairs : data.gkpPairs;

  return (
    <div className="space-y-5">
      {/* 1. Fixture Swing Radar (2 GWs Ahead) */}
      <section className="rounded-xl border border-slate-800/90 bg-[#11192C] p-5 space-y-4">
        <div>
          <h2 className="font-display text-base font-bold text-white">
            Fixture Swing Radar (Turning at GW {bootstrap.nextGw + 2})
          </h2>
          <p className="text-xs text-slate-400">
            Clubs flipping from tough to easy runs 2 Gameweeks early — buy before prices surge, sell before red runs start
          </p>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {/* Green Swings — Buy Early */}
          <div className="rounded-lg border border-slate-800 bg-slate-950/60 p-4 space-y-3">
            <div className="flex items-center justify-between">
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-400">
                <ArrowUpRight className="h-4 w-4" />
                Turning Green — Buy Window (GW {bootstrap.nextGw + 2}–{bootstrap.nextGw + 5})
              </span>
              <span className="font-mono text-xs text-slate-500">Top target</span>
            </div>

            {data.greenSwings.length === 0 ? (
              <p className="text-xs text-slate-400">No sharp green fixture swings detected in the next 6 GWs.</p>
            ) : (
              <div className="divide-y divide-slate-800/80">
                {data.greenSwings.map((swing, idx) => {
                  const locked = !isPro && idx > 0;
                  return (
                    <div
                      key={swing.team.id}
                      className={`py-2.5 first:pt-0 last:pb-0 space-y-2 ${
                        locked ? 'blur-sm select-none pointer-events-none' : ''
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <div className="min-w-0">
                          <span className="font-semibold text-white">{swing.team.name}</span>{' '}
                          <span className="font-mono text-slate-400">
                            FDR {formatWhole(swing.currentWindowFdr)} → {formatWhole(swing.upcomingWindowFdr)}
                          </span>
                        </div>
                        {swing.topTarget && (
                          <span className="font-mono text-emerald-400 shrink-0 tabular-nums">
                            {swing.topTarget.webName} · £{formatWhole(swing.topTarget.price)}m
                          </span>
                        )}
                      </div>
                      <div className="flex items-center gap-1.5 flex-wrap">
                        {swing.upcomingFixtures.map((f) => {
                          const b = parseFixtureBadge(f.label, f.difficulty);
                          return (
                            <FdrBadge
                              key={`${swing.team.id}-${f.gw}`}
                              opponentShort={b.opponentShort}
                              isHome={b.isHome}
                              difficulty={b.difficulty}
                              isBlank={b.isBlank}
                            />
                          );
                        })}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Red Swings — Sell Early */}
          <div className="rounded-lg border border-slate-800 bg-slate-950/60 p-4 space-y-3">
            <div className="flex items-center justify-between">
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-rose-400">
                <ArrowDownRight className="h-4 w-4" />
                Turning Red — Exit Window (GW {bootstrap.nextGw + 2}–{bootstrap.nextGw + 5})
              </span>
              <span className="font-mono text-xs text-slate-500">Key asset</span>
            </div>

            {data.redSwings.length === 0 ? (
              <p className="text-xs text-slate-400">No sharp red fixture turns detected in the next 6 GWs.</p>
            ) : (
              <div className="divide-y divide-slate-800/80">
                {data.redSwings.map((swing, idx) => {
                  const locked = !isPro && idx > 0;
                  return (
                    <div
                      key={swing.team.id}
                      className={`py-2.5 first:pt-0 last:pb-0 space-y-2 ${
                        locked ? 'blur-sm select-none pointer-events-none' : ''
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <div className="min-w-0">
                          <span className="font-semibold text-white">{swing.team.name}</span>{' '}
                          <span className="font-mono text-slate-400">
                            FDR {formatWhole(swing.currentWindowFdr)} → {formatWhole(swing.upcomingWindowFdr)}
                          </span>
                        </div>
                        {swing.topTarget && (
                          <span className="font-mono text-rose-300 shrink-0 tabular-nums">
                            {swing.topTarget.webName} · £{formatWhole(swing.topTarget.price)}m
                          </span>
                        )}
                      </div>
                      <div className="flex items-center gap-1.5 flex-wrap">
                        {swing.upcomingFixtures.map((f) => {
                          const b = parseFixtureBadge(f.label, f.difficulty);
                          return (
                            <FdrBadge
                              key={`${swing.team.id}-${f.gw}`}
                              opponentShort={b.opponentShort}
                              isHome={b.isHome}
                              difficulty={b.difficulty}
                              isBlank={b.isBlank}
                            />
                          );
                        })}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </section>

      {/* 2. Best Rotating Defender & Goalkeeper Pairs */}
      <section className="rounded-xl border border-slate-800/90 bg-[#11192C] p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-base font-bold text-white flex items-center gap-2">
              <Repeat className="h-4 w-4 text-sky-400 shrink-0" />
              Best Rotating Budget Pairs (Next 6 GWs)
            </h2>
            <p className="text-xs text-slate-400">
              Affordable alternating pairs that keep a green/home matchup on your pitch every week
            </p>
          </div>

          <div className="inline-flex items-center rounded-lg border border-slate-800 bg-slate-950/90 p-1 self-start">
            <button
              type="button"
              onClick={() => setRotPos('DEF')}
              className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                rotPos === 'DEF'
                  ? 'bg-sky-500 text-slate-950 font-semibold'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              Defenders (DEF)
            </button>
            <button
              type="button"
              onClick={() => setRotPos('GKP')}
              className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                rotPos === 'GKP'
                  ? 'bg-sky-500 text-slate-950 font-semibold'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              Goalkeepers (GKP)
            </button>
          </div>
        </div>

        <div className="divide-y divide-slate-800/80">
          {activePairs.map((pair, idx) => {
            const locked = !isPro && idx > 0;
            return (
              <div
                key={`${pair.playerA.id}-${pair.playerB.id}`}
                className={`py-3.5 first:pt-0 last:pb-0 space-y-2.5 ${
                  locked ? 'blur-sm select-none pointer-events-none' : ''
                }`}
              >
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
                  <div>
                    <span className="font-semibold text-white">
                      {pair.playerA.webName} ({pair.teamA.shortName}) + {pair.playerB.webName} ({pair.teamB.shortName})
                    </span>
                    <span className="ml-2 font-mono text-slate-400 tabular-nums">
                      £{formatWhole(pair.combinedPrice)}m combined
                    </span>
                  </div>
                  <div className="flex items-center gap-3 font-mono tabular-nums">
                    <span className="text-emerald-400 font-semibold">
                      {pair.greenWeeksCount}/6 easy GWs
                    </span>
                    <span className="text-slate-400">
                      Avg FDR {formatWhole(pair.avgBestFdr)}
                    </span>
                  </div>
                </div>

                <div className="grid grid-cols-3 sm:grid-cols-6 gap-2">
                  {pair.schedule.map((slot) => {
                    const b = parseFixtureBadge(slot.opponentLabel, slot.difficulty);
                    return (
                      <div
                        key={`${pair.playerA.id}-${pair.playerB.id}-${slot.gw}`}
                        className="rounded-lg border border-slate-800/80 bg-slate-950/60 p-2 text-center space-y-1"
                      >
                        <p className="font-mono text-[10px] text-slate-400">
                          GW {slot.gw} · {slot.chosenTeamShort}
                        </p>
                        <div className="flex justify-center">
                          <FdrBadge
                            opponentShort={b.opponentShort}
                            isHome={b.isHome}
                            difficulty={b.difficulty}
                            isBlank={b.isBlank}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>

        {!isPro && activePairs.length > 1 && (
          <div className="border-t border-slate-800 pt-3 flex items-center justify-between gap-2 text-xs">
            <span className="text-slate-400">
              Unlock all top fixture swings &amp; rotating budget pairs
            </span>
            <button
              type="button"
              onClick={() => onRequestPro('Fixture Swing & Rotating Pairs Finder')}
              className="inline-flex items-center gap-1 rounded-md border border-indigo-400/40 bg-indigo-600/90 hover:bg-indigo-500 px-3 py-1.5 text-xs font-semibold text-white whitespace-nowrap cursor-pointer"
            >
              <Lock className="h-3.5 w-3.5" />
              Unlock Pro
            </button>
          </div>
        )}
      </section>
    </div>
  );
};

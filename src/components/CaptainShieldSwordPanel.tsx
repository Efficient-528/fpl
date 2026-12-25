import React, { useMemo, useState } from 'react';
import { Lock, Shield, Swords } from 'lucide-react';
import type { BootstrapPayload, FPLPlayer, FPLTeam, ManagerProfile } from '../types/fpl.ts';
import { computeCaptainShieldSword, formatPointsRange, formatSignedWhole, formatWhole } from '../utils/fplEngine.ts';

interface CaptainShieldSwordPanelProps {
  bootstrap: BootstrapPayload;
  manager: ManagerProfile;
  playersById: Map<number, FPLPlayer>;
  teamsById: Map<number, FPLTeam>;
  isPro: boolean;
  onRequestPro: (featureLabel: string) => void;
}

export const CaptainShieldSwordPanel: React.FC<CaptainShieldSwordPanelProps> = ({
  bootstrap,
  manager,
  playersById,
  teamsById,
  isPro,
  onRequestPro,
}) => {
  const squadAttackers = useMemo(() => {
    const owned = manager.picks
      .map((pk) => playersById.get(pk.playerId))
      .filter((p): p is FPLPlayer => Boolean(p && p.elementType >= 2));
    return owned.sort((a, b) => b.xPts - a.xPts);
  }, [manager.picks, playersById]);

  // Default Shield = highest ownership starter; Default Sword = highest xPts lower-ownership option
  const defaultShieldId = useMemo(() => {
    const byOwnership = [...squadAttackers].sort(
      (a, b) => b.selectedByPercent - a.selectedByPercent || b.xPts - a.xPts
    );
    return byOwnership[0]?.id ?? bootstrap.players[0]?.id ?? 0;
  }, [squadAttackers, bootstrap.players]);

  const defaultSwordId = useMemo(() => {
    const diff = squadAttackers.find((p) => p.id !== defaultShieldId);
    return diff?.id ?? bootstrap.players.find((p) => p.id !== defaultShieldId)?.id ?? 0;
  }, [squadAttackers, defaultShieldId, bootstrap.players]);

  const [shieldId, setShieldId] = useState<number>(defaultShieldId);
  const [swordId, setSwordId] = useState<number>(defaultSwordId);

  const shieldPlayer = playersById.get(shieldId) ?? playersById.get(defaultShieldId) ?? null;
  const swordPlayer = playersById.get(swordId) ?? playersById.get(defaultSwordId) ?? null;

  const comparison = useMemo(() => {
    if (!shieldPlayer || !swordPlayer) return null;
    return computeCaptainShieldSword({
      shield: shieldPlayer,
      sword: swordPlayer,
      fixtures: bootstrap.fixtures,
      teamsById,
      nextGw: bootstrap.nextGw,
    });
  }, [shieldPlayer, swordPlayer, bootstrap.fixtures, teamsById, bootstrap.nextGw]);

  const selectablePool = useMemo(() => {
    const map = new Map<number, FPLPlayer>();
    for (const p of squadAttackers) map.set(p.id, p);
    for (const p of [...bootstrap.players].sort((a, b) => b.xPts - a.xPts).slice(0, 15)) {
      map.set(p.id, p);
    }
    return Array.from(map.values()).sort((a, b) => b.xPts - a.xPts);
  }, [squadAttackers, bootstrap.players]);

  if (!comparison) return null;

  const verdictTone =
    comparison.verdict === 'Sword High-Upside Punt'
      ? 'text-emerald-400'
      : comparison.verdict === 'Shield Safe Hold'
      ? 'text-sky-400'
      : 'text-amber-300';

  return (
    <section className="rounded-xl border border-slate-800/90 bg-[#11192C] p-5 space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div>
          <h2 className="font-display text-base font-bold text-white flex items-center gap-2">
            <Swords className="h-4 w-4 text-emerald-400 shrink-0" />
            Captaincy Shield vs. Sword Calculator
          </h2>
          <p className="text-xs text-slate-400">
            Compare safe template ownership (Shield) against a low-EO differential (Sword) for GW {bootstrap.nextGw}
          </p>
        </div>
        <span className={`font-mono text-xs font-semibold ${verdictTone}`}>
          {comparison.verdict}
        </span>
      </div>

      {/* Player Selectors */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div className="rounded-lg border border-slate-800 bg-slate-950/60 p-3.5 space-y-2">
          <div className="flex items-center justify-between">
            <label htmlFor="shield-cap-select" className="inline-flex items-center gap-1.5 text-xs font-semibold text-sky-400">
              <Shield className="h-3.5 w-3.5" />
              Shield Captain (Safe Template)
            </label>
            <span className="font-mono text-xs text-slate-400 tabular-nums">
              ~{comparison.shieldEoPct}% EO
            </span>
          </div>
          <select
            id="shield-cap-select"
            value={shieldPlayer?.id ?? ''}
            onChange={(e) => {
              if (!isPro) {
                onRequestPro('Custom Captaincy Shield vs. Sword Pairings');
                return;
              }
              setShieldId(Number(e.target.value));
            }}
            className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-white focus:border-sky-500 focus:outline-none"
          >
            {selectablePool.map((p) => (
              <option key={p.id} value={p.id}>
                {p.webName} ({teamsById.get(p.teamId)?.shortName}) · {formatWhole(p.selectedByPercent)}% TSB · {formatPointsRange(p.xPts * 2)} xP
              </option>
            ))}
          </select>
          <div className="flex items-center justify-between text-xs font-mono tabular-nums pt-1">
            <span className="text-slate-400">{comparison.shieldTeam} vs {comparison.shieldFixture}</span>
            <span className="font-bold text-white">{formatPointsRange(comparison.shieldDoubledXpts)} xP (2x)</span>
          </div>
        </div>

        <div className="rounded-lg border border-slate-800 bg-slate-950/60 p-3.5 space-y-2">
          <div className="flex items-center justify-between">
            <label htmlFor="sword-cap-select" className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-400">
              <Swords className="h-3.5 w-3.5" />
              Sword Captain (Differential)
            </label>
            <span className="font-mono text-xs text-slate-400 tabular-nums">
              ~{comparison.swordEoPct}% EO
            </span>
          </div>
          <select
            id="sword-cap-select"
            value={swordPlayer?.id ?? ''}
            onChange={(e) => {
              if (!isPro) {
                onRequestPro('Custom Captaincy Shield vs. Sword Pairings');
                return;
              }
              setSwordId(Number(e.target.value));
            }}
            className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-white focus:border-emerald-500 focus:outline-none"
          >
            {selectablePool.map((p) => (
              <option key={p.id} value={p.id}>
                {p.webName} ({teamsById.get(p.teamId)?.shortName}) · {formatWhole(p.selectedByPercent)}% TSB · {formatPointsRange(p.xPts * 2)} xP
              </option>
            ))}
          </select>
          <div className="flex items-center justify-between text-xs font-mono tabular-nums pt-1">
            <span className="text-slate-400">{comparison.swordTeam} vs {comparison.swordFixture}</span>
            <span className="font-bold text-emerald-400">{formatPointsRange(comparison.swordDoubledXpts)} xP (2x)</span>
          </div>
        </div>
      </div>

      {/* Rank Swing Outcomes */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 border-t border-slate-800/80 pt-3.5">
        <div>
          <p className="text-xs text-slate-400">If Sword Hauls &amp; Shield Blanks</p>
          <p className="mt-0.5 font-mono text-lg font-bold text-emerald-400 tabular-nums">
            +{comparison.swordHaulRankGain} net pts
          </p>
          <p className="text-[11px] text-slate-500">Green-arrow swing vs mini-league</p>
        </div>

        <div>
          <p className="text-xs text-slate-400">If Shield Hauls &amp; Sword Blanks</p>
          <p className="mt-0.5 font-mono text-lg font-bold text-rose-400 tabular-nums">
            -{comparison.shieldHaulRankDrop} net pts
          </p>
          <p className="text-[11px] text-slate-500">Rank pain for fading {comparison.shield.webName}</p>
        </div>

        <div>
          <p className="text-xs text-slate-400">Expected Edge (Sword vs Shield)</p>
          <p
            className={`mt-0.5 font-mono text-lg font-bold tabular-nums ${
              comparison.expectedEdgeForSword >= 0 ? 'text-emerald-400' : 'text-sky-400'
            }`}
          >
            {formatSignedWhole(comparison.expectedEdgeForSword)} xP
          </p>
          <p className="text-[11px] text-slate-500">GW {bootstrap.nextGw} doubled projection</p>
        </div>
      </div>

      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-t border-slate-800/80 pt-3 text-xs">
        <p className="text-slate-300">{comparison.summary}</p>
        {!isPro && (
          <button
            type="button"
            onClick={() => onRequestPro('Custom Captaincy Shield vs. Sword Calculator')}
            className="inline-flex items-center gap-1 rounded-md border border-indigo-400/40 bg-indigo-600/90 hover:bg-indigo-500 px-2.5 py-1 text-xs font-semibold text-white whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Lock className="h-3 w-3" />
            Unlock Custom Pairings
          </button>
        )}
      </div>
    </section>
  );
};

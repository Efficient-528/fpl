import React from 'react';
import type { FPLPlayer } from '../types/fpl.ts';

interface TeamNewsBadgeProps {
  player: FPLPlayer;
  compact?: boolean;
}

/**
 * Deadline-Day Team News & Injury Badge:
 * - Fit ('a'): compact emerald dot with tooltip
 * - Doubtful ('d'): amber 75% / 50% / 25% badge with hover tooltip showing exact FPL news string
 * - Injured / Suspended ('i' | 's' | 'u'): red ! badge with hover tooltip showing exact FPL news string
 */
export const TeamNewsBadge: React.FC<TeamNewsBadgeProps> = ({ player, compact = false }) => {
  const newsText =
    player.news?.trim() ||
    (player.status === 'a'
      ? 'Available and fit to play'
      : player.status === 's'
      ? 'Suspended for next fixture'
      : player.status === 'i'
      ? 'Injured — unavailable'
      : 'Fitness doubt for next round');

  if (player.status === 'a' && (player.chanceOfPlayingNextRound === null || player.chanceOfPlayingNextRound === 100)) {
    return (
      <span
        className="group relative inline-flex items-center shrink-0"
        title={newsText}
        aria-label={newsText}
      >
        <span className="h-2 w-2 rounded-full bg-emerald-400/90 ring-2 ring-emerald-500/20" />
        <span className="pointer-events-none absolute bottom-full left-1/2 z-40 mb-1.5 hidden w-44 -translate-x-1/2 rounded-md border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-[11px] font-normal text-slate-200 shadow-xl group-hover:block">
          {newsText}
        </span>
      </span>
    );
  }

  if (player.status === 'd') {
    const pct = player.chanceOfPlayingNextRound ?? 75;
    return (
      <span
        className="group relative inline-flex items-center shrink-0"
        title={newsText}
        aria-label={`Doubtful ${pct}%: ${newsText}`}
      >
        <span
          className={`inline-flex items-center justify-center rounded border border-amber-500/40 bg-amber-500/20 font-mono font-semibold text-amber-300 ${
            compact ? 'px-1 py-0 text-[10px] leading-4' : 'px-1.5 py-0.5 text-[10px] leading-none'
          }`}
        >
          {pct}%
        </span>
        <span className="pointer-events-none absolute bottom-full left-1/2 z-40 mb-1.5 hidden w-56 -translate-x-1/2 rounded-md border border-amber-500/40 bg-slate-950 px-2.5 py-1.5 text-[11px] font-normal text-amber-100 shadow-xl group-hover:block">
          <span className="block font-semibold text-amber-300 mb-0.5">Doubtful ({pct}%)</span>
          {newsText}
        </span>
      </span>
    );
  }

  // Injured ('i'), Suspended ('s'), or Unavailable ('u')
  const label = player.status === 's' ? 'Suspended' : 'Injured';
  return (
    <span
      className="group relative inline-flex items-center shrink-0"
      title={newsText}
      aria-label={`${label}: ${newsText}`}
    >
      <span
        className={`inline-flex items-center justify-center rounded border border-rose-500/50 bg-rose-500/25 font-mono font-bold text-rose-300 ${
          compact ? 'h-4 w-4 text-[10px]' : 'h-4.5 w-4.5 text-[11px]'
        }`}
      >
        !
      </span>
      <span className="pointer-events-none absolute bottom-full left-1/2 z-40 mb-1.5 hidden w-56 -translate-x-1/2 rounded-md border border-rose-500/40 bg-slate-950 px-2.5 py-1.5 text-[11px] font-normal text-rose-100 shadow-xl group-hover:block">
        <span className="block font-semibold text-rose-300 mb-0.5">{label}</span>
        {newsText}
      </span>
    </span>
  );
};

/**
 * Set-Piece & Penalty Taker micro-badges (PK1, FK1, CK1)
 */
export const SetPieceBadges: React.FC<{ player: FPLPlayer }> = ({ player }) => {
  const badges: Array<{ code: string; label: string; cls: string }> = [];
  if (player.penaltiesOrder === 1) {
    badges.push({
      code: 'PK1',
      label: 'First-choice penalty taker',
      cls: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30',
    });
  }
  if (player.directFreekicksOrder === 1) {
    badges.push({
      code: 'FK1',
      label: 'First-choice direct free-kick taker',
      cls: 'bg-sky-500/15 text-sky-300 border-sky-500/30',
    });
  }
  if (player.cornersOrder === 1) {
    badges.push({
      code: 'CK1',
      label: 'First-choice corner & indirect FK taker',
      cls: 'bg-amber-500/15 text-amber-300 border-amber-500/30',
    });
  }

  if (badges.length === 0) return null;

  return (
    <span className="inline-flex items-center gap-1 shrink-0">
      {badges.map((b) => (
        <span
          key={b.code}
          title={b.label}
          className={`inline-flex items-center rounded border px-1 py-0.5 font-mono text-[10px] font-semibold leading-none tracking-tight ${b.cls}`}
        >
          {b.code}
        </span>
      ))}
    </span>
  );
};

/**
 * High-contrast color-coded Fixture Difficulty Rating (FDR) pill:
 * - FDR 1 & 2: Emerald green
 * - FDR 3: Neutral slate
 * - FDR 4: Rose/red
 * - FDR 5: Deep crimson
 */
interface FdrBadgeProps {
  opponentShort: string;
  isHome?: boolean;
  difficulty: 1 | 2 | 3 | 4 | 5;
  isBlank?: boolean;
  showDifficultyNumber?: boolean;
}

export const FdrBadge: React.FC<FdrBadgeProps> = ({
  opponentShort,
  isHome = true,
  difficulty,
  isBlank = false,
  showDifficultyNumber = false,
}) => {
  if (isBlank) {
    return (
      <span className="inline-flex items-center justify-center rounded border border-rose-500/40 bg-rose-950/60 px-2 py-0.5 font-mono text-xs font-semibold text-rose-300 whitespace-nowrap">
        BGW
      </span>
    );
  }

  let colorClass = 'bg-slate-700/60 text-slate-200 border border-slate-600/40';
  if (difficulty <= 2) {
    colorClass = 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/30';
  } else if (difficulty === 4) {
    colorClass = 'bg-rose-500/20 text-rose-300 border border-rose-500/30';
  } else if (difficulty >= 5) {
    colorClass = 'bg-red-900/50 text-red-200 border border-red-500/50';
  }

  const venue = isHome ? '(H)' : '(A)';
  return (
    <span
      className={`inline-flex items-center gap-1 rounded px-2 py-0.5 text-xs font-semibold whitespace-nowrap tabular-nums ${colorClass}`}
      title={`Fixture Difficulty Rating ${difficulty}`}
    >
      <span>{opponentShort}</span>
      <span className="opacity-80 text-[11px]">{venue}</span>
      {showDifficultyNumber && <span className="font-mono text-[10px] opacity-75">·{difficulty}</span>}
    </span>
  );
};

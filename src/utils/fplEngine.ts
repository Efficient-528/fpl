import type {
  AutoSubEvaluation,
  AutoSubMove,
  BgwDgwMatrixResult,
  FPLEvent,
  FPLFixture,
  FPLPlayer,
  FPLTeam,
  GameweekHistoryEntry,
  ManagerProfile,
  MiniLeagueData,
  PlayerEOMetric,
  SquadPick,
} from '../types/fpl.ts';

/**
 * Dynamically derives the active FPL season string (e.g. "2025/26" or "2026/27")
 * from bootstrap-static events timestamps — never hardcoded.
 */
export function deriveSeasonLabel(events: FPLEvent[]): string {
  if (!events || events.length === 0) {
    const now = new Date();
    const startYear = now.getMonth() >= 7 ? now.getFullYear() : now.getFullYear() - 1;
    return `${startYear}/${String((startYear + 1) % 100).padStart(2, '0')}`;
  }
  const gw1 = events.find((e) => e.id === 1) ?? events[0];
  const gw38 = events.find((e) => e.id === 38) ?? events[events.length - 1];
  const startDate = new Date(gw1.deadlineTime);
  const endDate = new Date(gw38.deadlineTime);

  if (!Number.isNaN(startDate.getTime()) && !Number.isNaN(endDate.getTime())) {
    const startYear = startDate.getUTCFullYear();
    const endYear = endDate.getUTCFullYear() > startYear ? endDate.getUTCFullYear() : startYear + 1;
    return `${startYear}/${String(endYear % 100).padStart(2, '0')}`;
  }

  const now = new Date();
  const startYear = now.getMonth() >= 7 ? now.getFullYear() : now.getFullYear() - 1;
  return `${startYear}/${String((startYear + 1) % 100).padStart(2, '0')}`;
}

/**
 * Formats numeric values as clean whole numbers (no decimals, no "-0").
 */
export function formatWhole(value: number | string | null | undefined): string {
  const num = typeof value === 'string' ? Number.parseFloat(value) : Number(value ?? 0);
  if (!Number.isFinite(num)) return '0';
  const rounded = Math.round(num);
  return String(Object.is(rounded, -0) ? 0 : rounded);
}

/**
 * Formats Form, epNext, and xPts as crisp whole numbers across the UI.
 */
export function formatOneDecimal(value: number | string | null | undefined): string {
  return formatWhole(value);
}

/**
 * Formats projected points as a clean whole-number range with zero decimals.
 * - 'player': e.g. 7.8 -> "6–10", 4.2 -> "3–5", Captain 15.6 -> "12–20", 0 -> "0"
 * - 'team':   e.g. 67.4 -> "61–73" (~±9% squad variance, min ±4 pts)
 */
export function formatPointsRange(
  value: number | string | null | undefined,
  scope: 'player' | 'team' = 'player'
): string {
  const num = typeof value === 'string' ? Number.parseFloat(value) : Number(value ?? 0);
  if (!Number.isFinite(num) || num <= 0.2) return '0';
  const center = Math.round(num);
  if (center <= 0) return '0';

  if (scope === 'team') {
    const spread = Math.max(4, Math.round(center * 0.09));
    return `${Math.max(0, center - spread)}–${center + spread}`;
  }

  const spread = center <= 2 ? 1 : Math.max(1, Math.round(center * 0.25));
  return `${Math.max(0, center - spread)}–${center + spread}`;
}

/**
 * Formats a signed projected points delta as a crisp whole number (e.g. "+4", "-2", "0").
 */
export function formatSignedWhole(value: number | string | null | undefined): string {
  const num = typeof value === 'string' ? Number.parseFloat(value) : Number(value ?? 0);
  if (!Number.isFinite(num)) return '0';
  const rounded = Math.round(num);
  if (rounded === 0 || Object.is(rounded, -0)) return '0';
  return rounded > 0 ? `+${rounded}` : `${rounded}`;
}

/**
 * Match status parser fix:
 * Fixtures marked finished === true OR finished_provisional === true are counted as FT
 * instead of remaining stuck as live when players have 90'+ minutes played.
 */
export type MatchStatus = 'FT' | 'LIVE' | 'UPCOMING';

export function getFixtureMatchStatus(fixture: FPLFixture): MatchStatus {
  if (fixture.finished === true || fixture.finishedProvisional === true) {
    return 'FT';
  }
  if (fixture.started === true) {
    return 'LIVE';
  }
  return 'UPCOMING';
}

export function getTeamGwMatchStatus(
  teamId: number,
  fixtures: FPLFixture[],
  gw: number
): { status: MatchStatus; minuteLabel: string; scoreLabel: string } {
  const teamFixtures = fixtures.filter(
    (f) => f.event === gw && (f.teamH === teamId || f.teamA === teamId)
  );
  if (teamFixtures.length === 0) {
    return { status: 'FT', minuteLabel: 'BGW', scoreLabel: 'Blank' };
  }

  const statuses = teamFixtures.map(getFixtureMatchStatus);
  const allFinished = statuses.every((s) => s === 'FT');
  const anyLive = statuses.some((s) => s === 'LIVE');

  const primary = teamFixtures[0];
  const scoreLabel =
    primary.teamHScore !== null && primary.teamAScore !== null
      ? `${primary.teamHScore}–${primary.teamAScore}`
      : 'vs';

  if (allFinished) {
    return { status: 'FT', minuteLabel: 'FT', scoreLabel };
  }
  if (anyLive) {
    const liveFix = teamFixtures.find((f) => getFixtureMatchStatus(f) === 'LIVE') ?? primary;
    return { status: 'LIVE', minuteLabel: `${liveFix.minutes}'`, scoreLabel };
  }
  return { status: 'UPCOMING', minuteLabel: 'SOON', scoreLabel };
}

/**
 * Valid FPL formation check:
 * Exactly 1 GKP, minimum 3 DEF, minimum 2 MID, minimum 1 FWD (total 11).
 */
export function isValidFplFormation(playerIds: number[], playersById: Map<number, FPLPlayer>): boolean {
  let gkp = 0;
  let def = 0;
  let mid = 0;
  let fwd = 0;
  for (const id of playerIds) {
    const p = playersById.get(id);
    if (!p) continue;
    if (p.elementType === 1) gkp++;
    else if (p.elementType === 2) def++;
    else if (p.elementType === 3) mid++;
    else if (p.elementType === 4) fwd++;
  }
  return gkp === 1 && def >= 3 && mid >= 2 && fwd >= 1;
}

/**
 * Auto-Sub Engine:
 * Triggers automatically once a starter's match reaches FT with 0 minutes played,
 * substituting the highest-priority eligible bench player while respecting valid FPL
 * formation rules (1 GK, min 3 DEF, min 2 MID, min 1 FWD).
 */
export function evaluateLiveAutoSubs(
  picks: SquadPick[],
  playersById: Map<number, FPLPlayer>,
  fixtures: FPLFixture[],
  currentGw: number
): AutoSubEvaluation {
  const sorted = [...picks].sort((a, b) => a.position - b.position);
  const starters = sorted.filter((p) => p.position <= 11).map((p) => ({ ...p }));
  const bench = sorted.filter((p) => p.position > 11).map((p) => ({ ...p }));

  let ftStartersCount = 0;
  let liveStartersCount = 0;
  let upcomingStartersCount = 0;

  for (const s of starters) {
    const player = playersById.get(s.playerId);
    if (!player) continue;
    const matchInfo = getTeamGwMatchStatus(player.teamId, fixtures, currentGw);
    if (matchInfo.status === 'FT') ftStartersCount++;
    else if (matchInfo.status === 'LIVE') liveStartersCount++;
    else upcomingStartersCount++;
  }

  const subsMade: AutoSubMove[] = [];
  const usedBenchIds = new Set<number>();

  // Check if Captain reached FT with 0 minutes -> pass armband to Vice-Captain if VC played
  let captainDoubledApplied = false;
  const captainPick = starters.find((p) => p.isCaptain);
  const vicePick = starters.find((p) => p.isViceCaptain);
  if (captainPick && vicePick) {
    const capPlayer = playersById.get(captainPick.playerId);
    const vcPlayer = playersById.get(vicePick.playerId);
    if (capPlayer && vcPlayer) {
      const capMatch = getTeamGwMatchStatus(capPlayer.teamId, fixtures, currentGw);
      if (capMatch.status === 'FT' && capPlayer.minutes === 0 && vcPlayer.minutes > 0) {
        const origMult = captainPick.multiplier > 1 ? captainPick.multiplier : 2;
        captainPick.multiplier = 0;
        vicePick.multiplier = origMult as 2 | 3;
        captainDoubledApplied = true;
      }
    }
  }

  // Evaluate Auto-Subs for starters with FT and 0 minutes
  for (let i = 0; i < starters.length; i++) {
    const starter = starters[i];
    const starterPlayer = playersById.get(starter.playerId);
    if (!starterPlayer) continue;

    const matchInfo = getTeamGwMatchStatus(starterPlayer.teamId, fixtures, currentGw);
    if (matchInfo.status !== 'FT' || starterPlayer.minutes > 0) {
      continue;
    }

    // Starter finished with 0 minutes -> find highest-priority eligible bench player
    if (starterPlayer.elementType === 1) {
      // Goalkeeper can only be replaced by bench goalkeeper
      const benchGkIdx = bench.findIndex((b) => {
        if (usedBenchIds.has(b.playerId)) return false;
        const bp = playersById.get(b.playerId);
        return bp && bp.elementType === 1 && bp.minutes > 0;
      });
      if (benchGkIdx !== -1) {
        const subIn = bench[benchGkIdx];
        usedBenchIds.add(subIn.playerId);
        const origPos = starter.position;
        const benchPos = subIn.position;
        starters[i] = { ...subIn, position: origPos, multiplier: 1 };
        bench[benchGkIdx] = { ...starter, position: benchPos, multiplier: 0 };
        subsMade.push({
          outPlayerId: starter.playerId,
          inPlayerId: subIn.playerId,
          reason: `${starterPlayer.webName} finished FT with 0' played`,
        });
      }
    } else {
      // Outfield starter -> iterate bench in priority order (positions 13, 14, 15)
      const outfieldBenchIndices = bench
        .map((b, idx) => ({ b, idx }))
        .filter(({ b }) => {
          if (usedBenchIds.has(b.playerId)) return false;
          const bp = playersById.get(b.playerId);
          return bp && bp.elementType !== 1 && bp.minutes > 0;
        })
        .sort((a, b) => a.b.position - b.b.position);

      for (const { b: candidate, idx: bIdx } of outfieldBenchIndices) {
        const testIds = starters.map((s, idx) => (idx === i ? candidate.playerId : s.playerId));
        if (isValidFplFormation(testIds, playersById)) {
          usedBenchIds.add(candidate.playerId);
          const origPos = starter.position;
          const benchPos = candidate.position;
          starters[i] = { ...candidate, position: origPos, multiplier: 1 };
          bench[bIdx] = { ...starter, position: benchPos, multiplier: 0 };
          subsMade.push({
            outPlayerId: starter.playerId,
            inPlayerId: candidate.playerId,
            reason: `${starterPlayer.webName} finished FT with 0' played (valid formation)`,
          });
          break;
        }
      }
    }
  }

  const effectivePicks = [...starters, ...bench].sort((a, b) => a.position - b.position);

  let totalLivePoints = 0;
  for (const pick of starters) {
    const p = playersById.get(pick.playerId);
    if (!p) continue;
    const basePts = p.livePoints + p.provisionalBonus;
    totalLivePoints += basePts * pick.multiplier;
  }

  return {
    effectivePicks,
    subsMade,
    ftStartersCount,
    liveStartersCount,
    upcomingStartersCount,
    totalLivePoints,
    captainDoubledApplied,
  };
}

/**
 * Effective Ownership (EO %) & Rank Threat Gauge:
 * EO % = (% of managers in synced mini-league starting player) + 100% extra per captaincy + 200% extra per Triple Captain.
 * Flags "Rank Threat" in red when an unowned or non-captained player exceeds 100% mini-league EO.
 */
export function computeMiniLeagueEO(
  miniLeague: MiniLeagueData,
  userEffectivePicks: SquadPick[]
): Map<number, PlayerEOMetric> {
  const result = new Map<number, PlayerEOMetric>();
  const rivals = miniLeague.rivals;
  const managerCount = Math.max(1, rivals.length);

  const userStarterIds = new Set(
    userEffectivePicks.filter((p) => p.position <= 11).map((p) => p.playerId)
  );
  const userCapPick = userEffectivePicks.find((p) => p.multiplier >= 2);
  const userCapId = userCapPick?.playerId ?? -1;
  const userCapMult = userCapPick?.multiplier ?? 1;

  const eoAccumulator = new Map<number, number>();

  for (const rival of rivals) {
    for (const pid of rival.starterIds) {
      eoAccumulator.set(pid, (eoAccumulator.get(pid) ?? 0) + 100);
    }
    if (rival.captainId) {
      const extra = rival.activeChip === '3xc' ? 200 : 100;
      eoAccumulator.set(rival.captainId, (eoAccumulator.get(rival.captainId) ?? 0) + extra);
    }
  }

  // Ensure all user starters also exist in map
  for (const pid of userStarterIds) {
    if (!eoAccumulator.has(pid)) eoAccumulator.set(pid, 0);
  }

  eoAccumulator.forEach((rawSum, playerId) => {
    const leagueEO = Number((rawSum / managerCount).toFixed(1));
    const ownedByUser = userStarterIds.has(playerId);
    const captainedByUser = playerId === userCapId;
    const userEffectiveShare = !ownedByUser ? 0 : captainedByUser ? userCapMult * 100 : 100;
    const netExposure = Number((userEffectiveShare - leagueEO).toFixed(1));
    const isRankThreat = leagueEO > 100 && (!ownedByUser || !captainedByUser);

    result.set(playerId, {
      playerId,
      leagueEO,
      ownedByUser,
      captainedByUser,
      userEffectiveShare,
      netExposure,
      isRankThreat,
    });
  });

  return result;
}

/**
 * Next 5 fixtures for a given team starting from nextGw (with dynamic shortName lookup by teamId).
 */
export function getUpcomingFixturesForTeam(
  teamId: number,
  fixtures: FPLFixture[],
  teamsById: Map<number, FPLTeam>,
  startGw: number,
  count = 5
): Array<{ gw: number; opponentShort: string; isHome: boolean; difficulty: 1 | 2 | 3 | 4 | 5; isBlank?: boolean }> {
  const list: Array<{ gw: number; opponentShort: string; isHome: boolean; difficulty: 1 | 2 | 3 | 4 | 5; isBlank?: boolean }> = [];
  for (let gw = startGw; gw < startGw + count; gw++) {
    const gwFixes = fixtures.filter(
      (f) => f.event === gw && (f.teamH === teamId || f.teamA === teamId)
    );
    if (gwFixes.length === 0) {
      list.push({ gw, opponentShort: 'BGW', isHome: true, difficulty: 3, isBlank: true });
    } else {
      for (const f of gwFixes) {
        const isHome = f.teamH === teamId;
        const oppId = isHome ? f.teamA : f.teamH;
        const oppTeam = teamsById.get(oppId);
        list.push({
          gw,
          opponentShort: oppTeam?.shortName ?? `T${oppId}`,
          isHome,
          difficulty: isHome ? f.teamHDifficulty : f.teamADifficulty,
        });
      }
    }
  }
  return list.slice(0, count);
}

/**
 * Scans the next 6 Gameweeks per team to build the BGW / DGW & Chip Strategy Matrix,
 * flagging 0 fixtures (BGW in red) and 2+ fixtures (DGW in emerald) and returning an AI Chip Recommendation pill.
 */
export function computeBgwDgwMatrix(
  teams: FPLTeam[],
  fixtures: FPLFixture[],
  startGw: number,
  squadPlayerIds: number[],
  playersById: Map<number, FPLPlayer>
): BgwDgwMatrixResult {
  const gws = Array.from({ length: 6 }, (_, i) => startGw + i);
  const teamsById = new Map(teams.map((t) => [t.id, t]));

  const squadTeamCounts = new Map<number, number>();
  for (const pid of squadPlayerIds) {
    const p = playersById.get(pid);
    if (!p) continue;
    squadTeamCounts.set(p.teamId, (squadTeamCounts.get(p.teamId) ?? 0) + 1);
  }

  const rows = teams
    .map((team) => {
      const cells = gws.map((gw) => {
        const teamFixes = fixtures.filter(
          (f) => f.event === gw && (f.teamH === team.id || f.teamA === team.id)
        );
        return {
          gw,
          count: teamFixes.length,
          opponents: teamFixes.map((f) => {
            const isHome = f.teamH === team.id;
            const oppId = isHome ? f.teamA : f.teamH;
            return {
              shortName: teamsById.get(oppId)?.shortName ?? `T${oppId}`,
              isHome,
              difficulty: isHome ? f.teamHDifficulty : f.teamADifficulty,
            };
          }),
        };
      });
      return {
        team,
        cells,
        squadPlayersCount: squadTeamCounts.get(team.id) ?? 0,
      };
    })
    .sort((a, b) => {
      // Prioritize teams with squad players or BGW/DGW activity
      const aActivity = a.cells.filter((c) => c.count !== 1).length;
      const bActivity = b.cells.filter((c) => c.count !== 1).length;
      if (b.squadPlayersCount !== a.squadPlayersCount) return b.squadPlayersCount - a.squadPlayersCount;
      if (bActivity !== aActivity) return bActivity - aActivity;
      return a.team.shortName.localeCompare(b.team.shortName);
    });

  const gwSummary = gws.map((gw) => {
    let squadBlanks = 0;
    let squadDoubles = 0;
    const blankTeams: string[] = [];
    const doubleTeams: string[] = [];

    for (const row of rows) {
      const cell = row.cells.find((c) => c.gw === gw);
      if (!cell) continue;
      if (cell.count === 0) {
        blankTeams.push(row.team.shortName);
        squadBlanks += row.squadPlayersCount;
      } else if (cell.count >= 2) {
        doubleTeams.push(row.team.shortName);
        squadDoubles += row.squadPlayersCount;
      }
    }

    return { gw, squadBlanks, squadDoubles, blankTeams, doubleTeams };
  });

  const worstBlank = [...gwSummary].sort((a, b) => b.squadBlanks - a.squadBlanks)[0];
  const bestDouble = [...gwSummary].sort((a, b) => b.squadDoubles - a.squadDoubles)[0];

  let recommendation: BgwDgwMatrixResult['recommendation'];

  if (bestDouble && bestDouble.squadDoubles >= 5) {
    recommendation = {
      pillLabel: `Best Bench Boost Window: GW ${bestDouble.gw}`,
      chip: 'Bench Boost',
      targetGw: bestDouble.gw,
      rationale: `${bestDouble.squadDoubles} of your squad players double in GW ${bestDouble.gw} (${bestDouble.doubleTeams.slice(0, 4).join(', ')}). Building a full playing bench maximizes upside.`,
    };
  } else if (worstBlank && worstBlank.squadBlanks >= 4) {
    recommendation = {
      pillLabel: `Hold Free Hit for BGW ${worstBlank.gw}`,
      chip: 'Free Hit',
      targetGw: worstBlank.gw,
      rationale: `${worstBlank.squadBlanks} of your players blank in GW ${worstBlank.gw} (${worstBlank.blankTeams.join(', ')}). Save Free Hit instead of taking transfer hits.`,
    };
  } else if (bestDouble && bestDouble.squadDoubles >= 2) {
    recommendation = {
      pillLabel: `Triple Captain Target: DGW ${bestDouble.gw}`,
      chip: 'Triple Captain',
      targetGw: bestDouble.gw,
      rationale: `${bestDouble.squadDoubles} squad assets double in GW ${bestDouble.gw} (${bestDouble.doubleTeams.join(', ')}), creating a prime Triple Captain window.`,
    };
  } else {
    recommendation = {
      pillLabel: `Roll Transfer Into GW ${startGw + 1}`,
      chip: 'Roll Transfer',
      targetGw: startGw + 1,
      rationale: `Your squad navigates the next 6 Gameweeks with minimal blank exposure. Banking transfers preserves flexibility for late schedule updates.`,
    };
  }

  return { gws, rows, gwSummary, recommendation };
}

/**
 * Generates and downloads a crisp Retina 2x shareable PNG summary card.
 * Explicitly displays the Captain's doubled xPts (e.g. "19.6 xPts (C)")
 * and contains ZERO empty Pro upsell boxes.
 */
export function exportSquadSummaryPng(params: {
  manager: ManagerProfile;
  seasonLabel: string;
  currentGw: number;
  playersById: Map<number, FPLPlayer>;
  teamsById: Map<number, FPLTeam>;
}): void {
  const { manager, seasonLabel, currentGw, playersById, teamsById } = params;
  const width = 1200;
  const height = 760;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  // Deep slate gradient background
  const bg = ctx.createLinearGradient(0, 0, width, height);
  bg.addColorStop(0, '#0B1120');
  bg.addColorStop(1, '#0F172A');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, width, height);

  // Subtle border frame
  ctx.strokeStyle = '#1E293B';
  ctx.lineWidth = 2;
  ctx.strokeRect(24, 24, width - 48, height - 48);

  // Header brand
  ctx.fillStyle = '#10B981';
  ctx.font = '700 22px "Plus Jakarta Sans", sans-serif';
  ctx.fillText('FPL ORACLE', 56, 76);

  ctx.fillStyle = '#94A3B8';
  ctx.font = '500 16px "DM Sans", sans-serif';
  ctx.fillText(`Season ${seasonLabel}  ·  Gameweek ${currentGw} Projection Card`, 200, 75);

  // Manager title
  ctx.fillStyle = '#F8FAFC';
  ctx.font = '800 34px "Plus Jakarta Sans", sans-serif';
  ctx.fillText(manager.teamName, 56, 128);

  ctx.fillStyle = '#94A3B8';
  ctx.font = '500 18px "DM Sans", sans-serif';
  ctx.fillText(
    `${manager.managerName}  ·  ID ${manager.id}  ·  OR #${manager.overallRank.toLocaleString()}`,
    56,
    160
  );

  // Compute starting XI + captain doubled xPts
  const starters = [...manager.picks]
    .filter((p) => p.position <= 11)
    .sort((a, b) => a.position - b.position);

  let totalProjectedXpts = 0;
  let captainLine = '';

  starters.forEach((pick) => {
    const player = playersById.get(pick.playerId);
    if (!player) return;
    const mult = pick.isCaptain ? 2 : 1;
    const effXpts = player.xPts * mult;
    totalProjectedXpts += effXpts;
    if (pick.isCaptain) {
      captainLine = `${player.webName} · ${formatPointsRange(effXpts)} xP (C)`;
    }
  });

  // Top-right KPI block (clean, no upsell box!)
  ctx.fillStyle = '#131C31';
  ctx.fillRect(790, 54, 354, 114);
  ctx.strokeStyle = '#1E293B';
  ctx.strokeRect(790, 54, 354, 114);

  ctx.fillStyle = '#94A3B8';
  ctx.font = '600 14px "DM Sans", sans-serif';
  ctx.fillText('PROJECTED STARTING XI xPTS', 816, 86);

  ctx.fillStyle = '#38BDF8';
  ctx.font = '700 36px "JetBrains Mono", monospace';
  ctx.fillText(formatPointsRange(totalProjectedXpts, 'team'), 816, 134);

  ctx.fillStyle = '#10B981';
  ctx.font = '600 14px "JetBrains Mono", monospace';
  ctx.fillText(captainLine, 816, 156);

  // Divider
  ctx.strokeStyle = '#1E293B';
  ctx.beginPath();
  ctx.moveTo(56, 194);
  ctx.lineTo(width - 56, 194);
  ctx.stroke();

  // Group starters by position rows (GKP, DEF, MID, FWD)
  const rows: Array<{ label: string; picks: SquadPick[] }> = [
    { label: 'GKP', picks: starters.filter((p) => playersById.get(p.playerId)?.elementType === 1) },
    { label: 'DEF', picks: starters.filter((p) => playersById.get(p.playerId)?.elementType === 2) },
    { label: 'MID', picks: starters.filter((p) => playersById.get(p.playerId)?.elementType === 3) },
    { label: 'FWD', picks: starters.filter((p) => playersById.get(p.playerId)?.elementType === 4) },
  ];

  let y = 236;
  rows.forEach((row) => {
    ctx.fillStyle = '#64748B';
    ctx.font = '700 13px "JetBrains Mono", monospace';
    ctx.fillText(row.label, 56, y + 42);

    const cardWidth = 186;
    const gap = 18;
    const totalRowWidth = row.picks.length * cardWidth + Math.max(0, row.picks.length - 1) * gap;
    let x = Math.max(120, (width - totalRowWidth) / 2);

    row.picks.forEach((pick) => {
      const player = playersById.get(pick.playerId);
      if (!player) return;
      const teamShort = teamsById.get(player.teamId)?.shortName ?? 'PL';
      const displayXpts = pick.isCaptain ? player.xPts * 2 : player.xPts;

      ctx.fillStyle = pick.isCaptain ? '#102A33' : '#131C31';
      ctx.fillRect(x, y, cardWidth, 88);
      ctx.strokeStyle = pick.isCaptain ? '#10B981' : '#263449';
      ctx.lineWidth = pick.isCaptain ? 2 : 1;
      ctx.strokeRect(x, y, cardWidth, 88);

      // Player name
      ctx.fillStyle = '#F8FAFC';
      ctx.font = '700 16px "Plus Jakarta Sans", sans-serif';
      const nameTxt = player.webName.length > 13 ? `${player.webName.slice(0, 12)}…` : player.webName;
      ctx.fillText(nameTxt, x + 14, y + 28);

      // Team + role
      ctx.fillStyle = '#94A3B8';
      ctx.font = '500 12px "JetBrains Mono", monospace';
      ctx.fillText(`${teamShort} · £${formatWhole(player.price)}m`, x + 14, y + 48);

      // Projected xPts (doubled for Captain!)
      ctx.fillStyle = pick.isCaptain ? '#34D399' : '#38BDF8';
      ctx.font = '700 15px "JetBrains Mono", monospace';
      const tag = pick.isCaptain ? ' (C)' : pick.isViceCaptain ? ' (VC)' : '';
      ctx.fillText(`${formatWhole(displayXpts)} xPts${tag}`, x + 14, y + 73);

      x += cardWidth + gap;
    });

    y += 116;
  });

  // Clean minimalist footer (no Pro upsell box!)
  ctx.fillStyle = '#64748B';
  ctx.font = '500 14px "DM Sans", sans-serif';
  ctx.fillText(
    `Team Value: £${formatWhole(manager.teamValue)}m  ·  In Bank: £${formatWhole(manager.bank)}m  ·  Generated with FPL Oracle`,
    56,
    height - 46
  );

  const link = document.createElement('a');
  link.download = `fpl-oracle-gw${currentGw}-${manager.id}.png`;
  link.href = canvas.toDataURL('image/png');
  link.click();
}

export type ChipKey = 'wildcard' | 'bboost' | '3xc' | 'freehit';

export interface ChipWindowAdvice {
  gw: number;
  projectedGain: number;
  headline: string;
  detail: string;
  featuredClubs: string[];
}

export interface ChipRecommendation {
  key: ChipKey;
  name: string;
  bestWeek: ChipWindowAdvice;
  backupWeek: ChipWindowAdvice;
  playNowVerdict: 'Play This GW' | 'Prepare Now' | 'Hold for Later';
  confidence: 'High' | 'Medium';
}

export interface ChipAdvisorResult {
  horizonStartGw: number;
  horizonEndGw: number;
  nextGwAction: string;
  chips: ChipRecommendation[];
  roadmap: Array<{ gw: number; chipKey: ChipKey; chipName: string; summary: string }>;
}

/**
 * Full Premier League Chip Adviser:
 * Scans all upcoming Gameweeks (nextGw through GW 38) from live PL fixtures and the manager's
 * 15-man squad to calculate BOTH the #1 Best Week to Play and #2 Best Upcoming Backup Week for
 * Wildcard, Bench Boost, Triple Captain, and Free Hit.
 */
export function computeChipAdvisor(
  teams: FPLTeam[],
  fixtures: FPLFixture[],
  players: FPLPlayer[],
  squadPicks: SquadPick[],
  playersById: Map<number, FPLPlayer>,
  teamsById: Map<number, FPLTeam>,
  startGw: number,
  availableChips: Record<ChipKey, boolean>
): ChipAdvisorResult {
  const safeStart = Math.max(1, Math.min(38, startGw));
  const endGw = Math.min(38, Math.max(safeStart + 1, safeStart + 9));
  const gws: number[] = [];
  for (let gw = safeStart; gw <= endGw; gw += 1) {
    gws.push(gw);
  }

  const squadPlayers = squadPicks
    .map((pk) => playersById.get(pk.playerId))
    .filter((p): p is FPLPlayer => Boolean(p));

  const benchPlayers = squadPicks
    .filter((pk) => pk.position > 11)
    .map((pk) => playersById.get(pk.playerId))
    .filter((p): p is FPLPlayer => Boolean(p));

  const squadTeamCounts = new Map<number, number>();
  for (const p of squadPlayers) {
    squadTeamCounts.set(p.teamId, (squadTeamCounts.get(p.teamId) ?? 0) + 1);
  }

  // Helper: fixtures for a team in a given GW
  const getTeamGwFixes = (teamId: number, gw: number) =>
    fixtures
      .filter((f) => f.event === gw && (f.teamH === teamId || f.teamA === teamId))
      .map((f) => {
        const isHome = f.teamH === teamId;
        const oppId = isHome ? f.teamA : f.teamH;
        const oppShort = teamsById.get(oppId)?.shortName ?? `T${oppId}`;
        const difficulty = isHome ? f.teamHDifficulty : f.teamADifficulty;
        return {
          oppShort,
          isHome,
          difficulty,
          label: `${oppShort}(${isHome ? 'H' : 'A'})`,
        };
      });

  // Top premium captain candidates (prioritize manager's squad premiums, fallback to league elite)
  const captainPool = [
    ...squadPlayers.filter((p) => p.status === 'a' && p.elementType >= 3),
    ...players.filter((p) => p.status === 'a' && p.elementType >= 3),
  ]
    .sort((a, b) => b.xPts - a.xPts)
    .filter((p, idx, arr) => arr.findIndex((x) => x.id === p.id) === idx)
    .slice(0, 12);

  // Per-GW league & squad summary
  const gwStats = gws.map((gw) => {
    const doubleTeams: string[] = [];
    const blankTeams: string[] = [];
    let squadDoubles = 0;
    let squadBlanks = 0;
    let squadEasyCount = 0;
    let squadAvgFdrSum = 0;
    let squadFixtureCount = 0;

    for (const team of teams) {
      const tf = getTeamGwFixes(team.id, gw);
      const owned = squadTeamCounts.get(team.id) ?? 0;
      if (tf.length >= 2) {
        doubleTeams.push(team.shortName);
        squadDoubles += owned;
      } else if (tf.length === 0) {
        blankTeams.push(team.shortName);
        squadBlanks += owned;
      }
      if (owned > 0 && tf.length > 0) {
        for (const f of tf) {
          squadAvgFdrSum += f.difficulty * owned;
          squadFixtureCount += owned;
          if (f.difficulty <= 2) squadEasyCount += owned;
        }
      }
    }

    // Bench projected score for Bench Boost
    let benchXpts = 0;
    let benchDoublers = 0;
    for (const bp of benchPlayers) {
      const tf = getTeamGwFixes(bp.teamId, gw);
      if (tf.length === 0) continue;
      if (tf.length >= 2) benchDoublers += 1;
      for (const f of tf) {
        const fdrFactor = (6 - f.difficulty) / 3.2;
        benchXpts += Math.max(1.5, bp.xPts * fdrFactor);
      }
    }

    // Best Triple Captain target for this GW
    let bestTcPlayer: FPLPlayer | null = null;
    let bestTcScore = -1;
    let bestTcFixes: string[] = [];
    let bestTcIsDouble = false;

    for (const cand of captainPool) {
      const tf = getTeamGwFixes(cand.teamId, gw);
      if (tf.length === 0) continue;
      const ownedBoost = squadPlayers.some((sp) => sp.id === cand.id) ? 1.08 : 1.0;
      let score = 0;
      for (const f of tf) {
        const fdrBoost = (6 - f.difficulty) / 3.1;
        const homeBoost = f.isHome ? 1.08 : 0.96;
        score += cand.xPts * fdrBoost * homeBoost;
      }
      score *= ownedBoost;
      if (score > bestTcScore) {
        bestTcScore = score;
        bestTcPlayer = cand;
        bestTcFixes = tf.map((x) => x.label);
        bestTcIsDouble = tf.length >= 2;
      }
    }

    const avgSquadFdr = squadFixtureCount > 0 ? squadAvgFdrSum / squadFixtureCount : 3.2;

    return {
      gw,
      doubleTeams,
      blankTeams,
      squadDoubles,
      squadBlanks,
      squadEasyCount,
      avgSquadFdr,
      benchXpts,
      benchDoublers,
      bestTcPlayer,
      bestTcScore: Math.max(0, bestTcScore),
      bestTcFixes,
      bestTcIsDouble,
    };
  });

  // Helper to pick #1 best week and #2 best upcoming backup week (distinct GW)
  const pickTwoWindows = <T extends { gw: number; score: number; advice: ChipWindowAdvice }>(
    scored: T[]
  ): { best: T; backup: T } => {
    const sorted = [...scored].sort((a, b) => b.score - a.score || a.gw - b.gw);
    const best = sorted[0];
    // Prefer a distinct upcoming GW (especially after best.gw if competitive, else next highest score)
    const laterCandidates = sorted.filter((item) => item.gw > best.gw);
    const otherCandidates = sorted.filter((item) => item.gw !== best.gw);
    const backup =
      (laterCandidates[0] && laterCandidates[0].score >= (otherCandidates[0]?.score ?? 0) * 0.85
        ? laterCandidates[0]
        : otherCandidates[0]) ?? best;
    return { best, backup };
  };

  // 1. TRIPLE CAPTAIN SCORING
  const tcScored = gwStats.map((s) => {
    const pName = s.bestTcPlayer?.webName ?? 'Top Captain';
    const teamShort = s.bestTcPlayer ? teamsById.get(s.bestTcPlayer.teamId)?.shortName ?? 'PL' : 'PL';
    const extraGain = Number(Math.max(4.5, s.bestTcScore).toFixed(1));
    const score = s.bestTcScore + (s.bestTcIsDouble ? 8 : 0);
    return {
      gw: s.gw,
      score,
      advice: {
        gw: s.gw,
        projectedGain: extraGain,
        headline: s.bestTcIsDouble
          ? `DGW Target: ${pName} (${s.bestTcFixes.join(' + ')})`
          : `Prime Home Fixture: ${pName} (${s.bestTcFixes[0] ?? 'PL'})`,
        detail: s.bestTcIsDouble
          ? `${pName} (${teamShort}) plays twice in GW ${s.gw} (${s.bestTcFixes.join(', ')}), offering maximum 3x captaincy haul upside.`
          : `${pName} (${teamShort}) has the highest single-GW projected return (${s.bestTcFixes[0] ?? 'favorable match'}) in the remaining schedule.`,
        featuredClubs: s.doubleTeams.length > 0 ? s.doubleTeams.slice(0, 4) : [teamShort],
      } as ChipWindowAdvice,
    };
  });
  const tcPick = pickTwoWindows(tcScored);

  // 2. BENCH BOOST SCORING
  const bbScored = gwStats.map((s) => {
    const dgwBonus = s.doubleTeams.length * 3.2 + s.squadDoubles * 2.4 + s.benchDoublers * 3.5;
    const score = s.benchXpts + dgwBonus - s.squadBlanks * 4;
    const gain = Number(Math.max(8, s.benchXpts + s.benchDoublers * 3.8).toFixed(1));
    return {
      gw: s.gw,
      score,
      advice: {
        gw: s.gw,
        projectedGain: gain,
        headline:
          s.doubleTeams.length > 0
            ? `DGW ${s.gw}: ${s.doubleTeams.length} clubs double (${s.squadDoubles} in your squad)`
            : `Full 15-Man Green Run (${s.squadEasyCount} easy fixtures)`,
        detail:
          s.doubleTeams.length > 0
            ? `${s.doubleTeams.slice(0, 5).join(', ')} double in GW ${s.gw}. Building 4 playing bench assets unlocks ~+${formatWhole(gain)} bonus bench xPts.`
            : `Zero squad blanks in GW ${s.gw} with ${s.squadEasyCount} favorable matchups across your full 15-man squad.`,
        featuredClubs: s.doubleTeams.length > 0 ? s.doubleTeams.slice(0, 5) : [],
      } as ChipWindowAdvice,
    };
  });
  const bbPick = pickTwoWindows(bbScored);

  // 3. FREE HIT SCORING (Prioritizes BGW crises, otherwise biggest DGW gap week)
  const fhScored = gwStats.map((s) => {
    const isBgw = s.blankTeams.length >= 2 || s.squadBlanks >= 2;
    const bgwScore = s.blankTeams.length * 4 + s.squadBlanks * 5.5;
    const dgwSwingScore =
      s.doubleTeams.length >= 2 ? s.doubleTeams.length * 3.5 + Math.max(0, 6 - s.squadDoubles) * 1.8 : 0;
    const hardFdrScore = Math.max(0, (s.avgSquadFdr - 2.8) * 6);
    const score = isBgw ? bgwScore + 10 : Math.max(dgwSwingScore, hardFdrScore);
    const gain = Number(
      Math.max(7.5, isBgw ? s.squadBlanks * 4.2 + 5 : s.doubleTeams.length * 3.4 + 6).toFixed(1)
    );

    return {
      gw: s.gw,
      score,
      advice: {
        gw: s.gw,
        projectedGain: gain,
        headline: isBgw
          ? `BGW ${s.gw} Crisis: ${s.squadBlanks} squad players blank`
          : s.doubleTeams.length >= 2
          ? `Attack DGW ${s.gw} (${s.doubleTeams.slice(0, 4).join(', ')})`
          : `Tough Schedule Pivot (Avg Squad FDR ${formatWhole(s.avgSquadFdr)})`,
        detail: isBgw
          ? `${s.blankTeams.slice(0, 6).join(', ')} blank in GW ${s.gw}. Free Hit lets you field 11 playing stars without tearing up your long-term squad.`
          : s.doubleTeams.length >= 2
          ? `Load up on 11 Double Gameweek starters in GW ${s.gw} without taking transfer hits, then revert to your core squad next week.`
          : `Your core squad faces a tough average FDR (${formatWhole(s.avgSquadFdr)}) in GW ${s.gw} — Free Hit lets you target the best one-week matchups.`,
        featuredClubs: isBgw ? s.blankTeams.slice(0, 5) : s.doubleTeams.slice(0, 5),
      } as ChipWindowAdvice,
    };
  });
  const fhPick = pickTwoWindows(fhScored);

  // 4. WILDCARD SCORING (Best played 1-2 GWs before the top Bench Boost / DGW window, or biggest 3-GW fixture swing)
  const targetBbGw = bbPick.best.gw;
  const wcScored = gwStats.map((s) => {
    // Peak value 1-2 GWs before the best Bench Boost window (Wildcard -> Bench Boost combo)
    const distBeforeBb = targetBbGw - s.gw;
    const bbPrepBonus = distBeforeBb === 1 ? 18 : distBeforeBb === 2 ? 15 : distBeforeBb === 0 ? 5 : 0;
    // Also reward pivoting right after a Blank GW or when squad has tough upcoming fixtures
    const prevGwStat = gwStats.find((x) => x.gw === s.gw - 1);
    const postBgwBonus = prevGwStat && prevGwStat.blankTeams.length >= 2 ? 8 : 0;
    const fdrPressure = Math.max(0, (s.avgSquadFdr - 2.6) * 4.5);
    const score = bbPrepBonus + postBgwBonus + fdrPressure;
    const gain = Number(Math.max(11, 10 + bbPrepBonus * 0.65 + fdrPressure * 0.7).toFixed(1));

    const isBbSetup = distBeforeBb === 1 || distBeforeBb === 2;
    return {
      gw: s.gw,
      score,
      advice: {
        gw: s.gw,
        projectedGain: gain,
        headline: isBbSetup
          ? `Setup for Bench Boost GW ${targetBbGw} (${distBeforeBb} GW prior)`
          : `Fixture Swing Reset (Squad FDR ${formatWhole(s.avgSquadFdr)})`,
        detail: isBbSetup
          ? `Wildcard in GW ${s.gw} to pack your 15-man squad with DGW GW ${targetBbGw} players and 4 nailed bench starters before activating Bench Boost.`
          : `Optimal week to restructure your 15-man squad ahead of the next 4–5 Gameweeks' fixture swing and drop flagged assets for free.`,
        featuredClubs: bbPick.best.advice.featuredClubs.slice(0, 4),
      } as ChipWindowAdvice,
    };
  });
  const wcPick = pickTwoWindows(wcScored);

  const makeVerdict = (targetGw: number): ChipRecommendation['playNowVerdict'] => {
    if (targetGw === safeStart) return 'Play This GW';
    if (targetGw === safeStart + 1) return 'Prepare Now';
    return 'Hold for Later';
  };

  const chips: ChipRecommendation[] = [
    {
      key: 'wildcard',
      name: 'Wildcard',
      bestWeek: wcPick.best.advice,
      backupWeek: wcPick.backup.advice,
      playNowVerdict: makeVerdict(wcPick.best.gw),
      confidence: wcPick.best.score >= 14 ? 'High' : 'Medium',
    },
    {
      key: 'bboost',
      name: 'Bench Boost',
      bestWeek: bbPick.best.advice,
      backupWeek: bbPick.backup.advice,
      playNowVerdict: makeVerdict(bbPick.best.gw),
      confidence: bbPick.best.score >= 22 ? 'High' : 'Medium',
    },
    {
      key: '3xc',
      name: 'Triple Captain',
      bestWeek: tcPick.best.advice,
      backupWeek: tcPick.backup.advice,
      playNowVerdict: makeVerdict(tcPick.best.gw),
      confidence: tcPick.best.score >= 14 ? 'High' : 'Medium',
    },
    {
      key: 'freehit',
      name: 'Free Hit',
      bestWeek: fhPick.best.advice,
      backupWeek: fhPick.backup.advice,
      playNowVerdict: makeVerdict(fhPick.best.gw),
      confidence: fhPick.best.score >= 16 ? 'High' : 'Medium',
    },
  ];

  // Build conflict-free chronological Season Chip Roadmap for available chips only
  const usedGws = new Set<number>();
  const roadmap: ChipAdvisorResult['roadmap'] = [];
  const activeChips = chips.filter((c) => availableChips[c.key]);

  // Assign highest-confidence chips first so two chips aren't recommended in the same GW
  const priorityOrder: ChipKey[] = ['freehit', 'bboost', '3xc', 'wildcard'];
  for (const key of priorityOrder) {
    const chip = activeChips.find((c) => c.key === key);
    if (!chip) continue;
    const chosen = !usedGws.has(chip.bestWeek.gw) ? chip.bestWeek : chip.backupWeek;
    usedGws.add(chosen.gw);
    roadmap.push({
      gw: chosen.gw,
      chipKey: chip.key,
      chipName: chip.name,
      summary: chosen.headline,
    });
  }
  roadmap.sort((a, b) => a.gw - b.gw);

  const playNowChip = roadmap.find((r) => r.gw === safeStart);
  const nextUpcomingChip = roadmap[0];
  const nextGwAction = playNowChip
    ? `Activate ${playNowChip.chipName} in GW ${safeStart} — ${playNowChip.summary}.`
    : nextUpcomingChip
    ? `Hold chips in GW ${safeStart} and prepare for ${nextUpcomingChip.chipName} in GW ${nextUpcomingChip.gw} (${nextUpcomingChip.summary}).`
    : `All chips marked used — focus on rolling free transfers and attacking upcoming fixture swings.`;

  return {
    horizonStartGw: safeStart,
    horizonEndGw: endGw,
    nextGwAction,
    chips,
    roadmap,
  };
}

export interface HistoryTransferRow {
  event: number;
  event_transfers?: number;
  transfers?: number;
  event_transfers_cost?: number;
  transfersCost?: number;
  chipPlayed?: string | null;
}

/**
 * Calculates official available Free Transfers (1 to 5 banked under 2024/25+ FPL rules)
 * from a manager's official Premier League gameweek history and chips played.
 */
export function computeFreeTransfersFromHistory(
  currentHistory: HistoryTransferRow[],
  chips: Array<{ event: number; name: string }> = [],
  startedEvent = 1
): number {
  if (!Array.isArray(currentHistory) || currentHistory.length === 0) return 1;
  const sorted = [...currentHistory].sort((a, b) => Number(a.event) - Number(b.event));

  const chipByEvent = new Map<number, string>();
  for (const c of chips) {
    if (c.event && c.name) {
      chipByEvent.set(Number(c.event), String(c.name).toLowerCase());
    }
  }
  for (const row of sorted) {
    if (row.chipPlayed) {
      chipByEvent.set(Number(row.event), String(row.chipPlayed).toLowerCase());
    }
  }

  const firstGw = Math.max(1, Number(startedEvent) || Number(sorted[0].event) || 1);
  let ft = 1;

  for (const row of sorted) {
    const ev = Number(row.event);
    if (ev <= firstGw) {
      ft = 1;
      continue;
    }

    const chip = chipByEvent.get(ev);
    if (chip === 'wildcard' || chip === 'freehit') {
      // Wildcard & Free Hit preserve saved FTs without resetting to 1 or adding an extra FT
      ft = Math.min(5, Math.max(1, ft));
      continue;
    }

    const used = Math.max(0, Number(row.event_transfers ?? row.transfers ?? 0));
    const cost = Math.max(0, Number(row.event_transfers_cost ?? row.transfersCost ?? 0));
    const remaining = cost > 0 ? 0 : Math.max(0, ft - used);
    ft = Math.min(5, remaining + 1);
  }

  return Math.max(1, Math.min(5, ft));
}

export interface MultiTransferStep {
  step: number;
  outPlayer: FPLPlayer;
  inPlayer: FPLPlayer;
  priceDelta: number; // positive means costs extra from bank; negative means frees funds
  remainingBankAfter: number;
  gain1Gw: number;
  gain5Gw: number;
  urgency: 'urgent' | 'upgrade' | 'luxury';
  reason: string;
}

export interface MultiTransferPlan {
  transfersAvailable: number;
  recommendedCount: number;
  rolledIntoNextGw: number;
  moves: MultiTransferStep[];
  totalGain1Gw: number;
  totalGain5Gw: number;
  finalBank: number;
  verdictHeadline: string;
  verdictSummary: string;
}

function estimateFiveGwScore(
  player: FPLPlayer,
  fixtures: FPLFixture[],
  teamsById: Map<number, FPLTeam>,
  nextGw: number
): number {
  const next5 = getUpcomingFixturesForTeam(player.teamId, fixtures, teamsById, nextGw, 5);
  const avgFdr =
    next5.reduce((acc, f) => acc + (f.isBlank ? 5 : f.difficulty), 0) / Math.max(1, next5.length);
  const blanks = next5.filter((f) => f.isBlank).length;
  const fdrMultiplier = Math.max(0.76, Math.min(1.24, 1 + (3.0 - avgFdr) * 0.11));
  const availabilityFactor =
    player.status === 'i' || player.status === 's' || player.status === 'u'
      ? 0.25
      : player.status === 'd'
      ? Math.max(0.45, (player.chanceOfPlayingNextRound ?? 50) / 100)
      : 1;
  const playableGws = Math.max(1, 5 - blanks);
  return Number((player.xPts * playableGws * fdrMultiplier * availabilityFactor).toFixed(2));
}

/**
 * Generates an ordered, budget-pooled, 3-per-club-compliant multi-transfer plan
 * tailored to the manager's exact synced Free Transfers (1 to 5 FT).
 */
export function computeMultiTransferPlan(params: {
  freeTransfers: number;
  bank: number;
  picks: SquadPick[];
  allPlayers: FPLPlayer[];
  playersById: Map<number, FPLPlayer>;
  teamsById: Map<number, FPLTeam>;
  fixtures: FPLFixture[];
  nextGw: number;
}): MultiTransferPlan {
  const { bank, picks, allPlayers, playersById, teamsById, fixtures, nextGw } = params;
  const transfersAvailable = Math.max(1, Math.min(5, Math.round(params.freeTransfers || 1)));

  const currentSquad = picks
    .map((pk) => playersById.get(pk.playerId))
    .filter((p): p is FPLPlayer => Boolean(p));

  const ownedIds = new Set(currentSquad.map((p) => p.id));
  const clubCounts = new Map<number, number>();
  for (const p of currentSquad) {
    clubCounts.set(p.teamId, (clubCounts.get(p.teamId) ?? 0) + 1);
  }

  const scoreCache = new Map<number, number>();
  const get5GwScore = (p: FPLPlayer): number => {
    const cached = scoreCache.get(p.id);
    if (cached !== undefined) return cached;
    const val = estimateFiveGwScore(p, fixtures, teamsById, nextGw);
    scoreCache.set(p.id, val);
    return val;
  };

  let simBank = Number(bank.toFixed(1));
  const remainingSquad = [...currentSquad];
  const moves: MultiTransferStep[] = [];
  const usedInIds = new Set<number>();

  // Pre-filter healthy, nailed candidate pool per position for fast mobile calculation
  const candidatesByPos = new Map<number, FPLPlayer[]>();
  for (const pos of [1, 2, 3, 4]) {
    const pool = allPlayers
      .filter((p) => p.elementType === pos && p.status === 'a' && p.minutes >= 90)
      .sort((a, b) => get5GwScore(b) - get5GwScore(a))
      .slice(0, 35);
    candidatesByPos.set(pos, pool);
  }

  const maxSlotsToPlan = Math.max(transfersAvailable, 2);

  for (let step = 1; step <= Math.min(5, maxSlotsToPlan); step += 1) {
    let bestMove: {
      outIdx: number;
      outPlayer: FPLPlayer;
      inPlayer: FPLPlayer;
      gain1Gw: number;
      gain5Gw: number;
      priorityScore: number;
      urgency: 'urgent' | 'upgrade' | 'luxury';
    } | null = null;

    for (let i = 0; i < remainingSquad.length; i += 1) {
      const outP = remainingSquad[i];
      const out5Gw = get5GwScore(outP);
      const maxPrice = Number((simBank + outP.price).toFixed(1));
      const pool = candidatesByPos.get(outP.elementType) ?? [];

      for (const cand of pool) {
        if (ownedIds.has(cand.id) || usedInIds.has(cand.id)) continue;
        if (cand.price > maxPrice + 0.001) continue;

        // Enforce strict FPL 3-players-per-club rule
        const targetClubCount = (clubCounts.get(cand.teamId) ?? 0) - (cand.teamId === outP.teamId ? 1 : 0);
        if (targetClubCount >= 3) continue;

        const in5Gw = get5GwScore(cand);
        const gain5Gw = Number((in5Gw - out5Gw).toFixed(1));
        const gain1Gw = Number((cand.xPts - outP.xPts).toFixed(1));
        const isFlaggedOut = outP.status !== 'a';

        if (!isFlaggedOut && gain5Gw < 1.2) continue;

        const priorityScore = gain5Gw + (isFlaggedOut ? 6 : 0);
        if (!bestMove || priorityScore > bestMove.priorityScore) {
          const urgency: 'urgent' | 'upgrade' | 'luxury' = isFlaggedOut
            ? 'urgent'
            : gain5Gw >= 3.5
            ? 'upgrade'
            : 'luxury';
          bestMove = {
            outIdx: i,
            outPlayer: outP,
            inPlayer: cand,
            gain1Gw,
            gain5Gw,
            priorityScore,
            urgency,
          };
        }
      }
    }

    if (!bestMove) break;

    const priceDelta = Number((bestMove.inPlayer.price - bestMove.outPlayer.price).toFixed(1));
    simBank = Number(Math.max(0, simBank - priceDelta).toFixed(1));
    ownedIds.delete(bestMove.outPlayer.id);
    ownedIds.add(bestMove.inPlayer.id);
    usedInIds.add(bestMove.inPlayer.id);
    clubCounts.set(bestMove.outPlayer.teamId, Math.max(0, (clubCounts.get(bestMove.outPlayer.teamId) ?? 1) - 1));
    clubCounts.set(bestMove.inPlayer.teamId, (clubCounts.get(bestMove.inPlayer.teamId) ?? 0) + 1);
    remainingSquad.splice(bestMove.outIdx, 1);

    const inTeam = teamsById.get(bestMove.inPlayer.teamId)?.shortName ?? 'PL';
    const next3In = getUpcomingFixturesForTeam(bestMove.inPlayer.teamId, fixtures, teamsById, nextGw, 3)
      .map((f) => `${f.opponentShort}(${f.isHome ? 'H' : 'A'})`)
      .join(', ');

    const reason =
      bestMove.urgency === 'urgent'
        ? `${bestMove.outPlayer.webName} flagged (${bestMove.outPlayer.news || 'injury/doubt'}) — replace with nailed ${bestMove.inPlayer.webName} (${inTeam}: ${next3In})`
        : `+${formatWhole(bestMove.gain5Gw)} projected 5-GW xPts upgrade (${inTeam} next 3: ${next3In})`;

    moves.push({
      step,
      outPlayer: bestMove.outPlayer,
      inPlayer: bestMove.inPlayer,
      priceDelta,
      remainingBankAfter: simBank,
      gain1Gw: bestMove.gain1Gw,
      gain5Gw: bestMove.gain5Gw,
      urgency: bestMove.urgency,
      reason,
    });
  }

  // Decide how many of the manager's available FTs to execute vs roll into next GW
  const withinFtMoves = moves.slice(0, transfersAvailable);
  const strongMoves = withinFtMoves.filter((m) => m.urgency === 'urgent' || m.urgency === 'upgrade');
  let recommendedCount = strongMoves.length;
  if (recommendedCount === 0 && withinFtMoves.length > 0 && (transfersAvailable >= 5 || withinFtMoves[0].gain5Gw >= 2.2)) {
    recommendedCount = 1;
  }

  const activeMoves = withinFtMoves.slice(0, Math.max(1, recommendedCount));
  const totalGain1Gw = Number(activeMoves.reduce((acc, m) => acc + m.gain1Gw, 0).toFixed(1));
  const totalGain5Gw = Number(activeMoves.reduce((acc, m) => acc + m.gain5Gw, 0).toFixed(1));
  const finalBank = activeMoves.length > 0 ? activeMoves[activeMoves.length - 1].remainingBankAfter : Number(bank.toFixed(1));
  const rolledRemaining = Math.max(0, transfersAvailable - recommendedCount);
  const rolledIntoNextGw = Math.min(5, rolledRemaining + 1);

  let verdictHeadline: string;
  let verdictSummary: string;
  if (recommendedCount === 0) {
    verdictHeadline = `Roll Your ${transfersAvailable} Free Transfer${transfersAvailable === 1 ? '' : 's'}`;
    verdictSummary = `Your starting XI already looks strong for GW ${nextGw}. Rolling gives you ${Math.min(5, transfersAvailable + 1)} FT next week for bigger fixture swings.`;
  } else if (recommendedCount < transfersAvailable) {
    verdictHeadline = `Use ${recommendedCount} of ${transfersAvailable} Free Transfers · Roll ${rolledRemaining} FT`;
    verdictSummary = `Execute ${recommendedCount === 1 ? 'Move #1' : `Moves #1–#${recommendedCount}`} for +${formatWhole(totalGain5Gw)} 5-GW xPts (leaving £${formatWhole(finalBank)}m ITB) and enter GW ${nextGw + 1} with ${rolledIntoNextGw} FT banked.`;
  } else {
    verdictHeadline =
      transfersAvailable === 1
        ? `Execute Your 1 Free Transfer (+${formatWhole(totalGain5Gw)} 5-GW xP)`
        : `Use All ${transfersAvailable} Free Transfers (+${formatWhole(totalGain5Gw)} 5-GW xP)`;
    verdictSummary = `Combined ${recommendedCount}-move upgrade within your £${formatWhole(bank)}m bank (leaves £${formatWhole(finalBank)}m ITB) while keeping every club at 3 players max.`;
  }

  return {
    transfersAvailable,
    recommendedCount,
    rolledIntoNextGw,
    moves: withinFtMoves,
    totalGain1Gw,
    totalGain5Gw,
    finalBank,
    verdictHeadline,
    verdictSummary,
  };
}

export interface BenchOrderSlot {
  player: FPLPlayer;
  teamShort: string;
  score: number;
  fixtureLabel: string;
  isBlank: boolean;
}

export interface PreDeadlineAuditResult {
  flaggedStarters: Array<{
    player: FPLPlayer;
    teamShort: string;
    severity: 'out' | 'doubt';
    detail: string;
  }>;
  yellowCardRisks: Array<{
    player: FPLPlayer;
    teamShort: string;
    yellowCards: number;
    threshold: 5 | 10;
    isStarter: boolean;
  }>;
  blankStarters: Array<{
    player: FPLPlayer;
    teamShort: string;
  }>;
  currentBenchOutfield: BenchOrderSlot[];
  optimalBenchOutfield: BenchOrderSlot[];
  benchOrderNeedsFix: boolean;
  optimizedPicks: SquadPick[];
  totalIssues: number;
}

/**
 * Pre-Deadline Team Check & Bench Order Optimizer:
 * Scans starters for injuries/suspensions, 4/9 yellow-card suspension thresholds,
 * blank Gameweek fixtures, and computes the optimal auto-sub bench priority order.
 */
export function computePreDeadlineAudit(params: {
  picks: SquadPick[];
  playersById: Map<number, FPLPlayer>;
  teamsById: Map<number, FPLTeam>;
  fixtures: FPLFixture[];
  nextGw: number;
}): PreDeadlineAuditResult {
  const { picks, playersById, teamsById, fixtures, nextGw } = params;

  const starters = [...picks].filter((p) => p.position <= 11).sort((a, b) => a.position - b.position);
  const benchAll = [...picks].filter((p) => p.position > 11).sort((a, b) => a.position - b.position);

  const flaggedStarters: PreDeadlineAuditResult['flaggedStarters'] = [];
  const blankStarters: PreDeadlineAuditResult['blankStarters'] = [];
  const yellowCardRisks: PreDeadlineAuditResult['yellowCardRisks'] = [];

  const activeThreshold: 5 | 10 = nextGw <= 19 ? 5 : 10;

  for (const pk of picks) {
    const pl = playersById.get(pk.playerId);
    if (!pl) continue;
    const teamShort = teamsById.get(pl.teamId)?.shortName ?? 'PL';
    const isStarter = pk.position <= 11;

    if (isStarter) {
      const hasChanceDrop =
        pl.chanceOfPlayingNextRound !== null && pl.chanceOfPlayingNextRound < 100;
      if (pl.status !== 'a' || hasChanceDrop) {
        const severity: 'out' | 'doubt' =
          pl.status === 'i' || pl.status === 's' || pl.status === 'u' || pl.chanceOfPlayingNextRound === 0
            ? 'out'
            : 'doubt';
        flaggedStarters.push({
          player: pl,
          teamShort,
          severity,
          detail:
            pl.news ||
            (severity === 'out'
              ? 'Unavailable for next Gameweek'
              : `${pl.chanceOfPlayingNextRound ?? 75}% chance of playing`),
        });
      }

      const nextFix = getUpcomingFixturesForTeam(pl.teamId, fixtures, teamsById, nextGw, 1)[0];
      if (nextFix?.isBlank) {
        blankStarters.push({ player: pl, teamShort });
      }
    }

    // Yellow card suspension watch: 4 YC before GW 20 (1 away from 1-match ban) or 9 YC before GW 33 (2-match ban)
    if (
      (activeThreshold === 5 && pl.yellowCards === 4) ||
      (activeThreshold === 10 && pl.yellowCards === 9 && nextGw <= 32)
    ) {
      yellowCardRisks.push({
        player: pl,
        teamShort,
        yellowCards: pl.yellowCards,
        threshold: activeThreshold,
        isStarter,
      });
    }
  }

  yellowCardRisks.sort((a, b) => Number(b.isStarter) - Number(a.isStarter) || b.player.xPts - a.player.xPts);

  // Separate Bench GK (position 12) and Outfield Subs (13, 14, 15)
  const benchGk = benchAll.find((pk) => {
    const pl = playersById.get(pk.playerId);
    return pl?.elementType === 1;
  });
  const benchOutfieldPicks = benchAll.filter((pk) => pk.playerId !== benchGk?.playerId);

  const scoreBenchSlot = (pk: SquadPick): BenchOrderSlot | null => {
    const pl = playersById.get(pk.playerId);
    if (!pl) return null;
    const teamShort = teamsById.get(pl.teamId)?.shortName ?? 'PL';
    const gwFixes = fixtures.filter(
      (f) => f.event === nextGw && (f.teamH === pl.teamId || f.teamA === pl.teamId)
    );
    const isBlank = gwFixes.length === 0;
    let fixtureScore = 0;
    let fixtureLabel = 'BGW';

    if (!isBlank) {
      fixtureLabel = gwFixes
        .map((f) => {
          const isHome = f.teamH === pl.teamId;
          const oppShort = teamsById.get(isHome ? f.teamA : f.teamH)?.shortName ?? 'PL';
          const diff = isHome ? f.teamHDifficulty : f.teamADifficulty;
          const fdrBoost = (6 - diff) / 3.1;
          const homeBoost = isHome ? 1.07 : 0.96;
          fixtureScore += pl.xPts * fdrBoost * homeBoost;
          return `${oppShort}(${isHome ? 'H' : 'A'})`;
        })
        .join(' + ');
    }

    const availFactor =
      pl.status === 'i' || pl.status === 's' || pl.status === 'u'
        ? 0.05
        : pl.status === 'd'
        ? Math.max(0.35, (pl.chanceOfPlayingNextRound ?? 50) / 100)
        : 1;
    const minutesFactor = pl.minutes >= 450 ? 1.0 : pl.minutes >= 180 ? 0.85 : 0.6;
    const score = Number((fixtureScore * availFactor * minutesFactor).toFixed(2));

    return {
      player: pl,
      teamShort,
      score,
      fixtureLabel,
      isBlank,
    };
  };

  const currentBenchOutfield = benchOutfieldPicks
    .map(scoreBenchSlot)
    .filter((s): s is BenchOrderSlot => Boolean(s));

  const optimalBenchOutfield = [...currentBenchOutfield].sort((a, b) => b.score - a.score);

  const benchOrderNeedsFix =
    currentBenchOutfield.length >= 2 &&
    currentBenchOutfield.some((slot, idx) => slot.player.id !== optimalBenchOutfield[idx]?.player.id);

  // Build updated picks with optimal bench priority order (positions 13, 14, 15)
  const optimizedPicks: SquadPick[] = [
    ...starters,
    ...(benchGk ? [{ ...benchGk, position: 12 }] : []),
    ...optimalBenchOutfield.map((slot, idx) => {
      const orig = benchOutfieldPicks.find((pk) => pk.playerId === slot.player.id);
      return {
        playerId: slot.player.id,
        position: (benchGk ? 13 : 12) + idx,
        multiplier: 0 as const,
        isCaptain: orig?.isCaptain ?? false,
        isViceCaptain: orig?.isViceCaptain ?? false,
      };
    }),
  ];

  const totalIssues =
    flaggedStarters.length +
    blankStarters.length +
    yellowCardRisks.filter((y) => y.isStarter).length +
    (benchOrderNeedsFix ? 1 : 0);

  return {
    flaggedStarters,
    yellowCardRisks,
    blankStarters,
    currentBenchOutfield,
    optimalBenchOutfield,
    benchOrderNeedsFix,
    optimizedPicks,
    totalIssues,
  };
}

export interface OptimalChipDraftResult {
  draftIds: number[];
  dgwPlayerCount: number;
  projected1GwXpts: number;
  projected5GwXpts: number;
  captainName: string;
}

/**
 * 1-Click Wildcard & Free Hit Draft Builder:
 * Generates a budget-legal, 3-per-club-compliant 15-man squad (2 GKP, 5 DEF, 5 MID, 3 FWD)
 * weighted by upcoming Double Gameweeks and 5-GW fixtures (Wildcard) or next-GW fixtures (Free Hit).
 */
export function buildOptimalChipDraft(params: {
  mode: 'wildcard' | 'freehit';
  totalBudget: number;
  players: FPLPlayer[];
  fixtures: FPLFixture[];
  teamsById: Map<number, FPLTeam>;
  nextGw: number;
}): OptimalChipDraftResult {
  const { mode, totalBudget, players, fixtures, teamsById, nextGw } = params;

  const teamDgwCount = new Map<number, number>();
  const teamNextGwFixes = new Map<number, FPLFixture[]>();

  for (const f of fixtures) {
    if (f.event === nextGw) {
      teamNextGwFixes.set(f.teamH, [...(teamNextGwFixes.get(f.teamH) ?? []), f]);
      teamNextGwFixes.set(f.teamA, [...(teamNextGwFixes.get(f.teamA) ?? []), f]);
    }
    if (f.event >= nextGw && f.event < nextGw + 5) {
      teamDgwCount.set(f.teamH, (teamDgwCount.get(f.teamH) ?? 0) + 1);
      teamDgwCount.set(f.teamA, (teamDgwCount.get(f.teamA) ?? 0) + 1);
    }
  }

  const scorePlayerForMode = (p: FPLPlayer): number => {
    const nextFixes = teamNextGwFixes.get(p.teamId) ?? [];
    if (mode === 'freehit') {
      if (nextFixes.length === 0) return -10;
      let score = 0;
      for (const f of nextFixes) {
        const isHome = f.teamH === p.teamId;
        const diff = isHome ? f.teamHDifficulty : f.teamADifficulty;
        score += p.xPts * ((6 - diff) / 3.0) * (isHome ? 1.08 : 0.96);
      }
      // Extra boost for Double Gameweek players in Free Hit
      return score + (nextFixes.length >= 2 ? 3.5 : 0);
    }

    // Wildcard: optimize over the next 5 Gameweeks + reward upcoming DGW clubs
    const fiveGw = estimateFiveGwScore(p, fixtures, teamsById, nextGw);
    const matchesIn5 = teamDgwCount.get(p.teamId) ?? 5;
    const dgwBonus = Math.max(0, matchesIn5 - 5) * 4.2;
    return fiveGw + dgwBonus + p.form * 0.45;
  };

  const selected: FPLPlayer[] = [];
  const perClub = new Map<number, number>();
  let budgetLeft = Number(totalBudget.toFixed(1));

  // Minimum realistic price floors per position so the optimizer never runs dry on final slots
  const minPriceByType: Record<1 | 2 | 3 | 4, number> = { 1: 4.0, 2: 4.0, 3: 4.5, 4: 4.5 };
  // Order picks: core starting spine first (MID/FWD/DEF/GKP), then budget bench enablers last
  const slotQueue: Array<{ elType: 1 | 2 | 3 | 4; benchSlot: boolean }> = [
    { elType: 3, benchSlot: false },
    { elType: 4, benchSlot: false },
    { elType: 3, benchSlot: false },
    { elType: 2, benchSlot: false },
    { elType: 3, benchSlot: false },
    { elType: 4, benchSlot: false },
    { elType: 2, benchSlot: false },
    { elType: 1, benchSlot: false },
    { elType: 3, benchSlot: false },
    { elType: 2, benchSlot: false },
    { elType: 4, benchSlot: false },
    { elType: 2, benchSlot: true },
    { elType: 3, benchSlot: true },
    { elType: 2, benchSlot: true },
    { elType: 1, benchSlot: true },
  ];

  slotQueue.forEach((slot, idx) => {
    const remaining = slotQueue.slice(idx + 1);
    const reserve = remaining.reduce((sum, s) => sum + minPriceByType[s.elType], 0);
    const maxForSlot = Number((budgetLeft - reserve).toFixed(1));
    const pickedIds = new Set(selected.map((p) => p.id));

    const eligible = players.filter(
      (p) =>
        p.elementType === slot.elType &&
        !pickedIds.has(p.id) &&
        p.status === 'a' &&
        (perClub.get(p.teamId) ?? 0) < 3 &&
        p.price <= maxForSlot + 0.001
    );

    const nailedEligible = eligible.filter((p) => p.minutes >= 90);
    const pool = nailedEligible.length > 0 ? nailedEligible : eligible;

    pool.sort((a, b) => {
      if (slot.benchSlot && mode === 'freehit') {
        // Free Hit saves money on bench to maximize the Starting XI!
        return a.price - b.price || scorePlayerForMode(b) - scorePlayerForMode(a);
      }
      return scorePlayerForMode(b) - scorePlayerForMode(a);
    });

    const pick = pool[0];
    if (pick) {
      selected.push(pick);
      perClub.set(pick.teamId, (perClub.get(pick.teamId) ?? 0) + 1);
      budgetLeft = Number((budgetLeft - pick.price).toFixed(1));
    }
  });

  // Compute Best XI 1-GW and 5-GW projections
  const gkps = selected.filter((p) => p.elementType === 1).sort((a, b) => b.xPts - a.xPts);
  const defs = selected.filter((p) => p.elementType === 2).sort((a, b) => b.xPts - a.xPts);
  const mids = selected.filter((p) => p.elementType === 3).sort((a, b) => b.xPts - a.xPts);
  const fwds = selected.filter((p) => p.elementType === 4).sort((a, b) => b.xPts - a.xPts);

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

  const projected1GwXpts = xi.reduce((acc, p) => acc + p.xPts, 0) + (topCap?.xPts ?? 0);
  const projected5GwXpts = xi.reduce(
    (acc, p) => acc + estimateFiveGwScore(p, fixtures, teamsById, nextGw),
    0
  );
  const dgwPlayerCount = selected.filter((p) => {
    if (mode === 'freehit') {
      return (teamNextGwFixes.get(p.teamId)?.length ?? 0) >= 2;
    }
    return (teamDgwCount.get(p.teamId) ?? 5) > 5;
  }).length;

  return {
    draftIds: selected.map((p) => p.id),
    dgwPlayerCount,
    projected1GwXpts,
    projected5GwXpts,
    captainName: topCap?.webName ?? '—',
  };
}

// ============================================================================
// 1. CAPTAINCY SHIELD VS. SWORD CALCULATOR
// ============================================================================

export interface CaptainShieldSwordComparison {
  shield: FPLPlayer;
  sword: FPLPlayer;
  shieldTeam: string;
  swordTeam: string;
  shieldFixture: string;
  swordFixture: string;
  shieldEoPct: number;
  swordEoPct: number;
  shieldDoubledXpts: number;
  swordDoubledXpts: number;
  expectedEdgeForSword: number;
  swordHaulRankGain: number;
  shieldHaulRankDrop: number;
  verdict: 'Shield Safe Hold' | 'Sword High-Upside Punt' | 'Balanced Split Call';
  summary: string;
}

export function computeCaptainShieldSword(params: {
  shield: FPLPlayer;
  sword: FPLPlayer;
  fixtures: FPLFixture[];
  teamsById: Map<number, FPLTeam>;
  nextGw: number;
}): CaptainShieldSwordComparison {
  const { shield, sword, fixtures, teamsById, nextGw } = params;

  const describeNextGw = (player: FPLPlayer) => {
    const gwFixes = fixtures.filter(
      (f) => f.event === nextGw && (f.teamH === player.teamId || f.teamA === player.teamId)
    );
    if (gwFixes.length === 0) return { label: 'Blank GW', mult: 0 };
    let mult = 0;
    const parts = gwFixes.map((f) => {
      const isHome = f.teamH === player.teamId;
      const opp = teamsById.get(isHome ? f.teamA : f.teamH)?.shortName ?? 'PL';
      const diff = isHome ? f.teamHDifficulty : f.teamADifficulty;
      mult += ((6 - diff) / 3.1) * (isHome ? 1.07 : 0.96);
      return `${opp}(${isHome ? 'H' : 'A'})`;
    });
    return { label: parts.join(' + '), mult };
  };

  const sFix = describeNextGw(shield);
  const wFix = describeNextGw(sword);

  // Estimate effective ownership among active managers (popular captains exceed raw TSB due to 2x cap rate)
  const shieldEoPct = Math.min(185, Math.max(15, Math.round(shield.selectedByPercent * 1.95)));
  const swordEoPct = Math.min(140, Math.max(4, Math.round(sword.selectedByPercent * 1.35)));

  const shieldDoubledXpts = Math.max(0, shield.xPts * 2 * Math.max(0.7, Math.min(1.8, sFix.mult || 1)));
  const swordDoubledXpts = Math.max(0, sword.xPts * 2 * Math.max(0.7, Math.min(1.8, wFix.mult || 1)));
  const expectedEdgeForSword = swordDoubledXpts - shieldDoubledXpts;

  // Scenario A: Sword hauls (12 pts raw) & Shield blanks (2 pts raw)
  // Net gain vs field = (200% - swordEo) * 12 + (0% - shieldEo) * 2 vs holding Shield
  const eoDiffFactor = Math.max(0.25, (shieldEoPct - swordEoPct) / 100);
  const swordHaulRankGain = Math.max(4, Math.round(10 * (1 + eoDiffFactor * 0.45)));
  const shieldHaulRankDrop = Math.max(4, Math.round(10 * (1 + eoDiffFactor * 0.55)));

  let verdict: CaptainShieldSwordComparison['verdict'] = 'Balanced Split Call';
  let summary = `Within ${formatWhole(Math.abs(expectedEdgeForSword))} projected pts — pick Shield to protect a lead or Sword to chase.`;

  if (expectedEdgeForSword >= 2) {
    verdict = 'Sword High-Upside Punt';
    summary = `${sword.webName} edges projection by +${formatWhole(expectedEdgeForSword)} pts with much lower EO (~${swordEoPct}% vs ~${shieldEoPct}%).`;
  } else if (expectedEdgeForSword <= -2 || shieldEoPct >= 110) {
    verdict = 'Shield Safe Hold';
    summary = `${shield.webName} carries ~${shieldEoPct}% effective ownership — going against costs ~${shieldHaulRankDrop} net pts if they haul.`;
  }

  return {
    shield,
    sword,
    shieldTeam: teamsById.get(shield.teamId)?.shortName ?? 'PL',
    swordTeam: teamsById.get(sword.teamId)?.shortName ?? 'PL',
    shieldFixture: sFix.label,
    swordFixture: wFix.label,
    shieldEoPct,
    swordEoPct,
    shieldDoubledXpts,
    swordDoubledXpts,
    expectedEdgeForSword,
    swordHaulRankGain,
    shieldHaulRankDrop,
    verdict,
    summary,
  };
}

// ============================================================================
// 2. WORTH TAKING A -4 / -8 HIT? CALCULATOR
// ============================================================================

export interface HitPaybackWeekRow {
  gw: number;
  outFixture: string;
  inFixture: string;
  outXpts: number;
  inXpts: number;
  weekDelta: number;
  cumulativeNetAfterHit: number;
}

export interface HitPaybackResult {
  outPlayer: FPLPlayer;
  inPlayer: FPLPlayer;
  hitCost: number;
  weeks: HitPaybackWeekRow[];
  breakEvenGw: number | null;
  breakEvenWeeks: number | null;
  net5GwProfit: number;
  verdict: 'Worth the Hit' | 'Borderline — Wait for FT' | 'Avoid the Hit';
  reason: string;
}

export function computeHitPayback(params: {
  outPlayer: FPLPlayer;
  inPlayer: FPLPlayer;
  hitCost: number;
  fixtures: FPLFixture[];
  teamsById: Map<number, FPLTeam>;
  nextGw: number;
}): HitPaybackResult {
  const { outPlayer, inPlayer, hitCost, fixtures, teamsById, nextGw } = params;

  const projectPlayerForGw = (p: FPLPlayer, gw: number, isFirstGw: boolean) => {
    const gwFixes = fixtures.filter(
      (f) => f.event === gw && (f.teamH === p.teamId || f.teamA === p.teamId)
    );
    if (gwFixes.length === 0) return { label: 'BGW', pts: 0 };

    const availFactor =
      isFirstGw && (p.status === 'i' || p.status === 's' || p.status === 'u')
        ? 0.05
        : isFirstGw && p.status === 'd'
        ? Math.max(0.35, (p.chanceOfPlayingNextRound ?? 50) / 100)
        : p.status === 'i'
        ? 0.6
        : 1;

    let pts = 0;
    const label = gwFixes
      .map((f) => {
        const isHome = f.teamH === p.teamId;
        const opp = teamsById.get(isHome ? f.teamA : f.teamH)?.shortName ?? 'PL';
        const diff = isHome ? f.teamHDifficulty : f.teamADifficulty;
        const fdrBoost = (6 - diff) / 3.05;
        const homeBoost = isHome ? 1.07 : 0.96;
        pts += Math.max(1.2, p.xPts) * fdrBoost * homeBoost * availFactor;
        return `${opp}(${isHome ? 'H' : 'A'})`;
      })
      .join(' + ');

    return { label, pts };
  };

  const weeks: HitPaybackWeekRow[] = [];
  let runningDelta = -hitCost;
  let breakEvenGw: number | null = null;
  let breakEvenWeeks: number | null = null;

  for (let offset = 0; offset < 5; offset++) {
    const gw = nextGw + offset;
    const outProj = projectPlayerForGw(outPlayer, gw, offset === 0);
    const inProj = projectPlayerForGw(inPlayer, gw, offset === 0);
    const weekDelta = inProj.pts - outProj.pts;
    runningDelta += weekDelta;

    if (breakEvenGw === null && runningDelta >= 0) {
      breakEvenGw = gw;
      breakEvenWeeks = offset + 1;
    }

    weeks.push({
      gw,
      outFixture: outProj.label,
      inFixture: inProj.label,
      outXpts: outProj.pts,
      inXpts: inProj.pts,
      weekDelta,
      cumulativeNetAfterHit: runningDelta,
    });
  }

  const net5GwProfit = weeks[weeks.length - 1]?.cumulativeNetAfterHit ?? -hitCost;
  let verdict: HitPaybackResult['verdict'] = 'Avoid the Hit';
  let reason = `Projects ${formatWhole(net5GwProfit)} net pts after the -${hitCost} hit over 5 GWs — roll your transfer instead.`;

  if (net5GwProfit >= 4 && breakEvenWeeks !== null && breakEvenWeeks <= 3) {
    verdict = 'Worth the Hit';
    reason = `Pays off the -${hitCost} hit by GW ${breakEvenGw} (${breakEvenWeeks} GW${breakEvenWeeks === 1 ? '' : 's'}) and yields +${formatWhole(net5GwProfit)} net pts over 5 GWs.`;
  } else if (net5GwProfit >= 0) {
    verdict = 'Borderline — Wait for FT';
    reason = `Breaks even in GW ${breakEvenGw ?? nextGw + 4} with +${formatWhole(net5GwProfit)} net pts over 5 GWs — only take the hit if ${outPlayer.webName} is injured or blanking.`;
  }

  return {
    outPlayer,
    inPlayer,
    hitCost,
    weeks,
    breakEvenGw,
    breakEvenWeeks,
    net5GwProfit,
    verdict,
    reason,
  };
}

// ============================================================================
// 3. FIXTURE SWING RADAR & ROTATING DEFENDER/GK PAIRS
// ============================================================================

export interface ClubFixtureSwing {
  team: FPLTeam;
  direction: 'green-turn' | 'red-turn';
  currentWindowFdr: number;
  upcomingWindowFdr: number;
  swingDelta: number;
  turnGw: number;
  topTarget: FPLPlayer | null;
  upcomingFixtures: Array<{ gw: number; label: string; difficulty: number }>;
}

export interface RotatingPairRecommendation {
  position: 'DEF' | 'GKP';
  teamA: FPLTeam;
  teamB: FPLTeam;
  playerA: FPLPlayer;
  playerB: FPLPlayer;
  combinedPrice: number;
  greenWeeksCount: number;
  avgBestFdr: number;
  schedule: Array<{
    gw: number;
    chosenTeamShort: string;
    chosenPlayerName: string;
    opponentLabel: string;
    difficulty: number;
  }>;
}

export function computeFixtureSwingsAndRotations(params: {
  teams: FPLTeam[];
  fixtures: FPLFixture[];
  players: FPLPlayer[];
  teamsById: Map<number, FPLTeam>;
  nextGw: number;
}): {
  greenSwings: ClubFixtureSwing[];
  redSwings: ClubFixtureSwing[];
  defPairs: RotatingPairRecommendation[];
  gkpPairs: RotatingPairRecommendation[];
} {
  const { teams, fixtures, players, teamsById, nextGw } = params;

  const getTeamGwFixtures = (teamId: number, gw: number) =>
    fixtures.filter((f) => f.event === gw && (f.teamH === teamId || f.teamA === teamId));

  const avgFdrInRange = (teamId: number, startGw: number, count: number) => {
    let sum = 0;
    let total = 0;
    for (let g = startGw; g < startGw + count; g++) {
      const fs = getTeamGwFixtures(teamId, g);
      if (fs.length === 0) {
        sum += 5;
        total += 1;
      } else {
        for (const f of fs) {
          sum += f.teamH === teamId ? f.teamHDifficulty : f.teamADifficulty;
          total += 1;
        }
      }
    }
    return total > 0 ? sum / total : 3;
  };

  // Fixture Swings: compare immediate 2-GW stretch vs the 4-GW stretch starting at nextGw + 2
  const swings: ClubFixtureSwing[] = teams.map((team) => {
    const currentFdr = avgFdrInRange(team.id, nextGw, 2);
    const turnGw = nextGw + 2;
    const upcomingFdr = avgFdrInRange(team.id, turnGw, 4);
    const swingDelta = currentFdr - upcomingFdr; // positive = turning easier (green)

    const topTarget =
      players
        .filter((p) => p.teamId === team.id && p.status === 'a' && p.elementType >= 2)
        .sort((a, b) => b.xPts - a.xPts)[0] ?? null;

    const upcomingFixtures: Array<{ gw: number; label: string; difficulty: number }> = [];
    for (let g = turnGw; g < turnGw + 4; g++) {
      const fs = getTeamGwFixtures(team.id, g);
      if (fs.length === 0) {
        upcomingFixtures.push({ gw: g, label: 'BGW', difficulty: 5 });
      } else {
        const f = fs[0];
        const isHome = f.teamH === team.id;
        const opp = teamsById.get(isHome ? f.teamA : f.teamH)?.shortName ?? 'PL';
        upcomingFixtures.push({
          gw: g,
          label: `${opp}(${isHome ? 'H' : 'A'})`,
          difficulty: isHome ? f.teamHDifficulty : f.teamADifficulty,
        });
      }
    }

    return {
      team,
      direction: swingDelta >= 0 ? 'green-turn' : 'red-turn',
      currentWindowFdr: currentFdr,
      upcomingWindowFdr: upcomingFdr,
      swingDelta,
      turnGw,
      topTarget,
      upcomingFixtures,
    };
  });

  const greenSwings = swings
    .filter((s) => s.swingDelta > 0.25)
    .sort((a, b) => b.swingDelta - a.swingDelta || a.upcomingWindowFdr - b.upcomingWindowFdr)
    .slice(0, 4);

  const redSwings = swings
    .filter((s) => s.swingDelta < -0.25)
    .sort((a, b) => a.swingDelta - b.swingDelta || b.upcomingWindowFdr - a.upcomingWindowFdr)
    .slice(0, 4);

  // Rotating Pairs (DEF <= £5.2m and GKP <= £5.0m) over next 6 GWs
  const buildPairs = (elType: 1 | 2, maxPrice: number, limit: number): RotatingPairRecommendation[] => {
    const bestPerTeam = new Map<number, FPLPlayer>();
    for (const p of players) {
      if (p.elementType !== elType || p.status !== 'a' || p.price > maxPrice || p.minutes < 180) continue;
      const existing = bestPerTeam.get(p.teamId);
      if (!existing || p.xPts > existing.xPts) {
        bestPerTeam.set(p.teamId, p);
      }
    }

    const candidates = Array.from(bestPerTeam.values());
    const pairs: RotatingPairRecommendation[] = [];

    for (let i = 0; i < candidates.length; i++) {
      for (let j = i + 1; j < candidates.length; j++) {
        const pA = candidates[i];
        const pB = candidates[j];
        const teamA = teamsById.get(pA.teamId);
        const teamB = teamsById.get(pB.teamId);
        if (!teamA || !teamB) continue;

        const schedule: RotatingPairRecommendation['schedule'] = [];
        let fdrSum = 0;
        let greenWeeksCount = 0;

        for (let offset = 0; offset < 6; offset++) {
          const gw = nextGw + offset;
          const fA = getTeamGwFixtures(teamA.id, gw)[0];
          const fB = getTeamGwFixtures(teamB.id, gw)[0];

          const scoreFixture = (f: FPLFixture | undefined, teamId: number) => {
            if (!f) return { diff: 5, label: 'BGW', homeBonus: 0 };
            const isHome = f.teamH === teamId;
            const opp = teamsById.get(isHome ? f.teamA : f.teamH)?.shortName ?? 'PL';
            const diff = isHome ? f.teamHDifficulty : f.teamADifficulty;
            return { diff, label: `${opp}(${isHome ? 'H' : 'A'})`, homeBonus: isHome ? -0.15 : 0 };
          };

          const sA = scoreFixture(fA, teamA.id);
          const sB = scoreFixture(fB, teamB.id);
          const pickA = sA.diff + sA.homeBonus <= sB.diff + sB.homeBonus;

          const chosen = pickA ? sA : sB;
          fdrSum += chosen.diff;
          if (chosen.diff <= 2) greenWeeksCount++;

          schedule.push({
            gw,
            chosenTeamShort: pickA ? teamA.shortName : teamB.shortName,
            chosenPlayerName: pickA ? pA.webName : pB.webName,
            opponentLabel: chosen.label,
            difficulty: chosen.diff,
          });
        }

        pairs.push({
          position: elType === 1 ? 'GKP' : 'DEF',
          teamA,
          teamB,
          playerA: pA,
          playerB: pB,
          combinedPrice: pA.price + pB.price,
          greenWeeksCount,
          avgBestFdr: fdrSum / 6,
          schedule,
        });
      }
    }

    return pairs
      .sort(
        (a, b) =>
          b.greenWeeksCount - a.greenWeeksCount ||
          a.avgBestFdr - b.avgBestFdr ||
          a.combinedPrice - b.combinedPrice
      )
      .slice(0, limit);
  };

  return {
    greenSwings,
    redSwings,
    defPairs: buildPairs(2, 5.2, 4),
    gkpPairs: buildPairs(1, 5.0, 3),
  };
}

// ============================================================================
// 4. POST-GAMEWEEK LUCK & HINDSIGHT REPORT
// ============================================================================

export interface PostGwReviewReport {
  gw: number;
  actualPoints: number;
  gwAverage: number;
  expectedSquadBaseline: number;
  luckDelta: number;
  luckLabel: 'Clinical Overperformance' | 'Right On Expectation' | 'Unlucky Variance — Hold';
  pointsOnBench: number;
  hitsTaken: number;
  captainName: string;
  captainEventPts: number;
  bestXiName: string;
  bestXiEventPts: number;
  missedCaptainPts: number;
  unluckyHolds: Array<{ player: FPLPlayer; teamShort: string; expectedGi: number; actualPts: number }>;
  sellSignals: Array<{ player: FPLPlayer; teamShort: string; xPts: number; form: number }>;
}

export function computePostGwReview(params: {
  selectedGwEntry: GameweekHistoryEntry | null;
  picks: SquadPick[];
  playersById: Map<number, FPLPlayer>;
  teamsById: Map<number, FPLTeam>;
}): PostGwReviewReport | null {
  const { selectedGwEntry, picks, playersById, teamsById } = params;
  if (!selectedGwEntry) return null;

  const starters = picks
    .filter((pk) => pk.position <= 11)
    .map((pk) => ({ pick: pk, player: playersById.get(pk.playerId) }))
    .filter((x): x is { pick: SquadPick; player: FPLPlayer } => Boolean(x.player));

  const captainRow = starters.find((s) => s.pick.isCaptain) ?? starters[0];
  const bestXiRow = [...starters].sort((a, b) => b.player.livePoints - a.player.livePoints)[0];

  const captainEventPts = captainRow ? captainRow.player.livePoints * 2 : 0;
  const bestXiEventPts = bestXiRow ? bestXiRow.player.livePoints * 2 : 0;
  const missedCaptainPts = Math.max(0, bestXiEventPts - captainEventPts);

  const squadXptsSum =
    starters.reduce((sum, s) => sum + s.player.xPts, 0) + (captainRow?.player.xPts ?? 0);
  // Blend squad xPts and GW average for a realistic expected baseline
  const expectedSquadBaseline = Math.round(squadXptsSum * 0.65 + selectedGwEntry.averagePoints * 0.35);
  const luckDelta = selectedGwEntry.points - expectedSquadBaseline;

  let luckLabel: PostGwReviewReport['luckLabel'] = 'Right On Expectation';
  if (luckDelta >= 8) luckLabel = 'Clinical Overperformance';
  else if (luckDelta <= -7) luckLabel = 'Unlucky Variance — Hold';

  // Squad players with strong underlying xG+xA / xPts despite low recent output -> Unlucky Hold
  const squadPlayers = picks
    .map((pk) => playersById.get(pk.playerId))
    .filter((p): p is FPLPlayer => Boolean(p));

  const unluckyHolds = squadPlayers
    .filter((p) => p.elementType >= 2 && (p.xG + p.xA >= 2.5 || p.xPts >= 5) && p.livePoints <= 3)
    .sort((a, b) => b.xG + b.xA - (a.xG + a.xA))
    .slice(0, 3)
    .map((p) => ({
      player: p,
      teamShort: teamsById.get(p.teamId)?.shortName ?? 'PL',
      expectedGi: p.xG + p.xA,
      actualPts: p.livePoints,
    }));

  const sellSignals = squadPlayers
    .filter((p) => p.elementType >= 2 && (p.status !== 'a' || (p.form < 3 && p.xPts < 3.5)))
    .sort((a, b) => a.xPts - b.xPts)
    .slice(0, 3)
    .map((p) => ({
      player: p,
      teamShort: teamsById.get(p.teamId)?.shortName ?? 'PL',
      xPts: p.xPts,
      form: p.form,
    }));

  return {
    gw: selectedGwEntry.event,
    actualPoints: selectedGwEntry.points,
    gwAverage: selectedGwEntry.averagePoints,
    expectedSquadBaseline,
    luckDelta,
    luckLabel,
    pointsOnBench: selectedGwEntry.pointsOnBench,
    hitsTaken: selectedGwEntry.transfersCost,
    captainName: captainRow?.player.webName ?? '—',
    captainEventPts,
    bestXiName: bestXiRow?.player.webName ?? '—',
    bestXiEventPts,
    missedCaptainPts,
    unluckyHolds,
    sellSignals,
  };
}

// ============================================================================
// 5. MINI-LEAGUE CATCH & DEFEND STRATEGY ENGINE (PRO)
// ============================================================================

export interface StrategyPlayerPick {
  player: FPLPlayer;
  teamShort: string;
  projected5Gw: number;
  reason: string;
}

export interface LeagueClimbStrategyResult {
  remainingGws: number;
  userRank: number;
  userPoints: number;
  isFirstPlace: boolean;
  // Attack — catching rivals above
  targetRival: {
    entryId: number;
    rank: number;
    teamName: string;
    managerName: string;
    totalPoints: number;
    captainName: string;
    captainId: number;
  } | null;
  gapToTarget: number;
  ptsPerGwToCatch: number;
  attackMode: 'Title Defense Pace' | 'Surgical Differential' | 'Targeted Sword Play' | 'High-Variance Chase';
  attackCaptainPick: { player: FPLPlayer; teamShort: string; doubledXpts: number; note: string } | null;
  attackBuyTargets: StrategyPlayerPick[];
  existingAttackWeapons: StrategyPlayerPick[];
  attackRules: string[];
  // Defend — stopping chasers below
  chaserRival: {
    entryId: number;
    rank: number;
    teamName: string;
    managerName: string;
    totalPoints: number;
    captainName: string;
    captainId: number;
  } | null;
  leadOverChaser: number;
  ptsPerGwChaserNeeds: number;
  defenseThreatLevel: 'Danger Zone' | 'Watch Closely' | 'Commanding Cushion' | 'No Tracked Chasers';
  shieldCaptainPick: { player: FPLPlayer; teamShort: string; doubledXpts: number; note: string } | null;
  blockTransferTargets: StrategyPlayerPick[];
  chaserBiggestWeapons: StrategyPlayerPick[];
  defenseRules: string[];
}

export function computeLeagueClimbStrategy(params: {
  miniLeague: MiniLeagueData;
  managerId: number;
  userPoints: number;
  userStarterIds: number[];
  userSquadIds: number[];
  userCaptainId: number;
  userBank: number;
  allPlayers: FPLPlayer[];
  fixtures: FPLFixture[];
  playersById: Map<number, FPLPlayer>;
  teamsById: Map<number, FPLTeam>;
  currentGw: number;
  nextGw: number;
  selectedTargetId?: number | null;
  selectedChaserId?: number | null;
}): LeagueClimbStrategyResult {
  const {
    miniLeague,
    managerId,
    userPoints,
    userStarterIds,
    userSquadIds,
    userCaptainId,
    userBank,
    allPlayers,
    fixtures,
    playersById,
    teamsById,
    currentGw,
    nextGw,
    selectedTargetId,
    selectedChaserId,
  } = params;

  const remainingGws = Math.max(1, 38 - currentGw);
  const sorted = [...miniLeague.rivals].sort((a, b) => a.rank - b.rank || b.totalPoints - a.totalPoints);
  const userIdx = sorted.findIndex((r) => r.entryId === managerId);
  const userEntry = userIdx >= 0 ? sorted[userIdx] : null;
  const userRank = userEntry?.rank ?? 1;
  const effectiveUserPoints = userEntry?.totalPoints ?? userPoints;
  const isFirstPlace = userIdx === 0 || (userIdx === -1 && userRank === 1);

  const rivalsAbove =
    userIdx > 0
      ? sorted.slice(0, userIdx)
      : sorted.filter((r) => r.entryId !== managerId && r.totalPoints > effectiveUserPoints);

  const rivalsBelow =
    userIdx >= 0
      ? sorted.slice(userIdx + 1)
      : sorted.filter((r) => r.entryId !== managerId && r.totalPoints <= effectiveUserPoints);

  // Target above defaults to immediate rival 1 place ahead (or 1st place if chosen)
  const chosenTarget =
    (selectedTargetId ? rivalsAbove.find((r) => r.entryId === selectedTargetId) : null) ??
    rivalsAbove[rivalsAbove.length - 1] ??
    null;

  // Chaser below defaults to immediate rival 1 place behind
  const chosenChaser =
    (selectedChaserId ? rivalsBelow.find((r) => r.entryId === selectedChaserId) : null) ??
    rivalsBelow[0] ??
    null;

  const userSquadSet = new Set(userSquadIds);
  const userStarterSet = new Set(userStarterIds);

  // --- ATTACK COMPUTATION ---
  const gapToTarget = chosenTarget ? Math.max(0, chosenTarget.totalPoints - effectiveUserPoints) : 0;
  const ptsPerGwToCatch = chosenTarget ? Math.max(1, Math.ceil((gapToTarget + 1) / remainingGws)) : 0;

  let attackMode: LeagueClimbStrategyResult['attackMode'] = 'Title Defense Pace';
  if (chosenTarget) {
    if (gapToTarget <= 15) attackMode = 'Surgical Differential';
    else if (gapToTarget <= 45) attackMode = 'Targeted Sword Play';
    else attackMode = 'High-Variance Chase';
  }

  const targetStarterSet = new Set(chosenTarget?.starterIds ?? []);
  const targetCaptainId = chosenTarget?.captainId ?? 0;
  const targetCaptainPlayer = playersById.get(targetCaptainId);

  // Best Sword Captain from user's own starters (prefer someone NOT captained by target, ideally not owned)
  const userStarterPlayers = userStarterIds
    .map((id) => playersById.get(id))
    .filter((p): p is FPLPlayer => Boolean(p && p.status === 'a'));

  const diffCaptainCandidates = userStarterPlayers
    .filter((p) => p.id !== targetCaptainId)
    .sort((a, b) => {
      const aUnownedBonus = targetStarterSet.has(a.id) ? 0 : 1.5;
      const bUnownedBonus = targetStarterSet.has(b.id) ? 0 : 1.5;
      return b.xPts + bUnownedBonus - (a.xPts + aUnownedBonus);
    });

  const bestSwordCap = diffCaptainCandidates[0] ?? userStarterPlayers.sort((a, b) => b.xPts - a.xPts)[0] ?? null;
  const attackCaptainPick = bestSwordCap
    ? {
        player: bestSwordCap,
        teamShort: teamsById.get(bestSwordCap.teamId)?.shortName ?? 'PL',
        doubledXpts: bestSwordCap.xPts * 2,
        note: !chosenTarget
          ? 'Highest projected starter to keep stretching your #1 lead.'
          : !targetStarterSet.has(bestSwordCap.id)
          ? `${chosenTarget.teamName} does not own ${bestSwordCap.webName} — every return counts 2x directly against them.`
          : `Splits captaincy against ${chosenTarget.teamName}'s ${targetCaptainPlayer?.webName ?? 'captain'} to create a live swing.`,
      }
    : null;

  // Existing Attacking Weapons in your XI that the target above doesn't own
  const existingAttackWeapons: StrategyPlayerPick[] = chosenTarget
    ? userStarterPlayers
        .filter((p) => !targetStarterSet.has(p.id))
        .map((p) => ({
          player: p,
          teamShort: teamsById.get(p.teamId)?.shortName ?? 'PL',
          projected5Gw: estimateFiveGwScore(p, fixtures, teamsById, nextGw),
          reason: `Unowned by #${chosenTarget.rank} ${chosenTarget.teamName} — hold & start`,
        }))
        .sort((a, b) => b.projected5Gw - a.projected5Gw)
        .slice(0, 4)
    : [];

  // Differential Transfer Targets to BUY (unowned by YOU and unowned by TARGET ABOVE)
  const attackBuyTargets: StrategyPlayerPick[] = allPlayers
    .filter(
      (p) =>
        p.status === 'a' &&
        p.elementType >= 2 &&
        !userSquadSet.has(p.id) &&
        !targetStarterSet.has(p.id) &&
        p.minutes >= 180
    )
    .map((p) => ({
      player: p,
      teamShort: teamsById.get(p.teamId)?.shortName ?? 'PL',
      projected5Gw: estimateFiveGwScore(p, fixtures, teamsById, nextGw),
      reason:
        p.selectedByPercent <= 15
          ? `Low-EO differential (${formatWhole(p.selectedByPercent)}% TSB) · £${formatWhole(p.price)}m`
          : `High-upside swing pick unowned by target · £${formatWhole(p.price)}m`,
    }))
    .sort((a, b) => b.projected5Gw - a.projected5Gw)
    .slice(0, 4);

  const attackRules: string[] = chosenTarget
    ? [
        `Target pace: outscore #${chosenTarget.rank} ${chosenTarget.teamName} by +${ptsPerGwToCatch} pts per GW over the remaining ${remainingGws} GWs.`,
        gapToTarget <= 15
          ? 'Do NOT take panicked -4 hits — 1 well-timed differential transfer or split captaincy closes a sub-15 pt gap cleanly.'
          : gapToTarget <= 45
          ? 'Split captaincy whenever your differential projects within 2 xP of their captain, and hold 2–3 unowned attackers.'
          : 'Avoid copying their template picks — attack opposite captaincy, target Double Gameweeks aggressively, and save chips for swing weeks.',
        `Your current bank (£${formatWhole(userBank)}m) lets you upgrade a weak bench/mid slot into an unowned differential without dismantling core premiums.`,
      ]
    : [
        'You hold #1 spot — switch priority from risky punts to protecting your lead while adding high-floor form picks.',
        'Save your remaining chips for Double Gameweeks so chasers cannot ambush you with a Bench Boost or Triple Captain.',
      ];

  // --- DEFEND COMPUTATION ---
  const leadOverChaser = chosenChaser ? Math.max(0, effectiveUserPoints - chosenChaser.totalPoints) : 0;
  const ptsPerGwChaserNeeds = chosenChaser ? Math.max(1, Math.ceil((leadOverChaser + 1) / remainingGws)) : 0;

  let defenseThreatLevel: LeagueClimbStrategyResult['defenseThreatLevel'] = 'No Tracked Chasers';
  if (chosenChaser) {
    if (leadOverChaser <= 15) defenseThreatLevel = 'Danger Zone';
    else if (leadOverChaser <= 35) defenseThreatLevel = 'Watch Closely';
    else defenseThreatLevel = 'Commanding Cushion';
  }

  // Top 3 chasers below you — find the players they own that YOU don't own (their biggest comeback weapons)
  const topChasers = chosenChaser
    ? [chosenChaser, ...rivalsBelow.filter((r) => r.entryId !== chosenChaser.entryId)].slice(0, 3)
    : [];

  const chaserThreatCounts = new Map<number, number>();
  for (const ch of topChasers) {
    for (const pid of ch.starterIds) {
      if (!userStarterSet.has(pid)) {
        chaserThreatCounts.set(pid, (chaserThreatCounts.get(pid) ?? 0) + 1);
      }
    }
  }

  const chaserBiggestWeapons: StrategyPlayerPick[] = Array.from(chaserThreatCounts.entries())
    .map(([pid, count]) => {
      const p = playersById.get(pid);
      if (!p) return null;
      return {
        player: p,
        teamShort: teamsById.get(p.teamId)?.shortName ?? 'PL',
        projected5Gw: estimateFiveGwScore(p, fixtures, teamsById, nextGw),
        reason:
          count > 1
            ? `Owned by ${count} of your top ${topChasers.length} chasers · £${formatWhole(p.price)}m`
            : `Owned by #${chosenChaser?.rank ?? ''} ${chosenChaser?.teamName ?? 'chaser'} · £${formatWhole(p.price)}m`,
        count,
      };
    })
    .filter((x): x is StrategyPlayerPick & { count: number } => Boolean(x))
    .sort((a, b) => b.count - a.count || b.projected5Gw - a.projected5Gw)
    .slice(0, 4)
    .map(({ player, teamShort, projected5Gw, reason }) => ({
      player,
      teamShort,
      projected5Gw,
      reason,
    }));

  // Block Transfers: highest-threat players owned by chasers that are NOT in your 15-man squad at all
  const blockTransferTargets = chaserBiggestWeapons
    .filter((item) => !userSquadSet.has(item.player.id) && item.player.status === 'a')
    .slice(0, 3);

  // Shield Captain: match the chaser's captain if you own them, or pick highest-EO template captain
  const chaserCapPlayer = chosenChaser ? playersById.get(chosenChaser.captainId) ?? null : null;
  const userCapPlayer = playersById.get(userCaptainId) ?? null;
  const shieldCapCandidate =
    (chaserCapPlayer && userStarterSet.has(chaserCapPlayer.id) ? chaserCapPlayer : null) ??
    [...userStarterPlayers].sort((a, b) => b.selectedByPercent - a.selectedByPercent)[0] ??
    userCapPlayer;

  const shieldCaptainPick = shieldCapCandidate
    ? {
        player: shieldCapCandidate,
        teamShort: teamsById.get(shieldCapCandidate.teamId)?.shortName ?? 'PL',
        doubledXpts: shieldCapCandidate.xPts * 2,
        note:
          chosenChaser && chaserCapPlayer && chaserCapPlayer.id === shieldCapCandidate.id
            ? `Matches #${chosenChaser.rank} ${chosenChaser.teamName}'s captain — cancels out their biggest single-week swing.`
            : `Highest-EO Shield captain in your XI (${formatWhole(shieldCapCandidate.selectedByPercent)}% TSB) to protect your cushion.`,
      }
    : null;

  const defenseRules: string[] = chosenChaser
    ? [
        leadOverChaser <= 20
          ? `Lead is only +${leadOverChaser} pts — mirror #${chosenChaser.rank} ${chosenChaser.teamName}'s captain when fixtures are close so one haul cannot overtake you.`
          : `You hold a +${leadOverChaser} pt buffer (chaser needs +${ptsPerGwChaserNeeds} pts/GW) — play high-floor template picks and protect Free Transfers.`,
        'Never give away free points with -4 or -8 hits when defending a lead — force chasers behind you to take the risks and hits.',
        blockTransferTargets.length > 0
          ? `Consider blocking ${blockTransferTargets[0].player.webName} (${blockTransferTargets[0].teamShort}) if they hit a green fixture run to shut down your chaser's differential.`
          : 'You already mirror the core threats of your closest chasers — keep your bench auto-sub order sharp.',
      ]
    : ['No rivals are trailing you in the tracked standings — focus 100% on the Attack Playbook to climb up the table.'];

  return {
    remainingGws,
    userRank,
    userPoints: effectiveUserPoints,
    isFirstPlace,
    targetRival: chosenTarget
      ? {
          entryId: chosenTarget.entryId,
          rank: chosenTarget.rank,
          teamName: chosenTarget.teamName,
          managerName: chosenTarget.managerName,
          totalPoints: chosenTarget.totalPoints,
          captainName: targetCaptainPlayer?.webName ?? '—',
          captainId: chosenTarget.captainId,
        }
      : null,
    gapToTarget,
    ptsPerGwToCatch,
    attackMode,
    attackCaptainPick,
    attackBuyTargets,
    existingAttackWeapons,
    attackRules,
    chaserRival: chosenChaser
      ? {
          entryId: chosenChaser.entryId,
          rank: chosenChaser.rank,
          teamName: chosenChaser.teamName,
          managerName: chosenChaser.managerName,
          totalPoints: chosenChaser.totalPoints,
          captainName: chaserCapPlayer?.webName ?? '—',
          captainId: chosenChaser.captainId,
        }
      : null,
    leadOverChaser,
    ptsPerGwChaserNeeds,
    defenseThreatLevel,
    shieldCaptainPick,
    blockTransferTargets,
    chaserBiggestWeapons,
    defenseRules,
  };
}

export type BestXIMode = 'current' | 'free_transfers' | 'hit';

export interface BestXITransferMove {
  step: number;
  outPlayer: FPLPlayer;
  inPlayer: FPLPlayer;
  priceDelta: number; // positive = spends from bank, negative = frees bank
  bankAfter: number;
  gwXptsDelta: number; // direct player GW xPts change
  xiXptsDelta: number; // actual Best XI xPts change after this move
}

export interface BestXIScenarioResult {
  mode: BestXIMode;
  requestedTransfers: number;
  freeTransfersAvailable: number;
  freeTransfersUsed: number;
  hitTransfers: number;
  hitCost: number;
  moves: BestXITransferMove[];
  optimizedPicks: SquadPick[];
  captainPlayer: FPLPlayer | null;
  viceCaptainPlayer: FPLPlayer | null;
  formationLabel: string;
  grossXpts: number;
  netXpts: number;
  baselineXpts: number;
  netGainVsCurrent: number;
  finalBank: number;
}

/**
 * Optimizes a manager's Best XI for the upcoming Gameweek across three modes:
 * 1. 'current'        — 0 transfers (optimal formation, starters, captain & bench from current 15-man squad)
 * 2. 'free_transfers' — uses the manager's exact Free Transfers (1–5 FT) to maximize GW Best XI xPts
 * 3. 'hit'            — uses Free Transfers + chosen hit transfers (-4, -8, -12, -16 pts) to maximize GW Best XI xPts
 *
 * Strictly enforces FPL rules: same-position swaps, live bank + selling price budget, max 3 players per club,
 * valid formation (1 GKP, >=3 DEF, >=2 MID, >=1 FWD), and skips blank/injured/suspended incoming targets.
 */
export function computeBestXIScenario(params: {
  mode: BestXIMode;
  freeTransfers: number;
  hitCount: number; // extra transfers beyond freeTransfers when mode === 'hit' (1 => -4, 2 => -8, etc.)
  bank: number;
  picks: SquadPick[];
  allPlayers: FPLPlayer[];
  playersById: Map<number, FPLPlayer>;
  fixtures: FPLFixture[];
  nextGw: number;
}): BestXIScenarioResult {
  const { mode, bank, picks, allPlayers, playersById, fixtures, nextGw } = params;
  const freeTransfersAvailable = Math.max(1, Math.min(5, Math.round(params.freeTransfers || 1)));
  const requestedHitTransfers = mode === 'hit' ? Math.max(1, Math.min(4, Math.round(params.hitCount || 1))) : 0;
  const requestedTransfers =
    mode === 'current'
      ? 0
      : mode === 'free_transfers'
      ? freeTransfersAvailable
      : freeTransfersAvailable + requestedHitTransfers;

  // Determine which clubs have a fixture in nextGw
  const playingTeamIds = new Set<number>();
  for (const f of fixtures) {
    if (f.event === nextGw) {
      playingTeamIds.add(f.teamH);
      playingTeamIds.add(f.teamA);
    }
  }
  const hasScheduleForGw = playingTeamIds.size > 0;

  const getEffXpts = (p: FPLPlayer): number => {
    if (hasScheduleForGw && !playingTeamIds.has(p.teamId)) return 0;
    if (p.status === 'i' || p.status === 's' || p.status === 'u') return 0;
    if (p.status === 'd') {
      const chance = p.chanceOfPlayingNextRound ?? 65;
      return Number((p.xPts * (chance / 100)).toFixed(2));
    }
    return p.xPts;
  };

  // Build optimal starting XI + bench order + captaincy for any 15-man squad
  const buildOptimalXI = (squad: FPLPlayer[]) => {
    const sortedWithScore = squad.map((p) => ({ p, score: getEffXpts(p) }));
    const gkps = sortedWithScore.filter((x) => x.p.elementType === 1).sort((a, b) => b.score - a.score || b.p.xPts - a.p.xPts);
    const defs = sortedWithScore.filter((x) => x.p.elementType === 2).sort((a, b) => b.score - a.score || b.p.xPts - a.p.xPts);
    const mids = sortedWithScore.filter((x) => x.p.elementType === 3).sort((a, b) => b.score - a.score || b.p.xPts - a.p.xPts);
    const fwds = sortedWithScore.filter((x) => x.p.elementType === 4).sort((a, b) => b.score - a.score || b.p.xPts - a.p.xPts);

    const chosenGk = gkps[0];
    const benchGk = gkps[1];
    const mustOutfield = [...defs.slice(0, 3), ...mids.slice(0, 2), ...fwds.slice(0, 1)];
    const mustIds = new Set(mustOutfield.map((x) => x.p.id));
    const remainingOutfield = [...defs, ...mids, ...fwds]
      .filter((x) => !mustIds.has(x.p.id))
      .sort((a, b) => b.score - a.score || b.p.xPts - a.p.xPts);

    const bestOutfield10 = [...mustOutfield, ...remainingOutfield.slice(0, 4)].sort(
      (a, b) => a.p.elementType - b.p.elementType || b.score - a.score
    );
    const benchOutfield = remainingOutfield.slice(4);

    const starters = chosenGk ? [chosenGk, ...bestOutfield10] : [...bestOutfield10];
    const capRank = [...starters].sort((a, b) => b.score - a.score || b.p.xPts - a.p.xPts);
    const cap = capRank[0] ?? null;
    const vc = capRank[1] ?? null;

    const grossXpts = Number(
      starters.reduce((acc, item) => acc + item.score * (item.p.id === cap?.p.id ? 2 : 1), 0).toFixed(1)
    );

    const defCount = bestOutfield10.filter((x) => x.p.elementType === 2).length;
    const midCount = bestOutfield10.filter((x) => x.p.elementType === 3).length;
    const fwdCount = bestOutfield10.filter((x) => x.p.elementType === 4).length;

    const optimizedPicks: SquadPick[] = [
      ...(chosenGk
        ? [
            {
              playerId: chosenGk.p.id,
              position: 1,
              multiplier: (chosenGk.p.id === cap?.p.id ? 2 : 1) as 1 | 2,
              isCaptain: chosenGk.p.id === cap?.p.id,
              isViceCaptain: chosenGk.p.id === vc?.p.id,
            },
          ]
        : []),
      ...bestOutfield10.map((item, idx) => ({
        playerId: item.p.id,
        position: idx + 2,
        multiplier: (item.p.id === cap?.p.id ? 2 : 1) as 1 | 2,
        isCaptain: item.p.id === cap?.p.id,
        isViceCaptain: item.p.id === vc?.p.id,
      })),
      ...(benchGk
        ? [
            {
              playerId: benchGk.p.id,
              position: 12,
              multiplier: 0 as const,
              isCaptain: false,
              isViceCaptain: false,
            },
          ]
        : []),
      ...benchOutfield.map((item, idx) => ({
        playerId: item.p.id,
        position: 13 + idx,
        multiplier: 0 as const,
        isCaptain: false,
        isViceCaptain: false,
      })),
    ];

    return {
      optimizedPicks,
      captainPlayer: cap?.p ?? null,
      viceCaptainPlayer: vc?.p ?? null,
      formationLabel: `${defCount}-${midCount}-${fwdCount}`,
      grossXpts,
    };
  };

  const baseSquad = picks
    .map((pk) => playersById.get(pk.playerId))
    .filter((p): p is FPLPlayer => Boolean(p));

  const baselineXI = buildOptimalXI(baseSquad);

  if (requestedTransfers === 0 || baseSquad.length < 11) {
    return {
      mode,
      requestedTransfers: 0,
      freeTransfersAvailable,
      freeTransfersUsed: 0,
      hitTransfers: 0,
      hitCost: 0,
      moves: [],
      optimizedPicks: baselineXI.optimizedPicks,
      captainPlayer: baselineXI.captainPlayer,
      viceCaptainPlayer: baselineXI.viceCaptainPlayer,
      formationLabel: baselineXI.formationLabel,
      grossXpts: baselineXI.grossXpts,
      netXpts: baselineXI.grossXpts,
      baselineXpts: baselineXI.grossXpts,
      netGainVsCurrent: 0,
      finalBank: Number(bank.toFixed(1)),
    };
  }

  // Healthy, playing candidate pools by position
  const topCandidatesByPos = new Map<number, FPLPlayer[]>();
  const cheapEnablersByPos = new Map<number, FPLPlayer[]>();
  for (const pos of [1, 2, 3, 4]) {
    const eligible = allPlayers.filter(
      (p) =>
        p.elementType === pos &&
        p.status === 'a' &&
        (!hasScheduleForGw || playingTeamIds.has(p.teamId)) &&
        (p.minutes >= 90 || p.xPts >= 3.0)
    );
    topCandidatesByPos.set(
      pos,
      [...eligible].sort((a, b) => b.xPts - a.xPts || b.form - a.form).slice(0, 32)
    );
    cheapEnablersByPos.set(
      pos,
      [...eligible]
        .sort((a, b) => a.price - b.price || b.xPts - a.xPts)
        .slice(0, 2)
    );
  }

  // Helper: execute N greedy Best-XI-maximizing transfers from a starting squad & bank
  const runGreedySequence = (
    startSquad: FPLPlayer[],
    startBank: number,
    stepsCount: number,
    lockedInIds: Set<number>,
    poolLimit: number
  ): {
    squad: FPLPlayer[];
    bank: number;
    moves: BestXITransferMove[];
    xi: ReturnType<typeof buildOptimalXI>;
  } => {
    const simSquad = [...startSquad];
    let simBank = Number(startBank.toFixed(1));
    const ownedIds = new Set(simSquad.map((p) => p.id));
    const addedIds = new Set(lockedInIds);
    const clubCounts = new Map<number, number>();
    for (const p of simSquad) {
      clubCounts.set(p.teamId, (clubCounts.get(p.teamId) ?? 0) + 1);
    }

    let currentXi = buildOptimalXI(simSquad);
    const moves: BestXITransferMove[] = [];

    for (let step = 1; step <= stepsCount; step += 1) {
      let bestChoice: {
        outIdx: number;
        outPlayer: FPLPlayer;
        inPlayer: FPLPlayer;
        nextXi: ReturnType<typeof buildOptimalXI>;
        score: number;
      } | null = null;

      for (let i = 0; i < simSquad.length; i += 1) {
        const outP = simSquad[i];
        if (addedIds.has(outP.id)) continue; // Don't immediately sell a player we just brought in

        const maxBudget = Number((simBank + outP.price).toFixed(1));
        const pool = (topCandidatesByPos.get(outP.elementType) ?? []).slice(0, poolLimit);

        for (const cand of pool) {
          if (ownedIds.has(cand.id)) continue;
          if (cand.price > maxBudget + 0.001) continue;

          // Strict FPL max 3 players per club
          const nextClubCount = (clubCounts.get(cand.teamId) ?? 0) - (cand.teamId === outP.teamId ? 1 : 0);
          if (nextClubCount >= 3) continue;

          const trialSquad = [...simSquad];
          trialSquad[i] = cand;
          const trialXi = buildOptimalXI(trialSquad);

          const xiGain = trialXi.grossXpts - currentXi.grossXpts;
          const rawGain = getEffXpts(cand) - getEffXpts(outP);
          const flaggedBonus = outP.status !== 'a' ? 0.35 : 0;
          const compositeScore = xiGain * 100 + rawGain * 2 + flaggedBonus;

          if (!bestChoice || compositeScore > bestChoice.score) {
            bestChoice = {
              outIdx: i,
              outPlayer: outP,
              inPlayer: cand,
              nextXi: trialXi,
              score: compositeScore,
            };
          }
        }
      }

      if (!bestChoice) break;

      const priceDelta = Number((bestChoice.inPlayer.price - bestChoice.outPlayer.price).toFixed(1));
      simBank = Number(Math.max(0, simBank - priceDelta).toFixed(1));
      ownedIds.delete(bestChoice.outPlayer.id);
      ownedIds.add(bestChoice.inPlayer.id);
      addedIds.add(bestChoice.inPlayer.id);
      clubCounts.set(
        bestChoice.outPlayer.teamId,
        Math.max(0, (clubCounts.get(bestChoice.outPlayer.teamId) ?? 1) - 1)
      );
      clubCounts.set(bestChoice.inPlayer.teamId, (clubCounts.get(bestChoice.inPlayer.teamId) ?? 0) + 1);
      simSquad[bestChoice.outIdx] = bestChoice.inPlayer;

      const xiXptsDelta = Number((bestChoice.nextXi.grossXpts - currentXi.grossXpts).toFixed(1));
      const gwXptsDelta = Number((getEffXpts(bestChoice.inPlayer) - getEffXpts(bestChoice.outPlayer)).toFixed(1));

      moves.push({
        step: moves.length + 1,
        outPlayer: bestChoice.outPlayer,
        inPlayer: bestChoice.inPlayer,
        priceDelta,
        bankAfter: simBank,
        gwXptsDelta,
        xiXptsDelta,
      });
      currentXi = bestChoice.nextXi;
    }

    return { squad: simSquad, bank: simBank, moves, xi: currentXi };
  };

  // Strategy A: Direct Best-XI sequential optimizer
  let bestRun = runGreedySequence(baseSquad, bank, requestedTransfers, new Set(), 32);

  // Strategy B: When >= 2 transfers requested, also test "downgrade 1 player to unlock funds -> upgrade starters"
  if (requestedTransfers >= 2) {
    const baseClubCounts = new Map<number, number>();
    const baseOwnedIds = new Set(baseSquad.map((p) => p.id));
    for (const p of baseSquad) {
      baseClubCounts.set(p.teamId, (baseClubCounts.get(p.teamId) ?? 0) + 1);
    }

    for (let i = 0; i < baseSquad.length; i += 1) {
      const outP = baseSquad[i];
      const enablers = cheapEnablersByPos.get(outP.elementType) ?? [];
      for (const enabler of enablers) {
        if (baseOwnedIds.has(enabler.id)) continue;
        // Only try as a funding move if it frees at least £0.8m
        if (outP.price - enabler.price < 0.8) continue;
        const nextClubCount = (baseClubCounts.get(enabler.teamId) ?? 0) - (enabler.teamId === outP.teamId ? 1 : 0);
        if (nextClubCount >= 3) continue;

        const seedSquad = [...baseSquad];
        seedSquad[i] = enabler;
        const seedBank = Number((bank + (outP.price - enabler.price)).toFixed(1));
        const seedXi = buildOptimalXI(seedSquad);

        const firstMove: BestXITransferMove = {
          step: 1,
          outPlayer: outP,
          inPlayer: enabler,
          priceDelta: Number((enabler.price - outP.price).toFixed(1)),
          bankAfter: seedBank,
          gwXptsDelta: Number((getEffXpts(enabler) - getEffXpts(outP)).toFixed(1)),
          xiXptsDelta: Number((seedXi.grossXpts - baselineXI.grossXpts).toFixed(1)),
        };

        const followUp = runGreedySequence(
          seedSquad,
          seedBank,
          requestedTransfers - 1,
          new Set([enabler.id]),
          18
        );

        if (followUp.xi.grossXpts > bestRun.xi.grossXpts + 0.05) {
          const combinedMoves: BestXITransferMove[] = [
            firstMove,
            ...followUp.moves.map((m, idx) => ({ ...m, step: idx + 2 })),
          ];
          bestRun = {
            squad: followUp.squad,
            bank: followUp.bank,
            moves: combinedMoves,
            xi: followUp.xi,
          };
        }
      }
    }
  }

  const actualMovesCount = bestRun.moves.length;
  const freeTransfersUsed = Math.min(freeTransfersAvailable, actualMovesCount);
  const hitTransfers = Math.max(0, actualMovesCount - freeTransfersAvailable);
  const hitCost = hitTransfers * 4;
  const grossXpts = bestRun.xi.grossXpts;
  const netXpts = Number((grossXpts - hitCost).toFixed(1));
  const netGainVsCurrent = Number((netXpts - baselineXI.grossXpts).toFixed(1));

  return {
    mode,
    requestedTransfers,
    freeTransfersAvailable,
    freeTransfersUsed,
    hitTransfers,
    hitCost,
    moves: bestRun.moves,
    optimizedPicks: bestRun.xi.optimizedPicks,
    captainPlayer: bestRun.xi.captainPlayer,
    viceCaptainPlayer: bestRun.xi.viceCaptainPlayer,
    formationLabel: bestRun.xi.formationLabel,
    grossXpts,
    netXpts,
    baselineXpts: baselineXI.grossXpts,
    netGainVsCurrent,
    finalBank: bestRun.bank,
  };
}







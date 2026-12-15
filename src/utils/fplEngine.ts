import type {
  AutoSubEvaluation,
  AutoSubMove,
  BgwDgwMatrixResult,
  FPLEvent,
  FPLFixture,
  FPLPlayer,
  FPLTeam,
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
 * Formats Form, epNext, and xPts strictly to 1 decimal place (e.g., 7.4, 6.8).
 */
export function formatOneDecimal(value: number | string | null | undefined): string {
  const num = typeof value === 'string' ? Number.parseFloat(value) : Number(value ?? 0);
  if (!Number.isFinite(num)) return '0.0';
  return num.toFixed(1);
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
      captainLine = `${player.webName}  ·  ${formatOneDecimal(effXpts)} xPts (C)`;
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
  ctx.font = '700 42px "JetBrains Mono", monospace';
  ctx.fillText(formatOneDecimal(totalProjectedXpts), 816, 138);

  ctx.fillStyle = '#10B981';
  ctx.font = '600 15px "JetBrains Mono", monospace';
  ctx.fillText(captainLine, 965, 134);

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
      ctx.fillText(`${teamShort} · £${player.price.toFixed(1)}m`, x + 14, y + 48);

      // Projected xPts (doubled for Captain!)
      ctx.fillStyle = pick.isCaptain ? '#34D399' : '#38BDF8';
      ctx.font = '700 15px "JetBrains Mono", monospace';
      const tag = pick.isCaptain ? ' (C)' : pick.isViceCaptain ? ' (VC)' : '';
      ctx.fillText(`${formatOneDecimal(displayXpts)} xPts${tag}`, x + 14, y + 73);

      x += cardWidth + gap;
    });

    y += 116;
  });

  // Clean minimalist footer (no Pro upsell box!)
  ctx.fillStyle = '#64748B';
  ctx.font = '500 14px "DM Sans", sans-serif';
  ctx.fillText(
    `Team Value: £${manager.teamValue.toFixed(1)}m  ·  In Bank: £${manager.bank.toFixed(1)}m  ·  Generated with FPL Oracle`,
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
            ? `${s.doubleTeams.slice(0, 5).join(', ')} double in GW ${s.gw}. Building 4 playing bench assets unlocks ~+${gain} bonus bench xPts.`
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
          : `Tough Schedule Pivot (Avg Squad FDR ${s.avgSquadFdr.toFixed(1)})`,
        detail: isBgw
          ? `${s.blankTeams.slice(0, 6).join(', ')} blank in GW ${s.gw}. Free Hit lets you field 11 playing stars without tearing up your long-term squad.`
          : s.doubleTeams.length >= 2
          ? `Load up on 11 Double Gameweek starters in GW ${s.gw} without taking transfer hits, then revert to your core squad next week.`
          : `Your core squad faces a tough average FDR (${s.avgSquadFdr.toFixed(1)}) in GW ${s.gw} — Free Hit lets you target the best one-week matchups.`,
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
          : `Fixture Swing Reset (Squad FDR ${s.avgSquadFdr.toFixed(1)})`,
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


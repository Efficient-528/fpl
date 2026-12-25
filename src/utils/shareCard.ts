import type { FPLPlayer, FPLTeam, ManagerProfile } from '../types/fpl.ts';
import type { ChipAdvisorResult, ChipKey } from './fplEngine.ts';
import { formatPointsRange, formatWhole as formatOneDecimal } from './fplEngine.ts';

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

function truncateCanvasText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string {
  if (ctx.measureText(text).width <= maxWidth) return text;
  let out = text;
  while (out.length > 3 && ctx.measureText(`${out}…`).width > maxWidth) {
    out = out.slice(0, -1);
  }
  return `${out}…`;
}

/**
 * Generates and downloads a high-resolution PNG card of the manager's
 * FPL Oracle Chip Adviser & Season Roadmap for sharing on WhatsApp / X.
 */
export function exportChipRoadmapPng(params: {
  manager: ManagerProfile;
  seasonLabel: string;
  advisor: ChipAdvisorResult;
  availableChips: Record<ChipKey, boolean>;
  playedChipGw?: Partial<Record<ChipKey, number>>;
}): void {
  const { manager, seasonLabel, advisor, availableChips, playedChipGw = {} } = params;
  const canvas = document.createElement('canvas');
  canvas.width = 1200;
  canvas.height = 760;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  // Background gradient
  const bg = ctx.createLinearGradient(0, 0, 1200, 760);
  bg.addColorStop(0, '#090F1E');
  bg.addColorStop(1, '#111A30');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, 1200, 760);

  // Subtle top emerald glow
  const glow = ctx.createRadialGradient(260, 40, 10, 260, 40, 420);
  glow.addColorStop(0, 'rgba(16, 185, 129, 0.14)');
  glow.addColorStop(1, 'rgba(16, 185, 129, 0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, 1200, 760);

  // Outer card frame
  drawRoundedRect(ctx, 28, 28, 1144, 704, 18);
  ctx.strokeStyle = 'rgba(51, 65, 85, 0.75)';
  ctx.lineWidth = 1.5;
  ctx.stroke();

  // Header
  ctx.fillStyle = '#34D399';
  ctx.font = '700 16px "JetBrains Mono", monospace';
  ctx.fillText(`FPL ORACLE · CHIP ADVISER (${seasonLabel})`, 60, 74);

  ctx.fillStyle = '#FFFFFF';
  ctx.font = '800 32px "Plus Jakarta Sans", Inter, sans-serif';
  ctx.fillText(truncateCanvasText(ctx, manager.teamName, 680), 60, 114);

  ctx.fillStyle = '#94A3B8';
  ctx.font = '500 16px Inter, sans-serif';
  ctx.fillText(
    `${manager.managerName}  ·  OR #${manager.overallRank.toLocaleString()}  ·  Horizon GW ${advisor.horizonStartGw}–${advisor.horizonEndGw}`,
    60,
    144
  );

  // Right header pill-free stat
  ctx.textAlign = 'right';
  ctx.fillStyle = '#38BDF8';
  ctx.font = '700 15px "JetBrains Mono", monospace';
  ctx.fillText('LIVE PREMIER LEAGUE MODEL', 1140, 74);
  ctx.fillStyle = '#CBD5E1';
  ctx.font = '600 18px "JetBrains Mono", monospace';
  const remainingCount = Object.values(availableChips).filter(Boolean).length;
  ctx.fillText(`${remainingCount}/4 Chips Available`, 1140, 106);
  ctx.textAlign = 'left';

  // Verdict + Roadmap bar
  drawRoundedRect(ctx, 60, 168, 1080, 96, 12);
  ctx.fillStyle = '#070C18';
  ctx.fill();
  ctx.strokeStyle = 'rgba(56, 189, 248, 0.35)';
  ctx.lineWidth = 1.2;
  ctx.stroke();

  ctx.fillStyle = '#34D399';
  ctx.font = '700 13px "JetBrains Mono", monospace';
  ctx.fillText(`GW ${advisor.horizonStartGw} VERDICT`, 82, 196);

  ctx.fillStyle = '#F8FAFC';
  ctx.font = '600 17px Inter, sans-serif';
  ctx.fillText(truncateCanvasText(ctx, advisor.nextGwAction, 1030), 82, 222);

  const roadmapText =
    advisor.roadmap.length > 0
      ? `ROADMAP:  ${advisor.roadmap.map((r) => `GW ${r.gw} ${r.chipName}`).join('   →   ')}`
      : 'ROADMAP:  All chips marked used';
  ctx.fillStyle = '#38BDF8';
  ctx.font = '600 14px "JetBrains Mono", monospace';
  ctx.fillText(truncateCanvasText(ctx, roadmapText, 1030), 82, 248);

  // 2x2 Chip Cards
  const cardW = 528;
  const cardH = 192;
  const gapX = 24;
  const gapY = 20;
  const startY = 286;

  advisor.chips.forEach((chip, idx) => {
    const col = idx % 2;
    const row = Math.floor(idx / 2);
    const x = 60 + col * (cardW + gapX);
    const y = startY + row * (cardH + gapY);
    const isAvailable = availableChips[chip.key];
    const usedGw = playedChipGw[chip.key];

    drawRoundedRect(ctx, x, y, cardW, cardH, 12);
    ctx.fillStyle = isAvailable ? '#0D1528' : '#0A101E';
    ctx.fill();
    ctx.strokeStyle = isAvailable ? 'rgba(51, 65, 85, 0.9)' : 'rgba(30, 41, 59, 0.7)';
    ctx.lineWidth = 1.2;
    ctx.stroke();

    ctx.globalAlpha = isAvailable ? 1 : 0.55;

    // Chip title + status
    ctx.fillStyle = '#FFFFFF';
    ctx.font = '700 20px "Plus Jakarta Sans", Inter, sans-serif';
    ctx.fillText(chip.name, x + 22, y + 34);

    ctx.textAlign = 'right';
    ctx.fillStyle = !isAvailable
      ? '#94A3B8'
      : chip.playNowVerdict === 'Play This GW'
      ? '#34D399'
      : chip.playNowVerdict === 'Prepare Now'
      ? '#38BDF8'
      : '#94A3B8';
    ctx.font = '600 13px "JetBrains Mono", monospace';
    ctx.fillText(
      isAvailable ? chip.playNowVerdict.toUpperCase() : usedGw ? `PLAYED GW ${usedGw}` : 'USED',
      x + cardW - 22,
      y + 32
    );
    ctx.textAlign = 'left';

    // Best Week sub-box
    drawRoundedRect(ctx, x + 18, y + 50, cardW - 36, 68, 8);
    ctx.fillStyle = '#070C18';
    ctx.fill();

    ctx.fillStyle = '#34D399';
    ctx.font = '700 11px "JetBrains Mono", monospace';
    ctx.fillText('BEST WEEK TO PLAY', x + 32, y + 72);

    ctx.textAlign = 'right';
    ctx.fillStyle = '#FFFFFF';
    ctx.font = '700 16px "JetBrains Mono", monospace';
    ctx.fillText(
      `GW ${chip.bestWeek.gw}  (+${formatOneDecimal(chip.bestWeek.projectedGain)} xP)`,
      x + cardW - 32,
      y + 73
    );
    ctx.textAlign = 'left';

    ctx.fillStyle = '#CBD5E1';
    ctx.font = '500 13px Inter, sans-serif';
    ctx.fillText(truncateCanvasText(ctx, chip.bestWeek.headline, cardW - 64), x + 32, y + 101);

    // Backup Week row
    ctx.fillStyle = '#38BDF8';
    ctx.font = '700 11px "JetBrains Mono", monospace';
    ctx.fillText('BEST UPCOMING BACKUP', x + 22, y + 144);

    ctx.textAlign = 'right';
    ctx.fillStyle = '#E2E8F0';
    ctx.font = '700 14px "JetBrains Mono", monospace';
    ctx.fillText(
      `GW ${chip.backupWeek.gw}  (+${formatOneDecimal(chip.backupWeek.projectedGain)} xP)`,
      x + cardW - 22,
      y + 144
    );
    ctx.textAlign = 'left';

    ctx.fillStyle = '#94A3B8';
    ctx.font = '400 13px Inter, sans-serif';
    ctx.fillText(truncateCanvasText(ctx, chip.backupWeek.headline, cardW - 44), x + 22, y + 170);

    ctx.globalAlpha = 1;
  });

  // Footer
  ctx.fillStyle = '#64748B';
  ctx.font = '500 13px "JetBrains Mono", monospace';
  ctx.fillText('Generated by FPL Oracle  ·  Official Premier League Live Fixtures', 60, 712);

  const link = document.createElement('a');
  link.download = `fpl-oracle-chip-plan-gw${advisor.horizonStartGw}.png`;
  link.href = canvas.toDataURL('image/png');
  link.click();
}

export function buildSquadWhatsAppUrl(params: {
  manager: ManagerProfile;
  nextGw: number;
  projectedXI: number;
  playersById: Map<number, FPLPlayer>;
  teamsById: Map<number, FPLTeam>;
}): string {
  const { manager, nextGw, projectedXI, playersById, teamsById } = params;
  const starters = [...manager.picks]
    .filter((p) => p.position <= 11)
    .sort((a, b) => a.position - b.position);

  const cap = starters.find((p) => p.isCaptain);
  const vc = starters.find((p) => p.isViceCaptain);
  const capPlayer = cap ? playersById.get(cap.playerId) : null;
  const vcPlayer = vc ? playersById.get(vc.playerId) : null;

  const xiLine = starters
    .map((pk) => {
      const pl = playersById.get(pk.playerId);
      if (!pl) return null;
      const tag = pk.isCaptain ? ' (C)' : pk.isViceCaptain ? ' (VC)' : '';
      return `${pl.webName}${tag}`;
    })
    .filter(Boolean)
    .join(', ');

  const appUrl = typeof window !== 'undefined' ? window.location.origin : '';
  const capTeam = capPlayer ? teamsById.get(capPlayer.teamId)?.shortName ?? '' : '';
  const text = [
    `*${manager.teamName}* — GW ${nextGw} Lineup (FPL Oracle)`,
    `Overall Rank: #${manager.overallRank.toLocaleString()} · Projected: ${formatPointsRange(projectedXI, 'team')} xPts`,
    capPlayer ? `Captain: ${capPlayer.webName} (${capTeam}) · VC: ${vcPlayer?.webName ?? '—'}` : '',
    `XI: ${xiLine}`,
    appUrl ? `Check your own GW ${nextGw} squad & rank threats: ${appUrl}` : '',
  ]
    .filter(Boolean)
    .join('\n');

  return `https://wa.me/?text=${encodeURIComponent(text)}`;
}

export function buildChipPlanWhatsAppUrl(params: {
  manager: ManagerProfile;
  advisor: ChipAdvisorResult;
  availableChips: Record<ChipKey, boolean>;
}): string {
  const { manager, advisor, availableChips } = params;
  const appUrl = typeof window !== 'undefined' ? window.location.origin : '';
  const remainingLines = advisor.chips
    .filter((c) => availableChips[c.key])
    .map(
      (c) =>
        `• ${c.name}: Best GW ${c.bestWeek.gw} (+${formatOneDecimal(c.bestWeek.projectedGain)} xP) | Backup GW ${c.backupWeek.gw}`
    );

  const text = [
    `*${manager.teamName}* — FPL Oracle Chip Roadmap`,
    `GW ${advisor.horizonStartGw} Verdict: ${advisor.nextGwAction}`,
    ...remainingLines,
    appUrl ? `Plan your chips & transfers free: ${appUrl}` : '',
  ]
    .filter(Boolean)
    .join('\n');

  return `https://wa.me/?text=${encodeURIComponent(text)}`;
}

export function buildMiniLeagueInviteWhatsAppUrl(params: {
  leagueName: string;
  teamName: string;
  nextGw: number;
  userRank?: number;
}): string {
  const { leagueName, teamName, nextGw, userRank } = params;
  const appUrl = typeof window !== 'undefined' ? window.location.origin : '';
  const rankPhrase = userRank && userRank > 0 ? `${teamName} is sitting #${userRank}` : `${teamName} is ready`;
  const text = [
    `GW ${nextGw} deadline check for *${leagueName}*!`,
    `${rankPhrase} — check live Effective Ownership, price drops, and Catch & Defend mini-league plays on FPL Oracle:`,
    appUrl,
  ]
    .filter(Boolean)
    .join('\n');

  return `https://wa.me/?text=${encodeURIComponent(text)}`;
}

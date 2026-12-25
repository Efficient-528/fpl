export interface DashboardTourChapter {
  id: number;
  short: string;
  navIndex: number; // 0=My Squad, 1=Live BPS, 2=AI Planner, 3=Transfer Sim, 4=Scout & Prices, 5=Mini-Leagues, 6=FPL Copilot, 7=Guide
  startFrac: number;
  endFrac: number;
  callout: string;
}

export const DASHBOARD_TOUR_CHAPTERS: readonly DashboardTourChapter[] = [
  {
    id: 1,
    short: 'Live Sync',
    navIndex: 0,
    startFrac: 0.0,
    endFrac: 0.08,
    callout: 'Sync your official FPL ID in 2 seconds — zero password required',
  },
  {
    id: 2,
    short: 'My Squad',
    navIndex: 0,
    startFrac: 0.08,
    endFrac: 0.21,
    callout: 'Full Starting 11 tactical pitch, 4-man bench & next-GW xPts',
  },
  {
    id: 3,
    short: 'Pre-Deadline',
    navIndex: 0,
    startFrac: 0.21,
    endFrac: 0.32,
    callout: 'Instant injury flags & 1-click Optimal Auto-Sub Bench ordering',
  },
  {
    id: 4,
    short: 'Live BPS',
    navIndex: 1,
    startFrac: 0.32,
    endFrac: 0.44,
    callout: 'Real-time matchday scores & live Bonus Points (BPS) tracker',
  },
  {
    id: 5,
    short: 'AI Planner',
    navIndex: 2,
    startFrac: 0.44,
    endFrac: 0.57,
    callout: '5-GW AI Transfer Solver, Shield/Sword Captaincy & Chip Matrix',
  },
  {
    id: 6,
    short: 'Transfer Sim',
    navIndex: 3,
    startFrac: 0.57,
    endFrac: 0.68,
    callout: 'Interactive -4 Hit Payback simulator & 5-GW net gain curve',
  },
  {
    id: 7,
    short: 'Price Radar',
    navIndex: 4,
    startFrac: 0.68,
    endFrac: 0.79,
    callout: 'Overnight Price Rise & Fall radar + differential xGI screener',
  },
  {
    id: 8,
    short: 'Rivals & AI',
    navIndex: 5,
    startFrac: 0.79,
    endFrac: 0.90,
    callout: 'Mini-League Rival Spy, Effective Ownership & Gemini FPL Copilot',
  },
  {
    id: 9,
    short: '4-GW Free',
    navIndex: 0,
    startFrac: 0.90,
    endFrac: 1.0,
    callout: 'Try all Pro tools free for 4 Gameweeks — no card needed',
  },
] as const;

export interface DashboardRenderParams {
  ctx: CanvasRenderingContext2D;
  w: number;
  h: number;
  t: number;
  totalDur: number;
  palette: { primary: string; secondary: string; glow: string };
  crest: HTMLImageElement | null;
  teamName: string;
  sampleFplId: string;
  ctaTitle: string;
  ctaSub: string;
  brandUrl: string;
}

const SIDEBAR_NAV = [
  { id: 'squad', label: 'My Squad', short: 'Squad', glyph: 'XI' },
  { id: 'live', label: 'Live BPS', short: 'Live', glyph: 'BP' },
  { id: 'ai', label: 'AI Planner', short: 'AI', glyph: 'AI' },
  { id: 'sim', label: 'Transfer Sim', short: 'Sim', glyph: '⇄' },
  { id: 'scout', label: 'Scout & Prices', short: 'Scout', glyph: '£' },
  { id: 'leagues', label: 'Mini-Leagues', short: 'Leagues', glyph: '★' },
  { id: 'copilot', label: 'FPL Copilot', short: 'More', glyph: '✦' },
  { id: 'guide', label: 'Guide & App', short: 'Guide', glyph: '?' },
] as const;

function clamp01(v: number): number {
  return Math.max(0, Math.min(1, v));
}

function easeOutCubic(t: number): number {
  const x = clamp01(t);
  return 1 - Math.pow(1 - x, 3);
}

function easeInOutQuad(t: number): number {
  const x = clamp01(t);
  return x < 0.5 ? 2 * x * x : 1 - Math.pow(-2 * x + 2, 2) / 2;
}

function rr(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  const rad = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.arcTo(x + w, y, x + w, y + h, rad);
  ctx.arcTo(x + w, y + h, x, y + h, rad);
  ctx.arcTo(x, y + h, x, y, rad);
  ctx.arcTo(x, y, x + w, y, rad);
  ctx.closePath();
}

function drawWrapped(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  maxW: number,
  lh: number,
  align: CanvasTextAlign = 'left'
): number {
  ctx.textAlign = align;
  const words = text.trim().split(/\s+/);
  const lines: string[] = [];
  let cur = '';
  for (const word of words) {
    const test = cur ? `${cur} ${word}` : word;
    if (ctx.measureText(test).width > maxW && cur) {
      lines.push(cur);
      cur = word;
    } else {
      cur = test;
    }
  }
  if (cur) lines.push(cur);
  lines.forEach((line, idx) => ctx.fillText(line, x, y + idx * lh));
  return y + lines.length * lh;
}

function drawPointerCursor(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  clickPulse: number,
  accent: string
) {
  ctx.save();
  if (clickPulse > 0 && clickPulse < 1) {
    ctx.beginPath();
    ctx.arc(x, y, 8 + clickPulse * 24, 0, Math.PI * 2);
    ctx.strokeStyle = accent;
    ctx.globalAlpha = (1 - clickPulse) * 0.9;
    ctx.lineWidth = 2.5;
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
  ctx.translate(x, y);
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(0, 22);
  ctx.lineTo(6, 17);
  ctx.lineTo(11, 26);
  ctx.lineTo(14.5, 24);
  ctx.lineTo(9.5, 15.5);
  ctx.lineTo(16.5, 15.5);
  ctx.closePath();
  ctx.fillStyle = '#ffffff';
  ctx.fill();
  ctx.strokeStyle = '#020617';
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.restore();
}

function drawTapRing(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  pulse: number,
  color: string
) {
  if (pulse <= 0 || pulse >= 1) return;
  ctx.save();
  ctx.beginPath();
  ctx.arc(x, y, 10 + pulse * 26, 0, Math.PI * 2);
  ctx.strokeStyle = color;
  ctx.globalAlpha = (1 - pulse) * 0.9;
  ctx.lineWidth = 3;
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(x, y, 8, 0, Math.PI * 2);
  ctx.fillStyle = color;
  ctx.globalAlpha = (1 - pulse) * 0.7;
  ctx.fill();
  ctx.restore();
}

export function renderRealDashboardTourFrame(params: DashboardRenderParams): void {
  const { ctx, w, h, t, totalDur, palette, crest, teamName, sampleFplId, ctaTitle, ctaSub, brandUrl } =
    params;

  const isVertical = h > w;
  const frac = clamp01(t / totalDur);
  const foundIdx = DASHBOARD_TOUR_CHAPTERS.findIndex((c) => frac >= c.startFrac && frac < c.endFrac);
  const chapter =
    foundIdx === -1
      ? DASHBOARD_TOUR_CHAPTERS[DASHBOARD_TOUR_CHAPTERS.length - 1]
      : DASHBOARD_TOUR_CHAPTERS[foundIdx];
  const sceneDur = (chapter.endFrac - chapter.startFrac) * totalDur;
  const localT = Math.max(0, t - chapter.startFrac * totalDur);
  const localP = clamp01(localT / sceneDur);
  const enterP = easeOutCubic(localT / 0.45);

  // In Chapter 8 (Rivals & AI), switch from Mini-Leagues (nav 5) to FPL Copilot (nav 6) at midpoint
  const isCopilotSubscene = chapter.id === 8 && localP >= 0.48;
  const activeNavIdx = isCopilotSubscene ? 6 : chapter.navIndex;
  const cleanTeam = teamName.trim() || 'Oracle XI';
  const cleanId = sampleFplId.replace(/[^\d]/g, '') || '4829103';

  // ---------------------------------------------------------------------------
  // 1. REAL APP OBSIDIAN BACKGROUND (#060A13)
  // ---------------------------------------------------------------------------
  ctx.fillStyle = '#060A13';
  ctx.fillRect(0, 0, w, h);

  // Subtle ambient emerald/sky glow matching src/index.css
  const topGlow = ctx.createRadialGradient(w * 0.65, 0, 10, w * 0.65, 0, w * 0.6);
  topGlow.addColorStop(0, 'rgba(16, 185, 129, 0.08)');
  topGlow.addColorStop(1, 'rgba(6, 10, 19, 0)');
  ctx.fillStyle = topGlow;
  ctx.fillRect(0, 0, w, h);

  // Layout bounds for main content area
  let mainX = 0;
  let mainY = 0;
  let mainW = w;
  let mainH = h;

  // Track nav button coordinates for animated cursor / tap ring
  const navTargets: Array<{ x: number; y: number }> = [];

  // ---------------------------------------------------------------------------
  // 2A. DESKTOP 16:9 REAL LEFT FIXED SIDEBAR (Matches App.tsx md:w-64)
  // ---------------------------------------------------------------------------
  if (!isVertical) {
    const sbW = 236;
    mainX = sbW + 22;
    mainY = 18;
    mainW = w - sbW - 44;
    mainH = h - 76;

    // Sidebar body
    ctx.fillStyle = '#080D19';
    ctx.fillRect(0, 0, sbW, h);
    ctx.fillStyle = 'rgba(30, 41, 59, 0.9)';
    ctx.fillRect(sbW, 0, 1, h);

    // Brand Lockup (Exact App.tsx sidebar header)
    if (crest) {
      rr(ctx, 18, 18, 36, 36, 9);
      ctx.save();
      ctx.clip();
      ctx.drawImage(crest, 18, 18, 36, 36);
      ctx.restore();
      ctx.strokeStyle = 'rgba(51, 65, 85, 0.95)';
      ctx.lineWidth = 1.2;
      rr(ctx, 18, 18, 36, 36, 9);
      ctx.stroke();
    }
    ctx.textAlign = 'left';
    ctx.fillStyle = '#ffffff';
    ctx.font = '800 16px "Space Grotesk", system-ui, sans-serif';
    ctx.fillText('FPL Oracle', 64, 34);
    ctx.fillStyle = '#94a3b8';
    ctx.font = '500 11px "JetBrains Mono", monospace';
    ctx.fillText('2025/26 · GW 29', 64, 50);

    ctx.fillStyle = 'rgba(30, 41, 59, 0.85)';
    ctx.fillRect(0, 68, sbW, 1);

    // Manager Snapshot Card
    ctx.fillStyle = '#0D1526';
    rr(ctx, 12, 80, sbW - 24, 58, 12);
    ctx.fill();
    ctx.strokeStyle = 'rgba(30, 41, 59, 0.95)';
    ctx.lineWidth = 1;
    ctx.stroke();

    ctx.fillStyle = '#ffffff';
    ctx.font = '700 12px "Space Grotesk", system-ui, sans-serif';
    ctx.fillText(cleanTeam.slice(0, 16), 24, 102);

    ctx.textAlign = 'right';
    ctx.fillStyle = '#38bdf8';
    ctx.font = '700 11px "JetBrains Mono", monospace';
    const livePts = chapter.id >= 4 ? 74 : 68;
    ctx.fillText(`${livePts} pts`, sbW - 24, 102);

    ctx.textAlign = 'left';
    ctx.fillStyle = '#94a3b8';
    ctx.font = '500 11px "Inter", system-ui, sans-serif';
    ctx.fillText(`ID #${cleanId}`, 24, 124);

    ctx.textAlign = 'right';
    ctx.fillStyle = '#34d399';
    ctx.font = '700 11px "JetBrains Mono", monospace';
    ctx.fillText('OR #41,280', sbW - 24, 124);

    // Sidebar Navigation Items
    SIDEBAR_NAV.forEach((item, idx) => {
      const ny = 152 + idx * 42;
      const isAct = idx === activeNavIdx;
      navTargets.push({ x: sbW - 44, y: ny + 18 });

      if (isAct) {
        const activeGrad = ctx.createLinearGradient(12, ny, sbW - 12, ny);
        activeGrad.addColorStop(0, 'rgba(16, 185, 129, 0.22)');
        activeGrad.addColorStop(1, 'rgba(56, 189, 248, 0.08)');
        ctx.fillStyle = activeGrad;
        rr(ctx, 12, ny, sbW - 24, 36, 10);
        ctx.fill();
        ctx.strokeStyle = 'rgba(52, 211, 153, 0.45)';
        ctx.lineWidth = 1.2;
        ctx.stroke();
      }

      // Mini icon badge
      ctx.fillStyle = isAct ? 'rgba(16, 185, 129, 0.2)' : 'rgba(30, 41, 59, 0.65)';
      rr(ctx, 20, ny + 7, 22, 22, 6);
      ctx.fill();
      ctx.textAlign = 'center';
      ctx.fillStyle = isAct ? '#34d399' : '#64748b';
      ctx.font = '800 10px "JetBrains Mono", monospace';
      ctx.fillText(item.glyph, 31, ny + 22);

      ctx.textAlign = 'left';
      ctx.fillStyle = isAct ? '#ffffff' : '#94a3b8';
      ctx.font = `${isAct ? 700 : 500} 13px "Inter", system-ui, sans-serif`;
      ctx.fillText(item.label, 52, ny + 23);
    });

    // Bottom Sidebar Controls (Scoring Guide + 4-GW Free Trial CTA)
    ctx.fillStyle = 'rgba(30, 41, 59, 0.85)';
    ctx.fillRect(0, h - 148, sbW, 1);

    ctx.fillStyle = 'rgba(15, 23, 42, 0.9)';
    rr(ctx, 14, h - 134, sbW - 28, 34, 10);
    ctx.fill();
    ctx.strokeStyle = 'rgba(51, 65, 85, 0.85)';
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.textAlign = 'center';
    ctx.fillStyle = '#cbd5e1';
    ctx.font = '600 11px "Inter", system-ui, sans-serif';
    ctx.fillText('FPL Points & Scoring Guide', sbW / 2, h - 113);

    const ctaGrad = ctx.createLinearGradient(14, 0, sbW - 14, 0);
    ctaGrad.addColorStop(0, palette.primary);
    ctaGrad.addColorStop(1, palette.secondary);
    ctx.fillStyle = ctaGrad;
    rr(ctx, 14, h - 90, sbW - 28, 36, 10);
    ctx.fill();
    ctx.fillStyle = '#020617';
    ctx.font = '800 12px "Space Grotesk", system-ui, sans-serif';
    ctx.fillText('Start 4-GW Free Trial', sbW / 2, h - 68);

    // User strip
    ctx.fillStyle = 'rgba(15, 23, 42, 0.8)';
    rr(ctx, 14, h - 44, sbW - 28, 30, 8);
    ctx.fill();
    ctx.textAlign = 'left';
    ctx.fillStyle = '#e2e8f0';
    ctx.font = '600 11px "Inter", system-ui, sans-serif';
    ctx.fillText(`${cleanTeam.slice(0, 14)} · Free Trial`, 24, h - 25);
  }
  // ---------------------------------------------------------------------------
  // 2B. MOBILE 9:16 REAL PWA HEADER + BOTTOM BAR (Matches App.tsx mobile)
  // ---------------------------------------------------------------------------
  else {
    mainX = 24;
    mainY = 82;
    mainW = w - 48;
    mainH = h - 220;

    // Top Mobile Sticky Header
    ctx.fillStyle = '#080D19';
    ctx.fillRect(0, 0, w, 66);
    ctx.fillStyle = 'rgba(30, 41, 59, 0.9)';
    ctx.fillRect(0, 66, w, 1.5);

    if (crest) {
      rr(ctx, 20, 15, 36, 36, 8);
      ctx.save();
      ctx.clip();
      ctx.drawImage(crest, 20, 15, 36, 36);
      ctx.restore();
    }
    ctx.textAlign = 'left';
    ctx.fillStyle = '#ffffff';
    ctx.font = '800 20px "Space Grotesk", system-ui, sans-serif';
    ctx.fillText('FPL Oracle', 66, 39);
    ctx.fillStyle = '#94a3b8';
    ctx.font = '600 13px "JetBrains Mono", monospace';
    ctx.fillText('GW 29', 184, 39);

    const mGrad = ctx.createLinearGradient(w - 230, 0, w - 106, 0);
    mGrad.addColorStop(0, palette.primary);
    mGrad.addColorStop(1, palette.secondary);
    ctx.fillStyle = mGrad;
    rr(ctx, w - 236, 17, 126, 32, 8);
    ctx.fill();
    ctx.textAlign = 'center';
    ctx.fillStyle = '#020617';
    ctx.font = '800 13px "Space Grotesk", system-ui, sans-serif';
    ctx.fillText('4-GW Free', w - 173, 38);

    ctx.fillStyle = '#1e293b';
    rr(ctx, w - 98, 17, 76, 32, 8);
    ctx.fill();
    ctx.strokeStyle = 'rgba(71, 85, 105, 0.8)';
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.fillStyle = '#e2e8f0';
    ctx.font = '600 13px "Inter", system-ui, sans-serif';
    ctx.fillText('Menu', w - 60, 38);

    // Fixed Bottom 7-Tab Mobile Bar
    const botY = h - 82;
    ctx.fillStyle = '#080D19';
    ctx.fillRect(0, botY, w, 82);
    ctx.fillStyle = 'rgba(30, 41, 59, 0.95)';
    ctx.fillRect(0, botY, w, 1.5);

    const mobTabs = SIDEBAR_NAV.slice(0, 7);
    const tabW = w / mobTabs.length;
    mobTabs.forEach((tab, idx) => {
      const tx = idx * tabW + tabW / 2;
      const isAct = idx === Math.min(activeNavIdx, 6);
      navTargets.push({ x: tx, y: botY + 38 });

      ctx.fillStyle = isAct ? 'rgba(16, 185, 129, 0.18)' : 'transparent';
      if (isAct) {
        rr(ctx, idx * tabW + 8, botY + 10, tabW - 16, 60, 12);
        ctx.fill();
      }
      ctx.textAlign = 'center';
      ctx.fillStyle = isAct ? '#34d399' : '#64748b';
      ctx.font = '800 15px "JetBrains Mono", monospace';
      ctx.fillText(tab.glyph, tx, botY + 36);
      ctx.fillStyle = isAct ? '#34d399' : '#94a3b8';
      ctx.font = `${isAct ? 700 : 500} 12px "Inter", system-ui, sans-serif`;
      ctx.fillText(tab.short, tx, botY + 58);
    });
  }

  // ---------------------------------------------------------------------------
  // 3. PERSISTENT REAL DEADLINE BANNER INSIDE MAIN WORKSPACE
  // ---------------------------------------------------------------------------
  const bannerH = isVertical ? 54 : 46;
  ctx.fillStyle = '#0D1526';
  rr(ctx, mainX, mainY, mainW, bannerH, 12);
  ctx.fill();
  ctx.strokeStyle = 'rgba(30, 41, 59, 0.95)';
  ctx.lineWidth = 1.2;
  ctx.stroke();

  ctx.textAlign = 'left';
  ctx.fillStyle = '#34d399';
  ctx.font = `800 ${isVertical ? 13 : 12}px "JetBrains Mono", monospace`;
  const secTick = 59 - (Math.floor(t) % 60);
  ctx.fillText(
    `GW 30 DEADLINE · 01d 14h 22m ${String(secTick).padStart(2, '0')}s`,
    mainX + 16,
    mainY + (isVertical ? 24 : 28)
  );

  if (isVertical) {
    ctx.fillStyle = '#fbbf24';
    ctx.font = '600 12px "Inter", system-ui, sans-serif';
    ctx.fillText('1 Flagged Starter · 1 Free Transfer · £1.8m ITB', mainX + 16, mainY + 44);
  } else {
    ctx.textAlign = 'right';
    ctx.fillStyle = chapter.id >= 3 ? '#34d399' : '#fbbf24';
    ctx.font = '700 12px "JetBrains Mono", monospace';
    ctx.fillText(
      chapter.id >= 3
        ? 'SQUAD AUDIT: 4/4 READY · £1.8m ITB · 1 FT'
        : '1 FLAGGED STARTER · £1.8m ITB · 1 FREE TRANSFER',
      mainX + mainW - 16,
      mainY + 28
    );
  }

  const contentY = mainY + bannerH + 14;
  const contentH = mainH - bannerH - 14;

  // ---------------------------------------------------------------------------
  // 4. ACTIVE REAL APP DASHBOARD VIEW RENDERER
  // ---------------------------------------------------------------------------
  ctx.save();
  ctx.globalAlpha = 0.25 + 0.75 * enterP;

  // === CHAPTER 1: LIVE SYNC + 4-GW FREE TRIAL BANNER + SQUAD HEADER ===
  if (chapter.id === 1) {
    // 4-GW Trial Offer Banner (exact App.tsx look)
    const offerH = isVertical ? 116 : 74;
    ctx.fillStyle = '#0D172B';
    rr(ctx, mainX, contentY, mainW, offerH, 14);
    ctx.fill();
    ctx.strokeStyle = 'rgba(16, 185, 129, 0.45)';
    ctx.lineWidth = 1.4;
    ctx.stroke();

    ctx.textAlign = 'left';
    ctx.fillStyle = '#ffffff';
    ctx.font = `700 ${isVertical ? 17 : 15}px "Space Grotesk", system-ui, sans-serif`;
    ctx.fillText('New Manager Offer: Try Pro Free for 4 Gameweeks (GW 30–33)', mainX + 18, contentY + 30);
    ctx.fillStyle = '#94a3b8';
    ctx.font = `500 ${isVertical ? 13 : 12}px "Inter", system-ui, sans-serif`;
    ctx.fillText(
      'AI Transfer Solver, Copilot, Rival Spy & Wildcard Builder — auto-cancels after 4 GWs.',
      mainX + 18,
      contentY + 52
    );

    const tBtnW = isVertical ? 230 : 190;
    const tBtnX = isVertical ? mainX + 18 : mainX + mainW - tBtnW - 16;
    const tBtnY = isVertical ? contentY + 68 : contentY + 19;
    const g = ctx.createLinearGradient(tBtnX, 0, tBtnX + tBtnW, 0);
    g.addColorStop(0, palette.primary);
    g.addColorStop(1, palette.secondary);
    ctx.fillStyle = g;
    rr(ctx, tBtnX, tBtnY, tBtnW, 36, 9);
    ctx.fill();
    ctx.textAlign = 'center';
    ctx.fillStyle = '#020617';
    ctx.font = '800 13px "Space Grotesk", system-ui, sans-serif';
    ctx.fillText('Start 4-GW Free Trial', tBtnX + tBtnW / 2, tBtnY + 23);

    // FPL ID Sync Bar + Live Loaded KPI Strip
    const syncY = contentY + offerH + 16;
    ctx.fillStyle = '#0D1526';
    rr(ctx, mainX, syncY, mainW, isVertical ? 138 : 96, 14);
    ctx.fill();
    ctx.strokeStyle = 'rgba(51, 65, 85, 0.85)';
    ctx.lineWidth = 1.2;
    ctx.stroke();

    ctx.textAlign = 'left';
    ctx.fillStyle = '#ffffff';
    ctx.font = `800 ${isVertical ? 24 : 20}px "Space Grotesk", system-ui, sans-serif`;
    ctx.fillText(cleanTeam, mainX + 18, syncY + 34);
    ctx.fillStyle = '#34d399';
    ctx.font = '700 12px "JetBrains Mono", monospace';
    ctx.fillText(`OFFICIAL FPL API SYNCED · ID #${cleanId} · ZERO PASSWORD NEEDED`, mainX + 18, syncY + 58);

    // Search input pill on right
    const idBoxW = isVertical ? mainW - 36 : 270;
    const idBoxX = isVertical ? mainX + 18 : mainX + mainW - idBoxW - 18;
    const idBoxY = isVertical ? syncY + 76 : syncY + 26;
    ctx.fillStyle = '#020617';
    rr(ctx, idBoxX, idBoxY, idBoxW, 44, 10);
    ctx.fill();
    ctx.strokeStyle = '#34d399';
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.fillStyle = '#ffffff';
    ctx.font = '700 15px "JetBrains Mono", monospace';
    ctx.fillText(`ID: ${cleanId}`, idBoxX + 14, idBoxY + 28);
    ctx.fillStyle = '#34d399';
    rr(ctx, idBoxX + idBoxW - 96, idBoxY + 6, 90, 32, 7);
    ctx.fill();
    ctx.textAlign = 'center';
    ctx.fillStyle = '#020617';
    ctx.font = '800 12px "Space Grotesk", system-ui, sans-serif';
    ctx.fillText('SYNCED ✓', idBoxX + idBoxW - 51, idBoxY + 27);

    // 4 Real KPI Cards + Preview of all 7 Dashboard Modules
    const kpiY = syncY + (isVertical ? 156 : 114);
    const kpis = [
      { label: 'GW 29 POINTS', value: '74', sub: 'Avg: 52 (+22)', color: '#38bdf8' },
      { label: 'OVERALL RANK', value: '#41,280', sub: 'Top 0.4% ▲ Green Arrow', color: '#34d399' },
      { label: 'PROJECTED XI', value: '78.4 xP', sub: 'Capt: Salah (16.4)', color: '#fbbf24' },
      { label: 'TEAM VALUE / ITB', value: '£104.2m', sub: '£1.8m In The Bank', color: '#e2e8f0' },
    ];
    const cols = isVertical ? 2 : 4;
    const gap = 12;
    const kW = (mainW - gap * (cols - 1)) / cols;
    const kH = isVertical ? 104 : 96;

    kpis.forEach((k, i) => {
      const col = i % cols;
      const row = Math.floor(i / cols);
      const kx = mainX + col * (kW + gap);
      const ky = kpiY + row * (kH + gap);
      const p = easeOutCubic((localT - i * 0.14) / 0.45);
      ctx.save();
      ctx.globalAlpha = p;
      ctx.fillStyle = '#0E1629';
      rr(ctx, kx, ky + (1 - p) * 14, kW, kH, 12);
      ctx.fill();
      ctx.strokeStyle = 'rgba(51, 65, 85, 0.8)';
      ctx.lineWidth = 1;
      ctx.stroke();

      ctx.textAlign = 'left';
      ctx.fillStyle = '#94a3b8';
      ctx.font = '700 11px "JetBrains Mono", monospace';
      ctx.fillText(k.label, kx + 14, ky + 24 + (1 - p) * 14);
      ctx.fillStyle = k.color;
      ctx.font = '800 26px "JetBrains Mono", monospace';
      ctx.fillText(k.value, kx + 14, ky + 58 + (1 - p) * 14);
      ctx.fillStyle = '#94a3b8';
      ctx.font = '500 12px "Inter", system-ui, sans-serif';
      ctx.fillText(k.sub, kx + 14, ky + 80 + (1 - p) * 14);
      ctx.restore();
    });

    // All-in-one module roadmap grid below KPIs
    const modY = kpiY + (isVertical ? 236 : 116);
    const modules = [
      '01. Full Starting 11 Tactical Pitch & Optimal Bench',
      '02. Live Matchday Scores & Real-Time BPS Bonus Race',
      '03. 5-GW AI Transfer Solver, Captaincy & Chip Matrix',
      '04. -4 Hit Payback Simulator & Price Rise/Fall Radar',
      '05. Mini-League Rival Spy & Effective Ownership (EO)',
      '06. Live Gemini FPL Copilot Chat Assistant',
    ];
    const mCols = isVertical ? 1 : 2;
    const mW = (mainW - (mCols - 1) * 12) / mCols;
    const mH = isVertical ? 54 : 56;
    modules.forEach((txt, idx) => {
      const col = idx % mCols;
      const row = Math.floor(idx / mCols);
      const mx = mainX + col * (mW + 12);
      const my = modY + row * (mH + 10);
      ctx.fillStyle = 'rgba(15, 23, 42, 0.85)';
      rr(ctx, mx, my, mW, mH, 10);
      ctx.fill();
      ctx.strokeStyle = 'rgba(52, 211, 153, 0.28)';
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.textAlign = 'left';
      ctx.fillStyle = '#e2e8f0';
      ctx.font = `600 ${isVertical ? 15 : 13}px "Inter", system-ui, sans-serif`;
      ctx.fillText(txt, mx + 16, my + 34);
    });
  }

  // === CHAPTER 2: REAL MY SQUAD PITCH + 4-COLUMN BENCH ===
  else if (chapter.id === 2 || chapter.id === 9) {
    // Sub-tabs bar: Pitch | List | Pre-Deadline | History
    const subTabs = ['Pitch View', 'List View', 'Pre-Deadline Check', 'Rank History'];
    const stY = contentY;
    subTabs.forEach((lbl, idx) => {
      const tw = isVertical ? (mainW - 18) / 4 : 148;
      const tx = mainX + idx * (tw + 6);
      const isA = idx === 0;
      ctx.fillStyle = isA ? '#10b981' : '#0E1629';
      rr(ctx, tx, stY, tw, 34, 8);
      ctx.fill();
      if (!isA) {
        ctx.strokeStyle = 'rgba(51, 65, 85, 0.8)';
        ctx.lineWidth = 1;
        ctx.stroke();
      }
      ctx.textAlign = 'center';
      ctx.fillStyle = isA ? '#020617' : '#cbd5e1';
      ctx.font = `700 ${isVertical ? 11 : 12}px "Inter", system-ui, sans-serif`;
      ctx.fillText(isVertical ? lbl.split(' ')[0] : lbl, tx + tw / 2, stY + 21);
    });

    // Main Tactical Pitch
    const pitchY = stY + 46;
    const pitchW = isVertical ? mainW : mainW - 266;
    const pitchH = isVertical ? contentH - 210 : contentH - 54;
    const pGrad = ctx.createLinearGradient(mainX, pitchY, mainX, pitchY + pitchH);
    pGrad.addColorStop(0, '#072419');
    pGrad.addColorStop(0.5, '#0b3826');
    pGrad.addColorStop(1, '#072419');
    ctx.fillStyle = pGrad;
    rr(ctx, mainX, pitchY, pitchW, pitchH, 16);
    ctx.fill();
    ctx.strokeStyle = 'rgba(52, 211, 153, 0.38)';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    // Pitch lines
    ctx.strokeStyle = 'rgba(52, 211, 153, 0.2)';
    ctx.lineWidth = 1.2;
    ctx.strokeRect(mainX + 14, pitchY + 14, pitchW - 28, pitchH - 28);
    ctx.beginPath();
    ctx.moveTo(mainX + 14, pitchY + pitchH / 2);
    ctx.lineTo(mainX + pitchW - 14, pitchY + pitchH / 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(mainX + pitchW / 2, pitchY + pitchH / 2, isVertical ? 48 : 42, 0, Math.PI * 2);
    ctx.stroke();

    const rows = [
      [{ name: 'Raya', xP: '5.4', fix: 'WOL(H)', kit: '#EF0107', cap: false }],
      [
        { name: 'Gabriel', xP: '6.1', fix: 'WOL(H)', kit: '#EF0107', cap: false },
        { name: 'Van Dijk', xP: '5.8', fix: 'EVE(H)', kit: '#C8102E', cap: false },
        { name: 'Gvardiol', xP: '5.5', fix: 'BOU(A)', kit: '#6CABDD', cap: false },
      ],
      [
        { name: 'Salah', xP: '16.4', fix: 'EVE(H)', kit: '#C8102E', cap: true },
        { name: 'Palmer', xP: '8.2', fix: 'SOU(H)', kit: '#034694', cap: false },
        { name: 'Saka', xP: '7.4', fix: 'WOL(H)', kit: '#EF0107', cap: false },
        { name: 'Mbeumo', xP: '6.8', fix: 'LEI(H)', kit: '#E30613', cap: false },
      ],
      [
        { name: 'Haaland', xP: '8.9', fix: 'BOU(A)', kit: '#6CABDD', cap: false },
        { name: 'Isak', xP: '7.6', fix: 'IPS(H)', kit: '#334155', cap: false },
        { name: 'Watkins', xP: '6.3', fix: 'FUL(H)', kit: '#670E36', cap: false },
      ],
    ];

    const cW = isVertical ? 140 : 124;
    const cH = isVertical ? 104 : 84;
    rows.forEach((row, rIdx) => {
      const rp = easeOutCubic((localT - rIdx * 0.14) / 0.45);
      const rY = pitchY + 24 + rIdx * ((pitchH - cH - 42) / 3);
      const gap = isVertical ? 14 : 18;
      const startX = mainX + pitchW / 2 - (row.length * cW + (row.length - 1) * gap) / 2;

      row.forEach((pl, cIdx) => {
        const x = startX + cIdx * (cW + gap);
        const y = rY + (1 - rp) * 14;
        ctx.save();
        ctx.globalAlpha = chapter.id === 9 ? 1 : rp;
        ctx.fillStyle = pl.cap ? 'rgba(6, 78, 59, 0.96)' : 'rgba(9, 14, 28, 0.94)';
        rr(ctx, x, y, cW, cH, 10);
        ctx.fill();
        ctx.strokeStyle = pl.cap ? '#34d399' : 'rgba(148, 163, 184, 0.32)';
        ctx.lineWidth = pl.cap ? 2.2 : 1;
        ctx.stroke();

        // Club kit color stripe
        ctx.fillStyle = pl.kit;
        rr(ctx, x + 8, y + 6, cW - 16, 4, 2);
        ctx.fill();

        if (pl.cap) {
          ctx.fillStyle = '#34d399';
          rr(ctx, x + cW - 24, y + 13, 18, 16, 4);
          ctx.fill();
          ctx.textAlign = 'center';
          ctx.fillStyle = '#020617';
          ctx.font = '900 10px "JetBrains Mono", monospace';
          ctx.fillText('C', x + cW - 15, y + 25);
        }

        ctx.textAlign = 'center';
        ctx.fillStyle = '#ffffff';
        ctx.font = `700 ${isVertical ? 15 : 13}px "Space Grotesk", system-ui, sans-serif`;
        ctx.fillText(pl.name, x + cW / 2, y + (isVertical ? 38 : 34));

        ctx.fillStyle = pl.cap ? '#34d399' : '#38bdf8';
        ctx.font = `700 ${isVertical ? 14 : 12}px "JetBrains Mono", monospace`;
        ctx.fillText(`${pl.xP} xP`, x + cW / 2, y + (isVertical ? 60 : 53));

        ctx.fillStyle = 'rgba(16, 185, 129, 0.2)';
        rr(ctx, x + 16, y + (isVertical ? 71 : 60), cW - 32, 18, 5);
        ctx.fill();
        ctx.fillStyle = '#6ee7b7';
        ctx.font = '700 10px "JetBrains Mono", monospace';
        ctx.fillText(pl.fix, x + cW / 2, y + (isVertical ? 84 : 73));
        ctx.restore();
      });
    });

    // Real 4-Column Bench (right panel on desktop, bottom strip on mobile)
    const benchPlayers = [
      { slot: 'GKP', name: 'Flekken', xP: '3.9', fix: 'LEI(H)' },
      { slot: 'SUB 1', name: 'Robinson', xP: '4.6', fix: 'AVL(A)' },
      { slot: 'SUB 2', name: 'Rogers', xP: '4.2', fix: 'FUL(H)' },
      { slot: 'SUB 3', name: 'Greaves', xP: '2.4', fix: 'NEW(A)' },
    ];

    if (isVertical) {
      const bY = pitchY + pitchH + 14;
      ctx.fillStyle = '#0D1526';
      rr(ctx, mainX, bY, mainW, 136, 14);
      ctx.fill();
      ctx.strokeStyle = 'rgba(51, 65, 85, 0.8)';
      ctx.lineWidth = 1;
      ctx.stroke();

      ctx.textAlign = 'left';
      ctx.fillStyle = '#94a3b8';
      ctx.font = '700 12px "JetBrains Mono", monospace';
      ctx.fillText('SUBSTITUTES BENCH · PROJECTED XI: 78.4 xPts', mainX + 14, bY + 26);

      const bw = (mainW - 58) / 4;
      benchPlayers.forEach((b, i) => {
        const bx = mainX + 14 + i * (bw + 10);
        ctx.fillStyle = '#060A13';
        rr(ctx, bx, bY + 38, bw, 84, 10);
        ctx.fill();
        ctx.strokeStyle = 'rgba(51, 65, 85, 0.8)';
        ctx.stroke();
        ctx.textAlign = 'center';
        ctx.fillStyle = '#64748b';
        ctx.font = '700 10px "JetBrains Mono", monospace';
        ctx.fillText(b.slot, bx + bw / 2, bY + 56);
        ctx.fillStyle = '#ffffff';
        ctx.font = '700 13px "Space Grotesk", system-ui, sans-serif';
        ctx.fillText(b.name, bx + bw / 2, bY + 78);
        ctx.fillStyle = '#38bdf8';
        ctx.font = '700 12px "JetBrains Mono", monospace';
        ctx.fillText(`${b.xP} xP`, bx + bw / 2, bY + 102);
      });
    } else {
      const rx = mainX + pitchW + 16;
      const rw = 250;
      ctx.fillStyle = '#0D1526';
      rr(ctx, rx, pitchY, rw, pitchH, 16);
      ctx.fill();
      ctx.strokeStyle = 'rgba(51, 65, 85, 0.8)';
      ctx.lineWidth = 1;
      ctx.stroke();

      ctx.textAlign = 'left';
      ctx.fillStyle = '#34d399';
      ctx.font = '700 11px "JetBrains Mono", monospace';
      ctx.fillText('SQUAD SUMMARY · GW 30', rx + 16, pitchY + 28);
      ctx.fillStyle = '#ffffff';
      ctx.font = '800 28px "JetBrains Mono", monospace';
      ctx.fillText('78.4 xPts', rx + 16, pitchY + 62);
      ctx.fillStyle = '#94a3b8';
      ctx.font = '500 12px "Inter", system-ui, sans-serif';
      ctx.fillText('Captain: Salah (16.4 xP)', rx + 16, pitchY + 84);
      ctx.fillText('Bank: £1.8m · Free Transfers: 1', rx + 16, pitchY + 104);

      ctx.fillStyle = 'rgba(51, 65, 85, 0.6)';
      ctx.fillRect(rx + 16, pitchY + 120, rw - 32, 1);

      ctx.fillStyle = '#94a3b8';
      ctx.font = '700 11px "JetBrains Mono", monospace';
      ctx.fillText('AUTO-SUB BENCH ORDER', rx + 16, pitchY + 144);

      benchPlayers.forEach((b, i) => {
        const by = pitchY + 158 + i * 74;
        ctx.fillStyle = '#060A13';
        rr(ctx, rx + 14, by, rw - 28, 62, 10);
        ctx.fill();
        ctx.strokeStyle = i === 1 ? 'rgba(52, 211, 153, 0.45)' : 'rgba(51, 65, 85, 0.75)';
        ctx.stroke();

        ctx.textAlign = 'left';
        ctx.fillStyle = i === 1 ? '#34d399' : '#64748b';
        ctx.font = '700 10px "JetBrains Mono", monospace';
        ctx.fillText(b.slot, rx + 26, by + 20);
        ctx.fillStyle = '#ffffff';
        ctx.font = '700 14px "Space Grotesk", system-ui, sans-serif';
        ctx.fillText(b.name, rx + 26, by + 44);

        ctx.textAlign = 'right';
        ctx.fillStyle = '#38bdf8';
        ctx.font = '700 13px "JetBrains Mono", monospace';
        ctx.fillText(`${b.xP} xP`, rx + rw - 24, by + 30);
        ctx.fillStyle = '#94a3b8';
        ctx.font = '600 11px "JetBrains Mono", monospace';
        ctx.fillText(b.fix, rx + rw - 24, by + 48);
      });
    }
  }

  // === CHAPTER 3: PRE-DEADLINE AUDIT & 1-CLICK OPTIMAL BENCH ===
  else if (chapter.id === 3) {
    const subTabs = ['Pitch View', 'List View', 'Pre-Deadline Check', 'Rank History'];
    subTabs.forEach((lbl, idx) => {
      const tw = isVertical ? (mainW - 18) / 4 : 148;
      const tx = mainX + idx * (tw + 6);
      const isA = idx === 2;
      ctx.fillStyle = isA ? '#10b981' : '#0E1629';
      rr(ctx, tx, contentY, tw, 34, 8);
      ctx.fill();
      ctx.textAlign = 'center';
      ctx.fillStyle = isA ? '#020617' : '#cbd5e1';
      ctx.font = `700 ${isVertical ? 11 : 12}px "Inter", system-ui, sans-serif`;
      ctx.fillText(isVertical ? lbl.split(' ')[0] : lbl, tx + tw / 2, contentY + 21);
    });

    const isFixed = localP > 0.52;
    const topY = contentY + 50;

    // Readiness Score Header Card
    ctx.fillStyle = isFixed ? 'rgba(6, 78, 59, 0.35)' : '#0E1629';
    rr(ctx, mainX, topY, mainW, isVertical ? 128 : 96, 14);
    ctx.fill();
    ctx.strokeStyle = isFixed ? '#34d399' : '#fbbf24';
    ctx.lineWidth = 1.6;
    ctx.stroke();

    ctx.textAlign = 'left';
    ctx.fillStyle = isFixed ? '#34d399' : '#fbbf24';
    ctx.font = '800 12px "JetBrains Mono", monospace';
    ctx.fillText(
      isFixed ? 'PRE-DEADLINE AUDIT · 4 / 4 READY FOR GW 30' : 'PRE-DEADLINE AUDIT · 1 ACTION RECOMMENDED',
      mainX + 18,
      topY + 28
    );
    ctx.fillStyle = '#ffffff';
    ctx.font = `800 ${isVertical ? 22 : 20}px "Space Grotesk", system-ui, sans-serif`;
    ctx.fillText(
      isFixed ? 'Optimal Auto-Sub Bench Order Applied!' : 'Bench Sub #1 Can Gain +1.9 Expected Auto-Sub Pts',
      mainX + 18,
      topY + 58
    );

    // 1-Click Fix Button
    const fBtnW = isVertical ? 260 : 230;
    const fBtnX = isVertical ? mainX + 18 : mainX + mainW - fBtnW - 18;
    const fBtnY = isVertical ? topY + 76 : topY + 26;
    ctx.fillStyle = isFixed ? '#10b981' : '#fbbf24';
    rr(ctx, fBtnX, fBtnY, fBtnW, 40, 10);
    ctx.fill();
    ctx.textAlign = 'center';
    ctx.fillStyle = '#020617';
    ctx.font = '800 13px "Space Grotesk", system-ui, sans-serif';
    ctx.fillText(isFixed ? 'OPTIMAL BENCH ACTIVE ✓' : 'Apply Optimal Bench Order', fBtnX + fBtnW / 2, fBtnY + 25);

    const checks = [
      {
        status: 'PASS',
        col: '#34d399',
        title: 'Captaincy Verification · Salah (16.4 xPts)',
        desc: 'Highest projected starter for GW 30 · Vice-Captain: Palmer (8.2 xPts)',
      },
      {
        status: 'WARN',
        col: '#fbbf24',
        title: 'Injury & Team News · Saka (75% Knock)',
        desc: 'Official FPL flag detected — Sub #1 backup automatically prioritized',
      },
      {
        status: isFixed ? 'FIXED' : 'FIX',
        col: isFixed ? '#34d399' : '#38bdf8',
        title: isFixed
          ? 'Bench Order: Robinson (4.6) → Rogers (4.2) → Greaves (2.4)'
          : 'Suboptimal Bench: Greaves (2.4) ahead of Robinson (4.6)',
        desc: 'Ranks outfield subs purely by GW 30 xPts for maximum auto-sub protection',
      },
      {
        status: 'PASS',
        col: '#34d399',
        title: 'Zero Blank-GW Traps in Starting 11',
        desc: 'All 11 starters have confirmed GW 30 fixtures (2 DGW targets tracked)',
      },
    ];

    const listY = topY + (isVertical ? 148 : 114);
    const rowH = isVertical ? 124 : 84;
    checks.forEach((chk, i) => {
      const cy = listY + i * (rowH + 12);
      ctx.fillStyle = '#0D1526';
      rr(ctx, mainX, cy, mainW, rowH, 12);
      ctx.fill();
      ctx.strokeStyle = i === 2 && isFixed ? '#34d399' : 'rgba(51, 65, 85, 0.8)';
      ctx.lineWidth = i === 2 && isFixed ? 1.8 : 1;
      ctx.stroke();

      ctx.fillStyle = chk.col;
      rr(ctx, mainX + 16, cy + 20, 68, 28, 7);
      ctx.fill();
      ctx.textAlign = 'center';
      ctx.fillStyle = '#020617';
      ctx.font = '800 11px "JetBrains Mono", monospace';
      ctx.fillText(chk.status, mainX + 50, cy + 38);

      ctx.textAlign = 'left';
      ctx.fillStyle = '#ffffff';
      ctx.font = `700 ${isVertical ? 17 : 15}px "Space Grotesk", system-ui, sans-serif`;
      ctx.fillText(chk.title, mainX + 100, cy + 34);
      ctx.fillStyle = '#94a3b8';
      ctx.font = `500 ${isVertical ? 14 : 12.5}px "Inter", system-ui, sans-serif`;
      drawWrapped(ctx, chk.desc, mainX + 100, cy + 58, mainW - 118, 20, 'left');
    });
  }

  // === CHAPTER 4: LIVE BPS & MATCHDAY SCORES ===
  else if (chapter.id === 4) {
    // Live Points Header
    const livePtsAnim = Math.round(66 + 8 * easeOutCubic(localP * 1.3));
    ctx.fillStyle = '#0D1526';
    rr(ctx, mainX, contentY, mainW, isVertical ? 110 : 84, 14);
    ctx.fill();
    ctx.strokeStyle = 'rgba(52, 211, 153, 0.45)';
    ctx.lineWidth = 1.4;
    ctx.stroke();

    ctx.textAlign = 'left';
    ctx.fillStyle = '#34d399';
    ctx.font = '800 12px "JetBrains Mono", monospace';
    ctx.fillText('LIVE MATCHDAY · PROVISIONAL BONUS INCLUDED', mainX + 18, contentY + 26);
    ctx.fillStyle = '#ffffff';
    ctx.font = `800 ${isVertical ? 26 : 24}px "Space Grotesk", system-ui, sans-serif`;
    ctx.fillText(`${cleanTeam}: ${livePtsAnim} Live Pts`, mainX + 18, contentY + 60);

    ctx.textAlign = 'right';
    ctx.fillStyle = '#34d399';
    ctx.font = '800 16px "JetBrains Mono", monospace';
    ctx.fillText('LIVE RANK: #38,910 ▲ +2,370', mainX + mainW - 18, contentY + 56);

    // 3 Live Match Scorecards
    const matches = [
      { home: 'LIV', away: 'EVE', score: '2 - 0', min: "78'", bps: 'Salah 48 (+3) · TAA 34 (+2)' },
      { home: 'ARS', away: 'WOL', score: '3 - 1', min: 'FT', bps: 'Saka 42 (+3) · Gabriel 31 (+1)' },
      { home: 'MCI', away: 'BOU', score: '2 - 1', min: "64'", bps: 'Haaland 39 (+3) · Gvardiol 29 (+1)' },
    ];
    const mY = contentY + (isVertical ? 128 : 100);
    const mCols = isVertical ? 1 : 3;
    const mW = (mainW - (mCols - 1) * 12) / mCols;
    const mH = isVertical ? 112 : 112;

    matches.forEach((m, idx) => {
      const mx = isVertical ? mainX : mainX + idx * (mW + 12);
      const my = isVertical ? mY + idx * (mH + 12) : mY;
      ctx.fillStyle = '#0E1629';
      rr(ctx, mx, my, mW, mH, 12);
      ctx.fill();
      ctx.strokeStyle = 'rgba(51, 65, 85, 0.85)';
      ctx.lineWidth = 1;
      ctx.stroke();

      ctx.textAlign = 'left';
      ctx.fillStyle = '#fb7185';
      ctx.font = '800 11px "JetBrains Mono", monospace';
      ctx.fillText(`● LIVE ${m.min}`, mx + 14, my + 24);
      ctx.fillStyle = '#ffffff';
      ctx.font = '800 22px "Space Grotesk", system-ui, sans-serif';
      ctx.fillText(`${m.home}  ${m.score}  ${m.away}`, mx + 14, my + 58);
      ctx.fillStyle = '#34d399';
      ctx.font = '600 11.5px "JetBrains Mono", monospace';
      ctx.fillText(m.bps, mx + 14, my + 88);
    });

    // Live BPS Bar Leaderboard
    const bpsY = mY + (isVertical ? 380 : 130);
    ctx.fillStyle = '#0D1526';
    rr(ctx, mainX, bpsY, mainW, isVertical ? 380 : 284, 14);
    ctx.fill();
    ctx.strokeStyle = 'rgba(51, 65, 85, 0.85)';
    ctx.stroke();

    ctx.textAlign = 'left';
    ctx.fillStyle = '#ffffff';
    ctx.font = '700 16px "Space Grotesk", system-ui, sans-serif';
    ctx.fillText('Live Bonus Points System (BPS) Race — Your Squad', mainX + 18, bpsY + 32);

    const bpsRows = [
      { name: 'Salah (C)', stats: '1G · 1A · 4 Key Passes', bps: 48, bonus: '+3 BPS (x2 = 26 pts)', pct: 0.94, col: '#34d399' },
      { name: 'Saka', stats: '1G · 1A · 3 Shots OT', bps: 42, bonus: '+3 BPS (13 pts)', pct: 0.82, col: '#34d399' },
      { name: 'Haaland', stats: '1G · 2 Big Chances', bps: 39, bonus: '+3 BPS (9 pts)', pct: 0.76, col: '#38bdf8' },
      { name: 'Gabriel', stats: 'Clean Sheet · 6 Clearances', bps: 31, bonus: '+1 BPS (7 pts)', pct: 0.61, col: '#fbbf24' },
    ];
    bpsRows.forEach((r, idx) => {
      const ry = bpsY + 56 + idx * (isVertical ? 76 : 54);
      ctx.textAlign = 'left';
      ctx.fillStyle = '#ffffff';
      ctx.font = '700 14px "Space Grotesk", system-ui, sans-serif';
      ctx.fillText(r.name, mainX + 18, ry + 14);
      ctx.fillStyle = '#94a3b8';
      ctx.font = '500 12px "Inter", system-ui, sans-serif';
      ctx.fillText(r.stats, mainX + 130, ry + 14);

      ctx.textAlign = 'right';
      ctx.fillStyle = r.col;
      ctx.font = '700 12px "JetBrains Mono", monospace';
      ctx.fillText(`${r.bps} BPS · ${r.bonus}`, mainX + mainW - 18, ry + 14);

      // Bar track
      const barW = mainW - 36;
      ctx.fillStyle = '#020617';
      rr(ctx, mainX + 18, ry + 24, barW, 12, 6);
      ctx.fill();
      ctx.fillStyle = r.col;
      rr(ctx, mainX + 18, ry + 24, barW * r.pct * easeOutCubic(localT / 0.9), 12, 6);
      ctx.fill();
    });
  }

  // === CHAPTER 5: AI PLANNER (5-GW SOLVER + CAPTAINCY + CHIP MATRIX) ===
  else if (chapter.id === 5) {
    // Top AI Transfer Solver Card
    const topH = isVertical ? 250 : 186;
    ctx.fillStyle = '#0D1526';
    rr(ctx, mainX, contentY, mainW, topH, 14);
    ctx.fill();
    ctx.strokeStyle = 'rgba(52, 211, 153, 0.45)';
    ctx.lineWidth = 1.4;
    ctx.stroke();

    ctx.textAlign = 'left';
    ctx.fillStyle = '#34d399';
    ctx.font = '800 12px "JetBrains Mono", monospace';
    ctx.fillText('AI 5-GAMEWEEK TRANSFER OPTIMIZER · GW 30–34', mainX + 18, contentY + 28);
    ctx.fillStyle = '#ffffff';
    ctx.font = '800 20px "Space Grotesk", system-ui, sans-serif';
    ctx.fillText('Recommended Move #1: SELL Watkins → BUY Isak', mainX + 18, contentY + 58);

    // Comparison split inside card
    const cY = contentY + 76;
    const halfW = (mainW - 52) / 2;
    ctx.fillStyle = 'rgba(244, 63, 94, 0.12)';
    rr(ctx, mainX + 18, cY, halfW, isVertical ? 148 : 92, 12);
    ctx.fill();
    ctx.strokeStyle = 'rgba(251, 113, 133, 0.4)';
    ctx.stroke();
    ctx.fillStyle = '#fb7185';
    ctx.font = '800 11px "JetBrains Mono", monospace';
    ctx.fillText('TRANSFER OUT', mainX + 32, cY + 24);
    ctx.fillStyle = '#ffffff';
    ctx.font = '800 19px "Space Grotesk", system-ui, sans-serif';
    ctx.fillText('Watkins (£8.9m)', mainX + 32, cY + 52);
    ctx.fillStyle = '#cbd5e1';
    ctx.font = '600 12px "JetBrains Mono", monospace';
    ctx.fillText('Next 5 GW: 24.2 xPts · Hard FDR', mainX + 32, cY + 76);

    ctx.fillStyle = 'rgba(16, 185, 129, 0.14)';
    rr(ctx, mainX + 34 + halfW, cY, halfW, isVertical ? 148 : 92, 12);
    ctx.fill();
    ctx.strokeStyle = '#34d399';
    ctx.stroke();
    ctx.fillStyle = '#34d399';
    ctx.font = '800 11px "JetBrains Mono", monospace';
    ctx.fillText('TRANSFER IN · +14.6 xPTS GAIN', mainX + 48 + halfW, cY + 24);
    ctx.fillStyle = '#ffffff';
    ctx.font = '800 19px "Space Grotesk", system-ui, sans-serif';
    ctx.fillText('Isak (£9.1m)', mainX + 48 + halfW, cY + 52);
    ctx.fillStyle = '#6ee7b7';
    ctx.font = '700 12px "JetBrains Mono", monospace';
    ctx.fillText('Next 5 GW: 38.8 xPts · DGW 32', mainX + 48 + halfW, cY + 76);

    // Bottom Split: Captaincy Shield vs Sword + Chip Strategy Matrix
    const botY = contentY + topH + 16;
    const bCols = isVertical ? 1 : 2;
    const bW = (mainW - (bCols - 1) * 14) / bCols;
    const bH = isVertical ? 280 : contentH - topH - 22;

    // Card A: Captaincy Matrix
    ctx.fillStyle = '#0D1526';
    rr(ctx, mainX, botY, bW, bH, 14);
    ctx.fill();
    ctx.strokeStyle = 'rgba(51, 65, 85, 0.85)';
    ctx.stroke();

    ctx.textAlign = 'left';
    ctx.fillStyle = '#38bdf8';
    ctx.font = '800 12px "JetBrains Mono", monospace';
    ctx.fillText('CAPTAINCY MATRIX · SHIELD VS SWORD', mainX + 18, botY + 28);

    const caps = [
      { tag: 'SHIELD', col: '#34d399', name: 'Salah (EVE H)', xp: '8.2 xP', eo: '142% Top-10k EO' },
      { tag: 'SWORD', col: '#fbbf24', name: 'Palmer (SOU H)', xp: '7.9 xP', eo: '34% Differential' },
      { tag: 'CEILING', col: '#38bdf8', name: 'Isak (IPS H)', xp: '7.6 xP', eo: '28% Explosive Upside' },
    ];
    caps.forEach((c, idx) => {
      const cy = botY + 46 + idx * 72;
      ctx.fillStyle = '#060A13';
      rr(ctx, mainX + 14, cy, bW - 28, 60, 10);
      ctx.fill();
      ctx.strokeStyle = 'rgba(51, 65, 85, 0.7)';
      ctx.stroke();
      ctx.fillStyle = c.col;
      ctx.font = '800 10px "JetBrains Mono", monospace';
      ctx.fillText(c.tag, mainX + 26, cy + 20);
      ctx.fillStyle = '#ffffff';
      ctx.font = '700 15px "Space Grotesk", system-ui, sans-serif';
      ctx.fillText(c.name, mainX + 26, cy + 44);
      ctx.textAlign = 'right';
      ctx.fillStyle = c.col;
      ctx.font = '800 15px "JetBrains Mono", monospace';
      ctx.fillText(c.xp, mainX + bW - 26, cy + 26);
      ctx.fillStyle = '#94a3b8';
      ctx.font = '500 11px "Inter", system-ui, sans-serif';
      ctx.fillText(c.eo, mainX + bW - 26, cy + 46);
      ctx.textAlign = 'left';
    });

    // Card B: Chip Strategy Windows
    const chipX = isVertical ? mainX : mainX + bW + 14;
    const chipY = isVertical ? botY + bH + 14 : botY;
    ctx.fillStyle = '#0D1526';
    rr(ctx, chipX, chipY, bW, bH, 14);
    ctx.fill();
    ctx.strokeStyle = 'rgba(51, 65, 85, 0.85)';
    ctx.stroke();

    ctx.textAlign = 'left';
    ctx.fillStyle = '#fbbf24';
    ctx.font = '800 12px "JetBrains Mono", monospace';
    ctx.fillText('OPTIMAL CHIP & WILDCARD WINDOWS', chipX + 18, chipY + 28);

    const chips = [
      { gw: 'GW 31', name: 'Wildcard Draft Ready', gain: '+31.4 xPts', col: '#34d399' },
      { gw: 'GW 33', name: 'Bench Boost (Double GW)', gain: '+24.8 xPts', col: '#38bdf8' },
      { gw: 'GW 34', name: 'Free Hit (Blank GW Cover)', gain: '+22.1 xPts', col: '#fbbf24' },
    ];
    chips.forEach((ch, idx) => {
      const cy = chipY + 46 + idx * 72;
      ctx.fillStyle = '#060A13';
      rr(ctx, chipX + 14, cy, bW - 28, 60, 10);
      ctx.fill();
      ctx.strokeStyle = 'rgba(51, 65, 85, 0.7)';
      ctx.stroke();
      ctx.fillStyle = ch.col;
      rr(ctx, chipX + 24, cy + 16, 62, 28, 7);
      ctx.fill();
      ctx.textAlign = 'center';
      ctx.fillStyle = '#020617';
      ctx.font = '800 11px "JetBrains Mono", monospace';
      ctx.fillText(ch.gw, chipX + 55, cy + 34);
      ctx.textAlign = 'left';
      ctx.fillStyle = '#ffffff';
      ctx.font = '700 14px "Space Grotesk", system-ui, sans-serif';
      ctx.fillText(ch.name, chipX + 98, cy + 35);
      ctx.textAlign = 'right';
      ctx.fillStyle = ch.col;
      ctx.font = '800 13px "JetBrains Mono", monospace';
      ctx.fillText(ch.gain, chipX + bW - 24, cy + 35);
      ctx.textAlign = 'left';
    });
  }

  // === CHAPTER 6: TRANSFER SIMULATOR (-4 HIT PAYBACK CURVE) ===
  else if (chapter.id === 6) {
    // Top Transfer Pair Controls
    const ctlH = isVertical ? 148 : 96;
    ctx.fillStyle = '#0D1526';
    rr(ctx, mainX, contentY, mainW, ctlH, 14);
    ctx.fill();
    ctx.strokeStyle = 'rgba(51, 65, 85, 0.85)';
    ctx.stroke();

    ctx.textAlign = 'left';
    ctx.fillStyle = '#94a3b8';
    ctx.font = '700 11px "JetBrains Mono", monospace';
    ctx.fillText('TRANSFER SIMULATOR SANDBOX · -4 HIT PAYBACK MODE', mainX + 18, contentY + 26);

    ctx.fillStyle = '#fb7185';
    ctx.font = '800 18px "Space Grotesk", system-ui, sans-serif';
    ctx.fillText('OUT: Watkins (£8.9m)', mainX + 18, contentY + 62);
    ctx.fillStyle = '#64748b';
    ctx.fillText('→', mainX + 225, contentY + 62);
    ctx.fillStyle = '#34d399';
    ctx.fillText('IN: Isak (£9.1m)', mainX + 258, contentY + 62);

    // Hit Toggle Badge
    const hitX = isVertical ? mainX + 18 : mainX + mainW - 236;
    const hitY = isVertical ? contentY + 86 : contentY + 30;
    ctx.fillStyle = 'rgba(251, 191, 36, 0.16)';
    rr(ctx, hitX, hitY, 218, 40, 10);
    ctx.fill();
    ctx.strokeStyle = '#fbbf24';
    ctx.lineWidth = 1.4;
    ctx.stroke();
    ctx.textAlign = 'center';
    ctx.fillStyle = '#fde68a';
    ctx.font = '800 12px "JetBrains Mono", monospace';
    ctx.fillText('HIT COST: -4 PTS (ACTIVE)', hitX + 109, hitY + 25);

    // Payback Curve Chart Panel
    const chY = contentY + ctlH + 16;
    const chH = isVertical ? 450 : contentH - ctlH - 24;
    ctx.fillStyle = '#0D1526';
    rr(ctx, mainX, chY, mainW, chH, 16);
    ctx.fill();
    ctx.strokeStyle = 'rgba(52, 211, 153, 0.45)';
    ctx.lineWidth = 1.4;
    ctx.stroke();

    ctx.textAlign = 'left';
    ctx.fillStyle = '#ffffff';
    ctx.font = '700 16px "Space Grotesk", system-ui, sans-serif';
    ctx.fillText('5-Gameweek Cumulative Net Gain Curve (After -4 Hit)', mainX + 20, chY + 34);

    ctx.textAlign = 'right';
    ctx.fillStyle = '#34d399';
    ctx.font = '800 16px "JetBrains Mono", monospace';
    ctx.fillText('VERDICT: +10.6 NET xPTS · TAKE THE HIT ✓', mainX + mainW - 20, chY + 34);

    // Chart grid
    const gx = mainX + 54;
    const gy = chY + 64;
    const gw = mainW - 92;
    const gh = chH - 134;

    const zeroY = gy + gh * 0.72;
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.25)';
    ctx.setLineDash([5, 5]);
    ctx.beginPath();
    ctx.moveTo(gx, zeroY);
    ctx.lineTo(gx + gw, zeroY);
    ctx.stroke();
    ctx.setLineDash([]);

    ctx.textAlign = 'right';
    ctx.fillStyle = '#94a3b8';
    ctx.font = '600 11px "JetBrains Mono", monospace';
    ctx.fillText('0.0', gx - 10, zeroY + 4);
    ctx.fillText('+12', gx - 10, gy + 8);
    ctx.fillText('-4', gx - 10, gy + gh);

    const pts = [
      { gw: 'Start', val: -4.0 },
      { gw: 'GW 30', val: -1.1 },
      { gw: 'GW 31', val: 2.8 },
      { gw: 'GW 32', val: 6.4 },
      { gw: 'GW 33', val: 8.9 },
      { gw: 'GW 34', val: 10.6 },
    ];
    const mapY = (v: number) => zeroY - (v / 12) * (zeroY - gy);
    const drawCount = 1 + (pts.length - 1) * easeOutCubic(localP * 1.35);

    ctx.beginPath();
    pts.forEach((p, idx) => {
      if (idx > drawCount) return;
      const px = gx + (idx / (pts.length - 1)) * gw;
      const py = mapY(p.val);
      if (idx === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    });
    ctx.strokeStyle = '#34d399';
    ctx.lineWidth = 4;
    ctx.stroke();

    pts.forEach((p, idx) => {
      const px = gx + (idx / (pts.length - 1)) * gw;
      const py = mapY(p.val);
      ctx.textAlign = 'center';
      ctx.fillStyle = '#94a3b8';
      ctx.font = '700 12px "JetBrains Mono", monospace';
      ctx.fillText(p.gw, px, gy + gh + 28);

      if (idx <= drawCount) {
        ctx.beginPath();
        ctx.arc(px, py, 7, 0, Math.PI * 2);
        ctx.fillStyle = p.val >= 0 ? '#34d399' : '#fb7185';
        ctx.fill();
        ctx.strokeStyle = '#020617';
        ctx.lineWidth = 2;
        ctx.stroke();

        ctx.fillStyle = p.val >= 0 ? '#6ee7b7' : '#fda4af';
        ctx.font = '800 12px "JetBrains Mono", monospace';
        ctx.fillText(`${p.val >= 0 ? '+' : ''}${p.val.toFixed(1)}`, px, py - 14);
      }
    });
  }

  // === CHAPTER 7: SCOUT & OVERNIGHT PRICE RISE RADAR ===
  else if (chapter.id === 7) {
    // Filter Toolbar
    ctx.fillStyle = '#0D1526';
    rr(ctx, mainX, contentY, mainW, 56, 12);
    ctx.fill();
    ctx.strokeStyle = 'rgba(51, 65, 85, 0.85)';
    ctx.stroke();

    ctx.textAlign = 'left';
    ctx.fillStyle = '#ffffff';
    ctx.font = '700 15px "Space Grotesk", system-ui, sans-serif';
    ctx.fillText('Scout & Overnight Price Change Radar', mainX + 18, contentY + 34);

    ctx.textAlign = 'right';
    ctx.fillStyle = '#34d399';
    ctx.font = '700 12px "JetBrains Mono", monospace';
    ctx.fillText('NEXT PRICE LOCK: 01:30 GMT · LIVE NET TRANSFERS', mainX + mainW - 18, contentY + 34);

    const rows = [
      { name: 'Isak', club: 'NEW · FWD', price: '£9.1m', xgi: '0.88', own: '41.2%', prog: 98.4, dir: 'RISE TONIGHT', up: true },
      { name: 'Palmer', club: 'CHE · MID', price: '£11.2m', xgi: '0.91', own: '58.6%', prog: 94.1, dir: 'RISE +£0.1m', up: true },
      { name: 'Mbeumo', club: 'BRE · MID', price: '£7.9m', xgi: '0.67', own: '26.4%', prog: 88.6, dir: 'RISING FAST', up: true },
      { name: 'Rogers', club: 'AVL · MID', price: '£5.6m', xgi: '0.54', own: '19.1%', prog: 82.0, dir: 'DIFF WATCH', up: true },
      { name: 'Solanke', club: 'TOT · FWD', price: '£7.5m', xgi: '0.39', own: '14.8%', prog: 96.2, dir: 'FALL TONIGHT', up: false },
    ];

    const listY = contentY + 72;
    const rowH = isVertical ? 128 : 88;
    rows.forEach((r, idx) => {
      const rp = easeOutCubic((localT - idx * 0.1) / 0.45);
      const ry = listY + idx * (rowH + 10);
      ctx.save();
      ctx.globalAlpha = rp;
      ctx.fillStyle = '#0D1526';
      rr(ctx, mainX, ry, mainW, rowH, 12);
      ctx.fill();
      ctx.strokeStyle = r.up ? 'rgba(52, 211, 153, 0.35)' : 'rgba(251, 113, 133, 0.4)';
      ctx.lineWidth = 1.2;
      ctx.stroke();

      ctx.textAlign = 'left';
      ctx.fillStyle = '#ffffff';
      ctx.font = '800 17px "Space Grotesk", system-ui, sans-serif';
      ctx.fillText(r.name, mainX + 18, ry + 30);
      ctx.fillStyle = '#94a3b8';
      ctx.font = '600 11.5px "JetBrains Mono", monospace';
      ctx.fillText(`${r.club} · ${r.price} · xGI/90: ${r.xgi} · Own: ${r.own}`, mainX + 18, ry + 52);

      ctx.textAlign = 'right';
      ctx.fillStyle = r.up ? '#34d399' : '#fb7185';
      ctx.font = '800 13px "JetBrains Mono", monospace';
      ctx.fillText(`${r.up ? '▲' : '▼'} ${r.prog.toFixed(1)}% · ${r.dir}`, mainX + mainW - 18, ry + 30);

      // Animated Progress Bar
      const bW = mainW - 36;
      const bY = ry + (isVertical ? 82 : 66);
      ctx.fillStyle = '#020617';
      rr(ctx, mainX + 18, bY, bW, 11, 6);
      ctx.fill();
      ctx.fillStyle = r.up ? '#34d399' : '#fb7185';
      rr(ctx, mainX + 18, bY, bW * (r.prog / 100) * rp, 11, 6);
      ctx.fill();
      ctx.restore();
    });
  }

  // === CHAPTER 8A: MINI-LEAGUE RIVAL SPY ===
  else if (chapter.id === 8 && !isCopilotSubscene) {
    ctx.fillStyle = '#0D1526';
    rr(ctx, mainX, contentY, mainW, 66, 14);
    ctx.fill();
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.45)';
    ctx.stroke();

    ctx.textAlign = 'left';
    ctx.fillStyle = '#38bdf8';
    ctx.font = '800 12px "JetBrains Mono", monospace';
    ctx.fillText('MINI-LEAGUE RIVAL SPY · WORK & FRIENDS PREMIER CUP', mainX + 18, contentY + 26);
    ctx.fillStyle = '#ffffff';
    ctx.font = '700 16px "Space Grotesk", system-ui, sans-serif';
    ctx.fillText('Live Standings, Captain EO & Unowned Rival Threat Radar', mainX + 18, contentY + 50);

    const standings = [
      { rank: '#1', team: 'Top Gunners FC', pts: '1,812', diff: 'Leader', you: false },
      { rank: '#2', team: `${cleanTeam} (YOU)`, pts: '1,806', diff: '-6 pts', you: true },
      { rank: '#3', team: 'Expected Haaland', pts: '1,789', diff: '-23 pts', you: false },
      { rank: '#4', team: 'Klopp & Roll', pts: '1,774', diff: '-38 pts', you: false },
    ];
    const sY = contentY + 82;
    standings.forEach((s, i) => {
      const sy = sY + i * 62;
      ctx.fillStyle = s.you ? 'rgba(16, 185, 129, 0.16)' : '#0E1629';
      rr(ctx, mainX, sy, mainW, 52, 10);
      ctx.fill();
      ctx.strokeStyle = s.you ? '#34d399' : 'rgba(51, 65, 85, 0.75)';
      ctx.stroke();

      ctx.textAlign = 'left';
      ctx.fillStyle = s.you ? '#34d399' : '#94a3b8';
      ctx.font = '800 14px "JetBrains Mono", monospace';
      ctx.fillText(s.rank, mainX + 18, sy + 32);
      ctx.fillStyle = '#ffffff';
      ctx.font = '700 15px "Space Grotesk", system-ui, sans-serif';
      ctx.fillText(s.team, mainX + 70, sy + 32);

      ctx.textAlign = 'right';
      ctx.fillStyle = '#38bdf8';
      ctx.font = '800 15px "JetBrains Mono", monospace';
      ctx.fillText(`${s.pts} pts`, mainX + mainW - 110, sy + 32);
      ctx.fillStyle = s.you ? '#fbbf24' : '#94a3b8';
      ctx.font = '700 13px "JetBrains Mono", monospace';
      ctx.fillText(s.diff, mainX + mainW - 18, sy + 32);
    });

    // Rival EO Threat Card
    const thY = sY + 266;
    ctx.fillStyle = '#0D1526';
    rr(ctx, mainX, thY, mainW, isVertical ? 250 : 185, 14);
    ctx.fill();
    ctx.strokeStyle = 'rgba(251, 191, 36, 0.45)';
    ctx.stroke();

    ctx.textAlign = 'left';
    ctx.fillStyle = '#fbbf24';
    ctx.font = '800 12px "JetBrains Mono", monospace';
    ctx.fillText('RIVAL EFFECTIVE OWNERSHIP (EO) SWING ALERT', mainX + 18, thY + 30);
    ctx.fillStyle = '#ffffff';
    ctx.font = '700 17px "Space Grotesk", system-ui, sans-serif';
    ctx.fillText('Top-5 Rivals own Isak (80% EO) & Captain Salah (142% EO)', mainX + 18, thY + 66);
    ctx.fillStyle = '#cbd5e1';
    ctx.font = '500 14px "Inter", system-ui, sans-serif';
    drawWrapped(
      ctx,
      'Buying Isak + Captaining Salah neutralizes #1 Top Gunners FC and opens a +11.4 xPts swing via Palmer differential.',
      mainX + 18,
      thY + 100,
      mainW - 36,
      24,
      'left'
    );
  }

  // === CHAPTER 8B: GEMINI FPL COPILOT LIVE CHAT ===
  else if (chapter.id === 8 && isCopilotSubscene) {
    const subP = clamp01((localP - 0.48) / 0.52);

    ctx.fillStyle = '#0D1526';
    rr(ctx, mainX, contentY, mainW, contentH - 8, 16);
    ctx.fill();
    ctx.strokeStyle = 'rgba(52, 211, 153, 0.45)';
    ctx.lineWidth = 1.4;
    ctx.stroke();

    ctx.textAlign = 'left';
    ctx.fillStyle = '#34d399';
    ctx.font = '800 12px "JetBrains Mono", monospace';
    ctx.fillText('FPL COPILOT · CONTEXT-AWARE AI ASSISTANT', mainX + 20, contentY + 30);
    ctx.fillStyle = '#ffffff';
    ctx.font = '800 20px "Space Grotesk", system-ui, sans-serif';
    ctx.fillText(`Connected to ${cleanTeam} · Live GW 30 Fixtures & Squad Loaded`, mainX + 20, contentY + 58);

    // User Message Bubble
    const uY = contentY + 86;
    ctx.fillStyle = 'rgba(56, 189, 248, 0.16)';
    rr(ctx, mainX + mainW * 0.22, uY, mainW * 0.78 - 20, 74, 14);
    ctx.fill();
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.45)';
    ctx.stroke();
    ctx.fillStyle = '#bae6fd';
    ctx.font = '700 11px "JetBrains Mono", monospace';
    ctx.fillText('YOU', mainX + mainW * 0.22 + 16, uY + 24);
    ctx.fillStyle = '#ffffff';
    ctx.font = '600 15px "Inter", system-ui, sans-serif';
    ctx.fillText('Should I take a -4 hit for Isak & captain Salah this GW?', mainX + mainW * 0.22 + 16, uY + 50);

    // AI Streaming Response Bubble
    const aY = uY + 96;
    ctx.fillStyle = '#060A13';
    rr(ctx, mainX + 20, aY, mainW - 40, isVertical ? 360 : 250, 14);
    ctx.fill();
    ctx.strokeStyle = '#34d399';
    ctx.lineWidth = 1.4;
    ctx.stroke();

    ctx.fillStyle = '#34d399';
    ctx.font = '800 12px "JetBrains Mono", monospace';
    ctx.fillText('FPL ORACLE COPILOT · LIVE VERDICT', mainX + 38, aY + 28);

    const fullReply =
      'YES — Take the -4 hit for Watkins → Isak. Isak rises tonight (98.4%), faces IPS(H) + DGW32, and pays back +10.6 net xPts over 5 GWs. Captain Salah (8.2 xPts) to shield against 142% Mini-League EO while keeping Palmer as your differential sword.';
    const shownReply = fullReply.slice(0, Math.max(24, Math.floor(fullReply.length * easeOutCubic(subP * 1.25))));
    ctx.fillStyle = '#e2e8f0';
    ctx.font = `500 ${isVertical ? 18 : 16}px "Inter", system-ui, sans-serif`;
    drawWrapped(ctx, shownReply, mainX + 38, aY + 64, mainW - 76, isVertical ? 30 : 28, 'left');
  }

  ctx.restore();

  // ---------------------------------------------------------------------------
  // 5. ANIMATED CURSOR (DESKTOP) OR TAP RING (MOBILE) ON REAL NAVIGATION
  // ---------------------------------------------------------------------------
  if (chapter.id < 9 && navTargets.length > 0) {
    const tgt = navTargets[Math.min(activeNavIdx, navTargets.length - 1)];
    if (!isVertical) {
      // Smooth glide from nav item into workspace
      const moveP = easeInOutQuad(clamp01((localT - 0.5) / 0.8));
      const clickP = clamp01((localT - 0.15) / 0.45);
      const cxPos = tgt.x + (mainX + mainW * 0.56 - tgt.x) * moveP;
      const cyPos = tgt.y + (contentY + contentH * 0.34 - tgt.y) * moveP;
      drawPointerCursor(ctx, cxPos, cyPos, clickP, palette.primary);
    } else {
      const tapP = clamp01(localT / 0.65);
      drawTapRing(ctx, tgt.x, tgt.y, tapP, palette.primary);
    }
  }

  // ---------------------------------------------------------------------------
  // 6. CHAPTER 9 OVERLAY: 4-GW FREE TRIAL END-CARD OVER THE REAL DASHBOARD
  // ---------------------------------------------------------------------------
  if (chapter.id === 9) {
    const ovP = easeOutCubic(localT / 0.5);
    ctx.save();
    ctx.fillStyle = `rgba(4, 7, 15, ${0.84 * ovP})`;
    ctx.fillRect(0, 0, w, h);

    const cardW = isVertical ? w - 64 : 680;
    const cardH = isVertical ? 540 : 410;
    const cardX = (w - cardW) / 2;
    const cardY = (h - cardH) / 2 + (1 - ovP) * 24;

    ctx.fillStyle = '#0B1222';
    rr(ctx, cardX, cardY, cardW, cardH, 24);
    ctx.fill();
    ctx.strokeStyle = palette.primary;
    ctx.lineWidth = 2.5;
    ctx.stroke();

    if (crest) {
      const cs = 84;
      rr(ctx, w / 2 - cs / 2, cardY + 34, cs, cs, 20);
      ctx.save();
      ctx.clip();
      ctx.drawImage(crest, w / 2 - cs / 2, cardY + 34, cs, cs);
      ctx.restore();
      ctx.strokeStyle = palette.primary;
      ctx.lineWidth = 2;
      rr(ctx, w / 2 - cs / 2, cardY + 34, cs, cs, 20);
      ctx.stroke();
    }

    ctx.textAlign = 'center';
    ctx.fillStyle = palette.primary;
    ctx.font = '800 13px "JetBrains Mono", monospace';
    ctx.fillText('FPL ORACLE · REAL-TIME FPL COMMAND CENTER', w / 2, cardY + 148);

    ctx.fillStyle = '#ffffff';
    ctx.font = `900 ${isVertical ? 38 : 40}px "Space Grotesk", system-ui, sans-serif`;
    drawWrapped(ctx, ctaTitle.toUpperCase(), w / 2, cardY + 196, cardW - 60, 46, 'center');

    ctx.fillStyle = '#cbd5e1';
    ctx.font = `500 ${isVertical ? 18 : 17}px "Inter", system-ui, sans-serif`;
    ctx.fillText(ctaSub, w / 2, cardY + (isVertical ? 298 : 264));

    const btnW = cardW - 96;
    const btnH = 66;
    const btnY = cardY + cardH - 134;
    const pulse = 1 + 0.025 * Math.sin(localT * 6);
    ctx.save();
    ctx.translate(w / 2, btnY + btnH / 2);
    ctx.scale(pulse, pulse);
    const bGrad = ctx.createLinearGradient(-btnW / 2, 0, btnW / 2, 0);
    bGrad.addColorStop(0, palette.primary);
    bGrad.addColorStop(1, palette.secondary);
    ctx.fillStyle = bGrad;
    rr(ctx, -btnW / 2, -btnH / 2, btnW, btnH, 16);
    ctx.fill();
    ctx.fillStyle = '#020617';
    ctx.font = '900 22px "Space Grotesk", system-ui, sans-serif';
    ctx.fillText(brandUrl.toUpperCase(), 0, 8);
    ctx.restore();

    ctx.fillStyle = '#94a3b8';
    ctx.font = '700 13px "JetBrains Mono", monospace';
    ctx.fillText('OFFICIAL FPL DATA · ZERO PASSWORD · INSTALLABLE WEB APP', w / 2, cardY + cardH - 34);
    ctx.restore();
  }

  // ---------------------------------------------------------------------------
  // 7. CLEAN BOTTOM BROADCAST STORY BAR + 60s TIMELINE PROGRESS
  // ---------------------------------------------------------------------------
  if (chapter.id < 9) {
    const stripY = isVertical ? h - 138 : h - 50;
    const stripX = isVertical ? 24 : mainX;
    const stripW = isVertical ? w - 48 : mainW;
    ctx.fillStyle = 'rgba(8, 13, 25, 0.94)';
    rr(ctx, stripX, stripY, stripW, 40, 10);
    ctx.fill();
    ctx.strokeStyle = 'rgba(52, 211, 153, 0.38)';
    ctx.lineWidth = 1.2;
    ctx.stroke();

    ctx.textAlign = 'left';
    ctx.fillStyle = palette.primary;
    ctx.font = '800 12px "JetBrains Mono", monospace';
    ctx.fillText(`0${chapter.id}/09 · ${chapter.short.toUpperCase()}`, stripX + 14, stripY + 25);

    ctx.fillStyle = '#e2e8f0';
    ctx.font = `600 ${isVertical ? 13 : 13.5}px "Inter", system-ui, sans-serif`;
    ctx.fillText(chapter.callout, stripX + (isVertical ? 148 : 172), stripY + 25);
  }

  // Crisp 4px progress bar along the bottom edge
  ctx.fillStyle = 'rgba(30, 41, 59, 0.9)';
  ctx.fillRect(0, h - 4, w, 4);
  const pGrad = ctx.createLinearGradient(0, 0, w, 0);
  pGrad.addColorStop(0, palette.primary);
  pGrad.addColorStop(1, palette.secondary);
  ctx.fillStyle = pGrad;
  ctx.fillRect(0, h - 4, w * frac, 4);
}

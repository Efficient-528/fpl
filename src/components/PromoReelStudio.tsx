import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  Clapperboard,
  Copy,
  Download,
  Film,
  HelpCircle,
  Monitor,
  Pause,
  Play,
  RotateCcw,
  Sparkles,
  Volume2,
  VolumeX,
} from 'lucide-react';
import oracleCrestImg from '../assets/images/oracle_tactical_crest_1797342950111.jpg';
import stadiumBannerImg from '../assets/images/stadium_analytics_banner_1797342946274.jpg';
import {
  DASHBOARD_TOUR_CHAPTERS,
  renderRealDashboardTourFrame,
} from '../utils/dashboardVideoRenderer.ts';

type VideoMode = 'dashboard_tour' | 'fpl_id_tutorial' | 'full_tour';
type AspectMode = '9:16' | '16:9';
type AccentTheme = 'emerald' | 'sky' | 'gold';
type DurationOption = 30 | 35 | 45 | 60;

interface ReelPreset {
  id: string;
  label: string;
  hookTop: string;
  hookMain: string;
  ctaTitle: string;
  ctaSub: string;
  caption: string;
}

const FULL_TOUR_PRESETS: ReelPreset[] = [
  {
    id: 'full_tour',
    label: 'Full All-Features Tour',
    hookTop: 'FPL ORACLE · OFFICIAL DATA',
    hookMain: 'EVERY FPL TOOL YOU NEED IN ONE APP',
    ctaTitle: 'START 4 GAMEWEEKS FREE',
    ctaSub: 'No card needed · Auto-cancels after 4 GWs',
    caption:
      'Stop using 5 different sites before FPL deadline! Watch everything inside FPL Oracle: Full-11 Pitch xPts, Pre-Deadline Audit, AI 5-GW Transfer Solver, -4 Hit Payback, Captain Shield vs Sword, Price Rise Radar, Wildcard & Chip Matrix, Mini-League Rival Spy, Live BPS & AI Copilot. Try 4 Gameweeks FREE — no card needed!',
  },
  {
    id: 'mini_league',
    label: 'Win Your Mini-League',
    hookTop: 'RANK CLIMBING PLAYBOOK',
    hookMain: 'HOW TOP MANAGERS WIN THEIR MINI-LEAGUE',
    ctaTitle: 'CLAIM YOUR 4-GW FREE TRIAL',
    ctaSub: 'Enter your FPL ID · Zero password required',
    caption:
      'Want to overtake #1 in your FPL mini-league? FPL Oracle tracks Rival Effective Ownership, Shield vs Sword captaincy, 5-GW transfer gains, overnight price rises & live BPS bonus points before full-time. Start your 4-GW Free Trial today!',
  },
  {
    id: 'deadline_saver',
    label: 'Deadline Day Edge',
    hookTop: 'DEADLINE DAY COMMAND CENTER',
    hookMain: 'NEVER MISS AN FPL DEADLINE MOVE AGAIN',
    ctaTitle: 'ANALYZE YOUR SQUAD FREE',
    ctaSub: '4-GW Free Trial active for all new managers',
    caption:
      'From 1-click Pre-Deadline Injury Audits and Optimal Bench Ordering to -4 Hit Payback curves, Wildcard drafts, and Gemini FPL Copilot — FPL Oracle gives you the full edge every Gameweek. First 4 Gameweeks Pro are FREE!',
  },
];

const TUTORIAL_CAPTION =
  'New to FPL Oracle? Here is how to find your official FPL ID in 30 seconds (no FPL password needed!): 1) Open fantasy.premierleague.com in Chrome or Safari & sign in. 2) Tap the "Points" tab. 3) Look at the address bar — the number right after /entry/ is your FPL ID (or just paste the whole link!). Paste it into FPL Oracle & start your 4-GW Free Trial!';

const DASHBOARD_TOUR_CAPTION =
  'Take a 60-second live tour inside the real FPL Oracle dashboard! Watch every screen in action: My Squad Full-11 Pitch & Optimal Bench, Pre-Deadline Injury Audit, Live Matchday BPS Bonus Tracker, 5-GW AI Transfer Solver, Captain Shield vs Sword, -4 Hit Payback Curve, Overnight Price Rise Radar, Mini-League Rival Spy & Gemini FPL Copilot. Try 4 Gameweeks FREE — no card needed!';

const THEME_PALETTES: Record<
  AccentTheme,
  { name: string; primary: string; secondary: string; glow: string }
> = {
  emerald: {
    name: 'Emerald Pitch',
    primary: '#34d399',
    secondary: '#38bdf8',
    glow: 'rgba(16, 185, 129, 0.30)',
  },
  sky: {
    name: 'Broadcast Sky',
    primary: '#38bdf8',
    secondary: '#818cf8',
    glow: 'rgba(56, 189, 248, 0.30)',
  },
  gold: {
    name: 'Trophy Gold',
    primary: '#fbbf24',
    secondary: '#34d399',
    glow: 'rgba(251, 191, 36, 0.28)',
  },
};

const TOUR_CHAPTERS = [
  { id: 1, short: 'Hook', startFrac: 0.0, endFrac: 0.1 },
  { id: 2, short: 'Full-11 Pitch', startFrac: 0.1, endFrac: 0.22 },
  { id: 3, short: 'Deadline Audit', startFrac: 0.22, endFrac: 0.33 },
  { id: 4, short: 'AI Transfers', startFrac: 0.33, endFrac: 0.45 },
  { id: 5, short: 'Captaincy', startFrac: 0.45, endFrac: 0.56 },
  { id: 6, short: 'Price Radar', startFrac: 0.56, endFrac: 0.66 },
  { id: 7, short: 'Chips & WC', startFrac: 0.66, endFrac: 0.77 },
  { id: 8, short: 'Rivals & AI', startFrac: 0.77, endFrac: 0.89 },
  { id: 9, short: '4-GW Free CTA', startFrac: 0.89, endFrac: 1.0 },
] as const;

const TUTORIAL_CHAPTERS = [
  { id: 1, short: 'Intro', startFrac: 0.0, endFrac: 0.14 },
  { id: 2, short: '1. Open FPL Site', startFrac: 0.14, endFrac: 0.33 },
  { id: 3, short: '2. Tap Points', startFrac: 0.33, endFrac: 0.52 },
  { id: 4, short: '3. Copy /entry/ ID', startFrac: 0.52, endFrac: 0.72 },
  { id: 5, short: '4. Paste & Sync', startFrac: 0.72, endFrac: 0.88 },
  { id: 6, short: 'Start Free Trial', startFrac: 0.88, endFrac: 1.0 },
] as const;

function clamp01(v: number): number {
  return Math.max(0, Math.min(1, v));
}

function easeOutCubic(t: number): number {
  const x = clamp01(t);
  return 1 - Math.pow(1 - x, 3);
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

function drawWrappedText(
  ctx: CanvasRenderingContext2D,
  text: string,
  centerX: number,
  startY: number,
  maxWidth: number,
  lineHeight: number
): number {
  const words = text.trim().split(/\s+/);
  const lines: string[] = [];
  let current = '';
  for (const word of words) {
    const test = current ? `${current} ${word}` : word;
    if (ctx.measureText(test).width > maxWidth && current) {
      lines.push(current);
      current = word;
    } else {
      current = test;
    }
  }
  if (current) lines.push(current);
  lines.forEach((line, idx) => {
    ctx.fillText(line, centerX, startY + idx * lineHeight);
  });
  return startY + lines.length * lineHeight;
}

function drawTapRing(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  localT: number,
  color: string
) {
  const pulse = (localT * 1.1) % 1;
  ctx.save();
  ctx.beginPath();
  ctx.arc(x, y, 14 + pulse * 30, 0, Math.PI * 2);
  ctx.strokeStyle = color;
  ctx.globalAlpha = (1 - pulse) * 0.85;
  ctx.lineWidth = 3;
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(x, y, 10, 0, Math.PI * 2);
  ctx.fillStyle = color;
  ctx.globalAlpha = 0.92;
  ctx.fill();
  ctx.strokeStyle = '#020617';
  ctx.lineWidth = 2.5;
  ctx.stroke();
  ctx.restore();
}

function pickBestMimeType(): { mimeType: string; ext: 'mp4' | 'webm' } {
  if (typeof MediaRecorder === 'undefined') {
    return { mimeType: '', ext: 'webm' };
  }
  const candidates: Array<{ mimeType: string; ext: 'mp4' | 'webm' }> = [
    { mimeType: 'video/mp4;codecs=avc1.42E01E,mp4a.40.2', ext: 'mp4' },
    { mimeType: 'video/mp4', ext: 'mp4' },
    { mimeType: 'video/webm;codecs=vp9,opus', ext: 'webm' },
    { mimeType: 'video/webm;codecs=vp8,opus', ext: 'webm' },
    { mimeType: 'video/webm', ext: 'webm' },
  ];
  for (const c of candidates) {
    if (MediaRecorder.isTypeSupported(c.mimeType)) {
      return c;
    }
  }
  return { mimeType: '', ext: 'webm' };
}

function scheduleBroadcastAudio(
  ctx: AudioContext,
  dest: AudioNode,
  durationSec: number,
  chapterFracs: number[]
): void {
  const now = ctx.currentTime + 0.05;
  const bpm = 112;
  const beatDur = 60 / bpm;
  const totalBeats = Math.floor(durationSec / beatDur);

  for (let i = 0; i < totalBeats; i += 1) {
    const t = now + i * beatDur;
    const kickOsc = ctx.createOscillator();
    const kickGain = ctx.createGain();
    kickOsc.type = 'sine';
    kickOsc.frequency.setValueAtTime(120, t);
    kickOsc.frequency.exponentialRampToValueAtTime(42, t + 0.14);
    kickGain.gain.setValueAtTime(0.18, t);
    kickGain.gain.exponentialRampToValueAtTime(0.001, t + 0.18);
    kickOsc.connect(kickGain);
    kickGain.connect(dest);
    kickOsc.start(t);
    kickOsc.stop(t + 0.2);

    if (i % 2 === 1) {
      const progression = [220, 261.63, 293.66, 329.63, 293.66, 261.63];
      const freq = progression[Math.floor(i / 4) % progression.length];
      const padOsc = ctx.createOscillator();
      const padGain = ctx.createGain();
      padOsc.type = 'triangle';
      padOsc.frequency.setValueAtTime(freq, t);
      padGain.gain.setValueAtTime(0.001, t);
      padGain.gain.linearRampToValueAtTime(0.045, t + 0.04);
      padGain.gain.exponentialRampToValueAtTime(0.001, t + 0.28);
      padOsc.connect(padGain);
      padGain.connect(dest);
      padOsc.start(t);
      padOsc.stop(t + 0.3);
    }
  }

  chapterFracs.forEach((f) => {
    const t = now + f * durationSec - 0.14;
    if (t < now) return;
    const riser = ctx.createOscillator();
    const rGain = ctx.createGain();
    riser.type = 'sine';
    riser.frequency.setValueAtTime(200, t);
    riser.frequency.exponentialRampToValueAtTime(600, t + 0.2);
    rGain.gain.setValueAtTime(0.001, t);
    rGain.gain.linearRampToValueAtTime(0.07, t + 0.12);
    rGain.gain.exponentialRampToValueAtTime(0.001, t + 0.24);
    riser.connect(rGain);
    rGain.connect(dest);
    riser.start(t);
    riser.stop(t + 0.26);
  });
}

export const PromoReelStudio: React.FC = () => {
  const [videoMode, setVideoMode] = useState<VideoMode>('dashboard_tour');
  const [aspect, setAspect] = useState<AspectMode>('16:9');
  const [durationSec, setDurationSec] = useState<DurationOption>(60);
  const [theme, setTheme] = useState<AccentTheme>('emerald');
  const [presetId, setPresetId] = useState<string>(FULL_TOUR_PRESETS[0].id);
  const [includeAudio, setIncludeAudio] = useState<boolean>(true);

  const [hookTop, setHookTop] = useState(FULL_TOUR_PRESETS[0].hookTop);
  const [hookMain, setHookMain] = useState(FULL_TOUR_PRESETS[0].hookMain);
  const [ctaTitle, setCtaTitle] = useState(FULL_TOUR_PRESETS[0].ctaTitle);
  const [ctaSub, setCtaSub] = useState(FULL_TOUR_PRESETS[0].ctaSub);
  const [demoTeamName, setDemoTeamName] = useState('Oracle XI');
  const [sampleFplId, setSampleFplId] = useState('4829103');
  const [brandUrl, setBrandUrl] = useState(() => {
    try {
      return window.location.host || 'fploracle.com';
    } catch {
      return 'fploracle.com';
    }
  });

  const [isPlaying, setIsPlaying] = useState(true);
  const [currentSec, setCurrentSec] = useState(0);
  const [isRecording, setIsRecording] = useState(false);
  const [recordProgress, setRecordProgress] = useState(0);
  const [recordedUrl, setRecordedUrl] = useState<string | null>(null);
  const [recordedExt, setRecordedExt] = useState<'mp4' | 'webm'>('webm');
  const [recordError, setRecordError] = useState<string | null>(null);
  const [copiedCaption, setCopiedCaption] = useState(false);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const crestImgRef = useRef<HTMLImageElement | null>(null);
  const stadiumImgRef = useRef<HTMLImageElement | null>(null);
  const playTimeRef = useRef<number>(0);
  const lastFrameTsRef = useRef<number | null>(null);

  const activePreset = useMemo(
    () => FULL_TOUR_PRESETS.find((p) => p.id === presetId) ?? FULL_TOUR_PRESETS[0],
    [presetId]
  );
  const palette = THEME_PALETTES[theme];
  const chapters =
    videoMode === 'dashboard_tour'
      ? DASHBOARD_TOUR_CHAPTERS
      : videoMode === 'fpl_id_tutorial'
      ? TUTORIAL_CHAPTERS
      : TOUR_CHAPTERS;

  const canvasDims = useMemo(
    () => (aspect === '9:16' ? { width: 720, height: 1280 } : { width: 1280, height: 720 }),
    [aspect]
  );

  const activeSceneIdx = useMemo(() => {
    const frac = clamp01(currentSec / durationSec);
    const found = chapters.findIndex((c) => frac >= c.startFrac && frac < c.endFrac);
    return found === -1 ? chapters.length - 1 : found;
  }, [chapters, currentSec, durationSec]);

  useEffect(() => {
    const crest = new Image();
    crest.crossOrigin = 'anonymous';
    crest.src = oracleCrestImg;
    crest.onload = () => {
      crestImgRef.current = crest;
    };

    const stadium = new Image();
    stadium.crossOrigin = 'anonymous';
    stadium.src = stadiumBannerImg;
    stadium.onload = () => {
      stadiumImgRef.current = stadium;
    };
  }, []);

  useEffect(() => {
    return () => {
      if (recordedUrl) {
        URL.revokeObjectURL(recordedUrl);
      }
    };
  }, [recordedUrl]);

  const handleSwitchMode = (mode: VideoMode) => {
    setVideoMode(mode);
    if (mode === 'dashboard_tour') {
      setDurationSec(60);
      setAspect('16:9');
    } else if (mode === 'fpl_id_tutorial') {
      setDurationSec(30);
      setAspect('9:16');
    } else {
      setDurationSec(45);
    }
    playTimeRef.current = 0;
    setCurrentSec(0);
    setIsPlaying(true);
  };

  const applyPreset = (preset: ReelPreset) => {
    setPresetId(preset.id);
    setHookTop(preset.hookTop);
    setHookMain(preset.hookMain);
    setCtaTitle(preset.ctaTitle);
    setCtaSub(preset.ctaSub);
    playTimeRef.current = 0;
    setCurrentSec(0);
  };

  const renderFrame = useCallback(
    (ctx: CanvasRenderingContext2D, w: number, h: number, t: number, totalDur: number) => {
      if (videoMode === 'dashboard_tour') {
        renderRealDashboardTourFrame({
          ctx,
          w,
          h,
          t,
          totalDur,
          palette,
          crest: crestImgRef.current,
          teamName: demoTeamName,
          sampleFplId,
          ctaTitle,
          ctaSub,
          brandUrl,
        });
        return;
      }

      const isVertical = h > w;
      const cx = w / 2;
      const pad = isVertical ? 48 : 72;
      const frac = clamp01(t / totalDur);
      const list = videoMode === 'fpl_id_tutorial' ? TUTORIAL_CHAPTERS : TOUR_CHAPTERS;

      const foundIdx = list.findIndex((c) => frac >= c.startFrac && frac < c.endFrac);
      const chapter = foundIdx === -1 ? list[list.length - 1] : list[foundIdx];
      const sceneDur = (chapter.endFrac - chapter.startFrac) * totalDur;
      const localT = Math.max(0, t - chapter.startFrac * totalDur);
      const enterP = easeOutCubic(localT / 0.6);
      const isLastScene = chapter.id === list[list.length - 1].id;
      const fadeOut = isLastScene
        ? 1
        : localT > sceneDur - 0.35
        ? clamp01((sceneDur - localT) / 0.35)
        : 1;

      // 1. Deep Obsidian Canvas + Stadium Floodlights
      ctx.fillStyle = '#060a13';
      ctx.fillRect(0, 0, w, h);

      const stImg = stadiumImgRef.current;
      if (stImg) {
        ctx.save();
        ctx.globalAlpha = 0.18;
        const zoom = 1.04 + 0.05 * Math.sin(frac * Math.PI);
        const scale = Math.max(w / stImg.width, h / stImg.height) * zoom;
        const dw = stImg.width * scale;
        const dh = stImg.height * scale;
        ctx.drawImage(stImg, (w - dw) / 2, (h - dh) / 2, dw, dh);
        ctx.restore();
      }

      const bgGrad = ctx.createLinearGradient(0, 0, 0, h);
      bgGrad.addColorStop(0, 'rgba(6, 10, 19, 0.76)');
      bgGrad.addColorStop(0.5, 'rgba(6, 10, 19, 0.86)');
      bgGrad.addColorStop(1, 'rgba(6, 10, 19, 0.96)');
      ctx.fillStyle = bgGrad;
      ctx.fillRect(0, 0, w, h);

      const orbX = cx + Math.sin(t * 0.75) * (w * 0.22);
      const orbY = h * 0.22 + Math.cos(t * 0.55) * 40;
      const radGrad = ctx.createRadialGradient(orbX, orbY, 20, orbX, orbY, w * 0.68);
      radGrad.addColorStop(0, palette.glow);
      radGrad.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = radGrad;
      ctx.fillRect(0, 0, w, h);

      // Subtle tactical grid
      ctx.save();
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.05)';
      ctx.lineWidth = 1;
      const gridStep = isVertical ? 60 : 64;
      for (let gx = 0; gx < w; gx += gridStep) {
        ctx.beginPath();
        ctx.moveTo(gx, 0);
        ctx.lineTo(gx, h);
        ctx.stroke();
      }
      for (let gy = 0; gy < h; gy += gridStep) {
        ctx.beginPath();
        ctx.moveTo(0, gy);
        ctx.lineTo(w, gy);
        ctx.stroke();
      }
      ctx.restore();

      // Persistent Top Brand Bar
      const topBarY = isVertical ? 46 : 30;
      ctx.save();
      ctx.textAlign = 'left';
      const crest = crestImgRef.current;
      if (crest) {
        drawRoundedRect(ctx, pad, topBarY, 44, 44, 10);
        ctx.save();
        ctx.clip();
        ctx.drawImage(crest, pad, topBarY, 44, 44);
        ctx.restore();
        ctx.strokeStyle = palette.primary;
        ctx.lineWidth = 1.5;
        drawRoundedRect(ctx, pad, topBarY, 44, 44, 10);
        ctx.stroke();
      }
      ctx.fillStyle = '#ffffff';
      ctx.font = '800 22px "Space Grotesk", system-ui, sans-serif';
      ctx.fillText('FPL ORACLE', pad + 56, topBarY + 20);
      ctx.fillStyle = palette.primary;
      ctx.font = '600 12px "JetBrains Mono", monospace';
      ctx.fillText(
        videoMode === 'fpl_id_tutorial'
          ? 'NEW USER QUICK-START GUIDE'
          : 'ALL-IN-ONE FPL ANALYTICS SUITE',
        pad + 56,
        topBarY + 39
      );

      ctx.textAlign = 'right';
      ctx.fillStyle = 'rgba(226, 232, 240, 0.78)';
      ctx.font = '700 14px "JetBrains Mono", monospace';
      ctx.fillText(
        `0${chapter.id} / 0${list.length} · ${chapter.short.toUpperCase()}`,
        w - pad,
        topBarY + 27
      );
      ctx.restore();

      const drawSceneHeader = (eyebrow: string, title: string, subtitle: string) => {
        const titleY = isVertical ? 162 : 110;
        ctx.textAlign = 'center';
        ctx.fillStyle = palette.primary;
        ctx.font = '700 14px "JetBrains Mono", monospace';
        ctx.fillText(eyebrow, cx, titleY);

        ctx.fillStyle = '#ffffff';
        ctx.font = `800 ${isVertical ? 36 : 34}px "Space Grotesk", system-ui, sans-serif`;
        ctx.fillText(title, cx, titleY + 44);

        ctx.fillStyle = '#94a3b8';
        ctx.font = `500 ${isVertical ? 19 : 17}px "Inter", system-ui, sans-serif`;
        ctx.fillText(subtitle, cx, titleY + 76);
        return titleY + (isVertical ? 108 : 94);
      };

      const cleanId = sampleFplId.replace(/[^\d]/g, '') || '4829103';

      ctx.save();
      ctx.globalAlpha = fadeOut;

      // ======================================================================
      // MODE A: HOW TO FIND YOUR FPL ID STEP-BY-STEP TUTORIAL (6 SCENES)
      // ======================================================================
      if (videoMode === 'fpl_id_tutorial') {
        const mockW = isVertical ? w - pad * 2 : 860;
        const mockX = cx - mockW / 2;

        // Helper to draw a crisp mobile/desktop browser window frame
        const drawBrowserShell = (
          topY: number,
          boxH: number,
          urlPrefix: string,
          urlHighlight: string,
          urlSuffix: string
        ) => {
          ctx.fillStyle = '#0f172a';
          drawRoundedRect(ctx, mockX, topY, mockW, boxH, 22);
          ctx.fill();
          ctx.strokeStyle = 'rgba(148, 163, 184, 0.32)';
          ctx.lineWidth = 2;
          ctx.stroke();

          // Browser top chrome + URL pill
          const barH = 62;
          ctx.fillStyle = '#1e293b';
          drawRoundedRect(ctx, mockX + 2, topY + 2, mockW - 4, barH, 20);
          ctx.fill();

          // Traffic dots
          ['#fb7185', '#fbbf24', '#34d399'].forEach((col, i) => {
            ctx.beginPath();
            ctx.arc(mockX + 24 + i * 16, topY + 32, 5, 0, Math.PI * 2);
            ctx.fillStyle = col;
            ctx.fill();
          });

          // Address bar pill
          const addrX = mockX + 82;
          const addrW = mockW - 104;
          ctx.fillStyle = '#020617';
          drawRoundedRect(ctx, addrX, topY + 13, addrW, 38, 10);
          ctx.fill();
          ctx.strokeStyle = urlHighlight ? palette.primary : 'rgba(148, 163, 184, 0.25)';
          ctx.lineWidth = urlHighlight ? 2 : 1;
          ctx.stroke();

          ctx.textAlign = 'left';
          ctx.font = `700 ${isVertical ? 14 : 16}px "JetBrains Mono", monospace`;
          let curX = addrX + 14;
          ctx.fillStyle = '#94a3b8';
          ctx.fillText(urlPrefix, curX, topY + 37);
          curX += ctx.measureText(urlPrefix).width;

          if (urlHighlight) {
            const hlW = ctx.measureText(urlHighlight).width;
            ctx.fillStyle = 'rgba(16, 185, 129, 0.28)';
            drawRoundedRect(ctx, curX - 4, topY + 19, hlW + 8, 26, 6);
            ctx.fill();
            ctx.fillStyle = '#34d399';
            ctx.fillText(urlHighlight, curX, topY + 37);
            curX += hlW;
          }

          if (urlSuffix) {
            ctx.fillStyle = '#94a3b8';
            ctx.fillText(urlSuffix, curX, topY + 37);
          }

          return topY + barH + 14;
        };

        // TUTORIAL SCENE 1: INTRO
        if (chapter.id === 1) {
          const ringY = isVertical ? h * 0.34 : h * 0.36;
          for (let r = 0; r < 3; r += 1) {
            const pulse = (localT * 0.65 + r * 0.33) % 1;
            ctx.beginPath();
            ctx.arc(cx, ringY, 64 + pulse * (isVertical ? 180 : 140), 0, Math.PI * 2);
            ctx.strokeStyle = palette.primary;
            ctx.globalAlpha = fadeOut * (1 - pulse) * 0.32;
            ctx.lineWidth = 2;
            ctx.stroke();
          }
          ctx.globalAlpha = fadeOut;

          if (crest) {
            const size = (isVertical ? 132 : 104) * (0.86 + 0.14 * enterP);
            drawRoundedRect(ctx, cx - size / 2, ringY - size / 2, size, size, 26);
            ctx.save();
            ctx.clip();
            ctx.drawImage(crest, cx - size / 2, ringY - size / 2, size, size);
            ctx.restore();
            ctx.strokeStyle = palette.primary;
            ctx.lineWidth = 3;
            drawRoundedRect(ctx, cx - size / 2, ringY - size / 2, size, size, 26);
            ctx.stroke();
          }

          ctx.textAlign = 'center';
          ctx.fillStyle = palette.primary;
          ctx.font = `700 ${isVertical ? 17 : 15}px "JetBrains Mono", monospace`;
          ctx.fillText('30-SECOND BEGINNER GUIDE', cx, ringY + (isVertical ? 124 : 92));

          ctx.fillStyle = '#ffffff';
          ctx.font = `900 ${isVertical ? 48 : 46}px "Space Grotesk", system-ui, sans-serif`;
          drawWrappedText(
            ctx,
            'HOW TO FIND YOUR FPL ID ON THE OFFICIAL SITE',
            cx,
            ringY + (isVertical ? 186 : 144) + (1 - enterP) * 20,
            w - pad * 2,
            isVertical ? 58 : 54
          );

          const badgeY = h - (isVertical ? 230 : 112);
          ctx.fillStyle = 'rgba(16, 185, 129, 0.16)';
          drawRoundedRect(ctx, cx - 260, badgeY, 520, 54, 14);
          ctx.fill();
          ctx.strokeStyle = 'rgba(52, 211, 153, 0.45)';
          ctx.lineWidth = 1.5;
          ctx.stroke();
          ctx.fillStyle = '#6ee7b7';
          ctx.font = '700 16px "JetBrains Mono", monospace';
          ctx.fillText('100% SAFE · ZERO FPL PASSWORD NEEDED', cx, badgeY + 33);
        }

        // TUTORIAL SCENE 2: STEP 1 — OPEN FANTASY.PREMIERLEAGUE.COM & SIGN IN
        else if (chapter.id === 2) {
          const bodyY = drawSceneHeader(
            'STEP 1 OF 4 · USE CHROME OR SAFARI',
            'OPEN FANTASY.PREMIERLEAGUE.COM',
            'Use your phone browser (not the FPL app) & sign in'
          );

          const boxH = isVertical ? 600 : 385;
          const typed = 'fantasy.premierleague.com';
          const shownChars = Math.max(8, Math.min(typed.length, Math.floor(localT * 16)));
          const innerY = drawBrowserShell(bodyY, boxH, typed.slice(0, shownChars), '', '');

          // Official PL Purple Header inside browser
          ctx.fillStyle = '#37003c';
          drawRoundedRect(ctx, mockX + 18, innerY, mockW - 36, isVertical ? 110 : 82, 14);
          ctx.fill();

          ctx.textAlign = 'left';
          ctx.fillStyle = '#00ff87';
          ctx.font = '800 13px "JetBrains Mono", monospace';
          ctx.fillText('PREMIER LEAGUE · OFFICIAL SITE', mockX + 40, innerY + 34);
          ctx.fillStyle = '#ffffff';
          ctx.font = `900 ${isVertical ? 30 : 26}px "Space Grotesk", system-ui, sans-serif`;
          ctx.fillText('Fantasy Premier League', mockX + 40, innerY + (isVertical ? 76 : 64));

          // Mock Sign-in Card
          const cardY = innerY + (isVertical ? 140 : 102);
          const cardH = isVertical ? 280 : 185;
          ctx.fillStyle = 'rgba(15, 23, 42, 0.96)';
          drawRoundedRect(ctx, mockX + 36, cardY, mockW - 72, cardH, 16);
          ctx.fill();
          ctx.strokeStyle = 'rgba(148, 163, 184, 0.25)';
          ctx.lineWidth = 1.5;
          ctx.stroke();

          ctx.fillStyle = '#e2e8f0';
          ctx.font = '700 18px "Space Grotesk", system-ui, sans-serif';
          ctx.fillText('Sign in to your FPL account', mockX + 62, cardY + 42);

          // Fake input rows
          ctx.fillStyle = '#1e293b';
          drawRoundedRect(ctx, mockX + 62, cardY + 62, mockW - 124, 42, 10);
          ctx.fill();
          ctx.fillStyle = '#94a3b8';
          ctx.font = '600 14px "JetBrains Mono", monospace';
          ctx.fillText('your-email@gmail.com', mockX + 78, cardY + 88);

          // Sign In Button
          const btnY = cardY + (isVertical ? 176 : 120);
          const btnW = mockW - 124;
          ctx.fillStyle = '#00ff87';
          drawRoundedRect(ctx, mockX + 62, btnY, btnW, 50, 12);
          ctx.fill();
          ctx.textAlign = 'center';
          ctx.fillStyle = '#37003c';
          ctx.font = '900 19px "Space Grotesk", system-ui, sans-serif';
          ctx.fillText('SIGN IN TO FPL', cx, btnY + 32);

          drawTapRing(ctx, cx + 48, btnY + 25, localT, '#38bdf8');

          // Helpful tip bar below browser
          const tipY = bodyY + boxH + (isVertical ? 30 : 18);
          ctx.fillStyle = 'rgba(56, 189, 248, 0.14)';
          drawRoundedRect(ctx, mockX, tipY, mockW, 56, 14);
          ctx.fill();
          ctx.strokeStyle = 'rgba(56, 189, 248, 0.4)';
          ctx.lineWidth = 1.5;
          ctx.stroke();
          ctx.fillStyle = '#bae6fd';
          ctx.font = `700 ${isVertical ? 16 : 15}px "Inter", system-ui, sans-serif`;
          ctx.fillText('Tip: Use Chrome or Safari so you can see the website address bar!', cx, tipY + 34);
        }

        // TUTORIAL SCENE 3: STEP 2 — TAP THE "POINTS" TAB
        else if (chapter.id === 3) {
          const bodyY = drawSceneHeader(
            'STEP 2 OF 4 · NAVIGATE TO POINTS',
            'TAP THE "POINTS" TAB',
            'Once logged in, open your Gameweek Points page'
          );

          const boxH = isVertical ? 600 : 385;
          const innerY = drawBrowserShell(bodyY, boxH, 'fantasy.premierleague.com/my-team', '', '');

          // Official PL Nav Strip
          const navH = isVertical ? 94 : 74;
          ctx.fillStyle = '#37003c';
          drawRoundedRect(ctx, mockX + 18, innerY, mockW - 36, navH, 14);
          ctx.fill();

          const tabs = ['Status', 'Pick Team', 'Transfers', 'Points', 'Leagues'];
          const tabGap = 10;
          const tabW = (mockW - 60 - tabGap * (tabs.length - 1)) / tabs.length;
          let pointsBtnCx = cx;
          const pointsBtnCy = innerY + navH / 2;

          tabs.forEach((label, idx) => {
            const tx = mockX + 30 + idx * (tabW + tabGap);
            const isTarget = label === 'Points';
            if (isTarget) pointsBtnCx = tx + tabW / 2;

            ctx.fillStyle = isTarget ? '#00ff87' : 'rgba(255,255,255,0.1)';
            drawRoundedRect(ctx, tx, innerY + (isVertical ? 22 : 16), tabW, isVertical ? 50 : 42, 10);
            ctx.fill();
            if (isTarget) {
              ctx.strokeStyle = '#ffffff';
              ctx.lineWidth = 2.5;
              ctx.stroke();
            }

            ctx.textAlign = 'center';
            ctx.fillStyle = isTarget ? '#37003c' : '#e2e8f0';
            ctx.font = `800 ${isVertical ? 15 : 16}px "Space Grotesk", system-ui, sans-serif`;
            ctx.fillText(label, tx + tabW / 2, innerY + (isVertical ? 53 : 43));
          });

          drawTapRing(ctx, pointsBtnCx, pointsBtnCy + 4, localT, '#34d399');

          // Big visual callout below nav
          const callY = innerY + navH + (isVertical ? 54 : 30);
          const callH = isVertical ? 260 : 175;
          ctx.fillStyle = 'rgba(16, 185, 129, 0.12)';
          drawRoundedRect(ctx, mockX + 32, callY, mockW - 64, callH, 18);
          ctx.fill();
          ctx.strokeStyle = '#34d399';
          ctx.lineWidth = 2;
          ctx.stroke();

          ctx.textAlign = 'center';
          ctx.fillStyle = '#34d399';
          ctx.font = '800 16px "JetBrains Mono", monospace';
          ctx.fillText('WHY TAP "POINTS"?', cx, callY + 46);
          ctx.fillStyle = '#ffffff';
          ctx.font = `800 ${isVertical ? 28 : 24}px "Space Grotesk", system-ui, sans-serif`;
          drawWrappedText(
            ctx,
            'Opening "Points" puts your personal /entry/ ID right inside the web address bar!',
            cx,
            callY + (isVertical ? 96 : 86),
            mockW - 120,
            isVertical ? 38 : 34
          );

          const tipY = bodyY + boxH + (isVertical ? 30 : 18);
          ctx.fillStyle = 'rgba(15, 23, 42, 0.92)';
          drawRoundedRect(ctx, mockX, tipY, mockW, 56, 14);
          ctx.fill();
          ctx.strokeStyle = 'rgba(148, 163, 184, 0.25)';
          ctx.lineWidth = 1.2;
          ctx.stroke();
          ctx.fillStyle = '#cbd5e1';
          ctx.font = '600 16px "Inter", system-ui, sans-serif';
          ctx.fillText('Note: "Pick Team" does not show your ID — always tap "Points"!', cx, tipY + 34);
        }

        // TUTORIAL SCENE 4: STEP 3 — COPY THE NUMBER AFTER /entry/
        else if (chapter.id === 4) {
          const bodyY = drawSceneHeader(
            'STEP 3 OF 4 · CHECK THE URL BAR',
            'COPY THE NUMBER AFTER /entry/',
            'Look at the top address bar on your Points page'
          );

          const boxH = isVertical ? 600 : 385;
          const innerY = drawBrowserShell(
            bodyY,
            boxH,
            'fantasy.premierleague.com/entry/',
            cleanId,
            '/event/18'
          );

          // Giant Zoomed Magnifier URL Card
          const zoomY = innerY + (isVertical ? 36 : 20);
          const zoomH = isVertical ? 230 : 165;
          ctx.fillStyle = '#020617';
          drawRoundedRect(ctx, mockX + 20, zoomY, mockW - 40, zoomH, 20);
          ctx.fill();
          ctx.strokeStyle = '#34d399';
          ctx.lineWidth = 2.8;
          ctx.stroke();

          ctx.textAlign = 'center';
          ctx.fillStyle = '#94a3b8';
          ctx.font = `600 ${isVertical ? 18 : 18}px "JetBrains Mono", monospace`;
          ctx.fillText('fantasy.premierleague.com/entry/', cx, zoomY + (isVertical ? 56 : 44));

          // Pulsing highlighted ID number
          const pulse = 1 + 0.04 * Math.sin(localT * 6);
          ctx.save();
          ctx.translate(cx, zoomY + (isVertical ? 128 : 98));
          ctx.scale(pulse, pulse);
          ctx.fillStyle = 'rgba(16, 185, 129, 0.22)';
          drawRoundedRect(ctx, -165, -36, 330, 72, 16);
          ctx.fill();
          ctx.strokeStyle = '#34d399';
          ctx.lineWidth = 2.5;
          ctx.stroke();
          ctx.fillStyle = '#34d399';
          ctx.font = `900 ${isVertical ? 48 : 44}px "JetBrains Mono", monospace`;
          ctx.fillText(cleanId, 0, 16);
          ctx.restore();

          ctx.fillStyle = '#94a3b8';
          ctx.font = '600 18px "JetBrains Mono", monospace';
          ctx.fillText('/event/18', cx, zoomY + (isVertical ? 202 : 148));

          // Explanation Card
          const expY = zoomY + zoomH + (isVertical ? 34 : 20);
          ctx.fillStyle = 'rgba(16, 185, 129, 0.14)';
          drawRoundedRect(ctx, mockX + 20, expY, mockW - 40, isVertical ? 170 : 102, 18);
          ctx.fill();
          ctx.strokeStyle = 'rgba(52, 211, 153, 0.45)';
          ctx.lineWidth = 1.5;
          ctx.stroke();

          ctx.fillStyle = '#ffffff';
          ctx.font = `800 ${isVertical ? 26 : 22}px "Space Grotesk", system-ui, sans-serif`;
          ctx.fillText(`THAT NUMBER (${cleanId}) IS YOUR FPL ID!`, cx, expY + (isVertical ? 56 : 40));

          ctx.fillStyle = '#cbd5e1';
          ctx.font = `500 ${isVertical ? 18 : 16}px "Inter", system-ui, sans-serif`;
          drawWrappedText(
            ctx,
            'Shortcut: You can also copy the entire browser link — FPL Oracle extracts your ID automatically!',
            cx,
            expY + (isVertical ? 104 : 72),
            mockW - 100,
            28
          );
        }

        // TUTORIAL SCENE 5: STEP 4 — PASTE INTO FPL ORACLE & SYNC
        else if (chapter.id === 5) {
          const bodyY = drawSceneHeader(
            'STEP 4 OF 4 · SYNC YOUR SQUAD',
            'PASTE INTO FPL ORACLE',
            'Your live 15-man squad, rank & mini-leagues load instantly'
          );

          const cardW = isVertical ? w - pad * 2 : 840;
          const cardX = cx - cardW / 2;

          // Input card
          const inputCardH = isVertical ? 240 : 185;
          ctx.fillStyle = 'rgba(13, 21, 38, 0.96)';
          drawRoundedRect(ctx, cardX, bodyY, cardW, inputCardH, 22);
          ctx.fill();
          ctx.strokeStyle = palette.primary;
          ctx.lineWidth = 2;
          ctx.stroke();

          ctx.textAlign = 'left';
          ctx.fillStyle = '#94a3b8';
          ctx.font = '700 14px "JetBrains Mono", monospace';
          ctx.fillText('ENTER YOUR FPL ID OR PASTE /entry/ LINK', cardX + 28, bodyY + 42);

          const typedCount = Math.max(1, Math.min(cleanId.length, Math.floor(localT * 6) + 1));
          ctx.fillStyle = '#020617';
          drawRoundedRect(ctx, cardX + 28, bodyY + 60, cardW - 56, 62, 14);
          ctx.fill();
          ctx.strokeStyle = '#34d399';
          ctx.lineWidth = 2;
          ctx.stroke();

          ctx.fillStyle = '#ffffff';
          ctx.font = '800 28px "JetBrains Mono", monospace';
          ctx.fillText(cleanId.slice(0, typedCount), cardX + 48, bodyY + 101);

          // Analyze button
          const btnY = bodyY + (isVertical ? 146 : 132);
          const btnGrad = ctx.createLinearGradient(cardX + 28, 0, cardX + cardW - 28, 0);
          btnGrad.addColorStop(0, palette.primary);
          btnGrad.addColorStop(1, palette.secondary);
          ctx.fillStyle = btnGrad;
          drawRoundedRect(ctx, cardX + 28, btnY, cardW - 56, 56, 14);
          ctx.fill();
          ctx.textAlign = 'center';
          ctx.fillStyle = '#020617';
          ctx.font = '900 21px "Space Grotesk", system-ui, sans-serif';
          ctx.fillText('ANALYZE MY SQUAD', cx, btnY + 36);

          drawTapRing(ctx, cx + 110, btnY + 28, localT, '#ffffff');

          // Instant synced confirmation card
          const sp = easeOutCubic((localT - 0.9) / 0.55);
          const syncY = bodyY + inputCardH + (isVertical ? 38 : 22);
          const syncH = isVertical ? 280 : 168;
          ctx.save();
          ctx.globalAlpha = fadeOut * sp;
          ctx.fillStyle = 'rgba(6, 78, 59, 0.35)';
          drawRoundedRect(ctx, cardX, syncY + (1 - sp) * 20, cardW, syncH, 22);
          ctx.fill();
          ctx.strokeStyle = '#34d399';
          ctx.lineWidth = 2;
          ctx.stroke();

          ctx.textAlign = 'center';
          ctx.fillStyle = '#34d399';
          ctx.font = '800 16px "JetBrains Mono", monospace';
          ctx.fillText('SQUAD SYNCED IN 2 SECONDS!', cx, syncY + 46 + (1 - sp) * 20);

          ctx.fillStyle = '#ffffff';
          ctx.font = `800 ${isVertical ? 30 : 26}px "Space Grotesk", system-ui, sans-serif`;
          ctx.fillText('All 11 Starters + Bench + Rank Loaded', cx, syncY + (isVertical ? 100 : 88) + (1 - sp) * 20);

          ctx.fillStyle = '#cbd5e1';
          ctx.font = `600 ${isVertical ? 19 : 16}px "JetBrains Mono", monospace`;
          ctx.fillText('xPts · AI Transfers · Rival Spy · Live BPS · Copilot', cx, syncY + (isVertical ? 156 : 128) + (1 - sp) * 20);
          ctx.restore();
        }

        // TUTORIAL SCENE 6: CTA END-CARD
        else {
          const centerY = isVertical ? h * 0.44 : h * 0.48;
          if (crest) {
            const size = isVertical ? 132 : 102;
            drawRoundedRect(ctx, cx - size / 2, centerY - (isVertical ? 230 : 170), size, size, 26);
            ctx.save();
            ctx.clip();
            ctx.drawImage(crest, cx - size / 2, centerY - (isVertical ? 230 : 170), size, size);
            ctx.restore();
            ctx.strokeStyle = palette.primary;
            ctx.lineWidth = 3;
            drawRoundedRect(ctx, cx - size / 2, centerY - (isVertical ? 230 : 170), size, size, 26);
            ctx.stroke();
          }

          ctx.textAlign = 'center';
          ctx.fillStyle = '#ffffff';
          ctx.font = `900 ${isVertical ? 46 : 44}px "Space Grotesk", system-ui, sans-serif`;
          drawWrappedText(
            ctx,
            ctaTitle.toUpperCase(),
            cx,
            centerY - (isVertical ? 28 : 12) + (1 - enterP) * 18,
            w - pad * 2,
            isVertical ? 56 : 52
          );

          ctx.fillStyle = '#cbd5e1';
          ctx.font = `600 ${isVertical ? 22 : 19}px "Inter", system-ui, sans-serif`;
          ctx.fillText(ctaSub, cx, centerY + (isVertical ? 94 : 64));

          const btnW = isVertical ? 500 : 540;
          const btnH = 78;
          const btnY = centerY + (isVertical ? 146 : 102);
          const pulseScale = 1 + 0.025 * Math.sin(localT * 6);
          ctx.save();
          ctx.translate(cx, btnY + btnH / 2);
          ctx.scale(pulseScale, pulseScale);
          const btnGrad = ctx.createLinearGradient(-btnW / 2, 0, btnW / 2, 0);
          btnGrad.addColorStop(0, palette.primary);
          btnGrad.addColorStop(1, palette.secondary);
          ctx.fillStyle = btnGrad;
          drawRoundedRect(ctx, -btnW / 2, -btnH / 2, btnW, btnH, 18);
          ctx.fill();

          ctx.fillStyle = '#020617';
          ctx.font = '900 23px "Space Grotesk", system-ui, sans-serif';
          ctx.fillText(brandUrl.toUpperCase(), 0, 8);
          ctx.restore();

          ctx.fillStyle = palette.primary;
          ctx.font = '700 15px "JetBrains Mono", monospace';
          ctx.fillText('SAFE PUBLIC FPL ID ONLY · ZERO PASSWORD NEEDED', cx, btnY + btnH + 46);
        }
      }

      // ======================================================================
      // MODE B: FULL ALL-FEATURES SHOWCASE (9 SCENES, 35s OR 45s)
      // ======================================================================
      else if (chapter.id === 1) {
        const ringY = isVertical ? h * 0.36 : h * 0.37;
        for (let r = 0; r < 3; r += 1) {
          const pulse = (localT * 0.65 + r * 0.33) % 1;
          ctx.beginPath();
          ctx.arc(cx, ringY, 68 + pulse * (isVertical ? 190 : 150), 0, Math.PI * 2);
          ctx.strokeStyle = palette.primary;
          ctx.globalAlpha = fadeOut * (1 - pulse) * 0.32;
          ctx.lineWidth = 2;
          ctx.stroke();
        }
        ctx.globalAlpha = fadeOut;

        if (crest) {
          const size = (isVertical ? 136 : 108) * (0.86 + 0.14 * enterP);
          drawRoundedRect(ctx, cx - size / 2, ringY - size / 2, size, size, 26);
          ctx.save();
          ctx.clip();
          ctx.drawImage(crest, cx - size / 2, ringY - size / 2, size, size);
          ctx.restore();
          ctx.strokeStyle = palette.primary;
          ctx.lineWidth = 3;
          drawRoundedRect(ctx, cx - size / 2, ringY - size / 2, size, size, 26);
          ctx.stroke();
        }

        ctx.textAlign = 'center';
        ctx.fillStyle = palette.primary;
        ctx.font = `700 ${isVertical ? 17 : 15}px "JetBrains Mono", monospace`;
        ctx.fillText(hookTop.toUpperCase(), cx, ringY + (isVertical ? 128 : 94) - (1 - enterP) * 18);

        ctx.fillStyle = '#ffffff';
        ctx.font = `900 ${isVertical ? 50 : 48}px "Space Grotesk", system-ui, sans-serif`;
        drawWrappedText(
          ctx,
          hookMain.toUpperCase(),
          cx,
          ringY + (isVertical ? 192 : 148) + (1 - enterP) * 24,
          w - pad * 2,
          isVertical ? 60 : 56
        );

        const stripY = h - (isVertical ? 225 : 104);
        ctx.fillStyle = '#cbd5e1';
        ctx.font = '700 15px "JetBrains Mono", monospace';
        ctx.fillText('PITCH xPTS · AI SOLVER · RIVAL SPY · LIVE BPS · COPILOT', cx, stripY);
      } else if (chapter.id === 2) {
        const bodyY = drawSceneHeader(
          '01 · MY SQUAD & TACTICAL PITCH',
          'FULL STARTING 11 AT A GLANCE',
          'Sync your FPL ID · Mobile-sized cards · Captain 2x preview'
        );

        const pitchW = isVertical ? w - pad * 2 : 780;
        const pitchH = isVertical ? 630 : 395;
        const pitchX = cx - pitchW / 2;

        const pGrad = ctx.createLinearGradient(pitchX, bodyY, pitchX, bodyY + pitchH);
        pGrad.addColorStop(0, '#072419');
        pGrad.addColorStop(0.5, '#0a3324');
        pGrad.addColorStop(1, '#072419');
        ctx.fillStyle = pGrad;
        drawRoundedRect(ctx, pitchX, bodyY, pitchW, pitchH, 24);
        ctx.fill();
        ctx.strokeStyle = 'rgba(52, 211, 153, 0.4)';
        ctx.lineWidth = 2;
        ctx.stroke();

        ctx.strokeStyle = 'rgba(52, 211, 153, 0.22)';
        ctx.lineWidth = 1.5;
        ctx.strokeRect(pitchX + 16, bodyY + 16, pitchW - 32, pitchH - 32);
        ctx.beginPath();
        ctx.moveTo(pitchX + 16, bodyY + pitchH / 2);
        ctx.lineTo(pitchX + pitchW - 16, bodyY + pitchH / 2);
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(cx, bodyY + pitchH / 2, isVertical ? 52 : 40, 0, Math.PI * 2);
        ctx.stroke();

        const rows = [
          [{ name: 'Raya', xP: '5.4', fdr: 'WOL(H)', club: '#EF0107', cap: false }],
          [
            { name: 'Gabriel', xP: '6.1', fdr: 'WOL(H)', club: '#EF0107', cap: false },
            { name: 'Van Dijk', xP: '5.8', fdr: 'EVE(H)', club: '#C8102E', cap: false },
            { name: 'Gvardiol', xP: '5.5', fdr: 'BOU(A)', club: '#6CABDD', cap: false },
          ],
          [
            { name: 'Salah', xP: '16.4', fdr: 'EVE(H)', club: '#C8102E', cap: true },
            { name: 'Palmer', xP: '8.2', fdr: 'SOU(H)', club: '#034694', cap: false },
            { name: 'Saka', xP: '7.4', fdr: 'WOL(H)', club: '#EF0107', cap: false },
            { name: 'Mbeumo', xP: '6.8', fdr: 'LEI(H)', club: '#E30613', cap: false },
          ],
          [
            { name: 'Haaland', xP: '8.9', fdr: 'BOU(A)', club: '#6CABDD', cap: false },
            { name: 'Isak', xP: '7.6', fdr: 'IPS(H)', club: '#241F20', cap: false },
            { name: 'Watkins', xP: '6.3', fdr: 'FUL(H)', club: '#670E36', cap: false },
          ],
        ];

        const cardW = isVertical ? 128 : 136;
        const cardH = isVertical ? 104 : 70;
        rows.forEach((row, rIdx) => {
          const rp = easeOutCubic((localT - rIdx * 0.16) / 0.5);
          const rowY =
            bodyY + (isVertical ? 36 : 22) + rIdx * ((pitchH - (isVertical ? 94 : 62)) / 3.2);
          const gap = isVertical ? 14 : 20;
          const startX = cx - (row.length * cardW + (row.length - 1) * gap) / 2;

          row.forEach((pl, cIdx) => {
            const x = startX + cIdx * (cardW + gap);
            const y = rowY + (1 - rp) * 20;
            ctx.save();
            ctx.globalAlpha = fadeOut * rp;
            ctx.fillStyle = pl.cap ? 'rgba(6, 78, 59, 0.95)' : 'rgba(9, 14, 28, 0.92)';
            drawRoundedRect(ctx, x, y, cardW, cardH, 12);
            ctx.fill();
            ctx.strokeStyle = pl.cap ? '#34d399' : 'rgba(148, 163, 184, 0.35)';
            ctx.lineWidth = pl.cap ? 2.5 : 1.2;
            ctx.stroke();

            ctx.fillStyle = pl.club;
            drawRoundedRect(ctx, x + 10, y + 7, cardW - 20, 4, 2);
            ctx.fill();

            ctx.textAlign = 'center';
            ctx.fillStyle = '#ffffff';
            ctx.font = `700 ${isVertical ? 16 : 14}px "Space Grotesk", system-ui, sans-serif`;
            ctx.fillText(pl.name, x + cardW / 2, y + (isVertical ? 39 : 33));

            ctx.fillStyle = pl.cap ? '#34d399' : '#38bdf8';
            ctx.font = `700 ${isVertical ? 15 : 13}px "JetBrains Mono", monospace`;
            ctx.fillText(
              pl.cap ? `${pl.xP} xP (C)` : `${pl.xP} xP`,
              x + cardW / 2,
              y + (isVertical ? 63 : 51)
            );

            if (isVertical) {
              ctx.fillStyle = 'rgba(16, 185, 129, 0.22)';
              drawRoundedRect(ctx, x + 22, y + 73, cardW - 44, 22, 6);
              ctx.fill();
              ctx.fillStyle = '#6ee7b7';
              ctx.font = '700 12px "JetBrains Mono", monospace';
              ctx.fillText(pl.fdr, x + cardW / 2, y + 88);
            }
            ctx.restore();
          });
        });

        const barY = bodyY + pitchH + (isVertical ? 28 : 16);
        ctx.fillStyle = 'rgba(15, 23, 42, 0.94)';
        drawRoundedRect(ctx, cx - 250, barY, 500, 56, 14);
        ctx.fill();
        ctx.strokeStyle = 'rgba(52, 211, 153, 0.45)';
        ctx.lineWidth = 1.5;
        ctx.stroke();
        ctx.textAlign = 'center';
        ctx.fillStyle = '#e2e8f0';
        ctx.font = '700 19px "JetBrains Mono", monospace';
        ctx.fillText(`PROJECTED XI: ${(78.4 * enterP).toFixed(1)} xPts · FULL 15-MAN BENCH`, cx, barY + 35);
      } else if (chapter.id === 3) {
        const bodyY = drawSceneHeader(
          '02 · PRE-DEADLINE CHECKLIST',
          'AUTO SQUAD AUDIT & BENCH ORDER',
          'Catch injuries, blank GWs & auto-sub order in 1 tap'
        );

        const cardW = isVertical ? w - pad * 2 : 860;
        const cardX = cx - cardW / 2;

        const clockH = isVertical ? 116 : 86;
        ctx.fillStyle = 'rgba(13, 21, 38, 0.95)';
        drawRoundedRect(ctx, cardX, bodyY, cardW, clockH, 18);
        ctx.fill();
        ctx.strokeStyle = palette.primary;
        ctx.lineWidth = 1.8;
        ctx.stroke();

        ctx.textAlign = 'center';
        ctx.fillStyle = '#94a3b8';
        ctx.font = '700 13px "JetBrains Mono", monospace';
        ctx.fillText('NEXT GAMEWEEK DEADLINE LOCK', cx, bodyY + 28);
        ctx.fillStyle = '#ffffff';
        ctx.font = `800 ${isVertical ? 38 : 30}px "JetBrains Mono", monospace`;
        const secTick = 59 - (Math.floor(localT * 3) % 60);
        ctx.fillText(
          `01d : 14h : 22m : ${String(secTick).padStart(2, '0')}s`,
          cx,
          bodyY + (isVertical ? 82 : 66)
        );

        const checks = [
          {
            badge: 'FLAGGED',
            color: '#fbbf24',
            title: 'Injury / 75% Fitness Alert Detected',
            desc: 'Instant warning on doubtful starters with official FPL team news',
          },
          {
            badge: 'FIXED',
            color: '#34d399',
            title: '1-Click Optimal Auto-Sub Bench Order',
            desc: 'Ranks Sub #1 → #3 by next-GW xPts so you never leave points on bench',
          },
          {
            badge: 'READY',
            color: '#38bdf8',
            title: 'Zero Blank-GW Traps & 2x Captain Check',
            desc: 'Verifies Vice-Captain cover & exports shareable Team Card PNG',
          },
        ];

        checks.forEach((item, idx) => {
          const rp = easeOutCubic((localT - 0.25 - idx * 0.28) / 0.55);
          const ry = bodyY + clockH + (isVertical ? 32 : 20) + idx * (isVertical ? 168 : 106);
          const rh = isVertical ? 142 : 90;
          ctx.save();
          ctx.globalAlpha = fadeOut * rp;
          ctx.fillStyle = 'rgba(13, 21, 38, 0.92)';
          drawRoundedRect(ctx, cardX, ry + (1 - rp) * 22, cardW, rh, 18);
          ctx.fill();
          ctx.strokeStyle = 'rgba(148, 163, 184, 0.24)';
          ctx.lineWidth = 1.2;
          ctx.stroke();

          ctx.fillStyle = item.color;
          drawRoundedRect(ctx, cardX + 22, ry + (isVertical ? 26 : 18) + (1 - rp) * 22, 92, 28, 7);
          ctx.fill();
          ctx.textAlign = 'center';
          ctx.fillStyle = '#020617';
          ctx.font = '800 13px "JetBrains Mono", monospace';
          ctx.fillText(item.badge, cardX + 68, ry + (isVertical ? 45 : 37) + (1 - rp) * 22);

          ctx.textAlign = 'left';
          ctx.fillStyle = '#ffffff';
          ctx.font = `700 ${isVertical ? 23 : 20}px "Space Grotesk", system-ui, sans-serif`;
          ctx.fillText(item.title, cardX + 132, ry + (isVertical ? 48 : 39) + (1 - rp) * 22);

          ctx.fillStyle = '#94a3b8';
          ctx.font = `500 ${isVertical ? 17 : 15}px "Inter", system-ui, sans-serif`;
          ctx.fillText(item.desc, cardX + 24, ry + (isVertical ? 102 : 70) + (1 - rp) * 22);
          ctx.restore();
        });
      } else if (chapter.id === 4) {
        const bodyY = drawSceneHeader(
          '03 · AI TRANSFER SOLVER & HIT CALC',
          '5-GW TRANSFER & -4 HIT PAYBACK',
          'Know exact point gains & when taking a -4 hit pays off'
        );

        const cardW = isVertical ? w - pad * 2 : 860;
        const cardX = cx - cardW / 2;

        const swapH = isVertical ? 238 : 168;
        ctx.fillStyle = 'rgba(13, 21, 38, 0.95)';
        drawRoundedRect(ctx, cardX, bodyY, cardW, swapH, 20);
        ctx.fill();
        ctx.strokeStyle = palette.primary;
        ctx.lineWidth = 2;
        ctx.stroke();

        ctx.textAlign = 'left';
        ctx.fillStyle = '#fb7185';
        ctx.font = '700 14px "JetBrains Mono", monospace';
        ctx.fillText('SELL (OUT)', cardX + 28, bodyY + 40);
        ctx.fillStyle = '#ffffff';
        ctx.font = '800 28px "Space Grotesk", system-ui, sans-serif';
        ctx.fillText('Son (£9.8m)', cardX + 28, bodyY + 78);
        ctx.fillStyle = '#94a3b8';
        ctx.font = '600 15px "JetBrains Mono", monospace';
        ctx.fillText('5-GW xPts: 22.1', cardX + 28, bodyY + 108);

        ctx.textAlign = 'right';
        ctx.fillStyle = '#34d399';
        ctx.font = '700 14px "JetBrains Mono", monospace';
        ctx.fillText('BUY (IN)', cardX + cardW - 28, bodyY + 40);
        ctx.fillStyle = '#ffffff';
        ctx.font = '800 28px "Space Grotesk", system-ui, sans-serif';
        ctx.fillText('Palmer (£10.6m)', cardX + cardW - 28, bodyY + 78);
        ctx.fillStyle = '#34d399';
        ctx.font = '700 15px "JetBrains Mono", monospace';
        ctx.fillText('5-GW xPts: 36.3', cardX + cardW - 28, bodyY + 108);

        const pillW = 340;
        const pillY = bodyY + (isVertical ? 156 : 112);
        const grad = ctx.createLinearGradient(cx - pillW / 2, 0, cx + pillW / 2, 0);
        grad.addColorStop(0, palette.primary);
        grad.addColorStop(1, palette.secondary);
        ctx.fillStyle = grad;
        drawRoundedRect(ctx, cx - pillW / 2, pillY, pillW, 46, 12);
        ctx.fill();
        ctx.textAlign = 'center';
        ctx.fillStyle = '#020617';
        ctx.font = '800 19px "JetBrains Mono", monospace';
        ctx.fillText(`NET GAIN AFTER -4 HIT: +${(10.2 * enterP).toFixed(1)} xPTS`, cx, pillY + 30);

        const chartY = bodyY + swapH + (isVertical ? 38 : 22);
        const chartH = isVertical ? 360 : 210;
        ctx.fillStyle = 'rgba(13, 21, 38, 0.92)';
        drawRoundedRect(ctx, cardX, chartY, cardW, chartH, 20);
        ctx.fill();
        ctx.strokeStyle = 'rgba(148, 163, 184, 0.24)';
        ctx.lineWidth = 1.2;
        ctx.stroke();

        ctx.textAlign = 'left';
        ctx.fillStyle = '#38bdf8';
        ctx.font = '700 14px "JetBrains Mono", monospace';
        ctx.fillText('-4 HIT CUMULATIVE PAYBACK CURVE (BREAK-EVEN: GW 2)', cardX + 26, chartY + 36);

        const bars = [
          { gw: 'GW+1', val: -1.2, max: 12 },
          { gw: 'GW+2', val: 2.1, max: 12 },
          { gw: 'GW+3', val: 5.4, max: 12 },
          { gw: 'GW+4', val: 8.1, max: 12 },
          { gw: 'GW+5', val: 10.2, max: 12 },
        ];
        const baseLineY = chartY + chartH - (isVertical ? 82 : 52);
        const slotW = (cardW - 80) / bars.length;
        ctx.strokeStyle = 'rgba(148, 163, 184, 0.3)';
        ctx.beginPath();
        ctx.moveTo(cardX + 32, baseLineY);
        ctx.lineTo(cardX + cardW - 32, baseLineY);
        ctx.stroke();

        bars.forEach((b, idx) => {
          const bp = easeOutCubic((localT - 0.3 - idx * 0.14) / 0.55);
          const bx = cardX + 46 + idx * slotW;
          const bw = slotW - 24;
          const maxBarH = isVertical ? 190 : 100;
          const bh = Math.abs(b.val / b.max) * maxBarH * bp;
          const isNeg = b.val < 0;
          ctx.fillStyle = isNeg ? '#fb7185' : '#34d399';
          drawRoundedRect(ctx, bx, isNeg ? baseLineY + 2 : baseLineY - bh, bw, Math.max(8, bh), 8);
          ctx.fill();

          ctx.textAlign = 'center';
          ctx.fillStyle = isNeg ? '#fda4af' : '#6ee7b7';
          ctx.font = '700 15px "JetBrains Mono", monospace';
          ctx.fillText(
            `${b.val > 0 ? '+' : ''}${b.val.toFixed(1)}`,
            bx + bw / 2,
            isNeg ? baseLineY + bh + 22 : baseLineY - bh - 10
          );

          ctx.fillStyle = '#94a3b8';
          ctx.font = '700 13px "JetBrains Mono", monospace';
          ctx.fillText(b.gw, bx + bw / 2, chartY + chartH - 18);
        });
      } else if (chapter.id === 5) {
        const bodyY = drawSceneHeader(
          '04 · CAPTAINCY ENGINE',
          'SHIELD VS SWORD CAPTAIN MATRIX',
          'Protect your rank lead or chase #1 with differential odds'
        );

        const cardW = isVertical ? w - pad * 2 : 860;
        const cardX = cx - cardW / 2;
        const halfGap = 20;
        const colW = isVertical ? cardW : (cardW - halfGap) / 2;
        const colH = isVertical ? 280 : 350;

        const cards = [
          {
            role: 'SAFE SHIELD (PROTECT LEAD)',
            player: 'Mohamed Salah',
            xPts: '16.4 xPts (2x)',
            eo: '148% Effective Ownership',
            verdict: '94% Safety Rating · Blocks rival haul',
            accent: '#34d399',
            barPct: 0.94,
          },
          {
            role: 'RANK SWORD (DIFFERENTIAL)',
            player: 'Cole Palmer',
            xPts: '15.8 xPts (2x)',
            eo: '24% Captaincy EO',
            verdict: '88% Ceiling · +18k Rank Jump Upside',
            accent: '#38bdf8',
            barPct: 0.88,
          },
        ];

        cards.forEach((c, idx) => {
          const rp = easeOutCubic((localT - idx * 0.25) / 0.55);
          const x = isVertical ? cardX : cardX + idx * (colW + halfGap);
          const y = isVertical ? bodyY + idx * (colH + 28) : bodyY + 12;

          ctx.save();
          ctx.globalAlpha = fadeOut * rp;
          ctx.fillStyle = 'rgba(13, 21, 38, 0.94)';
          drawRoundedRect(ctx, x, y + (1 - rp) * 20, colW, colH, 22);
          ctx.fill();
          ctx.strokeStyle = c.accent;
          ctx.lineWidth = 2.2;
          ctx.stroke();

          ctx.textAlign = 'left';
          ctx.fillStyle = c.accent;
          ctx.font = '800 14px "JetBrains Mono", monospace';
          ctx.fillText(c.role, x + 26, y + 42 + (1 - rp) * 20);

          ctx.fillStyle = '#ffffff';
          ctx.font = `900 ${isVertical ? 34 : 32}px "Space Grotesk", system-ui, sans-serif`;
          ctx.fillText(c.player, x + 26, y + 92 + (1 - rp) * 20);

          ctx.fillStyle = c.accent;
          ctx.font = '800 24px "JetBrains Mono", monospace';
          ctx.fillText(c.xPts, x + 26, y + 136 + (1 - rp) * 20);

          ctx.fillStyle = '#cbd5e1';
          ctx.font = '600 16px "JetBrains Mono", monospace';
          ctx.fillText(c.eo, x + 26, y + 174 + (1 - rp) * 20);

          const bx = x + 26;
          const bw = colW - 52;
          const by = y + (isVertical ? 202 : 218) + (1 - rp) * 20;
          ctx.fillStyle = 'rgba(51, 65, 85, 0.6)';
          drawRoundedRect(ctx, bx, by, bw, 12, 6);
          ctx.fill();
          ctx.fillStyle = c.accent;
          drawRoundedRect(ctx, bx, by, bw * c.barPct * rp, 12, 6);
          ctx.fill();

          ctx.fillStyle = '#94a3b8';
          ctx.font = '600 15px "Inter", system-ui, sans-serif';
          ctx.fillText(c.verdict, x + 26, by + 40);
          ctx.restore();
        });
      } else if (chapter.id === 6) {
        const bodyY = drawSceneHeader(
          '05 · SCOUT & PRICE PREDICTOR',
          'BEAT PRICE RISES TONIGHT',
          'Track live transfer velocity to grow your £ team value'
        );

        const cardW = isVertical ? w - pad * 2 : 860;
        const cardX = cx - cardW / 2;

        const movers = [
          { name: 'Alexander Isak (NEW)', price: '£9.3m', pct: 98, status: 'RISE +£0.1m TONIGHT', color: '#34d399' },
          { name: 'Cole Palmer (CHE)', price: '£10.6m', pct: 92, status: '92% RISE PROBABILITY', color: '#34d399' },
          { name: 'Bryan Mbeumo (BRE)', price: '£7.9m', pct: 86, status: 'RISING IN 24 HRS', color: '#38bdf8' },
          { name: 'Dominic Solanke (TOT)', price: '£7.4m', pct: 91, status: 'FALL -£0.1m TONIGHT', color: '#fb7185' },
          { name: 'Phil Foden (MCI)', price: '£9.1m', pct: 84, status: 'HIGH DROP RISK', color: '#fb7185' },
        ];

        movers.forEach((m, idx) => {
          const rp = easeOutCubic((localT - idx * 0.16) / 0.5);
          const rh = isVertical ? 112 : 68;
          const gap = isVertical ? 18 : 12;
          const ry = bodyY + idx * (rh + gap);
          ctx.save();
          ctx.globalAlpha = fadeOut * rp;
          ctx.fillStyle = 'rgba(13, 21, 38, 0.94)';
          drawRoundedRect(ctx, cardX, ry + (1 - rp) * 18, cardW, rh, 16);
          ctx.fill();
          ctx.strokeStyle = 'rgba(148, 163, 184, 0.22)';
          ctx.lineWidth = 1.2;
          ctx.stroke();

          ctx.textAlign = 'left';
          ctx.fillStyle = '#ffffff';
          ctx.font = `700 ${isVertical ? 22 : 18}px "Space Grotesk", system-ui, sans-serif`;
          ctx.fillText(`${m.name}  ·  ${m.price}`, cardX + 24, ry + (isVertical ? 40 : 30) + (1 - rp) * 18);

          ctx.textAlign = 'right';
          ctx.fillStyle = m.color;
          ctx.font = `800 ${isVertical ? 15 : 14}px "JetBrains Mono", monospace`;
          ctx.fillText(m.status, cardX + cardW - 24, ry + (isVertical ? 40 : 30) + (1 - rp) * 18);

          const bx = cardX + 24;
          const bw = cardW - 48;
          const by = ry + (isVertical ? 68 : 44) + (1 - rp) * 18;
          ctx.fillStyle = 'rgba(51, 65, 85, 0.55)';
          drawRoundedRect(ctx, bx, by, bw, 12, 6);
          ctx.fill();
          ctx.fillStyle = m.color;
          drawRoundedRect(ctx, bx, by, bw * (m.pct / 100) * rp, 12, 6);
          ctx.fill();
          ctx.restore();
        });
      } else if (chapter.id === 7) {
        const bodyY = drawSceneHeader(
          '06 · WILDCARD & CHIP STRATEGY',
          'DGW / BGW FIXTURE MATRIX',
          'Auto-build optimal 15-man Wildcards & time Bench Boost / Free Hit'
        );

        const cardW = isVertical ? w - pad * 2 : 880;
        const cardX = cx - cardW / 2;

        const chipH = isVertical ? 104 : 74;
        ctx.fillStyle = 'rgba(16, 185, 129, 0.16)';
        drawRoundedRect(ctx, cardX, bodyY, cardW, chipH, 16);
        ctx.fill();
        ctx.strokeStyle = '#34d399';
        ctx.lineWidth = 2;
        ctx.stroke();

        ctx.textAlign = 'center';
        ctx.fillStyle = '#34d399';
        ctx.font = '800 14px "JetBrains Mono", monospace';
        ctx.fillText('AI CHIP STRATEGY SIGNAL', cx, bodyY + (isVertical ? 36 : 28));
        ctx.fillStyle = '#ffffff';
        ctx.font = `800 ${isVertical ? 24 : 22}px "Space Grotesk", system-ui, sans-serif`;
        ctx.fillText('BENCH BOOST GW 34 (11 DOUBLES) · FREE HIT GW 33', cx, bodyY + (isVertical ? 76 : 58));

        const gridY = bodyY + chipH + (isVertical ? 32 : 20);
        const teams = [
          { code: 'ARS', cells: ['WOL(H)', 'DGW x2', 'BGW', 'DGW x2', 'LEI(H)'], colors: ['#10b981', '#0ea5e9', '#e11d48', '#0ea5e9', '#10b981'] },
          { code: 'LIV', cells: ['EVE(H)', 'FUL(A)', 'SOU(H)', 'DGW x2', 'WHU(H)'], colors: ['#10b981', '#475569', '#10b981', '#0ea5e9', '#10b981'] },
          { code: 'CHE', cells: ['SOU(H)', 'IPS(H)', 'BGW', 'DGW x2', 'BRE(H)'], colors: ['#10b981', '#10b981', '#e11d48', '#0ea5e9', '#10b981'] },
          { code: 'MCI', cells: ['BOU(A)', 'DGW x2', 'LEI(H)', 'DGW x2', 'WOL(H)'], colors: ['#475569', '#0ea5e9', '#10b981', '#0ea5e9', '#10b981'] },
          { code: 'NEW', cells: ['IPS(H)', 'CRY(H)', 'BGW', 'DGW x2', 'EVE(H)'], colors: ['#10b981', '#10b981', '#e11d48', '#0ea5e9', '#10b981'] },
        ];

        const col0W = isVertical ? 82 : 100;
        const cellGap = 8;
        const cellW = (cardW - col0W - cellGap * 5) / 5;
        const rowH = isVertical ? 84 : 56;

        teams.forEach((tm, rIdx) => {
          const rp = easeOutCubic((localT - 0.2 - rIdx * 0.14) / 0.48);
          const ry = gridY + rIdx * (rowH + 12);
          ctx.save();
          ctx.globalAlpha = fadeOut * rp;
          ctx.fillStyle = 'rgba(13, 21, 38, 0.94)';
          drawRoundedRect(ctx, cardX, ry, col0W - 6, rowH, 10);
          ctx.fill();
          ctx.textAlign = 'center';
          ctx.fillStyle = '#ffffff';
          ctx.font = '800 18px "JetBrains Mono", monospace';
          ctx.fillText(tm.code, cardX + (col0W - 6) / 2, ry + rowH / 2 + 6);

          tm.cells.forEach((txt, cIdx) => {
            const cxCell = cardX + col0W + cIdx * (cellW + cellGap);
            ctx.fillStyle = tm.colors[cIdx];
            ctx.globalAlpha = fadeOut * rp * 0.24;
            drawRoundedRect(ctx, cxCell, ry, cellW, rowH, 10);
            ctx.fill();
            ctx.globalAlpha = fadeOut * rp;
            ctx.strokeStyle = tm.colors[cIdx];
            ctx.lineWidth = 1.4;
            ctx.stroke();

            ctx.fillStyle = '#f8fafc';
            ctx.font = `800 ${isVertical ? 14 : 15}px "JetBrains Mono", monospace`;
            ctx.fillText(txt, cxCell + cellW / 2, ry + rowH / 2 + 5);
          });
          ctx.restore();
        });
      } else if (chapter.id === 8) {
        const bodyY = drawSceneHeader(
          '07 · RIVAL SPY · LIVE BPS · AI COPILOT',
          'OUTSMART RIVALS & ASK COPILOT',
          'Live bonus tracking, league standings & instant AI strategy chat'
        );

        const cardW = isVertical ? w - pad * 2 : 860;
        const cardX = cx - cardW / 2;

        const rows = [
          { rank: '#1', team: 'YOUR TEAM (FPL ORACLE)', pts: Math.round(1420 + 68 * enterP), hi: true },
          { rank: '#2', team: 'Mini-League Rival FC', pts: 1464, hi: false },
          { rank: '#3', team: 'Template Selectors', pts: 1441, hi: false },
        ];
        rows.forEach((r, idx) => {
          const rp = easeOutCubic((localT - idx * 0.14) / 0.45);
          const rh = isVertical ? 76 : 54;
          const ry = bodyY + idx * (rh + 12);
          ctx.save();
          ctx.globalAlpha = fadeOut * rp;
          ctx.fillStyle = r.hi ? 'rgba(16, 185, 129, 0.18)' : 'rgba(13, 21, 38, 0.92)';
          drawRoundedRect(ctx, cardX, ry, cardW, rh, 14);
          ctx.fill();
          ctx.strokeStyle = r.hi ? '#34d399' : 'rgba(148, 163, 184, 0.22)';
          ctx.lineWidth = r.hi ? 2 : 1;
          ctx.stroke();

          ctx.textAlign = 'left';
          ctx.fillStyle = r.hi ? '#34d399' : '#64748b';
          ctx.font = '800 21px "JetBrains Mono", monospace';
          ctx.fillText(r.rank, cardX + 22, ry + rh / 2 + 7);
          ctx.fillStyle = '#ffffff';
          ctx.font = `700 ${isVertical ? 20 : 18}px "Space Grotesk", system-ui, sans-serif`;
          ctx.fillText(r.team, cardX + 80, ry + rh / 2 + 7);
          ctx.textAlign = 'right';
          ctx.fillStyle = r.hi ? '#34d399' : '#cbd5e1';
          ctx.font = '800 20px "JetBrains Mono", monospace';
          ctx.fillText(`${r.pts} pts`, cardX + cardW - 22, ry + rh / 2 + 7);
          ctx.restore();
        });

        const bpsY = bodyY + (isVertical ? 276 : 206);
        const bpsH = isVertical ? 94 : 68;
        ctx.fillStyle = 'rgba(15, 23, 42, 0.94)';
        drawRoundedRect(ctx, cardX, bpsY, cardW, bpsH, 16);
        ctx.fill();
        ctx.strokeStyle = 'rgba(56, 189, 248, 0.45)';
        ctx.lineWidth = 1.5;
        ctx.stroke();
        ctx.textAlign = 'center';
        ctx.fillStyle = '#38bdf8';
        ctx.font = '700 13px "JetBrains Mono", monospace';
        ctx.fillText('LIVE BONUS POINTS & AUTO-SUB ENGINE', cx, bpsY + (isVertical ? 30 : 25));
        ctx.fillStyle = '#ffffff';
        ctx.font = `800 ${isVertical ? 21 : 19}px "JetBrains Mono", monospace`;
        ctx.fillText('SALAH +3 BPS  ·  PALMER +2 BPS  ·  ISAK +1 BPS', cx, bpsY + (isVertical ? 66 : 52));

        const chatY = bpsY + bpsH + (isVertical ? 26 : 16);
        const chatH = isVertical ? 228 : 138;
        const cp = easeOutCubic((localT - 0.55) / 0.65);
        ctx.save();
        ctx.globalAlpha = fadeOut * cp;
        ctx.fillStyle = 'rgba(13, 21, 38, 0.96)';
        drawRoundedRect(ctx, cardX, chatY, cardW, chatH, 18);
        ctx.fill();
        ctx.strokeStyle = palette.primary;
        ctx.lineWidth = 1.8;
        ctx.stroke();

        ctx.textAlign = 'left';
        ctx.fillStyle = palette.primary;
        ctx.font = '800 13px "JetBrains Mono", monospace';
        ctx.fillText('AI FPL COPILOT · PERSONALIZED TO YOUR SQUAD', cardX + 24, chatY + 32);

        ctx.fillStyle = '#94a3b8';
        ctx.font = `600 ${isVertical ? 17 : 15}px "Inter", system-ui, sans-serif`;
        ctx.fillText('You: "Should I roll my transfer or buy Palmer for a -4?"', cardX + 24, chatY + (isVertical ? 70 : 62));

        ctx.fillStyle = '#e2e8f0';
        ctx.font = `700 ${isVertical ? 19 : 17}px "Space Grotesk", system-ui, sans-serif`;
        ctx.fillText(
          'Oracle AI: "Buy Palmer now — +10.2 net xPts over 5 GWs',
          cardX + 24,
          chatY + (isVertical ? 118 : 96)
        );
        ctx.fillStyle = '#34d399';
        ctx.fillText(
          'before tonight\'s +£0.1m rise & beats #1 rival by 18% EO."',
          cardX + 24,
          chatY + (isVertical ? 150 : 120)
        );
        ctx.restore();
      } else {
        const centerY = isVertical ? h * 0.44 : h * 0.48;
        if (crest) {
          const size = isVertical ? 132 : 102;
          drawRoundedRect(ctx, cx - size / 2, centerY - (isVertical ? 235 : 172), size, size, 26);
          ctx.save();
          ctx.clip();
          ctx.drawImage(crest, cx - size / 2, centerY - (isVertical ? 235 : 172), size, size);
          ctx.restore();
          ctx.strokeStyle = palette.primary;
          ctx.lineWidth = 3;
          drawRoundedRect(ctx, cx - size / 2, centerY - (isVertical ? 235 : 172), size, size, 26);
          ctx.stroke();
        }

        ctx.textAlign = 'center';
        ctx.fillStyle = '#ffffff';
        ctx.font = `900 ${isVertical ? 48 : 46}px "Space Grotesk", system-ui, sans-serif`;
        drawWrappedText(
          ctx,
          ctaTitle.toUpperCase(),
          cx,
          centerY - (isVertical ? 32 : 14) + (1 - enterP) * 18,
          w - pad * 2,
          isVertical ? 56 : 52
        );

        ctx.fillStyle = '#cbd5e1';
        ctx.font = `600 ${isVertical ? 22 : 19}px "Inter", system-ui, sans-serif`;
        ctx.fillText(ctaSub, cx, centerY + (isVertical ? 96 : 64));

        const btnW = isVertical ? 500 : 540;
        const btnH = 78;
        const btnY = centerY + (isVertical ? 148 : 102);
        const pulseScale = 1 + 0.025 * Math.sin(localT * 6);
        ctx.save();
        ctx.translate(cx, btnY + btnH / 2);
        ctx.scale(pulseScale, pulseScale);
        const btnGrad = ctx.createLinearGradient(-btnW / 2, 0, btnW / 2, 0);
        btnGrad.addColorStop(0, palette.primary);
        btnGrad.addColorStop(1, palette.secondary);
        ctx.fillStyle = btnGrad;
        drawRoundedRect(ctx, -btnW / 2, -btnH / 2, btnW, btnH, 18);
        ctx.fill();

        ctx.fillStyle = '#020617';
        ctx.font = '900 23px "Space Grotesk", system-ui, sans-serif';
        ctx.fillText(brandUrl.toUpperCase(), 0, 8);
        ctx.restore();

        ctx.fillStyle = palette.primary;
        ctx.font = '700 15px "JetBrains Mono", monospace';
        ctx.fillText('INSTALLABLE MOBILE WEB APP · ZERO FPL PASSWORD NEEDED', cx, btnY + btnH + 46);
      }

      ctx.restore();

      // Bottom progress bar
      const progW = (w - pad * 2) * frac;
      ctx.fillStyle = 'rgba(148, 163, 184, 0.18)';
      drawRoundedRect(ctx, pad, h - 30, w - pad * 2, 6, 3);
      ctx.fill();
      const progGrad = ctx.createLinearGradient(pad, 0, w - pad, 0);
      progGrad.addColorStop(0, palette.primary);
      progGrad.addColorStop(1, palette.secondary);
      ctx.fillStyle = progGrad;
      drawRoundedRect(ctx, pad, h - 30, Math.max(6, progW), 6, 3);
      ctx.fill();
    },
    [brandUrl, ctaSub, ctaTitle, demoTeamName, hookMain, hookTop, palette, sampleFplId, videoMode]
  );

  // Live preview loop
  useEffect(() => {
    if (isRecording) return;
    let rafId = 0;
    lastFrameTsRef.current = null;

    const tick = (ts: number) => {
      const canvas = canvasRef.current;
      if (canvas) {
        const ctx = canvas.getContext('2d');
        if (ctx) {
          if (isPlaying) {
            if (lastFrameTsRef.current !== null) {
              const dt = (ts - lastFrameTsRef.current) / 1000;
              playTimeRef.current = (playTimeRef.current + dt) % durationSec;
              setCurrentSec(playTimeRef.current);
            }
            lastFrameTsRef.current = ts;
          }
          renderFrame(ctx, canvas.width, canvas.height, playTimeRef.current, durationSec);
        }
      }
      rafId = window.requestAnimationFrame(tick);
    };

    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, [durationSec, isPlaying, isRecording, renderFrame]);

  const handleRecordAndDownload = async () => {
    const canvas = canvasRef.current;
    if (!canvas || isRecording) return;
    setRecordError(null);

    if (typeof MediaRecorder === 'undefined' || !canvas.captureStream) {
      setRecordError('Your browser does not support video recording. Please open in Chrome, Edge, or Safari 15+.');
      return;
    }

    const { mimeType, ext } = pickBestMimeType();
    setIsRecording(true);
    setRecordProgress(0);
    setIsPlaying(false);

    let audioCtx: AudioContext | null = null;
    try {
      const videoStream = canvas.captureStream(30);
      const tracks: MediaStreamTrack[] = [...videoStream.getVideoTracks()];

      if (includeAudio && typeof AudioContext !== 'undefined') {
        audioCtx = new AudioContext();
        const dest = audioCtx.createMediaStreamDestination();
        scheduleBroadcastAudio(
          audioCtx,
          dest,
          durationSec,
          chapters.slice(1).map((c) => c.startFrac)
        );
        tracks.push(...dest.stream.getAudioTracks());
      }

      const combinedStream = new MediaStream(tracks);
      const recorder = new MediaRecorder(
        combinedStream,
        mimeType ? { mimeType, videoBitsPerSecond: 4_500_000 } : { videoBitsPerSecond: 4_500_000 }
      );

      const chunks: BlobPart[] = [];
      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) chunks.push(ev.data);
      };

      const donePromise = new Promise<Blob>((resolve, reject) => {
        recorder.onstop = () => {
          resolve(new Blob(chunks, { type: mimeType || 'video/webm' }));
        };
        recorder.onerror = () => reject(new Error('Recording failed.'));
      });

      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('Canvas unavailable.');

      recorder.start(250);
      const startPerf = performance.now();

      await new Promise<void>((resolve) => {
        const renderRec = () => {
          const elapsed = (performance.now() - startPerf) / 1000;
          const clamped = Math.min(durationSec, elapsed);
          playTimeRef.current = clamped;
          setCurrentSec(clamped);
          setRecordProgress(Math.round((clamped / durationSec) * 100));
          renderFrame(ctx, canvas.width, canvas.height, clamped, durationSec);

          if (elapsed < durationSec) {
            window.requestAnimationFrame(renderRec);
          } else {
            resolve();
          }
        };
        window.requestAnimationFrame(renderRec);
      });

      recorder.stop();
      const blob = await donePromise;
      const url = URL.createObjectURL(blob);

      if (recordedUrl) {
        URL.revokeObjectURL(recordedUrl);
      }
      setRecordedUrl(url);
      setRecordedExt(ext);

      const slug =
        videoMode === 'dashboard_tour'
          ? 'real-app-dashboard-tour'
          : videoMode === 'fpl_id_tutorial'
          ? 'how-to-find-fpl-id'
          : 'full-feature-tour';
      const a = document.createElement('a');
      a.href = url;
      a.download = `fpl-oracle-${slug}-${durationSec}s-${aspect === '9:16' ? 'vertical' : 'landscape'}.${ext}`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
    } catch (err) {
      setRecordError(
        err instanceof Error ? err.message : 'Unable to record video on this browser.'
      );
    } finally {
      if (audioCtx) {
        audioCtx.close().catch(() => {});
      }
      setIsRecording(false);
      setIsPlaying(true);
    }
  };

  const activeCaption =
    videoMode === 'dashboard_tour'
      ? DASHBOARD_TOUR_CAPTION
      : videoMode === 'fpl_id_tutorial'
      ? TUTORIAL_CAPTION
      : activePreset.caption;

  const handleCopyCaption = async () => {
    const fullCaption = `${activeCaption}\n\nLink: https://${brandUrl.replace(/^https?:\/\//i, '')}\n#FPL #FantasyPremierLeague #FPLTips #FPLCommunity`;
    try {
      await navigator.clipboard.writeText(fullCaption);
      setCopiedCaption(true);
      window.setTimeout(() => setCopiedCaption(false), 2000);
    } catch {
      // ignore clipboard error
    }
  };

  return (
    <section className="space-y-5">
      {/* Top Studio Mode Bar */}
      <div className="oracle-panel rounded-2xl border border-slate-800/90 p-5 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-lg font-bold text-white flex items-center gap-2">
              <Clapperboard className="h-5 w-5 text-emerald-400" />
              Free Video Studio ({durationSec}s Export)
            </h2>
            <p className="mt-0.5 text-xs text-slate-400">
              {videoMode === 'dashboard_tour'
                ? '60-second live walkthrough inside the real FPL Oracle dashboard (Desktop sidebar in 16:9 or Mobile app in 9:16) clicking through every tab.'
                : videoMode === 'fpl_id_tutorial'
                ? '30-second animated tutorial showing new users how to find their FPL ID on fantasy.premierleague.com from start to finish.'
                : '9-scene full-feature promo reel covering Pitch xPts, Deadline Audit, AI Transfers, -4 Hit Payback, Captain Matrix, Price Radar, Chips & Copilot.'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Duration selector */}
            <div className="inline-flex items-center rounded-lg border border-slate-800 bg-slate-950 p-1">
              {(videoMode === 'dashboard_tour'
                ? ([45, 60] as const)
                : videoMode === 'fpl_id_tutorial'
                ? ([30, 35] as const)
                : ([35, 45] as const)
              ).map((sec) => (
                <button
                  key={sec}
                  type="button"
                  disabled={isRecording}
                  onClick={() => {
                    setDurationSec(sec);
                    playTimeRef.current = 0;
                    setCurrentSec(0);
                  }}
                  className={`rounded-md px-2.5 py-1.5 font-mono text-xs font-semibold transition-colors cursor-pointer ${
                    durationSec === sec
                      ? 'bg-sky-400 text-slate-950'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {sec}s
                </button>
              ))}
            </div>

            {/* Aspect ratio selector */}
            <div className="inline-flex items-center rounded-lg border border-slate-800 bg-slate-950 p-1">
              {(['16:9', '9:16'] as const).map((mode) => (
                <button
                  key={mode}
                  type="button"
                  disabled={isRecording}
                  onClick={() => setAspect(mode)}
                  className={`rounded-md px-3 py-1.5 font-mono text-xs font-semibold transition-colors cursor-pointer ${
                    aspect === mode
                      ? 'bg-emerald-500 text-slate-950'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {mode === '16:9'
                    ? videoMode === 'dashboard_tour'
                      ? '16:9 Desktop App'
                      : '16:9 X / YouTube'
                    : videoMode === 'dashboard_tour'
                    ? '9:16 Mobile App'
                    : '9:16 Reels / Status'}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Video Type Switcher (3 Modes) */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
          <button
            type="button"
            disabled={isRecording}
            onClick={() => handleSwitchMode('dashboard_tour')}
            className={`flex items-center gap-3 rounded-xl border px-4 py-3 text-left transition-colors cursor-pointer ${
              videoMode === 'dashboard_tour'
                ? 'border-emerald-400/70 bg-emerald-500/12 text-white'
                : 'border-slate-800 bg-slate-950/70 text-slate-300 hover:border-slate-700'
            }`}
          >
            <Monitor className="h-5 w-5 text-emerald-400 shrink-0" />
            <div>
              <p className="font-display text-sm font-bold">
                Real App Dashboard Tour (60s)
              </p>
              <p className="text-[11px] text-slate-400">
                1-min walkthrough of the real sidebar, pitch, Live BPS, AI Planner, Sim, Price Radar &amp; Copilot
              </p>
            </div>
          </button>

          <button
            type="button"
            disabled={isRecording}
            onClick={() => handleSwitchMode('fpl_id_tutorial')}
            className={`flex items-center gap-3 rounded-xl border px-4 py-3 text-left transition-colors cursor-pointer ${
              videoMode === 'fpl_id_tutorial'
                ? 'border-emerald-400/70 bg-emerald-500/12 text-white'
                : 'border-slate-800 bg-slate-950/70 text-slate-300 hover:border-slate-700'
            }`}
          >
            <HelpCircle className="h-5 w-5 text-sky-400 shrink-0" />
            <div>
              <p className="font-display text-sm font-bold">
                How to Find Your FPL ID (30s)
              </p>
              <p className="text-[11px] text-slate-400">
                New-user guide: fantasy.premierleague.com → Points → /entry/ ID
              </p>
            </div>
          </button>

          <button
            type="button"
            disabled={isRecording}
            onClick={() => handleSwitchMode('full_tour')}
            className={`flex items-center gap-3 rounded-xl border px-4 py-3 text-left transition-colors cursor-pointer ${
              videoMode === 'full_tour'
                ? 'border-emerald-400/70 bg-emerald-500/12 text-white'
                : 'border-slate-800 bg-slate-950/70 text-slate-300 hover:border-slate-700'
            }`}
          >
            <Sparkles className="h-5 w-5 text-amber-400 shrink-0" />
            <div>
              <p className="font-display text-sm font-bold">
                Highlight Promo Reel (35s–45s)
              </p>
              <p className="text-[11px] text-slate-400">
                High-impact motion promo cards built for TikTok, Reels &amp; X ads
              </p>
            </div>
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Left 5 cols: Live Canvas Stage & Playback */}
        <div className="lg:col-span-5 oracle-panel rounded-2xl border border-slate-800/90 p-4 space-y-3">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span className="font-mono">
              {aspect === '9:16' ? '720×1280 · 30fps' : '1280×720 · 30fps'}
            </span>
            <span className="font-mono tabular-nums text-emerald-300">
              {currentSec.toFixed(1)}s / {durationSec}.0s
            </span>
          </div>

          <div className="flex justify-center rounded-xl border border-slate-800 bg-[#04070E] p-3">
            <canvas
              ref={canvasRef}
              width={canvasDims.width}
              height={canvasDims.height}
              className={
                aspect === '9:16'
                  ? 'w-full max-w-[280px] aspect-[9/16] rounded-xl border border-slate-800/90 shadow-2xl'
                  : 'w-full aspect-video rounded-xl border border-slate-800/90 shadow-2xl'
              }
            />
          </div>

          {/* Scrub & Play Controls */}
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={isRecording}
              onClick={() => setIsPlaying((p) => !p)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 hover:bg-slate-800 px-3 py-1.5 text-xs font-medium text-white cursor-pointer"
            >
              {isPlaying ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
              {isPlaying ? 'Pause' : 'Play'}
            </button>
            <button
              type="button"
              disabled={isRecording}
              onClick={() => {
                playTimeRef.current = 0;
                setCurrentSec(0);
                setIsPlaying(true);
              }}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-900 hover:bg-slate-800 px-2.5 py-1.5 text-xs text-slate-300 cursor-pointer"
              title="Restart preview"
            >
              <RotateCcw className="h-3.5 w-3.5" />
            </button>
            <input
              type="range"
              min={0}
              max={durationSec}
              step={0.1}
              disabled={isRecording}
              value={Math.min(durationSec, currentSec)}
              onChange={(e) => {
                const v = Number(e.target.value);
                playTimeRef.current = v;
                setCurrentSec(v);
              }}
              aria-label="Scrub video timeline"
              className="flex-1 accent-emerald-400 cursor-pointer"
            />
          </div>

          {/* Scene Quick Jump Strip */}
          <div className="grid grid-cols-3 gap-1.5">
            {chapters.map((ch, idx) => (
              <button
                key={ch.id}
                type="button"
                disabled={isRecording}
                onClick={() => {
                  const target = ch.startFrac * durationSec + 0.4;
                  playTimeRef.current = target;
                  setCurrentSec(target);
                }}
                className={`rounded-md border px-2 py-1 text-[10px] font-mono font-semibold truncate transition-colors cursor-pointer ${
                  activeSceneIdx === idx
                    ? 'border-emerald-400/60 bg-emerald-500/15 text-emerald-300'
                    : 'border-slate-800 bg-slate-950/70 text-slate-400 hover:text-slate-200'
                }`}
              >
                0{ch.id} {ch.short}
              </button>
            ))}
          </div>

          {/* Primary Record & Download CTA */}
          <button
            type="button"
            disabled={isRecording}
            onClick={handleRecordAndDownload}
            className="flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-emerald-400 to-sky-400 hover:brightness-110 px-4 py-3 text-sm font-bold text-slate-950 shadow-lg shadow-emerald-500/20 transition-all disabled:opacity-75 cursor-pointer"
          >
            <Film className="h-4 w-4" />
            {isRecording
              ? `Rendering ${durationSec}s Video... ${recordProgress}%`
              : `Record & Download ${durationSec}s ${
                  videoMode === 'dashboard_tour'
                    ? 'Real Dashboard Tour'
                    : videoMode === 'fpl_id_tutorial'
                    ? 'FPL ID Guide'
                    : 'Promo Video'
                }`}
          </button>

          {recordError && (
            <p className="rounded-lg border border-rose-500/35 bg-rose-500/10 px-3 py-2 text-xs text-rose-200">
              {recordError}
            </p>
          )}

          {recordedUrl && !isRecording && (
            <div className="rounded-xl border border-emerald-500/35 bg-emerald-500/10 p-3 space-y-2">
              <div className="flex items-center justify-between text-xs text-emerald-200">
                <span className="font-semibold">
                  {durationSec}s Video ready (.{recordedExt})
                </span>
                <a
                  href={recordedUrl}
                  download={`fpl-oracle-${
                    videoMode === 'dashboard_tour'
                      ? 'real-app-dashboard-tour'
                      : videoMode === 'fpl_id_tutorial'
                      ? 'how-to-find-fpl-id'
                      : 'full-feature-tour'
                  }-${durationSec}s-${aspect === '9:16' ? 'vertical' : 'landscape'}.${recordedExt}`}
                  className="inline-flex items-center gap-1 rounded-md bg-emerald-400 px-2.5 py-1 font-bold text-slate-950 hover:bg-emerald-300"
                >
                  <Download className="h-3.5 w-3.5" />
                  Download Again
                </a>
              </div>
              <video
                src={recordedUrl}
                controls
                playsInline
                className="w-full max-h-56 rounded-lg bg-black"
              />
            </div>
          )}
        </div>

        {/* Right 7 cols: Customization & Social Caption */}
        <div className="lg:col-span-7 space-y-4">
          {videoMode === 'full_tour' && (
            <div className="oracle-panel rounded-2xl border border-slate-800/90 p-5 space-y-3">
              <h3 className="font-display text-sm font-bold text-white flex items-center gap-1.5">
                <Sparkles className="h-4 w-4 text-emerald-400" />
                1. Pick a Viral Promo Angle
              </h3>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                {FULL_TOUR_PRESETS.map((preset) => (
                  <button
                    key={preset.id}
                    type="button"
                    disabled={isRecording}
                    onClick={() => applyPreset(preset)}
                    className={`rounded-xl border p-3 text-left transition-colors cursor-pointer ${
                      presetId === preset.id
                        ? 'border-emerald-400/70 bg-emerald-500/12 text-white'
                        : 'border-slate-800 bg-slate-950/70 text-slate-300 hover:border-slate-700'
                    }`}
                  >
                    <p className="font-display text-xs font-bold">{preset.label}</p>
                    <p className="mt-1 text-[11px] text-slate-400 line-clamp-2">{preset.hookMain}</p>
                  </button>
                ))}
              </div>
            </div>
          )}

          <div className="oracle-panel rounded-2xl border border-slate-800/90 p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="font-display text-sm font-bold text-white">
                {videoMode === 'dashboard_tour'
                  ? '1. Customize Dashboard Squad Name, Branding & Audio'
                  : videoMode === 'fpl_id_tutorial'
                  ? '1. Customize Tutorial Example & Branding'
                  : '2. Customize Text, Colors & Audio'}
              </h3>
              <button
                type="button"
                disabled={isRecording}
                onClick={() => setIncludeAudio((a) => !a)}
                className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium cursor-pointer ${
                  includeAudio
                    ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
                    : 'border-slate-700 bg-slate-900 text-slate-400'
                }`}
              >
                {includeAudio ? (
                  <>
                    <Volume2 className="h-3.5 w-3.5" />
                    Broadcast Beat: ON
                  </>
                ) : (
                  <>
                    <VolumeX className="h-3.5 w-3.5" />
                    Silent (Add TikTok Audio)
                  </>
                )}
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {videoMode === 'dashboard_tour' ? (
                <div>
                  <label className="block text-[11px] font-medium text-slate-400 mb-1">
                    Demo Squad Name Shown in Dashboard
                  </label>
                  <input
                    type="text"
                    value={demoTeamName}
                    onChange={(e) => setDemoTeamName(e.target.value)}
                    maxLength={24}
                    placeholder="Oracle XI"
                    className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs font-semibold text-white focus:border-emerald-400 focus:outline-none"
                  />
                </div>
              ) : videoMode === 'fpl_id_tutorial' ? (
                <div>
                  <label className="block text-[11px] font-medium text-slate-400 mb-1">
                    Example FPL ID Shown in Demo URL
                  </label>
                  <input
                    type="text"
                    value={sampleFplId}
                    onChange={(e) => setSampleFplId(e.target.value.replace(/[^\d]/g, '').slice(0, 9))}
                    placeholder="4829103"
                    className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 font-mono text-xs text-emerald-300 focus:border-emerald-400 focus:outline-none"
                  />
                </div>
              ) : (
                <div>
                  <label className="block text-[11px] font-medium text-slate-400 mb-1">
                    Opening Eyebrow Tag
                  </label>
                  <input
                    type="text"
                    value={hookTop}
                    onChange={(e) => setHookTop(e.target.value)}
                    maxLength={40}
                    className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white focus:border-emerald-400 focus:outline-none"
                  />
                </div>
              )}

              <div>
                <label className="block text-[11px] font-medium text-slate-400 mb-1">
                  Website / App Link on End-Card
                </label>
                <input
                  type="text"
                  value={brandUrl}
                  onChange={(e) => setBrandUrl(e.target.value)}
                  maxLength={50}
                  className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 font-mono text-xs text-emerald-300 focus:border-emerald-400 focus:outline-none"
                />
              </div>

              {videoMode === 'full_tour' && (
                <div className="sm:col-span-2">
                  <label className="block text-[11px] font-medium text-slate-400 mb-1">
                    Opening Hook Headline
                  </label>
                  <input
                    type="text"
                    value={hookMain}
                    onChange={(e) => setHookMain(e.target.value)}
                    maxLength={56}
                    className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs font-semibold text-white focus:border-emerald-400 focus:outline-none"
                  />
                </div>
              )}

              <div>
                <label className="block text-[11px] font-medium text-slate-400 mb-1">
                  End-Card CTA Title
                </label>
                <input
                  type="text"
                  value={ctaTitle}
                  onChange={(e) => setCtaTitle(e.target.value)}
                  maxLength={36}
                  className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white focus:border-emerald-400 focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-slate-400 mb-1">
                  End-Card Subtitle
                </label>
                <input
                  type="text"
                  value={ctaSub}
                  onChange={(e) => setCtaSub(e.target.value)}
                  maxLength={60}
                  className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white focus:border-emerald-400 focus:outline-none"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 pt-1">
              <span className="text-[11px] text-slate-400 mr-1">Color Theme:</span>
              {(['emerald', 'sky', 'gold'] as const).map((tKey) => (
                <button
                  key={tKey}
                  type="button"
                  onClick={() => setTheme(tKey)}
                  className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1 text-xs font-medium cursor-pointer ${
                    theme === tKey
                      ? 'border-white/50 bg-slate-800 text-white'
                      : 'border-slate-800 bg-slate-950 text-slate-400 hover:text-slate-200'
                  }`}
                >
                  <span
                    className="h-2.5 w-2.5 rounded-full"
                    style={{ backgroundColor: THEME_PALETTES[tKey].primary }}
                  />
                  {THEME_PALETTES[tKey].name}
                </button>
              ))}
            </div>
          </div>

          <div className="oracle-panel rounded-2xl border border-slate-800/90 p-5 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <h3 className="font-display text-sm font-bold text-white">
                Ready-to-Post WhatsApp / TikTok / X Caption
              </h3>
              <button
                type="button"
                onClick={handleCopyCaption}
                className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-500/35 bg-emerald-500/15 hover:bg-emerald-500/25 px-3 py-1.5 text-xs font-semibold text-emerald-300 cursor-pointer"
              >
                {copiedCaption ? (
                  <>
                    <Check className="h-3.5 w-3.5" />
                    Copied!
                  </>
                ) : (
                  <>
                    <Copy className="h-3.5 w-3.5" />
                    Copy Caption + Hashtags
                  </>
                )}
              </button>
            </div>
            <p className="rounded-xl border border-slate-800 bg-slate-950/80 p-3 text-xs leading-relaxed text-slate-300">
              {activeCaption}{' '}
              <span className="font-mono text-emerald-300">
                https://{brandUrl.replace(/^https?:\/\//i, '')}
              </span>{' '}
              <span className="text-sky-400">#FPL #FantasyPremierLeague #FPLTips #FPLCommunity</span>
            </p>
          </div>
        </div>
      </div>
    </section>
  );
};

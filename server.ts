import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import express from 'express';
import { GoogleGenAI } from '@google/genai';
import {
  FALLBACK_EVENTS,
  FALLBACK_FIXTURES,
  FALLBACK_PLAYERS,
  FALLBACK_TEAMS,
  buildFallbackManagerProfile,
} from './src/data/fallbackFplData.ts';
import { deriveSeasonLabel } from './src/utils/fplEngine.ts';
import type {
  BootstrapPayload,
  FPLEvent,
  FPLFixture,
  FPLPlayer,
  FPLTeam,
  ManagerLeagueSummary,
  ManagerProfile,
  MiniLeagueData,
  Position,
} from './src/types/fpl.ts';

dotenv.config();

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const app = express();
const PORT = Number(process.env.PORT) || 3000;

app.set('trust proxy', 1);
app.use(express.json({ limit: '4mb' }));

// Ephemeral HMAC signing key for Paystack sandbox receipts (never exposed to browser)
const SANDBOX_SIGNING_SECRET =
  process.env.PAYSTACK_SECRET_KEY || crypto.randomBytes(32).toString('hex');

// In-memory store of initialized sandbox payment references for strict verification
interface PendingOrder {
  reference: string;
  planId: 'monthly' | 'season';
  planName: string;
  amountNgn: number;
  email: string;
  channel: 'Card' | 'Bank Transfer' | 'USSD' | 'Apple / Google Pay';
  createdAt: number;
  signature: string;
}
const pendingSandboxOrders = new Map<string, PendingOrder>();

// Allowed official FPL API host (prevents SSRF)
const FPL_API_BASE = 'https://fantasy.premierleague.com/api';

// Short-lived cache for bootstrap-static & fixtures (5 minutes)
let bootstrapCache: { data: BootstrapPayload; expiresAt: number } | null = null;

const POS_BY_TYPE: Record<number, Position> = {
  1: 'GKP',
  2: 'DEF',
  3: 'MID',
  4: 'FWD',
};

async function fetchJsonWithTimeout(url: string, timeoutMs = 6500): Promise<unknown> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: {
        'User-Agent': 'FPL-Oracle-Analytics/1.0',
        Accept: 'application/json',
      },
    });
    if (!res.ok) throw new Error(`Upstream HTTP ${res.status}`);
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

async function getBootstrapData(forceRefresh = false): Promise<BootstrapPayload> {
  if (!forceRefresh && bootstrapCache && Date.now() < bootstrapCache.expiresAt) {
    return bootstrapCache.data;
  }

  try {
    // Live FPL API plug-in point: bootstrap-static + fixtures
    const [rawBoot, rawFix] = await Promise.all([
      fetchJsonWithTimeout(`${FPL_API_BASE}/bootstrap-static/`),
      fetchJsonWithTimeout(`${FPL_API_BASE}/fixtures/`),
    ]);

    const boot = rawBoot as {
      events?: Array<Record<string, unknown>>;
      teams?: Array<Record<string, unknown>>;
      elements?: Array<Record<string, unknown>>;
    };
    const fixList = Array.isArray(rawFix) ? (rawFix as Array<Record<string, unknown>>) : [];

    if (!Array.isArray(boot.events) || !Array.isArray(boot.teams) || !Array.isArray(boot.elements)) {
      throw new Error('Malformed bootstrap-static payload');
    }

    const events: FPLEvent[] = boot.events.map((e) => ({
      id: Number(e.id),
      name: String(e.name ?? `Gameweek ${e.id}`),
      deadlineTime: String(e.deadline_time ?? ''),
      isCurrent: Boolean(e.is_current),
      isNext: Boolean(e.is_next),
      finished: Boolean(e.finished),
      averageEntryScore: Number(e.average_entry_score ?? 0),
      highestScore: Number(e.highest_score ?? 0),
    }));

    const teams: FPLTeam[] = boot.teams.map((t) => ({
      id: Number(t.id),
      name: String(t.name ?? ''),
      shortName: String(t.short_name ?? ''),
      strength: Number(t.strength ?? 3),
      strengthAttackHome: Number(t.strength_attack_home ?? 1150),
      strengthAttackAway: Number(t.strength_attack_away ?? 1120),
      strengthDefenceHome: Number(t.strength_defence_home ?? 1150),
      strengthDefenceAway: Number(t.strength_defence_away ?? 1120),
    }));

    const currentEv = events.find((e) => e.isCurrent) ?? events.find((e) => !e.finished) ?? events[0];
    const nextEv = events.find((e) => e.isNext) ?? events.find((e) => e.id === (currentEv?.id ?? 1) + 1) ?? currentEv;

    // Fetch live event stats for current GW so live points, minutes & BPS are accurate
    let liveElementsMap = new Map<number, Record<string, unknown>>();
    try {
      const rawLive = (await fetchJsonWithTimeout(
        `${FPL_API_BASE}/event/${currentEv.id}/live/`
      )) as { elements?: Array<{ id: number; stats: Record<string, unknown> }> };
      if (Array.isArray(rawLive.elements)) {
        liveElementsMap = new Map(rawLive.elements.map((el) => [Number(el.id), el.stats ?? {}]));
      }
    } catch {
      // Live stats optional if between seasons
    }

    const players: FPLPlayer[] = boot.elements.map((el) => {
      const id = Number(el.id);
      const elementType = Math.max(1, Math.min(4, Number(el.element_type ?? 3))) as 1 | 2 | 3 | 4;
      const formVal = Number.parseFloat(String(el.form ?? '0')) || 0;
      const epNextVal = Number.parseFloat(String(el.ep_next ?? '0')) || 0;
      const liveStats = liveElementsMap.get(id);
      const netTransfers = Number(el.transfers_in_event ?? 0) - Number(el.transfers_out_event ?? 0);
      const prob = Math.max(-99, Math.min(99, Math.round(netTransfers / 1500)));

      return {
        id,
        webName: String(el.web_name ?? 'Unknown'),
        fullName: `${String(el.first_name ?? '')} ${String(el.second_name ?? '')}`.trim(),
        teamId: Number(el.team ?? 1),
        position: POS_BY_TYPE[elementType],
        elementType,
        price: Number((Number(el.now_cost ?? 50) / 10).toFixed(1)),
        selectedByPercent: Number.parseFloat(String(el.selected_by_percent ?? '0')) || 0,
        totalPoints: Number(el.total_points ?? 0),
        form: Number(formVal.toFixed(1)),
        epNext: Number(epNextVal.toFixed(1)),
        xPts: Number(((epNextVal * 0.72) + (formVal * 0.28)).toFixed(1)),
        xG: Number.parseFloat(String(el.expected_goals ?? '0')) || 0,
        xA: Number.parseFloat(String(el.expected_assists ?? '0')) || 0,
        bps: Number(liveStats?.bps ?? el.bps ?? 0),
        minutes: Number(liveStats?.minutes ?? 0),
        livePoints: Number(liveStats?.total_points ?? el.event_points ?? 0),
        provisionalBonus: Number(liveStats?.bonus ?? 0),
        goalsScored: Number(el.goals_scored ?? 0),
        assists: Number(el.assists ?? 0),
        cleanSheets: Number(el.clean_sheets ?? 0),
        saves: Number(el.saves ?? 0),
        yellowCards: Number(el.yellow_cards ?? 0),
        redCards: Number(el.red_cards ?? 0),
        transfersInEvent: Number(el.transfers_in_event ?? 0),
        transfersOutEvent: Number(el.transfers_out_event ?? 0),
        priceChangeProbability: prob,
        status: (['a', 'd', 'i', 's', 'u'].includes(String(el.status))
          ? String(el.status)
          : 'a') as FPLPlayer['status'],
        news: String(el.news ?? ''),
        chanceOfPlayingNextRound:
          el.chance_of_playing_next_round === null || el.chance_of_playing_next_round === undefined
            ? el.status === 'a'
              ? 100
              : null
            : Number(el.chance_of_playing_next_round),
        penaltiesOrder: el.penalties_order ? Number(el.penalties_order) : null,
        directFreekicksOrder: el.direct_freekicks_order ? Number(el.direct_freekicks_order) : null,
        cornersOrder: el.corners_and_indirect_freekicks_order
          ? Number(el.corners_and_indirect_freekicks_order)
          : null,
      };
    });

    const fixtures: FPLFixture[] = fixList
      .filter((f) => f.event !== null && f.event !== undefined)
      .map((f) => ({
        id: Number(f.id),
        event: Number(f.event),
        teamH: Number(f.team_h),
        teamA: Number(f.team_a),
        teamHDifficulty: Math.max(1, Math.min(5, Number(f.team_h_difficulty ?? 3))) as 1 | 2 | 3 | 4 | 5,
        teamADifficulty: Math.max(1, Math.min(5, Number(f.team_a_difficulty ?? 3))) as 1 | 2 | 3 | 4 | 5,
        started: Boolean(f.started),
        finished: Boolean(f.finished),
        finishedProvisional: Boolean(f.finished_provisional),
        minutes: Number(f.minutes ?? 0),
        teamHScore: f.team_h_score === null || f.team_h_score === undefined ? null : Number(f.team_h_score),
        teamAScore: f.team_a_score === null || f.team_a_score === undefined ? null : Number(f.team_a_score),
        kickoffTime: String(f.kickoff_time ?? ''),
      }));

    const payload: BootstrapPayload = {
      seasonLabel: deriveSeasonLabel(events),
      currentGw: currentEv?.id ?? 1,
      nextGw: nextEv?.id ?? Math.min(38, (currentEv?.id ?? 1) + 1),
      events,
      teams,
      players,
      fixtures,
      isLiveApi: true,
      lastUpdated: new Date().toISOString(),
    };

    bootstrapCache = { data: payload, expiresAt: Date.now() + 45 * 1000 };
    return payload;
  } catch {
    // Graceful offline / sandbox fallback so app works immediately out of the box
    const fallback: BootstrapPayload = {
      seasonLabel: deriveSeasonLabel(FALLBACK_EVENTS),
      currentGw: 29,
      nextGw: 30,
      events: FALLBACK_EVENTS,
      teams: FALLBACK_TEAMS,
      players: FALLBACK_PLAYERS,
      fixtures: FALLBACK_FIXTURES,
      isLiveApi: false,
      lastUpdated: new Date().toISOString(),
    };
    bootstrapCache = { data: fallback, expiresAt: Date.now() + 30 * 1000 };
    return fallback;
  }
}

// ---------------------------------------------------------------------------
// 1. FPL API PROXY ROUTES
// ---------------------------------------------------------------------------
app.get('/api/fpl/bootstrap', async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const force = req.query.force === '1' || req.query.force === 'true';
  const data = await getBootstrapData(force);
  res.json(data);
});

async function fetchClassicLeagueStandings(
  leagueId: number,
  currentGw: number,
  fallbackCaptainId = 0,
  fallbackName = 'Mini-League'
): Promise<MiniLeagueData | null> {
  const standings = (await fetchJsonWithTimeout(
    `${FPL_API_BASE}/leagues-classic/${leagueId}/standings/?page_standings=1`,
    7000
  )) as {
    league?: { id?: number; name?: string };
    standings?: { results?: Array<Record<string, unknown>> };
  };

  const rawResults = standings.standings?.results ?? [];
  if (rawResults.length === 0) return null;

  const topResults = rawResults.slice(0, 12);
  const rivals = await Promise.all(
    topResults.map(async (r) => {
      const rid = Number(r.entry);
      const baseRow = {
        entryId: rid,
        managerName: String(r.player_name ?? 'Manager'),
        teamName: String(r.entry_name ?? 'FPL XI'),
        rank: Number(r.rank ?? 1),
        lastRank: Number(r.last_rank ?? r.rank ?? 1),
        gwPoints: Number(r.event_total ?? 0),
        totalPoints: Number(r.total ?? 0),
      };
      try {
        const rp = (await fetchJsonWithTimeout(
          `${FPL_API_BASE}/entry/${rid}/event/${currentGw}/picks/`,
          3500
        )) as {
          active_chip?: string | null;
          picks?: Array<{ element: number; position: number; is_captain: boolean }>;
        };
        const rPicks = rp.picks ?? [];
        const cap = rPicks.find((pk) => pk.is_captain);
        return {
          ...baseRow,
          activeChip: rp.active_chip ?? null,
          captainId: cap ? Number(cap.element) : fallbackCaptainId,
          starterIds: rPicks.filter((pk) => pk.position <= 11).map((pk) => Number(pk.element)),
        };
      } catch {
        // Keep real standings row even if individual rival picks endpoint timed out
        return {
          ...baseRow,
          activeChip: null,
          captainId: fallbackCaptainId,
          starterIds: [] as number[],
        };
      }
    })
  );

  return {
    id: Number(standings.league?.id ?? leagueId),
    name: String(standings.league?.name ?? fallbackName),
    managerCount: rawResults.length,
    rivals,
  };
}

app.get('/api/fpl/league/:leagueId', async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const rawLeagueId = String(req.params.leagueId ?? '').trim();
  if (!/^\d{1,10}$/.test(rawLeagueId)) {
    res.status(400).json({ error: 'Invalid numeric League ID.' });
    return;
  }
  const leagueId = Number.parseInt(rawLeagueId, 10);
  const bootstrap = await getBootstrapData();

  if (!bootstrap.isLiveApi) {
    const fb = buildFallbackManagerProfile(123456);
    const matched = fb.leagues.find((l) => l.id === leagueId);
    res.json({
      miniLeague: {
        ...fb.miniLeague,
        id: leagueId,
        name: matched?.name ?? `Mini-League #${leagueId}`,
      },
      isLive: false,
    });
    return;
  }

  try {
    const leagueData = await fetchClassicLeagueStandings(
      leagueId,
      bootstrap.currentGw,
      0,
      `League #${leagueId}`
    );
    if (!leagueData) {
      res.status(404).json({ error: 'No standings found for this league yet.' });
      return;
    }
    res.json({ miniLeague: leagueData, isLive: true });
  } catch {
    res.status(502).json({ error: 'Could not reach official FPL league standings. Please try again.' });
  }
});

app.get('/api/fpl/manager/:id', async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const rawId = String(req.params.id ?? '').trim();
  if (!/^\d{1,10}$/.test(rawId)) {
    res.status(400).json({ error: 'Please enter a valid numeric FPL Manager ID (1–10 digits).' });
    return;
  }
  const managerId = Number.parseInt(rawId, 10);
  const bootstrap = await getBootstrapData();

  // Demo IDs always resolve cleanly if offline or if upstream fails
  if (!bootstrap.isLiveApi || [123456, 482910, 777777].includes(managerId)) {
    if (!bootstrap.isLiveApi) {
      res.json(buildFallbackManagerProfile(managerId));
      return;
    }
  }

  try {
    const entry = (await fetchJsonWithTimeout(`${FPL_API_BASE}/entry/${managerId}/`)) as Record<
      string,
      unknown
    >;
    const picksPayload = (await fetchJsonWithTimeout(
      `${FPL_API_BASE}/entry/${managerId}/event/${bootstrap.currentGw}/picks/`
    )) as {
      active_chip?: string | null;
      entry_history?: Record<string, unknown>;
      picks?: Array<Record<string, unknown>>;
    };

    const picks = (picksPayload.picks ?? []).map((p) => ({
      playerId: Number(p.element),
      position: Number(p.position),
      multiplier: Number(p.multiplier ?? 1) as 0 | 1 | 2 | 3,
      isCaptain: Boolean(p.is_captain),
      isViceCaptain: Boolean(p.is_vice_captain),
    }));

    const eh = picksPayload.entry_history ?? {};
    const fallbackProfile = buildFallbackManagerProfile(managerId);
    const classicLeagues = ((entry.leagues as Record<string, unknown> | undefined)?.classic ??
      []) as Array<Record<string, unknown>>;

    // Preserve ALL leagues the manager belongs to (Private Mini-Leagues first, then Public/Overall)
    const seenLeagueIds = new Set<number>();
    const allLeagues: ManagerLeagueSummary[] = [];
    for (const l of classicLeagues) {
      const lid = Number(l.id ?? 0);
      if (!lid || seenLeagueIds.has(lid)) continue;
      seenLeagueIds.add(lid);
      allLeagues.push({
        id: lid,
        name: String(l.name ?? `League #${lid}`),
        leagueType: l.league_type === 'x' ? 'private' : 'public',
        rank: Number(l.entry_rank ?? 0),
        lastRank: Number(l.entry_last_rank ?? l.entry_rank ?? 0),
        entryCount:
          l.rank_count === null || l.rank_count === undefined ? null : Number(l.rank_count),
      });
    }
    allLeagues.sort((a, b) => {
      if (a.leagueType !== b.leagueType) return a.leagueType === 'private' ? -1 : 1;
      return a.name.localeCompare(b.name);
    });

    const primaryLeague = allLeagues.find((l) => l.leagueType === 'private') ?? allLeagues[0];

    // Load live standings for the primary league (user can switch to any other league on demand)
    let miniLeague = fallbackProfile.miniLeague;
    if (primaryLeague) {
      try {
        const fetched = await fetchClassicLeagueStandings(
          primaryLeague.id,
          bootstrap.currentGw,
          picks[0]?.playerId ?? 0,
          primaryLeague.name
        );
        if (fetched) {
          miniLeague = fetched;
        }
      } catch {
        // Keep realistic mini-league structure if standings endpoint is rate-limited
      }
    }

    const profile: ManagerProfile = {
      id: managerId,
      managerName: `${String(entry.player_first_name ?? '')} ${String(entry.player_last_name ?? '')}`.trim() || `Manager #${managerId}`,
      teamName: String(entry.name ?? `FPL Squad #${managerId}`),
      overallRank: Number(eh.overall_rank ?? entry.summary_overall_rank ?? 0),
      lastOverallRank: Number(eh.overall_rank ?? entry.summary_overall_rank ?? 0),
      overallPoints: Number(eh.total_points ?? entry.summary_overall_points ?? 0),
      gameweekPoints: Number(eh.points ?? entry.summary_event_points ?? 0),
      teamValue: Number((Number(eh.value ?? 1000) / 10).toFixed(1)),
      bank: Number((Number(eh.bank ?? 0) / 10).toFixed(1)),
      freeTransfers: 1,
      activeChip: picksPayload.active_chip ?? null,
      picks: picks.length === 15 ? picks : fallbackProfile.picks,
      miniLeague,
      leagues: allLeagues.length > 0 ? allLeagues : fallbackProfile.leagues,
      isLiveSynced: true,
    };

    res.json(profile);
  } catch {
    res.json(buildFallbackManagerProfile(managerId));
  }
});

app.get('/api/fpl/manager/:id/history', async (req, res) => {
  const rawId = String(req.params.id ?? '').trim();
  if (!/^\d{1,10}$/.test(rawId)) {
    res.status(400).json({ error: 'Invalid numeric FPL Manager ID.' });
    return;
  }
  const managerId = Number.parseInt(rawId, 10);
  const bootstrap = await getBootstrapData();
  const avgByGw = new Map(bootstrap.events.map((e) => [e.id, e.averageEntryScore || 54]));

  const buildFallbackHistory = () => {
    const entries = [];
    let total = 0;
    let rank = 485000 - ((managerId * 17) % 120000);
    const maxGw = Math.max(1, Math.min(bootstrap.currentGw, 38));
    for (let gw = 1; gw <= maxGw; gw++) {
      const avg = avgByGw.get(gw) ?? 54;
      const seed = ((managerId * 31 + gw * 17) % 38) - 10;
      const chip = gw === 6 ? 'wildcard' : gw === 24 ? '3xc' : null;
      const chipBonus = chip === '3xc' ? 18 : chip === 'wildcard' ? 14 : 0;
      const pts = Math.max(28, avg + seed + chipBonus);
      const hit = gw === 12 || gw === 21 ? 4 : 0;
      const bench = (managerId + gw * 5) % 15;
      total += pts - hit;
      const rankSwing = (pts - avg) * -3200;
      rank = Math.max(4200, Math.round(rank * 0.88 + rankSwing));
      entries.push({
        event: gw,
        points: pts,
        averagePoints: avg,
        totalPoints: total,
        overallRank: rank,
        pointsOnBench: bench,
        transfersCost: hit,
        chipPlayed: chip,
      });
    }
    return entries;
  };

  if (!bootstrap.isLiveApi) {
    res.json({ history: buildFallbackHistory(), isLive: false });
    return;
  }

  try {
    const raw = (await fetchJsonWithTimeout(`${FPL_API_BASE}/entry/${managerId}/history/`)) as {
      current?: Array<Record<string, unknown>>;
      chips?: Array<{ event: number; name: string }>;
    };
    if (!Array.isArray(raw.current) || raw.current.length === 0) {
      throw new Error('No live history');
    }
    const chipByGw = new Map((raw.chips ?? []).map((c) => [Number(c.event), String(c.name)]));
    const history = raw.current.map((row) => {
      const ev = Number(row.event);
      return {
        event: ev,
        points: Number(row.points ?? 0),
        averagePoints: avgByGw.get(ev) ?? 54,
        totalPoints: Number(row.total_points ?? 0),
        overallRank: Number(row.overall_rank ?? 0),
        pointsOnBench: Number(row.points_on_bench ?? 0),
        transfersCost: Number(row.event_transfers_cost ?? 0),
        chipPlayed: chipByGw.get(ev) ?? null,
      };
    });
    res.json({ history, isLive: true });
  } catch {
    res.json({ history: buildFallbackHistory(), isLive: false });
  }
});

// ---------------------------------------------------------------------------
// 2. GEMINI-POWERED FPL COPILOT (SERVER-SIDE ONLY)
// ---------------------------------------------------------------------------
const geminiAi = process.env.GEMINI_API_KEY
  ? new GoogleGenAI({
      apiKey: process.env.GEMINI_API_KEY,
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    })
  : null;

app.post('/api/copilot', async (req, res) => {
  const { prompt, squadContext } = req.body as {
    prompt?: unknown;
    squadContext?: unknown;
  };

  if (typeof prompt !== 'string' || prompt.trim().length < 2 || prompt.length > 1000) {
    res.status(400).json({ error: 'Please enter a valid question (2–1000 characters).' });
    return;
  }

  if (!geminiAi) {
    res.status(503).json({
      error:
        'Gemini API key is not configured on the server. Please add GEMINI_API_KEY in Settings > Secrets.',
    });
    return;
  }

  const contextStr =
    typeof squadContext === 'string' ? squadContext.slice(0, 4000) : 'No squad context provided.';

  try {
    const interaction = await geminiAi.interactions.create({
      model: 'gemini-4-hydrogen',
      input: `Manager Question: ${prompt.trim()}\n\nCurrent Squad & Gameweek Context:\n${contextStr}`,
      system_instruction:
        'You are FPL Oracle Copilot, a sharp, concise Fantasy Premier League data analyst. Give concrete, data-backed recommendations using the manager squad context provided (expected points xPts to 1 decimal place, fixture difficulty, injuries/suspensions, set-piece takers, and BGW/DGW chip timing). Keep responses structured in 3–5 concise bullet points plus a clear 1-line verdict. Never fabricate scores that contradict the provided context.',
      generation_config: {
        thinking_level: 'low',
      },
      store: false,
    });

    const reply = interaction.output_text?.trim();
    if (!reply) {
      res.status(502).json({ error: 'Copilot returned an empty response. Please try again.' });
      return;
    }

    res.json({ reply });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to reach Gemini API';
    res.status(502).json({
      error: `FPL Copilot could not complete the request: ${message}`,
    });
  }
});

// ---------------------------------------------------------------------------
// 3. PAYSTACK (+ STRIPE-READY) PAYMENT ROUTES
// ---------------------------------------------------------------------------
const PLANS: Record<'monthly' | 'season', { name: string; amountNgn: number; amountUsdCents: number; billingTerms: string }> = {
  monthly: {
    name: 'FPL Oracle Pro — Monthly Pass',
    amountNgn: 1000,
    amountUsdCents: 299,
    billingTerms: '₦1,000 billed monthly · Cancel anytime with 1 click',
  },
  season: {
    name: 'FPL Oracle Pro — Full Season Pass',
    amountNgn: 6500,
    amountUsdCents: 1499,
    billingTerms: '₦6,500 one-time payment · Valid through GW 38 · No auto-renewal',
  },
};

interface VerifiedReceiptRecord {
  reference: string;
  planId: 'monthly' | 'season';
  planName: string;
  amountNgn: number;
  currency: 'NGN';
  email: string;
  channel: 'Card' | 'Bank Transfer' | 'USSD' | 'Apple / Google Pay' | 'Direct Bank Transfer';
  merchantName: string;
  paidAt: string;
  mode: 'live' | 'test';
  billingTerms: string;
  whatsappAccessUrl?: string;
  bookingUrl?: string;
}

interface StoredTransferClaim {
  claimId: string;
  claimToken: string;
  planId: 'monthly' | 'season';
  planName: string;
  amountNgn: number;
  fullName: string;
  email: string;
  whatsappNumber: string;
  senderAccountName: string;
  bankUsed: string;
  receiptFileName?: string;
  receiptDataUrl?: string;
  status: 'pending_verification' | 'confirmed' | 'rejected';
  decisionNote?: string;
  submittedAt: string;
  decidedAt?: string;
  verifiedReceipt?: VerifiedReceiptRecord;
}

interface StoredUserAccount {
  id: string;
  email: string;
  fullName: string;
  passwordSalt: string;
  passwordHashHex: string;
  role: 'admin' | 'manager';
  fplManagerId: number | null;
  fplTeamName: string | null;
  fplManagerName: string | null;
  isPro: boolean;
  proPlanName: string | null;
  createdAt: string;
}

const verifiedReceipts = new Map<string, VerifiedReceiptRecord>();
const directTransferClaims = new Map<string, StoredTransferClaim>();
const usersById = new Map<string, StoredUserAccount>();
const userIdByEmail = new Map<string, string>();

const DEFAULT_ADMIN_EMAIL = 'dahagames72@gmail.com';
const AUTH_SESSION_SECRET = crypto.randomBytes(32).toString('hex');

function getConfiguredAdminEmails(): string[] {
  const raw = (process.env.ADMIN_EMAIL || DEFAULT_ADMIN_EMAIL).trim();
  const list = raw
    .split(',')
    .map((e) => e.trim().toLowerCase())
    .filter((e) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e));
  return list.length > 0 ? list : [DEFAULT_ADMIN_EMAIL];
}

function isAdminEmail(email: string): boolean {
  return getConfiguredAdminEmails().includes(email.trim().toLowerCase());
}

function toSafeAuthUser(user: StoredUserAccount) {
  return {
    id: user.id,
    email: user.email,
    fullName: user.fullName,
    role: user.role,
    fplManagerId: user.fplManagerId,
    fplTeamName: user.fplTeamName,
    fplManagerName: user.fplManagerName,
    isPro: user.isPro,
    proPlanName: user.proPlanName,
    createdAt: user.createdAt,
  };
}

function signUserBearerToken(user: StoredUserAccount): string {
  const payload = Buffer.from(
    JSON.stringify({
      sub: user.id,
      email: user.email,
      role: user.role,
      exp: Date.now() + 24 * 60 * 60 * 1000,
    }),
    'utf8'
  ).toString('base64url');
  const sig = crypto
    .createHmac('sha256', AUTH_SESSION_SECRET)
    .update(payload)
    .digest('base64url');
  return `${payload}.${sig}`;
}

function getAuthenticatedUser(authHeader: string | undefined): StoredUserAccount | null {
  if (!authHeader || !authHeader.startsWith('Bearer ')) return null;
  const token = authHeader.slice(7).trim();
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [encoded, providedSig] = parts;
  const expectedSig = crypto
    .createHmac('sha256', AUTH_SESSION_SECRET)
    .update(encoded)
    .digest('base64url');
  const a = Buffer.from(providedSig);
  const b = Buffer.from(expectedSig);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as {
      sub?: string;
      exp?: number;
    };
    if (!parsed.sub || typeof parsed.exp !== 'number' || Date.now() >= parsed.exp) return null;
    const user = usersById.get(parsed.sub);
    if (!user) return null;
    // Always sync admin role against current ADMIN_EMAIL env var
    if (isAdminEmail(user.email)) {
      user.role = 'admin';
      user.isPro = true;
      user.proPlanName = user.proPlanName ?? 'Admin Full Access';
    }
    return user;
  } catch {
    return null;
  }
}

function upgradeUserByEmail(email: string, planName: string) {
  const uid = userIdByEmail.get(email.trim().toLowerCase());
  if (!uid) return;
  const user = usersById.get(uid);
  if (!user) return;
  user.isPro = true;
  user.proPlanName = planName;
}

// Merchant Admin Verification Desk auth (env passcode overrides claimed first-run scrypt hash)
const ADMIN_TOKEN_SECRET = crypto.randomBytes(32).toString('hex');
let claimedAdminCredential: { salt: string; hashHex: string } | null = null;

function sanitizeWhatsappDigits(raw: string | undefined): string {
  const digits = String(raw ?? '').replace(/\D/g, '');
  return digits.length >= 10 && digits.length <= 15 ? digits : '';
}

function sanitizeHttpsUrl(raw: string | undefined): string {
  if (!raw) return '';
  try {
    const parsed = new URL(raw.trim());
    if (parsed.protocol === 'https:') {
      return parsed.toString();
    }
  } catch {
    // Ignore invalid URL
  }
  return '';
}

function getCorporateBankDetails() {
  return {
    bankName: (process.env.MERCHANT_BANK_NAME || 'Moniepoint MFB').trim(),
    accountNumber: (process.env.MERCHANT_ACCOUNT_NUMBER || '8029145620').trim(),
    accountName: (process.env.MERCHANT_ACCOUNT_NAME || 'FPL Oracle Analytics Ltd').trim(),
  };
}

function buildVerifiedAccessLinks(reference: string, planName: string, email: string): {
  whatsappAccessUrl?: string;
  bookingUrl?: string;
} {
  const waDigits = sanitizeWhatsappDigits(process.env.MERCHANT_WHATSAPP_NUMBER);
  const bookingUrl = sanitizeHttpsUrl(process.env.MERCHANT_BOOKING_URL);
  const links: { whatsappAccessUrl?: string; bookingUrl?: string } = {};

  if (waDigits) {
    const msg = `Hello FPL Oracle, my payment is verified! Plan: ${planName} | Ref: ${reference} | Email: ${email}`;
    links.whatsappAccessUrl = `https://wa.me/${waDigits}?text=${encodeURIComponent(msg)}`;
  }
  if (bookingUrl) {
    links.bookingUrl = bookingUrl;
  }
  return links;
}

function signAdminBearerToken(): string {
  const payload = Buffer.from(
    JSON.stringify({ role: 'merchant_admin', exp: Date.now() + 12 * 60 * 60 * 1000 }),
    'utf8'
  ).toString('base64url');
  const sig = crypto
    .createHmac('sha256', ADMIN_TOKEN_SECRET)
    .update(payload)
    .digest('base64url');
  return `${payload}.${sig}`;
}

function verifyAdminBearerToken(authHeader: string | undefined): boolean {
  // Also accept authenticated Admin user accounts (e.g. dahagames72@gmail.com)
  const authUser = getAuthenticatedUser(authHeader);
  if (authUser && authUser.role === 'admin') {
    return true;
  }
  if (!authHeader || !authHeader.startsWith('Bearer ')) return false;
  const token = authHeader.slice(7).trim();
  const parts = token.split('.');
  if (parts.length !== 2) return false;
  const [encoded, providedSig] = parts;
  const expectedSig = crypto
    .createHmac('sha256', ADMIN_TOKEN_SECRET)
    .update(encoded)
    .digest('base64url');
  const a = Buffer.from(providedSig);
  const b = Buffer.from(expectedSig);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return false;
  try {
    const parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as {
      role?: string;
      exp?: number;
    };
    return parsed.role === 'merchant_admin' && typeof parsed.exp === 'number' && Date.now() < parsed.exp;
  } catch {
    return false;
  }
}

function verifyMerchantPasscode(candidate: string): boolean {
  const envPass = process.env.MERCHANT_ADMIN_PASSCODE?.trim();
  if (envPass) {
    const a = Buffer.from(candidate, 'utf8');
    const b = Buffer.from(envPass, 'utf8');
    return a.length === b.length && crypto.timingSafeEqual(a, b);
  }
  if (!claimedAdminCredential) return false;
  const derived = crypto.scryptSync(candidate, claimedAdminCredential.salt, 64);
  const stored = Buffer.from(claimedAdminCredential.hashHex, 'hex');
  return derived.length === stored.length && crypto.timingSafeEqual(derived, stored);
}

function signCheckoutToken(payload: {
  reference: string;
  planId: 'monthly' | 'season';
  amountNgn: number;
  email: string;
  exp: number;
}): string {
  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto
    .createHmac('sha256', SANDBOX_SIGNING_SECRET)
    .update(encoded)
    .digest('base64url');
  return `${encoded}.${sig}`;
}

function verifyCheckoutToken(token: string): {
  reference: string;
  planId: 'monthly' | 'season';
  amountNgn: number;
  email: string;
  exp: number;
} | null {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [encoded, providedSig] = parts;
  const expectedSig = crypto
    .createHmac('sha256', SANDBOX_SIGNING_SECRET)
    .update(encoded)
    .digest('base64url');
  const a = Buffer.from(providedSig);
  const b = Buffer.from(expectedSig);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as {
      reference: string;
      planId: 'monthly' | 'season';
      amountNgn: number;
      email: string;
      exp: number;
    };
    if (Date.now() > parsed.exp) return null;
    return parsed;
  } catch {
    return null;
  }
}

function getPaystackKeyInfo(): {
  secretKey: string | null;
  status: 'live' | 'test' | 'public_key_mistake' | 'invalid_format' | 'sandbox';
} {
  const raw = (process.env.PAYSTACK_SECRET_KEY ?? '').trim();
  if (!raw) {
    return { secretKey: null, status: 'sandbox' };
  }
  const cleaned = raw
    .replace(/^['"]+|['"]+$/g, '')
    .replace(/^Bearer\s+/i, '')
    .trim();

  if (!cleaned) {
    return { secretKey: null, status: 'sandbox' };
  }
  if (/^sk_live_[A-Za-z0-9]{16,}$/.test(cleaned)) {
    return { secretKey: cleaned, status: 'live' };
  }
  if (/^sk_test_[A-Za-z0-9]{16,}$/.test(cleaned)) {
    return { secretKey: cleaned, status: 'test' };
  }
  if (/^pk_(live|test)_/i.test(cleaned)) {
    return { secretKey: null, status: 'public_key_mistake' };
  }
  return { secretKey: null, status: 'invalid_format' };
}

app.get('/api/payments/config', (_req, res) => {
  const keyInfo = getPaystackKeyInfo();
  res.json({
    gateway: 'paystack',
    liveConfigured: Boolean(keyInfo.secretKey),
    isPaystackTestKey: keyInfo.status === 'test',
    paystackKeyStatus: keyInfo.status,
    stripeConfigured: Boolean((process.env.STRIPE_SECRET_KEY ?? '').trim().match(/^sk_(live|test)_/)),
    merchantName: (process.env.MERCHANT_NAME ?? 'FPL Oracle').trim() || 'FPL Oracle',
    supportEmail: (process.env.MERCHANT_SUPPORT_EMAIL ?? 'dahagames72@gmail.com').trim() || 'dahagames72@gmail.com',
    hasWhatsappAccess: Boolean(sanitizeWhatsappDigits(process.env.MERCHANT_WHATSAPP_NUMBER)),
    hasBookingAccess: Boolean(sanitizeHttpsUrl(process.env.MERCHANT_BOOKING_URL)),
    corporateBank: getCorporateBankDetails(),
  });
});

app.post('/api/payments/paystack/initialize', async (req, res) => {
  const { planId, email, channel } = req.body as {
    planId?: unknown;
    email?: unknown;
    channel?: unknown;
  };

  if (planId !== 'monthly' && planId !== 'season') {
    res.status(400).json({ error: 'Invalid subscription plan selected.' });
    return;
  }
  const cleanEmail = typeof email === 'string' ? email.trim().toLowerCase() : '';
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail) || cleanEmail.length > 160) {
    res.status(400).json({ error: 'Please enter a valid receipt email address.' });
    return;
  }

  const allowedChannels = ['Card', 'Bank Transfer', 'USSD', 'Apple / Google Pay'] as const;
  const selectedChannel = allowedChannels.includes(channel as (typeof allowedChannels)[number])
    ? (channel as (typeof allowedChannels)[number])
    : 'Card';

  const plan = PLANS[planId];
  const reference = `FPLO-${Date.now()}-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
  const callbackUrl = process.env.APP_URL
    ? `${process.env.APP_URL.replace(/\/$/, '')}/?reference=${encodeURIComponent(reference)}`
    : undefined;

  const keyInfo = getPaystackKeyInfo();

  if (keyInfo.status === 'public_key_mistake') {
    res.status(400).json({
      error:
        'A Paystack Public Key (pk_...) was placed in PAYSTACK_SECRET_KEY. Open Settings > Secrets and paste your Secret Key (starts with sk_test_ or sk_live_) from Paystack Dashboard > Settings > API Keys & Webhooks.',
    });
    return;
  }

  // LIVE PAYSTACK API INTEGRATION (active when a valid sk_test_ or sk_live_ key is configured)
  if (keyInfo.secretKey) {
    try {
      const paystackRes = await fetch('https://api.paystack.co/transaction/initialize', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${keyInfo.secretKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          email: cleanEmail,
          amount: plan.amountNgn * 100, // Paystack expects kobo
          currency: 'NGN',
          reference,
          callback_url: callbackUrl,
          channels: ['card', 'bank', 'ussd', 'bank_transfer', 'apple_pay'],
          metadata: {
            planId,
            planName: plan.name,
            merchant: 'FPL Oracle Analytics Ltd',
            custom_fields: [
              { display_name: 'Plan', variable_name: 'plan_name', value: plan.name },
              { display_name: 'Guarantee', variable_name: 'guarantee', value: '7-Day Money-Back Guarantee' },
            ],
          },
        }),
      });
      const psJson = (await paystackRes.json()) as {
        status?: boolean;
        message?: string;
        data?: { authorization_url?: string; access_code?: string; reference?: string };
      };
      if (!paystackRes.ok || !psJson.status || !psJson.data) {
        const msg = String(psJson.message ?? 'Unable to initialize Paystack checkout.');
        if (/invalid key/i.test(msg)) {
          res.status(401).json({
            error:
              'Paystack rejected PAYSTACK_SECRET_KEY ("Invalid key"). Copy the full Secret Key (sk_test_... or sk_live_...) from Paystack Dashboard > Settings > API Keys & Webhooks without quotes or extra spaces, or remove it to use Test Sandbox Mode.',
          });
          return;
        }
        res.status(502).json({ error: msg });
        return;
      }

      res.json({
        mode: 'live',
        reference: psJson.data.reference ?? reference,
        accessCode: psJson.data.access_code,
        authorizationUrl: psJson.data.authorization_url,
        planName: plan.name,
        amountNgn: plan.amountNgn,
        billingTerms: plan.billingTerms,
        merchantName: 'FPL Oracle Analytics Ltd',
      });
      return;
    } catch {
      res.status(502).json({ error: 'Could not connect to Paystack API. Please retry.' });
      return;
    }
  }

  // Require a valid Paystack Secret Key (sk_test_ or sk_live_) for automated Paystack checkout.
  // Never auto-approve unverified clicks without Paystack confirmation.
  res.status(503).json({
    code: 'PAYSTACK_UNCONFIGURED',
    error:
      'Instant Paystack checkout is currently offline. Please use the Verified Direct Bank Transfer option below — your Pro pass unlocks as soon as our admin confirms your credit.',
  });
});

app.post('/api/payments/paystack/verify', async (req, res) => {
  const { reference } = req.body as {
    reference?: unknown;
  };
  if (typeof reference !== 'string' || !/^[A-Z0-9_-]{6,64}$/i.test(reference)) {
    res.status(400).json({ error: 'Invalid payment transaction reference.' });
    return;
  }

  // Return already-verified receipt idempotently
  const cachedReceipt = verifiedReceipts.get(reference);
  if (cachedReceipt) {
    res.json({ verified: true, receipt: cachedReceipt });
    return;
  }

  // LIVE PAYSTACK VERIFICATION (only unlocks when Paystack API confirms status === 'success')
  const verifyKey = getPaystackKeyInfo().secretKey;
  if (!verifyKey) {
    res.status(503).json({
      error:
        'Automated Paystack verification is not active. Direct Bank Transfers are verified manually by our admin before Pro access is unlocked.',
    });
    return;
  }

  try {
    const verifyRes = await fetch(
      `https://api.paystack.co/transaction/verify/${encodeURIComponent(reference)}`,
      {
        headers: {
          Authorization: `Bearer ${verifyKey}`,
        },
      }
    );
    const data = (await verifyRes.json()) as {
      status?: boolean;
      data?: {
        status?: string;
        amount?: number;
        customer?: { email?: string };
        metadata?: { planId?: 'monthly' | 'season' };
        channel?: string;
        paid_at?: string;
      };
    };

    if (!verifyRes.ok || !data.status || data.data?.status !== 'success') {
      res.status(402).json({ error: 'Payment has not been completed yet. Please complete checkout first.' });
      return;
    }

    const planId = data.data.metadata?.planId === 'season' ? 'season' : 'monthly';
    const plan = PLANS[planId];
    const channelMap: Record<string, VerifiedReceiptRecord['channel']> = {
      card: 'Card',
      bank_transfer: 'Bank Transfer',
      bank: 'Bank Transfer',
      ussd: 'USSD',
      apple_pay: 'Apple / Google Pay',
    };

    const customerEmail = data.data.customer?.email ?? 'manager@fploracle.app';
    const receipt: VerifiedReceiptRecord = {
      reference,
      planId,
      planName: plan.name,
      amountNgn: Math.round((data.data.amount ?? plan.amountNgn * 100) / 100),
      currency: 'NGN',
      email: customerEmail,
      channel: channelMap[String(data.data.channel ?? 'card')] ?? 'Card',
      merchantName: 'FPL Oracle Analytics Ltd',
      paidAt: data.data.paid_at ?? new Date().toISOString(),
      mode: 'live',
      billingTerms: plan.billingTerms,
      ...buildVerifiedAccessLinks(reference, plan.name, customerEmail),
    };

    verifiedReceipts.set(reference, receipt);
    upgradeUserByEmail(customerEmail, plan.name);
    res.json({ verified: true, receipt });
  } catch {
    res.status(502).json({ error: 'Unable to verify Paystack transaction right now.' });
  }
});

// Paystack Webhook handler (validates HMAC-SHA512 x-paystack-signature when live)
app.post('/api/payments/paystack/webhook', (req, res) => {
  const secret = getPaystackKeyInfo().secretKey;
  if (!secret) {
    res.status(200).json({ received: true, mode: 'sandbox' });
    return;
  }

  const signature = String(req.headers['x-paystack-signature'] ?? '');
  const expected = crypto
    .createHmac('sha512', secret)
    .update(JSON.stringify(req.body))
    .digest('hex');

  const sigBuf = Buffer.from(signature);
  const expBuf = Buffer.from(expected);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    res.status(401).json({ error: 'Invalid webhook signature.' });
    return;
  }

  const event = req.body as {
    event?: string;
    data?: {
      reference?: string;
      amount?: number;
      customer?: { email?: string };
      metadata?: { planId?: 'monthly' | 'season' };
      paid_at?: string;
    };
  };

  if (event.event === 'charge.success' && event.data?.reference) {
    const planId = event.data.metadata?.planId === 'season' ? 'season' : 'monthly';
    const plan = PLANS[planId];
    verifiedReceipts.set(event.data.reference, {
      reference: event.data.reference,
      planId,
      planName: plan.name,
      amountNgn: Math.round((event.data.amount ?? plan.amountNgn * 100) / 100),
      currency: 'NGN',
      email: event.data.customer?.email ?? 'manager@fploracle.app',
      channel: 'Card',
      merchantName: 'FPL Oracle Analytics Ltd',
      paidAt: event.data.paid_at ?? new Date().toISOString(),
      mode: 'live',
      billingTerms: plan.billingTerms,
    });
  }

  res.status(200).json({ received: true });
});

// Restore Pro Pass by verified transaction reference
app.post('/api/payments/restore', async (req, res) => {
  const { reference } = req.body as { reference?: unknown };
  if (typeof reference !== 'string' || !/^[A-Z0-9_-]{6,64}$/i.test(reference.trim())) {
    res.status(400).json({ error: 'Enter a valid Paystack transaction reference (e.g., FPLO-...).' });
    return;
  }
  const ref = reference.trim();
  const existing = verifiedReceipts.get(ref);
  if (existing) {
    res.json({ verified: true, receipt: existing });
    return;
  }
  const restoreKey = getPaystackKeyInfo().secretKey;
  if (restoreKey) {
    try {
      const verifyRes = await fetch(
        `https://api.paystack.co/transaction/verify/${encodeURIComponent(ref)}`,
        { headers: { Authorization: `Bearer ${restoreKey}` } }
      );
      const data = (await verifyRes.json()) as {
        status?: boolean;
        data?: { status?: string; amount?: number; customer?: { email?: string }; metadata?: { planId?: 'monthly' | 'season' }; paid_at?: string };
      };
      if (verifyRes.ok && data.status && data.data?.status === 'success') {
        const planId = data.data.metadata?.planId === 'season' ? 'season' : 'monthly';
        const plan = PLANS[planId];
        const receipt: VerifiedReceiptRecord = {
          reference: ref,
          planId,
          planName: plan.name,
          amountNgn: Math.round((data.data.amount ?? plan.amountNgn * 100) / 100),
          currency: 'NGN',
          email: data.data.customer?.email ?? 'manager@fploracle.app',
          channel: 'Card',
          merchantName: 'FPL Oracle Analytics Ltd',
          paidAt: data.data.paid_at ?? new Date().toISOString(),
          mode: 'live',
          billingTerms: plan.billingTerms,
        };
        verifiedReceipts.set(ref, receipt);
        res.json({ verified: true, receipt });
        return;
      }
    } catch {
      // Fall through to 404
    }
  }
  res.status(404).json({ error: 'No verified payment found for that reference.' });
});

// Stripe Checkout adapter (plug in STRIPE_SECRET_KEY in Secrets to enable international Stripe billing)
app.post('/api/payments/stripe/initialize', (_req, res) => {
  if (!process.env.STRIPE_SECRET_KEY) {
    res.status(501).json({
      error: 'Stripe is not configured yet. Use Paystack Checkout or add STRIPE_SECRET_KEY in Settings > Secrets.',
    });
    return;
  }
  res.status(200).json({ ready: true });
});

// ---------------------------------------------------------------------------
// 3B. DIRECT BANK TRANSFER FALLBACK & MERCHANT VERIFICATION DESK
// ---------------------------------------------------------------------------
const ALLOWED_NG_BANKS = new Set([
  'GTBank',
  'Access Bank',
  'UBA',
  'Zenith Bank',
  'First Bank',
  'OPay',
  'PalmPay',
  'Kuda Bank',
  'Moniepoint',
  'Stanbic IBTC',
  'Fidelity Bank',
  'Wema / ALAT',
  'Other Nigerian Bank',
]);

app.post('/api/payments/direct-transfer/submit', (req, res) => {
  const {
    planId,
    fullName,
    email,
    whatsappNumber,
    senderAccountName,
    bankUsed,
    receiptFileName,
    receiptDataUrl,
  } = req.body as Record<string, unknown>;

  if (planId !== 'monthly' && planId !== 'season') {
    res.status(400).json({ error: 'Please select a valid Pro Pass plan.' });
    return;
  }
  const cleanName = typeof fullName === 'string' ? fullName.trim() : '';
  const cleanEmail = typeof email === 'string' ? email.trim().toLowerCase() : '';
  const cleanWhatsapp = typeof whatsappNumber === 'string' ? whatsappNumber.trim() : '';
  const cleanSender = typeof senderAccountName === 'string' ? senderAccountName.trim() : '';
  const cleanBank = typeof bankUsed === 'string' ? bankUsed.trim() : '';

  if (cleanName.length < 2 || cleanName.length > 100) {
    res.status(400).json({ error: 'Please enter your full name (2–100 characters).' });
    return;
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail) || cleanEmail.length > 160) {
    res.status(400).json({ error: 'Please enter a valid email address.' });
    return;
  }
  if (!/^[+\d\s()-]{8,20}$/.test(cleanWhatsapp)) {
    res.status(400).json({ error: 'Please enter a valid WhatsApp phone number.' });
    return;
  }
  if (cleanSender.length < 2 || cleanSender.length > 120) {
    res.status(400).json({ error: 'Enter the exact bank account name used to send the transfer.' });
    return;
  }
  const verifiedBank = ALLOWED_NG_BANKS.has(cleanBank) ? cleanBank : 'Other Nigerian Bank';

  let safeFileName: string | undefined;
  let safeDataUrl: string | undefined;
  if (typeof receiptDataUrl === 'string' && receiptDataUrl.length > 0) {
    // Strictly allow PNG/JPEG/WEBP image data URLs up to ~2.8MB (no SVG/HTML/JS scripts)
    if (
      !/^data:image\/(png|jpeg|jpg|webp);base64,[A-Za-z0-9+/=]+$/.test(receiptDataUrl) ||
      receiptDataUrl.length > 2_800_000
    ) {
      res.status(400).json({ error: 'Receipt image must be a PNG, JPG, or WEBP file under 2MB.' });
      return;
    }
    safeDataUrl = receiptDataUrl;
    safeFileName =
      typeof receiptFileName === 'string'
        ? receiptFileName.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 80)
        : 'transfer_receipt.jpg';
  }

  const plan = PLANS[planId];
  const claimId = `FPLO-TRF-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
  const claimToken = crypto.randomBytes(24).toString('hex');

  const claim: StoredTransferClaim = {
    claimId,
    claimToken,
    planId,
    planName: plan.name,
    amountNgn: plan.amountNgn,
    fullName: cleanName,
    email: cleanEmail,
    whatsappNumber: cleanWhatsapp,
    senderAccountName: cleanSender,
    bankUsed: verifiedBank,
    receiptFileName: safeFileName,
    receiptDataUrl: safeDataUrl,
    status: 'pending_verification',
    submittedAt: new Date().toISOString(),
  };

  directTransferClaims.set(claimId, claim);

  // Never auto-unlock Pro on receipt upload; merchant must confirm credit in their live bank app.
  res.status(201).json({
    claimId: claim.claimId,
    claimToken: claim.claimToken,
    status: claim.status,
    submittedAt: claim.submittedAt,
    message:
      'Transfer details logged. Access unlocks automatically once our team verifies the credit in our corporate bank app (typically 2–5 minutes).',
  });
});

app.get('/api/payments/direct-transfer/status/:claimId', (req, res) => {
  const claimId = String(req.params.claimId ?? '').trim().toUpperCase();
  const providedToken = String(req.headers['x-claim-token'] ?? '').trim();
  const claim = directTransferClaims.get(claimId);

  if (!claim || !providedToken) {
    res.status(404).json({ error: 'Transfer confirmation claim not found.' });
    return;
  }

  const a = Buffer.from(providedToken);
  const b = Buffer.from(claim.claimToken);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    res.status(403).json({ error: 'Invalid claim verification token.' });
    return;
  }

  res.json({
    claimId: claim.claimId,
    status: claim.status,
    decisionNote: claim.decisionNote,
    decidedAt: claim.decidedAt,
    receipt: claim.status === 'confirmed' ? claim.verifiedReceipt : undefined,
  });
});

// Merchant Verification Desk Auth Status
app.get('/api/payments/admin/state', (_req, res) => {
  const envConfigured = Boolean(process.env.MERCHANT_ADMIN_PASSCODE?.trim());
  res.json({
    mode: envConfigured ? 'env' : claimedAdminCredential ? 'claimed' : 'unclaimed',
  });
});

// One-time atomic first-run admin setup when MERCHANT_ADMIN_PASSCODE env var is unset
app.post('/api/payments/admin/bootstrap', (req, res) => {
  if (process.env.MERCHANT_ADMIN_PASSCODE?.trim()) {
    res.status(409).json({ error: 'Merchant passcode is already configured via Settings > Secrets.' });
    return;
  }
  if (claimedAdminCredential) {
    res.status(409).json({ error: 'Merchant passcode has already been set. Please sign in.' });
    return;
  }
  const { passcode } = req.body as { passcode?: unknown };
  if (typeof passcode !== 'string' || passcode.trim().length < 6 || passcode.length > 100) {
    res.status(400).json({ error: 'Choose a merchant passcode of at least 6 characters.' });
    return;
  }
  const salt = crypto.randomBytes(16).toString('hex');
  const hashHex = crypto.scryptSync(passcode.trim(), salt, 64).toString('hex');
  claimedAdminCredential = { salt, hashHex };
  res.json({ token: signAdminBearerToken(), mode: 'claimed' });
});

app.post('/api/payments/admin/login', (req, res) => {
  const { passcode } = req.body as { passcode?: unknown };
  if (typeof passcode !== 'string' || !passcode.trim()) {
    res.status(400).json({ error: 'Enter your merchant verification passcode.' });
    return;
  }
  if (!verifyMerchantPasscode(passcode.trim())) {
    res.status(401).json({ error: 'Incorrect merchant passcode.' });
    return;
  }
  res.json({ token: signAdminBearerToken() });
});

app.get('/api/payments/admin/claims', (req, res) => {
  if (!verifyAdminBearerToken(req.headers.authorization)) {
    res.status(401).json({ error: 'Merchant sign-in required.' });
    return;
  }
  const claims = Array.from(directTransferClaims.values())
    .map(({ claimToken: _omit, ...safeClaim }) => safeClaim)
    .sort((a, b) => b.submittedAt.localeCompare(a.submittedAt));

  const recentPaystackReceipts = Array.from(verifiedReceipts.values())
    .sort((a, b) => b.paidAt.localeCompare(a.paidAt))
    .slice(0, 20);

  res.json({ claims, recentPaystackReceipts });
});

app.post('/api/payments/admin/claims/:claimId/decision', (req, res) => {
  if (!verifyAdminBearerToken(req.headers.authorization)) {
    res.status(401).json({ error: 'Merchant sign-in required.' });
    return;
  }
  const claimId = String(req.params.claimId ?? '').trim().toUpperCase();
  const { decision, note } = req.body as { decision?: unknown; note?: unknown };
  const claim = directTransferClaims.get(claimId);

  if (!claim) {
    res.status(404).json({ error: 'Transfer claim not found.' });
    return;
  }
  if (decision !== 'confirm' && decision !== 'reject') {
    res.status(400).json({ error: 'Decision must be confirm or reject.' });
    return;
  }

  const cleanNote = typeof note === 'string' ? note.trim().slice(0, 240) : undefined;
  claim.decidedAt = new Date().toISOString();

  if (decision === 'confirm') {
    const plan = PLANS[claim.planId];
    const receipt: VerifiedReceiptRecord = {
      reference: claim.claimId,
      planId: claim.planId,
      planName: plan.name,
      amountNgn: claim.amountNgn,
      currency: 'NGN',
      email: claim.email,
      channel: 'Direct Bank Transfer',
      merchantName: 'FPL Oracle Analytics Ltd',
      paidAt: claim.decidedAt,
      mode: process.env.PAYSTACK_SECRET_KEY ? 'live' : 'test',
      billingTerms: plan.billingTerms,
      ...buildVerifiedAccessLinks(claim.claimId, plan.name, claim.email),
    };
    claim.status = 'confirmed';
    claim.decisionNote = cleanNote || 'Bank credit confirmed on corporate ledger.';
    claim.verifiedReceipt = receipt;
    verifiedReceipts.set(receipt.reference, receipt);
    upgradeUserByEmail(claim.email, plan.name);
  } else {
    claim.status = 'rejected';
    claim.decisionNote =
      cleanNote ||
      'Credit has not reflected on our corporate bank statement yet. Please share your Bank Session ID so we can trace it.';
    claim.verifiedReceipt = undefined;
  }

  const { claimToken: _omit, ...safeClaim } = claim;
  res.json({ claim: safeClaim });
});

// ---------------------------------------------------------------------------
// 3C. USER AUTHENTICATION, FPL TEAM CONFIRMATION & ADMIN RBAC ROUTES
// ---------------------------------------------------------------------------
app.post('/api/auth/register', (req, res) => {
  const { fullName, email, password } = req.body as Record<string, unknown>;
  const cleanName = typeof fullName === 'string' ? fullName.trim() : '';
  const cleanEmail = typeof email === 'string' ? email.trim().toLowerCase() : '';
  const rawPassword = typeof password === 'string' ? password : '';

  if (cleanName.length < 2 || cleanName.length > 80) {
    res.status(400).json({ error: 'Please enter your full name (2–80 characters).' });
    return;
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail) || cleanEmail.length > 160) {
    res.status(400).json({ error: 'Please enter a valid email address.' });
    return;
  }
  if (rawPassword.length < 6 || rawPassword.length > 128) {
    res.status(400).json({ error: 'Password must be at least 6 characters long.' });
    return;
  }
  if (userIdByEmail.has(cleanEmail)) {
    res.status(409).json({ error: 'An account with this email already exists. Please sign in instead.' });
    return;
  }

  const salt = crypto.randomBytes(16).toString('hex');
  const passwordHashHex = crypto.scryptSync(rawPassword, salt, 64).toString('hex');
  const adminMatch = isAdminEmail(cleanEmail);

  const user: StoredUserAccount = {
    id: `usr_${crypto.randomBytes(8).toString('hex')}`,
    email: cleanEmail,
    fullName: cleanName,
    passwordSalt: salt,
    passwordHashHex,
    role: adminMatch ? 'admin' : 'manager',
    fplManagerId: null,
    fplTeamName: null,
    fplManagerName: null,
    isPro: adminMatch,
    proPlanName: adminMatch ? 'Admin Full Access' : null,
    createdAt: new Date().toISOString(),
  };

  usersById.set(user.id, user);
  userIdByEmail.set(cleanEmail, user.id);

  res.status(201).json({
    token: signUserBearerToken(user),
    user: toSafeAuthUser(user),
  });
});

app.post('/api/auth/login', (req, res) => {
  const { email, password } = req.body as Record<string, unknown>;
  const cleanEmail = typeof email === 'string' ? email.trim().toLowerCase() : '';
  const rawPassword = typeof password === 'string' ? password : '';

  if (!cleanEmail || !rawPassword) {
    res.status(400).json({ error: 'Enter both your email address and password.' });
    return;
  }

  const uid = userIdByEmail.get(cleanEmail);
  const user = uid ? usersById.get(uid) : undefined;
  if (!user) {
    res.status(401).json({ error: 'No account found with that email. Create an account first.' });
    return;
  }

  const derived = crypto.scryptSync(rawPassword, user.passwordSalt, 64);
  const stored = Buffer.from(user.passwordHashHex, 'hex');
  if (derived.length !== stored.length || !crypto.timingSafeEqual(derived, stored)) {
    res.status(401).json({ error: 'Incorrect password. Please try again.' });
    return;
  }

  if (isAdminEmail(user.email)) {
    user.role = 'admin';
    user.isPro = true;
    user.proPlanName = user.proPlanName ?? 'Admin Full Access';
  }

  res.json({
    token: signUserBearerToken(user),
    user: toSafeAuthUser(user),
  });
});

app.get('/api/auth/me', (req, res) => {
  const user = getAuthenticatedUser(req.headers.authorization);
  if (!user) {
    res.status(401).json({ error: 'Sign in required.' });
    return;
  }
  res.json({ user: toSafeAuthUser(user) });
});

app.post('/api/auth/confirm-team', (req, res) => {
  const user = getAuthenticatedUser(req.headers.authorization);
  if (!user) {
    res.status(401).json({ error: 'Sign in required.' });
    return;
  }

  const { fplManagerId, fplTeamName, fplManagerName } = req.body as Record<string, unknown>;
  const numericId = Number(fplManagerId);
  if (!Number.isInteger(numericId) || numericId <= 0 || numericId > 99_999_999) {
    res.status(400).json({ error: 'Please enter a valid numeric FPL Manager ID.' });
    return;
  }

  const cleanTeam = typeof fplTeamName === 'string' ? fplTeamName.trim().slice(0, 80) : `FPL Squad #${numericId}`;
  const cleanManager = typeof fplManagerName === 'string' ? fplManagerName.trim().slice(0, 80) : user.fullName;

  user.fplManagerId = numericId;
  user.fplTeamName = cleanTeam;
  user.fplManagerName = cleanManager;

  res.json({ user: toSafeAuthUser(user) });
});

// Admin-only routes (strictly enforced server-side for role === 'admin')
app.get('/api/admin/users', (req, res) => {
  const admin = getAuthenticatedUser(req.headers.authorization);
  if (!admin || admin.role !== 'admin') {
    res.status(403).json({ error: 'Admin account access required.' });
    return;
  }

  const users = Array.from(usersById.values())
    .map(toSafeAuthUser)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));

  res.json({
    adminEmails: getConfiguredAdminEmails(),
    users,
  });
});

app.post('/api/admin/users/:userId/update', (req, res) => {
  const admin = getAuthenticatedUser(req.headers.authorization);
  if (!admin || admin.role !== 'admin') {
    res.status(403).json({ error: 'Admin account access required.' });
    return;
  }

  const targetId = String(req.params.userId ?? '').trim();
  const target = usersById.get(targetId);
  if (!target) {
    res.status(404).json({ error: 'User account not found.' });
    return;
  }

  const { isPro, proPlanName, fplManagerId } = req.body as {
    isPro?: unknown;
    proPlanName?: unknown;
    fplManagerId?: unknown;
  };

  if (typeof isPro === 'boolean') {
    target.isPro = isPro;
    target.proPlanName = isPro
      ? typeof proPlanName === 'string' && proPlanName.trim()
        ? proPlanName.trim().slice(0, 80)
        : 'Admin Granted Pro Pass'
      : null;
  }

  if (fplManagerId !== undefined && fplManagerId !== null && String(fplManagerId).trim() !== '') {
    const parsedId = Number(fplManagerId);
    if (!Number.isInteger(parsedId) || parsedId <= 0 || parsedId > 99_999_999) {
      res.status(400).json({ error: 'FPL Manager ID must be a valid positive number.' });
      return;
    }
    target.fplManagerId = parsedId;
  }

  res.json({ user: toSafeAuthUser(target) });
});

function buildAdminRevenueSummary() {
  const receipts = Array.from(verifiedReceipts.values()).sort((a, b) =>
    b.paidAt.localeCompare(a.paidAt)
  );
  const todayIsoDate = new Date().toISOString().slice(0, 10);

  let totalConfirmedNgn = 0;
  let paystackRevenueNgn = 0;
  let paystackCount = 0;
  let bankTransferRevenueNgn = 0;
  let bankTransferCount = 0;
  let monthlyPassNgn = 0;
  let monthlyPassCount = 0;
  let seasonPassNgn = 0;
  let seasonPassCount = 0;
  let todayRevenueNgn = 0;
  let todayCount = 0;

  for (const r of receipts) {
    const amount = Number.isFinite(r.amountNgn) ? Math.max(0, r.amountNgn) : 0;
    totalConfirmedNgn += amount;

    if (r.channel === 'Direct Bank Transfer') {
      bankTransferRevenueNgn += amount;
      bankTransferCount += 1;
    } else {
      paystackRevenueNgn += amount;
      paystackCount += 1;
    }

    if (r.planId === 'season') {
      seasonPassNgn += amount;
      seasonPassCount += 1;
    } else {
      monthlyPassNgn += amount;
      monthlyPassCount += 1;
    }

    if (typeof r.paidAt === 'string' && r.paidAt.slice(0, 10) === todayIsoDate) {
      todayRevenueNgn += amount;
      todayCount += 1;
    }
  }

  let pendingTransfersNgn = 0;
  let pendingTransfersCount = 0;
  for (const claim of directTransferClaims.values()) {
    if (claim.status === 'pending_verification') {
      pendingTransfersNgn += claim.amountNgn;
      pendingTransfersCount += 1;
    }
  }

  // Standard Paystack Nigeria fee (~1.5% on Paystack payments; 0% on direct OPAY bank transfers)
  const estimatedPaystackFeesNgn = Math.round(paystackRevenueNgn * 0.015);
  const netEarningsNgn = Math.max(0, totalConfirmedNgn - estimatedPaystackFeesNgn);

  return {
    totalConfirmedNgn,
    totalTransactions: receipts.length,
    estimatedPaystackFeesNgn,
    netEarningsNgn,
    paystackRevenueNgn,
    paystackCount,
    bankTransferRevenueNgn,
    bankTransferCount,
    monthlyPassNgn,
    monthlyPassCount,
    seasonPassNgn,
    seasonPassCount,
    todayRevenueNgn,
    todayCount,
    pendingTransfersNgn,
    pendingTransfersCount,
    transactions: receipts.map((r) => ({
      reference: r.reference,
      email: r.email,
      planId: r.planId,
      planName: r.planName,
      amountNgn: r.amountNgn,
      channel: r.channel,
      paidAt: r.paidAt,
      mode: r.mode,
    })),
  };
}

app.get('/api/admin/revenue', (req, res) => {
  const admin = getAuthenticatedUser(req.headers.authorization);
  if (!admin || admin.role !== 'admin') {
    res.status(403).json({ error: 'Admin account access required.' });
    return;
  }
  res.json({ revenue: buildAdminRevenueSummary() });
});

app.post('/api/admin/revenue/log', (req, res) => {
  const admin = getAuthenticatedUser(req.headers.authorization);
  if (!admin || admin.role !== 'admin') {
    res.status(403).json({ error: 'Admin account access required.' });
    return;
  }

  const { email, planId, customAmountNgn } = req.body as {
    email?: unknown;
    planId?: unknown;
    customAmountNgn?: unknown;
  };

  const cleanEmail = typeof email === 'string' ? email.trim().toLowerCase() : '';
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail) || cleanEmail.length > 160) {
    res.status(400).json({ error: 'Enter a valid customer email address.' });
    return;
  }
  if (planId !== 'monthly' && planId !== 'season') {
    res.status(400).json({ error: 'Select either Monthly Pass (₦1,000) or Full Season Pass (₦6,500).' });
    return;
  }

  const plan = PLANS[planId];
  let amountNgn = plan.amountNgn;
  if (customAmountNgn !== undefined && customAmountNgn !== null && String(customAmountNgn).trim() !== '') {
    const parsed = Math.round(Number(customAmountNgn));
    if (!Number.isFinite(parsed) || parsed <= 0 || parsed > 10_000_000) {
      res.status(400).json({ error: 'Enter a valid Naira amount greater than 0.' });
      return;
    }
    amountNgn = parsed;
  }

  const reference = `FPLO-MAN-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
  const paidAt = new Date().toISOString();
  const receipt: VerifiedReceiptRecord = {
    reference,
    planId,
    planName: plan.name,
    amountNgn,
    currency: 'NGN',
    email: cleanEmail,
    channel: 'Direct Bank Transfer',
    merchantName: 'FPL Oracle Analytics Ltd',
    paidAt,
    mode: 'live',
    billingTerms: plan.billingTerms,
    ...buildVerifiedAccessLinks(reference, plan.name, cleanEmail),
  };

  verifiedReceipts.set(reference, receipt);
  upgradeUserByEmail(cleanEmail, plan.name);

  res.status(201).json({
    receipt,
    revenue: buildAdminRevenueSummary(),
  });
});

// ---------------------------------------------------------------------------
// 4. VITE DEV MIDDLEWARE / PRODUCTION STATIC HOSTING
// ---------------------------------------------------------------------------
async function startServer() {
  const isProd = process.env.NODE_ENV === 'production';

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`FPL Oracle server running on http://0.0.0.0:${PORT}`);
  });
}

startServer();

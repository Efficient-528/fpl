import crypto from 'node:crypto';
import fs from 'node:fs';
import http2 from 'node:http2';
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
import { computeFreeTransfersFromHistory, deriveSeasonLabel } from './src/utils/fplEngine.ts';
import type {
  BootstrapPayload,
  ClubH2HMatch,
  FPLEvent,
  FPLFixture,
  FPLPlayer,
  FPLTeam,
  H2HVerdictTone,
  ManagerLeagueSummary,
  ManagerProfile,
  MiniLeagueData,
  PlayerH2HMatch,
  PlayerH2HReport,
  PlayerPastSeason,
  Position,
} from './src/types/fpl.ts';

dotenv.config();

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const app = express();
const PORT = Number(process.env.PORT) || 3000;

app.set('trust proxy', 1);
app.use(
  express.json({
    limit: '4mb',
    verify: (req, _res, buf) => {
      (req as express.Request & { rawBody?: Buffer }).rawBody = buf;
    },
  })
);

// Global defensive HTTP headers (iframe-safe — avoids X-Frame-Options: DENY)
app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  next();
});

// Bounded sliding-window IP rate limiter to protect FPL & Gemini quotas under global deadline spikes
function createRateLimiter(opts: { windowMs: number; max: number; label: string }) {
  const hits = new Map<string, { count: number; resetAt: number }>();
  const MAX_TRACKED_IPS = 5000;

  return (req: express.Request, res: express.Response, next: express.NextFunction) => {
    const now = Date.now();
    const ip = (req.ip || req.socket.remoteAddress || 'unknown').slice(0, 80);
    const existing = hits.get(ip);

    if (!existing || now >= existing.resetAt) {
      if (hits.size >= MAX_TRACKED_IPS) {
        const oldestKey = hits.keys().next().value;
        if (oldestKey !== undefined) hits.delete(oldestKey);
      }
      hits.set(ip, { count: 1, resetAt: now + opts.windowMs });
      res.setHeader('X-RateLimit-Limit', String(opts.max));
      res.setHeader('X-RateLimit-Remaining', String(opts.max - 1));
      next();
      return;
    }

    if (existing.count >= opts.max) {
      const retryAfterSec = Math.max(1, Math.ceil((existing.resetAt - now) / 1000));
      res.setHeader('Retry-After', String(retryAfterSec));
      res.setHeader('X-RateLimit-Limit', String(opts.max));
      res.setHeader('X-RateLimit-Remaining', '0');
      res.status(429).json({
        error: `Too many ${opts.label} requests. Please wait ${retryAfterSec}s and try again.`,
      });
      return;
    }

    existing.count += 1;
    res.setHeader('X-RateLimit-Limit', String(opts.max));
    res.setHeader('X-RateLimit-Remaining', String(Math.max(0, opts.max - existing.count)));
    next();
  };
}

app.use('/api/fpl', createRateLimiter({ windowMs: 60_000, max: 120, label: 'FPL data' }));
app.use('/api/copilot', createRateLimiter({ windowMs: 60_000, max: 25, label: 'AI Copilot' }));
app.use('/api/payments', createRateLimiter({ windowMs: 60_000, max: 35, label: 'checkout' }));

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

// Short-lived bounded caches to prevent Fastly/FPL WAF rate-limiting on Cloud Run
let bootstrapCache: { data: BootstrapPayload; expiresAt: number; fetchedAt: number } | null = null;
let bootstrapInFlight: Promise<BootstrapPayload> | null = null;
const entryCache = new Map<number, { data: Record<string, unknown>; expiresAt: number }>();
const historyCache = new Map<
  number,
  {
    data: {
      current?: Array<Record<string, unknown>>;
      chips?: Array<{ event: number; name: string }>;
    };
    expiresAt: number;
  }
>();
const leagueCache = new Map<string, { data: MiniLeagueData; expiresAt: number }>();
const elementSummaryCache = new Map<
  number,
  {
    data: {
      history?: Array<Record<string, unknown>>;
      fixtures?: Array<Record<string, unknown>>;
      history_past?: Array<Record<string, unknown>>;
    };
    expiresAt: number;
  }
>();

// Circuit breaker: if Cloud Run egress IP is 403-blocked by Fastly WAF, route public read-only FPL JSON through relay
let directFplBlockedUntil = 0;
const isDirectFplBlocked = () => Date.now() < directFplBlockedUntil;

function setBoundedCache<K, V>(map: Map<K, V>, key: K, value: V, maxSize = 250) {
  if (map.size >= maxSize) {
    const oldestKey = map.keys().next().value;
    if (oldestKey !== undefined) map.delete(oldestKey);
  }
  map.set(key, value);
}

const POS_BY_TYPE: Record<number, Position> = {
  1: 'GKP',
  2: 'DEF',
  3: 'MID',
  4: 'FWD',
};

class UpstreamHttpError extends Error {
  status: number;
  constructor(status: number, message?: string) {
    super(message ?? `Upstream HTTP ${status}`);
    this.status = status;
  }
}

const BROWSER_HEADER_PROFILES: Array<Record<string, string>> = [
  {
    'User-Agent':
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/132.0.0.0 Safari/537.36',
    Accept: 'application/json, text/plain, */*',
    'Accept-Language': 'en-GB,en;q=0.9',
  },
  {
    'User-Agent':
      'Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Mobile/15E148 Safari/604.1',
    Accept: 'application/json, text/plain, */*',
    'Accept-Language': 'en-US,en;q=0.9',
  },
];

function assertOfficialFplUrl(url: string): URL {
  const parsed = new URL(url);
  if (parsed.origin !== 'https://fantasy.premierleague.com' || !parsed.pathname.startsWith('/api/')) {
    throw new Error('Blocked non-FPL upstream URL');
  }
  return parsed;
}

function extractJsonFromRelay(text: string): unknown {
  const markerIdx = text.indexOf('Markdown Content:');
  const searchRegion = markerIdx >= 0 ? text.slice(markerIdx + 'Markdown Content:'.length) : text;
  const objIdx = searchRegion.indexOf('{');
  const arrIdx = searchRegion.indexOf('[');
  let startIdx = -1;
  if (objIdx !== -1 && arrIdx !== -1) startIdx = Math.min(objIdx, arrIdx);
  else startIdx = objIdx !== -1 ? objIdx : arrIdx;
  if (startIdx === -1) {
    throw new Error('Relay did not return JSON content');
  }
  const parsed: unknown = JSON.parse(searchRegion.slice(startIdx).trim());
  if (
    parsed &&
    typeof parsed === 'object' &&
    !Array.isArray(parsed) &&
    typeof (parsed as Record<string, unknown>).detail === 'string' &&
    /not found|no .* matches/i.test(String((parsed as Record<string, unknown>).detail))
  ) {
    throw new UpstreamHttpError(404, String((parsed as Record<string, unknown>).detail));
  }
  return parsed;
}

async function fetchViaHttp2(
  url: string,
  headers: Record<string, string>,
  timeoutMs: number
): Promise<{ status: number; data: unknown }> {
  const parsed = assertOfficialFplUrl(url);
  return new Promise((resolve, reject) => {
    let settled = false;
    const finish = (fn: () => void) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try {
        client.close();
      } catch {
        // Ignore close errors
      }
      fn();
    };

    const client = http2.connect(parsed.origin);
    const timer = setTimeout(() => {
      finish(() => reject(new Error('HTTP/2 upstream timeout')));
    }, timeoutMs);

    client.on('error', (err) => {
      finish(() => reject(err));
    });

    const req = client.request({
      ':method': 'GET',
      ':path': `${parsed.pathname}${parsed.search}`,
      'user-agent': headers['User-Agent'],
      accept: headers.Accept || 'application/json',
      'accept-language': headers['Accept-Language'] || 'en-GB,en;q=0.9',
    });

    let statusCode = 0;
    const chunks: Buffer[] = [];

    req.on('response', (resHeaders) => {
      statusCode = Number(resHeaders[':status'] ?? 0);
    });
    req.on('data', (chunk: Buffer) => {
      chunks.push(chunk);
    });
    req.on('error', (err) => {
      finish(() => reject(err));
    });
    req.on('end', () => {
      const body = Buffer.concat(chunks).toString('utf8');
      if (statusCode < 200 || statusCode >= 300) {
        finish(() => reject(new UpstreamHttpError(statusCode || 502, `Upstream HTTP ${statusCode}`)));
        return;
      }
      try {
        const data: unknown = JSON.parse(body);
        finish(() => resolve({ status: statusCode, data }));
      } catch (err) {
        finish(() => reject(err));
      }
    });
    req.end();
  });
}

async function fetchViaFplRelay(url: string, timeoutMs: number): Promise<unknown> {
  assertOfficialFplUrl(url);
  const customProxy = process.env.FPL_PROXY_URL?.trim();
  const relayUrls: Array<{ url: string; rawJson: boolean }> = [];
  if (customProxy) {
    const sep = customProxy.includes('?') ? '&' : '?';
    relayUrls.push({ url: `${customProxy}${sep}url=${encodeURIComponent(url)}`, rawJson: true });
  }
  relayUrls.push({ url: `https://r.jina.ai/${url}`, rawJson: false });

  let lastErr: unknown;
  for (const relay of relayUrls) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), Math.max(timeoutMs, 12000));
    try {
      const res = await fetch(relay.url, {
        signal: controller.signal,
        headers: {
          Accept: relay.rawJson ? 'application/json' : 'text/plain',
          'User-Agent': BROWSER_HEADER_PROFILES[0]['User-Agent'],
        },
      });
      if (res.status === 404) {
        throw new UpstreamHttpError(404, 'Not found');
      }
      if (!res.ok) {
        throw new UpstreamHttpError(res.status, `Relay HTTP ${res.status}`);
      }
      if (relay.rawJson) {
        return await res.json();
      }
      const text = await res.text();
      return extractJsonFromRelay(text);
    } catch (err) {
      lastErr = err;
      if (err instanceof UpstreamHttpError && err.status === 404) {
        throw err;
      }
    } finally {
      clearTimeout(timer);
    }
  }
  throw lastErr;
}

async function fetchJsonWithTimeout(url: string, timeoutMs = 10000, retries = 1): Promise<unknown> {
  assertOfficialFplUrl(url);

  // Fast path: if Cloud Run IP was already 403-blocked by FPL WAF recently, go straight to relay
  if (isDirectFplBlocked()) {
    let relayErr: unknown;
    for (let attempt = 0; attempt <= retries; attempt += 1) {
      try {
        return await fetchViaFplRelay(url, timeoutMs);
      } catch (err) {
        relayErr = err;
        if (err instanceof UpstreamHttpError && (err.status === 404 || err.status === 400)) {
          throw err;
        }
        if (attempt < retries) {
          await new Promise((resolve) => setTimeout(resolve, 450 * (attempt + 1)));
        }
      }
    }
    console.warn('[FPL Relay Error]', url, relayErr instanceof Error ? relayErr.message : relayErr);
    throw relayErr;
  }

  let lastError: unknown;
  let sawDirect403 = false;

  for (let attempt = 0; attempt <= retries; attempt += 1) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    const headers = BROWSER_HEADER_PROFILES[attempt % BROWSER_HEADER_PROFILES.length];
    try {
      const res = await fetch(url, {
        signal: controller.signal,
        headers,
      });
      if (!res.ok) {
        const err = new UpstreamHttpError(res.status, `Upstream HTTP ${res.status}`);
        if (res.status === 404 || res.status === 400) {
          throw err;
        }
        if (res.status === 403) {
          sawDirect403 = true;
          // Try native HTTP/2 once before falling back to relay (bypasses HTTP/1.1 undici blocks)
          try {
            const h2 = await fetchViaHttp2(url, headers, Math.min(timeoutMs, 7000));
            return h2.data;
          } catch (h2Err) {
            if (h2Err instanceof UpstreamHttpError && h2Err.status === 404) {
              throw h2Err;
            }
          }
          // Cloud Run datacenter IP is 403-blocked by Fastly WAF: trip circuit breaker & use relay immediately
          directFplBlockedUntil = Date.now() + 10 * 60_000;
          console.warn('[FPL Direct 403] Switching to public FPL JSON relay for 10m:', url);
          return await fetchViaFplRelay(url, timeoutMs);
        }
        throw err;
      }
      return await res.json();
    } catch (err) {
      lastError = err;
      if (err instanceof UpstreamHttpError && (err.status === 404 || err.status === 400)) {
        throw err;
      }
      if (sawDirect403) {
        break;
      }
      if (attempt < retries) {
        await new Promise((resolve) => setTimeout(resolve, 350 * (attempt + 1)));
      }
    } finally {
      clearTimeout(timer);
    }
  }
  console.warn('[FPL Upstream Error]', url, lastError instanceof Error ? lastError.message : lastError);
  throw lastError;
}

async function getBootstrapData(forceRefresh = false): Promise<BootstrapPayload> {
  const now = Date.now();
  // Prevent burst storms against FPL API while still keeping live data fresh (30s force cooldown, 3m normal TTL)
  if (bootstrapCache) {
    if (!forceRefresh && now < bootstrapCache.expiresAt) {
      return bootstrapCache.data;
    }
    if (forceRefresh && bootstrapCache.data.isLiveApi && now - bootstrapCache.fetchedAt < 30_000) {
      return bootstrapCache.data;
    }
  }

  if (bootstrapInFlight) {
    return bootstrapInFlight;
  }

  bootstrapInFlight = fetchBootstrapDataInternal().finally(() => {
    bootstrapInFlight = null;
  });
  return bootstrapInFlight;
}

async function fetchBootstrapDataInternal(): Promise<BootstrapPayload> {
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

    bootstrapCache = { data: payload, expiresAt: Date.now() + 180 * 1000, fetchedAt: Date.now() };
    return payload;
  } catch {
    if (bootstrapCache?.data.isLiveApi) {
      return bootstrapCache.data;
    }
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
    bootstrapCache = { data: fallback, expiresAt: Date.now() + 30 * 1000, fetchedAt: Date.now() };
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
  const cacheKey = `${leagueId}:${currentGw}`;
  const cached = leagueCache.get(cacheKey);
  if (cached && Date.now() < cached.expiresAt) {
    return cached.data;
  }

  const standings = (await fetchJsonWithTimeout(
    `${FPL_API_BASE}/leagues-classic/${leagueId}/standings/?page_standings=1`,
    9000,
    1
  )) as {
    league?: { id?: number; name?: string };
    standings?: { results?: Array<Record<string, unknown>> };
  };

  const rawResults = standings.standings?.results ?? [];
  if (rawResults.length === 0) return null;

  const topResults = rawResults.slice(0, 10);
  const deepPickLimit = isDirectFplBlocked() ? 5 : 10;
  const batchSize = isDirectFplBlocked() ? 2 : 3;
  // Throttle rival picks into small batches so neither FPL WAF nor fallback relay gets rate-limited
  const rivals: MiniLeagueData['rivals'] = [];
  for (let i = 0; i < topResults.length; i += batchSize) {
    const chunk = topResults.slice(i, i + batchSize);
    const chunkRows = await Promise.all(
      chunk.map(async (r, chunkIdx) => {
        const globalIdx = i + chunkIdx;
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
        if (globalIdx >= deepPickLimit) {
          return {
            ...baseRow,
            activeChip: null,
            captainId: fallbackCaptainId,
            starterIds: [] as number[],
          };
        }
        try {
          const rp = (await fetchJsonWithTimeout(
            `${FPL_API_BASE}/entry/${rid}/event/${currentGw}/picks/`,
            5500,
            0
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
    rivals.push(...chunkRows);
    if (i + batchSize < Math.min(topResults.length, deepPickLimit)) {
      await new Promise((resolve) => setTimeout(resolve, isDirectFplBlocked() ? 220 : 120));
    }
  }

  const leagueData: MiniLeagueData = {
    id: Number(standings.league?.id ?? leagueId),
    name: String(standings.league?.name ?? fallbackName),
    managerCount: rawResults.length,
    rivals,
  };
  setBoundedCache(leagueCache, cacheKey, { data: leagueData, expiresAt: Date.now() + 300 * 1000 });
  return leagueData;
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
    res.status(400).json({ error: 'Please enter a valid numeric FPL Manager ID (digits only).' });
    return;
  }
  const managerId = Number.parseInt(rawId, 10);
  if (!Number.isFinite(managerId) || managerId <= 0) {
    res.status(400).json({ error: 'FPL Manager ID must be greater than 0.' });
    return;
  }

  const isPreviewOnly = req.query.preview === '1' || req.query.preview === 'true';
  const forceRefresh = req.query.force === '1' || req.query.force === 'true';

  // Step 1: Strictly verify the real official FPL Manager entry first (1 single lightweight call!)
  let entry: Record<string, unknown>;
  const cachedEntry = !forceRefresh ? entryCache.get(managerId) : undefined;
  if (cachedEntry && Date.now() < cachedEntry.expiresAt) {
    entry = cachedEntry.data;
  } else {
    try {
      entry = (await fetchJsonWithTimeout(
        `${FPL_API_BASE}/entry/${managerId}/`,
        11000,
        2
      )) as Record<string, unknown>;
      if (entry && entry.id) {
        setBoundedCache(entryCache, managerId, {
          data: entry,
          expiresAt: Date.now() + 180 * 1000,
        });
      }
    } catch (err) {
      if (err instanceof UpstreamHttpError && err.status === 404) {
        res.status(404).json({
          error: `No Fantasy Premier League team was found with Manager ID #${managerId}. Double-check your ID on fantasy.premierleague.com → Points → URL /entry/YOUR_ID/.`,
        });
        return;
      }
      const statusHint =
        err instanceof UpstreamHttpError ? ` (Premier League HTTP ${err.status})` : '';
      res.status(502).json({
        error: `Could not reach the official Premier League server to verify that Manager ID right now${statusHint}. Please wait 5 seconds and try again.`,
      });
      return;
    }
  }

  if (!entry || !entry.id) {
    res.status(404).json({
      error: `No Fantasy Premier League team was found with Manager ID #${managerId}.`,
    });
    return;
  }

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
  const emptyMiniLeague: MiniLeagueData = {
    id: 0,
    name: 'No Mini-League Joined Yet',
    managerCount: 0,
    rivals: [],
  };
  const officialManagerName =
    `${String(entry.player_first_name ?? '')} ${String(entry.player_last_name ?? '')}`.trim() ||
    `Manager #${managerId}`;
  const officialTeamName = String(entry.name ?? `FPL Squad #${managerId}`).trim();
  const regionName = String(entry.player_region_name ?? '').trim();
  const startedEvent = Math.max(1, Number(entry.started_event ?? 1) || 1);
  const entryCurrentEvent = Number(entry.current_event ?? 0) || 0;

  // Fast 1-request preview mode for onboarding confirmation (avoids any burst requests!)
  if (isPreviewOnly) {
    const rawPreviewVal = Number(entry.last_deadline_value ?? 1000);
    const rawPreviewBank = Number(entry.last_deadline_bank ?? 0);
    const previewAwaitingDeadline =
      entryCurrentEvent > 0 && startedEvent > entryCurrentEvent;
    const previewProfile: ManagerProfile = {
      id: Number(entry.id),
      managerName: officialManagerName,
      teamName: officialTeamName,
      regionName: regionName || undefined,
      overallRank: Number(entry.summary_overall_rank ?? 0),
      lastOverallRank: Number(entry.summary_overall_rank ?? 0),
      overallPoints: Number(entry.summary_overall_points ?? 0),
      gameweekPoints: Number(entry.summary_event_points ?? 0),
      teamValue: Number((rawPreviewVal / 10).toFixed(1)),
      bank: Number((rawPreviewBank / 10).toFixed(1)),
      freeTransfers: 1,
      activeChip: null,
      picks: [],
      miniLeague: primaryLeague
        ? {
            id: primaryLeague.id,
            name: primaryLeague.name,
            managerCount: primaryLeague.entryCount ?? 0,
            rivals: [],
          }
        : emptyMiniLeague,
      leagues: allLeagues,
      isLiveSynced: true,
      startedEvent,
      picksEvent: null,
      picksStatus: previewAwaitingDeadline ? 'awaiting_first_deadline' : undefined,
    };
    res.json(previewProfile);
    return;
  }

  // Full dashboard load: fetch manager's actual picks & primary league standings
  const bootstrap = await getBootstrapData(forceRefresh);
  const targetGw =
    entryCurrentEvent > 0 ? entryCurrentEvent : bootstrap.currentGw;

  let picksPayload: {
    active_chip?: string | null;
    entry_history?: Record<string, unknown>;
    picks?: Array<Record<string, unknown>>;
  } | null = null;
  let resolvedPicksGw: number | null = null;
  let sawNon404PicksError = false;

  // Build valid GW attempts respecting startedEvent (a team never has picks before startedEvent)
  const gwSet = new Set<number>();
  const addAttemptGw = (gw: number) => {
    if (Number.isFinite(gw) && gw >= startedEvent && gw >= 1 && gw <= 38) {
      gwSet.add(Math.trunc(gw));
    }
  };
  addAttemptGw(bootstrap.currentGw);
  addAttemptGw(entryCurrentEvent);
  if (startedEvent >= bootstrap.currentGw - 1) {
    addAttemptGw(startedEvent);
  }
  addAttemptGw(bootstrap.currentGw - 1);
  addAttemptGw(entryCurrentEvent - 1);
  const gwAttempts = Array.from(gwSet);

  for (const gw of gwAttempts) {
    try {
      const candidatePayload = (await fetchJsonWithTimeout(
        `${FPL_API_BASE}/entry/${managerId}/event/${gw}/picks/`,
        9500,
        2
      )) as {
        active_chip?: string | null;
        entry_history?: Record<string, unknown>;
        picks?: Array<Record<string, unknown>>;
      };
      if (Array.isArray(candidatePayload.picks) && candidatePayload.picks.length === 15) {
        picksPayload = candidatePayload;
        resolvedPicksGw = gw;
        break;
      }
    } catch (err) {
      if (!(err instanceof UpstreamHttpError && err.status === 404)) {
        sawNon404PicksError = true;
      }
    }
  }

  const picks = (picksPayload?.picks ?? []).map((p) => ({
    playerId: Number(p.element),
    position: Number(p.position),
    multiplier: Number(p.multiplier ?? 1) as 0 | 1 | 2 | 3,
    isCaptain: Boolean(p.is_captain),
    isViceCaptain: Boolean(p.is_vice_captain),
  }));

  const eh = picksPayload?.entry_history ?? {};

  // Load live standings for the primary league (user can switch to any other league on demand)
  let miniLeague: MiniLeagueData = primaryLeague
    ? {
        id: primaryLeague.id,
        name: primaryLeague.name,
        managerCount: primaryLeague.entryCount ?? 0,
        rivals: [],
      }
    : emptyMiniLeague;

  if (primaryLeague) {
    try {
      const fetched = await fetchClassicLeagueStandings(
        primaryLeague.id,
        resolvedPicksGw ?? targetGw,
        picks[0]?.playerId ?? 0,
        primaryLeague.name
      );
      if (fetched) {
        miniLeague = fetched;
      }
    } catch {
      // Keep league header if standings endpoint is temporarily rate-limited
    }
  }

  // Compute real available Free Transfers (1-5 FT) & previous GW rank from official PL history
  let syncedFreeTransfers = 1;
  let historyRowsCount = 0;
  let previousOverallRank: number | null = null;
  try {
    let rawHistory = !forceRefresh ? historyCache.get(managerId) : undefined;
    if (!rawHistory || Date.now() >= rawHistory.expiresAt) {
      const fetchedHistory = (await fetchJsonWithTimeout(
        `${FPL_API_BASE}/entry/${managerId}/history/`,
        8000,
        1
      )) as {
        current?: Array<Record<string, unknown>>;
        chips?: Array<{ event: number; name: string }>;
      };
      if (Array.isArray(fetchedHistory.current)) {
        rawHistory = { data: fetchedHistory, expiresAt: Date.now() + 180 * 1000 };
        setBoundedCache(historyCache, managerId, rawHistory);
      }
    }
    if (rawHistory && Array.isArray(rawHistory.data.current)) {
      const rows = rawHistory.data.current;
      historyRowsCount = rows.length;
      if (rows.length >= 2) {
        const prevRank = Number(rows[rows.length - 2].overall_rank ?? 0);
        if (Number.isFinite(prevRank) && prevRank > 0) {
          previousOverallRank = prevRank;
        }
      }
      if (rows.length > 0) {
        syncedFreeTransfers = computeFreeTransfersFromHistory(
          rows.map((row) => ({
            event: Number(row.event),
            event_transfers: Number(row.event_transfers ?? 0),
            event_transfers_cost: Number(row.event_transfers_cost ?? 0),
          })),
          rawHistory.data.chips ?? [],
          startedEvent
        );
      }
    }
  } catch {
    // Keep default 1 FT if history endpoint is temporarily unavailable
  }

  const hasOfficialPicks = picks.length === 15;
  const isAwaitingFirstDeadline =
    !hasOfficialPicks &&
    (startedEvent > bootstrap.currentGw || (!sawNon404PicksError && historyRowsCount === 0));

  const picksStatus: ManagerProfile['picksStatus'] = hasOfficialPicks
    ? 'synced'
    : isAwaitingFirstDeadline
    ? 'awaiting_first_deadline'
    : 'unavailable';

  const picksNotice = hasOfficialPicks
    ? undefined
    : isAwaitingFirstDeadline
    ? `${officialTeamName} joins in Gameweek ${startedEvent}. Official Fantasy Premier League keeps new squads private until the GW ${startedEvent} deadline passes. Pick your exact 15 players below right now, or tap Sync Live once GW ${startedEvent} locks.`
    : `Official Premier League did not return ${officialTeamName}'s 15-player squad right now. Tap Retry Live Sync to fetch your team.`;

  const rawTeamValue = Number(eh.value ?? entry.last_deadline_value ?? 1000);
  const rawBank = Number(eh.bank ?? entry.last_deadline_bank ?? 0);
  const currentOverallRank = Number(eh.overall_rank ?? entry.summary_overall_rank ?? 0);

  const profile: ManagerProfile = {
    id: Number(entry.id),
    managerName: officialManagerName,
    teamName: officialTeamName,
    regionName: regionName || undefined,
    overallRank: currentOverallRank,
    lastOverallRank: previousOverallRank ?? currentOverallRank,
    overallPoints: Number(eh.total_points ?? entry.summary_overall_points ?? 0),
    gameweekPoints: Number(eh.points ?? entry.summary_event_points ?? 0),
    teamValue: Number((rawTeamValue / 10).toFixed(1)),
    bank: Number((rawBank / 10).toFixed(1)),
    freeTransfers: syncedFreeTransfers,
    activeChip: picksPayload?.active_chip ?? null,
    picks: hasOfficialPicks ? picks : [],
    miniLeague,
    leagues: allLeagues,
    isLiveSynced: hasOfficialPicks || isAwaitingFirstDeadline,
    startedEvent,
    picksEvent: resolvedPicksGw,
    picksStatus,
    picksNotice,
  };

  res.json(profile);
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
    let cachedHist = historyCache.get(managerId);
    if (!cachedHist || Date.now() >= cachedHist.expiresAt) {
      const fetched = (await fetchJsonWithTimeout(`${FPL_API_BASE}/entry/${managerId}/history/`)) as {
        current?: Array<Record<string, unknown>>;
        chips?: Array<{ event: number; name: string }>;
      };
      if (!Array.isArray(fetched.current) || fetched.current.length === 0) {
        throw new Error('No live history');
      }
      cachedHist = { data: fetched, expiresAt: Date.now() + 180 * 1000 };
      setBoundedCache(historyCache, managerId, cachedHist);
    }

    const raw = cachedHist.data;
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
        transfers: Number(row.event_transfers ?? 0),
        transfersCost: Number(row.event_transfers_cost ?? 0),
        chipPlayed: chipByGw.get(ev) ?? null,
      };
    });
    const freeTransfers = computeFreeTransfersFromHistory(
      raw.current.map((row) => ({
        event: Number(row.event),
        event_transfers: Number(row.event_transfers ?? 0),
        event_transfers_cost: Number(row.event_transfers_cost ?? 0),
      })),
      raw.chips ?? []
    );
    res.json({ history, freeTransfers, isLive: true });
  } catch {
    res.json({ history: buildFallbackHistory(), freeTransfers: 1, isLive: false });
  }
});

app.get('/api/fpl/player/:playerId/h2h', async (req, res) => {
  const rawId = String(req.params.playerId ?? '').trim();
  if (!/^\d{1,6}$/.test(rawId)) {
    res.status(400).json({ error: 'Invalid numeric FPL player ID.' });
    return;
  }
  const playerId = Number.parseInt(rawId, 10);
  const bootstrap = await getBootstrapData();
  const player = bootstrap.players.find((p) => p.id === playerId);
  if (!player) {
    res.status(404).json({ error: 'Player not found in current FPL dataset.' });
    return;
  }

  const teamsById = new Map(bootstrap.teams.map((t) => [t.id, t]));
  const nextGw = bootstrap.nextGw;

  // Determine upcoming fixture in nextGw (or earliest upcoming fixture if blank)
  const nextGwFix = bootstrap.fixtures.find(
    (f) => f.event === nextGw && (f.teamH === player.teamId || f.teamA === player.teamId)
  );
  const isBlankNextGw = !nextGwFix;
  const upcomingFix =
    nextGwFix ??
    bootstrap.fixtures
      .filter((f) => f.event > nextGw && (f.teamH === player.teamId || f.teamA === player.teamId))
      .sort((a, b) => a.event - b.event)[0] ??
    null;

  const nextOpponentId = upcomingFix
    ? upcomingFix.teamH === player.teamId
      ? upcomingFix.teamA
      : upcomingFix.teamH
    : null;
  const nextIsHome = upcomingFix ? upcomingFix.teamH === player.teamId : true;
  const nextDifficulty: 1 | 2 | 3 | 4 | 5 = upcomingFix
    ? nextIsHome
      ? upcomingFix.teamHDifficulty
      : upcomingFix.teamADifficulty
    : 3;
  const nextOpponentTeam = nextOpponentId ? teamsById.get(nextOpponentId) : undefined;

  const nextFixture: PlayerH2HReport['nextFixture'] = upcomingFix && nextOpponentId
    ? {
        event: isBlankNextGw ? nextGw : upcomingFix.event,
        opponentId: nextOpponentId,
        opponentName: nextOpponentTeam?.name ?? 'Opponent',
        opponentShort: nextOpponentTeam?.shortName ?? 'OPP',
        isHome: nextIsHome,
        difficulty: nextDifficulty,
        isBlank: isBlankNextGw,
        kickoffTime: upcomingFix.kickoffTime ?? '',
      }
    : {
        event: nextGw,
        opponentId: 0,
        opponentName: 'Blank Gameweek',
        opponentShort: 'BGW',
        isHome: true,
        difficulty: 3,
        isBlank: true,
        kickoffTime: '',
      };

  // Club-vs-Club meetings already played this season from bootstrap.fixtures
  const clubH2hMatches: ClubH2HMatch[] = nextOpponentId
    ? bootstrap.fixtures
        .filter(
          (f) =>
            (f.finished || f.finishedProvisional) &&
            f.teamHScore !== null &&
            f.teamAScore !== null &&
            ((f.teamH === player.teamId && f.teamA === nextOpponentId) ||
              (f.teamA === player.teamId && f.teamH === nextOpponentId))
        )
        .sort((a, b) => b.event - a.event)
        .map((f) => {
          const wasHome = f.teamH === player.teamId;
          const myScore = wasHome ? Number(f.teamHScore ?? 0) : Number(f.teamAScore ?? 0);
          const oppScore = wasHome ? Number(f.teamAScore ?? 0) : Number(f.teamHScore ?? 0);
          const result: 'W' | 'D' | 'L' =
            myScore > oppScore ? 'W' : myScore === oppScore ? 'D' : 'L';
          return {
            round: f.event,
            wasHome,
            opponentShort: nextOpponentTeam?.shortName ?? 'OPP',
            scoreline: `${myScore}-${oppScore}`,
            result,
            kickoffTime: f.kickoffTime ?? '',
          };
        })
    : [];

  // Map (round, opponentId, wasHome) -> FDR difficulty for this player's club across season fixtures
  const fdrLookup = new Map<string, number>();
  for (const f of bootstrap.fixtures) {
    if (f.teamH === player.teamId) {
      fdrLookup.set(`${f.event}-${f.teamA}-H`, f.teamHDifficulty);
    } else if (f.teamA === player.teamId) {
      fdrLookup.set(`${f.event}-${f.teamH}-A`, f.teamADifficulty);
    }
  }

  let rawSummary: {
    history?: Array<Record<string, unknown>>;
    fixtures?: Array<Record<string, unknown>>;
    history_past?: Array<Record<string, unknown>>;
  } | null = null;
  let isLive = false;

  if (bootstrap.isLiveApi) {
    try {
      let cached = elementSummaryCache.get(playerId);
      if (!cached || Date.now() >= cached.expiresAt) {
        const fetched = (await fetchJsonWithTimeout(
          `${FPL_API_BASE}/element-summary/${playerId}/`
        )) as {
          history?: Array<Record<string, unknown>>;
          fixtures?: Array<Record<string, unknown>>;
          history_past?: Array<Record<string, unknown>>;
        };
        if (Array.isArray(fetched.history)) {
          cached = { data: fetched, expiresAt: Date.now() + 5 * 60_000 };
          setBoundedCache(elementSummaryCache, playerId, cached, 400);
        }
      }
      if (cached) {
        rawSummary = cached.data;
        isLive = true;
      }
    } catch {
      rawSummary = null;
      isLive = false;
    }
  }

  const allMatches: PlayerH2HMatch[] = (rawSummary?.history ?? []).map((row) => {
    const oppId = Number(row.opponent_team ?? 0);
    const oppTeam = teamsById.get(oppId);
    const wasHome = Boolean(row.was_home);
    const hScore = Number(row.team_h_score ?? 0);
    const aScore = Number(row.team_a_score ?? 0);
    const myScore = wasHome ? hScore : aScore;
    const oppScore = wasHome ? aScore : hScore;
    const result: 'W' | 'D' | 'L' =
      myScore > oppScore ? 'W' : myScore === oppScore ? 'D' : 'L';
    const xG = Number(row.expected_goals ?? 0);
    const xA = Number(row.expected_assists ?? 0);
    const xGI = Number(row.expected_goal_involvements ?? xG + xA);

    return {
      round: Number(row.round ?? 0),
      opponentId: oppId,
      opponentShort: oppTeam?.shortName ?? 'OPP',
      opponentName: oppTeam?.name ?? 'Opponent',
      wasHome,
      scoreline: `${myScore}-${oppScore}`,
      result,
      minutes: Number(row.minutes ?? 0),
      points: Number(row.total_points ?? 0),
      goals: Number(row.goals_scored ?? 0),
      assists: Number(row.assists ?? 0),
      cleanSheets: Number(row.clean_sheets ?? 0),
      goalsConceded: Number(row.goals_conceded ?? 0),
      bonus: Number(row.bonus ?? 0),
      bps: Number(row.bps ?? 0),
      xG: Number(xG.toFixed(2)),
      xA: Number(xA.toFixed(2)),
      xGI: Number(xGI.toFixed(2)),
      kickoffTime: String(row.kickoff_time ?? ''),
    };
  });

  const playedMatches = allMatches.filter((m) => m.minutes > 0);
  const h2hMatches = nextOpponentId
    ? allMatches.filter((m) => m.opponentId === nextOpponentId).sort((a, b) => b.round - a.round)
    : [];

  const h2hPlayedCount = h2hMatches.length;
  const h2hTotalPts = h2hMatches.reduce((acc, m) => acc + m.points, 0);
  const h2hGoals = h2hMatches.reduce((acc, m) => acc + m.goals, 0);
  const h2hAssists = h2hMatches.reduce((acc, m) => acc + m.assists, 0);
  const h2hCleanSheets = h2hMatches.reduce((acc, m) => acc + m.cleanSheets, 0);
  const h2hAvgMins =
    h2hPlayedCount > 0
      ? Math.round(h2hMatches.reduce((acc, m) => acc + m.minutes, 0) / h2hPlayedCount)
      : 0;
  const h2hTotalXgi = Number(
    h2hMatches.reduce((acc, m) => acc + m.xGI, 0).toFixed(2)
  );
  const h2hAvgPts =
    h2hPlayedCount > 0 ? Number((h2hTotalPts / h2hPlayedCount).toFixed(1)) : 0;

  // Venue split (Home vs Away)
  const homePlayed = playedMatches.filter((m) => m.wasHome);
  const awayPlayed = playedMatches.filter((m) => !m.wasHome);
  const homeAvgPts =
    homePlayed.length > 0
      ? Number((homePlayed.reduce((s, m) => s + m.points, 0) / homePlayed.length).toFixed(1))
      : 0;
  const awayAvgPts =
    awayPlayed.length > 0
      ? Number((awayPlayed.reduce((s, m) => s + m.points, 0) / awayPlayed.length).toFixed(1))
      : 0;
  const nextVenueAvgPts = nextIsHome ? homeAvgPts : awayAvgPts;

  // Performance vs same FDR tier as next opponent
  let sameFdrMatches = playedMatches.filter((m) => {
    const d = fdrLookup.get(`${m.round}-${m.opponentId}-${m.wasHome ? 'H' : 'A'}`);
    return d === nextDifficulty;
  });
  if (sameFdrMatches.length === 0) {
    // Broaden to easy (1-2), medium (3), hard (4-5)
    sameFdrMatches = playedMatches.filter((m) => {
      const d = fdrLookup.get(`${m.round}-${m.opponentId}-${m.wasHome ? 'H' : 'A'}`) ?? 3;
      if (nextDifficulty <= 2) return d <= 2;
      if (nextDifficulty >= 4) return d >= 4;
      return d === 3;
    });
  }
  const sameFdrAvgPts =
    sameFdrMatches.length > 0
      ? Number(
          (sameFdrMatches.reduce((s, m) => s + m.points, 0) / sameFdrMatches.length).toFixed(1)
        )
      : 0;

  // Recent 5 matches (most recent first)
  const recentMatches = allMatches.slice(-5).reverse();
  const last5AvgPts =
    recentMatches.length > 0
      ? Number(
          (recentMatches.reduce((s, m) => s + m.points, 0) / recentMatches.length).toFixed(1)
        )
      : Number(player.form.toFixed(1));
  const last5AvgMins =
    recentMatches.length > 0
      ? Math.round(recentMatches.reduce((s, m) => s + m.minutes, 0) / recentMatches.length)
      : 0;

  const seasonAvgPts =
    playedMatches.length > 0
      ? Number((playedMatches.reduce((s, m) => s + m.points, 0) / playedMatches.length).toFixed(1))
      : 0;

  const pastSeasons: PlayerPastSeason[] = (rawSummary?.history_past ?? [])
    .slice(-2)
    .reverse()
    .map((ps) => ({
      seasonName: String(ps.season_name ?? ''),
      totalPoints: Number(ps.total_points ?? 0),
      minutes: Number(ps.minutes ?? 0),
      goals: Number(ps.goals_scored ?? 0),
      assists: Number(ps.assists ?? 0),
      cleanSheets: Number(ps.clean_sheets ?? 0),
    }));

  // Compute data-backed H2H Pick Verdict
  const reasons: string[] = [];
  let verdict: H2HVerdictTone = 'solid_pick';
  let verdictLabel = 'Solid Option';
  let verdictSummary = '';

  const isRuledOut =
    isBlankNextGw ||
    player.status === 'i' ||
    player.status === 's' ||
    player.status === 'u' ||
    player.chanceOfPlayingNextRound === 0;
  const isDoubtful =
    !isRuledOut &&
    (player.status === 'd' ||
      (player.chanceOfPlayingNextRound !== null && player.chanceOfPlayingNextRound < 75));

  if (isRuledOut) {
    verdict = 'avoid';
    verdictLabel = 'Avoid / Bench';
    verdictSummary = isBlankNextGw
      ? `No fixture scheduled in GW ${nextGw}.`
      : player.news || 'Currently unavailable for selection.';
    reasons.push(verdictSummary);
  } else {
    let score = 0;

    // 1. Direct H2H record vs upcoming opponent
    if (h2hPlayedCount > 0) {
      if (h2hAvgPts >= 6) {
        score += 2.2;
        const returnsBits = [
          h2hGoals > 0 ? `${h2hGoals}G` : '',
          h2hAssists > 0 ? `${h2hAssists}A` : '',
          h2hCleanSheets > 0 && player.elementType <= 2 ? `${h2hCleanSheets} CS` : '',
        ].filter(Boolean);
        reasons.push(
          `Strong H2H vs ${nextFixture.opponentShort}: ${h2hAvgPts} pts/game (${h2hTotalPts} pts${returnsBits.length ? `, ${returnsBits.join(', ')}` : ''})`
        );
      } else if (h2hAvgPts >= 3.5) {
        score += 0.6;
        reasons.push(
          `Steady H2H vs ${nextFixture.opponentShort}: ${h2hAvgPts} pts/game across ${h2hPlayedCount} meeting${h2hPlayedCount > 1 ? 's' : ''}`
        );
      } else {
        score -= 1.4;
        reasons.push(
          `Quiet H2H vs ${nextFixture.opponentShort}: only ${h2hAvgPts} pts across ${h2hPlayedCount} meeting${h2hPlayedCount > 1 ? 's' : ''} (${h2hAvgMins} mins avg)`
        );
      }
    } else if (sameFdrMatches.length > 0) {
      if (sameFdrAvgPts >= 5.5) {
        score += 1.2;
        reasons.push(
          `Thrives vs FDR ${nextDifficulty} clubs: ${sameFdrAvgPts} pts/game across ${sameFdrMatches.length} matches`
        );
      } else if (sameFdrAvgPts <= 2.8) {
        score -= 1.0;
        reasons.push(
          `Struggles vs FDR ${nextDifficulty} clubs: ${sameFdrAvgPts} pts/game across ${sameFdrMatches.length} matches`
        );
      }
    }

    // 2. Fixture Difficulty & Venue split
    if (nextDifficulty <= 2) {
      score += 1.6;
      reasons.push(
        `Favourable FDR ${nextDifficulty} matchup ${nextIsHome ? 'at Home' : 'Away'} vs ${nextFixture.opponentShort}`
      );
    } else if (nextDifficulty >= 4) {
      score -= 1.3;
      reasons.push(
        `Tough FDR ${nextDifficulty} test ${nextIsHome ? 'at Home' : 'Away'} vs ${nextFixture.opponentShort}`
      );
    }

    const venueSample = nextIsHome ? homePlayed.length : awayPlayed.length;
    if (venueSample >= 3) {
      if (nextVenueAvgPts >= 5.5) {
        score += 1.1;
        reasons.push(
          `Reliable ${nextIsHome ? 'at Home' : 'Away'}: ${nextVenueAvgPts} pts/match (${venueSample} apps)`
        );
      } else if (nextVenueAvgPts <= 2.8) {
        score -= 0.9;
        reasons.push(
          `Low ${nextIsHome ? 'Home' : 'Away'} return: ${nextVenueAvgPts} pts/match (${venueSample} apps)`
        );
      }
    }

    // 3. Recent 5-GW form & minutes security
    if (recentMatches.length >= 3) {
      if (last5AvgMins < 45) {
        score -= 2.2;
        reasons.push(`Minutes risk: averaged just ${last5AvgMins} mins over the last 5 matches`);
      } else if (last5AvgPts >= 5.5) {
        score += 1.4;
        reasons.push(`In hot form: ${last5AvgPts} pts/match over the last ${recentMatches.length} GWs`);
      } else if (last5AvgPts <= 2.4) {
        score -= 1.1;
        reasons.push(`Cold recent form: ${last5AvgPts} pts/match over the last ${recentMatches.length} GWs`);
      }
    } else if (player.xPts >= 5.5) {
      score += 1.0;
    }

    // 4. Projected xPts tiebreaker
    if (player.xPts >= 6.0) score += 1.0;
    else if (player.xPts < 3.0) score -= 0.8;

    // 5. Doubtful fitness flag
    if (isDoubtful) {
      score -= 2.0;
      reasons.unshift(
        player.news || `Fitness doubt (${player.chanceOfPlayingNextRound ?? 50}% chance of playing)`
      );
    }

    if (score >= 2.6 && !isDoubtful) {
      verdict = 'strong_pick';
      verdictLabel = 'Strong Pick';
      verdictSummary = `H2H record, venue split, and GW ${nextGw} matchup strongly support starting or bringing in ${player.webName}.`;
    } else if (score >= 0.4) {
      verdict = 'solid_pick';
      verdictLabel = 'Solid Option';
      verdictSummary = `${player.webName} profiles as a playable option for GW ${nextGw} vs ${nextFixture.opponentShort}.`;
    } else if (score >= -1.6) {
      verdict = 'risky_pick';
      verdictLabel = 'Risky Pick';
      verdictSummary = `Mixed H2H / fixture signals — consider benching or comparing alternatives before locking in.`;
    } else {
      verdict = 'avoid';
      verdictLabel = 'Avoid / Bench';
      verdictSummary = `Poor H2H, minutes, or fixture outlook for GW ${nextGw} — look for a stronger option.`;
    }

    if (reasons.length === 0) {
      reasons.push(
        `Projected ${player.xPts.toFixed(1)} xPts vs ${nextFixture.opponentShort} (${nextIsHome ? 'H' : 'A'}) · Form ${player.form.toFixed(1)}`
      );
    }
  }

  const payload: PlayerH2HReport = {
    playerId,
    isLive,
    nextFixture,
    h2hMatches,
    clubH2hMatches,
    h2hSummary: {
      matchesPlayed: h2hPlayedCount,
      totalPoints: h2hTotalPts,
      avgPoints: h2hAvgPts,
      goals: h2hGoals,
      assists: h2hAssists,
      cleanSheets: h2hCleanSheets,
      avgMinutes: h2hAvgMins,
      totalXgi: h2hTotalXgi,
    },
    venueSplit: {
      homeMatches: homePlayed.length,
      homeAvgPts,
      awayMatches: awayPlayed.length,
      awayAvgPts,
      nextVenueAvgPts,
      nextVenueLabel: nextIsHome ? 'Home' : 'Away',
    },
    fdrTierSplit: {
      targetDifficulty: nextDifficulty,
      matchesPlayed: sameFdrMatches.length,
      avgPoints: sameFdrAvgPts,
    },
    recentMatches,
    last5AvgPts,
    seasonAvgPts,
    seasonMatchesPlayed: playedMatches.length,
    pastSeasons,
    verdict,
    verdictLabel,
    verdictSummary,
    reasons: reasons.slice(0, 3),
  };

  res.json(payload);
});

// ---------------------------------------------------------------------------
// 2. GEMINI-POWERED FPL COPILOT (SERVER-SIDE ONLY)
// ---------------------------------------------------------------------------
let cachedGeminiAi: GoogleGenAI | null = null;
let cachedGeminiKey = '';

function getGeminiClient(): GoogleGenAI | null {
  const key = process.env.GEMINI_API_KEY?.trim() ?? '';
  if (!key) return null;
  if (!cachedGeminiAi || cachedGeminiKey !== key) {
    cachedGeminiKey = key;
    cachedGeminiAi = new GoogleGenAI({
      apiKey: key,
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    });
  }
  return cachedGeminiAi;
}

const COPILOT_SYSTEM_INSTRUCTION =
  'You are FPL Oracle Copilot, a sharp, concise Fantasy Premier League data analyst. Give concrete, data-backed recommendations using the manager squad context provided (expected points xPts, fixture difficulty, injuries/suspensions, set-piece takers, and BGW/DGW chip timing). Keep responses structured in 3–5 concise bullet points plus a clear 1-line **Verdict:** at the end. Never fabricate scores that contradict the provided context.';

app.post('/api/copilot', async (req, res) => {
  const { prompt, squadContext, history, stream: wantStream } = req.body as {
    prompt?: unknown;
    squadContext?: unknown;
    history?: unknown;
    stream?: unknown;
  };

  if (typeof prompt !== 'string' || prompt.trim().length < 2 || prompt.length > 1000) {
    res.status(400).json({ error: 'Please enter a valid question (2–1000 characters).' });
    return;
  }

  const geminiAi = getGeminiClient();
  if (!geminiAi) {
    res.status(503).json({
      error:
        'Gemini API key is not configured on the server. Please check GEMINI_API_KEY in Settings > Secrets.',
    });
    return;
  }

  const contextStr =
    typeof squadContext === 'string' ? squadContext.slice(0, 4000) : 'No squad context provided.';

  const priorHistoryLines: string[] = [];
  if (Array.isArray(history)) {
    const safeRecent = history.slice(-6);
    for (const item of safeRecent) {
      if (
        item &&
        typeof item === 'object' &&
        (item.role === 'user' || item.role === 'assistant') &&
        typeof item.content === 'string' &&
        item.content.trim().length > 0
      ) {
        const speaker = item.role === 'user' ? 'Manager' : 'Copilot';
        priorHistoryLines.push(`${speaker}: ${item.content.trim().slice(0, 600)}`);
      }
    }
  }

  const historyBlock =
    priorHistoryLines.length > 0
      ? `\n\nRecent Conversation:\n${priorHistoryLines.join('\n')}`
      : '';

  const fullInput = `Current Squad & Gameweek Context:\n${contextStr}${historyBlock}\n\nManager Question: ${prompt.trim()}`;

  const useStream = wantStream === true;

  if (useStream) {
    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();

    const writeSse = (payload: Record<string, unknown>) => {
      if (!res.writableEnded) {
        res.write(`data: ${JSON.stringify(payload)}\n\n`);
      }
    };

    try {
      const eventStream = await geminiAi.interactions.create({
        model: 'gemini-helium',
        input: fullInput,
        system_instruction: COPILOT_SYSTEM_INSTRUCTION,
        generation_config: {
          thinking_level: 'minimal',
        },
        stream: true,
        store: false,
      });

      let fullText = '';
      for await (const ev of eventStream) {
        if (ev.event_type === 'step.delta' && ev.delta?.type === 'text' && ev.delta.text) {
          fullText += ev.delta.text;
          writeSse({ delta: ev.delta.text });
        }
      }

      if (!fullText.trim()) {
        writeSse({ error: 'Copilot returned an empty response. Please try again.' });
      } else {
        writeSse({ done: true });
      }
      res.end();
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to reach Gemini API';
      writeSse({ error: `FPL Copilot could not complete the request: ${message}` });
      res.end();
    }
    return;
  }

  try {
    const interaction = await geminiAi.interactions.create({
      model: 'gemini-helium',
      input: fullInput,
      system_instruction: COPILOT_SYSTEM_INSTRUCTION,
      generation_config: {
        thinking_level: 'minimal',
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
type BillingCurrency = 'NGN' | 'USD' | 'GBP';

const ALLOWED_CURRENCIES: readonly BillingCurrency[] = ['NGN', 'USD', 'GBP'] as const;

const PLANS: Record<
  'monthly' | 'season',
  {
    name: string;
    amountNgn: number;
    prices: Record<BillingCurrency, { displayAmount: number; minorUnits: number; symbol: string }>;
    billingTermsByCurrency: Record<BillingCurrency, string>;
    billingTerms: string;
  }
> = {
  monthly: {
    name: 'FPL Oracle Pro — Monthly Pass',
    amountNgn: 1000,
    prices: {
      NGN: { displayAmount: 1000, minorUnits: 1000 * 100, symbol: '₦' },
      USD: { displayAmount: 4, minorUnits: 4 * 100, symbol: '$' },
      GBP: { displayAmount: 3, minorUnits: 3 * 100, symbol: '£' },
    },
    billingTermsByCurrency: {
      NGN: '₦1,000 billed monthly · Cancel anytime with 1 click',
      USD: '$4 billed monthly · Cancel anytime with 1 click',
      GBP: '£3 billed monthly · Cancel anytime with 1 click',
    },
    billingTerms: '₦1,000 billed monthly · Cancel anytime with 1 click',
  },
  season: {
    name: 'FPL Oracle Pro — Full Season Pass',
    amountNgn: 6500,
    prices: {
      NGN: { displayAmount: 6500, minorUnits: 6500 * 100, symbol: '₦' },
      USD: { displayAmount: 25, minorUnits: 25 * 100, symbol: '$' },
      GBP: { displayAmount: 19, minorUnits: 19 * 100, symbol: '£' },
    },
    billingTermsByCurrency: {
      NGN: '₦6,500 one-time payment · Valid through GW 38 · No auto-renewal',
      USD: '$25 one-time payment · Valid through GW 38 · No auto-renewal',
      GBP: '£19 one-time payment · Valid through GW 38 · No auto-renewal',
    },
    billingTerms: '₦6,500 one-time payment · Valid through GW 38 · No auto-renewal',
  },
};

function sanitizeCurrency(raw: unknown): BillingCurrency {
  if (typeof raw === 'string') {
    const upper = raw.trim().toUpperCase();
    if ((ALLOWED_CURRENCIES as readonly string[]).includes(upper)) {
      return upper as BillingCurrency;
    }
  }
  return 'NGN';
}

interface VerifiedReceiptRecord {
  reference: string;
  planId: 'monthly' | 'season';
  planName: string;
  amountNgn: number;
  displayAmount?: number;
  currency: BillingCurrency;
  email: string;
  channel: 'Card' | 'Bank Transfer' | 'USSD' | 'Apple / Google Pay' | 'Direct Bank Transfer';
  gateway?: 'paystack' | 'lemonsqueezy' | 'direct_transfer';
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

const DEFAULT_ADMIN_EMAILS = ['devbytehq247@gmail.com', 'dahagames72@gmail.com'];
const AUTH_SESSION_SECRET = crypto.randomBytes(32).toString('hex');

function getConfiguredAdminEmails(): string[] {
  const raw = (process.env.ADMIN_EMAIL || '').trim();
  const fromEnv = raw
    .split(',')
    .map((e) => e.trim().toLowerCase())
    .filter((e) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e));
  return Array.from(new Set([...DEFAULT_ADMIN_EMAILS, ...fromEnv]));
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

interface LemonSqueezyConfig {
  configured: boolean;
  apiKey: string | null;
  storeId: string | null;
  monthlyVariantId: string | null;
  seasonVariantId: string | null;
  webhookSecret: string | null;
  missingFields: string[];
}

function getLemonSqueezyConfig(): LemonSqueezyConfig {
  const cleanEnv = (v: string | undefined) =>
    (v ?? '').trim().replace(/^['"]+|['"]+$/g, '').trim();

  const apiKey = cleanEnv(process.env.LEMONSQUEEZY_API_KEY);
  const storeId = cleanEnv(process.env.LEMONSQUEEZY_STORE_ID);
  const monthlyVariantId = cleanEnv(process.env.LEMONSQUEEZY_MONTHLY_VARIANT_ID);
  const seasonVariantId = cleanEnv(process.env.LEMONSQUEEZY_SEASON_VARIANT_ID);
  const webhookSecret = cleanEnv(process.env.LEMONSQUEEZY_WEBHOOK_SECRET);

  const missingFields: string[] = [];
  if (!apiKey) missingFields.push('LEMONSQUEEZY_API_KEY');
  if (!/^\d+$/.test(storeId)) missingFields.push('LEMONSQUEEZY_STORE_ID');
  if (!/^\d+$/.test(monthlyVariantId)) missingFields.push('LEMONSQUEEZY_MONTHLY_VARIANT_ID');
  if (!/^\d+$/.test(seasonVariantId)) missingFields.push('LEMONSQUEEZY_SEASON_VARIANT_ID');

  return {
    configured: missingFields.length === 0,
    apiKey: apiKey || null,
    storeId: /^\d+$/.test(storeId) ? storeId : null,
    monthlyVariantId: /^\d+$/.test(monthlyVariantId) ? monthlyVariantId : null,
    seasonVariantId: /^\d+$/.test(seasonVariantId) ? seasonVariantId : null,
    webhookSecret: webhookSecret || null,
    missingFields,
  };
}

interface PendingLemonOrder {
  reference: string;
  planId: 'monthly' | 'season';
  email: string;
  currency: BillingCurrency;
  variantId: string;
  createdAt: number;
}

const pendingLemonOrders = new Map<string, PendingLemonOrder>();

function savePendingLemonOrder(order: PendingLemonOrder): void {
  if (pendingLemonOrders.size >= 2000) {
    const oldestKey = pendingLemonOrders.keys().next().value;
    if (oldestKey !== undefined) pendingLemonOrders.delete(oldestKey);
  }
  pendingLemonOrders.set(order.reference, order);
}

function sanitizeLemonCheckoutUrl(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  try {
    const parsed = new URL(raw.trim());
    if (parsed.protocol !== 'https:') return null;
    // Allow official Lemon Squeezy checkout domains
    const host = parsed.hostname.toLowerCase();
    if (host === 'lemonsqueezy.com' || host.endsWith('.lemonsqueezy.com')) {
      return parsed.toString();
    }
    return null;
  } catch {
    return null;
  }
}

app.get('/api/payments/config', (_req, res) => {
  const keyInfo = getPaystackKeyInfo();
  const lsCfg = getLemonSqueezyConfig();
  res.json({
    gateway: lsCfg.configured ? 'hybrid' : 'paystack',
    liveConfigured: Boolean(keyInfo.secretKey),
    isPaystackTestKey: keyInfo.status === 'test',
    paystackKeyStatus: keyInfo.status,
    lemonSqueezyConfigured: lsCfg.configured,
    stripeConfigured: false,
    merchantName: (process.env.MERCHANT_NAME ?? 'FPL Oracle').trim() || 'FPL Oracle',
    supportEmail: (process.env.MERCHANT_SUPPORT_EMAIL ?? 'devbytehq247@gmail.com').trim() || 'devbytehq247@gmail.com',
    hasWhatsappAccess: Boolean(sanitizeWhatsappDigits(process.env.MERCHANT_WHATSAPP_NUMBER)),
    hasBookingAccess: Boolean(sanitizeHttpsUrl(process.env.MERCHANT_BOOKING_URL)),
    supportedCurrencies: ALLOWED_CURRENCIES,
  });
});

app.post('/api/payments/paystack/initialize', async (req, res) => {
  const { planId, email, channel, currency } = req.body as {
    planId?: unknown;
    email?: unknown;
    channel?: unknown;
    currency?: unknown;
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

  const selectedCurrency = sanitizeCurrency(currency);
  const allowedChannels = ['Card', 'Bank Transfer', 'USSD', 'Apple / Google Pay'] as const;
  const selectedChannel = allowedChannels.includes(channel as (typeof allowedChannels)[number])
    ? (channel as (typeof allowedChannels)[number])
    : 'Card';

  const plan = PLANS[planId];
  const priceSpec = plan.prices[selectedCurrency];
  const billingTerms = plan.billingTermsByCurrency[selectedCurrency];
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
      const paystackChannels =
        selectedCurrency === 'NGN'
          ? ['card', 'bank', 'ussd', 'bank_transfer', 'apple_pay']
          : ['card', 'apple_pay'];

      const paystackRes = await fetch('https://api.paystack.co/transaction/initialize', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${keyInfo.secretKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          email: cleanEmail,
          amount: priceSpec.minorUnits, // Server-enforced kobo / cents / pence
          currency: selectedCurrency,
          reference,
          callback_url: callbackUrl,
          channels: paystackChannels,
          metadata: {
            planId,
            planName: plan.name,
            currency: selectedCurrency,
            channelPreference: selectedChannel,
            merchant: 'FPL Oracle',
            custom_fields: [
              { display_name: 'Plan', variable_name: 'plan_name', value: plan.name },
              { display_name: 'Currency', variable_name: 'currency', value: selectedCurrency },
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
        displayAmount: priceSpec.displayAmount,
        currency: selectedCurrency,
        billingTerms,
        merchantName: 'FPL Oracle',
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
      'Paystack checkout is not active yet. Add your PAYSTACK_SECRET_KEY in Settings > Secrets, or switch currency to USD/GBP to pay via Lemon Squeezy.',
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
      error: 'Automated Paystack verification is not configured yet.',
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
        currency?: string;
        customer?: { email?: string };
        metadata?: { planId?: 'monthly' | 'season'; currency?: string };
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
    const verifiedCurrency = sanitizeCurrency(data.data.currency ?? data.data.metadata?.currency);
    const expectedSpec = plan.prices[verifiedCurrency];
    const paidMinor = Number(data.data.amount ?? 0);
    if (!Number.isFinite(paidMinor) || paidMinor < expectedSpec.minorUnits) {
      res.status(402).json({ error: 'Verified payment amount does not match the selected plan price.' });
      return;
    }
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
      amountNgn: plan.amountNgn,
      displayAmount: Math.round(paidMinor / 100),
      currency: verifiedCurrency,
      email: customerEmail,
      channel: channelMap[String(data.data.channel ?? 'card')] ?? 'Card',
      merchantName: 'FPL Oracle',
      paidAt: data.data.paid_at ?? new Date().toISOString(),
      mode: 'live',
      billingTerms: plan.billingTermsByCurrency[verifiedCurrency],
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
    res.status(503).json({ error: 'Paystack webhook verification is not configured.' });
    return;
  }

  const signature = String(req.headers['x-paystack-signature'] ?? '');
  const rawPayload = (req as express.Request & { rawBody?: Buffer }).rawBody ?? Buffer.from(JSON.stringify(req.body));
  const expected = crypto
    .createHmac('sha512', secret)
    .update(rawPayload)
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
      currency?: string;
      customer?: { email?: string };
      metadata?: { planId?: 'monthly' | 'season'; currency?: string };
      paid_at?: string;
    };
  };

  if (event.event === 'charge.success' && event.data?.reference) {
    const planId = event.data.metadata?.planId === 'season' ? 'season' : 'monthly';
    const plan = PLANS[planId];
    const verifiedCurrency = sanitizeCurrency(event.data.currency ?? event.data.metadata?.currency);
    const expectedSpec = plan.prices[verifiedCurrency];
    const paidMinor = Number(event.data.amount ?? 0);
    if (Number.isFinite(paidMinor) && paidMinor >= expectedSpec.minorUnits) {
      const customerEmail = event.data.customer?.email ?? 'manager@fploracle.app';
      verifiedReceipts.set(event.data.reference, {
        reference: event.data.reference,
        planId,
        planName: plan.name,
        amountNgn: plan.amountNgn,
        displayAmount: Math.round(paidMinor / 100),
        currency: verifiedCurrency,
        email: customerEmail,
        channel: 'Card',
        merchantName: 'FPL Oracle',
        paidAt: event.data.paid_at ?? new Date().toISOString(),
        mode: 'live',
        billingTerms: plan.billingTermsByCurrency[verifiedCurrency],
        ...buildVerifiedAccessLinks(event.data.reference, plan.name, customerEmail),
      });
      upgradeUserByEmail(customerEmail, plan.name);
    }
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
        data?: {
          status?: string;
          amount?: number;
          currency?: string;
          customer?: { email?: string };
          metadata?: { planId?: 'monthly' | 'season'; currency?: string };
          paid_at?: string;
        };
      };
      if (verifyRes.ok && data.status && data.data?.status === 'success') {
        const planId = data.data.metadata?.planId === 'season' ? 'season' : 'monthly';
        const plan = PLANS[planId];
        const verifiedCurrency = sanitizeCurrency(data.data.currency ?? data.data.metadata?.currency);
        const expectedSpec = plan.prices[verifiedCurrency];
        const paidMinor = Number(data.data.amount ?? 0);
        if (Number.isFinite(paidMinor) && paidMinor >= expectedSpec.minorUnits) {
          const customerEmail = data.data.customer?.email ?? 'manager@fploracle.app';
          const receipt: VerifiedReceiptRecord = {
            reference: ref,
            planId,
            planName: plan.name,
            amountNgn: plan.amountNgn,
            displayAmount: Math.round(paidMinor / 100),
            currency: verifiedCurrency,
            email: customerEmail,
            channel: 'Card',
            merchantName: 'FPL Oracle',
            paidAt: data.data.paid_at ?? new Date().toISOString(),
            mode: 'live',
            billingTerms: plan.billingTermsByCurrency[verifiedCurrency],
            ...buildVerifiedAccessLinks(ref, plan.name, customerEmail),
          };
          verifiedReceipts.set(ref, receipt);
          upgradeUserByEmail(customerEmail, plan.name);
          res.json({ verified: true, receipt });
          return;
        }
      }
    } catch {
      // Fall through to 404
    }
  }
  // Fallback: Verify Lemon Squeezy reference or order number if configured
  const lsCfg = getLemonSqueezyConfig();
  if (lsCfg.configured && lsCfg.apiKey && lsCfg.storeId) {
    try {
      const lsReceipt = await lookupVerifiedLemonOrder(lsCfg, ref);
      if (lsReceipt) {
        verifiedReceipts.set(ref, lsReceipt);
        if (lsReceipt.reference !== ref) {
          verifiedReceipts.set(lsReceipt.reference, lsReceipt);
        }
        upgradeUserByEmail(lsReceipt.email, lsReceipt.planName);
        res.json({ verified: true, receipt: lsReceipt });
        return;
      }
    } catch {
      // Fall through to 404
    }
  }
  res.status(404).json({ error: 'No verified payment found for that reference.' });
});

// ---------------------------------------------------------------------------
// 3A. LEMON SQUEEZY INTERNATIONAL PAYMENT ROUTES (USD / GBP)
// ---------------------------------------------------------------------------
interface LemonApiOrder {
  id?: string;
  attributes?: {
    order_number?: number;
    status?: string;
    user_email?: string;
    currency?: string;
    total?: number;
    total_usd?: number;
    created_at?: string;
    test_mode?: boolean;
    first_order_item?: {
      variant_id?: number;
    };
  };
}

function buildLemonReceipt(
  reference: string,
  planId: 'monthly' | 'season',
  currency: BillingCurrency,
  email: string,
  totalMinor: number,
  paidAt: string,
  testMode: boolean
): VerifiedReceiptRecord {
  const plan = PLANS[planId];
  const displayAmount =
    Number.isFinite(totalMinor) && totalMinor > 0
      ? Number((totalMinor / 100).toFixed(2))
      : plan.prices[currency].displayAmount;

  return {
    reference,
    planId,
    planName: plan.name,
    amountNgn: plan.amountNgn,
    displayAmount,
    currency,
    email,
    channel: 'Card',
    gateway: 'lemonsqueezy',
    merchantName: 'FPL Oracle',
    paidAt,
    mode: testMode ? 'test' : 'live',
    billingTerms: plan.billingTermsByCurrency[currency],
    ...buildVerifiedAccessLinks(reference, plan.name, email),
  };
}

async function lookupVerifiedLemonOrder(
  lsCfg: LemonSqueezyConfig,
  reference: string,
  emailHint?: string
): Promise<VerifiedReceiptRecord | null> {
  if (!lsCfg.apiKey || !lsCfg.storeId) return null;

  const pending = pendingLemonOrders.get(reference);
  const queryEmail = pending?.email || (emailHint ? emailHint.trim().toLowerCase() : '');

  const url = new URL('https://api.lemonsqueezy.com/v1/orders');
  url.searchParams.set('filter[store_id]', lsCfg.storeId);
  if (queryEmail) {
    url.searchParams.set('filter[user_email]', queryEmail);
  }
  url.searchParams.set('page[size]', '25');

  const lsRes = await fetch(url.toString(), {
    headers: {
      Authorization: `Bearer ${lsCfg.apiKey}`,
      Accept: 'application/vnd.api+json',
    },
  });
  if (!lsRes.ok) return null;

  const json = (await lsRes.json()) as { data?: LemonApiOrder[] };
  const orders = Array.isArray(json.data) ? json.data : [];

  const numericRef = reference.replace(/^FPLO-LS-/i, '').replace(/^LS-/i, '');

  for (const order of orders) {
    const attrs = order.attributes;
    if (!attrs || attrs.status !== 'paid') continue;

    const variantIdStr = String(attrs.first_order_item?.variant_id ?? '');
    const isMonthlyVariant = variantIdStr === lsCfg.monthlyVariantId;
    const isSeasonVariant = variantIdStr === lsCfg.seasonVariantId;
    if (!isMonthlyVariant && !isSeasonVariant) continue;

    const orderNumStr = String(attrs.order_number ?? '');
    const orderIdStr = String(order.id ?? '');
    const matchedByOrderNumber =
      (orderNumStr && (orderNumStr === numericRef || orderNumStr === reference)) ||
      (orderIdStr && (orderIdStr === numericRef || orderIdStr === reference));

    let matchedByPendingWindow = false;
    if (pending) {
      const orderTime = Date.parse(attrs.created_at ?? '');
      const withinWindow =
        Number.isFinite(orderTime) &&
        orderTime >= pending.createdAt - 120_000 &&
        orderTime <= pending.createdAt + 48 * 60 * 60 * 1000;
      const sameVariant = variantIdStr === pending.variantId;
      const sameEmail =
        (attrs.user_email ?? '').trim().toLowerCase() === pending.email.toLowerCase();
      matchedByPendingWindow = withinWindow && sameVariant && sameEmail;
    }

    if (!matchedByOrderNumber && !matchedByPendingWindow) continue;

    const planId: 'monthly' | 'season' = isSeasonVariant ? 'season' : 'monthly';
    const orderCurrency = sanitizeCurrency(attrs.currency ?? pending?.currency ?? 'USD');
    const resolvedCurrency: BillingCurrency =
      orderCurrency === 'GBP' ? 'GBP' : orderCurrency === 'NGN' ? 'NGN' : 'USD';
    const paidMinor = Number(attrs.total ?? attrs.total_usd ?? 0);
    const customerEmail = (attrs.user_email ?? pending?.email ?? 'manager@fploracle.app')
      .trim()
      .toLowerCase();

    return buildLemonReceipt(
      reference,
      planId,
      resolvedCurrency,
      customerEmail,
      paidMinor,
      attrs.created_at ?? new Date().toISOString(),
      Boolean(attrs.test_mode)
    );
  }

  return null;
}

app.post('/api/payments/lemonsqueezy/initialize', async (req, res) => {
  const { planId, email, currency } = req.body as {
    planId?: unknown;
    email?: unknown;
    currency?: unknown;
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

  const rawCurrency = sanitizeCurrency(currency);
  const selectedCurrency: BillingCurrency = rawCurrency === 'GBP' ? 'GBP' : 'USD';

  const lsCfg = getLemonSqueezyConfig();
  if (!lsCfg.configured || !lsCfg.apiKey || !lsCfg.storeId) {
    res.status(503).json({
      code: 'LEMONSQUEEZY_UNCONFIGURED',
      error:
        'International Lemon Squeezy checkout is not configured yet. Add LEMONSQUEEZY_API_KEY, LEMONSQUEEZY_STORE_ID, LEMONSQUEEZY_MONTHLY_VARIANT_ID, and LEMONSQUEEZY_SEASON_VARIANT_ID in Settings > Secrets.',
    });
    return;
  }

  const variantId = planId === 'season' ? lsCfg.seasonVariantId : lsCfg.monthlyVariantId;
  if (!variantId) {
    res.status(503).json({
      code: 'LEMONSQUEEZY_UNCONFIGURED',
      error: 'The selected Lemon Squeezy plan variant is not configured yet.',
    });
    return;
  }

  const plan = PLANS[planId];
  const priceSpec = plan.prices[selectedCurrency];
  const billingTerms = plan.billingTermsByCurrency[selectedCurrency];
  const reference = `FPLO-LS-${Date.now()}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
  const redirectUrl = process.env.APP_URL
    ? `${process.env.APP_URL.replace(/\/$/, '')}/?ls_ref=${encodeURIComponent(reference)}`
    : undefined;

  try {
    const lsRes = await fetch('https://api.lemonsqueezy.com/v1/checkouts', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${lsCfg.apiKey}`,
        Accept: 'application/vnd.api+json',
        'Content-Type': 'application/vnd.api+json',
      },
      body: JSON.stringify({
        data: {
          type: 'checkouts',
          attributes: {
            product_options: {
              ...(redirectUrl ? { redirect_url: redirectUrl } : {}),
              receipt_button_text: 'Return to FPL Oracle Pro',
              receipt_thank_you_note:
                'Thank you! Click Return to FPL Oracle Pro or verify your payment inside the app.',
            },
            checkout_options: {
              dark: true,
              embed: false,
            },
            checkout_data: {
              email: cleanEmail,
              custom: {
                checkout_ref: reference,
                plan_id: planId,
                currency: selectedCurrency,
              },
            },
          },
          relationships: {
            store: {
              data: { type: 'stores', id: lsCfg.storeId },
            },
            variant: {
              data: { type: 'variants', id: variantId },
            },
          },
        },
      }),
    });

    const lsJson = (await lsRes.json()) as {
      data?: { id?: string; attributes?: { url?: string; test_mode?: boolean } };
      errors?: Array<{ detail?: string; title?: string }>;
    };

    const checkoutUrl = sanitizeLemonCheckoutUrl(lsJson.data?.attributes?.url);
    if (!lsRes.ok || !checkoutUrl) {
      const errDetail = lsJson.errors?.[0]?.detail || lsJson.errors?.[0]?.title;
      res.status(502).json({
        error:
          errDetail ||
          'Unable to create a Lemon Squeezy checkout session. Please double-check your Store ID and Variant IDs.',
      });
      return;
    }

    savePendingLemonOrder({
      reference,
      planId,
      email: cleanEmail,
      currency: selectedCurrency,
      variantId,
      createdAt: Date.now(),
    });

    res.json({
      mode: lsJson.data?.attributes?.test_mode ? 'test' : 'live',
      gateway: 'lemonsqueezy',
      reference,
      accessCode: lsJson.data?.id ?? reference,
      authorizationUrl: checkoutUrl,
      planName: plan.name,
      amountNgn: plan.amountNgn,
      displayAmount: priceSpec.displayAmount,
      currency: selectedCurrency,
      billingTerms,
      merchantName: 'FPL Oracle',
    });
  } catch {
    res.status(502).json({ error: 'Could not connect to Lemon Squeezy API. Please retry.' });
  }
});

app.post('/api/payments/lemonsqueezy/verify', async (req, res) => {
  const { reference, email } = req.body as {
    reference?: unknown;
    email?: unknown;
  };
  if (typeof reference !== 'string' || !/^[A-Z0-9_-]{6,64}$/i.test(reference.trim())) {
    res.status(400).json({ error: 'Invalid Lemon Squeezy checkout reference.' });
    return;
  }
  const cleanRef = reference.trim();

  // 1. Return already-verified webhook/API receipt idempotently
  const cachedReceipt = verifiedReceipts.get(cleanRef);
  if (cachedReceipt) {
    res.json({ verified: true, receipt: cachedReceipt });
    return;
  }

  const lsCfg = getLemonSqueezyConfig();
  if (!lsCfg.configured || !lsCfg.apiKey || !lsCfg.storeId) {
    res.status(503).json({
      error: 'Lemon Squeezy verification is not configured yet.',
    });
    return;
  }

  const emailHint = typeof email === 'string' && email.length <= 160 ? email : undefined;

  try {
    const verified = await lookupVerifiedLemonOrder(lsCfg, cleanRef, emailHint);
    if (!verified) {
      res.status(402).json({
        error:
          'Lemon Squeezy has not confirmed this payment yet. Finish checkout in the Lemon Squeezy window, then tap Verify again.',
      });
      return;
    }

    verifiedReceipts.set(cleanRef, verified);
    upgradeUserByEmail(verified.email, verified.planName);
    res.json({ verified: true, receipt: verified });
  } catch {
    res.status(502).json({ error: 'Unable to verify Lemon Squeezy order right now. Please retry.' });
  }
});

// Lemon Squeezy Webhook handler (strictly verifies HMAC-SHA256 X-Signature over raw body)
app.post('/api/payments/lemonsqueezy/webhook', (req, res) => {
  const lsCfg = getLemonSqueezyConfig();
  if (!lsCfg.webhookSecret) {
    res.status(503).json({ error: 'LEMONSQUEEZY_WEBHOOK_SECRET is not configured.' });
    return;
  }

  const signature = String(req.headers['x-signature'] ?? '').trim();
  const rawBody = (req as express.Request & { rawBody?: Buffer }).rawBody;
  if (!signature || !rawBody) {
    res.status(401).json({ error: 'Missing Lemon Squeezy webhook signature.' });
    return;
  }

  const expected = crypto
    .createHmac('sha256', lsCfg.webhookSecret)
    .update(rawBody)
    .digest('hex');

  const sigBuf = Buffer.from(signature, 'utf8');
  const expBuf = Buffer.from(expected, 'utf8');
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    res.status(401).json({ error: 'Invalid Lemon Squeezy webhook signature.' });
    return;
  }

  const payload = req.body as {
    meta?: {
      event_name?: string;
      test_mode?: boolean;
      custom_data?: {
        checkout_ref?: string;
        plan_id?: string;
        currency?: string;
      };
    };
    data?: {
      id?: string;
      attributes?: {
        order_number?: number;
        status?: string;
        user_email?: string;
        currency?: string;
        total?: number;
        total_usd?: number;
        created_at?: string;
        first_order_item?: {
          variant_id?: number;
        };
      };
    };
  };

  const eventName = payload.meta?.event_name ?? '';
  const attrs = payload.data?.attributes;
  if (
    (eventName === 'order_created' || eventName === 'subscription_payment_success') &&
    attrs &&
    attrs.status === 'paid'
  ) {
    const customRef = payload.meta?.custom_data?.checkout_ref;
    const orderNum = attrs.order_number ?? payload.data?.id;
    const reference =
      typeof customRef === 'string' && /^[A-Z0-9_-]{6,64}$/i.test(customRef)
        ? customRef
        : `FPLO-LS-${String(orderNum ?? Date.now())}`;

    const variantIdStr = String(attrs.first_order_item?.variant_id ?? '');
    const planId: 'monthly' | 'season' =
      payload.meta?.custom_data?.plan_id === 'season' || variantIdStr === lsCfg.seasonVariantId
        ? 'season'
        : 'monthly';

    const orderCurrency = sanitizeCurrency(
      attrs.currency ?? payload.meta?.custom_data?.currency ?? 'USD'
    );
    const resolvedCurrency: BillingCurrency =
      orderCurrency === 'GBP' ? 'GBP' : orderCurrency === 'NGN' ? 'NGN' : 'USD';
    const customerEmail = (attrs.user_email ?? 'manager@fploracle.app').trim().toLowerCase();
    const paidMinor = Number(attrs.total ?? attrs.total_usd ?? 0);

    const receipt = buildLemonReceipt(
      reference,
      planId,
      resolvedCurrency,
      customerEmail,
      paidMinor,
      attrs.created_at ?? new Date().toISOString(),
      Boolean(payload.meta?.test_mode)
    );

    verifiedReceipts.set(reference, receipt);
    if (orderNum) {
      verifiedReceipts.set(String(orderNum), receipt);
    }
    upgradeUserByEmail(customerEmail, receipt.planName);
  }

  res.status(200).json({ received: true });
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
    channel: 'Card',
    merchantName: 'FPL Oracle',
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

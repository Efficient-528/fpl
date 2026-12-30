import { computeFreeTransfersFromHistory, deriveSeasonLabel } from './fplEngine.ts';
import type {
  BootstrapPayload,
  FPLEvent,
  FPLFixture,
  FPLPlayer,
  FPLTeam,
  GameweekHistoryEntry,
  ManagerLeagueSummary,
  ManagerProfile,
  MiniLeagueData,
  Position,
  SquadPick,
} from '../types/fpl.ts';

const FPL_API_BASE = 'https://fantasy.premierleague.com/api';

const POS_BY_TYPE: Record<number, Position> = {
  1: 'GKP',
  2: 'DEF',
  3: 'MID',
  4: 'FWD',
};

export class FplNotFoundError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'FplNotFoundError';
  }
}

function extractJsonFromRelayText(text: string): unknown {
  const marker = 'Markdown Content:';
  const markerIdx = text.indexOf(marker);
  const region = markerIdx >= 0 ? text.slice(markerIdx + marker.length) : text;
  const objIdx = region.indexOf('{');
  const arrIdx = region.indexOf('[');
  let startIdx = -1;
  if (objIdx !== -1 && arrIdx !== -1) startIdx = Math.min(objIdx, arrIdx);
  else startIdx = objIdx !== -1 ? objIdx : arrIdx;
  if (startIdx === -1) {
    throw new Error('Could not parse Premier League JSON response.');
  }
  const parsed: unknown = JSON.parse(region.slice(startIdx).trim());
  if (
    parsed &&
    typeof parsed === 'object' &&
    !Array.isArray(parsed) &&
    typeof (parsed as Record<string, unknown>).detail === 'string' &&
    /not found|no .* matches/i.test(String((parsed as Record<string, unknown>).detail))
  ) {
    throw new FplNotFoundError(String((parsed as Record<string, unknown>).detail));
  }
  return parsed;
}

/**
 * Simple CORS GET (no custom headers -> zero OPTIONS preflight) routed from the user's own
 * residential/mobile IP whenever Cloud Run's shared datacenter IP is blocked or rate-limited.
 */
async function fetchFplJsonViaClientRelay(apiPath: string, timeoutMs = 12000): Promise<unknown> {
  if (!apiPath.startsWith('/')) {
    throw new Error('Invalid FPL API path');
  }
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(`https://r.jina.ai/${FPL_API_BASE}${apiPath}`, {
      signal: controller.signal,
    });
    if (res.status === 404) {
      throw new FplNotFoundError('Not found');
    }
    if (!res.ok) {
      throw new Error(`Relay HTTP ${res.status}`);
    }
    const text = await res.text();
    return extractJsonFromRelayText(text);
  } finally {
    window.clearTimeout(timer);
  }
}

function parseClassicLeagues(entry: Record<string, unknown>): ManagerLeagueSummary[] {
  const leaguesRaw = entry.leagues as { classic?: Array<Record<string, unknown>> } | undefined;
  const classicLeagues = Array.isArray(leaguesRaw?.classic) ? leaguesRaw.classic : [];
  const seen = new Set<number>();
  const allLeagues: ManagerLeagueSummary[] = [];

  for (const lg of classicLeagues) {
    const id = Number(lg.id);
    if (!Number.isFinite(id) || id <= 0 || seen.has(id)) continue;
    seen.add(id);
    allLeagues.push({
      id,
      name: String(lg.name ?? `League #${id}`),
      leagueType: String(lg.league_type ?? 's') === 'x' ? 'private' : 'public',
      rank: Number(lg.entry_rank ?? 0),
      lastRank: Number(lg.entry_last_rank ?? lg.entry_rank ?? 0),
      entryCount: Number(lg.rank_count ?? 0) || null,
    });
  }

  allLeagues.sort((a, b) => {
    if (a.leagueType !== b.leagueType) return a.leagueType === 'private' ? -1 : 1;
    return a.name.localeCompare(b.name);
  });

  return allLeagues;
}

export async function lookupManagerProfileWithFallback(
  managerId: number,
  options: { previewOnly?: boolean; currentGw?: number; force?: boolean } = {}
): Promise<ManagerProfile> {
  const { previewOnly = false, currentGw = 18, force = false } = options;
  const qs = new URLSearchParams();
  if (previewOnly) qs.set('preview', '1');
  if (force) qs.set('force', '1');
  const query = qs.toString() ? `?${qs.toString()}` : '';

  // Tier 1: Try our Express backend first (fast cached direct/server-relay path)
  let serverErrMsg: string | null = null;
  try {
    const res = await fetch(`/api/fpl/manager/${encodeURIComponent(String(managerId))}${query}`, {
      cache: 'no-store',
    });
    const data = (await res.json()) as ManagerProfile & { error?: string };
    if (res.ok && data.id && !data.error) {
      return data;
    }
    // Definitive invalid ID or team not found: never hide behind fallback
    if (res.status === 400 || res.status === 404) {
      throw new FplNotFoundError(
        data.error ||
          `No Fantasy Premier League team was found with Manager ID #${managerId}. Double-check your ID on fantasy.premierleague.com → Points → URL /entry/YOUR_ID/.`
      );
    }
    serverErrMsg = data.error || `Server HTTP ${res.status}`;
  } catch (err) {
    if (err instanceof FplNotFoundError) {
      throw err;
    }
    serverErrMsg = err instanceof Error ? err.message : 'Server lookup failed';
  }

  // Tier 2: Direct browser residential-IP fallback when Cloud Run IP is blocked/throttled
  try {
    const entry = (await fetchFplJsonViaClientRelay(`/entry/${managerId}/`)) as Record<
      string,
      unknown
    >;
    if (!entry || !entry.id) {
      throw new FplNotFoundError(
        `No Fantasy Premier League team was found with Manager ID #${managerId}.`
      );
    }

    const allLeagues = parseClassicLeagues(entry);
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

    const rawPreviewVal = Number(entry.last_deadline_value ?? 1000);
    const rawPreviewBank = Number(entry.last_deadline_bank ?? 0);

    if (previewOnly) {
      const previewAwaitingDeadline = entryCurrentEvent > 0 && startedEvent > entryCurrentEvent;
      return {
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
    }

    // Full squad hydration from user's own IP (respecting startedEvent)
    const activeGw = entryCurrentEvent > 0 ? entryCurrentEvent : currentGw;
    let picksPayload: {
      active_chip?: string | null;
      entry_history?: Record<string, unknown>;
      picks?: Array<Record<string, unknown>>;
    } | null = null;
    let resolvedPicksGw: number | null = null;
    let sawNon404PicksError = false;

    const gwSet = new Set<number>();
    const addAttemptGw = (gw: number) => {
      if (Number.isFinite(gw) && gw >= startedEvent && gw >= 1 && gw <= 38) {
        gwSet.add(Math.trunc(gw));
      }
    };
    addAttemptGw(currentGw);
    addAttemptGw(entryCurrentEvent);
    if (startedEvent >= activeGw - 1) {
      addAttemptGw(startedEvent);
    }
    addAttemptGw(currentGw - 1);
    addAttemptGw(entryCurrentEvent - 1);

    for (const gw of Array.from(gwSet)) {
      try {
        const candidatePayload = (await fetchFplJsonViaClientRelay(
          `/entry/${managerId}/event/${gw}/picks/`,
          9500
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
        if (!(err instanceof FplNotFoundError)) {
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
        const fetchedLeague = await fetchLeagueStandingsClientRelay(
          primaryLeague.id,
          primaryLeague.name,
          picks[0]?.playerId ?? 0
        );
        if (fetchedLeague) miniLeague = fetchedLeague;
      } catch {
        // Keep league metadata
      }
    }

    const rawTeamValue = Number(eh.value ?? entry.last_deadline_value ?? 1000);
    const rawBank = Number(eh.bank ?? entry.last_deadline_bank ?? 0);

    let syncedFreeTransfers = 1;
    let historyRowsCount = 0;
    let previousOverallRank: number | null = null;
    try {
      const rawHist = (await fetchFplJsonViaClientRelay(`/entry/${managerId}/history/`, 9000)) as {
        current?: Array<Record<string, unknown>>;
        chips?: Array<{ event: number; name: string }>;
      };
      if (Array.isArray(rawHist.current)) {
        const rows = rawHist.current;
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
            rawHist.chips ?? [],
            startedEvent
          );
        }
      }
    } catch {
      // Keep default 1 FT if history endpoint is unavailable
    }

    const hasOfficialPicks = picks.length === 15;
    const isAwaitingFirstDeadline =
      !hasOfficialPicks &&
      (startedEvent > activeGw || (!sawNon404PicksError && historyRowsCount === 0));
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

    const currentOverallRank = Number(eh.overall_rank ?? entry.summary_overall_rank ?? 0);

    return {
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
  } catch (fallbackErr) {
    if (fallbackErr instanceof FplNotFoundError) {
      throw new FplNotFoundError(
        `No Fantasy Premier League team was found with Manager ID #${managerId}. Double-check your ID on fantasy.premierleague.com → Points → URL /entry/YOUR_ID/.`
      );
    }
    throw new Error(
      serverErrMsg ||
        'Could not reach the official Premier League server right now. Please check your internet connection and try again.'
    );
  }
}

async function fetchLeagueStandingsClientRelay(
  leagueId: number,
  fallbackName: string,
  fallbackCaptainId = 0
): Promise<MiniLeagueData | null> {
  const standings = (await fetchFplJsonViaClientRelay(
    `/leagues-classic/${leagueId}/standings/?page_standings=1`,
    10000
  )) as {
    league?: { id?: number; name?: string };
    standings?: { results?: Array<Record<string, unknown>> };
  };

  const rawResults = standings.standings?.results ?? [];
  if (rawResults.length === 0) return null;

  return {
    id: Number(standings.league?.id ?? leagueId),
    name: String(standings.league?.name ?? fallbackName),
    managerCount: rawResults.length,
    rivals: rawResults.slice(0, 10).map((r) => ({
      entryId: Number(r.entry),
      managerName: String(r.player_name ?? 'Manager'),
      teamName: String(r.entry_name ?? 'FPL XI'),
      rank: Number(r.rank ?? 1),
      lastRank: Number(r.last_rank ?? r.rank ?? 1),
      gwPoints: Number(r.event_total ?? 0),
      totalPoints: Number(r.total ?? 0),
      activeChip: null,
      captainId: fallbackCaptainId,
      starterIds: [],
    })),
  };
}

export async function lookupLeagueWithFallback(
  leagueId: number,
  fallbackName = `League #${leagueId}`
): Promise<MiniLeagueData> {
  try {
    const res = await fetch(`/api/fpl/league/${leagueId}`, { cache: 'no-store' });
    const data = (await res.json()) as { miniLeague?: MiniLeagueData; error?: string };
    if (res.ok && data.miniLeague) {
      return data.miniLeague;
    }
    if (res.status === 400 || res.status === 404) {
      throw new Error(data.error || 'No standings found for this league yet.');
    }
  } catch (err) {
    if (err instanceof Error && err.message.includes('No standings')) {
      throw err;
    }
  }

  const clientLeague = await fetchLeagueStandingsClientRelay(leagueId, fallbackName);
  if (!clientLeague) {
    throw new Error('No standings found for this league yet.');
  }
  return clientLeague;
}

export async function fetchBootstrapWithFallback(force = false): Promise<BootstrapPayload | null> {
  let serverPayload: BootstrapPayload | null = null;
  try {
    const url = force ? '/api/fpl/bootstrap?force=1' : '/api/fpl/bootstrap';
    const res = await fetch(url, { cache: 'no-store' });
    if (res.ok) {
      const data = (await res.json()) as BootstrapPayload;
      if (data && Array.isArray(data.teams) && Array.isArray(data.players) && data.players.length > 0) {
        if (data.isLiveApi) return data;
        serverPayload = data;
      }
    }
  } catch {
    // Fall through to client-side residential IP relay
  }

  // Only attempt client-side live bootstrap if server fell back to offline data
  try {
    const [rawBoot, rawFix] = await Promise.all([
      fetchFplJsonViaClientRelay('/bootstrap-static/', 15000),
      fetchFplJsonViaClientRelay('/fixtures/', 12000),
    ]);

    const boot = rawBoot as {
      events?: Array<Record<string, unknown>>;
      teams?: Array<Record<string, unknown>>;
      elements?: Array<Record<string, unknown>>;
    };
    const fixList = Array.isArray(rawFix) ? (rawFix as Array<Record<string, unknown>>) : [];
    if (!Array.isArray(boot.events) || !Array.isArray(boot.teams) || !Array.isArray(boot.elements)) {
      return serverPayload;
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

    const currentEv =
      events.find((e) => e.isCurrent) ?? events.find((e) => !e.finished) ?? events[0];
    const nextEv =
      events.find((e) => e.isNext) ??
      events.find((e) => e.id === (currentEv?.id ?? 1) + 1) ??
      currentEv;

    const players: FPLPlayer[] = boot.elements.map((el) => {
      const elementType = Math.max(1, Math.min(4, Number(el.element_type ?? 3))) as 1 | 2 | 3 | 4;
      const formVal = Number.parseFloat(String(el.form ?? '0')) || 0;
      const epNextVal = Number.parseFloat(String(el.ep_next ?? '0')) || 0;
      const netTransfers =
        Number(el.transfers_in_event ?? 0) - Number(el.transfers_out_event ?? 0);
      const prob = Math.max(-99, Math.min(99, Math.round(netTransfers / 1500)));

      return {
        id: Number(el.id),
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
        xPts: Number((epNextVal * 0.72 + formVal * 0.28).toFixed(1)),
        xG: Number.parseFloat(String(el.expected_goals ?? '0')) || 0,
        xA: Number.parseFloat(String(el.expected_assists ?? '0')) || 0,
        bps: Number(el.bps ?? 0),
        minutes: Number(el.minutes ?? 0),
        livePoints: Number(el.event_points ?? 0),
        provisionalBonus: Number(el.bonus ?? 0),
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
        teamHScore:
          f.team_h_score === null || f.team_h_score === undefined ? null : Number(f.team_h_score),
        teamAScore:
          f.team_a_score === null || f.team_a_score === undefined ? null : Number(f.team_a_score),
        kickoffTime: String(f.kickoff_time ?? ''),
      }));

    return {
      seasonLabel: deriveSeasonLabel(events),
      currentGw: currentEv?.id ?? 1,
      nextGw: nextEv?.id ?? (currentEv?.id ?? 1) + 1,
      events,
      teams,
      players,
      fixtures,
      isLiveApi: true,
      lastUpdated: new Date().toISOString(),
    };
  } catch {
    return serverPayload;
  }
}

export async function fetchManagerHistoryWithFallback(
  managerId: number,
  events: FPLEvent[] = []
): Promise<{ history: GameweekHistoryEntry[]; freeTransfers?: number; isLive: boolean }> {
  let serverFallback: { history: GameweekHistoryEntry[]; freeTransfers?: number; isLive: boolean } | null = null;
  try {
    const res = await fetch(`/api/fpl/manager/${managerId}/history`, { cache: 'no-store' });
    if (res.ok) {
      const data = (await res.json()) as {
        history?: GameweekHistoryEntry[];
        freeTransfers?: number;
        isLive?: boolean;
      };
      if (Array.isArray(data.history) && data.history.length > 0) {
        if (data.isLive) {
          return {
            history: data.history,
            freeTransfers: data.freeTransfers,
            isLive: true,
          };
        }
        serverFallback = {
          history: data.history,
          freeTransfers: data.freeTransfers,
          isLive: false,
        };
      }
    }
  } catch {
    // Fall back to direct residential-IP relay
  }

  try {
    const raw = (await fetchFplJsonViaClientRelay(`/entry/${managerId}/history/`, 10000)) as {
      current?: Array<Record<string, unknown>>;
      chips?: Array<{ name?: string; event?: number }>;
    };
    const current = Array.isArray(raw.current) ? raw.current : [];
    if (current.length === 0) {
      return serverFallback ?? { history: [], isLive: false };
    }
    const chipByEvent = new Map<number, string>();
    for (const c of raw.chips ?? []) {
      if (c.event && c.name) chipByEvent.set(Number(c.event), String(c.name));
    }
    const avgByEvent = new Map<number, number>(
      events.map((ev) => [ev.id, ev.averageEntryScore])
    );

    const history: GameweekHistoryEntry[] = current.map((row) => {
      const ev = Number(row.event);
      return {
        event: ev,
        points: Number(row.points ?? 0),
        totalPoints: Number(row.total_points ?? 0),
        overallRank: Number(row.overall_rank ?? 0),
        bank: Number((Number(row.bank ?? 0) / 10).toFixed(1)),
        value: Number((Number(row.value ?? 1000) / 10).toFixed(1)),
        transfers: Number(row.event_transfers ?? 0),
        transfersCost: Number(row.event_transfers_cost ?? 0),
        pointsOnBench: Number(row.points_on_bench ?? 0),
        averagePoints: avgByEvent.get(ev) ?? 52,
        chipPlayed: chipByEvent.get(ev) ?? null,
      };
    });

    const freeTransfers = computeFreeTransfersFromHistory(
      current.map((row) => ({
        event: Number(row.event),
        event_transfers: Number(row.event_transfers ?? 0),
        event_transfers_cost: Number(row.event_transfers_cost ?? 0),
      })),
      (raw.chips ?? [])
        .filter((c): c is { event: number; name: string } => Boolean(c.event && c.name))
    );

    return { history, freeTransfers, isLive: true };
  } catch {
    return serverFallback ?? { history: [], isLive: false };
  }
}

const MANAGER_CACHE_PREFIX = 'fpl_oracle_mgr_v1_';
const BOOTSTRAP_CACHE_KEY = 'fpl_oracle_boot_v1';

const LEGACY_FAKE_FALLBACK_IDS = new Set([
  101, 102, 201, 202, 203, 204, 205, 301, 302, 303, 304, 305, 401, 402, 403,
]);

/**
 * Detects poisoned legacy cached squads where offline hardcoded IDs (101, 201..205, 301..305, 401..403)
 * were previously saved for teams whose live picks had not yet locked.
 */
export function hasLegacyFakeFallbackPicks(picks: SquadPick[] | undefined): boolean {
  if (!Array.isArray(picks) || picks.length === 0) return false;
  let matches = 0;
  for (const p of picks) {
    if (LEGACY_FAKE_FALLBACK_IDS.has(p.playerId)) matches += 1;
  }
  return matches >= 10;
}

export function saveCachedManager(profile: ManagerProfile): void {
  if (!profile.isLiveSynced || !profile.id) return;
  if (hasLegacyFakeFallbackPicks(profile.picks)) return;
  // Only persist manager cache when official picks are actually synced (avoid pinning empty pre-deadline state)
  if (profile.picksStatus && profile.picksStatus !== 'synced') return;
  try {
    window.localStorage.setItem(`${MANAGER_CACHE_PREFIX}${profile.id}`, JSON.stringify(profile));
  } catch {
    // Ignore storage quota errors
  }
}

export function loadCachedManager(managerId: number): ManagerProfile | null {
  try {
    const raw = window.localStorage.getItem(`${MANAGER_CACHE_PREFIX}${managerId}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as ManagerProfile;
    if (!parsed || parsed.id !== managerId) return null;
    if (hasLegacyFakeFallbackPicks(parsed.picks)) {
      window.localStorage.removeItem(`${MANAGER_CACHE_PREFIX}${managerId}`);
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function saveCachedBootstrap(payload: BootstrapPayload): void {
  if (!payload.isLiveApi) return;
  try {
    window.localStorage.setItem(BOOTSTRAP_CACHE_KEY, JSON.stringify(payload));
  } catch {
    // Ignore storage quota errors (bootstrap can exceed small mobile quotas)
  }
}

export function loadCachedBootstrap(): BootstrapPayload | null {
  try {
    const raw = window.localStorage.getItem(BOOTSTRAP_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as BootstrapPayload;
    if (parsed && Array.isArray(parsed.teams) && Array.isArray(parsed.players) && parsed.players.length > 0) {
      return parsed;
    }
    return null;
  } catch {
    return null;
  }
}


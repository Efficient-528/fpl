export type Position = 'GKP' | 'DEF' | 'MID' | 'FWD';

export type PlayerStatus = 'a' | 'd' | 'i' | 's' | 'u';

export interface FPLTeam {
  id: number;
  name: string;
  shortName: string;
  strength: number;
  strengthAttackHome: number;
  strengthAttackAway: number;
  strengthDefenceHome: number;
  strengthDefenceAway: number;
}

export interface FPLEvent {
  id: number;
  name: string;
  deadlineTime: string;
  isCurrent: boolean;
  isNext: boolean;
  finished: boolean;
  averageEntryScore: number;
  highestScore: number;
}

export interface FPLPlayer {
  id: number;
  webName: string;
  fullName: string;
  teamId: number;
  position: Position;
  elementType: 1 | 2 | 3 | 4;
  price: number; // e.g., 13.0 (£m)
  selectedByPercent: number;
  totalPoints: number;
  form: number;
  epNext: number;
  xPts: number;
  xG: number;
  xA: number;
  bps: number;
  minutes: number;
  livePoints: number;
  provisionalBonus: number;
  goalsScored: number;
  assists: number;
  cleanSheets: number;
  saves: number;
  yellowCards: number;
  redCards: number;
  transfersInEvent: number;
  transfersOutEvent: number;
  priceChangeProbability: number; // -100 to +100
  // Deadline-day team news
  status: PlayerStatus;
  news: string;
  chanceOfPlayingNextRound: number | null;
  // Set-piece orders (1 = first choice)
  penaltiesOrder: number | null;
  directFreekicksOrder: number | null;
  cornersOrder: number | null;
}

export interface FPLFixture {
  id: number;
  event: number;
  teamH: number;
  teamA: number;
  teamHDifficulty: 1 | 2 | 3 | 4 | 5;
  teamADifficulty: 1 | 2 | 3 | 4 | 5;
  started: boolean;
  finished: boolean;
  finishedProvisional: boolean;
  minutes: number;
  teamHScore: number | null;
  teamAScore: number | null;
  kickoffTime: string;
}

export interface SquadPick {
  playerId: number;
  position: number; // 1-11 starters, 12-15 bench (12 = bench GKP, 13-15 = outfield bench priority)
  multiplier: 0 | 1 | 2 | 3;
  isCaptain: boolean;
  isViceCaptain: boolean;
}

export interface MiniLeagueRival {
  entryId: number;
  managerName: string;
  teamName: string;
  rank: number;
  lastRank: number;
  gwPoints: number;
  totalPoints: number;
  activeChip: string | null;
  captainId: number;
  starterIds: number[];
}

export interface ManagerLeagueSummary {
  id: number;
  name: string;
  leagueType: 'private' | 'public';
  rank: number;
  lastRank: number;
  entryCount?: number | null;
}

export interface MiniLeagueData {
  id: number;
  name: string;
  managerCount: number;
  rivals: MiniLeagueRival[];
}

export interface ManagerProfile {
  id: number;
  managerName: string;
  teamName: string;
  regionName?: string;
  overallRank: number;
  lastOverallRank: number;
  overallPoints: number;
  gameweekPoints: number;
  teamValue: number; // e.g., 103.8
  bank: number; // e.g., 1.4
  freeTransfers: number;
  activeChip: string | null;
  picks: SquadPick[];
  miniLeague: MiniLeagueData;
  leagues: ManagerLeagueSummary[];
  isLiveSynced: boolean;
  startedEvent?: number;
  picksEvent?: number | null;
  picksStatus?: 'synced' | 'awaiting_first_deadline' | 'unavailable';
  picksNotice?: string;
}

export interface BootstrapPayload {
  seasonLabel: string;
  currentGw: number;
  nextGw: number;
  events: FPLEvent[];
  teams: FPLTeam[];
  players: FPLPlayer[];
  fixtures: FPLFixture[];
  isLiveApi: boolean;
  lastUpdated: string;
}

export interface AutoSubMove {
  outPlayerId: number;
  inPlayerId: number;
  reason: string;
}

export interface AutoSubEvaluation {
  effectivePicks: SquadPick[];
  subsMade: AutoSubMove[];
  ftStartersCount: number;
  liveStartersCount: number;
  upcomingStartersCount: number;
  totalLivePoints: number;
  captainDoubledApplied: boolean;
}

export interface PlayerEOMetric {
  playerId: number;
  leagueEO: number; // e.g. 142.5 (%)
  ownedByUser: boolean;
  captainedByUser: boolean;
  userEffectiveShare: number; // 0, 100, 200, 300
  netExposure: number; // userEffectiveShare - leagueEO
  isRankThreat: boolean; // unowned or non-captained and EO > 100%
}

export interface TeamGwFixtureCell {
  gw: number;
  count: number; // 0 = BGW, 1 = normal, 2+ = DGW
  opponents: Array<{
    shortName: string;
    isHome: boolean;
    difficulty: 1 | 2 | 3 | 4 | 5;
  }>;
}

export interface BgwDgwMatrixResult {
  gws: number[];
  rows: Array<{
    team: FPLTeam;
    cells: TeamGwFixtureCell[];
    squadPlayersCount: number;
  }>;
  gwSummary: Array<{
    gw: number;
    squadBlanks: number;
    squadDoubles: number;
    blankTeams: string[];
    doubleTeams: string[];
  }>;
  recommendation: {
    pillLabel: string;
    chip: 'Bench Boost' | 'Free Hit' | 'Triple Captain' | 'Wildcard' | 'Roll Transfer';
    targetGw: number;
    rationale: string;
  };
}

export type PlanId = 'monthly' | 'season';
export type BillingCurrency = 'NGN' | 'USD' | 'GBP';

export interface PaymentReceipt {
  reference: string;
  planId: PlanId;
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

export interface PaymentConfigResponse {
  gateway: 'paystack' | 'hybrid';
  liveConfigured: boolean;
  isPaystackTestKey: boolean;
  lemonSqueezyConfigured: boolean;
  stripeConfigured: boolean;
  merchantName: string;
  supportEmail: string;
  hasWhatsappAccess: boolean;
  hasBookingAccess: boolean;
  supportedCurrencies?: BillingCurrency[];
}

export interface DirectTransferClaim {
  claimId: string;
  planId: PlanId;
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
  verifiedReceipt?: PaymentReceipt;
}

export interface GameweekHistoryEntry {
  event: number;
  points: number;
  averagePoints: number;
  totalPoints: number;
  overallRank: number;
  pointsOnBench: number;
  transfersCost: number;
  chipPlayed: string | null;
}

export interface AuthUser {
  id: string;
  email: string;
  fullName: string;
  role: 'admin' | 'manager';
  fplManagerId: number | null;
  fplTeamName: string | null;
  fplManagerName: string | null;
  isPro: boolean;
  proPlanName: string | null;
  trialUsed: boolean;
  trialStartGw: number | null;
  trialEndGw: number | null;
  trialActivatedAt: string | null;
  createdAt: string;
}

export interface AdminRevenueTransaction {
  reference: string;
  email: string;
  planId: PlanId;
  planName: string;
  amountNgn: number;
  channel: PaymentReceipt['channel'];
  paidAt: string;
  mode: 'live' | 'test';
  note?: string;
}

export interface AdminRevenueSummary {
  totalConfirmedNgn: number;
  totalTransactions: number;
  estimatedPaystackFeesNgn: number;
  netEarningsNgn: number;
  paystackRevenueNgn: number;
  paystackCount: number;
  bankTransferRevenueNgn: number;
  bankTransferCount: number;
  monthlyPassNgn: number;
  monthlyPassCount: number;
  seasonPassNgn: number;
  seasonPassCount: number;
  todayRevenueNgn: number;
  todayCount: number;
  pendingTransfersNgn: number;
  pendingTransfersCount: number;
  transactions: AdminRevenueTransaction[];
}

export interface SavedSlotOverride {
  slotPosition: number;
  originalPlayerId: number;
  replacementPlayerId: number | null;
  requiredElementType: 1 | 2 | 3 | 4;
  positionLabel: Position;
}

export interface SavedProjectedSquad {
  draftId: string;
  userId: string;
  fplManagerId: number;
  gameweek: number;
  picks: SquadPick[];
  slotOverrides: SavedSlotOverride[];
  updatedAt: string;
}

export type TabId =
  | 'squad'
  | 'live'
  | 'ai'
  | 'leagues'
  | 'copilot'
  | 'admin';

export interface PlayerH2HMatch {
  round: number;
  opponentId: number;
  opponentShort: string;
  opponentName: string;
  wasHome: boolean;
  scoreline: string;
  result: 'W' | 'D' | 'L';
  minutes: number;
  points: number;
  goals: number;
  assists: number;
  cleanSheets: number;
  goalsConceded: number;
  bonus: number;
  bps: number;
  xG: number;
  xA: number;
  xGI: number;
  kickoffTime: string;
}

export interface ClubH2HMatch {
  round: number;
  wasHome: boolean;
  opponentShort: string;
  scoreline: string;
  result: 'W' | 'D' | 'L';
  kickoffTime: string;
}

export interface PlayerPastSeason {
  seasonName: string;
  totalPoints: number;
  minutes: number;
  goals: number;
  assists: number;
  cleanSheets: number;
}

export type H2HVerdictTone = 'strong_pick' | 'solid_pick' | 'risky_pick' | 'avoid';

export interface PlayerH2HReport {
  playerId: number;
  isLive: boolean;
  nextFixture: {
    event: number;
    opponentId: number;
    opponentName: string;
    opponentShort: string;
    isHome: boolean;
    difficulty: 1 | 2 | 3 | 4 | 5;
    isBlank: boolean;
    kickoffTime: string;
  } | null;
  h2hMatches: PlayerH2HMatch[];
  clubH2hMatches: ClubH2HMatch[];
  h2hSummary: {
    matchesPlayed: number;
    totalPoints: number;
    avgPoints: number;
    goals: number;
    assists: number;
    cleanSheets: number;
    avgMinutes: number;
    totalXgi: number;
  };
  venueSplit: {
    homeMatches: number;
    homeAvgPts: number;
    awayMatches: number;
    awayAvgPts: number;
    nextVenueAvgPts: number;
    nextVenueLabel: 'Home' | 'Away';
  };
  fdrTierSplit: {
    targetDifficulty: number;
    matchesPlayed: number;
    avgPoints: number;
  };
  recentMatches: PlayerH2HMatch[];
  last5AvgPts: number;
  seasonAvgPts: number;
  seasonMatchesPlayed: number;
  pastSeasons: PlayerPastSeason[];
  verdict: H2HVerdictTone;
  verdictLabel: string;
  verdictSummary: string;
  reasons: string[];
}

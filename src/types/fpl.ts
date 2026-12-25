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
  merchantName: string;
  paidAt: string;
  mode: 'live' | 'test';
  billingTerms: string;
  whatsappAccessUrl?: string;
  bookingUrl?: string;
}

export interface PaymentConfigResponse {
  gateway: 'paystack';
  liveConfigured: boolean;
  isPaystackTestKey: boolean;
  stripeConfigured: boolean;
  merchantName: string;
  supportEmail: string;
  hasWhatsappAccess: boolean;
  hasBookingAccess: boolean;
  supportedCurrencies?: BillingCurrency[];
  corporateBank: {
    bankName: string;
    accountNumber: string;
    accountName: string;
  };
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
  | 'sim'
  | 'scout'
  | 'leagues'
  | 'copilot'
  | 'guide'
  | 'admin';

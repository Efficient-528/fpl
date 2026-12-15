import type {
  FPLEvent,
  FPLFixture,
  FPLPlayer,
  FPLTeam,
  ManagerProfile,
  Position,
} from '../types/fpl.ts';

export const FALLBACK_TEAMS: FPLTeam[] = [
  { id: 1, name: 'Arsenal', shortName: 'ARS', strength: 5, strengthAttackHome: 1350, strengthAttackAway: 1320, strengthDefenceHome: 1370, strengthDefenceAway: 1340 },
  { id: 2, name: 'Aston Villa', shortName: 'AVL', strength: 4, strengthAttackHome: 1240, strengthAttackAway: 1200, strengthDefenceHome: 1210, strengthDefenceAway: 1180 },
  { id: 3, name: 'Bournemouth', shortName: 'BOU', strength: 3, strengthAttackHome: 1180, strengthAttackAway: 1150, strengthDefenceHome: 1170, strengthDefenceAway: 1140 },
  { id: 4, name: 'Brentford', shortName: 'BRE', strength: 3, strengthAttackHome: 1190, strengthAttackAway: 1120, strengthDefenceHome: 1140, strengthDefenceAway: 1100 },
  { id: 5, name: 'Brighton', shortName: 'BHA', strength: 3, strengthAttackHome: 1210, strengthAttackAway: 1170, strengthDefenceHome: 1170, strengthDefenceAway: 1140 },
  { id: 6, name: 'Chelsea', shortName: 'CHE', strength: 4, strengthAttackHome: 1290, strengthAttackAway: 1250, strengthDefenceHome: 1220, strengthDefenceAway: 1190 },
  { id: 7, name: 'Crystal Palace', shortName: 'CRY', strength: 3, strengthAttackHome: 1160, strengthAttackAway: 1130, strengthDefenceHome: 1180, strengthDefenceAway: 1150 },
  { id: 8, name: 'Everton', shortName: 'EVE', strength: 3, strengthAttackHome: 1100, strengthAttackAway: 1080, strengthDefenceHome: 1190, strengthDefenceAway: 1140 },
  { id: 9, name: 'Fulham', shortName: 'FUL', strength: 3, strengthAttackHome: 1170, strengthAttackAway: 1140, strengthDefenceHome: 1170, strengthDefenceAway: 1140 },
  { id: 10, name: 'Ipswich Town', shortName: 'IPS', strength: 2, strengthAttackHome: 1040, strengthAttackAway: 1010, strengthDefenceHome: 1030, strengthDefenceAway: 1000 },
  { id: 11, name: 'Leeds United', shortName: 'LEE', strength: 2, strengthAttackHome: 1090, strengthAttackAway: 1040, strengthDefenceHome: 1060, strengthDefenceAway: 1020 },
  { id: 12, name: 'Liverpool', shortName: 'LIV', strength: 5, strengthAttackHome: 1380, strengthAttackAway: 1350, strengthDefenceHome: 1340, strengthDefenceAway: 1300 },
  { id: 13, name: 'Man City', shortName: 'MCI', strength: 5, strengthAttackHome: 1360, strengthAttackAway: 1330, strengthDefenceHome: 1310, strengthDefenceAway: 1280 },
  { id: 14, name: 'Man Utd', shortName: 'MUN', strength: 3, strengthAttackHome: 1190, strengthAttackAway: 1150, strengthDefenceHome: 1180, strengthDefenceAway: 1140 },
  { id: 15, name: 'Newcastle', shortName: 'NEW', strength: 4, strengthAttackHome: 1280, strengthAttackAway: 1220, strengthDefenceHome: 1240, strengthDefenceAway: 1190 },
  { id: 16, name: 'Nottm Forest', shortName: 'NFO', strength: 4, strengthAttackHome: 1200, strengthAttackAway: 1170, strengthDefenceHome: 1250, strengthDefenceAway: 1210 },
  { id: 17, name: 'Sunderland', shortName: 'SUN', strength: 2, strengthAttackHome: 1060, strengthAttackAway: 1020, strengthDefenceHome: 1050, strengthDefenceAway: 1010 },
  { id: 18, name: 'Spurs', shortName: 'TOT', strength: 4, strengthAttackHome: 1250, strengthAttackAway: 1200, strengthDefenceHome: 1170, strengthDefenceAway: 1130 },
  { id: 19, name: 'West Ham', shortName: 'WHU', strength: 3, strengthAttackHome: 1140, strengthAttackAway: 1100, strengthDefenceHome: 1110, strengthDefenceAway: 1080 },
  { id: 20, name: 'Wolves', shortName: 'WOL', strength: 2, strengthAttackHome: 1110, strengthAttackAway: 1070, strengthDefenceHome: 1070, strengthDefenceAway: 1030 },
];

function buildFallbackEvents(): FPLEvent[] {
  const now = new Date();
  const seasonStartYear = now.getMonth() >= 7 ? now.getFullYear() : now.getFullYear() - 1;
  const events: FPLEvent[] = [];
  const currentGw = 29;

  for (let gw = 1; gw <= 38; gw++) {
    const startDate = new Date(Date.UTC(seasonStartYear, 7, 15 + (gw - 1) * 7, 11, 0, 0));
    events.push({
      id: gw,
      name: `Gameweek ${gw}`,
      deadlineTime: startDate.toISOString(),
      isCurrent: gw === currentGw,
      isNext: gw === currentGw + 1,
      finished: gw < currentGw,
      averageEntryScore: gw <= currentGw ? 52 + ((gw * 7) % 19) : 0,
      highestScore: gw <= currentGw ? 108 + ((gw * 11) % 34) : 0,
    });
  }
  return events;
}

export const FALLBACK_EVENTS: FPLEvent[] = buildFallbackEvents();

const posMap: Record<1 | 2 | 3 | 4, Position> = {
  1: 'GKP',
  2: 'DEF',
  3: 'MID',
  4: 'FWD',
};

function makePlayer(
  p: Omit<FPLPlayer, 'position'>
): FPLPlayer {
  return { ...p, position: posMap[p.elementType] };
}

export const FALLBACK_PLAYERS: FPLPlayer[] = [
  // Goalkeepers
  makePlayer({ id: 101, webName: 'Raya', fullName: 'David Raya Martin', teamId: 1, elementType: 1, price: 5.6, selectedByPercent: 31.4, totalPoints: 132, form: 5.4, epNext: 5.1, xPts: 5.3, xG: 0.0, xA: 0.1, bps: 26, minutes: 90, livePoints: 6, provisionalBonus: 1, goalsScored: 0, assists: 0, cleanSheets: 13, saves: 74, yellowCards: 2, redCards: 0, transfersInEvent: 42100, transfersOutEvent: 12400, priceChangeProbability: 64, status: 'a', news: '', chanceOfPlayingNextRound: 100, penaltiesOrder: null, directFreekicksOrder: null, cornersOrder: null }),
  makePlayer({ id: 102, webName: 'Sels', fullName: 'Matz Sels', teamId: 16, elementType: 1, price: 5.1, selectedByPercent: 22.8, totalPoints: 136, form: 6.2, epNext: 4.9, xPts: 5.1, xG: 0.0, xA: 0.0, bps: 31, minutes: 90, livePoints: 7, provisionalBonus: 2, goalsScored: 0, assists: 0, cleanSheets: 13, saves: 92, yellowCards: 3, redCards: 0, transfersInEvent: 54800, transfersOutEvent: 9800, priceChangeProbability: 78, status: 'a', news: '', chanceOfPlayingNextRound: 100, penaltiesOrder: null, directFreekicksOrder: null, cornersOrder: null }),
  makePlayer({ id: 103, webName: 'Pickford', fullName: 'Jordan Pickford', teamId: 8, elementType: 1, price: 5.1, selectedByPercent: 18.6, totalPoints: 124, form: 4.8, epNext: 4.6, xPts: 4.8, xG: 0.0, xA: 0.1, bps: 22, minutes: 90, livePoints: 6, provisionalBonus: 0, goalsScored: 0, assists: 0, cleanSheets: 10, saves: 95, yellowCards: 4, redCards: 0, transfersInEvent: 21500, transfersOutEvent: 15200, priceChangeProbability: 22, status: 'a', news: '', chanceOfPlayingNextRound: 100, penaltiesOrder: null, directFreekicksOrder: null, cornersOrder: null }),
  makePlayer({ id: 104, webName: 'Alisson', fullName: 'Alisson Becker', teamId: 12, elementType: 1, price: 5.5, selectedByPercent: 14.1, totalPoints: 118, form: 5.7, epNext: 5.4, xPts: 5.6, xG: 0.0, xA: 0.1, bps: 28, minutes: 90, livePoints: 6, provisionalBonus: 1, goalsScored: 0, assists: 0, cleanSheets: 11, saves: 68, yellowCards: 0, redCards: 0, transfersInEvent: 34200, transfersOutEvent: 11100, priceChangeProbability: 51, status: 'a', news: '', chanceOfPlayingNextRound: 100, penaltiesOrder: null, directFreekicksOrder: null, cornersOrder: null }),
  makePlayer({ id: 105, webName: 'Flekken', fullName: 'Mark Flekken', teamId: 4, elementType: 1, price: 4.5, selectedByPercent: 11.3, totalPoints: 104, form: 4.1, epNext: 3.9, xPts: 4.1, xG: 0.0, xA: 0.2, bps: 19, minutes: 90, livePoints: 3, provisionalBonus: 0, goalsScored: 0, assists: 1, cleanSheets: 6, saves: 112, yellowCards: 2, redCards: 0, transfersInEvent: 12400, transfersOutEvent: 18500, priceChangeProbability: -18, status: 'a', news: '', chanceOfPlayingNextRound: 100, penaltiesOrder: null, directFreekicksOrder: null, cornersOrder: null }),
  makePlayer({ id: 106, webName: 'Verbruggen', fullName: 'Bart Verbruggen', teamId: 5, elementType: 1, price: 4.5, selectedByPercent: 9.2, totalPoints: 99, form: 4.4, epNext: 4.2, xPts: 4.4, xG: 0.0, xA: 0.0, bps: 21, minutes: 90, livePoints: 4, provisionalBonus: 0, goalsScored: 0, assists: 0, cleanSheets: 7, saves: 84, yellowCards: 1, redCards: 0, transfersInEvent: 16200, transfersOutEvent: 11400, priceChangeProbability: 14, status: 'a', news: '', chanceOfPlayingNextRound: 100, penaltiesOrder: null, directFreekicksOrder: null, cornersOrder: null }),

  // Defenders
  makePlayer({ id: 201, webName: 'Gabriel', fullName: 'Gabriel Magalhães', teamId: 1, elementType: 2, price: 6.4, selectedByPercent: 34.8, totalPoints: 144, form: 6.4, epNext: 5.9, xPts: 6.1, xG: 3.8, xA: 1.2, bps: 34, minutes: 90, livePoints: 12, provisionalBonus: 3, goalsScored: 4, assists: 2, cleanSheets: 13, saves: 0, yellowCards: 3, redCards: 0, transfersInEvent: 88200, transfersOutEvent: 14100, priceChangeProbability: 91, status: 'a', news: '', chanceOfPlayingNextRound: 100, penaltiesOrder: null, directFreekicksOrder: null, cornersOrder: null }),
  makePlayer({ id: 202, webName: 'Alexander-Arnold', fullName: 'Trent Alexander-Arnold', teamId: 12, elementType: 2, price: 7.4, selectedByPercent: 29.5, totalPoints: 146, form: 5.8, epNext: 6.1, xPts: 6.4, xG: 2.1, xA: 7.4, bps: 0, minutes: 0, livePoints: 0, provisionalBonus: 0, goalsScored: 2, assists: 7, cleanSheets: 12, saves: 0, yellowCards: 4, redCards: 0, transfersInEvent: 18400, transfersOutEvent: 112000, priceChangeProbability: -82, status: 'd', news: 'Ankle knock — 50% chance of playing next round', chanceOfPlayingNextRound: 50, penaltiesOrder: null, directFreekicksOrder: 1, cornersOrder: 1 }),
  makePlayer({ id: 203, webName: 'Gvardiol', fullName: 'Joško Gvardiol', teamId: 13, elementType: 2, price: 6.1, selectedByPercent: 27.6, totalPoints: 128, form: 5.3, epNext: 5.4, xPts: 5.6, xG: 4.2, xA: 1.9, bps: 27, minutes: 90, livePoints: 7, provisionalBonus: 1, goalsScored: 5, assists: 2, cleanSheets: 9, saves: 0, yellowCards: 3, redCards: 0, transfersInEvent: 49500, transfersOutEvent: 21300, priceChangeProbability: 54, status: 'a', news: '', chanceOfPlayingNextRound: 100, penaltiesOrder: null, directFreekicksOrder: null, cornersOrder: null }),
  makePlayer({ id: 204, webName: 'Virgil', fullName: 'Virgil van Dijk', teamId: 12, elementType: 2, price: 6.5, selectedByPercent: 26.2, totalPoints: 135, form: 5.9, epNext: 5.6, xPts: 5.8, xG: 2.6, xA: 0.9, bps: 29, minutes: 90, livePoints: 6, provisionalBonus: 1, goalsScored: 2, assists: 1, cleanSheets: 12, saves: 0, yellowCards: 4, redCards: 0, transfersInEvent: 41200, transfersOutEvent: 15800, priceChangeProbability: 48, status: 'a', news: '', chanceOfPlayingNextRound: 100, penaltiesOrder: null, directFreekicksOrder: null, cornersOrder: null }),
  makePlayer({ id: 205, webName: 'Robinson', fullName: 'Antonee Robinson', teamId: 9, elementType: 2, price: 5.1, selectedByPercent: 25.9, totalPoints: 122, form: 5.1, epNext: 4.8, xPts: 5.0, xG: 0.6, xA: 6.4, bps: 29, minutes: 90, livePoints: 9, provisionalBonus: 2, goalsScored: 0, assists: 10, cleanSheets: 8, saves: 0, yellowCards: 5, redCards: 0, transfersInEvent: 39600, transfersOutEvent: 19200, priceChangeProbability: 38, status: 'a', news: '', chanceOfPlayingNextRound: 100, penaltiesOrder: null, directFreekicksOrder: null, cornersOrder: null }),
  makePlayer({ id: 206, webName: 'Aina', fullName: 'Ola Aina', teamId: 16, elementType: 2, price: 5.3, selectedByPercent: 24.4, totalPoints: 130, form: 5.6, epNext: 4.7, xPts: 4.9, xG: 1.4, xA: 2.1, bps: 26, minutes: 90, livePoints: 6, provisionalBonus: 0, goalsScored: 2, assists: 1, cleanSheets: 12, saves: 0, yellowCards: 4, redCards: 0, transfersInEvent: 37400, transfersOutEvent: 14900, priceChangeProbability: 42, status: 'a', news: '', chanceOfPlayingNextRound: 100, penaltiesOrder: null, directFreekicksOrder: null, cornersOrder: null }),
  makePlayer({ id: 207, webName: 'Kerkez', fullName: 'Milos Kerkez', teamId: 3, elementType: 2, price: 5.1, selectedByPercent: 16.9, totalPoints: 116, form: 5.4, epNext: 5.0, xPts: 5.2, xG: 1.3, xA: 4.8, bps: 25, minutes: 90, livePoints: 5, provisionalBonus: 0, goalsScored: 2, assists: 5, cleanSheets: 8, saves: 0, yellowCards: 4, redCards: 0, transfersInEvent: 62100, transfersOutEvent: 11200, priceChangeProbability: 74, status: 'a', news: '', chanceOfPlayingNextRound: 100, penaltiesOrder: null, directFreekicksOrder: null, cornersOrder: null }),
  makePlayer({ id: 208, webName: 'Hall', fullName: 'Lewis Hall', teamId: 15, elementType: 2, price: 5.0, selectedByPercent: 19.8, totalPoints: 114, form: 4.7, epNext: 4.9, xPts: 5.1, xG: 0.7, xA: 4.5, bps: 24, minutes: 74, livePoints: 6, provisionalBonus: 1, goalsScored: 0, assists: 5, cleanSheets: 9, saves: 0, yellowCards: 3, redCards: 0, transfersInEvent: 28400, transfersOutEvent: 24100, priceChangeProbability: 12, status: 'd', news: 'Foot soreness — 75% chance of playing', chanceOfPlayingNextRound: 75, penaltiesOrder: null, directFreekicksOrder: null, cornersOrder: 1 }),
  makePlayer({ id: 209, webName: 'Muñoz', fullName: 'Daniel Muñoz', teamId: 7, elementType: 2, price: 5.0, selectedByPercent: 14.5, totalPoints: 119, form: 6.1, epNext: 5.5, xPts: 5.9, xG: 3.4, xA: 4.1, bps: 32, minutes: 90, livePoints: 10, provisionalBonus: 2, goalsScored: 3, assists: 5, cleanSheets: 9, saves: 0, yellowCards: 6, redCards: 0, transfersInEvent: 95400, transfersOutEvent: 8200, priceChangeProbability: 94, status: 'a', news: '', chanceOfPlayingNextRound: 100, penaltiesOrder: null, directFreekicksOrder: null, cornersOrder: null }),
  makePlayer({ id: 210, webName: 'Porro', fullName: 'Pedro Porro', teamId: 18, elementType: 2, price: 5.4, selectedByPercent: 21.1, totalPoints: 108, form: 4.2, epNext: 4.5, xPts: 4.7, xG: 2.2, xA: 5.3, bps: 21, minutes: 90, livePoints: 2, provisionalBonus: 0, goalsScored: 2, assists: 6, cleanSheets: 6, saves: 0, yellowCards: 4, redCards: 0, transfersInEvent: 14200, transfersOutEvent: 34500, priceChangeProbability: -41, status: 'a', news: '', chanceOfPlayingNextRound: 100, penaltiesOrder: null, directFreekicksOrder: 1, cornersOrder: 1 }),
  makePlayer({ id: 211, webName: 'Saliba', fullName: 'William Saliba', teamId: 1, elementType: 2, price: 6.3, selectedByPercent: 30.2, totalPoints: 130, form: 5.5, epNext: 5.4, xPts: 5.6, xG: 1.4, xA: 0.6, bps: 28, minutes: 90, livePoints: 6, provisionalBonus: 0, goalsScored: 2, assists: 0, cleanSheets: 13, saves: 0, yellowCards: 2, redCards: 1, transfersInEvent: 33400, transfersOutEvent: 16200, priceChangeProbability: 36, status: 'a', news: '', chanceOfPlayingNextRound: 100, penaltiesOrder: null, directFreekicksOrder: null, cornersOrder: null }),
  makePlayer({ id: 212, webName: 'Davis', fullName: 'Leif Davis', teamId: 10, elementType: 2, price: 4.4, selectedByPercent: 7.4, totalPoints: 82, form: 3.6, epNext: 3.4, xPts: 3.6, xG: 0.9, xA: 5.1, bps: 18, minutes: 90, livePoints: 2, provisionalBonus: 0, goalsScored: 1, assists: 4, cleanSheets: 3, saves: 0, yellowCards: 4, redCards: 0, transfersInEvent: 8900, transfersOutEvent: 14100, priceChangeProbability: -15, status: 'a', news: '', chanceOfPlayingNextRound: 100, penaltiesOrder: null, directFreekicksOrder: 1, cornersOrder: 1 }),
  makePlayer({ id: 213, webName: 'Bogle', fullName: 'Jayden Bogle', teamId: 11, elementType: 2, price: 4.3, selectedByPercent: 4.8, totalPoints: 79, form: 3.9, epNext: 3.7, xPts: 3.8, xG: 1.5, xA: 2.8, bps: 17, minutes: 90, livePoints: 5, provisionalBonus: 0, goalsScored: 2, assists: 3, cleanSheets: 5, saves: 0, yellowCards: 5, redCards: 0, transfersInEvent: 11200, transfersOutEvent: 6400, priceChangeProbability: 18, status: 'a', news: '', chanceOfPlayingNextRound: 100, penaltiesOrder: null, directFreekicksOrder: null, cornersOrder: null }),

  // Midfielders
  makePlayer({ id: 301, webName: 'M.Salah', fullName: 'Mohamed Salah', teamId: 12, elementType: 3, price: 13.7, selectedByPercent: 71.4, totalPoints: 268, form: 9.6, epNext: 9.4, xPts: 9.8, xG: 20.4, xA: 12.8, bps: 46, minutes: 90, livePoints: 15, provisionalBonus: 3, goalsScored: 25, assists: 17, cleanSheets: 12, saves: 0, yellowCards: 1, redCards: 0, transfersInEvent: 142000, transfersOutEvent: 14000, priceChangeProbability: 89, status: 'a', news: '', chanceOfPlayingNextRound: 100, penaltiesOrder: 1, directFreekicksOrder: 2, cornersOrder: 2 }),
  makePlayer({ id: 302, webName: 'Palmer', fullName: 'Cole Palmer', teamId: 6, elementType: 3, price: 11.1, selectedByPercent: 58.9, totalPoints: 194, form: 6.8, epNext: 7.4, xPts: 7.7, xG: 15.1, xA: 9.6, bps: 32, minutes: 88, livePoints: 8, provisionalBonus: 2, goalsScored: 15, assists: 8, cleanSheets: 8, saves: 0, yellowCards: 4, redCards: 0, transfersInEvent: 64200, transfersOutEvent: 51000, priceChangeProbability: 24, status: 'a', news: '', chanceOfPlayingNextRound: 100, penaltiesOrder: 1, directFreekicksOrder: 1, cornersOrder: 1 }),
  makePlayer({ id: 303, webName: 'Saka', fullName: 'Bukayo Saka', teamId: 1, elementType: 3, price: 10.4, selectedByPercent: 32.1, totalPoints: 156, form: 7.4, epNext: 7.8, xPts: 8.1, xG: 9.8, xA: 10.9, bps: 34, minutes: 85, livePoints: 10, provisionalBonus: 2, goalsScored: 10, assists: 12, cleanSheets: 11, saves: 0, yellowCards: 3, redCards: 0, transfersInEvent: 128000, transfersOutEvent: 16400, priceChangeProbability: 96, status: 'd', news: 'Hamstring tightness — 75% chance of playing', chanceOfPlayingNextRound: 75, penaltiesOrder: 1, directFreekicksOrder: 2, cornersOrder: 1 }),
  makePlayer({ id: 304, webName: 'Mbeumo', fullName: 'Bryan Mbeumo', teamId: 4, elementType: 3, price: 8.1, selectedByPercent: 41.2, totalPoints: 184, form: 7.2, epNext: 6.9, xPts: 7.2, xG: 12.6, xA: 6.4, bps: 35, minutes: 90, livePoints: 11, provisionalBonus: 3, goalsScored: 15, assists: 6, cleanSheets: 6, saves: 0, yellowCards: 3, redCards: 0, transfersInEvent: 92400, transfersOutEvent: 19800, priceChangeProbability: 82, status: 'a', news: '', chanceOfPlayingNextRound: 100, penaltiesOrder: 1, directFreekicksOrder: 1, cornersOrder: 1 }),
  makePlayer({ id: 305, webName: 'B.Fernandes', fullName: 'Bruno Fernandes', teamId: 14, elementType: 3, price: 8.5, selectedByPercent: 21.8, totalPoints: 152, form: 7.6, epNext: 7.1, xPts: 7.4, xG: 9.2, xA: 9.8, bps: 38, minutes: 90, livePoints: 12, provisionalBonus: 3, goalsScored: 9, assists: 10, cleanSheets: 8, saves: 0, yellowCards: 5, redCards: 1, transfersInEvent: 118000, transfersOutEvent: 12400, priceChangeProbability: 93, status: 'a', news: '', chanceOfPlayingNextRound: 100, penaltiesOrder: 1, directFreekicksOrder: 1, cornersOrder: 1 }),
  makePlayer({ id: 306, webName: 'Kluivert', fullName: 'Justin Kluivert', teamId: 3, elementType: 3, price: 6.3, selectedByPercent: 29.4, totalPoints: 148, form: 7.1, epNext: 6.5, xPts: 6.8, xG: 10.4, xA: 5.2, bps: 31, minutes: 82, livePoints: 9, provisionalBonus: 2, goalsScored: 12, assists: 6, cleanSheets: 8, saves: 0, yellowCards: 4, redCards: 0, transfersInEvent: 84200, transfersOutEvent: 17500, priceChangeProbability: 76, status: 'a', news: '', chanceOfPlayingNextRound: 100, penaltiesOrder: 1, directFreekicksOrder: 2, cornersOrder: 2 }),
  makePlayer({ id: 307, webName: 'Rogers', fullName: 'Morgan Rogers', teamId: 2, elementType: 3, price: 5.6, selectedByPercent: 24.6, totalPoints: 128, form: 5.8, epNext: 5.6, xPts: 5.9, xG: 7.9, xA: 6.1, bps: 24, minutes: 84, livePoints: 7, provisionalBonus: 0, goalsScored: 8, assists: 7, cleanSheets: 6, saves: 0, yellowCards: 6, redCards: 0, transfersInEvent: 54100, transfersOutEvent: 21400, priceChangeProbability: 46, status: 'a', news: '', chanceOfPlayingNextRound: 100, penaltiesOrder: null, directFreekicksOrder: null, cornersOrder: null }),
  makePlayer({ id: 308, webName: 'Gordon', fullName: 'Anthony Gordon', teamId: 15, elementType: 3, price: 7.5, selectedByPercent: 19.2, totalPoints: 134, form: 5.2, epNext: 5.8, xPts: 6.0, xG: 8.1, xA: 6.7, bps: 0, minutes: 0, livePoints: 0, provisionalBonus: 0, goalsScored: 7, assists: 6, cleanSheets: 8, saves: 0, yellowCards: 5, redCards: 1, transfersInEvent: 9200, transfersOutEvent: 138000, priceChangeProbability: -94, status: 's', news: 'Suspended for 1 match — red card ban', chanceOfPlayingNextRound: 0, penaltiesOrder: 2, directFreekicksOrder: null, cornersOrder: 2 }),
  makePlayer({ id: 309, webName: 'Eze', fullName: 'Eberechi Eze', teamId: 7, elementType: 3, price: 6.8, selectedByPercent: 14.3, totalPoints: 124, form: 6.1, epNext: 6.6, xPts: 6.9, xG: 7.6, xA: 7.1, bps: 28, minutes: 90, livePoints: 8, provisionalBonus: 1, goalsScored: 6, assists: 8, cleanSheets: 9, saves: 0, yellowCards: 2, redCards: 0, transfersInEvent: 79400, transfersOutEvent: 11200, priceChangeProbability: 86, status: 'a', news: '', chanceOfPlayingNextRound: 100, penaltiesOrder: 2, directFreekicksOrder: 1, cornersOrder: 1 }),
  makePlayer({ id: 310, webName: 'Foden', fullName: 'Phil Foden', teamId: 13, elementType: 3, price: 9.2, selectedByPercent: 15.8, totalPoints: 126, form: 5.4, epNext: 6.4, xPts: 6.7, xG: 7.8, xA: 5.9, bps: 22, minutes: 76, livePoints: 5, provisionalBonus: 0, goalsScored: 8, assists: 5, cleanSheets: 8, saves: 0, yellowCards: 1, redCards: 0, transfersInEvent: 31200, transfersOutEvent: 28400, priceChangeProbability: 8, status: 'a', news: '', chanceOfPlayingNextRound: 100, penaltiesOrder: null, directFreekicksOrder: 1, cornersOrder: 1 }),
  makePlayer({ id: 311, webName: 'Bowen', fullName: 'Jarrod Bowen', teamId: 19, elementType: 3, price: 7.5, selectedByPercent: 13.7, totalPoints: 139, form: 6.4, epNext: 6.1, xPts: 6.3, xG: 8.9, xA: 6.8, bps: 29, minutes: 90, livePoints: 8, provisionalBonus: 1, goalsScored: 9, assists: 7, cleanSheets: 5, saves: 0, yellowCards: 2, redCards: 0, transfersInEvent: 44800, transfersOutEvent: 14600, priceChangeProbability: 52, status: 'a', news: '', chanceOfPlayingNextRound: 100, penaltiesOrder: 2, directFreekicksOrder: 2, cornersOrder: 1 }),
  makePlayer({ id: 312, webName: 'Son', fullName: 'Son Heung-Min', teamId: 18, elementType: 3, price: 9.8, selectedByPercent: 12.1, totalPoints: 132, form: 5.3, epNext: 6.2, xPts: 6.5, xG: 8.4, xA: 8.2, bps: 26, minutes: 84, livePoints: 7, provisionalBonus: 1, goalsScored: 8, assists: 9, cleanSheets: 6, saves: 0, yellowCards: 1, redCards: 0, transfersInEvent: 24500, transfersOutEvent: 22100, priceChangeProbability: 9, status: 'a', news: '', chanceOfPlayingNextRound: 100, penaltiesOrder: 1, directFreekicksOrder: 2, cornersOrder: 2 }),
  makePlayer({ id: 313, webName: 'Mitoma', fullName: 'Kaoru Mitoma', teamId: 5, elementType: 3, price: 6.6, selectedByPercent: 11.4, totalPoints: 121, form: 5.9, epNext: 5.7, xPts: 5.9, xG: 7.1, xA: 5.4, bps: 24, minutes: 86, livePoints: 6, provisionalBonus: 0, goalsScored: 8, assists: 4, cleanSheets: 7, saves: 0, yellowCards: 2, redCards: 0, transfersInEvent: 35600, transfersOutEvent: 15200, priceChangeProbability: 39, status: 'a', news: '', chanceOfPlayingNextRound: 100, penaltiesOrder: null, directFreekicksOrder: null, cornersOrder: null }),
  makePlayer({ id: 314, webName: 'Bellingham', fullName: 'Jobe Bellingham', teamId: 17, elementType: 3, price: 5.0, selectedByPercent: 5.2, totalPoints: 94, form: 4.9, epNext: 4.6, xPts: 4.8, xG: 4.8, xA: 3.9, bps: 21, minutes: 90, livePoints: 5, provisionalBonus: 0, goalsScored: 5, assists: 4, cleanSheets: 5, saves: 0, yellowCards: 5, redCards: 0, transfersInEvent: 19400, transfersOutEvent: 6800, priceChangeProbability: 31, status: 'a', news: '', chanceOfPlayingNextRound: 100, penaltiesOrder: null, directFreekicksOrder: null, cornersOrder: null }),
  makePlayer({ id: 315, webName: 'Gibbs-White', fullName: 'Morgan Gibbs-White', teamId: 16, elementType: 3, price: 6.5, selectedByPercent: 10.6, totalPoints: 129, form: 6.2, epNext: 5.8, xPts: 6.0, xG: 6.4, xA: 7.6, bps: 27, minutes: 87, livePoints: 7, provisionalBonus: 1, goalsScored: 6, assists: 8, cleanSheets: 11, saves: 0, yellowCards: 5, redCards: 1, transfersInEvent: 38100, transfersOutEvent: 13200, priceChangeProbability: 44, status: 'a', news: '', chanceOfPlayingNextRound: 100, penaltiesOrder: 2, directFreekicksOrder: 1, cornersOrder: 1 }),

  // Forwards
  makePlayer({ id: 401, webName: 'Isak', fullName: 'Alexander Isak', teamId: 15, elementType: 4, price: 9.5, selectedByPercent: 56.4, totalPoints: 192, form: 7.9, epNext: 8.3, xPts: 8.7, xG: 17.8, xA: 5.1, bps: 39, minutes: 86, livePoints: 11, provisionalBonus: 3, goalsScored: 20, assists: 5, cleanSheets: 8, saves: 0, yellowCards: 1, redCards: 0, transfersInEvent: 134000, transfersOutEvent: 18500, priceChangeProbability: 92, status: 'a', news: '', chanceOfPlayingNextRound: 100, penaltiesOrder: 1, directFreekicksOrder: null, cornersOrder: null }),
  makePlayer({ id: 402, webName: 'Haaland', fullName: 'Erling Haaland', teamId: 13, elementType: 4, price: 14.8, selectedByPercent: 34.2, totalPoints: 188, form: 7.4, epNext: 8.6, xPts: 8.9, xG: 21.6, xA: 3.1, bps: 36, minutes: 90, livePoints: 9, provisionalBonus: 2, goalsScored: 22, assists: 3, cleanSheets: 8, saves: 0, yellowCards: 2, redCards: 0, transfersInEvent: 76500, transfersOutEvent: 34200, priceChangeProbability: 58, status: 'a', news: '', chanceOfPlayingNextRound: 100, penaltiesOrder: 1, directFreekicksOrder: null, cornersOrder: null }),
  makePlayer({ id: 403, webName: 'Wood', fullName: 'Chris Wood', teamId: 16, elementType: 4, price: 7.3, selectedByPercent: 43.8, totalPoints: 174, form: 6.7, epNext: 6.4, xPts: 6.6, xG: 14.2, xA: 2.3, bps: 33, minutes: 84, livePoints: 8, provisionalBonus: 2, goalsScored: 18, assists: 3, cleanSheets: 11, saves: 0, yellowCards: 1, redCards: 0, transfersInEvent: 68200, transfersOutEvent: 24600, priceChangeProbability: 61, status: 'a', news: '', chanceOfPlayingNextRound: 100, penaltiesOrder: 1, directFreekicksOrder: null, cornersOrder: null }),
  makePlayer({ id: 404, webName: 'Mateta', fullName: 'Jean-Philippe Mateta', teamId: 7, elementType: 4, price: 7.5, selectedByPercent: 18.4, totalPoints: 146, form: 7.5, epNext: 7.2, xPts: 7.6, xG: 13.4, xA: 2.8, bps: 34, minutes: 81, livePoints: 9, provisionalBonus: 2, goalsScored: 14, assists: 3, cleanSheets: 8, saves: 0, yellowCards: 2, redCards: 0, transfersInEvent: 112000, transfersOutEvent: 9400, priceChangeProbability: 95, status: 'a', news: '', chanceOfPlayingNextRound: 100, penaltiesOrder: 1, directFreekicksOrder: null, cornersOrder: null }),
  makePlayer({ id: 405, webName: 'Watkins', fullName: 'Ollie Watkins', teamId: 2, elementType: 4, price: 9.0, selectedByPercent: 21.6, totalPoints: 154, form: 6.3, epNext: 6.7, xPts: 7.0, xG: 14.8, xA: 5.9, bps: 28, minutes: 82, livePoints: 6, provisionalBonus: 0, goalsScored: 14, assists: 7, cleanSheets: 6, saves: 0, yellowCards: 2, redCards: 0, transfersInEvent: 48200, transfersOutEvent: 26100, priceChangeProbability: 34, status: 'a', news: '', chanceOfPlayingNextRound: 100, penaltiesOrder: 1, directFreekicksOrder: null, cornersOrder: null }),
  makePlayer({ id: 406, webName: 'Cunha', fullName: 'Matheus Cunha', teamId: 20, elementType: 4, price: 7.0, selectedByPercent: 16.5, totalPoints: 142, form: 5.8, epNext: 5.4, xPts: 5.6, xG: 10.6, xA: 5.7, bps: 0, minutes: 0, livePoints: 0, provisionalBonus: 0, goalsScored: 13, assists: 4, cleanSheets: 3, saves: 0, yellowCards: 6, redCards: 1, transfersInEvent: 6400, transfersOutEvent: 145000, priceChangeProbability: -96, status: 'i', news: 'Calf strain — Expected back in 2 weeks', chanceOfPlayingNextRound: 0, penaltiesOrder: 1, directFreekicksOrder: 1, cornersOrder: 1 }),
  makePlayer({ id: 407, webName: 'Wissa', fullName: 'Yoane Wissa', teamId: 4, elementType: 4, price: 6.5, selectedByPercent: 17.9, totalPoints: 140, form: 6.5, epNext: 6.1, xPts: 6.3, xG: 12.1, xA: 3.2, bps: 27, minutes: 85, livePoints: 7, provisionalBonus: 1, goalsScored: 14, assists: 3, cleanSheets: 6, saves: 0, yellowCards: 3, redCards: 0, transfersInEvent: 46200, transfersOutEvent: 19400, priceChangeProbability: 49, status: 'a', news: '', chanceOfPlayingNextRound: 100, penaltiesOrder: 2, directFreekicksOrder: null, cornersOrder: null }),
  makePlayer({ id: 408, webName: 'João Pedro', fullName: 'João Pedro Junqueira', teamId: 5, elementType: 4, price: 5.7, selectedByPercent: 15.2, totalPoints: 112, form: 5.5, epNext: 5.6, xPts: 5.8, xG: 9.1, xA: 4.6, bps: 24, minutes: 79, livePoints: 6, provisionalBonus: 0, goalsScored: 8, assists: 6, cleanSheets: 6, saves: 0, yellowCards: 2, redCards: 0, transfersInEvent: 51400, transfersOutEvent: 18200, priceChangeProbability: 57, status: 'a', news: '', chanceOfPlayingNextRound: 100, penaltiesOrder: 1, directFreekicksOrder: null, cornersOrder: null }),
  makePlayer({ id: 409, webName: 'Delap', fullName: 'Liam Delap', teamId: 10, elementType: 4, price: 5.6, selectedByPercent: 10.4, totalPoints: 109, form: 4.8, epNext: 4.5, xPts: 4.7, xG: 9.4, xA: 2.1, bps: 22, minutes: 83, livePoints: 5, provisionalBonus: 0, goalsScored: 10, assists: 2, cleanSheets: 3, saves: 0, yellowCards: 7, redCards: 0, transfersInEvent: 19800, transfersOutEvent: 22400, priceChangeProbability: -8, status: 'a', news: '', chanceOfPlayingNextRound: 100, penaltiesOrder: 1, directFreekicksOrder: null, cornersOrder: null }),
];

/**
 * Generates realistic fixtures across GW 29 (current live/FT round) through GW 35,
 * including a realistic Blank Gameweek (GW 31 for LIV/NEW/CRY/AVL) and Double Gameweek (GW 33 for ARS/CRY/MCI/NEW/LIV)
 * so the BGW/DGW Chip Strategy Matrix & Live BPS/Auto-Sub Engine work immediately out of the box.
 */
export function buildFallbackFixtures(): FPLFixture[] {
  const fixtures: FPLFixture[] = [];
  let fid = 2900;

  const strengthMap = new Map(FALLBACK_TEAMS.map((t) => [t.id, t.strength]));
  const diffFor = (opponentId: number, isHome: boolean): 1 | 2 | 3 | 4 | 5 => {
    const opp = strengthMap.get(opponentId) ?? 3;
    const raw = isHome ? opp : Math.min(5, opp + (opp >= 3 ? 1 : 0));
    return Math.max(1, Math.min(5, raw)) as 1 | 2 | 3 | 4 | 5;
  };

  // GW 29 (Current GW): Mix of finished (FT), finished_provisional (FT), live (74'), and upcoming
  const gw29Pairs: Array<{
    h: number;
    a: number;
    started: boolean;
    finished: boolean;
    finishedProvisional: boolean;
    minutes: number;
    hs: number | null;
    as: number | null;
  }> = [
    { h: 1, a: 6, started: true, finished: true, finishedProvisional: true, minutes: 90, hs: 2, as: 0 }, // ARS vs CHE (FT)
    { h: 12, a: 17, started: true, finished: false, finishedProvisional: true, minutes: 90, hs: 3, as: 0 }, // LIV vs SUN (finished_provisional -> MUST count as FT!)
    { h: 13, a: 5, started: true, finished: true, finishedProvisional: true, minutes: 90, hs: 2, as: 1 }, // MCI vs BHA (FT)
    { h: 16, a: 10, started: true, finished: true, finishedProvisional: true, minutes: 90, hs: 2, as: 0 }, // NFO vs IPS (FT)
    { h: 4, a: 3, started: true, finished: true, finishedProvisional: true, minutes: 90, hs: 2, as: 2 }, // BRE vs BOU (FT)
    { h: 7, a: 11, started: true, finished: true, finishedProvisional: true, minutes: 90, hs: 3, as: 0 }, // CRY vs LEE (FT)
    { h: 9, a: 18, started: true, finished: false, finishedProvisional: true, minutes: 90, hs: 2, as: 0 }, // FUL vs TOT (FT provisional)
    { h: 15, a: 19, started: true, finished: false, finishedProvisional: false, minutes: 74, hs: 2, as: 1 }, // NEW vs WHU (LIVE 74')
    { h: 14, a: 2, started: true, finished: false, finishedProvisional: false, minutes: 68, hs: 2, as: 1 }, // MUN vs AVL (LIVE 68')
    { h: 8, a: 20, started: false, finished: false, finishedProvisional: false, minutes: 0, hs: null, as: null }, // EVE vs WOL (UPCOMING)
  ];

  gw29Pairs.forEach((m, idx) => {
    fixtures.push({
      id: ++fid,
      event: 29,
      teamH: m.h,
      teamA: m.a,
      teamHDifficulty: diffFor(m.a, true),
      teamADifficulty: diffFor(m.h, false),
      started: m.started,
      finished: m.finished,
      finishedProvisional: m.finishedProvisional,
      minutes: m.minutes,
      teamHScore: m.hs,
      teamAScore: m.as,
      kickoffTime: new Date(Date.now() - (8 - idx) * 3600 * 1000).toISOString(),
    });
  });

  // GW 30..35 future schedule
  const futureSchedules: Record<number, Array<[number, number]>> = {
    30: [
      [1, 9], [12, 8], [13, 11], [6, 18], [15, 4], [16, 14], [3, 10], [5, 2], [7, 17], [20, 19],
    ],
    // GW 31: Blank GW for LIV(12), NEW(15), CRY(7), AVL(2) due to cup quarterfinals
    31: [
      [1, 8], [13, 14], [6, 4], [16, 5], [3, 19], [9, 17], [18, 10], [11, 20],
    ],
    32: [
      [1, 4], [12, 19], [13, 7], [15, 14], [6, 10], [2, 17], [3, 9], [5, 11], [16, 8], [20, 18],
    ],
    // GW 33: Double GW for ARS(1), LIV(12), MCI(13), NEW(15), CRY(7), AVL(2)
    33: [
      [1, 10], [12, 11], [13, 8], [15, 2], [7, 3], [6, 9], [4, 5], [14, 20], [16, 18], [19, 17],
      // Double fixtures
      [1, 7], [12, 15], [13, 2],
    ],
    34: [
      [1, 5], [12, 18], [13, 20], [15, 10], [6, 8], [2, 9], [3, 14], [4, 16], [7, 19], [11, 17],
    ],
    35: [
      [1, 3], [12, 6], [13, 19], [15, 5], [7, 16], [2, 4], [8, 10], [9, 11], [14, 17], [18, 20],
    ],
  };

  Object.entries(futureSchedules).forEach(([gwStr, pairs]) => {
    const gw = Number(gwStr);
    pairs.forEach(([h, a], idx) => {
      fixtures.push({
        id: ++fid,
        event: gw,
        teamH: h,
        teamA: a,
        teamHDifficulty: diffFor(a, true),
        teamADifficulty: diffFor(h, false),
        started: false,
        finished: false,
        finishedProvisional: false,
        minutes: 0,
        teamHScore: null,
        teamAScore: null,
        kickoffTime: new Date(Date.now() + (gw - 29) * 7 * 86400 * 1000 + idx * 7200 * 1000).toISOString(),
      });
    });
  });

  return fixtures;
}

export const FALLBACK_FIXTURES: FPLFixture[] = buildFallbackFixtures();

/**
 * Generates a realistic, deterministic Manager Profile for any entered FPL Manager ID
 * when offline or using demo IDs (e.g., 123456, 482910, 777777).
 * Note: Starter #2 (Alexander-Arnold) has 0 mins in an FT provisional match so the
 * Live Auto-Sub engine visibly brings in Bench #1 (Muñoz, 10 pts) out of the box!
 */
export function buildFallbackManagerProfile(managerId: number): ManagerProfile {
  const presets: Record<number, { managerName: string; teamName: string; rank: number; pts: number; value: number; bank: number }> = {
    123456: { managerName: 'Tunde Adeyemi', teamName: 'Expected xG FC', rank: 18420, pts: 1842, value: 104.2, bank: 1.6 },
    482910: { managerName: 'Callum Henderson', teamName: 'Salah-vation Army', rank: 42150, pts: 1796, value: 103.5, bank: 0.9 },
    777777: { managerName: 'Chidi Okafor', teamName: 'Lagos Pressing XI', rank: 9412, pts: 1889, value: 105.1, bank: 2.3 },
  };

  const preset = presets[managerId] ?? {
    managerName: `Manager #${managerId}`,
    teamName: `Oracle Athletic ${String(managerId).slice(-3)}`,
    rank: 24500 + ((managerId * 37) % 140000),
    pts: 1740 + ((managerId * 13) % 160),
    value: 103.4,
    bank: 1.5,
  };

  // Squad of 15:
  // Starting XI (1-11): Raya (GKP), Gabriel, Alexander-Arnold (0 min FT -> auto-sub!), Gvardiol, M.Salah (C), Palmer, Saka, Mbeumo, Kluivert, Isak (VC), Wood
  // Bench (12-15): Sels (GKP), Muñoz (10 pts -> first outfield auto-sub!), Robinson (9 pts), Rogers (7 pts)
  const picks = [
    { playerId: 101, position: 1, multiplier: 1 as const, isCaptain: false, isViceCaptain: false },
    { playerId: 201, position: 2, multiplier: 1 as const, isCaptain: false, isViceCaptain: false },
    { playerId: 202, position: 3, multiplier: 1 as const, isCaptain: false, isViceCaptain: false }, // 0 min FT -> triggers Auto-Sub!
    { playerId: 203, position: 4, multiplier: 1 as const, isCaptain: false, isViceCaptain: false },
    { playerId: 301, position: 5, multiplier: 2 as const, isCaptain: true, isViceCaptain: false }, // Salah (C)
    { playerId: 302, position: 6, multiplier: 1 as const, isCaptain: false, isViceCaptain: false },
    { playerId: 303, position: 7, multiplier: 1 as const, isCaptain: false, isViceCaptain: false },
    { playerId: 304, position: 8, multiplier: 1 as const, isCaptain: false, isViceCaptain: false },
    { playerId: 306, position: 9, multiplier: 1 as const, isCaptain: false, isViceCaptain: false },
    { playerId: 401, position: 10, multiplier: 1 as const, isCaptain: false, isViceCaptain: true }, // Isak (VC)
    { playerId: 403, position: 11, multiplier: 1 as const, isCaptain: false, isViceCaptain: false },
    // Bench
    { playerId: 102, position: 12, multiplier: 0 as const, isCaptain: false, isViceCaptain: false },
    { playerId: 209, position: 13, multiplier: 0 as const, isCaptain: false, isViceCaptain: false }, // Muñoz (DEF, 10 pts)
    { playerId: 205, position: 14, multiplier: 0 as const, isCaptain: false, isViceCaptain: false }, // Robinson (DEF, 9 pts)
    { playerId: 307, position: 15, multiplier: 0 as const, isCaptain: false, isViceCaptain: false }, // Rogers (MID, 7 pts)
  ];

  // Realistic Mini-League rivals (10 managers including user) so EO % & Rank Threat work cleanly.
  // Notice: Haaland (402) is owned + captained by several rivals (>100% EO) and NOT owned by user -> Rank Threat alert!
  // Also B.Fernandes (305) is heavily owned & captained by rivals -> Rank Threat alert!
  const rivals = [
    {
      entryId: managerId,
      managerName: preset.managerName,
      teamName: preset.teamName,
      rank: 2,
      lastRank: 3,
      gwPoints: 109,
      totalPoints: preset.pts,
      activeChip: null,
      captainId: 301,
      starterIds: [101, 201, 209, 203, 301, 302, 303, 304, 306, 401, 403],
    },
    {
      entryId: 901122,
      managerName: 'Dami Balogun',
      teamName: 'Gegenpress Kings',
      rank: 1,
      lastRank: 1,
      gwPoints: 104,
      totalPoints: preset.pts + 14,
      activeChip: null,
      captainId: 402, // Haaland (C)
      starterIds: [102, 201, 204, 206, 301, 302, 305, 304, 402, 401, 404],
    },
    {
      entryId: 884201,
      managerName: 'Samira Patel',
      teamName: 'xG Merchants Utd',
      rank: 3,
      lastRank: 2,
      gwPoints: 98,
      totalPoints: preset.pts - 9,
      activeChip: '3xc',
      captainId: 301, // Salah (TC)
      starterIds: [101, 201, 204, 205, 301, 305, 306, 309, 402, 401, 403],
    },
    {
      entryId: 745109,
      managerName: 'Liam Gallagher',
      teamName: 'Pep Roulette XI',
      rank: 4,
      lastRank: 5,
      gwPoints: 96,
      totalPoints: preset.pts - 27,
      activeChip: null,
      captainId: 402, // Haaland (C)
      starterIds: [104, 201, 203, 207, 301, 305, 302, 304, 402, 401, 403],
    },
    {
      entryId: 662890,
      managerName: 'Kemi Adebayo',
      teamName: 'No Chip No Cry',
      rank: 5,
      lastRank: 4,
      gwPoints: 92,
      totalPoints: preset.pts - 41,
      activeChip: null,
      captainId: 305, // B.Fernandes (C)
      starterIds: [102, 201, 206, 209, 301, 305, 302, 307, 402, 401, 404],
    },
    {
      entryId: 519044,
      managerName: 'Marcus Reid',
      teamName: 'Bonus Point Bandits',
      rank: 6,
      lastRank: 6,
      gwPoints: 89,
      totalPoints: preset.pts - 63,
      activeChip: null,
      captainId: 402, // Haaland (C)
      starterIds: [103, 204, 205, 209, 301, 305, 304, 309, 402, 403, 405],
    },
    {
      entryId: 412308,
      managerName: 'Yusuf Ibrahim',
      teamName: 'Clean Sheet Cartel',
      rank: 7,
      lastRank: 8,
      gwPoints: 86,
      totalPoints: preset.pts - 79,
      activeChip: null,
      captainId: 301,
      starterIds: [101, 201, 211, 206, 301, 302, 305, 306, 402, 401, 403],
    },
    {
      entryId: 309811,
      managerName: 'Elena Novak',
      teamName: 'Tactical Low Block',
      rank: 8,
      lastRank: 7,
      gwPoints: 81,
      totalPoints: preset.pts - 98,
      activeChip: null,
      captainId: 401, // Isak (C)
      starterIds: [102, 203, 204, 207, 301, 303, 305, 307, 401, 402, 404],
    },
  ];

  return {
    id: managerId,
    managerName: preset.managerName,
    teamName: preset.teamName,
    overallRank: preset.rank,
    lastOverallRank: preset.rank + 3140,
    overallPoints: preset.pts,
    gameweekPoints: 109,
    teamValue: preset.value,
    bank: preset.bank,
    freeTransfers: 2,
    activeChip: null,
    picks,
    miniLeague: {
      id: 40129,
      name: 'Premier Analysts Invitational',
      managerCount: rivals.length,
      rivals,
    },
    leagues: [
      {
        id: 40129,
        name: 'Premier Analysts Invitational',
        leagueType: 'private',
        rank: 2,
        lastRank: 3,
        entryCount: rivals.length,
      },
      {
        id: 88214,
        name: 'Office Money League 25/26',
        leagueType: 'private',
        rank: 1,
        lastRank: 2,
        entryCount: 16,
      },
      {
        id: 314,
        name: 'Overall',
        leagueType: 'public',
        rank: preset.rank,
        lastRank: preset.rank + 3140,
        entryCount: null,
      },
    ],
    isLiveSynced: false,
  };
}

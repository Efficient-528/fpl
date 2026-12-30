import type { FPLPlayer, PlayerH2HReport } from '../types/fpl.ts';

const h2hPromiseCache = new Map<number, Promise<PlayerH2HReport>>();

export function fetchPlayerH2H(playerId: number): Promise<PlayerH2HReport> {
  const existing = h2hPromiseCache.get(playerId);
  if (existing) return existing;

  const promise = fetch(`/api/fpl/player/${playerId}/h2h`)
    .then(async (res) => {
      if (!res.ok) {
        throw new Error(`Could not load H2H data (${res.status})`);
      }
      return (await res.json()) as PlayerH2HReport;
    })
    .catch((err) => {
      h2hPromiseCache.delete(playerId);
      throw err;
    });

  h2hPromiseCache.set(playerId, promise);
  return promise;
}

export interface TransferH2HComparison {
  verdict: 'strong_transfer' | 'upgrade' | 'marginal' | 'keep_current';
  label: string;
  summary: string;
  inEdges: number;
  outEdges: number;
  rows: Array<{
    metric: string;
    outValue: string;
    inValue: string;
    winner: 'in' | 'out' | 'tie';
  }>;
}

function effectiveH2hMetric(report: PlayerH2HReport | null): { value: number; label: string } {
  if (!report) return { value: 0, label: '—' };
  if (report.h2hSummary.matchesPlayed > 0) {
    return {
      value: report.h2hSummary.avgPoints,
      label: `${report.h2hSummary.avgPoints.toFixed(1)} pts (${report.h2hSummary.matchesPlayed}g)`,
    };
  }
  if (report.fdrTierSplit.matchesPlayed > 0) {
    return {
      value: report.fdrTierSplit.avgPoints,
      label: `${report.fdrTierSplit.avgPoints.toFixed(1)} vs FDR ${report.fdrTierSplit.targetDifficulty}`,
    };
  }
  return { value: report.seasonAvgPts, label: `${report.seasonAvgPts.toFixed(1)} avg` };
}

export function buildTransferH2HComparison(
  inPlayer: FPLPlayer,
  inReport: PlayerH2HReport | null,
  outPlayer: FPLPlayer,
  outReport: PlayerH2HReport | null
): TransferH2HComparison {
  const rows: TransferH2HComparison['rows'] = [];
  let inEdges = 0;
  let outEdges = 0;

  const pushRow = (
    metric: string,
    outNum: number,
    inNum: number,
    outValue: string,
    inValue: string,
    lowerIsBetter = false,
    tieThreshold = 0.25
  ) => {
    const diff = lowerIsBetter ? outNum - inNum : inNum - outNum;
    let winner: 'in' | 'out' | 'tie' = 'tie';
    if (diff > tieThreshold) {
      winner = 'in';
      inEdges += 1;
    } else if (diff < -tieThreshold) {
      winner = 'out';
      outEdges += 1;
    }
    rows.push({ metric, outValue, inValue, winner });
  };

  // 1. Next Fixture Difficulty (lower FDR is easier)
  const outFix = outReport?.nextFixture;
  const inFix = inReport?.nextFixture;
  const outFdrNum = outFix?.isBlank ? 6 : outFix?.difficulty ?? 3;
  const inFdrNum = inFix?.isBlank ? 6 : inFix?.difficulty ?? 3;
  pushRow(
    'Next Fixture',
    outFdrNum,
    inFdrNum,
    outFix ? (outFix.isBlank ? 'Blank GW' : `${outFix.opponentShort} (${outFix.isHome ? 'H' : 'A'}) · FDR ${outFix.difficulty}`) : '—',
    inFix ? (inFix.isBlank ? 'Blank GW' : `${inFix.opponentShort} (${inFix.isHome ? 'H' : 'A'}) · FDR ${inFix.difficulty}`) : '—',
    true,
    0.5
  );

  // 2. Direct H2H vs Next Opponent (or same FDR tier fallback)
  const outH2h = effectiveH2hMetric(outReport);
  const inH2h = effectiveH2hMetric(inReport);
  pushRow('H2H / Matchup Avg', outH2h.value, inH2h.value, outH2h.label, inH2h.label, false, 0.4);

  // 3. Venue Split (Home/Away matching next fixture)
  const outVenue = outReport?.venueSplit.nextVenueAvgPts ?? 0;
  const inVenue = inReport?.venueSplit.nextVenueAvgPts ?? 0;
  pushRow(
    'Venue Avg (H/A)',
    outVenue,
    inVenue,
    outReport ? `${outVenue.toFixed(1)} (${outReport.venueSplit.nextVenueLabel})` : '—',
    inReport ? `${inVenue.toFixed(1)} (${inReport.venueSplit.nextVenueLabel})` : '—',
    false,
    0.4
  );

  // 4. Last 5 Matches Form Avg
  const outL5 = outReport?.last5AvgPts ?? outPlayer.form;
  const inL5 = inReport?.last5AvgPts ?? inPlayer.form;
  pushRow('Last 5 Avg Pts', outL5, inL5, `${outL5.toFixed(1)} pts`, `${inL5.toFixed(1)} pts`, false, 0.4);

  // 5. Next-GW Projected xPts
  pushRow(
    'Next-GW xPts',
    outPlayer.xPts,
    inPlayer.xPts,
    `${outPlayer.xPts.toFixed(1)} xP`,
    `${inPlayer.xPts.toFixed(1)} xP`,
    false,
    0.35
  );

  // 6. Season Total Points & Price
  const priceDiff = inPlayer.price - outPlayer.price;
  rows.push({
    metric: 'Price / Season Pts',
    outValue: `£${outPlayer.price.toFixed(1)}m · ${outPlayer.totalPoints} pts`,
    inValue: `£${inPlayer.price.toFixed(1)}m · ${inPlayer.totalPoints} pts`,
    winner:
      inPlayer.totalPoints > outPlayer.totalPoints + 10
        ? 'in'
        : outPlayer.totalPoints > inPlayer.totalPoints + 10
        ? 'out'
        : 'tie',
  });

  const outRuledOut =
    outReport?.verdict === 'avoid' ||
    outPlayer.status === 'i' ||
    outPlayer.status === 's' ||
    outPlayer.status === 'u';
  const inRuledOut =
    inReport?.verdict === 'avoid' ||
    inPlayer.status === 'i' ||
    inPlayer.status === 's' ||
    inPlayer.status === 'u';

  const xPtsDiff = inPlayer.xPts - outPlayer.xPts;

  if (inRuledOut) {
    return {
      verdict: 'keep_current',
      label: `Skip ${inPlayer.webName}`,
      summary: `${inPlayer.webName} is flagged unavailable or has a poor H2H/blank outlook — keep ${outPlayer.webName} or compare another target.`,
      inEdges,
      outEdges,
      rows,
    };
  }

  if ((inEdges >= 3 && inEdges > outEdges) || (outRuledOut && inEdges >= 2)) {
    return {
      verdict: 'strong_transfer',
      label: `Strong Transfer In`,
      summary: `${inPlayer.webName} wins ${inEdges} of 5 H2H & form categories (${xPtsDiff >= 0 ? `+${xPtsDiff.toFixed(1)}` : xPtsDiff.toFixed(1)} xPts, ${priceDiff > 0 ? `+£${priceDiff.toFixed(1)}m` : priceDiff < 0 ? `saves £${Math.abs(priceDiff).toFixed(1)}m` : 'same price'}).`,
      inEdges,
      outEdges,
      rows,
    };
  }

  if (inEdges > outEdges || (inEdges === outEdges && xPtsDiff >= 0.8)) {
    return {
      verdict: 'upgrade',
      label: `Good Upgrade`,
      summary: `${inPlayer.webName} edges out ${outPlayer.webName} on H2H matchup and projected output for next Gameweek.`,
      inEdges,
      outEdges,
      rows,
    };
  }

  if (inEdges === outEdges) {
    return {
      verdict: 'marginal',
      label: `Marginal Move`,
      summary: `Very close H2H split (${inEdges}-${outEdges}) — consider rolling your transfer unless freeing funds or fixing a flag.`,
      inEdges,
      outEdges,
      rows,
    };
  }

  return {
    verdict: 'keep_current',
    label: `Keep ${outPlayer.webName}`,
    summary: `${outPlayer.webName} holds the better H2H & form profile right now (${outEdges} edges vs ${inEdges}).`,
    inEdges,
    outEdges,
    rows,
  };
}

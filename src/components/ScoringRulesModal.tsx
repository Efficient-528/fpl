import React, { useEffect, useMemo, useState } from 'react';
import { BookOpen, Calculator, X } from 'lucide-react';

interface ScoringRulesModalProps {
  open: boolean;
  onClose: () => void;
}

type PositionFilter = 'ALL' | 'GKP' | 'DEF' | 'MID' | 'FWD';

interface ScoringRuleRow {
  category: 'Attack & Play' | 'Clean Sheet & Defense' | 'Bonus & Deductions';
  action: string;
  note?: string;
  gkp: string;
  def: string;
  mid: string;
  fwd: string;
}

const SCORING_ROWS: ScoringRuleRow[] = [
  // Attack & Play
  {
    category: 'Attack & Play',
    action: 'Playing up to 60 minutes',
    gkp: '+1',
    def: '+1',
    mid: '+1',
    fwd: '+1',
  },
  {
    category: 'Attack & Play',
    action: 'Playing 60 minutes or more',
    note: 'Includes appearance point (+2 total)',
    gkp: '+2',
    def: '+2',
    mid: '+2',
    fwd: '+2',
  },
  {
    category: 'Attack & Play',
    action: 'Goal scored',
    note: 'Keepers & defenders earn the highest goal rewards',
    gkp: '+10',
    def: '+6',
    mid: '+5',
    fwd: '+4',
  },
  {
    category: 'Attack & Play',
    action: 'Goal assist',
    note: 'Includes winning a scored penalty or free-kick',
    gkp: '+3',
    def: '+3',
    mid: '+3',
    fwd: '+3',
  },
  // Clean Sheet & Defense
  {
    category: 'Clean Sheet & Defense',
    action: 'Clean sheet (60+ mins played)',
    note: 'Team concedes 0 goals while player plays at least 60 mins',
    gkp: '+4',
    def: '+4',
    mid: '+1',
    fwd: '0',
  },
  {
    category: 'Clean Sheet & Defense',
    action: 'Every 3 shots saved',
    gkp: '+1',
    def: '—',
    mid: '—',
    fwd: '—',
  },
  {
    category: 'Clean Sheet & Defense',
    action: 'Penalty save',
    gkp: '+5',
    def: '—',
    mid: '—',
    fwd: '—',
  },
  {
    category: 'Clean Sheet & Defense',
    action: 'Defensive contributions (max +2)',
    note: 'DEF: 10+ clearances, blocks, interceptions, tackles · MID/FWD: 12+ incl. ball recoveries',
    gkp: '—',
    def: '+2',
    mid: '+2',
    fwd: '+2',
  },
  {
    category: 'Clean Sheet & Defense',
    action: 'Every 2 goals conceded',
    note: 'Applies only to goals conceded while on the pitch',
    gkp: '-1',
    def: '-1',
    mid: '0',
    fwd: '0',
  },
  // Bonus & Deductions
  {
    category: 'Bonus & Deductions',
    action: 'Bonus points (Top 3 BPS in match)',
    note: '1st gets +3, 2nd gets +2, 3rd gets +1 (ties share)',
    gkp: '+1 to +3',
    def: '+1 to +3',
    mid: '+1 to +3',
    fwd: '+1 to +3',
  },
  {
    category: 'Bonus & Deductions',
    action: 'Penalty miss',
    gkp: '-2',
    def: '-2',
    mid: '-2',
    fwd: '-2',
  },
  {
    category: 'Bonus & Deductions',
    action: 'Yellow card',
    gkp: '-1',
    def: '-1',
    mid: '-1',
    fwd: '-1',
  },
  {
    category: 'Bonus & Deductions',
    action: 'Red card',
    note: 'Player still penalized for goals conceded after dismissal',
    gkp: '-3',
    def: '-3',
    mid: '-3',
    fwd: '-3',
  },
  {
    category: 'Bonus & Deductions',
    action: 'Own goal',
    gkp: '-2',
    def: '-2',
    mid: '-2',
    fwd: '-2',
  },
];

const POSITION_META: Record<
  Exclude<PositionFilter, 'ALL'>,
  {
    title: string;
    subtitle: string;
    goalPts: number;
    cleanSheetPts: number;
    concededPenalty: boolean;
    keyTakeaway: string;
  }
> = {
  GKP: {
    title: 'Goalkeepers (GKP)',
    subtitle: 'Clean sheets (+4), shot-stopping saves (+1 per 3), and penalty saves (+5)',
    goalPts: 10,
    cleanSheetPts: 4,
    concededPenalty: true,
    keyTakeaway:
      'Keepers earn +4 for a 60+ min clean sheet, +1 for every 3 saves, and +5 for a penalty save — making high-save keepers valuable even when conceding 1 goal.',
  },
  DEF: {
    title: 'Defenders (DEF)',
    subtitle: 'Clean sheets (+4), high goal reward (+6), and defensive contributions (+2)',
    goalPts: 6,
    cleanSheetPts: 4,
    concededPenalty: true,
    keyTakeaway:
      'Attacking full-backs and set-piece centre-backs offer massive upside: 1 goal (+6) plus a clean sheet (+4) and 60+ mins (+2) starts at 12 pts before bonus.',
  },
  MID: {
    title: 'Midfielders (MID)',
    subtitle: 'Goals (+5), assists (+3), clean sheet bonus (+1), and no goals-conceded penalty',
    goalPts: 5,
    cleanSheetPts: 1,
    concededPenalty: false,
    keyTakeaway:
      'Midfielders gain +1 extra per goal over forwards (+5 vs +4), earn +1 for a clean sheet, and never lose points when their team concedes.',
  },
  FWD: {
    title: 'Forwards (FWD)',
    subtitle: 'Goals (+4), assists (+3), highest BPS boost for goals, and zero defensive deductions',
    goalPts: 4,
    cleanSheetPts: 0,
    concededPenalty: false,
    keyTakeaway:
      'Forwards do not earn clean sheet points, but receive the highest Bonus Points System (BPS) score per goal (+24 BPS), regularly adding +2 or +3 bonus on hauls.',
  },
};

function valueTone(val: string): string {
  if (val.startsWith('+')) return 'text-emerald-400 font-bold';
  if (val.startsWith('-')) return 'text-rose-400 font-bold';
  return 'text-slate-500';
}

export const ScoringRulesModal: React.FC<ScoringRulesModalProps> = ({ open, onClose }) => {
  const [posTab, setPosTab] = useState<PositionFilter>('ALL');
  const [showCalc, setShowCalc] = useState(false);

  // Interactive Points Simulator state
  const [calcPos, setCalcPos] = useState<Exclude<PositionFilter, 'ALL'>>('DEF');
  const [mins60, setMins60] = useState(true);
  const [goals, setGoals] = useState(1);
  const [assists, setAssists] = useState(0);
  const [cleanSheet, setCleanSheet] = useState(true);
  const [saves, setSaves] = useState(0);
  const [defContrib, setDefContrib] = useState(false);
  const [bonus, setBonus] = useState(2);
  const [goalsConceded, setGoalsConceded] = useState(0);
  const [yellowCard, setYellowCard] = useState(false);
  const [multiplier, setMultiplier] = useState<1 | 2 | 3>(1);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  const simulatedBreakdown = useMemo(() => {
    const meta = POSITION_META[calcPos];
    const appearance = mins60 ? 2 : 1;
    const goalTotal = goals * meta.goalPts;
    const assistTotal = assists * 3;
    const csTotal = cleanSheet && mins60 ? meta.cleanSheetPts : 0;
    const savesTotal = calcPos === 'GKP' ? Math.floor(saves / 3) : 0;
    const defTotal = defContrib && calcPos !== 'GKP' ? 2 : 0;
    const concededTotal = meta.concededPenalty ? -Math.floor(goalsConceded / 2) : 0;
    const cardTotal = yellowCard ? -1 : 0;
    const rawTotal =
      appearance +
      goalTotal +
      assistTotal +
      csTotal +
      savesTotal +
      defTotal +
      bonus +
      concededTotal +
      cardTotal;

    return {
      appearance,
      goalTotal,
      assistTotal,
      csTotal,
      savesTotal,
      defTotal,
      concededTotal,
      cardTotal,
      rawTotal,
      finalTotal: rawTotal * multiplier,
    };
  }, [calcPos, mins60, goals, assists, cleanSheet, saves, defContrib, bonus, goalsConceded, yellowCard, multiplier]);

  if (!open) return null;

  const categories: Array<ScoringRuleRow['category']> = [
    'Attack & Play',
    'Clean Sheet & Defense',
    'Bonus & Deductions',
  ];

  const getValueForPos = (row: ScoringRuleRow, pos: Exclude<PositionFilter, 'ALL'>) => {
    if (pos === 'GKP') return row.gkp;
    if (pos === 'DEF') return row.def;
    if (pos === 'MID') return row.mid;
    return row.fwd;
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-3 sm:p-5"
      role="dialog"
      aria-modal="true"
      aria-labelledby="scoring-rules-title"
      onClick={onClose}
    >
      <div
        className="w-full max-w-4xl max-h-[90vh] flex flex-col rounded-2xl border border-slate-800 bg-[#0F172A] shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-4 border-b border-slate-800 px-5 py-4">
          <div className="flex items-start gap-3">
            <BookOpen className="h-5 w-5 text-emerald-400 mt-0.5 shrink-0" />
            <div>
              <h2 id="scoring-rules-title" className="font-display text-lg font-bold text-white">
                FPL Points Distribution &amp; Scoring Rules
              </h2>
              <p className="text-xs text-slate-400">
                Complete points breakdown from Goalkeepers to Forwards — goals, assists, clean sheets, saves, bonus &amp; deductions
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close scoring rules popup"
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white transition-colors cursor-pointer shrink-0"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Position Switcher + Interactive Calculator Toggle */}
        <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-slate-800 bg-slate-950/60 px-5 py-3">
          <div className="inline-flex flex-wrap items-center rounded-lg border border-slate-800 bg-slate-950 p-1">
            {(
              [
                { id: 'ALL', label: 'All Positions' },
                { id: 'GKP', label: 'Goalkeepers' },
                { id: 'DEF', label: 'Defenders' },
                { id: 'MID', label: 'Midfielders' },
                { id: 'FWD', label: 'Forwards' },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => {
                  setPosTab(tab.id);
                  setShowCalc(false);
                  if (tab.id !== 'ALL') setCalcPos(tab.id);
                }}
                className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                  !showCalc && posTab === tab.id
                    ? 'bg-emerald-500 text-slate-950 font-semibold'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => setShowCalc((v) => !v)}
            className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
              showCalc
                ? 'border-sky-500/60 bg-sky-500 text-slate-950'
                : 'border-slate-700 bg-slate-900 text-sky-300 hover:border-sky-500/50'
            }`}
          >
            <Calculator className="h-3.5 w-3.5" />
            {showCalc ? 'Back to Rules Table' : 'Points Calculator'}
          </button>
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 overflow-y-auto p-5 space-y-5">
          {showCalc ? (
            /* INTERACTIVE POINTS CALCULATOR */
            <div className="space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-xl border border-slate-800 bg-[#11192C] p-4">
                <div>
                  <h3 className="font-display text-sm font-bold text-white">
                    Test Any Match Statline
                  </h3>
                  <p className="text-xs text-slate-400">
                    Pick a position and match stats to see exact FPL points calculated live
                  </p>
                </div>
                <div className="text-right font-mono tabular-nums">
                  <p className="text-[11px] text-slate-400">
                    Total {multiplier > 1 ? `(${multiplier}x Captain)` : 'Points'}
                  </p>
                  <p className="text-3xl font-extrabold text-emerald-400">
                    {simulatedBreakdown.finalTotal} pts
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="rounded-xl border border-slate-800 bg-[#11192C] p-4 space-y-3.5 text-xs">
                  {/* Position selector */}
                  <div className="space-y-1.5">
                    <span className="text-slate-400 font-medium">Position</span>
                    <div className="grid grid-cols-4 gap-1.5">
                      {(['GKP', 'DEF', 'MID', 'FWD'] as const).map((p) => (
                        <button
                          key={p}
                          type="button"
                          onClick={() => setCalcPos(p)}
                          className={`rounded-md py-1.5 font-mono font-semibold transition-colors cursor-pointer ${
                            calcPos === p
                              ? 'bg-emerald-500 text-slate-950'
                              : 'border border-slate-700 bg-slate-950 text-slate-300 hover:border-slate-600'
                          }`}
                        >
                          {p}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Goals / Assists / Bonus / Conceded counters */}
                  <div className="grid grid-cols-2 gap-3">
                    <label className="space-y-1 block">
                      <span className="text-slate-400">Goals (+{POSITION_META[calcPos].goalPts} each)</span>
                      <input
                        type="number"
                        min={0}
                        max={6}
                        value={goals}
                        onChange={(e) => setGoals(Math.max(0, Math.min(6, Number(e.target.value) || 0)))}
                        className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 font-mono text-white"
                      />
                    </label>
                    <label className="space-y-1 block">
                      <span className="text-slate-400">Assists (+3 each)</span>
                      <input
                        type="number"
                        min={0}
                        max={6}
                        value={assists}
                        onChange={(e) => setAssists(Math.max(0, Math.min(6, Number(e.target.value) || 0)))}
                        className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 font-mono text-white"
                      />
                    </label>
                    <label className="space-y-1 block">
                      <span className="text-slate-400">Bonus Points (0–3)</span>
                      <input
                        type="number"
                        min={0}
                        max={3}
                        value={bonus}
                        onChange={(e) => setBonus(Math.max(0, Math.min(3, Number(e.target.value) || 0)))}
                        className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 font-mono text-white"
                      />
                    </label>
                    {calcPos === 'GKP' ? (
                      <label className="space-y-1 block">
                        <span className="text-slate-400">Saves (+1 per 3)</span>
                        <input
                          type="number"
                          min={0}
                          max={15}
                          value={saves}
                          onChange={(e) => setSaves(Math.max(0, Math.min(15, Number(e.target.value) || 0)))}
                          className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 font-mono text-white"
                        />
                      </label>
                    ) : (
                      <label className="space-y-1 block">
                        <span className="text-slate-400">Goals Conceded</span>
                        <input
                          type="number"
                          min={0}
                          max={10}
                          value={goalsConceded}
                          onChange={(e) => {
                            const val = Math.max(0, Math.min(10, Number(e.target.value) || 0));
                            setGoalsConceded(val);
                            if (val > 0) setCleanSheet(false);
                          }}
                          className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 font-mono text-white"
                        />
                      </label>
                    )}
                  </div>

                  {/* Toggles */}
                  <div className="flex flex-wrap gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => setMins60((v) => !v)}
                      className={`rounded-md border px-2.5 py-1.5 font-medium cursor-pointer ${
                        mins60
                          ? 'border-emerald-500/50 bg-emerald-500/15 text-emerald-300'
                          : 'border-slate-700 bg-slate-950 text-slate-400'
                      }`}
                    >
                      60+ Mins ({mins60 ? '+2' : '+1'})
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setCleanSheet((v) => {
                          if (!v) setGoalsConceded(0);
                          return !v;
                        });
                      }}
                      className={`rounded-md border px-2.5 py-1.5 font-medium cursor-pointer ${
                        cleanSheet
                          ? 'border-emerald-500/50 bg-emerald-500/15 text-emerald-300'
                          : 'border-slate-700 bg-slate-950 text-slate-400'
                      }`}
                    >
                      Clean Sheet (+{POSITION_META[calcPos].cleanSheetPts})
                    </button>
                    {calcPos !== 'GKP' && (
                      <button
                        type="button"
                        onClick={() => setDefContrib((v) => !v)}
                        className={`rounded-md border px-2.5 py-1.5 font-medium cursor-pointer ${
                          defContrib
                            ? 'border-sky-500/50 bg-sky-500/15 text-sky-300'
                            : 'border-slate-700 bg-slate-950 text-slate-400'
                        }`}
                      >
                        Defensive Bonus (+2)
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setYellowCard((v) => !v)}
                      className={`rounded-md border px-2.5 py-1.5 font-medium cursor-pointer ${
                        yellowCard
                          ? 'border-amber-500/50 bg-amber-500/15 text-amber-300'
                          : 'border-slate-700 bg-slate-950 text-slate-400'
                      }`}
                    >
                      Yellow Card (-1)
                    </button>
                  </div>

                  {/* Captain Multiplier */}
                  <div className="space-y-1.5 pt-1">
                    <span className="text-slate-400 font-medium">Captaincy Multiplier</span>
                    <div className="grid grid-cols-3 gap-1.5">
                      {([1, 2, 3] as const).map((m) => (
                        <button
                          key={m}
                          type="button"
                          onClick={() => setMultiplier(m)}
                          className={`rounded-md py-1.5 font-mono font-semibold cursor-pointer ${
                            multiplier === m
                              ? 'bg-sky-500 text-slate-950'
                              : 'border border-slate-700 bg-slate-950 text-slate-300'
                          }`}
                        >
                          {m === 1 ? 'Normal (1x)' : m === 2 ? 'Captain (2x)' : 'Triple Cap (3x)'}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                {/* Live Line-Item Breakdown */}
                <div className="rounded-xl border border-slate-800 bg-[#11192C] p-4 space-y-2.5 text-xs">
                  <p className="font-display text-sm font-bold text-white">
                    Live Breakdown ({calcPos})
                  </p>
                  <div className="divide-y divide-slate-800/80 font-mono tabular-nums">
                    <div className="py-2 flex justify-between">
                      <span className="text-slate-300 font-sans">Appearance ({mins60 ? '60+ mins' : '<60 mins'})</span>
                      <span className="text-emerald-400">+{simulatedBreakdown.appearance}</span>
                    </div>
                    <div className="py-2 flex justify-between">
                      <span className="text-slate-300 font-sans">Goals ({goals})</span>
                      <span className={simulatedBreakdown.goalTotal > 0 ? 'text-emerald-400' : 'text-slate-500'}>
                        {simulatedBreakdown.goalTotal > 0 ? `+${simulatedBreakdown.goalTotal}` : '0'}
                      </span>
                    </div>
                    <div className="py-2 flex justify-between">
                      <span className="text-slate-300 font-sans">Assists ({assists})</span>
                      <span className={simulatedBreakdown.assistTotal > 0 ? 'text-emerald-400' : 'text-slate-500'}>
                        {simulatedBreakdown.assistTotal > 0 ? `+${simulatedBreakdown.assistTotal}` : '0'}
                      </span>
                    </div>
                    <div className="py-2 flex justify-between">
                      <span className="text-slate-300 font-sans">Clean Sheet</span>
                      <span className={simulatedBreakdown.csTotal > 0 ? 'text-emerald-400' : 'text-slate-500'}>
                        {simulatedBreakdown.csTotal > 0 ? `+${simulatedBreakdown.csTotal}` : '0'}
                      </span>
                    </div>
                    {calcPos === 'GKP' && (
                      <div className="py-2 flex justify-between">
                        <span className="text-slate-300 font-sans">Saves ({saves})</span>
                        <span className={simulatedBreakdown.savesTotal > 0 ? 'text-emerald-400' : 'text-slate-500'}>
                          {simulatedBreakdown.savesTotal > 0 ? `+${simulatedBreakdown.savesTotal}` : '0'}
                        </span>
                      </div>
                    )}
                    {calcPos !== 'GKP' && (
                      <div className="py-2 flex justify-between">
                        <span className="text-slate-300 font-sans">Defensive Contributions</span>
                        <span className={simulatedBreakdown.defTotal > 0 ? 'text-emerald-400' : 'text-slate-500'}>
                          {simulatedBreakdown.defTotal > 0 ? `+${simulatedBreakdown.defTotal}` : '0'}
                        </span>
                      </div>
                    )}
                    <div className="py-2 flex justify-between">
                      <span className="text-slate-300 font-sans">Bonus Points (BPS)</span>
                      <span className={bonus > 0 ? 'text-sky-400' : 'text-slate-500'}>
                        {bonus > 0 ? `+${bonus}` : '0'}
                      </span>
                    </div>
                    <div className="py-2 flex justify-between">
                      <span className="text-slate-300 font-sans">Conceded / Cards</span>
                      <span
                        className={
                          simulatedBreakdown.concededTotal + simulatedBreakdown.cardTotal < 0
                            ? 'text-rose-400'
                            : 'text-slate-500'
                        }
                      >
                        {simulatedBreakdown.concededTotal + simulatedBreakdown.cardTotal}
                      </span>
                    </div>
                    <div className="pt-3 flex justify-between text-sm font-bold text-white">
                      <span className="font-sans">Final Score ({multiplier}x)</span>
                      <span className="text-emerald-400">{simulatedBreakdown.finalTotal} pts</span>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          ) : posTab === 'ALL' ? (
            /* ALL POSITIONS COMPARISON MATRIX */
            <div className="space-y-5">
              {/* Quick Highlights Row */}
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                {(['GKP', 'DEF', 'MID', 'FWD'] as const).map((pos) => {
                  const meta = POSITION_META[pos];
                  return (
                    <button
                      key={pos}
                      type="button"
                      onClick={() => setPosTab(pos)}
                      className="rounded-xl border border-slate-800 bg-[#11192C] hover:border-emerald-500/40 p-3.5 text-left transition-colors cursor-pointer"
                    >
                      <p className="font-display text-sm font-bold text-white">{meta.title}</p>
                      <div className="mt-2 flex items-center gap-3 font-mono text-xs tabular-nums">
                        <span className="text-emerald-400 font-semibold">Goal +{meta.goalPts}</span>
                        <span className="text-slate-600">·</span>
                        <span className={meta.cleanSheetPts > 0 ? 'text-sky-400 font-semibold' : 'text-slate-500'}>
                          CS +{meta.cleanSheetPts}
                        </span>
                      </div>
                    </button>
                  );
                })}
              </div>

              {/* Categorized Side-by-Side Table */}
              <div className="rounded-xl border border-slate-800 bg-[#11192C] overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[600px] text-left text-xs">
                    <thead className="border-b border-slate-800 bg-slate-950/70 text-slate-400">
                      <tr>
                        <th className="py-3 pl-4 pr-3 font-medium">Match Action</th>
                        <th className="px-3 py-3 text-center font-mono font-semibold text-amber-300">GKP</th>
                        <th className="px-3 py-3 text-center font-mono font-semibold text-sky-300">DEF</th>
                        <th className="px-3 py-3 text-center font-mono font-semibold text-emerald-300">MID</th>
                        <th className="py-3 pl-3 pr-4 text-center font-mono font-semibold text-rose-300">FWD</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-800/70">
                      {categories.map((cat) => (
                        <React.Fragment key={cat}>
                          <tr className="bg-slate-950/45">
                            <td
                              colSpan={5}
                              className="py-2 pl-4 pr-4 font-display text-[11px] font-semibold text-slate-300"
                            >
                              {cat}
                            </td>
                          </tr>
                          {SCORING_ROWS.filter((r) => r.category === cat).map((row) => (
                            <tr key={row.action} className="hover:bg-slate-800/30">
                              <td className="py-2.5 pl-4 pr-3">
                                <p className="font-medium text-white">{row.action}</p>
                                {row.note && (
                                  <p className="text-[11px] text-slate-400 mt-0.5">{row.note}</p>
                                )}
                              </td>
                              <td className={`px-3 py-2.5 text-center font-mono tabular-nums ${valueTone(row.gkp)}`}>
                                {row.gkp}
                              </td>
                              <td className={`px-3 py-2.5 text-center font-mono tabular-nums ${valueTone(row.def)}`}>
                                {row.def}
                              </td>
                              <td className={`px-3 py-2.5 text-center font-mono tabular-nums ${valueTone(row.mid)}`}>
                                {row.mid}
                              </td>
                              <td className={`py-2.5 pl-3 pr-4 text-center font-mono tabular-nums ${valueTone(row.fwd)}`}>
                                {row.fwd}
                              </td>
                            </tr>
                          ))}
                        </React.Fragment>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Captaincy & Chip Multipliers Note */}
              <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-4 text-xs text-slate-300 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <span>
                  <strong className="text-white">Captaincy &amp; Chips:</strong> Captain scores <strong className="font-mono text-emerald-400">2x</strong> points · Triple Captain scores <strong className="font-mono text-sky-400">3x</strong> points · Bench Boost counts all 4 bench players.
                </span>
              </div>
            </div>
          ) : (
            /* SINGLE POSITION FOCUSED BREAKDOWN */
            <div className="space-y-4">
              <div className="rounded-xl border border-slate-800 bg-[#11192C] p-4 space-y-1.5">
                <h3 className="font-display text-base font-bold text-white">
                  {POSITION_META[posTab].title}
                </h3>
                <p className="text-xs text-slate-300 leading-relaxed">
                  {POSITION_META[posTab].keyTakeaway}
                </p>
              </div>

              <div className="rounded-xl border border-slate-800 bg-[#11192C] divide-y divide-slate-800/80">
                {SCORING_ROWS.map((row) => {
                  const val = getValueForPos(row, posTab);
                  if (val === '—') return null;
                  return (
                    <div
                      key={row.action}
                      className="px-4 py-3 flex items-center justify-between gap-4 text-xs"
                    >
                      <div className="min-w-0">
                        <p className="font-medium text-white">{row.action}</p>
                        {row.note && <p className="text-[11px] text-slate-400 mt-0.5">{row.note}</p>}
                      </div>
                      <span className={`font-mono text-sm tabular-nums shrink-0 ${valueTone(val)}`}>
                        {val}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

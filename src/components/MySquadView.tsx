import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowDownRight,
  ArrowLeftRight,
  ArrowRight,
  ArrowUpRight,
  BookmarkCheck,
  CheckCircle2,
  ClipboardCheck,
  Download,
  Flame,
  LayoutGrid,
  LineChart,
  Minus,
  Plus,
  RefreshCw,
  RotateCcw,
  Save,
  Search,
  Share2,
  Sparkles,
  Swords,
  Trash2,
  X,
  XCircle,
} from 'lucide-react';
import type {
  BootstrapPayload,
  FPLPlayer,
  FPLTeam,
  ManagerProfile,
  Position,
  SavedProjectedSquad,
  SavedSlotOverride,
  SquadPick,
} from '../types/fpl.ts';
import {
  computeBestXIScenario,
  computePreDeadlineAudit,
  exportSquadSummaryPng,
  formatPointsRange,
  formatSignedWhole,
  formatWhole,
  getUpcomingFixturesForTeam,
  type BestXIMode,
} from '../utils/fplEngine.ts';
import {
  deleteSavedProjectedSquad,
  loadLocalSavedProjectedSquad,
  loadSavedProjectedSquad,
  saveProjectedSquad,
} from '../services/firestoreService.ts';
import { getClubKit } from '../utils/clubColors.ts';
import { hasLegacyFakeFallbackPicks } from '../utils/clientFplFallback.ts';
import { buildSquadWhatsAppUrl } from '../utils/shareCard.ts';
import { FdrBadge, SetPieceBadges, TeamNewsBadge } from './PlayerBadges.tsx';
import { HistoryChartView } from './HistoryChartView.tsx';
import { PreDeadlineCheckView } from './PreDeadlineCheckView.tsx';
import { PlayerH2HModal } from './PlayerH2HModal.tsx';

const BUILDER_SLOTS: Array<{
  position: number;
  elementType: 1 | 2 | 3 | 4;
  positionLabel: Position;
}> = [
  { position: 1, elementType: 1, positionLabel: 'GKP' },
  { position: 2, elementType: 2, positionLabel: 'DEF' },
  { position: 3, elementType: 2, positionLabel: 'DEF' },
  { position: 4, elementType: 2, positionLabel: 'DEF' },
  { position: 5, elementType: 2, positionLabel: 'DEF' },
  { position: 6, elementType: 3, positionLabel: 'MID' },
  { position: 7, elementType: 3, positionLabel: 'MID' },
  { position: 8, elementType: 3, positionLabel: 'MID' },
  { position: 9, elementType: 3, positionLabel: 'MID' },
  { position: 10, elementType: 4, positionLabel: 'FWD' },
  { position: 11, elementType: 4, positionLabel: 'FWD' },
  { position: 12, elementType: 1, positionLabel: 'GKP' },
  { position: 13, elementType: 2, positionLabel: 'DEF' },
  { position: 14, elementType: 3, positionLabel: 'MID' },
  { position: 15, elementType: 4, positionLabel: 'FWD' },
];

interface MySquadViewProps {
  bootstrap: BootstrapPayload;
  manager: ManagerProfile;
  livePicks: SquadPick[];
  userId: string;
  playersById: Map<number, FPLPlayer>;
  teamsById: Map<number, FPLTeam>;
  loadingManager: boolean;
  lookupError: string | null;
  isPro: boolean;
  onRequestPro: (featureLabel: string) => void;
  onLookupManager: (id: number) => void;
  onSyncLive: () => void;
  onUpdatePicks: (picks: SquadPick[]) => void;
}

interface DraftSlotOverride {
  originalPlayerId: number;
  replacementPlayerId: number | null; // null = removed (empty pitch slot waiting for a player)
  requiredElementType: 1 | 2 | 3 | 4;
  positionLabel: Position;
}

type ModalSortKey = 'xPts' | 'priceAsc' | 'priceDesc' | 'form';

function getAvailabilityMeta(
  player: FPLPlayer,
  isBlank: boolean,
  nextGw: number
): { label: string; detail: string; tone: 'emerald' | 'amber' | 'rose' } {
  if (isBlank) {
    return {
      label: `Blank GW ${nextGw} — No Fixture`,
      detail: `Club does not have a scheduled match in GW ${nextGw}.`,
      tone: 'rose',
    };
  }
  const chance = player.chanceOfPlayingNextRound;
  if (player.status === 'a' && (chance === null || chance >= 100)) {
    return {
      label: 'Available to Play (100%)',
      detail: player.news || `Fit and expected to be available for GW ${nextGw}.`,
      tone: 'emerald',
    };
  }
  if (player.status === 'd' || (chance !== null && chance > 0 && chance < 100)) {
    return {
      label: `Doubtful (${chance ?? 75}% chance)`,
      detail: player.news || `Fitness concern flagged ahead of GW ${nextGw}.`,
      tone: 'amber',
    };
  }
  if (player.status === 's') {
    return {
      label: 'Suspended — Not Available',
      detail: player.news || `Suspended for GW ${nextGw}.`,
      tone: 'rose',
    };
  }
  if (player.status === 'i') {
    return {
      label: 'Injured — Not Available',
      detail: player.news || `Currently ruled out with injury for GW ${nextGw}.`,
      tone: 'rose',
    };
  }
  return {
    label: 'Unavailable (0%)',
    detail: player.news || `Not available for selection in GW ${nextGw}.`,
    tone: 'rose',
  };
}

function overridesArrayToRecord(
  list: SavedSlotOverride[]
): Record<number, DraftSlotOverride> {
  const rec: Record<number, DraftSlotOverride> = {};
  for (const item of list) {
    rec[item.slotPosition] = {
      originalPlayerId: item.originalPlayerId,
      replacementPlayerId: item.replacementPlayerId,
      requiredElementType: item.requiredElementType,
      positionLabel: item.positionLabel,
    };
  }
  return rec;
}

function overridesRecordToArray(
  rec: Record<number, DraftSlotOverride>
): SavedSlotOverride[] {
  return Object.entries(rec).map(([slotPos, ov]) => ({
    slotPosition: Number(slotPos),
    originalPlayerId: ov.originalPlayerId,
    replacementPlayerId: ov.replacementPlayerId,
    requiredElementType: ov.requiredElementType,
    positionLabel: ov.positionLabel,
  }));
}

function formatSavedTimestamp(iso: string): string {
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return 'recently';
  const diffSec = Math.max(0, Math.round((Date.now() - dt.getTime()) / 1000));
  if (diffSec < 60) return 'just now';
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h ago`;
  return dt.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

export const MySquadView: React.FC<MySquadViewProps> = ({
  bootstrap,
  manager,
  livePicks,
  userId,
  playersById,
  teamsById,
  loadingManager,
  lookupError,
  isPro,
  onRequestPro,
  onLookupManager,
  onSyncLive,
  onUpdatePicks,
}) => {
  const [teamIdInput, setTeamIdInput] = useState(String(manager.id));
  const [mobileLookupOpen, setMobileLookupOpen] = useState(false);
  const [viewMode, setViewMode] = useState<'pitch' | 'deadline' | 'history'>('pitch');
  const [statusNotice, setStatusNotice] = useState<string | null>(null);

  // Interactive Next-GW Projected Points Manual Transfer Mode on My Squad Pitch
  const [projectionMode, setProjectionMode] = useState(false);
  // Keyed by pick.position (1..15) so removing a player leaves their exact pitch/bench slot empty
  const [slotOverrides, setSlotOverrides] = useState<Record<number, DraftSlotOverride>>({});
  const [inspectedSlotPos, setInspectedSlotPos] = useState<number | null>(null);
  const [pickerSlotPos, setPickerSlotPos] = useState<number | null>(null);
  const [pickerH2hCandidate, setPickerH2hCandidate] = useState<FPLPlayer | null>(null);
  const [pickerSearch, setPickerSearch] = useState('');
  const [pickerClub, setPickerClub] = useState<number | 'ALL'>('ALL');
  const [pickerSort, setPickerSort] = useState<ModalSortKey>('xPts');
  const [pickerInBudgetOnly, setPickerInBudgetOnly] = useState(false);
  const [pickerVisibleLimit, setPickerVisibleLimit] = useState(60);

  // Saved Projected Team state (persisted in Firestore + localStorage per user, manager ID & GW)
  const [savedDraft, setSavedDraft] = useState<SavedProjectedSquad | null>(null);
  const [hasUnsavedChanges, setHasUnsavedChanges] = useState(false);
  const [savingDraft, setSavingDraft] = useState(false);
  const [clearingDraft, setClearingDraft] = useState(false);

  // Interactive Best XI Optimizer Mode (Current Team vs Free Transfers vs Taking a Hit)
  const [bestXiOpen, setBestXiOpen] = useState(false);
  const [bestXiMode, setBestXiMode] = useState<BestXIMode>('current');
  const [bestXiFt, setBestXiFt] = useState<number>(Math.max(1, Math.min(5, manager.freeTransfers || 1)));
  const [bestXiHitCount, setBestXiHitCount] = useState<number>(1); // 1 => -4, 2 => -8, 3 => -12, 4 => -16
  // Interactive Bench <-> Pitch Substitution State (stores pick.position 1..15 of player chosen to swap)
  const [subSourcePos, setSubSourcePos] = useState<number | null>(null);

  const onUpdatePicksRef = useRef(onUpdatePicks);
  onUpdatePicksRef.current = onUpdatePicks;

  useEffect(() => {
    setTeamIdInput(String(manager.id));
    setBestXiFt(Math.max(1, Math.min(5, manager.freeTransfers || 1)));
  }, [manager.id, manager.freeTransfers]);

  // Auto-restore saved GW projected team (transfers, bench subs & captain) when returning or switching GW/manager
  useEffect(() => {
    let active = true;
    setInspectedSlotPos(null);
    setPickerSlotPos(null);
    setSubSourcePos(null);

    // 1. Instant local cache restore (zero flicker), ignoring any legacy poisoned drafts
    const localSavedRaw = loadLocalSavedProjectedSquad(userId, manager.id, bootstrap.nextGw);
    const localSaved =
      localSavedRaw &&
      localSavedRaw.picks.length === 15 &&
      !hasLegacyFakeFallbackPicks(localSavedRaw.picks)
        ? localSavedRaw
        : null;
    if (localSaved) {
      setSavedDraft(localSaved);
      setSlotOverrides(overridesArrayToRecord(localSaved.slotOverrides));
      setHasUnsavedChanges(false);
      onUpdatePicksRef.current(localSaved.picks);
    } else {
      setSavedDraft(null);
      setSlotOverrides({});
      setHasUnsavedChanges(false);
    }

    // 2. Sync authoritative saved team from Firestore (for cross-device continuity)
    loadSavedProjectedSquad(userId, manager.id, bootstrap.nextGw)
      .then((cloudSaved) => {
        if (!active) return;
        if (
          cloudSaved &&
          cloudSaved.picks.length === 15 &&
          !hasLegacyFakeFallbackPicks(cloudSaved.picks)
        ) {
          setSavedDraft(cloudSaved);
          setSlotOverrides(overridesArrayToRecord(cloudSaved.slotOverrides));
          setHasUnsavedChanges(false);
          onUpdatePicksRef.current(cloudSaved.picks);
        }
      })
      .catch(() => {
        // Keep local cache silently if offline
      });

    return () => {
      active = false;
    };
  }, [userId, manager.id, bootstrap.nextGw]);

  // Precompute all 3 Best XI scenarios when Best XI panel is open so switching modes is instantaneous
  const bestXiCurrent = useMemo(
    () =>
      bestXiOpen
        ? computeBestXIScenario({
            mode: 'current',
            freeTransfers: bestXiFt,
            hitCount: 0,
            bank: manager.bank,
            picks: manager.picks,
            allPlayers: bootstrap.players,
            playersById,
            fixtures: bootstrap.fixtures,
            nextGw: bootstrap.nextGw,
          })
        : null,
    [bestXiOpen, bestXiFt, manager.bank, manager.picks, bootstrap.players, playersById, bootstrap.fixtures, bootstrap.nextGw]
  );

  const bestXiWithFt = useMemo(
    () =>
      bestXiOpen
        ? computeBestXIScenario({
            mode: 'free_transfers',
            freeTransfers: bestXiFt,
            hitCount: 0,
            bank: manager.bank,
            picks: manager.picks,
            allPlayers: bootstrap.players,
            playersById,
            fixtures: bootstrap.fixtures,
            nextGw: bootstrap.nextGw,
          })
        : null,
    [bestXiOpen, bestXiFt, manager.bank, manager.picks, bootstrap.players, playersById, bootstrap.fixtures, bootstrap.nextGw]
  );

  const bestXiWithHit = useMemo(
    () =>
      bestXiOpen
        ? computeBestXIScenario({
            mode: 'hit',
            freeTransfers: bestXiFt,
            hitCount: bestXiHitCount,
            bank: manager.bank,
            picks: manager.picks,
            allPlayers: bootstrap.players,
            playersById,
            fixtures: bootstrap.fixtures,
            nextGw: bootstrap.nextGw,
          })
        : null,
    [
      bestXiOpen,
      bestXiFt,
      bestXiHitCount,
      manager.bank,
      manager.picks,
      bootstrap.players,
      playersById,
      bootstrap.fixtures,
      bootstrap.nextGw,
    ]
  );

  const activeBestXi = useMemo(() => {
    if (!bestXiOpen) return null;
    if (bestXiMode === 'free_transfers') return bestXiWithFt;
    if (bestXiMode === 'hit') return bestXiWithHit;
    return bestXiCurrent;
  }, [bestXiOpen, bestXiMode, bestXiCurrent, bestXiWithFt, bestXiWithHit]);

  const preDeadlineAudit = useMemo(
    () =>
      computePreDeadlineAudit({
        picks: manager.picks,
        playersById,
        teamsById,
        fixtures: bootstrap.fixtures,
        nextGw: bootstrap.nextGw,
      }),
    [manager.picks, playersById, teamsById, bootstrap.fixtures, bootstrap.nextGw]
  );

  const handleApplyOptimalBench = () => {
    onUpdatePicks(preDeadlineAudit.optimizedPicks);
    const firstSub = preDeadlineAudit.optimalBenchOutfield[0]?.player.webName ?? 'Sub #1';
    setStatusNotice(
      `Optimal auto-sub bench order applied for GW ${bootstrap.nextGw} — ${firstSub} moved to Sub #1.`
    );
  };

  // True when official picks have not locked yet (e.g. brand-new GW 19 manager) and no 15-man squad is saved yet
  const isManualBuilderMode = manager.picks.length < 15;

  // Build effective picks (combining Manual 15-Slot Builder OR Best XI Optimizer OR manual pitch transfers OR real manager.picks)
  const effectivePicks = useMemo<
    Array<{
      pick: SquadPick;
      player: FPLPlayer | null;
      isEmptySlot: boolean;
      isNewTransfer: boolean;
      removedPlayer: FPLPlayer | null;
      requiredElementType?: 1 | 2 | 3 | 4;
      positionLabel?: Position;
    }>
  >(() => {
    if (isManualBuilderMode) {
      return BUILDER_SLOTS.map((slot) => {
        const ov = slotOverrides[slot.position];
        const chosenPlayer =
          ov && ov.replacementPlayerId !== null
            ? playersById.get(ov.replacementPlayerId) ?? null
            : null;
        return {
          pick: {
            playerId: chosenPlayer?.id ?? 0,
            position: slot.position,
            multiplier: slot.position <= 11 ? 1 : 0,
            isCaptain: false,
            isViceCaptain: false,
          },
          player: chosenPlayer,
          isEmptySlot: !chosenPlayer,
          isNewTransfer: Boolean(chosenPlayer),
          removedPlayer: null,
          requiredElementType: slot.elementType,
          positionLabel: slot.positionLabel,
        };
      });
    }

    if (bestXiOpen && activeBestXi) {
      const moveByInId = new Map(activeBestXi.moves.map((m) => [m.inPlayer.id, m]));
      return activeBestXi.optimizedPicks.map((pick) => {
        const move = moveByInId.get(pick.playerId);
        return {
          pick,
          player: playersById.get(pick.playerId) ?? null,
          isEmptySlot: false,
          isNewTransfer: Boolean(move),
          removedPlayer: move?.outPlayer ?? null,
        };
      });
    }

    return manager.picks.map((pick) => {
      const ov = slotOverrides[pick.position];
      if (!ov) {
        return {
          pick,
          player: playersById.get(pick.playerId) ?? null,
          isEmptySlot: false,
          isNewTransfer: false,
          removedPlayer: null,
        };
      }
      const origPlayer = playersById.get(ov.originalPlayerId) ?? null;
      if (ov.replacementPlayerId === null) {
        return {
          pick,
          player: null,
          isEmptySlot: true,
          isNewTransfer: false,
          removedPlayer: origPlayer,
          requiredElementType: ov.requiredElementType,
          positionLabel: ov.positionLabel,
        };
      }
      return {
        pick: { ...pick, playerId: ov.replacementPlayerId },
        player: playersById.get(ov.replacementPlayerId) ?? null,
        isEmptySlot: false,
        isNewTransfer: ov.replacementPlayerId !== ov.originalPlayerId,
        removedPlayer: origPlayer,
      };
    });
  }, [isManualBuilderMode, bestXiOpen, activeBestXi, manager.picks, slotOverrides, playersById]);

  const starters = useMemo(
    () =>
      effectivePicks
        .filter((item) => item.pick.position <= 11)
        .sort((a, b) => a.pick.position - b.pick.position),
    [effectivePicks]
  );

  const bench = useMemo(
    () =>
      effectivePicks
        .filter((item) => item.pick.position > 11)
        .sort((a, b) => a.pick.position - b.pick.position),
    [effectivePicks]
  );

  // Baseline (untouched official live GW squad) projected XI
  const baselineProjectedXI = useMemo(() => {
    const base = livePicks.length === 15 ? livePicks : manager.picks;
    return base
      .filter((p) => p.position <= 11)
      .reduce((acc, pick) => {
        const p = playersById.get(pick.playerId);
        if (!p) return acc;
        return acc + p.xPts * (pick.isCaptain ? 2 : 1);
      }, 0);
  }, [livePicks, manager.picks, playersById]);

  // Active projected XI (includes any manual pitch transfers when projectionMode is ON)
  const projectedXI = useMemo(() => {
    return starters.reduce((acc, item) => {
      if (!item.player) return acc;
      const mult = item.pick.isCaptain ? 2 : 1;
      return acc + item.player.xPts * mult;
    }, 0);
  }, [starters]);

  // Live sandbox bank, transfer count, empty slot count & hit cost
  const draftStats = useMemo(() => {
    if (isManualBuilderMode) {
      let remaining = 100.0;
      let filledCount = 0;
      for (const slot of BUILDER_SLOTS) {
        const ov = slotOverrides[slot.position];
        if (ov && ov.replacementPlayerId !== null) {
          const rep = playersById.get(ov.replacementPlayerId);
          if (rep) {
            remaining -= rep.price;
            filledCount += 1;
          }
        }
      }
      return {
        bank: Number(remaining.toFixed(1)),
        completedTransfers: 0,
        emptySlots: Math.max(0, 15 - filledCount),
        filledBuilderCount: filledCount,
        hitCost: 0,
        xPtsDelta: 0,
        netAfterHit: 0,
      };
    }

    let bank = manager.bank;
    let completedTransfers = 0;
    let emptySlots = 0;

    Object.values(slotOverrides).forEach((ov) => {
      const orig = playersById.get(ov.originalPlayerId);
      if (orig) bank += orig.price;
      if (ov.replacementPlayerId === null) {
        emptySlots += 1;
      } else {
        const rep = playersById.get(ov.replacementPlayerId);
        if (rep) bank -= rep.price;
        if (ov.replacementPlayerId !== ov.originalPlayerId) {
          completedTransfers += 1;
        }
      }
    });

    const hitCost = Math.max(0, completedTransfers - manager.freeTransfers) * 4;
    const xPtsDelta = projectedXI - baselineProjectedXI;
    const netAfterHit = xPtsDelta - hitCost;

    return {
      bank: Number(bank.toFixed(1)),
      completedTransfers,
      emptySlots,
      filledBuilderCount: 15 - emptySlots,
      hitCost,
      xPtsDelta,
      netAfterHit,
    };
  }, [
    isManualBuilderMode,
    slotOverrides,
    manager.bank,
    manager.freeTransfers,
    playersById,
    projectedXI,
    baselineProjectedXI,
  ]);

  const activeOwnedIds = useMemo(() => {
    const set = new Set<number>();
    effectivePicks.forEach((item) => {
      if (item.player) set.add(item.player.id);
    });
    return set;
  }, [effectivePicks]);

  // Enforce FPL's max 3 players per Premier League club rule in the player picker
  const activeClubCounts = useMemo(() => {
    const counts = new Map<number, number>();
    effectivePicks.forEach((item) => {
      if (!item.player) return;
      if (pickerSlotPos !== null && item.pick.position === pickerSlotPos) return;
      counts.set(item.player.teamId, (counts.get(item.player.teamId) ?? 0) + 1);
    });
    return counts;
  }, [effectivePicks, pickerSlotPos]);

  const captainItem = starters.find((item) => item.pick.isCaptain);
  const captainPlayer = captainItem?.player ?? null;

  const groupedStarters = useMemo(() => {
    const getType = (item: (typeof starters)[number]): number => {
      if (item.player) return item.player.elementType;
      if ('requiredElementType' in item && item.requiredElementType) return item.requiredElementType;
      return 3;
    };
    return {
      GKP: starters.filter((s) => getType(s) === 1),
      DEF: starters.filter((s) => getType(s) === 2),
      MID: starters.filter((s) => getType(s) === 3),
      FWD: starters.filter((s) => getType(s) === 4),
    };
  }, [starters]);

  // Active picker slot context (supports both manual 15-slot builder & pitch transfer replacements)
  const activePickerOverride = useMemo<DraftSlotOverride | null>(() => {
    if (pickerSlotPos === null) return null;
    if (slotOverrides[pickerSlotPos]) return slotOverrides[pickerSlotPos];
    if (isManualBuilderMode) {
      const slot = BUILDER_SLOTS.find((s) => s.position === pickerSlotPos);
      if (slot) {
        return {
          originalPlayerId: 0,
          replacementPlayerId: null,
          requiredElementType: slot.elementType,
          positionLabel: slot.positionLabel,
        };
      }
    }
    return null;
  }, [pickerSlotPos, slotOverrides, isManualBuilderMode]);

  const activePickerOriginalPlayer =
    activePickerOverride && activePickerOverride.originalPlayerId > 0
      ? playersById.get(activePickerOverride.originalPlayerId) ?? null
      : null;

  const sortedTeams = useMemo(
    () => [...bootstrap.teams].sort((a, b) => a.name.localeCompare(b.name)),
    [bootstrap.teams]
  );

  // Full Premier League searchable database for the replacement modal
  const pickerCandidates = useMemo(() => {
    if (!activePickerOverride) return [];
    const q = pickerSearch.trim().toLowerCase();

    return bootstrap.players
      .filter((p) => {
        if (p.elementType !== activePickerOverride.requiredElementType) return false;
        if (activeOwnedIds.has(p.id)) return false;
        if (pickerClub !== 'ALL' && p.teamId !== pickerClub) return false;
        if (pickerInBudgetOnly && p.price > draftStats.bank + 0.001) return false;
        if (q) {
          const team = teamsById.get(p.teamId);
          const hay = `${p.webName} ${p.fullName} ${team?.name ?? ''} ${team?.shortName ?? ''}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      })
      .sort((a, b) => {
        if (pickerSort === 'xPts') return b.xPts - a.xPts || b.totalPoints - a.totalPoints;
        if (pickerSort === 'priceAsc') return a.price - b.price || b.xPts - a.xPts;
        if (pickerSort === 'priceDesc') return b.price - a.price || b.xPts - a.xPts;
        return b.form - a.form || b.xPts - a.xPts;
      });
  }, [
    activePickerOverride,
    bootstrap.players,
    activeOwnedIds,
    pickerClub,
    pickerInBudgetOnly,
    draftStats.bank,
    pickerSearch,
    teamsById,
    pickerSort,
  ]);

  const pickerDisplayed = useMemo(
    () => (pickerSearch.trim() ? pickerCandidates.slice(0, 120) : pickerCandidates.slice(0, pickerVisibleLimit)),
    [pickerCandidates, pickerSearch, pickerVisibleLimit]
  );

  const handleToggleProjectionMode = () => {
    if (!projectionMode) {
      setBestXiOpen(false);
      setSubSourcePos(null);
      setProjectionMode(true);
      setViewMode('pitch');
      setStatusNotice(
        `Next-GW Projection Mode active! Hover any player (or tap on mobile) to check availability, sub them between bench & pitch, or remove them to search a replacement.`
      );
    } else {
      setProjectionMode(false);
      setInspectedSlotPos(null);
      setPickerSlotPos(null);
      setSubSourcePos(null);
    }
  };

  const handleRemovePlayerFromPitch = (pickPosition: number, currentPlayer: FPLPlayer) => {
    if (isManualBuilderMode) {
      setSlotOverrides((prev) => {
        const next = { ...prev };
        delete next[pickPosition];
        return next;
      });
      setHasUnsavedChanges(true);
      setPickerSlotPos(pickPosition);
      setPickerSearch('');
      setPickerClub('ALL');
      setPickerSort('xPts');
      setPickerVisibleLimit(60);
      return;
    }

    const existing = slotOverrides[pickPosition];
    const originalId = existing ? existing.originalPlayerId : currentPlayer.id;

    setSlotOverrides((prev) => ({
      ...prev,
      [pickPosition]: {
        originalPlayerId: originalId,
        replacementPlayerId: null,
        requiredElementType: currentPlayer.elementType,
        positionLabel: currentPlayer.position,
      },
    }));
    setHasUnsavedChanges(true);
    setPickerSlotPos(pickPosition);
    setPickerSearch('');
    setPickerClub('ALL');
    setPickerSort('xPts');
    setPickerVisibleLimit(60);
  };

  const handleRestoreSlot = (pickPosition: number) => {
    setSlotOverrides((prev) => {
      const next = { ...prev };
      delete next[pickPosition];
      return next;
    });
    setHasUnsavedChanges(true);
    if (pickerSlotPos === pickPosition) {
      setPickerSlotPos(null);
    }
  };

  const handleBringInPlayer = (newPlayer: FPLPlayer) => {
    if (pickerSlotPos === null) return;
    if ((activeClubCounts.get(newPlayer.teamId) ?? 0) >= 3) {
      const clubName = teamsById.get(newPlayer.teamId)?.name ?? 'that club';
      setStatusNotice(`FPL allows a maximum of 3 players from ${clubName}.`);
      return;
    }

    if (isManualBuilderMode) {
      const slot = BUILDER_SLOTS.find((s) => s.position === pickerSlotPos);
      if (!slot) return;
      setSlotOverrides((prev) => ({
        ...prev,
        [pickerSlotPos]: {
          originalPlayerId: 0,
          replacementPlayerId: newPlayer.id,
          requiredElementType: slot.elementType,
          positionLabel: slot.positionLabel,
        },
      }));
      setHasUnsavedChanges(true);
      setPickerSlotPos(null);
      setPickerSearch('');
      return;
    }

    const existing = slotOverrides[pickerSlotPos];
    if (!existing) return;

    if (newPlayer.id === existing.originalPlayerId) {
      handleRestoreSlot(pickerSlotPos);
      return;
    }

    setSlotOverrides((prev) => ({
      ...prev,
      [pickerSlotPos]: {
        ...existing,
        replacementPlayerId: newPlayer.id,
      },
    }));
    setHasUnsavedChanges(true);
    setPickerSlotPos(null);
    setPickerSearch('');
  };

  const handleSaveProjectedTeam = async () => {
    if (savingDraft) return;
    if (draftStats.emptySlots > 0) {
      setStatusNotice(
        `Please fill ${draftStats.emptySlots} open empty slot${draftStats.emptySlots === 1 ? '' : 's'} before saving your GW ${bootstrap.nextGw} team.`
      );
      return;
    }
    setSavingDraft(true);
    try {
      if (isManualBuilderMode) {
        const startersWithXpts = BUILDER_SLOTS.filter((s) => s.position <= 11)
          .map((slot) => {
            const pid = slotOverrides[slot.position]?.replacementPlayerId ?? 0;
            const pl = playersById.get(pid);
            return { position: slot.position, playerId: pid, xPts: pl?.xPts ?? 0 };
          })
          .sort((a, b) => b.xPts - a.xPts);

        const capPos = startersWithXpts[0]?.position ?? 10;
        const vcPos = startersWithXpts[1]?.position ?? 6;

        const builtPicks: SquadPick[] = BUILDER_SLOTS.map((slot) => {
          const pid = slotOverrides[slot.position]?.replacementPlayerId ?? 0;
          const isCap = slot.position === capPos;
          const isVc = slot.position === vcPos;
          return {
            playerId: pid,
            position: slot.position,
            multiplier: slot.position > 11 ? 0 : isCap ? 2 : 1,
            isCaptain: isCap,
            isViceCaptain: isVc,
          };
        });

        const saved = await saveProjectedSquad({
          uid: userId,
          fplManagerId: manager.id,
          gameweek: bootstrap.nextGw,
          picks: builtPicks,
          slotOverrides: [],
        });
        setSlotOverrides({});
        setSavedDraft(saved);
        setHasUnsavedChanges(false);
        onUpdatePicks(builtPicks);
        setStatusNotice(
          `Saved ${manager.teamName}'s 15-man squad for GW ${bootstrap.nextGw}! You can now run Best XI, swap bench players, pick your captain, and simulate transfers.`
        );
        return;
      }

      const saved = await saveProjectedSquad({
        uid: userId,
        fplManagerId: manager.id,
        gameweek: bootstrap.nextGw,
        picks: manager.picks,
        slotOverrides: overridesRecordToArray(slotOverrides),
      });
      setSavedDraft(saved);
      setHasUnsavedChanges(false);
      setStatusNotice(
        `Saved your GW ${bootstrap.nextGw} projected team (${draftStats.completedTransfers} transfer${
          draftStats.completedTransfers === 1 ? '' : 's'
        }, projected ${formatPointsRange(projectedXI, 'team')} xPts). Come back anytime to add more transfers or tweak your lineup.`
      );
    } catch {
      setStatusNotice('Saved locally, but cloud sync could not complete right now. Try saving again when online.');
    } finally {
      setSavingDraft(false);
    }
  };

  const handleResetToLiveSquad = async () => {
    if (clearingDraft) return;
    setClearingDraft(true);
    try {
      await deleteSavedProjectedSquad(userId, manager.id, bootstrap.nextGw).catch(() => {});
      setSlotOverrides({});
      setSavedDraft(null);
      setHasUnsavedChanges(false);
      setPickerSlotPos(null);
      setInspectedSlotPos(null);
      setSubSourcePos(null);
      if (livePicks.length === 15) {
        onUpdatePicks(livePicks);
        setStatusNotice(`Reset back to your official live GW ${bootstrap.currentGw} FPL squad.`);
      } else {
        onUpdatePicks([]);
        setStatusNotice(`Cleared saved draft. Select your 15 players on the pitch or tap Sync Live once GW ${manager.startedEvent ?? bootstrap.nextGw} locks.`);
      }
    } finally {
      setClearingDraft(false);
    }
  };

  const extractFplId = (raw: string): number | null => {
    const trimmed = raw.trim();
    const urlMatch = trimmed.match(/\/entry\/(\d{1,10})\b/i);
    const digits = urlMatch ? urlMatch[1] : trimmed.replace(/[^\d]/g, '');
    if (!digits) return null;
    const parsed = Number.parseInt(digits, 10);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
  };

  const handleLookupSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = extractFplId(teamIdInput);
    if (!parsed) return;
    setTeamIdInput(String(parsed));
    setMobileLookupOpen(false);
    onLookupManager(parsed);
  };

  const handleSetCaptain = (pickPosition: number, player: FPLPlayer) => {
    const updated: SquadPick[] = manager.picks.map((pick) => {
      if (pick.position > 11) return pick;
      if (pick.position === pickPosition) {
        return { ...pick, isCaptain: true, isViceCaptain: false, multiplier: 2 };
      }
      if (pick.isCaptain) {
        return { ...pick, isCaptain: false, isViceCaptain: true, multiplier: 1 };
      }
      return { ...pick, isViceCaptain: false, multiplier: 1 };
    });
    onUpdatePicks(updated);
    setHasUnsavedChanges(true);
    setStatusNotice(`Captain switched to ${player.webName} (${formatPointsRange(player.xPts * 2)} xPts doubled).`);
  };

  // Validate whether swapping a Starter slot (1..11) and Bench slot (12..15) maintains a legal FPL formation
  const canSwapSlots = (posA: number, posB: number): boolean => {
    if (posA === posB) return false;
    const aIsStarter = posA <= 11;
    const bIsStarter = posB <= 11;
    if (aIsStarter === bIsStarter) return false; // Must be Bench <-> Pitch

    const starterPos = aIsStarter ? posA : posB;
    const benchPos = aIsStarter ? posB : posA;

    const starterItem = effectivePicks.find((it) => it.pick.position === starterPos);
    const benchItem = effectivePicks.find((it) => it.pick.position === benchPos);
    if (!starterItem?.player || !benchItem?.player) return false;

    const sType = starterItem.player.elementType;
    const bType = benchItem.player.elementType;

    // Goalkeepers can only swap with Goalkeepers
    if (sType === 1 || bType === 1) {
      return sType === 1 && bType === 1;
    }

    // Check resulting 11-man formation: 1 GKP, 3-5 DEF, 2-5 MID, 1-3 FWD
    let gkp = 0;
    let def = 0;
    let mid = 0;
    let fwd = 0;
    for (const item of starters) {
      const elType =
        item.pick.position === starterPos
          ? bType
          : item.player?.elementType ?? item.requiredElementType ?? 3;
      if (elType === 1) gkp += 1;
      else if (elType === 2) def += 1;
      else if (elType === 3) mid += 1;
      else if (elType === 4) fwd += 1;
    }
    return gkp === 1 && def >= 3 && def <= 5 && mid >= 2 && mid <= 5 && fwd >= 1 && fwd <= 3;
  };

  // Execute a legal Bench <-> Pitch substitution while preserving manual transfers & valid Captaincy
  const executeSwap = (posA: number, posB: number) => {
    if (!canSwapSlots(posA, posB)) return;
    const starterPos = posA <= 11 ? posA : posB;
    const benchPos = posA <= 11 ? posB : posA;

    const starterItem = effectivePicks.find((it) => it.pick.position === starterPos);
    const benchItem = effectivePicks.find((it) => it.pick.position === benchPos);
    const starterName = starterItem?.player?.webName ?? 'Starter';
    const benchName = benchItem?.player?.webName ?? 'Sub';

    const starterPick = manager.picks.find((p) => p.position === starterPos);
    const benchPick = manager.picks.find((p) => p.position === benchPos);
    if (!starterPick || !benchPick) return;

    const wasCaptain = starterPick.isCaptain;
    const wasVice = starterPick.isViceCaptain;
    const existingVcStarter = manager.picks.find((p) => p.position <= 11 && p.isViceCaptain && p.position !== starterPos);

    let updatedPicks: SquadPick[] = manager.picks.map((p) => {
      if (p.position === starterPos) {
        return {
          ...p,
          position: benchPos,
          multiplier: 0,
          isCaptain: false,
          isViceCaptain: false,
        };
      }
      if (p.position === benchPos) {
        return {
          ...p,
          position: starterPos,
          multiplier: wasCaptain && !existingVcStarter ? 2 : 1,
          isCaptain: wasCaptain && !existingVcStarter,
          isViceCaptain: wasVice,
        };
      }
      if (wasCaptain && existingVcStarter && p.position === existingVcStarter.position) {
        return {
          ...p,
          isCaptain: true,
          isViceCaptain: false,
          multiplier: 2,
        };
      }
      return p;
    });

    // If captaincy passed to existing VC, assign VC to the newly brought-in starter so squad always has a VC
    if (wasCaptain && existingVcStarter) {
      updatedPicks = updatedPicks.map((p) =>
        p.position === starterPos ? { ...p, isViceCaptain: true } : p
      );
    }

    // Keep any manual pitch transfer overrides synced to their swapped positions!
    setSlotOverrides((prev) => {
      const ovStarter = prev[starterPos];
      const ovBench = prev[benchPos];
      if (!ovStarter && !ovBench) return prev;
      const next = { ...prev };
      if (ovBench) next[starterPos] = ovBench;
      else delete next[starterPos];
      if (ovStarter) next[benchPos] = ovStarter;
      else delete next[benchPos];
      return next;
    });

    onUpdatePicks(updatedPicks);
    setHasUnsavedChanges(true);
    setSubSourcePos(null);
    setInspectedSlotPos(null);

    const newCapName =
      wasCaptain && existingVcStarter
        ? (effectivePicks.find((it) => it.pick.position === existingVcStarter.position)?.player?.webName ?? 'Vice-Captain')
        : null;

    setStatusNotice(
      newCapName
        ? `Subbed ${benchName} into your Starting XI for ${starterName} (Captain armband passed to ${newCapName}).`
        : `Subbed ${benchName} into your Starting XI for ${starterName}.`
    );
  };

  const handleStartSub = (pos: number) => {
    setInspectedSlotPos(null);
    if (subSourcePos === pos) {
      setSubSourcePos(null);
      return;
    }
    const clicked = effectivePicks.find((it) => it.pick.position === pos);
    if (!clicked?.player) return;

    // 1-click instant swap for Goalkeepers (only 1 possible GK swap partner)
    if (clicked.player.elementType === 1) {
      const otherGk = effectivePicks.find(
        (it) => it.pick.position !== pos && it.player?.elementType === 1
      );
      if (otherGk && canSwapSlots(pos, otherGk.pick.position)) {
        executeSwap(pos, otherGk.pick.position);
        return;
      }
    }

    setSubSourcePos(pos);
  };

  const subSourceItem = useMemo(
    () => (subSourcePos !== null ? effectivePicks.find((it) => it.pick.position === subSourcePos) ?? null : null),
    [subSourcePos, effectivePicks]
  );

  const handleToggleBestXI = () => {
    if (isManualBuilderMode) {
      setStatusNotice(
        `Fill and save your 15 players on the pitch below first, then open Best XI to optimize your lineup.`
      );
      return;
    }
    if (!bestXiOpen) {
      setProjectionMode(false);
      setInspectedSlotPos(null);
      setPickerSlotPos(null);
      setSubSourcePos(null);
      setViewMode('pitch');
      setBestXiOpen(true);
    } else {
      setBestXiOpen(false);
    }
  };

  const handleApplyCurrentBestXI = () => {
    if (!bestXiCurrent) return;
    onUpdatePicks(bestXiCurrent.optimizedPicks);
    setSlotOverrides({});
    setHasUnsavedChanges(true);
    setStatusNotice(
      `Current-squad Best XI applied (${bestXiCurrent.formationLabel}) — Captain: ${
        bestXiCurrent.captainPlayer?.webName ?? 'Top xP'
      } (${formatPointsRange(bestXiCurrent.grossXpts, 'team')} GW ${bootstrap.nextGw} xPts).`
    );
  };

  const handleExportPng = () => {
    exportSquadSummaryPng({
      manager,
      seasonLabel: bootstrap.seasonLabel,
      currentGw: bootstrap.nextGw,
      playersById,
      teamsById,
    });
    setStatusNotice('Exported high-resolution PNG summary card with doubled Captain xPts.');
  };

  const squadWhatsAppUrl = useMemo(
    () =>
      buildSquadWhatsAppUrl({
        manager,
        nextGw: bootstrap.nextGw,
        projectedXI,
        playersById,
        teamsById,
      }),
    [manager, bootstrap.nextGw, projectedXI, playersById, teamsById]
  );

  const rankImproved = manager.overallRank <= manager.lastOverallRank;
  const rankDelta = Math.abs(manager.lastOverallRank - manager.overallRank);
  const hasDraftChanges = Object.keys(slotOverrides).length > 0;

  return (
    <div className="space-y-4 sm:space-y-6">
      {/* FPL Team ID Lookup Hero Panel */}
      <section className="oracle-panel relative overflow-hidden rounded-2xl border border-slate-800/90 p-4 sm:p-6">
        <div className="pointer-events-none absolute -right-24 -top-24 h-64 w-64 rounded-full bg-emerald-500/12 blur-3xl" />
        <div className="pointer-events-none absolute -left-16 -bottom-24 h-56 w-56 rounded-full bg-sky-500/10 blur-3xl" />

        <div className="relative flex flex-col gap-3.5 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex items-start justify-between gap-2.5 sm:block">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] sm:text-xs text-slate-400">
                <span>Season {bootstrap.seasonLabel}</span>
                <span aria-hidden="true">·</span>
                <span className="text-emerald-400 font-semibold">GW {bootstrap.currentGw} Active</span>
                <span className="hidden sm:inline" aria-hidden="true">·</span>
                <span className="hidden sm:inline">
                  {bootstrap.isLiveApi ? 'Official FPL Feed' : 'Interactive Snapshot'}
                </span>
              </div>
              <h1 className="mt-1 font-display text-xl sm:text-3xl font-extrabold tracking-tight text-white truncate">
                {manager.teamName}
              </h1>
              <p className="mt-0.5 text-xs sm:text-sm text-slate-400 truncate">
                {manager.managerName} · ID{' '}
                <span className="font-mono text-slate-200 tabular-nums">{manager.id}</span>
              </p>
            </div>

            {/* Mobile-only compact Switch ID toggle so KPIs & Pitch show right away */}
            <button
              type="button"
              onClick={() => setMobileLookupOpen((v) => !v)}
              className="sm:hidden inline-flex h-10 items-center gap-1.5 rounded-xl border border-slate-700/90 bg-slate-900/90 px-3 text-xs font-bold text-slate-200 active:scale-95 shrink-0 cursor-pointer"
            >
              <Search className="h-3.5 w-3.5 text-emerald-400" />
              {mobileLookupOpen ? 'Close' : 'Switch ID'}
            </button>
          </div>

          <form
            onSubmit={handleLookupSubmit}
            className={`${
              mobileLookupOpen || lookupError ? 'flex' : 'hidden sm:flex'
            } flex-row gap-2 sm:gap-2.5 items-center`}
          >
            <div className="relative flex-1 sm:w-60">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={teamIdInput}
                onChange={(e) => setTeamIdInput(e.target.value)}
                placeholder="FPL ID or /entry/ link"
                aria-label="FPL Manager ID or link"
                className="w-full min-h-[44px] rounded-xl border border-slate-700/90 bg-slate-950/90 py-2.5 pl-9 pr-3 font-mono text-base sm:text-sm text-slate-100 placeholder:text-slate-500 focus:border-emerald-400 focus:outline-none"
              />
            </div>
            <button
              type="submit"
              disabled={loadingManager}
              className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-emerald-400 to-sky-400 hover:brightness-110 px-4 py-2.5 text-xs sm:text-sm font-extrabold text-slate-950 shadow-lg shadow-emerald-500/15 active:scale-95 transition-all disabled:opacity-60 whitespace-nowrap shrink-0 cursor-pointer"
            >
              {loadingManager ? 'Loading...' : 'Analyze'}
            </button>
          </form>
        </div>

        <div
          className={`relative mt-3 sm:mt-4 ${
            mobileLookupOpen || lookupError ? 'flex' : 'hidden sm:flex'
          } flex-wrap items-center justify-between gap-2 border-t border-slate-800/80 pt-3 text-xs text-slate-400`}
        >
          <span>
            Enter your numeric FPL ID or paste your official link from{' '}
            <span className="font-mono text-slate-300">fantasy.premierleague.com → Points → /entry/YOUR_ID/</span>
          </span>
          {lookupError && <span className="text-rose-300 font-medium">{lookupError}</span>}
        </div>
      </section>

      {/* Summary Metric Cards — Bold 2x2 Grid on Mobile, 4-Column on Desktop */}
      <section className="grid grid-cols-2 md:grid-cols-4 gap-2.5 sm:gap-4">
        <div className="oracle-kpi rounded-2xl sm:rounded-xl border border-slate-800/90 p-3.5 sm:p-4">
          <p className="text-[11px] sm:text-xs font-semibold text-slate-400">Overall Rank</p>
          <p className="mt-1 sm:mt-1.5 font-mono text-xl sm:text-[26px] font-extrabold tracking-tight text-white tabular-nums truncate">
            {manager.overallRank > 0 ? `#${manager.overallRank.toLocaleString()}` : 'Unranked'}
          </p>
          <p
            className={`mt-1 sm:mt-1.5 inline-flex items-center gap-1 text-[11px] sm:text-xs font-mono tabular-nums ${
              manager.overallRank === 0
                ? 'text-sky-300'
                : rankImproved
                ? 'text-emerald-400'
                : 'text-rose-400'
            }`}
          >
            {manager.overallRank === 0 ? (
              <span className="truncate">
                Starts GW {manager.startedEvent ?? bootstrap.nextGw}
              </span>
            ) : (
              <>
                {rankImproved ? (
                  <ArrowUpRight className="h-3.5 w-3.5 shrink-0" />
                ) : (
                  <ArrowDownRight className="h-3.5 w-3.5 shrink-0" />
                )}
                <span className="truncate">
                  {rankDelta > 0 ? `${rankDelta.toLocaleString()} places` : 'Steady'}
                </span>
              </>
            )}
          </p>
        </div>

        <div className="oracle-kpi rounded-2xl sm:rounded-xl border border-slate-800/90 p-3.5 sm:p-4">
          <p className="text-[11px] sm:text-xs font-semibold text-slate-400">GW {bootstrap.currentGw} Points</p>
          <p className="mt-1 sm:mt-1.5 font-mono text-xl sm:text-[26px] font-extrabold tracking-tight text-emerald-400 tabular-nums">
            {manager.gameweekPoints}
          </p>
          <p className="mt-1 sm:mt-1.5 text-[11px] sm:text-xs text-slate-400 font-mono tabular-nums truncate">
            Total {manager.overallPoints.toLocaleString()} pts
          </p>
        </div>

        <button
          type="button"
          onClick={handleToggleProjectionMode}
          className={`oracle-kpi rounded-2xl sm:rounded-xl border p-3.5 sm:p-4 text-left transition-all active:scale-[0.98] cursor-pointer ${
            projectionMode
              ? 'border-emerald-400/75 bg-emerald-500/12 ring-1 ring-emerald-400/30'
              : bestXiOpen
              ? 'border-sky-400/75 bg-sky-500/12'
              : 'border-sky-500/35 sm:border-slate-800/90 hover:border-sky-400/50'
          }`}
        >
          <p className="text-[11px] sm:text-xs font-semibold text-slate-300 sm:text-slate-400 flex items-center justify-between gap-1">
            <span className="truncate">GW {bootstrap.nextGw} xPts</span>
            <span className="text-[10px] font-bold text-emerald-300 shrink-0">
              {bestXiOpen
                ? 'Best XI'
                : projectionMode
                ? 'Editing'
                : savedDraft
                ? 'Saved'
                : 'Edit →'}
            </span>
          </p>
          <div className="mt-1 sm:mt-1.5 flex items-baseline gap-1.5 font-mono tabular-nums">
            <span className="text-xl sm:text-[26px] font-extrabold tracking-tight text-sky-400">
              {bestXiOpen && activeBestXi
                ? formatPointsRange(activeBestXi.netXpts, 'team')
                : formatPointsRange(projectedXI, 'team')}
            </span>
            {bestXiOpen && activeBestXi && activeBestXi.hitCost > 0 && (
              <span className="text-[11px] font-bold text-rose-400">
                (−{activeBestXi.hitCost})
              </span>
            )}
            {!bestXiOpen && (projectionMode || hasDraftChanges || savedDraft) && Math.round(draftStats.xPtsDelta) !== 0 && (
              <span
                className={`text-xs font-bold ${
                  draftStats.xPtsDelta >= 0 ? 'text-emerald-400' : 'text-rose-400'
                }`}
              >
                {formatSignedWhole(draftStats.xPtsDelta)}
              </span>
            )}
          </div>
          <p className="mt-1 sm:mt-1.5 text-[11px] sm:text-xs text-slate-400 truncate">
            (C) {captainPlayer?.webName ?? '—'}{' '}
            <span className="font-mono font-semibold text-emerald-300 tabular-nums">
              {captainPlayer ? `${formatPointsRange(captainPlayer.xPts * 2)} xP` : ''}
            </span>
          </p>
        </button>

        <div className="oracle-kpi rounded-2xl sm:rounded-xl border border-slate-800/90 p-3.5 sm:p-4">
          <p className="text-[11px] sm:text-xs font-semibold text-slate-400">Value &amp; Bank</p>
          <p className="mt-1 sm:mt-1.5 font-mono text-xl sm:text-[26px] font-extrabold tracking-tight text-white tabular-nums">
            £{formatWhole(manager.teamValue)}m
          </p>
          <p className="mt-1 sm:mt-1.5 text-[11px] sm:text-xs text-slate-400 font-mono tabular-nums truncate">
            ITB{' '}
            <span className={(projectionMode || hasDraftChanges) && draftStats.bank < 0 ? 'text-rose-400 font-bold' : 'text-emerald-300 font-semibold'}>
              £{(bestXiOpen && activeBestXi ? activeBestXi.finalBank : projectionMode || hasDraftChanges ? draftStats.bank : manager.bank).toFixed(1)}m
            </span>{' '}
            · {manager.freeTransfers} FT
          </p>
        </div>
      </section>

      {/* Primary Action Bar + Utility Strip + 4-Segment View Switcher (Thumb-First on Mobile) */}
      <div className="space-y-2.5 sm:space-y-0 sm:flex sm:flex-wrap sm:items-center sm:justify-between sm:gap-2.5">
        {/* Primary CTAs: Bold 2-Column Row on Mobile, Inline on Desktop */}
        <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center gap-2">
          <div className="grid grid-cols-2 sm:flex sm:items-center gap-2">
            <button
              type="button"
              onClick={handleToggleProjectionMode}
              className={`inline-flex min-h-[44px] sm:min-h-0 items-center justify-center gap-1.5 rounded-xl sm:rounded-lg px-3 sm:px-3.5 py-2 text-xs font-extrabold transition-all whitespace-nowrap shrink-0 active:scale-[0.98] cursor-pointer ${
                projectionMode
                  ? 'bg-emerald-400 text-slate-950 shadow-lg shadow-emerald-500/25'
                  : 'bg-gradient-to-r from-emerald-400 to-sky-400 text-slate-950 hover:brightness-110 shadow-lg shadow-emerald-500/20'
              }`}
            >
              <ArrowLeftRight className="h-4 w-4 sm:h-3.5 sm:w-3.5 shrink-0" />
              <span className="sm:hidden truncate">
                {projectionMode
                  ? 'Done Editing'
                  : savedDraft
                  ? `Edit GW ${bootstrap.nextGw}`
                  : `GW ${bootstrap.nextGw} Points`}
              </span>
              <span className="hidden sm:inline">
                {projectionMode
                  ? `Done Checking GW ${bootstrap.nextGw} Points`
                  : savedDraft
                  ? `Edit Saved GW ${bootstrap.nextGw} Team`
                  : `Check GW ${bootstrap.nextGw} Projected Points`}
              </span>
            </button>

            <button
              type="button"
              onClick={handleToggleBestXI}
              className={`inline-flex min-h-[44px] sm:min-h-0 items-center justify-center gap-1.5 rounded-xl sm:rounded-lg border px-3 py-2 text-xs font-bold transition-all whitespace-nowrap shrink-0 active:scale-[0.98] cursor-pointer ${
                bestXiOpen
                  ? 'border-emerald-400 bg-emerald-400/20 text-emerald-200 shadow-md shadow-emerald-500/15'
                  : 'border-slate-700 bg-slate-900/90 sm:bg-slate-800/80 hover:bg-slate-700 text-white sm:text-slate-200'
              }`}
            >
              <Sparkles className="h-4 w-4 sm:h-3.5 sm:w-3.5 text-emerald-400 shrink-0" />
              {bestXiOpen ? 'Close Best XI' : 'Best XI'}
            </button>
          </div>

          {/* Secondary Utility Strip: Clean Horizontal Swipe on Mobile, Inline on Desktop */}
          <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-0.5 sm:pb-0 sm:overflow-visible">
            <button
              type="button"
              onClick={onSyncLive}
              className="inline-flex min-h-[40px] sm:min-h-0 items-center gap-1.5 rounded-xl sm:rounded-lg bg-slate-900/90 sm:bg-slate-800/80 hover:bg-slate-700 border border-slate-800 sm:border-slate-700 px-3 py-2 text-xs font-semibold sm:font-medium text-slate-200 transition-colors whitespace-nowrap shrink-0 active:scale-95 cursor-pointer"
            >
              <RefreshCw className="h-3.5 w-3.5 text-sky-400 sm:text-current" />
              Sync Live
            </button>
            <button
              type="button"
              onClick={handleExportPng}
              className="inline-flex min-h-[40px] sm:min-h-0 items-center gap-1.5 rounded-xl sm:rounded-lg bg-slate-900/90 sm:bg-slate-800/80 hover:bg-slate-700 border border-slate-800 sm:border-slate-700 px-3 py-2 text-xs font-semibold sm:font-medium text-slate-200 transition-colors whitespace-nowrap shrink-0 active:scale-95 cursor-pointer"
            >
              <Download className="h-3.5 w-3.5" />
              Team PNG
            </button>
            <a
              href={squadWhatsAppUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex min-h-[40px] sm:min-h-0 items-center gap-1.5 rounded-xl sm:rounded-lg bg-emerald-500/12 hover:bg-emerald-500/20 border border-emerald-500/35 px-3 py-2 text-xs font-semibold sm:font-medium text-emerald-300 transition-colors whitespace-nowrap shrink-0 active:scale-95"
            >
              <Share2 className="h-3.5 w-3.5" />
              WhatsApp
            </a>
          </div>
        </div>

        {/* View Mode Switcher: Full-width 3-Segment Control on Mobile */}
        <div className="grid grid-cols-3 sm:inline-flex items-center gap-1 sm:gap-0 rounded-xl sm:rounded-lg border border-slate-800 bg-slate-900/95 p-1">
          <button
            type="button"
            onClick={() => setViewMode('pitch')}
            className={`inline-flex min-h-[40px] sm:min-h-0 items-center justify-center gap-1.5 rounded-lg sm:rounded-md px-2 sm:px-2.5 py-1.5 sm:py-1 text-xs font-bold sm:font-medium transition-colors whitespace-nowrap cursor-pointer ${
              viewMode === 'pitch'
                ? 'bg-emerald-500/20 sm:bg-slate-700 text-emerald-300 sm:text-white border border-emerald-500/35 sm:border-transparent'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <LayoutGrid className="h-3.5 w-3.5 shrink-0" />
            Pitch
          </button>
          <button
            type="button"
            onClick={() => setViewMode('deadline')}
            className={`inline-flex min-h-[40px] sm:min-h-0 items-center justify-center gap-1 rounded-lg sm:rounded-md px-2 sm:px-2.5 py-1.5 sm:py-1 text-xs font-bold sm:font-medium transition-colors whitespace-nowrap cursor-pointer ${
              viewMode === 'deadline'
                ? 'bg-emerald-500/20 sm:bg-slate-700 text-emerald-300 sm:text-white border border-emerald-500/35 sm:border-transparent'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <ClipboardCheck className="h-3.5 w-3.5 shrink-0" />
            <span className="sm:hidden">Check</span>
            <span className="hidden sm:inline">Deadline Check</span>
            {preDeadlineAudit.totalIssues > 0 && (
              <span className="font-mono text-[10px] sm:text-[11px] font-bold text-amber-300">
                ({preDeadlineAudit.totalIssues})
              </span>
            )}
          </button>
          <button
            type="button"
            onClick={() => setViewMode('history')}
            className={`inline-flex min-h-[40px] sm:min-h-0 items-center justify-center gap-1 rounded-lg sm:rounded-md px-2 sm:px-2.5 py-1.5 sm:py-1 text-xs font-bold sm:font-medium transition-colors whitespace-nowrap cursor-pointer ${
              viewMode === 'history'
                ? 'bg-emerald-500/20 sm:bg-slate-700 text-emerald-300 sm:text-white border border-emerald-500/35 sm:border-transparent'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <LineChart className="h-3.5 w-3.5 shrink-0" />
            <span className="sm:hidden">Rank</span>
            <span className="hidden sm:inline">Rank History</span>
          </button>
        </div>
      </div>

      {/* Interactive 3-Option Best XI Optimizer Panel (No Transfers / Free Transfers / Take a Hit) */}
      {bestXiOpen && activeBestXi && bestXiCurrent && bestXiWithFt && bestXiWithHit && viewMode === 'pitch' && (
        <section className="rounded-xl border border-sky-400/45 bg-gradient-to-br from-slate-900 via-[#0E182B] to-emerald-950/35 p-4 sm:p-5 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <p className="font-display text-sm sm:text-base font-bold text-white flex items-center gap-2">
                <Sparkles className="h-4 w-4 text-emerald-400 shrink-0" />
                GW {bootstrap.nextGw} Best XI Optimizer
              </p>
              <p className="mt-0.5 text-xs text-slate-300">
                Choose whether to build your Best XI with your current squad, using your available Free Transfers, or taking a point hit.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              {bestXiMode === 'current' && (
                <button
                  type="button"
                  onClick={handleApplyCurrentBestXI}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-400 hover:bg-emerald-300 px-3 py-1.5 text-xs font-bold text-slate-950 transition-colors cursor-pointer"
                >
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  Apply Current Best XI
                </button>
              )}
              <button
                type="button"
                onClick={() => setBestXiOpen(false)}
                className="rounded-lg border border-slate-700 bg-slate-950 hover:bg-slate-800 px-3 py-1.5 text-xs font-medium text-slate-300 cursor-pointer"
              >
                Exit Best XI
              </button>
            </div>
          </div>

          {/* 3 Option Cards */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            {/* Option 1: Current Team (No Transfers) */}
            <div
              role="button"
              tabIndex={0}
              onClick={() => setBestXiMode('current')}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  setBestXiMode('current');
                }
              }}
              className={`rounded-xl border p-3.5 text-left transition-all cursor-pointer flex flex-col justify-between gap-2.5 ${
                bestXiMode === 'current'
                  ? 'border-emerald-400 bg-emerald-500/12 ring-1 ring-emerald-400/50'
                  : 'border-slate-800 bg-slate-950/70 hover:border-slate-600'
              }`}
            >
              <div>
                <div className="flex items-center justify-between gap-2">
                  <span className="font-display text-xs sm:text-sm font-bold text-white">
                    Current Team (No Transfers)
                  </span>
                  <span className="rounded bg-slate-800 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-slate-300">
                    0 FT
                  </span>
                </div>
                <p className="mt-1 text-[11px] text-slate-400">
                  Best starting XI, captain &amp; bench from your exact current 15 players.
                </p>
              </div>
              <div className="flex items-baseline justify-between border-t border-slate-800/80 pt-2 font-mono tabular-nums">
                <span className="text-lg font-bold text-sky-400">
                  {formatPointsRange(bestXiCurrent.grossXpts, 'team')} xPts
                </span>
                <span className="text-[11px] text-slate-400">
                  {bestXiCurrent.formationLabel} · (C) {bestXiCurrent.captainPlayer?.webName ?? '—'}
                </span>
              </div>
            </div>

            {/* Option 2: With Your Free Transfers */}
            <div
              role="button"
              tabIndex={0}
              onClick={() => setBestXiMode('free_transfers')}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  setBestXiMode('free_transfers');
                }
              }}
              className={`rounded-xl border p-3.5 text-left transition-all cursor-pointer flex flex-col justify-between gap-2.5 ${
                bestXiMode === 'free_transfers'
                  ? 'border-sky-400 bg-sky-500/12 ring-1 ring-sky-400/50'
                  : 'border-slate-800 bg-slate-950/70 hover:border-slate-600'
              }`}
            >
              <div>
                <div className="flex items-center justify-between gap-2">
                  <span className="font-display text-xs sm:text-sm font-bold text-white">
                    With Free Transfers
                  </span>
                  <div
                    className="inline-flex items-center rounded-md border border-slate-700 bg-slate-900 p-0.5"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <button
                      type="button"
                      onClick={() => {
                        setBestXiFt((v) => Math.max(1, v - 1));
                        setBestXiMode('free_transfers');
                      }}
                      disabled={bestXiFt <= 1}
                      aria-label="Decrease free transfers"
                      className="rounded p-0.5 text-slate-300 hover:bg-slate-800 disabled:opacity-35 cursor-pointer"
                    >
                      <Minus className="h-3 w-3" />
                    </button>
                    <span className="px-2 font-mono text-[11px] font-bold text-emerald-300 tabular-nums">
                      {bestXiFt} FT
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setBestXiFt((v) => Math.min(5, v + 1));
                        setBestXiMode('free_transfers');
                      }}
                      disabled={bestXiFt >= 5}
                      aria-label="Increase free transfers"
                      className="rounded p-0.5 text-slate-300 hover:bg-slate-800 disabled:opacity-35 cursor-pointer"
                    >
                      <Plus className="h-3 w-3" />
                    </button>
                  </div>
                </div>
                <p className="mt-1 text-[11px] text-slate-400">
                  Completes your {bestXiFt} free transfer{bestXiFt === 1 ? '' : 's'} within £{manager.bank.toFixed(1)}m ITB (0 pts hit).
                </p>
              </div>
              <div className="flex items-baseline justify-between border-t border-slate-800/80 pt-2 font-mono tabular-nums">
                <span className="text-lg font-bold text-emerald-400">
                  {formatPointsRange(bestXiWithFt.grossXpts, 'team')} xPts
                </span>
                <span
                  className={`text-[11px] font-bold ${
                    bestXiWithFt.netGainVsCurrent >= 0 ? 'text-emerald-300' : 'text-rose-400'
                  }`}
                >
                  {formatSignedWhole(bestXiWithFt.netGainVsCurrent)} vs current
                </span>
              </div>
            </div>

            {/* Option 3: Best XI Taking a Hit (-4, -8, -12, -16) */}
            <div
              role="button"
              tabIndex={0}
              onClick={() => setBestXiMode('hit')}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  setBestXiMode('hit');
                }
              }}
              className={`rounded-xl border p-3.5 text-left transition-all cursor-pointer flex flex-col justify-between gap-2.5 ${
                bestXiMode === 'hit'
                  ? 'border-amber-400 bg-amber-500/12 ring-1 ring-amber-400/50'
                  : 'border-slate-800 bg-slate-950/70 hover:border-slate-600'
              }`}
            >
              <div>
                <div className="flex items-center justify-between gap-2">
                  <span className="font-display text-xs sm:text-sm font-bold text-white flex items-center gap-1">
                    <Flame className="h-3.5 w-3.5 text-amber-400 shrink-0" />
                    Take a Hit
                  </span>
                  <div
                    className="inline-flex items-center gap-1"
                    onClick={(e) => e.stopPropagation()}
                  >
                    {[1, 2, 3, 4].map((hc) => (
                      <button
                        key={hc}
                        type="button"
                        onClick={() => {
                          setBestXiHitCount(hc);
                          setBestXiMode('hit');
                        }}
                        className={`rounded px-1.5 py-0.5 font-mono text-[10px] font-bold transition-colors cursor-pointer ${
                          bestXiHitCount === hc && bestXiMode === 'hit'
                            ? 'bg-amber-400 text-slate-950'
                            : bestXiHitCount === hc
                            ? 'bg-slate-700 text-amber-300'
                            : 'bg-slate-900 text-slate-400 hover:text-white'
                        }`}
                      >
                        −{hc * 4}
                      </button>
                    ))}
                  </div>
                </div>
                <p className="mt-1 text-[11px] text-slate-400">
                  {bestXiFt} FT + {bestXiHitCount} hit{bestXiHitCount === 1 ? '' : 's'} ({bestXiFt + bestXiHitCount} transfers total, −{bestXiHitCount * 4} pts).
                </p>
              </div>
              <div className="flex items-baseline justify-between border-t border-slate-800/80 pt-2 font-mono tabular-nums">
                <div>
                  <span className="text-lg font-bold text-amber-300">
                    {formatPointsRange(bestXiWithHit.netXpts, 'team')}
                  </span>
                  <span className="ml-1 text-[10px] text-slate-400">
                    net ({formatPointsRange(bestXiWithHit.grossXpts, 'team')} − {bestXiWithHit.hitCost})
                  </span>
                </div>
                <span
                  className={`text-[11px] font-bold ${
                    bestXiWithHit.netGainVsCurrent >= 0 ? 'text-emerald-300' : 'text-rose-400'
                  }`}
                >
                  {formatSignedWhole(bestXiWithHit.netGainVsCurrent)} net
                </span>
              </div>
            </div>
          </div>

          {/* Active Best XI Metrics Strip */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 border-t border-slate-800/80 pt-3 text-xs font-mono tabular-nums">
            <div className="rounded-lg bg-slate-950/75 border border-slate-800 px-3 py-2">
              <span className="block text-[10px] text-slate-400">FORMATION &amp; CAPTAIN</span>
              <span className="text-sm font-bold text-white">
                {activeBestXi.formationLabel} · (C) {activeBestXi.captainPlayer?.webName ?? '—'}
              </span>
            </div>
            <div className="rounded-lg bg-slate-950/75 border border-slate-800 px-3 py-2">
              <span className="block text-[10px] text-slate-400">GROSS BEST XI xPTS</span>
              <span className="text-sm font-bold text-sky-400">
                {formatPointsRange(activeBestXi.grossXpts, 'team')} xPts
              </span>
            </div>
            <div className="rounded-lg bg-slate-950/75 border border-slate-800 px-3 py-2">
              <span className="block text-[10px] text-slate-400">TRANSFERS / HIT</span>
              <span className="text-sm font-bold text-white">
                {activeBestXi.moves.length}{' '}
                <span className={activeBestXi.hitCost > 0 ? 'text-rose-400' : 'text-emerald-400'}>
                  {activeBestXi.hitCost > 0 ? `(−${activeBestXi.hitCost} pts)` : '(Free)'}
                </span>
              </span>
            </div>
            <div className="rounded-lg bg-slate-950/75 border border-slate-800 px-3 py-2">
              <span className="block text-[10px] text-slate-400">NET POINTS / BANK</span>
              <span
                className={`text-sm font-bold ${
                  activeBestXi.netGainVsCurrent > 0
                    ? 'text-emerald-400'
                    : activeBestXi.netGainVsCurrent < 0
                    ? 'text-rose-400'
                    : 'text-white'
                }`}
              >
                {formatPointsRange(activeBestXi.netXpts, 'team')} xP
              </span>
              <span className="ml-1.5 text-[10px] text-slate-400">
                · £{activeBestXi.finalBank.toFixed(1)}m ITB
              </span>
            </div>
          </div>

          {/* Completed Transfers List (shown for Free Transfers & Hit modes) */}
          {activeBestXi.moves.length > 0 && (
            <div className="space-y-2 border-t border-slate-800/80 pt-3">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                Completed Transfers in This Best XI ({activeBestXi.moves.length}) — Highlighted in Blue on the Pitch Below
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {activeBestXi.moves.map((move) => {
                  const outTeam = teamsById.get(move.outPlayer.teamId)?.shortName ?? 'PL';
                  const inTeam = teamsById.get(move.inPlayer.teamId)?.shortName ?? 'PL';
                  return (
                    <div
                      key={`bestxi-move-${move.step}-${move.outPlayer.id}-${move.inPlayer.id}`}
                      className="flex items-center justify-between gap-2 rounded-lg border border-sky-500/30 bg-slate-950/85 px-3 py-2 text-xs"
                    >
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span className="font-mono text-[10px] font-bold text-slate-500">
                          #{move.step}
                        </span>
                        <span className="font-semibold text-rose-300 truncate">
                          {move.outPlayer.webName}
                        </span>
                        <span className="font-mono text-[10px] text-slate-500 shrink-0">
                          ({outTeam} £{move.outPlayer.price.toFixed(1)}m)
                        </span>
                        <ArrowRight className="h-3 w-3 text-slate-500 shrink-0" />
                        <span className="font-bold text-emerald-300 truncate">
                          {move.inPlayer.webName}
                        </span>
                        <span className="font-mono text-[10px] text-slate-400 shrink-0">
                          ({inTeam} £{move.inPlayer.price.toFixed(1)}m)
                        </span>
                      </div>
                      <div className="font-mono text-[11px] font-bold shrink-0 tabular-nums text-right">
                        <span className={move.xiXptsDelta >= 0 ? 'text-emerald-400' : 'text-amber-300'}>
                          {formatSignedWhole(move.xiXptsDelta)} XI xP
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </section>
      )}

      {/* Saved GW Projected Team Banner (when returning or viewing outside edit mode) */}
      {!projectionMode && !bestXiOpen && viewMode === 'pitch' && (savedDraft || hasDraftChanges || hasUnsavedChanges) && (
        <section className="rounded-xl border border-sky-400/40 bg-gradient-to-r from-sky-500/10 via-slate-900/95 to-emerald-500/10 px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start sm:items-center gap-2.5 min-w-0">
            <BookmarkCheck className="h-4.5 w-4.5 text-emerald-400 shrink-0 mt-0.5 sm:mt-0" />
            <div className="min-w-0">
              <p className="text-xs sm:text-sm font-bold text-white flex flex-wrap items-center gap-2">
                <span>
                  {savedDraft
                    ? `Saved GW ${bootstrap.nextGw} Projected Team`
                    : `Unsaved GW ${bootstrap.nextGw} Lineup Changes`}
                </span>
                <span className="font-mono text-[11px] font-semibold text-sky-300">
                  {formatPointsRange(projectedXI, 'team')} xPts
                </span>
                {draftStats.completedTransfers > 0 && (
                  <span className="font-mono text-[11px] text-emerald-300">
                    · {draftStats.completedTransfers} transfer{draftStats.completedTransfers === 1 ? '' : 's'}
                  </span>
                )}
              </p>
              <p className="text-[11px] text-slate-400">
                {savedDraft
                  ? `Saved ${formatSavedTimestamp(savedDraft.updatedAt)}${
                      hasUnsavedChanges ? ' · You have new unsaved tweaks' : ' · Ready whenever you want to add more transfers or sub bench players'
                    }`
                  : 'Save this team to keep your transfers, bench swaps & captain choices when you return.'}
              </p>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-2 shrink-0">
            {(!savedDraft || hasUnsavedChanges) && (
              <button
                type="button"
                disabled={savingDraft || draftStats.emptySlots > 0}
                onClick={handleSaveProjectedTeam}
                className="inline-flex min-h-[42px] sm:min-h-0 items-center justify-center gap-1.5 rounded-xl sm:rounded-lg bg-emerald-400 hover:bg-emerald-300 px-3 py-1.5 text-xs font-extrabold text-slate-950 transition-colors disabled:opacity-50 active:scale-95 cursor-pointer"
              >
                <Save className="h-3.5 w-3.5" />
                {savingDraft ? 'Saving...' : savedDraft ? 'Save Changes' : 'Save Team'}
              </button>
            )}
            <button
              type="button"
              onClick={handleToggleProjectionMode}
              className="inline-flex min-h-[42px] sm:min-h-0 items-center justify-center gap-1.5 rounded-xl sm:rounded-lg border border-sky-400/50 bg-sky-500/15 hover:bg-sky-500/25 px-3 py-1.5 text-xs font-bold text-sky-200 transition-colors active:scale-95 cursor-pointer"
            >
              <ArrowLeftRight className="h-3.5 w-3.5" />
              Edit Team
            </button>
            <button
              type="button"
              disabled={clearingDraft}
              onClick={handleResetToLiveSquad}
              className="col-span-2 sm:col-span-1 inline-flex min-h-[40px] sm:min-h-0 items-center justify-center gap-1.5 rounded-xl sm:rounded-lg border border-slate-700 bg-slate-950 hover:bg-slate-800 px-3 py-1.5 text-xs font-semibold text-slate-300 disabled:opacity-50 active:scale-95 cursor-pointer"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              {clearingDraft ? 'Resetting...' : 'Reset to Live'}
            </button>
          </div>
        </section>
      )}

      {/* Interactive Next-GW Projected Points Transfer Mode Banner */}
      {projectionMode && viewMode === 'pitch' && (
        <section className="rounded-xl border border-emerald-400/45 bg-gradient-to-r from-emerald-500/12 via-slate-900/95 to-sky-500/10 p-3.5 sm:p-4 space-y-3">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
            <div>
              <p className="font-display text-sm font-bold text-white flex flex-wrap items-center gap-2">
                <ArrowLeftRight className="h-4 w-4 text-emerald-400 shrink-0" />
                <span>GW {bootstrap.nextGw} Projected Points Mode — Make Your Own Transfers</span>
                {savedDraft && !hasUnsavedChanges && (
                  <span className="inline-flex items-center gap-1 rounded bg-emerald-500/20 border border-emerald-400/40 px-2 py-0.5 font-mono text-[10px] font-semibold text-emerald-300">
                    <BookmarkCheck className="h-3 w-3" />
                    Saved {formatSavedTimestamp(savedDraft.updatedAt)}
                  </span>
                )}
              </p>
              <p className="mt-0.5 text-xs text-slate-300">
                Hover over any player on the pitch or bench (or tap on mobile) to check availability, sub bench players, or remove and replace them — then click Save Team to keep your plan for later.
              </p>
            </div>

            <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                disabled={savingDraft || draftStats.emptySlots > 0}
                onClick={handleSaveProjectedTeam}
                title={
                  draftStats.emptySlots > 0
                    ? `Fill ${draftStats.emptySlots} empty slot(s) before saving`
                    : `Save your GW ${bootstrap.nextGw} projected team`
                }
                className={`col-span-2 sm:col-span-1 inline-flex min-h-[44px] sm:min-h-0 items-center justify-center gap-1.5 rounded-xl sm:rounded-lg px-3.5 py-2 sm:py-1.5 text-xs font-extrabold transition-all active:scale-[0.98] disabled:opacity-50 cursor-pointer ${
                  savedDraft && !hasUnsavedChanges
                    ? 'border border-emerald-400/50 bg-emerald-500/20 text-emerald-200 hover:bg-emerald-500/30'
                    : 'bg-emerald-400 hover:bg-emerald-300 text-slate-950 shadow-md shadow-emerald-500/20'
                }`}
              >
                {savedDraft && !hasUnsavedChanges ? (
                  <BookmarkCheck className="h-3.5 w-3.5" />
                ) : (
                  <Save className="h-3.5 w-3.5" />
                )}
                {savingDraft
                  ? 'Saving...'
                  : savedDraft && !hasUnsavedChanges
                  ? 'Team Saved'
                  : savedDraft
                  ? 'Save Changes'
                  : 'Save Team'}
              </button>

              {(hasDraftChanges || savedDraft || hasUnsavedChanges) && (
                <button
                  type="button"
                  disabled={clearingDraft}
                  onClick={handleResetToLiveSquad}
                  className="inline-flex min-h-[42px] sm:min-h-0 items-center justify-center gap-1.5 rounded-xl sm:rounded-lg border border-slate-700 bg-slate-900 hover:bg-slate-800 px-3 py-1.5 text-xs font-semibold text-slate-200 disabled:opacity-50 active:scale-95 cursor-pointer"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  {clearingDraft ? 'Resetting...' : 'Reset to Live'}
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  setProjectionMode(false);
                  setInspectedSlotPos(null);
                  setPickerSlotPos(null);
                }}
                className="inline-flex min-h-[42px] sm:min-h-0 items-center justify-center rounded-xl sm:rounded-lg border border-slate-700 bg-slate-950 hover:bg-slate-800 px-3 py-1.5 text-xs font-semibold text-slate-300 active:scale-95 cursor-pointer"
              >
                Exit Mode
              </button>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 border-t border-slate-800/80 pt-3 text-xs font-mono tabular-nums">
            <div className="rounded-lg bg-slate-950/75 border border-slate-800 px-3 py-2">
              <span className="block text-[10px] text-slate-400">GW {bootstrap.nextGw} PROJECTED XI</span>
              <span className="text-sm font-bold text-sky-400">
                {formatPointsRange(projectedXI, 'team')} xPts
              </span>
              {hasDraftChanges && (
                <span
                  className={`ml-1.5 text-[11px] font-bold ${
                    draftStats.xPtsDelta >= 0 ? 'text-emerald-400' : 'text-rose-400'
                  }`}
                >
                  ({formatSignedWhole(draftStats.xPtsDelta)})
                </span>
              )}
            </div>

            <div className="rounded-lg bg-slate-950/75 border border-slate-800 px-3 py-2">
              <span className="block text-[10px] text-slate-400">BANK REMAINING</span>
              <span
                className={`text-sm font-bold ${
                  draftStats.bank < 0 ? 'text-rose-400' : 'text-white'
                }`}
              >
                £{draftStats.bank.toFixed(1)}m
              </span>
              {draftStats.emptySlots > 0 && (
                <span className="ml-1.5 text-[10px] text-amber-300">
                  ({draftStats.emptySlots} open)
                </span>
              )}
            </div>

            <div className="rounded-lg bg-slate-950/75 border border-slate-800 px-3 py-2">
              <span className="block text-[10px] text-slate-400">TRANSFERS / HIT</span>
              <span className="text-sm font-bold text-white">
                {draftStats.completedTransfers}{' '}
                <span className={draftStats.hitCost > 0 ? 'text-rose-400' : 'text-emerald-400'}>
                  {draftStats.hitCost > 0 ? `(-${draftStats.hitCost} pts)` : '(Free)'}
                </span>
              </span>
            </div>

            <div className="rounded-lg bg-slate-950/75 border border-slate-800 px-3 py-2">
              <span className="block text-[10px] text-slate-400">NET AFTER HIT</span>
              <span
                className={`text-sm font-bold ${
                  draftStats.netAfterHit >= 0 ? 'text-emerald-400' : 'text-rose-400'
                }`}
              >
                {formatSignedWhole(draftStats.netAfterHit)} pts
              </span>
            </div>
          </div>
        </section>
      )}

      {/* New Team / Official Picks Not Locked Yet Banner + 15-Slot Pitch Builder Bar */}
      {isManualBuilderMode && viewMode === 'pitch' && (
        <section
          className={`rounded-2xl sm:rounded-xl border p-4 sm:p-5 space-y-3.5 ${
            manager.picksStatus === 'unavailable'
              ? 'border-amber-400/50 bg-gradient-to-br from-amber-500/12 via-slate-900 to-slate-950'
              : 'border-sky-400/45 bg-gradient-to-br from-sky-500/12 via-slate-900 to-emerald-500/10'
          }`}
        >
          <div className="flex flex-col md:flex-row md:items-start justify-between gap-3">
            <div className="space-y-1.5 min-w-0">
              <p className="font-display text-sm sm:text-base font-extrabold text-white flex items-center gap-2">
                <AlertTriangle
                  className={`h-4.5 w-4.5 shrink-0 ${
                    manager.picksStatus === 'unavailable' ? 'text-amber-400' : 'text-sky-400'
                  }`}
                />
                <span>
                  {manager.picksStatus === 'unavailable'
                    ? `Could Not Load Official GW ${bootstrap.currentGw} Picks Yet`
                    : `${manager.teamName} Starts in GW ${manager.startedEvent ?? bootstrap.nextGw} — Squad Locked Until Deadline`}
                </span>
              </p>
              <p className="text-xs sm:text-sm text-slate-300 leading-relaxed">
                {manager.picksNotice ||
                  `Official Fantasy Premier League keeps brand-new squads private until the GW ${
                    manager.startedEvent ?? bootstrap.nextGw
                  } deadline passes. Tap any empty slot on the pitch below to enter your exact 15 players right now, then tap Save Team — or tap Sync Live once GW ${
                    manager.startedEvent ?? bootstrap.nextGw
                  } locks.`}
              </p>
            </div>

            <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                disabled={savingDraft || draftStats.emptySlots > 0}
                onClick={handleSaveProjectedTeam}
                className="inline-flex min-h-[44px] sm:min-h-0 items-center justify-center gap-1.5 rounded-xl sm:rounded-lg bg-emerald-400 hover:bg-emerald-300 px-3.5 py-2 text-xs font-extrabold text-slate-950 transition-all disabled:opacity-45 active:scale-95 whitespace-nowrap cursor-pointer"
              >
                <Save className="h-3.5 w-3.5" />
                {savingDraft
                  ? 'Saving...'
                  : draftStats.emptySlots === 0
                  ? 'Save My 15-Man Team'
                  : `Save Team (${draftStats.filledBuilderCount}/15)`}
              </button>
              <button
                type="button"
                onClick={onSyncLive}
                disabled={loadingManager}
                className="inline-flex min-h-[44px] sm:min-h-0 items-center justify-center gap-1.5 rounded-xl sm:rounded-lg border border-slate-700 bg-slate-950 hover:bg-slate-800 px-3.5 py-2 text-xs font-bold text-slate-200 transition-all active:scale-95 whitespace-nowrap cursor-pointer"
              >
                <RefreshCw className={`h-3.5 w-3.5 text-sky-400 ${loadingManager ? 'animate-spin' : ''}`} />
                {loadingManager ? 'Syncing...' : 'Retry Live Sync'}
              </button>
            </div>
          </div>

          <div className="grid grid-cols-3 gap-2 border-t border-slate-800/80 pt-3 font-mono text-xs tabular-nums">
            <div className="rounded-lg bg-slate-950/80 border border-slate-800 px-3 py-2">
              <span className="block text-[10px] text-slate-400">PLAYERS ENTERED</span>
              <span className="text-sm font-bold text-emerald-400">
                {draftStats.filledBuilderCount} / 15
              </span>
            </div>
            <div className="rounded-lg bg-slate-950/80 border border-slate-800 px-3 py-2">
              <span className="block text-[10px] text-slate-400">BUDGET LEFT</span>
              <span
                className={`text-sm font-bold ${
                  draftStats.bank < 0 ? 'text-rose-400' : 'text-white'
                }`}
              >
                £{draftStats.bank.toFixed(1)}m
              </span>
            </div>
            <div className="rounded-lg bg-slate-950/80 border border-slate-800 px-3 py-2">
              <span className="block text-[10px] text-slate-400">GW {bootstrap.nextGw} xPTS</span>
              <span className="text-sm font-bold text-sky-400">
                {draftStats.filledBuilderCount > 0 ? formatPointsRange(projectedXI, 'team') : '—'}
              </span>
            </div>
          </div>
        </section>
      )}

      {statusNotice && (
        <div className="flex items-center justify-between rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-4 py-2.5 text-xs text-emerald-200">
          <span>{statusNotice}</span>
          <button
            type="button"
            onClick={() => setStatusNotice(null)}
            className="text-emerald-300 hover:text-white ml-4 cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Active Bench <-> Pitch Substitution Banner */}
      {!bestXiOpen && subSourcePos !== null && subSourceItem?.player && viewMode === 'pitch' && (
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 rounded-xl border border-emerald-400/70 bg-gradient-to-r from-emerald-500/20 via-slate-900 to-sky-500/15 px-4 py-3 shadow-lg shadow-emerald-950/50">
          <div className="flex items-center gap-2.5 text-xs sm:text-sm">
            <ArrowLeftRight className="h-4.5 w-4.5 text-emerald-400 shrink-0 animate-pulse" />
            <div>
              <span className="font-bold text-white">
                {subSourcePos > 11 ? 'Subbing IN: ' : 'Subbing OFF: '}
                <span className="text-emerald-300">{subSourceItem.player.webName}</span>
              </span>
              <span className="ml-1.5 font-mono text-[11px] text-slate-300">
                ({subSourceItem.player.position} · {formatPointsRange(subSourceItem.player.xPts)} xP)
              </span>
              <p className="text-[11px] text-slate-300 mt-0.5">
                {subSourcePos > 11
                  ? 'Tap any glowing green starter on the pitch below to swap onto the bench (valid FPL formations only).'
                  : 'Tap any glowing green bench player below to bring into your Starting XI (valid FPL formations only).'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setSubSourcePos(null)}
            className="inline-flex items-center justify-center gap-1 rounded-lg border border-slate-700 bg-slate-950 hover:bg-slate-800 px-3 py-1.5 text-xs font-semibold text-slate-200 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <X className="h-3.5 w-3.5" />
            Cancel Sub
          </button>
        </div>
      )}

      {/* PRE-DEADLINE TEAM CHECK / SEASON HISTORY / PITCH */}
      {viewMode === 'deadline' ? (
        <PreDeadlineCheckView
          nextGw={bootstrap.nextGw}
          audit={preDeadlineAudit}
          allPlayers={bootstrap.players}
          teamsById={teamsById}
          isPro={isPro}
          onApplyOptimalBench={handleApplyOptimalBench}
          onFixOnPitch={() => {
            setViewMode('pitch');
            setProjectionMode(true);
          }}
          onRequestPro={onRequestPro}
        />
      ) : viewMode === 'history' ? (
        <HistoryChartView
          manager={manager}
          seasonLabel={bootstrap.seasonLabel}
          playersById={playersById}
          teamsById={teamsById}
          isPro={isPro}
          onRequestPro={onRequestPro}
        />
      ) : (
        /* ENHANCED STADIUM TACTICAL PITCH VIEW */
        <div className="space-y-3 sm:space-y-4">
          <div className="oracle-pitch relative overflow-visible rounded-2xl border border-emerald-500/25 px-2 py-3 sm:p-6">
            {/* Authentic Tactical Pitch Markings (clipped cleanly inside inner layer so hover popovers never clip) */}
            <div className="pointer-events-none absolute inset-0 overflow-hidden rounded-2xl">
              <div className="absolute inset-2 sm:inset-4 rounded-xl border border-emerald-400/20" />
              <div className="absolute left-1/2 top-2 sm:top-4 h-10 w-32 sm:h-16 sm:w-48 -translate-x-1/2 rounded-b-lg border-x border-b border-emerald-400/20" />
              <div className="absolute left-1/2 bottom-2 sm:bottom-4 h-10 w-32 sm:h-16 sm:w-48 -translate-x-1/2 rounded-t-lg border-x border-t border-emerald-400/20" />
              <div className="absolute inset-x-2 sm:inset-x-4 top-1/2 h-px bg-emerald-400/20" />
              <div className="absolute left-1/2 top-1/2 h-20 w-20 sm:h-28 sm:w-28 -translate-x-1/2 -translate-y-1/2 rounded-full border border-emerald-400/20" />
            </div>

            <div className="relative space-y-2 sm:space-y-5">
              {(['GKP', 'DEF', 'MID', 'FWD'] as const).map((pos) => (
                <div
                  key={pos}
                  className="flex flex-nowrap sm:flex-wrap items-stretch justify-center gap-1 sm:gap-3.5"
                >
                  {groupedStarters[pos].map((item) => {
                    const { pick, player, isEmptySlot, isNewTransfer, removedPlayer } = item;

                    // Empty Pitch Slot (after user clicked Remove Player OR inside New Team 15-Slot Builder)
                    if (isEmptySlot || !player) {
                      return (
                        <div
                          key={`empty-${pick.position}`}
                          className="flex flex-1 min-w-0 max-w-[78px] sm:flex-none sm:max-w-none sm:w-[156px] flex-col items-center justify-between rounded-lg sm:rounded-xl border-2 border-dashed border-emerald-400/60 bg-slate-950/80 p-1.5 sm:p-3 text-center"
                        >
                          <span className="font-mono text-[8px] sm:text-[10px] font-bold text-amber-300 truncate max-w-full">
                            {removedPlayer ? `Out: ${removedPlayer.webName}` : `Select ${pos}`}
                          </span>
                          <button
                            type="button"
                            onClick={() => {
                              setPickerSlotPos(pick.position);
                              setPickerSearch('');
                              setPickerClub('ALL');
                            }}
                            className="my-1 sm:my-2 inline-flex flex-col sm:flex-row items-center justify-center gap-0.5 sm:gap-1 rounded-lg bg-emerald-400 hover:bg-emerald-300 px-1.5 py-1 sm:px-3 sm:py-1.5 text-[9px] sm:text-xs font-bold text-slate-950 transition-colors cursor-pointer"
                          >
                            <Plus className="h-3 w-3 shrink-0" />
                            <span>Add {pos}</span>
                          </button>
                          {removedPlayer ? (
                            <button
                              type="button"
                              onClick={() => handleRestoreSlot(pick.position)}
                              className="text-[8px] sm:text-[10px] text-slate-400 hover:text-white underline cursor-pointer"
                            >
                              Restore
                            </button>
                          ) : (
                            <span className="text-[8px] sm:text-[10px] text-slate-500 font-mono">
                              Slot #{pick.position}
                            </span>
                          )}
                        </div>
                      );
                    }

                    const team = teamsById.get(player.teamId);
                    const kit = getClubKit(team?.shortName);
                    const nextFix = getUpcomingFixturesForTeam(
                      player.teamId,
                      bootstrap.fixtures,
                      teamsById,
                      bootstrap.nextGw,
                      1
                    )[0];
                    const displayedXpts = pick.isCaptain ? player.xPts * 2 : player.xPts;
                    const avail = getAvailabilityMeta(player, Boolean(nextFix?.isBlank), bootstrap.nextGw);
                    const isInspected = inspectedSlotPos === pick.position;
                    const openBelow = pos === 'GKP';
                    const isSubSource = !bestXiOpen && subSourcePos === pick.position;
                    const isValidSubTarget =
                      !bestXiOpen && subSourcePos !== null && canSwapSlots(subSourcePos, pick.position);
                    const isDimmedForSub =
                      !bestXiOpen && subSourcePos !== null && !isSubSource && !isValidSubTarget;

                    return (
                      <div
                        key={`slot-${pick.position}-${player.id}`}
                        onClick={() => {
                          if (isManualBuilderMode) {
                            setPickerSlotPos(pick.position);
                            setPickerSearch('');
                            setPickerClub('ALL');
                            return;
                          }
                          if (isValidSubTarget && subSourcePos !== null) {
                            executeSwap(subSourcePos, pick.position);
                            return;
                          }
                          if (isSubSource) {
                            setSubSourcePos(null);
                            return;
                          }
                          if (!bestXiOpen && subSourcePos === null) {
                            setInspectedSlotPos((prev) => (prev === pick.position ? null : pick.position));
                          }
                        }}
                        className={`group relative flex flex-1 min-w-0 max-w-[82px] sm:flex-none sm:max-w-none sm:w-[156px] flex-col justify-between rounded-xl border p-1.5 sm:p-2.5 backdrop-blur-md transition-all duration-150 hover:z-40 active:scale-[0.97] sm:active:scale-100 ${
                          isInspected ? 'z-40' : 'z-10'
                        } ${!bestXiOpen || isValidSubTarget || isSubSource ? 'cursor-pointer' : ''} ${
                          isDimmedForSub ? 'opacity-40' : ''
                        } ${
                          isSubSource
                            ? 'border-amber-400 bg-slate-950/95 ring-2 ring-amber-400/70 shadow-lg shadow-amber-950/60'
                            : isValidSubTarget
                            ? 'border-emerald-400 bg-emerald-950/55 ring-2 ring-emerald-400/80 shadow-lg shadow-emerald-900/60 hover:scale-[1.03]'
                            : isNewTransfer
                            ? 'border-sky-400 bg-slate-950/95 shadow-md shadow-sky-950/60 ring-1 ring-sky-400/50'
                            : pick.isCaptain
                            ? 'border-emerald-400/85 bg-slate-950/95 shadow-md shadow-emerald-950/55'
                            : 'border-slate-700/80 bg-slate-950/90 hover:border-slate-500'
                        }`}
                      >
                        {/* Swap Target Pill when Bench player is being subbed in */}
                        {isValidSubTarget && (
                          <div className="mb-1 flex items-center justify-center gap-1 rounded bg-emerald-400 px-1 py-0.5 text-[8px] sm:text-[10px] font-extrabold text-slate-950">
                            <ArrowLeftRight className="h-2.5 w-2.5 shrink-0" />
                            <span>Tap to Swap</span>
                          </div>
                        )}
                        {isSubSource && (
                          <div className="mb-1 flex items-center justify-center rounded bg-amber-400 px-1 py-0.5 text-[8px] sm:text-[10px] font-extrabold text-slate-950">
                            Subbing Off
                          </div>
                        )}

                        {/* Hover Availability, Sub & Remove Player Section (Desktop Hover) */}
                        {projectionMode && subSourcePos === null && (
                          <div
                            onClick={(e) => e.stopPropagation()}
                            className={`hidden sm:block absolute left-1/2 -translate-x-1/2 z-50 w-60 transition-all duration-150 ${
                              openBelow ? 'top-full pt-2' : 'bottom-full pb-2'
                            } opacity-0 pointer-events-none translate-y-1 group-hover:opacity-100 group-hover:pointer-events-auto group-hover:translate-y-0`}
                          >
                            <div className="rounded-xl border border-slate-700 bg-[#0B1222] p-3 shadow-2xl shadow-black/80 text-left space-y-2.5">
                              <div className="min-w-0">
                                <p className="font-display text-xs font-bold text-white truncate">
                                  {player.webName}
                                </p>
                                <p className="font-mono text-[10px] text-slate-400 tabular-nums">
                                  {team?.shortName ?? 'PL'} · {player.position} · £{player.price.toFixed(1)}m · {formatPointsRange(player.xPts)} xP
                                </p>
                              </div>

                              {/* Availability Verdict Box */}
                              <div
                                className={`rounded-lg border px-2.5 py-2 text-[11px] ${
                                  avail.tone === 'emerald'
                                    ? 'border-emerald-500/35 bg-emerald-500/12 text-emerald-200'
                                    : avail.tone === 'amber'
                                    ? 'border-amber-500/40 bg-amber-500/12 text-amber-200'
                                    : 'border-rose-500/45 bg-rose-500/15 text-rose-200'
                                }`}
                              >
                                <div className="flex items-center gap-1.5 font-semibold">
                                  {avail.tone === 'emerald' ? (
                                    <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400 shrink-0" />
                                  ) : avail.tone === 'amber' ? (
                                    <AlertTriangle className="h-3.5 w-3.5 text-amber-400 shrink-0" />
                                  ) : (
                                    <XCircle className="h-3.5 w-3.5 text-rose-400 shrink-0" />
                                  )}
                                  <span>{avail.label}</span>
                                </div>
                                <p className="mt-1 text-[10px] leading-snug text-slate-300">
                                  {avail.detail}
                                </p>
                              </div>

                              {/* Head-to-Head Matchup Stats */}
                              <button
                                type="button"
                                onClick={() => setInspectedSlotPos(pick.position)}
                                className="flex w-full items-center justify-center gap-1.5 rounded-lg border border-emerald-500/40 bg-emerald-500/15 hover:bg-emerald-500/25 px-3 py-2 text-xs font-bold text-emerald-200 transition-colors cursor-pointer"
                              >
                                <Swords className="h-3.5 w-3.5" />
                                Head-to-Head Stats
                              </button>

                              {/* Sub Off to Bench Action */}
                              <button
                                type="button"
                                onClick={() => handleStartSub(pick.position)}
                                className="flex w-full items-center justify-center gap-1.5 rounded-lg bg-sky-500 hover:bg-sky-400 px-3 py-2 text-xs font-bold text-slate-950 transition-colors cursor-pointer"
                              >
                                <ArrowLeftRight className="h-3.5 w-3.5" />
                                Sub Off to Bench
                              </button>

                              {/* Remove Player & Search Replacement Action */}
                              <button
                                type="button"
                                onClick={() => {
                                  setInspectedSlotPos(null);
                                  handleRemovePlayerFromPitch(pick.position, player);
                                }}
                                className="flex w-full items-center justify-center gap-1.5 rounded-lg bg-rose-500 hover:bg-rose-400 px-3 py-2 text-xs font-bold text-white transition-colors cursor-pointer"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                                Remove Player
                              </button>

                              {isNewTransfer && removedPlayer && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setInspectedSlotPos(null);
                                    handleRestoreSlot(pick.position);
                                  }}
                                  className="flex w-full items-center justify-center gap-1 rounded-lg border border-slate-700 bg-slate-900 hover:bg-slate-800 px-2.5 py-1.5 text-[11px] font-medium text-amber-300 cursor-pointer"
                                >
                                  Undo (Restore {removedPlayer.webName})
                                </button>
                              )}
                            </div>
                          </div>
                        )}

                        {/* Club Kit Accent Bar */}
                        <div
                          className="h-[3px] sm:h-1 w-full rounded-full mb-1 sm:mb-2"
                          style={{
                            background: `linear-gradient(90deg, ${kit.primary} 0%, ${kit.primary} 68%, ${kit.trim} 100%)`,
                          }}
                        />

                        <div className="flex items-center justify-between gap-0.5 sm:gap-1">
                          <span className="font-mono text-[8px] sm:text-[10px] font-semibold text-slate-300 truncate">
                            {isNewTransfer ? (
                              <span className="text-sky-300 font-bold">IN · {team?.shortName ?? 'PL'}</span>
                            ) : (
                              <>
                                {team?.shortName ?? 'PL'}
                                <span className="hidden sm:inline"> · {player.position}</span>
                              </>
                            )}
                          </span>
                          <div className="flex items-center gap-0.5 sm:gap-1 shrink-0">
                            <TeamNewsBadge player={player} compact />
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                handleSetCaptain(pick.position, player);
                              }}
                              title="Tap to assign Captain (2x xPts)"
                              className={`rounded px-1 py-0 sm:px-1.5 sm:py-0.5 font-mono text-[8px] sm:text-[10px] leading-[13px] sm:leading-normal font-bold transition-colors cursor-pointer ${
                                pick.isCaptain
                                  ? 'bg-emerald-500 text-slate-950'
                                  : pick.isViceCaptain
                                  ? 'bg-slate-700 text-slate-200'
                                  : 'bg-slate-800/80 text-slate-500 hover:bg-slate-700 hover:text-slate-200'
                              }`}
                            >
                              {pick.isCaptain ? 'C' : pick.isViceCaptain ? 'VC' : 'C'}
                            </button>
                          </div>
                        </div>

                        <div className="mt-0.5 sm:mt-1.5 text-center sm:text-left">
                          <p className="truncate font-display text-[11px] sm:text-sm font-extrabold sm:font-bold leading-tight text-white">
                            {player.webName}
                          </p>
                          <div className="mt-0.5 sm:mt-1 flex items-center justify-center sm:justify-between text-[10px] sm:text-xs font-mono tabular-nums">
                            <span className="hidden sm:inline text-slate-400">
                              £{player.price.toFixed(1)}m
                            </span>
                            <span
                              className={
                                pick.isCaptain
                                  ? 'font-extrabold text-emerald-400'
                                  : 'font-bold text-sky-400'
                              }
                            >
                              {formatPointsRange(displayedXpts)} xP
                            </span>
                          </div>
                        </div>

                        <div className="mt-1 sm:mt-2 flex items-center justify-center sm:justify-between border-t border-slate-800/80 pt-1 sm:pt-1.5">
                          {nextFix ? (
                            <FdrBadge
                              opponentShort={nextFix.opponentShort}
                              isHome={nextFix.isHome}
                              difficulty={nextFix.difficulty}
                              isBlank={nextFix.isBlank}
                              compact
                            />
                          ) : (
                            <span className="text-[9px] sm:text-[11px] text-slate-500">TBD</span>
                          )}
                          {isNewTransfer && projectionMode ? (
                            <button
                              type="button"
                              onClick={() => handleRestoreSlot(pick.position)}
                              className="hidden sm:inline font-mono text-[10px] text-amber-300 hover:text-white underline cursor-pointer"
                            >
                              Undo
                            </button>
                          ) : isNewTransfer && bestXiOpen && removedPlayer ? (
                            <span className="hidden sm:inline font-mono text-[10px] text-sky-300 truncate max-w-[74px]">
                              ← {removedPlayer.webName}
                            </span>
                          ) : (
                            <span className="hidden sm:inline font-mono text-[10px] text-slate-400 tabular-nums">
                              F {formatWhole(player.form)}
                            </span>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              ))}
            </div>
          </div>

          {/* Substitutes Bench */}
          <div className="oracle-panel rounded-2xl sm:rounded-xl border border-slate-800/90 p-3 sm:p-4">
            <div className="mb-2 sm:mb-3 flex items-center justify-between gap-2">
              <h2 className="font-display text-xs sm:text-sm font-bold sm:font-semibold text-slate-100 sm:text-slate-200">
                Substitutes Bench
                <span className="hidden sm:inline font-normal text-slate-400">
                  {' '}
                  (Auto-Sub Priority Order)
                </span>
              </h2>
              <span className="text-[10px] sm:text-xs text-slate-400 truncate">
                <span className="sm:hidden">Tap any player to manage or sub</span>
                <span className="hidden sm:inline">
                  {projectionMode
                    ? 'Hover any bench player to transfer out too'
                    : 'Tap C on any starter to preview 2x'}
                </span>
              </span>
            </div>
            <div className="grid grid-cols-4 gap-1.5 sm:gap-3">
              {bench.map((item, index) => {
                const { pick, player, isEmptySlot, isNewTransfer, removedPlayer } = item;

                if (isEmptySlot || !player) {
                  const posLbl = ('positionLabel' in item && item.positionLabel) || (index === 0 ? 'GKP' : 'SUB');
                  return (
                    <div
                      key={`empty-bench-${pick.position}`}
                      className="min-w-0 flex flex-col items-center justify-between rounded-lg border-2 border-dashed border-emerald-400/60 bg-slate-950/80 p-1.5 sm:p-3 text-center"
                    >
                      <span className="font-mono text-[8px] sm:text-[10px] text-amber-300 truncate max-w-full">
                        {removedPlayer ? `Out: ${removedPlayer.webName}` : `Bench ${posLbl}`}
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          setPickerSlotPos(pick.position);
                          setPickerSearch('');
                          setPickerClub('ALL');
                        }}
                        className="my-1 inline-flex items-center gap-0.5 rounded-md bg-emerald-400 hover:bg-emerald-300 px-2 py-1 text-[9px] sm:text-xs font-bold text-slate-950 cursor-pointer"
                      >
                        <Plus className="h-3 w-3" />
                        Add {posLbl}
                      </button>
                      {removedPlayer ? (
                        <button
                          type="button"
                          onClick={() => handleRestoreSlot(pick.position)}
                          className="text-[8px] sm:text-[10px] text-slate-400 hover:text-white underline cursor-pointer"
                        >
                          Restore
                        </button>
                      ) : (
                        <span className="text-[8px] sm:text-[10px] text-slate-500 font-mono">
                          Sub #{index + 1}
                        </span>
                      )}
                    </div>
                  );
                }

                const team = teamsById.get(player.teamId);
                const kit = getClubKit(team?.shortName);
                const nextFix = getUpcomingFixturesForTeam(
                  player.teamId,
                  bootstrap.fixtures,
                  teamsById,
                  bootstrap.nextGw,
                  1
                )[0];

                const avail = getAvailabilityMeta(player, Boolean(nextFix?.isBlank), bootstrap.nextGw);
                const isInspected = inspectedSlotPos === pick.position;
                const isSubSource = !bestXiOpen && subSourcePos === pick.position;
                const isValidSubTarget =
                  !bestXiOpen && subSourcePos !== null && canSwapSlots(subSourcePos, pick.position);
                const isDimmedForSub =
                  !bestXiOpen && subSourcePos !== null && !isSubSource && !isValidSubTarget;

                return (
                  <div
                    key={`bench-${pick.position}-${player.id}`}
                    onClick={() => {
                      if (isManualBuilderMode) {
                        setPickerSlotPos(pick.position);
                        setPickerSearch('');
                        setPickerClub('ALL');
                        return;
                      }
                      if (isValidSubTarget && subSourcePos !== null) {
                        executeSwap(subSourcePos, pick.position);
                        return;
                      }
                      if (isSubSource) {
                        setSubSourcePos(null);
                        return;
                      }
                      if (!bestXiOpen && subSourcePos === null) {
                        setInspectedSlotPos((prev) => (prev === pick.position ? null : pick.position));
                      }
                    }}
                    className={`group relative min-w-0 rounded-xl sm:rounded-lg border bg-slate-950/85 p-2 sm:p-3 text-center sm:text-left transition-all duration-150 hover:z-40 active:scale-[0.97] sm:active:scale-100 ${
                      isInspected ? 'z-40' : 'z-10'
                    } ${!bestXiOpen || isValidSubTarget || isSubSource ? 'cursor-pointer' : ''} ${
                      isDimmedForSub ? 'opacity-40' : ''
                    } ${
                      isSubSource
                        ? 'border-amber-400 ring-2 ring-amber-400/70 shadow-lg shadow-amber-950/60'
                        : isValidSubTarget
                        ? 'border-emerald-400 bg-emerald-950/45 ring-2 ring-emerald-400/80 shadow-lg shadow-emerald-900/50 hover:scale-[1.02]'
                        : isNewTransfer
                        ? 'border-sky-400 ring-1 ring-sky-400/40'
                        : 'border-slate-800'
                    }`}
                  >
                    {isValidSubTarget && (
                      <div className="mb-1 flex items-center justify-center gap-1 rounded bg-emerald-400 px-1 py-0.5 text-[8px] sm:text-[10px] font-extrabold text-slate-950">
                        <ArrowLeftRight className="h-2.5 w-2.5 shrink-0" />
                        <span>Sub On</span>
                      </div>
                    )}
                    {isSubSource && (
                      <div className="mb-1 flex items-center justify-center rounded bg-amber-400 px-1 py-0.5 text-[8px] sm:text-[10px] font-extrabold text-slate-950">
                        Subbing In
                      </div>
                    )}

                    {/* Hover Availability, Sub In & Remove Player Section on Bench (Desktop Hover) */}
                    {projectionMode && subSourcePos === null && (
                      <div
                        onClick={(e) => e.stopPropagation()}
                        className="hidden sm:block absolute left-1/2 -translate-x-1/2 bottom-full pb-2 z-50 w-60 transition-all duration-150 opacity-0 pointer-events-none translate-y-1 group-hover:opacity-100 group-hover:pointer-events-auto group-hover:translate-y-0"
                      >
                        <div className="rounded-xl border border-slate-700 bg-[#0B1222] p-3 shadow-2xl shadow-black/80 text-left space-y-2.5">
                          <div className="min-w-0">
                            <p className="font-display text-xs font-bold text-white truncate">
                              {player.webName}
                            </p>
                            <p className="font-mono text-[10px] text-slate-400 tabular-nums">
                              {team?.shortName ?? 'PL'} · {player.position} · £{player.price.toFixed(1)}m · {formatPointsRange(player.xPts)} xP
                            </p>
                          </div>

                          <div
                            className={`rounded-lg border px-2.5 py-2 text-[11px] ${
                              avail.tone === 'emerald'
                                ? 'border-emerald-500/35 bg-emerald-500/12 text-emerald-200'
                                : avail.tone === 'amber'
                                ? 'border-amber-500/40 bg-amber-500/12 text-amber-200'
                                : 'border-rose-500/45 bg-rose-500/15 text-rose-200'
                            }`}
                          >
                            <div className="flex items-center gap-1.5 font-semibold">
                              {avail.tone === 'emerald' ? (
                                <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400 shrink-0" />
                              ) : avail.tone === 'amber' ? (
                                <AlertTriangle className="h-3.5 w-3.5 text-amber-400 shrink-0" />
                              ) : (
                                <XCircle className="h-3.5 w-3.5 text-rose-400 shrink-0" />
                              )}
                              <span>{avail.label}</span>
                            </div>
                            <p className="mt-1 text-[10px] leading-snug text-slate-300">
                              {avail.detail}
                            </p>
                          </div>

                          {/* Head-to-Head Matchup Stats */}
                          <button
                            type="button"
                            onClick={() => setInspectedSlotPos(pick.position)}
                            className="flex w-full items-center justify-center gap-1.5 rounded-lg border border-emerald-500/40 bg-emerald-500/15 hover:bg-emerald-500/25 px-3 py-2 text-xs font-bold text-emerald-200 transition-colors cursor-pointer"
                          >
                            <Swords className="h-3.5 w-3.5" />
                            Head-to-Head Stats
                          </button>

                          {/* Sub Into Starting XI Action */}
                          <button
                            type="button"
                            onClick={() => handleStartSub(pick.position)}
                            className="flex w-full items-center justify-center gap-1.5 rounded-lg bg-emerald-400 hover:bg-emerald-300 px-3 py-2 text-xs font-bold text-slate-950 transition-colors cursor-pointer"
                          >
                            <ArrowLeftRight className="h-3.5 w-3.5" />
                            Sub Into Starting XI
                          </button>

                          <button
                            type="button"
                            onClick={() => {
                              setInspectedSlotPos(null);
                              handleRemovePlayerFromPitch(pick.position, player);
                            }}
                            className="flex w-full items-center justify-center gap-1.5 rounded-lg bg-rose-500 hover:bg-rose-400 px-3 py-2 text-xs font-bold text-white transition-colors cursor-pointer"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                            Remove Player
                          </button>

                          {isNewTransfer && removedPlayer && (
                            <button
                              type="button"
                              onClick={() => {
                                setInspectedSlotPos(null);
                                handleRestoreSlot(pick.position);
                              }}
                              className="flex w-full items-center justify-center gap-1 rounded-lg border border-slate-700 bg-slate-900 hover:bg-slate-800 px-2.5 py-1.5 text-[11px] font-medium text-amber-300 cursor-pointer"
                            >
                              Undo (Restore {removedPlayer.webName})
                            </button>
                          )}
                        </div>
                      </div>
                    )}

                    <div
                      className="h-[3px] sm:h-1 w-full sm:w-10 rounded-full mb-1 sm:mb-2"
                      style={{ background: kit.primary }}
                    />
                    <div className="flex items-center justify-between text-[8px] sm:text-[11px] text-slate-400 font-mono">
                      <span className="truncate">
                        {isNewTransfer ? (
                          <span className="text-sky-300 font-bold">IN</span>
                        ) : index === 0 ? (
                          'GK'
                        ) : (
                          `#${index}`
                        )}
                      </span>
                      <div className="flex items-center gap-0.5 sm:gap-1.5 shrink-0">
                        <TeamNewsBadge player={player} compact />
                        <span className="hidden sm:inline">{team?.shortName ?? 'PL'}</span>
                      </div>
                    </div>
                    <p className="mt-0.5 sm:mt-1 truncate font-display text-[11px] sm:text-sm font-bold sm:font-semibold text-white">
                      {player.webName}
                    </p>
                    <div className="mt-1 sm:mt-1.5 flex flex-col sm:flex-row items-center sm:justify-between gap-0.5 sm:gap-1">
                      <span className="font-mono text-[10px] sm:text-xs font-bold text-sky-400 tabular-nums sm:order-2">
                        {formatPointsRange(player.xPts)} xP
                      </span>
                      {nextFix && (
                        <div className="sm:order-1">
                          <FdrBadge
                            opponentShort={nextFix.opponentShort}
                            isHome={nextFix.isHome}
                            difficulty={nextFix.difficulty}
                            isBlank={nextFix.isBlank}
                            compact
                          />
                        </div>
                      )}
                    </div>

                    {/* Direct 1-click Sub In button on bench card (works in both Projection Mode & Normal Pitch View) */}
                    {!bestXiOpen && subSourcePos === null && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleStartSub(pick.position);
                        }}
                        className="mt-1.5 sm:mt-2 flex min-h-[30px] sm:min-h-0 w-full items-center justify-center gap-1 rounded-lg sm:rounded-md border border-emerald-500/40 bg-emerald-500/12 hover:bg-emerald-400 hover:text-slate-950 px-1.5 py-1 text-[10px] sm:text-[11px] font-bold text-emerald-300 transition-colors active:scale-95 cursor-pointer"
                      >
                        <ArrowLeftRight className="h-3 w-3 shrink-0" />
                        <span>Sub In</span>
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* UNIFIED PLAYER HEAD-TO-HEAD & ACTION MODAL (Tap or click ANY starter or bench player) */}
      {!bestXiOpen && inspectedSlotPos !== null && (() => {
        const target = effectivePicks.find((it) => it.pick.position === inspectedSlotPos);
        if (!target || !target.player) return null;
        const p = target.player;
        const isStarter = target.pick.position <= 11;

        return (
          <PlayerH2HModal
            open={true}
            player={p}
            teamsById={teamsById}
            nextGw={bootstrap.nextGw}
            squadActions={{
              isStarter,
              isCaptain: target.pick.isCaptain,
              isViceCaptain: target.pick.isViceCaptain,
              isNewTransfer: target.isNewTransfer,
              removedPlayerName: target.removedPlayer?.webName,
              onMakeCaptain: () => {
                handleSetCaptain(target.pick.position, p);
                setInspectedSlotPos(null);
              },
              onStartSub: () => {
                setInspectedSlotPos(null);
                handleStartSub(target.pick.position);
              },
              onRemoveAndReplace: () => {
                setProjectionMode(true);
                setInspectedSlotPos(null);
                handleRemovePlayerFromPitch(target.pick.position, p);
              },
              onUndoTransfer: target.isNewTransfer && target.removedPlayer
                ? () => {
                    setInspectedSlotPos(null);
                    handleRestoreSlot(target.pick.position);
                  }
                : undefined,
            }}
            onClose={() => setInspectedSlotPos(null)}
          />
        );
      })()}

      {/* SEARCH & BRING IN PLAYER MODAL (Native Bottom Sheet on Mobile, Centered Dialog on Desktop) */}
      {pickerSlotPos !== null && activePickerOverride && (
      <div
        className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/75 backdrop-blur-sm p-0 sm:p-4"
        onClick={() => {
          setPickerH2hCandidate(null);
          setPickerSlotPos(null);
        }}
      >
          <div
            className="mobile-sheet-enter w-full max-w-2xl rounded-t-3xl sm:rounded-2xl border-t sm:border border-slate-700 bg-[#0D1526] shadow-2xl overflow-hidden flex flex-col max-h-[90vh] sm:max-h-[86vh]"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Mobile Drag Handle */}
            <div className="sm:hidden pt-2.5 pb-1 flex justify-center">
              <div className="h-1.5 w-10 rounded-full bg-slate-700" />
            </div>

            {/* Modal Header */}
            <div className="flex items-start justify-between gap-3 border-b border-slate-800 px-4 sm:px-5 py-3 sm:py-4">
              <div className="min-w-0">
                <h2 className="font-display text-base sm:text-lg font-extrabold text-white truncate">
                  Bring In {activePickerOverride.positionLabel}{' '}
                  {activePickerOriginalPlayer ? `for ${activePickerOriginalPlayer.webName}` : ''}
                </h2>
                <p className="mt-0.5 text-xs font-mono text-slate-400 tabular-nums">
                  Bank: <span className="text-emerald-300 font-bold">£{draftStats.bank.toFixed(1)}m</span>
                  {activePickerOriginalPlayer && (
                    <> · Out: {formatPointsRange(activePickerOriginalPlayer.xPts)} xP</>
                  )}
                  {' · '}
                  {pickerCandidates.length} {activePickerOverride.positionLabel}s
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setPickerH2hCandidate(null);
                  setPickerSlotPos(null);
                }}
                aria-label="Close player picker"
                className="flex h-10 w-10 sm:h-8 sm:w-8 items-center justify-center rounded-xl sm:rounded-lg border border-slate-800 sm:border-transparent bg-slate-900 sm:bg-transparent text-slate-300 sm:text-slate-400 hover:bg-slate-800 hover:text-white active:scale-95 shrink-0 cursor-pointer"
              >
                <X className="h-5 w-5 sm:h-4.5 sm:w-4.5" />
              </button>
            </div>

            {/* Search + Club + Sort + In-Budget Controls */}
            <div className="border-b border-slate-800 bg-slate-950/60 px-4 sm:px-5 py-3 space-y-2.5">
              <div className="grid grid-cols-2 sm:grid-cols-12 gap-2">
                <div className="col-span-2 sm:col-span-6 relative">
                  <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 sm:h-3.5 sm:w-3.5 text-slate-400" />
                  <input
                    type="text"
                    autoFocus
                    value={pickerSearch}
                    onChange={(e) => {
                      setPickerSearch(e.target.value);
                      setPickerVisibleLimit(60);
                    }}
                    placeholder={`Search any ${activePickerOverride.positionLabel} or club...`}
                    className="w-full min-h-[44px] sm:min-h-0 rounded-xl sm:rounded-lg border border-slate-700 bg-slate-950 pl-9 sm:pl-8 pr-9 py-2.5 sm:py-2 text-base sm:text-xs text-white placeholder:text-slate-500 focus:border-emerald-400 focus:outline-none"
                  />
                  {pickerSearch && (
                    <button
                      type="button"
                      onClick={() => setPickerSearch('')}
                      aria-label="Clear player search"
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 flex h-7 w-7 items-center justify-center rounded-lg text-slate-400 hover:text-white cursor-pointer"
                    >
                      <X className="h-4 w-4 sm:h-3.5 sm:w-3.5" />
                    </button>
                  )}
                </div>

                <div className="col-span-1 sm:col-span-3">
                  <select
                    aria-label="Filter by club"
                    value={pickerClub}
                    onChange={(e) => setPickerClub(e.target.value === 'ALL' ? 'ALL' : Number(e.target.value))}
                    className="w-full min-h-[42px] sm:min-h-0 rounded-xl sm:rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-2 text-xs text-slate-200 focus:border-emerald-400 focus:outline-none"
                  >
                    <option value="ALL">All 20 Clubs</option>
                    {sortedTeams.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.name} ({t.shortName})
                      </option>
                    ))}
                  </select>
                </div>

                <div className="col-span-1 sm:col-span-3">
                  <select
                    aria-label="Sort replacement players"
                    value={pickerSort}
                    onChange={(e) => setPickerSort(e.target.value as ModalSortKey)}
                    className="w-full min-h-[42px] sm:min-h-0 rounded-xl sm:rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-2 text-xs text-slate-200 focus:border-emerald-400 focus:outline-none"
                  >
                    <option value="xPts">Sort: GW {bootstrap.nextGw} xPts</option>
                    <option value="priceAsc">Price: Low → High</option>
                    <option value="priceDesc">Price: High → Low</option>
                    <option value="form">Form (Recent)</option>
                  </select>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <label className="inline-flex min-h-[32px] items-center gap-2 text-slate-300 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={pickerInBudgetOnly}
                    onChange={(e) => setPickerInBudgetOnly(e.target.checked)}
                    className="h-4 w-4 accent-emerald-400 cursor-pointer"
                  />
                  Within £{draftStats.bank.toFixed(1)}m bank
                </label>

                {activePickerOriginalPlayer && (
                  <button
                    type="button"
                    onClick={() => handleRestoreSlot(pickerSlotPos)}
                    className="text-amber-300 hover:text-amber-200 font-semibold underline cursor-pointer"
                  >
                    Put {activePickerOriginalPlayer.webName} back
                  </button>
                )}
              </div>
            </div>

            {/* Searchable Full Player List */}
            <div className="flex-1 overflow-y-auto divide-y divide-slate-800/70 pb-safe">
              {pickerDisplayed.length === 0 ? (
                <div className="p-8 text-center text-xs text-slate-400">
                  No matching {activePickerOverride.positionLabel} found. Try clearing your search or unchecking the budget filter.
                </div>
              ) : (
                pickerDisplayed.map((cand) => {
                  const team = teamsById.get(cand.teamId);
                  const nextFix = getUpcomingFixturesForTeam(
                    cand.teamId,
                    bootstrap.fixtures,
                    teamsById,
                    bootstrap.nextGw,
                    1
                  )[0];
                  const overBudget = cand.price > draftStats.bank + 0.001;
                  const diffVsOrig = activePickerOriginalPlayer
                    ? cand.xPts - activePickerOriginalPlayer.xPts
                    : 0;

                  return (
                    <div
                      key={cand.id}
                      className="flex items-center justify-between gap-2 px-4 sm:px-5 py-3 sm:py-2.5 hover:bg-slate-800/40"
                    >
                      <button
                        type="button"
                        onClick={() => setPickerH2hCandidate(cand)}
                        className="flex items-center gap-2 min-w-0 text-left group/cand cursor-pointer"
                      >
                        <TeamNewsBadge player={cand} compact />
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <span className="text-sm font-bold text-white group-hover/cand:text-emerald-300 transition-colors truncate">
                              {cand.webName}
                            </span>
                            <SetPieceBadges player={cand} />
                          </div>
                          <p className="font-mono text-[11px] text-slate-400 tabular-nums truncate">
                            {team?.shortName} · £{cand.price.toFixed(1)}m · F {formatWhole(cand.form)}
                            {overBudget && (
                              <span className="text-rose-400">
                                {' '}
                                · +£{(cand.price - draftStats.bank).toFixed(1)}m
                              </span>
                            )}
                          </p>
                        </div>
                      </button>

                      <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
                        {nextFix && (
                          <div className="hidden xs:block sm:block">
                            <FdrBadge
                              opponentShort={nextFix.opponentShort}
                              isHome={nextFix.isHome}
                              difficulty={nextFix.difficulty}
                              isBlank={nextFix.isBlank}
                              compact
                            />
                          </div>
                        )}

                        <div className="text-right font-mono tabular-nums min-w-[48px] sm:min-w-[56px]">
                          <div className="text-xs font-extrabold text-sky-400">
                            {formatPointsRange(cand.xPts)} xP
                          </div>
                          {activePickerOriginalPlayer && (
                            <div
                              className={`text-[10px] font-bold ${
                                diffVsOrig >= 0 ? 'text-emerald-400' : 'text-rose-400'
                              }`}
                            >
                              {formatSignedWhole(diffVsOrig)}
                            </div>
                          )}
                        </div>

                        <button
                          type="button"
                          onClick={() => setPickerH2hCandidate(cand)}
                          title={`Compare ${cand.webName} Head-to-Head`}
                          className="inline-flex min-h-[40px] sm:min-h-0 items-center justify-center gap-1 rounded-xl sm:rounded-lg border border-sky-500/40 bg-sky-500/12 hover:bg-sky-500/25 px-2.5 py-2 sm:py-1.5 text-xs font-bold text-sky-300 transition-colors whitespace-nowrap active:scale-95 cursor-pointer"
                        >
                          <Swords className="h-3.5 w-3.5 shrink-0" />
                          <span>H2H</span>
                        </button>

                        {(() => {
                          const clubLimitReached = (activeClubCounts.get(cand.teamId) ?? 0) >= 3;
                          return (
                            <button
                              type="button"
                              disabled={clubLimitReached}
                              onClick={() => {
                                setPickerH2hCandidate(null);
                                handleBringInPlayer(cand);
                              }}
                              className={`min-h-[40px] sm:min-h-0 rounded-xl sm:rounded-lg px-3 sm:px-3 py-2 sm:py-1.5 text-xs font-extrabold transition-all whitespace-nowrap ${
                                clubLimitReached
                                  ? 'bg-slate-800 text-slate-500 cursor-not-allowed'
                                  : 'bg-emerald-400 sm:bg-emerald-500 hover:bg-emerald-400 text-slate-950 active:scale-95 cursor-pointer'
                              }`}
                            >
                              {clubLimitReached ? '3/3 Club' : isManualBuilderMode ? 'Select' : 'Bring In'}
                            </button>
                          );
                        })()}
                      </div>
                    </div>
                  );
                })
              )}

              {!pickerSearch.trim() && pickerCandidates.length > pickerVisibleLimit && (
                <div className="p-3.5 flex items-center justify-center gap-2 bg-slate-950/80">
                  <button
                    type="button"
                    onClick={() => setPickerVisibleLimit((v) => v + 100)}
                    className="min-h-[42px] sm:min-h-0 rounded-xl sm:rounded-lg border border-slate-700 bg-slate-900 hover:bg-slate-800 px-4 py-2 text-xs font-semibold text-slate-200 active:scale-95 cursor-pointer"
                  >
                    Show More ({pickerCandidates.length - pickerVisibleLimit} left)
                  </button>
                  <button
                    type="button"
                    onClick={() => setPickerVisibleLimit(pickerCandidates.length)}
                    className="min-h-[42px] sm:min-h-0 rounded-xl sm:rounded-lg border border-emerald-500/35 bg-emerald-500/10 hover:bg-emerald-500/20 px-4 py-2 text-xs font-bold text-emerald-300 active:scale-95 cursor-pointer"
                  >
                    Load All
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* TRANSFER PICKER HEAD-TO-HEAD COMPARISON MODAL (Stacks cleanly over Picker at z-60) */}
      {pickerSlotPos !== null && pickerH2hCandidate && (
        <PlayerH2HModal
          open={true}
          player={pickerH2hCandidate}
          compareWithPlayer={activePickerOriginalPlayer}
          teamsById={teamsById}
          nextGw={bootstrap.nextGw}
          confirmTransferDisabled={(activeClubCounts.get(pickerH2hCandidate.teamId) ?? 0) >= 3}
          confirmTransferLabel={
            (activeClubCounts.get(pickerH2hCandidate.teamId) ?? 0) >= 3
              ? '3/3 Club Limit Reached'
              : isManualBuilderMode
              ? `Select ${pickerH2hCandidate.webName}`
              : `Confirm Bring In (${pickerH2hCandidate.webName})`
          }
          onConfirmTransfer={() => {
            const chosen = pickerH2hCandidate;
            setPickerH2hCandidate(null);
            handleBringInPlayer(chosen);
          }}
          onClose={() => setPickerH2hCandidate(null)}
        />
      )}
    </div>
  );
};

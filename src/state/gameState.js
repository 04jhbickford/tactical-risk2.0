// Central game state for all game modes

import {
  knownUnitsToPlace,
  countKnownUnitsToPlace,
  canFinishPlacementRound as canFinishPlacementRoundPred,
  cloneUnitsToPlace,
  onlyNavalRemaining,
  resolvePlayerDeployPool,
  shouldRestoreStartingDeployPool,
} from './placementPass.js';
import { resolveDeployedThisRoundAfterLoad } from './placeQueue.js';
import {
  applyClassicSeatOwners,
  classicExtraStartingPUs,
  orderClassicPlayers,
} from './classicSeats.js';
import {
  airLandsDuringNonCombat,
  applyAirLandingPlan,
  buildLandingPlan,
  clearPendingLandingDestinations,
  airStackRemaining,
  airStackSpent,
  combatAirReturnRange,
  hasLegalAirLandingFrom,
  looseAirOverWater,
  isAirUnitType,
  markPendingAirLandingsApplied,
  preferAirLandingOption,
  preferProtectedAirLandingOption,
  takeAirUnitsFromTerritory,
  unappliedLandingPlan,
  upsertPendingAirLanding,
  wasFriendlyAtTurnStart,
} from './airLanding.js';
import { airCombatMoveMayOccupy, landOnlySeaAttackIllegal, moveSelectionProfile, seaZoneHasEnemyForAirAttack } from './combatMoveEligibility.js';
import { aaPlaneShots, applyAaRolls } from './aaFire.js';
import {
  activeFlyoverShots,
  applyFlyoverPlan,
  dropFlyoverShots,
  flyoverShotsForMove,
  planFlyoverResolution,
  stampFlyoverRolls,
} from './alwaysOnAa.js';
import { cascadeUndoIndexes } from './moveUndo.js';
import { emitGameEvent, summarizeUnits } from '../multiplayer/gameEventLog.js';
import { formatTurnPingSummary } from '../multiplayer/discordTurnPing.js';
import { chronologicalCasualtyLines, flyoverAaLogLines } from './ownerLosses.js';
import { notePhaseSnapshot } from '../multiplayer/phaseSnapshot.js';
import {
  absorbLedgerIds,
  diffUnitIndex,
  ensureLedgerIds,
  resetLedgerIdSeq,
  syncLedgerIdSeq,
  indexBoard,
  ipcMapFromState,
} from './unitLedger.js';
import { omitUndefinedDeep, persistableUnit } from './persistState.js';
import { newLocalMatchId, shouldAcceptDesktopAutosave, isFinishedLocalSave } from './localDesktopResume.js';
import { healConductCombatState } from './combatPhaseGate.js';
import { forgetActionLog, freeActionLogSpaceForAutosave, isQuotaError } from './actionLogStorage.js';
import { compactPhaseLogRow, mergePhaseLogRows, trimPhaseLogRows } from './phaseLog.js';
import { possessivePhrase } from '../utils/possessive.js';
import { flushDiceBuffer, observeRolledDie } from '../stats/diceTracker.js';
import {
  DIRECT_TECH_IPC_COST,
  RISK_STARTING_UNITS,
  airUnitsEnabled,
  navalUnitsEnabled,
  capitalIpcValue,
  nonCapitalIpcOverride,
  choosesTechnology,
  clampStartingUnitOptions,
  continentsWithIpcBonus,
  normalizeGameOptions,
  resolvedStartingUnits,
  stampFreshGameOptions,
  stripDisabledUnitRows,
  techPicksFromRolls,
  unitFamilyEnabled,
} from '../gameOptions.js';

export { RISK_STARTING_UNITS };
import { rollCombatSide } from './combatRoll.js';
import { GAME_VERSION } from '../version.js';
import { normalizeAiSpecialization } from '../ai/specialization.js';
import {
  CLASSIC_EXTRA_PACIFIC_BRIDGES,
  CLASSIC_LAND_BRIDGES,
  CLASSIC_MAP_ID,
  getMap,
  isClassicFamilyMap,
  loadMapDecision,
  resolveMapId,
  UNKNOWN_MAP_MESSAGE,
} from '../map/mapRegistry.js';
import { canalForStep, canalsForMap } from './canals.js';
import { landBridgeSeaZoneOverride, landBridgeStrokeSeaZones } from '../map/landBridges.js';
import { getBoard } from '../map/boardCatalog.js';
import { applyPacificRoundVictory } from '../map/pacificVictory.js';
import {
  DRAFT_MIN_CLIENT,
  DRAFT_PHASE,
  buildSnakeDraftOrder,
  chooseDraftTerritory,
  draftOpenRefusal,
  normalizeDraftState,
} from './territoryDraft.js';

function cloneMoveHistory(rows) {
  if (!Array.isArray(rows)) return [];
  return rows.map((row) => {
    if (!row || typeof row !== 'object') return row;
    const copy = { ...row };
    if (Array.isArray(row.units)) copy.units = row.units.map((unit) => ({ ...unit }));
    if (Array.isArray(row.shipIds)) copy.shipIds = row.shipIds.slice();
    if (row.priorShipFlags) copy.priorShipFlags = JSON.parse(JSON.stringify(row.priorShipFlags));
    if (Array.isArray(row.landPrior)) copy.landPrior = row.landPrior.map((item) => ({ ...item }));
    if (Array.isArray(row.airPrior)) copy.airPrior = row.airPrior.map((item) => ({ ...item }));
    if (row.priorAirOrigins) copy.priorAirOrigins = JSON.parse(JSON.stringify(row.priorAirOrigins));
    // Additive undo fields. Old rows omit them and still load.
    if (Array.isArray(row.loadedSourceFlags)) {
      copy.loadedSourceFlags = row.loadedSourceFlags.map((item) => ({ ...item }));
    }
    if (Array.isArray(row.priorCargo)) {
      copy.priorCargo = row.priorCargo.map((item) => clonePlain(item));
    }
    if (Array.isArray(row.seaPrior)) {
      copy.seaPrior = row.seaPrior.map((item) => ({ ...item }));
    }
    return copy;
  });
}
import { captureIfAttackerHolds, finalizeAttackerHoldsOnBoard } from './combatFinalize.js';
import {
  canPlaceAirOnCarrierInSeaZone,
  carrierCapacity,
  carrierOpenSlots,
  countCarrierAir,
  individualizeCarrier,
  isLandingCarrier,
  loadOneAirOntoCarrier,
  takeAirFromCarriers,
  unloadOneAirFromCarrier,
} from './carrierPlacement.js';
import {
  cargoSelectionFits,
  slotsOnTransports,
  slotsRemainingForType,
  statTechMoveBonus,
  transportCargoLimits,
  cargoWouldFit,
  cargoLimitsForHull,
  isCargoHull,
  orderedCargoHulls,
  bombardShotsForShip,
  LARGE_TRANSPORTS,
} from './techStats.js';
import {
  carrierWaitLossCopy,
  destroyCarrierWaitAir,
  destroyIllegalAir,
  embarkWaitingAir,
  ncmAirWarningCopy,
  ncmPurchasedCarrierLanding,
  previewNcmAirDestruction as previewNcmAir,
  restoreWaitingAir,
} from './ncmAirCheck.js';
import { tacticalBombersEnabled } from './tacticalPairing.js';
import {
  landBlitzOptions,
  MECHANIZED_INFANTRY,
  mechanizedInfantryEnabled,
} from './mechanizedInfantry.js';
import {
  GARRISON,
  clampGarrisonSelection,
  grantInitialGarrison,
  grantPurchaseGarrison,
  respawnOriginalGarrison,
} from './garrison.js';
import {
  RADIO_DECEPTION,
  aaGunDefendValue,
  defendingAaNeed,
  expandedTechEnabled,
  normalizeRadioBook,
  researchableTechIds,
  techDisplayName,
  sweepRadioDeception,
  validateRadioPlacement,
} from './radioDeception.js';
import {
  battleSphereEnabled,
  battleSphereGroupRows,
  firstSelectableBattleSphereGroup,
  groupTechIds,
} from './battleSphere.js';
import {
  BATTLE_SPHERE_GROUP_IDS,
  normalizeTechTokensByGroup,
  techDiceKeptAfterRoll,
  techTokensByGroupTotal,
} from './techDiceTokens.js';
import {
  applyCasualtySelection,
  airMayUseLandingOption,
  airVersusSubStalemate,
  battleHasNoLegalHit,
  combatSessionLocked,
  countAirHits,
  countSubHits,
  attackerCanSneakShot,
  defenderCanSneakShot,
  sideHasDestroyer,
  sideHasNonTransportUnit,
  transportsLackAShield,
  unitIsFirstStrikeTarget,
  unitsForGeneralCombat,
  unitsSubsMayRoll,
} from './combatUnits.js';
import { isSeaUnitType, repairSeaUnitsOnLand, seaZoneIsFriendly } from './seaOnLand.js';
import {
  factoryProductionLimit,
  factoryProductionUsed,
  resolveSeaMobilizeFactory,
} from './mobilizeSource.js';
import {
  aiRepairChoice,
  applyFactoryDamage,
  bomberDicePerSurvivor,
  countAaHits,
  enemyFactoryAt,
  factoryOutput,
  isRaidMission,
  maxFactoryDamage,
  normalizeFactoryDamage,
  ownedFactoryNames,
  raidPromptApplies,
  clearRaidedForTurnEnd,
  raiderNcmMovementRange,
  releaseRaidBombersForNcm,
  repairCost,
  sumDice,
  undamagedPlacement,
} from './strategicBombing.js';
import {
  adjacentFriendlyLand,
  classifyParadropMove,
  clearParadropForTurnEnd,
  paradropBomberCount,
  paradropLogLine,
  paradropRetreatApplies,
  removeParadropInfantry,
} from './paratroopers.js';
import { spawnPartisans } from './partisans.js';
import {
  CITY_STATE,
  CONVOY_BLOCKADES,
  INDUSTRIAL_ESPIONAGE,
  WAR_BONDS,
  convoyBlockadeIpc,
  convoyLogLine,
  espionageLogLine,
  espionageMissedLogLine,
  espionageTakenLogLine,
  espionageTargets,
  finalIpcsLogLine,
  repairFactoryLogLine,
  startingIpcsLogLine,
  increasedProductionBonus,
  pickEspionageTarget,
  warBondsLogLine,
} from './economyTechs.js';
import {
  cityStateFactoryBase,
  cityStateIncome,
  cityStateLogLine,
  cityStateTargetRows as cityStateRows,
  cityStateTerritoryName,
  eligibleCityStateTerritories,
  pickCityStateTerritory,
} from './cityState.js';

export const GAME_PHASES = {
  LOBBY: 'lobby',
  TERRITORY_DRAFT: DRAFT_PHASE,
  CAPITAL_PLACEMENT: 'capital_placement',
  UNIT_PLACEMENT: 'unit_placement',
  PLAYING: 'playing',
};

// Turn phases within PLAYING
export const TURN_PHASES = {
  DEVELOP_TECH: 'develop_tech',
  PURCHASE: 'purchase',
  COMBAT_MOVE: 'combat_move',
  COMBAT: 'combat',
  NON_COMBAT_MOVE: 'non_combat_move',
  MOBILIZE: 'mobilize',
  COLLECT_INCOME: 'collect_income',
};

export const TURN_PHASE_ORDER = [
  TURN_PHASES.DEVELOP_TECH,
  TURN_PHASES.PURCHASE,
  TURN_PHASES.COMBAT_MOVE,
  TURN_PHASES.COMBAT,
  TURN_PHASES.NON_COMBAT_MOVE,
  TURN_PHASES.MOBILIZE,
  TURN_PHASES.COLLECT_INCOME,
];

export const TURN_PHASE_NAMES = {
  [TURN_PHASES.DEVELOP_TECH]: 'Develop Tech',
  [TURN_PHASES.PURCHASE]: 'Purchase Units',
  [TURN_PHASES.COMBAT_MOVE]: 'Combat Movement',
  [TURN_PHASES.COMBAT]: 'Conduct Combat',
  [TURN_PHASES.NON_COMBAT_MOVE]: 'Non-Combat Movement',
  [TURN_PHASES.MOBILIZE]: 'Mobilize Units',
  [TURN_PHASES.COLLECT_INCOME]: 'Collect Income',
};

// Setup (capital / initial deployment) does not use playing turnPhase.
// Constructor used to default to `purchase`, so every initial-deploy
// push advertised phase=purchase (ZUJMNP V2.76). Persist `setup` instead
// of any PLAYING leftover. Do not rewrite leftovers into develop_tech —
// that is the V2.73 dump combo. Playing UI still requires phase === PLAYING.
export const SETUP_TURN_PHASE = 'setup';

export function resolvePersistedTurnPhase(phase, turnPhase) {
  if (phase !== GAME_PHASES.PLAYING) return SETUP_TURN_PHASE;
  return turnPhase || TURN_PHASES.DEVELOP_TECH;
}

export function isSetupPhase(phase) {
  return phase === GAME_PHASES.TERRITORY_DRAFT
    || phase === GAME_PHASES.CAPITAL_PLACEMENT
    || phase === GAME_PHASES.UNIT_PLACEMENT;
}

export function isPlayingPhase(phase) {
  return phase === GAME_PHASES.PLAYING;
}

/** True only when turnPhase may drive tech / purchase / End Phase / AI playing. */
export function shouldDrivePlayingTurnPhase(phase) {
  return phase === GAME_PHASES.PLAYING;
}

export function shouldShowTechResearch(phase, turnPhase) {
  return phase === GAME_PHASES.PLAYING && turnPhase === TURN_PHASES.DEVELOP_TECH;
}

/** True only when purchase chrome / trade / buy actions may run. */
export function shouldShowPurchase(phase, turnPhase) {
  return phase === GAME_PHASES.PLAYING && turnPhase === TURN_PHASES.PURCHASE;
}

export function shouldShowInitialDeployment(phase) {
  return phase === GAME_PHASES.UNIT_PLACEMENT;
}

// Available technologies (A&A style)
export const TECHNOLOGIES = {
  jets: { name: 'Jets', description: 'Fighters +1 attack/defense' },
  radar: { name: 'Radar', description: 'AA guns and strategic-bombing AA hit on 1 or 2' },
  superSubs: { name: 'Super Submarines', description: 'Submarines +1 attack' },
  longRangeAircraft: { name: 'Long Range Aircraft', description: 'Fighters, bombers, and tactical bombers move 2 farther' },
  heavyBombers: { name: 'Heavy Bombers', description: 'Bombers roll 2 dice in combat' },
  industrialTech: { name: 'Industrial Technology', description: 'Units cost -1 IPC (min 1)' },
};

export { RADIO_DECEPTION };

export const RETIRED_TECH_IDS = Object.freeze(['rockets']);

// A save that still says rockets loads. The id is dropped. It does not
// bombard, and it does not become Radar.
export function stripRetiredTechIds(playerTechs) {
  const out = {};
  if (!playerTechs || typeof playerTechs !== 'object') return out;
  for (const [playerId, row] of Object.entries(playerTechs)) {
    if (!row || typeof row !== 'object') {
      out[playerId] = row;
      continue;
    }
    const copy = { ...row };
    if (Array.isArray(copy.unlockedTechs)) {
      copy.unlockedTechs = copy.unlockedTechs.filter((id) => !RETIRED_TECH_IDS.includes(id));
    }
    out[playerId] = copy;
  }
  return out;
}

// RISK card trade values (escalating)
export const RISK_CARD_VALUES = [12, 18, 24, 30, 36, 45, 60, 75];

// Last cashed value, then the next three milestones. The table clamps at 75.
export function riskMilestoneTrack(tradeCount) {
  const count = Math.max(0, Number(tradeCount) || 0);
  const lastIndex = RISK_CARD_VALUES.length - 1;
  const last = count > 0 ? RISK_CARD_VALUES[Math.min(count - 1, lastIndex)] : null;
  const next = [0, 1, 2].map((step) => RISK_CARD_VALUES[Math.min(count + step, lastIndex)]);
  return { last, next };
}

// How many sets have been cashed, summed across players. An old save
// has only the per-player map. A missing or junk value adds nothing.
export function deriveRiskTradeCount(cardTradeCount) {
  if (!cardTradeCount || typeof cardTradeCount !== 'object') return 0;
  let sum = 0;
  for (const value of Object.values(cardTradeCount)) {
    const n = Math.floor(Number(value));
    if (Number.isFinite(n) && n > 0) sum += n;
  }
  return sum;
}

// Explicit riskTradeCount wins, including 0. A save that omits the field
// takes the sum of the per-player history. Never throws.
export function resolveRiskTradeCount(data) {
  if (data && Object.prototype.hasOwnProperty.call(data, 'riskTradeCount')) {
    const n = Math.floor(Number(data.riskTradeCount));
    if (Number.isFinite(n)) return Math.max(0, n);
  }
  return deriveRiskTradeCount(data?.cardTradeCount);
}

// Land bridges — the active map's list. Classic is CLASSIC_LAND_BRIDGES.
export const LAND_BRIDGES = CLASSIC_LAND_BRIDGES;

// Ships that close a land bridge under the blocking option. Transports
// never block.
const BRIDGE_BLOCKING_SHIPS = new Set(['submarine', 'destroyer', 'cruiser', 'battleship', 'carrier']);

// Suez land sides stay adjacent for land movement. Canal hops themselves
// come from the map's canal list (Panama-style: one land; Suez: two lands).
const SUEZ_RED_SEA = 'Red Sea Zone';
const SUEZ_LAND_SIDES = Object.freeze(['Anglo Sudan Egypt', 'Syria Jordan']);
const RED_SEA_ARABIA_BRIDGE = Object.freeze(['Italian East Africa', 'Saudi Arabia']);

function isSamePair(from, to, a, b) {
  return (from === a && to === b) || (from === b && to === a);
}

function isSuezLandPair(from, to) {
  return isSamePair(from, to, SUEZ_LAND_SIDES[0], SUEZ_LAND_SIDES[1]);
}

function isRedSeaArabiaBridge(from, to) {
  return isSamePair(from, to, RED_SEA_ARABIA_BRIDGE[0], RED_SEA_ARABIA_BRIDGE[1]);
}

// Armour always spends movement one hop at a time. Mechanized infantry
// does too; blitzing through empty enemy land still requires a paired tank
// (landBlitzOptions). Movement 1 land units stay on the moved flag.
function landUnitTracksMovement(type, def) {
  return !!def?.isLand
    && (Number(def.movement) || 1) > 1
    && (type === 'armour' || type === MECHANIZED_INFANTRY);
}

// Own properties only. Absent, false, and 0 are different and must round-trip:
// a missing key stays missing, and an explicit false or zero is written back.
function copyOwnMoveFlags(item) {
  if (!item || typeof item !== 'object') return null;
  const flags = {};
  if (Object.prototype.hasOwnProperty.call(item, 'moved')) flags.moved = !!item.moved;
  if (Object.prototype.hasOwnProperty.call(item, 'movementUsed')) {
    flags.movementUsed = Number(item.movementUsed) || 0;
  }
  return flags;
}

function snapshotMoveFlags(unit) {
  if (!unit) return null;
  const flags = copyOwnMoveFlags(unit) || {};
  if (Array.isArray(unit.cargo)) flags.cargo = unit.cargo.map((item) => copyOwnMoveFlags(item));
  if (Array.isArray(unit.aircraft)) flags.aircraft = unit.aircraft.map((item) => copyOwnMoveFlags(item));
  return flags;
}

function applyOwnMoveFlags(target, flags) {
  if (!target || !flags) return;
  if (Object.prototype.hasOwnProperty.call(flags, 'moved')) target.moved = !!flags.moved;
  else delete target.moved;
  if (Object.prototype.hasOwnProperty.call(flags, 'movementUsed')) {
    target.movementUsed = Number(flags.movementUsed) || 0;
  } else delete target.movementUsed;
}

function restoreMoveFlags(unit, snap) {
  if (!unit || !snap) return;
  applyOwnMoveFlags(unit, snap);
  if (Array.isArray(snap.cargo)) {
    (unit.cargo || []).forEach((item, i) => applyOwnMoveFlags(item, snap.cargo[i]));
  }
  if (Array.isArray(snap.aircraft)) {
    (unit.aircraft || []).forEach((item, i) => applyOwnMoveFlags(item, snap.aircraft[i]));
  }
}

function clonePlain(item) {
  const copy = {};
  if (!item || typeof item !== 'object') return copy;
  for (const [key, value] of Object.entries(item)) {
    if (value !== undefined) copy[key] = value;
  }
  return copy;
}

// Put a loaded stack back with the same moved / movementUsed it had, including
// an explicit false or zero. A remaining stack with those flags grows; a stack
// that was fully loaded is recreated.
function restoreLoadedRow(fromUnits, ownerId, row) {
  const qty = Math.max(0, Number(row?.quantity) || 0);
  if (!fromUnits || !row || qty <= 0) return;
  const wantsMoved = Object.prototype.hasOwnProperty.call(row, 'moved');
  const wantsUsed = Object.prototype.hasOwnProperty.call(row, 'movementUsed');
  const source = fromUnits.find((unit) => {
    if (!unit || unit.id || unit.type !== row.type || unit.owner !== ownerId) return false;
    if (wantsMoved) {
      if (unit.moved !== row.moved) return false;
    } else if (Object.prototype.hasOwnProperty.call(unit, 'moved')) return false;
    if (wantsUsed) {
      if (unit.movementUsed !== row.movementUsed) return false;
    } else if (Object.prototype.hasOwnProperty.call(unit, 'movementUsed')) return false;
    return true;
  });
  if (source) {
    source.quantity = (Number(source.quantity) || 0) + qty;
    return;
  }
  const created = { type: row.type, quantity: qty, owner: ownerId };
  if (wantsMoved) created.moved = !!row.moved;
  if (wantsUsed) created.movementUsed = Number(row.movementUsed) || 0;
  fromUnits.push(created);
}

// Put aircraft back on the stack they left: the same moved flag and
// movementUsed, including a stack that had not moved. A missing movementUsed
// stays missing, so a finished normal flight is not given a fresh budget.
function restoreGroupedAirRow(fromUnits, ownerId, row, quantity) {
  const qty = Math.max(0, Number(quantity) || 0);
  if (!fromUnits || !row || qty <= 0) return;
  const wantsUsed = Object.prototype.hasOwnProperty.call(row, 'movementUsed');
  const used = wantsUsed ? (Number(row.movementUsed) || 0) : 0;
  const moved = !!row.moved;
  const raid = !!row.raid;
  const wantsFlight = Object.prototype.hasOwnProperty.call(row, 'flightDistance');
  const flight = wantsFlight ? (Number(row.flightDistance) || 0) : 0;
  const source = fromUnits.find((unit) => {
    if (!unit || unit.id || unit.type !== row.type || unit.owner !== ownerId) return false;
    if (!!unit.moved !== moved || !!unit.raid !== raid) return false;
    if (wantsUsed) return (Number(unit.movementUsed) || 0) === used;
    if (wantsFlight) return (Number(unit.flightDistance) || 0) === flight;
    return !(Number(unit.movementUsed) > 0);
  });
  if (source) {
    source.quantity = (Number(source.quantity) || 0) + qty;
    return;
  }
  const created = { type: row.type, quantity: qty, owner: ownerId };
  if (moved) created.moved = true;
  if (wantsUsed) created.movementUsed = used;
  if (wantsFlight && flight > 0) created.flightDistance = flight;
  if (raid) created.raid = true;
  fromUnits.push(created);
}

function takeMovedAir(toUnits, ownerId, row) {
  const wantsNext = !!row?.nextHasUsed;
  const nextUsed = Number(row?.nextMovementUsed) || 0;
  const nextMoved = row?.nextMoved !== false;
  const nextRaid = !!row?.nextRaid;
  const nextParadrop = !!row?.nextParadrop;
  const wantsFlight = Object.prototype.hasOwnProperty.call(row || {}, 'nextFlightDistance');
  const nextFlight = wantsFlight ? (Number(row.nextFlightDistance) || 0) : 0;
  return toUnits.find((unit) => {
    if (!unit || unit.id || unit.type !== row.type || unit.owner !== ownerId) return false;
    if (!!unit.moved !== nextMoved) return false;
    if (!!unit.paradropTurn !== nextParadrop) return false;
    if (wantsNext) return !unit.raid && (Number(unit.movementUsed) || 0) === nextUsed;
    if (Number(unit.movementUsed) > 0) return false;
    if (wantsFlight && (Number(unit.flightDistance) || 0) !== nextFlight) return false;
    return !!unit.raid === nextRaid;
  }) || null;
}

function writeOriginSnap(book, territory, type, snap) {
  if (!book || !territory || !type) return;
  if (!snap) {
    if (book[territory]) {
      delete book[territory][type];
      if (!Object.keys(book[territory]).length) delete book[territory];
    }
    return;
  }
  if (!book[territory]) book[territory] = {};
  book[territory][type] = { ...snap };
}

// Starting IPCs by player count for Risk mode
export const STARTING_IPCS_BY_PLAYER_COUNT = {
  2: 35,
  3: 30,
  4: 21,
  5: 18,
  6: 15,
  7: 12,
};

/** Local 1-human + AI: the human sits first so opening HUD/camera match
 *  the current placer (Skeptic V2.81.32: Germans CAPITAL / Pacific star
 *  while the human was Russians). Multiplayer keeps a full shuffle. */
export function orderRiskSetupSeats(selectedPlayers, {
  isMultiplayer = false,
  shuffle,
} = {}) {
  const list = Array.isArray(selectedPlayers) ? [...selectedPlayers] : [];
  const mix = typeof shuffle === 'function' ? shuffle : ((arr) => arr);
  const humans = list.filter((p) => !p?.isAI);
  if (!isMultiplayer && humans.length === 1 && list.some((p) => p?.isAI)) {
    const human = humans[0];
    return [human, ...mix(list.filter((p) => p !== human))];
  }
  return mix(list);
}

function matchLogLines(events, actorId, players) {
  const ping = formatTurnPingSummary(events, { actorId, players }).split('\n');
  const flyover = flyoverAaLogLines(events, players).map((row) => row.line);
  const chrono = chronologicalCasualtyLines(events, players).map((row) => row.line);
  const body = [...flyover, ...chrono];
  let lines = ping;
  if (body.length) {
    const tail = ping.filter((line) => /Lost/.test(line) || /lost to/.test(line));
    lines = [...body, ...(tail.length ? tail : ['-No territories lost'])];
  }
  const notes = (events || [])
    .filter((ev) => ev && ev.undone !== true && ev.message && (
      ev.type === 'economy' || ev.type === 'partisans' || (ev.type === 'tech' && ev.starting === true)
    ))
    .map((ev) => String(ev.message));
  return notes.length ? lines.concat(notes) : lines;
}

export class GameState {
  constructor(setup, territories, continents) {
    this.setup = setup;
    this.territories = territories;
    this.continents = continents;
    this._continentCatalog = continents;
    this.gameMode = null;
    this.alliancesEnabled = false;
    this.teamsEnabled = false;
    // Optional. Missing on old saves; defaults match today's rules.
    this.gameOptions = normalizeGameOptions(null);
    // Additive. Old saves omit it and load as classic.
    this.mapId = CLASSIC_MAP_ID;

    this.players = [];
    this.currentPlayerIndex = 0;
    this.round = 1;
    this.phase = GAME_PHASES.LOBBY;
    this.turnPhase = SETUP_TURN_PHASE;

    // Territory state: { territoryName: { owner: playerId, isCapital: bool } }
    this.territoryState = {};

    // Units: { territoryName: [{ type, quantity, owner, moved?: bool }] }
    this.units = {};

    // Player resources: { playerId: { ipcs, hasPlacedCapital, capitalTerritory } }
    this.playerState = {};

    // Pending purchases for current turn: [{ type, quantity, territory }]
    this.pendingPurchases = [];

    // Territories with pending combat
    this.combatQueue = [];
    // Territories with a pending strategic bombing raid this combat phase.
    // Separate from combatQueue: the same land can have both.
    this.raidQueue = [];
    // Factory damage by territory name. Missing or 0 means undamaged.
    // Additive (no schema bump). Old saves omit it and load as {}.
    this.factoryDamage = {};

    // Movement history for current turn: [{ from, to, units }]
    this.moveHistory = [];
    // Flyover AA queued this move phase. Cleared when the phase ends.
    // Omitted from the save when empty. Old saves load as none.
    this.pendingFlyoverAa = [];
    // Moves at or below this index are locked after combat resolve / leaving
    // combat movement. Retreat still reads the full history (no combat math change).
    this.undoLockMoveCount = 0;

    // Air unit origins: { territory: { unitType: { origin: territoryName, distance: n } } }
    // Tracks where air units came from and how far they traveled for post-combat landing
    this.airUnitOrigins = {};

    // Territories friendly at turn start (for air landing - can only land in these)
    this.friendlyTerritoriesAtTurnStart = new Set();

    // Victory state
    this.gameOver = false;
    this.winner = null; // 'Allies', 'Axis', or player name
    this.winCondition = null;
    // Additive: New UX income Confirm preview. Classic _collectIncome unchanged.
    this.lastIncome = null;

    // Combat log for current round
    this.combatLog = [];

    // Persisted combat dice + force snapshots (additive, SCHEMA 11).
    // Bounded so Firestore docs stay small. Used to audit AA/combat soft-locks.
    this.combatTelemetry = [];

    // Tech research state: { playerId: { techTokens: n, unlockedTechs: [] } }
    this.playerTechs = {};
    // A rolled 6 that has not been chosen yet. Additive. Omitted when clear.
    this.pendingTechPick = null;
    // Fresh turn order after initial placement. Additive. False until that roll.
    this.playTurnOrderRolled = false;
    this.playTurnOrderLine = '';
    // One starting-tech roll. Omitted from the save until that roll happens.
    this.startingTechRolled = false;
    // Additive. Seats that already received their turn-1 Purchase grant.
    this.startingTechGranted = {};
    // Additive. Round in which each seat already rolled research dice.
    // Old saves omit it and load as {}. Schema stays 12.
    this.techRolledRound = {};
    // Additive. Battle Sphere categories already rolled this round.
    this.techRolledGroups = {};
    this._techBoughtThisTurn = {};
    // Additive. One Radio Deception placement per player. Omitted when empty.
    this.radioDeception = {};
    // Client-only. The seat this screen views as. Not serialized.
    this.localSeatId = null;

    // RISK cards: { playerId: [ 'infantry', 'cavalry', 'artillery', 'wild' ] }
    this.riskCards = {};
    // Per player: how many sets that seat has cashed. The ladder itself
    // is riskTradeCount, shared by every seat.
    this.cardTradeCount = {};
    // Additive (no schema bump). Old saves omit it and load as the sum
    // of cardTradeCount. _riskLadderExplicit is not serialized.
    this.riskTradeCount = 0;
    this._riskLadderExplicit = false;
    // Track if player has conquered a territory this turn (for Risk card award - one per turn)
    this.conqueredThisTurn = {};
    // Additive Set. Classic NCM validation does not read this (fail closed).
    this.capturedThisTurn = new Set();

    // Territories with amphibious assault this turn (for shore bombardment - only bombard with amphibious units)
    this.amphibiousTerritories = new Set();

    // Track amphibious assault details for naval combat dependency
    // Maps land territory to { seaZone, units: [{ type, quantity, owner }] }
    // If naval combat in seaZone is lost, these units are destroyed
    this.amphibiousAssaultDetails = {};

    // Track AA guns that have fired rockets this turn (Rockets tech)
    // Format: { 'territoryName': count } - how many AA guns at this territory have fired
    this.rocketsUsedThisTurn = {};

    // Pending air landings accumulated from all combats (processed at end of combat phase)
    // Format: [{ originTerritory, units: [{ id, type, quantity, landingOptions }] }]
    this.pendingAirLandings = [];

    // Placement history for undo: [{ territory, unitType, owner }]
    this.placementHistory = [];
    // In-memory last capital only (not in toJSON — SCHEMA 11).
    this._lastCapital = null;

    // Mobilization history for undo during MOBILIZE phase: [{ territory, unitType, owner, cost }]
    this.mobilizationHistory = [];

    // Initial setup state for Risk mode
    this.unitsToPlace = {}; // { playerId: [{ type, quantity }] }
    this.unitsPlacedThisRound = 0;
    this.unitsPlacedThisRoundOwnerId = null;
    this.placementRound = 0;

    // Multiplayer state
    this.isMultiplayer = false;
    // Local autosave identity. A stale write of an earlier phase in this
    // match is refused. Additive. Old saves omit it.
    this.localMatchId = newLocalMatchId();
    this.syncManager = null; // Reference to SyncManager for pushing state changes

    // Turn events for turn summary modal (multiplayer)
    // Tracks battles, territory captures, etc. for showing what happened during other players' turns
    this.turnEvents = [];
    // Per-seat turnEvents index at the start of that seat's current/last turn.
    // Additive. Old saves omit it; the ping bind then seeds from the live count.
    this.turnPingWindowStart = {};
    // Whole-match log in turn-ping shape, one section per player turn.
    this.matchLog = [];
    // Additive. Right-pane phase lines for every seat. Old saves omit it.
    this.phaseLog = [];
    this._phaseLogSeq = 0;
    // playerId -> round already paid. Stops a mid-turn rules change paying twice.
    this.lastIncomeRound = {};
    // Queued Industrial Espionage rolls. Schema 13. Old saves omit it.
    this.pendingEspionage = [];
    // targetId -> { round, lost, actorId, actorName }. Schema 13.
    this.espionageHits = {};
    // Ownership at the moment income was calculated for the current turn.
    this.incomeHoldingsSnapshot = null;
    // Conduct-combat round the desktop refresh should reopen.
    this.activeCombatSession = null;

    // Build lookups
    this.territoryByName = {};
    this.landTerritories = [];
    for (const t of territories) {
      this.territoryByName[t.name] = t;
      if (!t.isWater && !t.impassable) {
        this.landTerritories.push(t);
      }
    }

    this.continentByTerritory = {};
    for (const c of continents) {
      for (const tName of c.territories) {
        this.continentByTerritory[tName] = c;
      }
    }

    this._listeners = [];
    // Depth counter: auto-battle (and similar bursts) pause per-step notifies
    // so Firestore is not hammered; resume flushes a single notify.
    this._notifyPauseDepth = 0;

    // Individual ship tracking (for carriers/transports with cargo)
    this._shipIdCounter = 0;
  }

  // The first hull created for this move takes the load peeled off the source.
  _giveMovedLoad(stack, aircraft, cargo) {
    if (!stack) return;
    if (stack.type === 'carrier' && aircraft?.length) {
      stack.aircraft = [...(stack.aircraft || []), ...aircraft.splice(0)];
    }
    if (cargo?.length && (stack.type === 'transport' || (stack.type === 'cruiser' && isCargoHull(stack, this)))) {
      stack.cargo = [...(stack.cargo || []), ...cargo.splice(0)];
    }
  }

  // Ids are `${type}_${n}`. The counter is not saved. After a reload it
  // must continue past every hull already on the board, or the next
  // transport_1 collides with one that is already loaded.
  _syncShipIdCounter() {
    let max = Number(this._shipIdCounter) || 0;
    for (const stacks of Object.values(this.units || {})) {
      for (const unit of stacks || []) {
        const match = /_(\d+)$/.exec(String(unit?.id || ''));
        if (match) max = Math.max(max, Number(match[1]));
      }
    }
    this._shipIdCounter = max;
    return max;
  }

  // Generate unique ID for individual ship tracking
  _generateShipId(type) {
    this._syncShipIdCounter();
    this._shipIdCounter += 1;
    return `${type}_${this._shipIdCounter}`;
  }

  // A cargo hull is one ship. Quantity above 1, or an id stamped onto a
  // grouped stack, made the sea-zone panel show one transport while a
  // move took every hull in that stack.
  ensureSplitCargoHulls() {
    this._syncShipIdCounter();
    for (const name of Object.keys(this.units || {})) {
      const stacks = this.units[name];
      if (!Array.isArray(stacks)) continue;
      const next = [];
      for (const unit of stacks) {
        if (!unit) continue;
        const cargoHull = unit.type === 'transport'
          || (unit.type === 'cruiser' && isCargoHull(unit, this));
        const qty = Math.max(0, Number(unit.quantity) || 0);
        if (!cargoHull || qty <= 1) {
          next.push(unit);
          continue;
        }
        const cargoPool = Array.isArray(unit.cargo) ? unit.cargo.slice() : [];
        const airPool = Array.isArray(unit.aircraft) ? unit.aircraft.slice() : [];
        const cargoRoom = cargoLimitsForHull(this, unit).maxUnits;
        const airRoom = unit.type === 'carrier'
          ? carrierCapacity(this._unitDefs || this.unitDefs || {}, this, unit.owner)
          : 0;
        for (let i = 0; i < qty; i += 1) {
          const last = i === qty - 1;
          const hull = {
            type: unit.type,
            quantity: 1,
            owner: unit.owner,
            id: i === 0 && unit.id ? unit.id : this._generateShipId(unit.type || 'ship'),
            cargo: cargoPool.splice(0, last ? cargoPool.length : cargoRoom),
            aircraft: airPool.splice(0, last ? airPool.length : airRoom),
          };
          if (unit.moved) hull.moved = true;
          if (unit.movementUsed) hull.movementUsed = unit.movementUsed;
          if (unit.ledgerId && i === 0) hull.ledgerId = unit.ledgerId;
          next.push(hull);
        }
      }
      this.units[name] = next;
    }
    this.ensureUniqueShipIds();
  }

  // Two hulls that share an id are one selection key and one move target.
  // Keep the first. Give every later copy its own id.
  ensureUniqueShipIds() {
    this._syncShipIdCounter();
    const seen = new Set();
    for (const stacks of Object.values(this.units || {})) {
      for (const unit of stacks || []) {
        if (!unit?.id) continue;
        const id = String(unit.id);
        if (!seen.has(id)) {
          seen.add(id);
          continue;
        }
        unit.id = this._generateShipId(unit.type || 'ship');
        seen.add(String(unit.id));
      }
    }
  }

  // A hull at quantity 0 is already sunk. Factories stay so capture can
  // transfer them. Leaving a zero-quantity id on the board lets the next
  // consolidate or undo add to it and the ship comes back.
  _scrubDeadUnits() {
    for (const name of Object.keys(this.units || {})) {
      const stacks = this.units[name];
      if (!Array.isArray(stacks)) continue;
      this.units[name] = stacks.filter((unit) => {
        if (!unit?.type) return false;
        if (unit.type === 'factory') return true;
        return (Number(unit.quantity) || 0) > 0;
      });
    }
  }

  // Split a grouped ship into an individual ship with unique ID
  // Used when loading cargo onto a ship - that ship becomes individually tracked
  _individualizeShip(territory, shipType, playerId) {
    const units = this.units[territory] || [];

    // Find a grouped ship (no id, quantity > 0)
    const grouped = units.find(u =>
      u.type === shipType && u.owner === playerId && !u.id && u.quantity > 0
    );

    if (!grouped) return null;

    // Split off one ship with unique ID. Aircraft and cargo move with a
    // hull. The last hull takes whatever is left so a fighter is not
    // deleted with the empty group.
    grouped.quantity--;
    const airPool = Array.isArray(grouped.aircraft) ? grouped.aircraft : [];
    const cargoPool = Array.isArray(grouped.cargo) ? grouped.cargo : [];
    const lastHull = grouped.quantity <= 0;
    const takeAir = shipType === 'carrier'
      ? airPool.splice(0, lastHull ? airPool.length : carrierCapacity(this._unitDefs || this.unitDefs || {}, this, playerId))
      : [];
    const takesCargo = shipType === 'transport'
      || (shipType === 'cruiser' && isCargoHull({ type: 'cruiser', owner: playerId }, this));
    const cargoRoom = cargoLimitsForHull(this, { type: shipType, owner: playerId }).maxUnits;
    const takeCargo = takesCargo
      ? cargoPool.splice(0, lastHull ? cargoPool.length : cargoRoom)
      : [];
    grouped.aircraft = airPool;
    grouped.cargo = cargoPool;
    const individual = {
      type: shipType,
      quantity: 1,
      owner: playerId,
      id: this._generateShipId(shipType),
      aircraft: takeAir,
      cargo: takeCargo,
      moved: grouped.moved || false,
      movementUsed: grouped.movementUsed || 0
    };
    units.push(individual);

    if (grouped.quantity <= 0) {
      const idx = units.indexOf(grouped);
      if (idx >= 0) units.splice(idx, 1);
    }

    return individual;
  }

  // Get all individual ships (carriers/transports with cargo) in a territory
  getIndividualShips(territory, playerId, shipType = null) {
    const units = this.units[territory] || [];
    return units.filter(u => {
      if (u.owner !== playerId) return false;
      if (shipType && u.type !== shipType) return false;
      if (!u.id) return false; // Only individualized ships have IDs
      if (u.type !== 'carrier' && !isCargoHull(u, this)) return false;
      return true;
    });
  }

  // Get all ships (including grouped) with cargo info for UI
  getShipsWithCargo(territory, playerId, shipType = null) {
    const units = this.units[territory] || [];
    const result = [];

    for (const u of units) {
      if (u.owner !== playerId) continue;
      if (shipType && u.type !== shipType) continue;
      const cargoCruiser = u.type === 'cruiser'
        && isCargoHull(u, this)
        && (u.id || (u.cargo || []).length > 0);
      if (u.type !== 'carrier' && u.type !== 'transport' && !cargoCruiser) continue;

      if (u.id) {
        // Individual ship - add directly
        result.push({
          id: u.id,
          type: u.type,
          owner: u.owner,
          cargo: u.cargo || [],
          aircraft: u.aircraft || [],
          moved: u.moved || false
        });
      } else {
        // Grouped ships - expand to individual entries (without IDs)
        for (let i = 0; i < u.quantity; i++) {
          result.push({
            id: null,
            type: u.type,
            owner: u.owner,
            cargo: i === 0 ? (u.cargo || []) : [], // Only first gets shared cargo
            aircraft: i === 0 ? (u.aircraft || []) : [], // Only first gets shared aircraft
            moved: u.moved || false,
            groupIndex: i
          });
        }
      }
    }

    return result;
  }

  get currentPlayer() {
    return this.players[this.currentPlayerIndex];
  }

  getPlayerColor(playerId) {
    const player = this.players.find(p => p.id === playerId);
    return player ? player.color : '#888888';
  }

  getPlayerLightColor(playerId) {
    const player = this.players.find(p => p.id === playerId);
    return player ? player.lightColor : '#aaaaaa';
  }

  getPlayerFlag(playerId) {
    const player = this.players.find(p => p.id === playerId);
    return player?.flag || null;
  }

  getPlayer(playerId) {
    return this.players.find(p => p.id === playerId) || null;
  }

  // Initialize game based on mode
  initGame(mode, selectedPlayers, options = {}) {
    this.localMatchId = newLocalMatchId();
    const map = loadMapDecision(options.mapId);
    if (!map.ok) {
      const err = new Error(map.message || UNKNOWN_MAP_MESSAGE);
      err.code = map.code || 'unknown_map';
      err.mapId = map.raw;
      throw err;
    }
    this.mapId = map.mapId;
    this._adoptRegisteredBoard(this.mapId);
    resetLedgerIdSeq(0);
    this.gameMode = mode;
    this.alliancesEnabled = options.alliancesEnabled || (mode === 'classic');
    this.teamsEnabled = options.teamsEnabled || false;
    this.gameOptions = clampStartingUnitOptions(options.gameOptions, {
      startingIPCs: options.startingIPCs,
      teamsEnabled: this.teamsEnabled,
      maxPlayers: options.maxPlayers,
    });
    if (options.gameOptions && typeof options.gameOptions === 'object') {
      this.teamsEnabled = this.gameOptions.teams;
    }

    if (mode === 'classic') {
      this._initClassicMode(selectedPlayers);
    } else if (mode === 'risk') {
      this._initRiskMode(selectedPlayers, options);
    }

    stampFreshGameOptions(this, options.gameOptions);
    this._syncContinentIpcBonuses();
    this._ensureBoardTerritorySlots();
    this._notify();
    this._resetLedgerBaseline();
  }

  // Stamp each continent bonus from the host slider. An old save with no
  // slider keeps the catalog bonus copied from the map file.
  _syncContinentIpcBonuses() {
    const catalog = this._continentCatalog || this.continents || [];
    this.continents = continentsWithIpcBonus(catalog, this.gameOptions, this.territoryByName);
    this.continentByTerritory = {};
    for (const continent of this.continents || []) {
      for (const name of continent.territories || []) {
        this.continentByTerritory[name] = continent;
      }
    }
  }

  _resetLedgerBaseline() {
    ensureLedgerIds(this.units);
    this._ledgerUnits = indexBoard(this);
    this._ledgerIpc = ipcMapFromState(this);
    this._ledgerReady = true;
  }

  // ipcBefore is the map captured before this action's own IPC change.
  // Retreat passes includeDestroyed false so an aircraft that disappears
  // without a destroy line stays visible to the audit.
  _emitLedger(kind, fields = {}, { includeDestroyed = true } = {}) {
    try {
      if (!this._ledgerReady) this._resetLedgerBaseline();
      ensureLedgerIds(this.units);
      const ipcAfter = ipcMapFromState(this);
      const ipcBefore = fields.ipcBefore || this._ledgerIpc || ipcAfter;
      const now = indexBoard(this);
      const diff = diffUnitIndex(this._ledgerUnits || [], now);
      this._ledgerUnits = now;
      this._ledgerIpc = ipcAfter;
      emitGameEvent(kind, {
        gameState: this,
        territory: fields.territory ?? null,
        playerId: fields.playerId,
        payload: fields.payload || {},
        ledger: {
          ipcBefore,
          ipcAfter,
          unitsCreated: diff.created,
          unitsDestroyed: includeDestroyed ? diff.destroyed : [],
          unitsMoved: diff.moved,
        },
      });
    } catch (err) {
      try { console.warn('[ledger]', err?.message || err); } catch { /* ignore */ }
    }
  }

  // Check if two players are allies (same team or same alliance)
  areAllies(playerId1, playerId2) {
    const p1 = this.players.find(p => p.id === playerId1);
    const p2 = this.players.find(p => p.id === playerId2);
    if (!p1 || !p2) return false;

    // Check team membership first (team mode)
    if (this.teamsEnabled) {
      if (p1.teamId && p2.teamId && p1.teamId === p2.teamId) {
        return true;
      }
    }

    // Check alliance (classic alliance system)
    if (this.alliancesEnabled) {
      if (p1.alliance && p1.alliance === p2.alliance) {
        return true;
      }
    }

    return false;
  }

  // Get alliance for a player
  getAlliance(playerId) {
    const player = this.players.find(p => p.id === playerId);
    return player?.alliance || null;
  }

  _initClassicMode(selectedPlayers) {
    const classicData = this.setup.classic;
    const ordered = orderClassicPlayers(selectedPlayers, classicData.turnOrder);

    this.players = ordered.map((p, i) => ({
      ...p,
      turnOrder: i,
    }));

    // Set territory ownership from classic data
    for (const [territory, owner] of Object.entries(classicData.territoryOwners)) {
      this.territoryState[territory] = {
        owner: owner,
        isCapital: false,
      };
    }

    // Set unit placements from classic data
    for (const [territory, placements] of Object.entries(classicData.unitPlacements)) {
      this.units[territory] = placements.map(p => ({ ...p }));
    }

    // Chinese and ANZAC take only their listed lands, and only when seated.
    applyClassicSeatOwners(
      this.territoryState,
      this.units,
      this.players.map((player) => player.id),
    );

    // Initialize player state with starting PUs
    for (const p of this.players) {
      const factionData = classicData.factions.find(f => f.id === p.id);
      const extraIpc = classicExtraStartingPUs(p.id, this.territories);
      this.playerState[p.id] = {
        ipcs: extraIpc == null ? (factionData?.startingPUs || 0) : extraIpc,
        hasPlacedCapital: true,
        capitalTerritory: null,
      };
      this._ensurePlayerTechs(p.id);
    }

    this.phase = GAME_PHASES.PLAYING;
    this.currentPlayerIndex = 0;
    this.turnPhase = TURN_PHASES.DEVELOP_TECH;
    this.skipDevelopTechIfOff();
    this._maybeGrantStartingTech();
  }

  _ensureBoardTerritorySlots() {
    if (!Array.isArray(this.territories)) return;
    if (!this.units || typeof this.units !== 'object') this.units = {};
    for (const t of this.territories) {
      if (!t?.name) continue;
      if (!Array.isArray(this.units[t.name])) this.units[t.name] = [];
    }
  }

  _adoptRegisteredBoard(mapId) {
    const board = getBoard(mapId);
    if (!board?.territories) return false;
    this.territories = board.territories;
    if (board.continents) {
      this._continentCatalog = board.continents;
      this.continents = board.continents;
    }
    if (board.setup) this.setup = board.setup;
    this.territoryByName = {};
    this.landTerritories = [];
    for (const t of this.territories) {
      this.territoryByName[t.name] = t;
      if (!t.isWater && !t.impassable) this.landTerritories.push(t);
    }
    this._ensureBoardTerritorySlots();
    this._syncContinentIpcBonuses();
    return true;
  }

  _initPacificHistorical(selectedPlayers) {
    const scenario = this.setup?.pacific1940 || {};
    const order = this.setup?.turnOrder || [];
    const byId = new Map((selectedPlayers || []).map((player) => [player.id, player]));
    const ordered = [];
    for (const id of order) {
      if (byId.has(id)) ordered.push(byId.get(id));
    }
    for (const player of selectedPlayers || []) {
      if (!ordered.includes(player)) ordered.push(player);
    }
    this.players = ordered.map((player, index) => ({ ...player, turnOrder: index }));

    const tactical = this.gameOptions?.tacticalBombers === true;
    const owners = scenario.territoryOwners || {};
    for (const [territory, owner] of Object.entries(owners)) {
      const info = this.territoryByName[territory];
      if (!info || info.isWater || info.impassable) continue;
      this.territoryState[territory] = { owner, isCapital: false };
    }

    for (const [territory, placements] of Object.entries(scenario.unitPlacements || {})) {
      if (!this.territoryByName[territory]) continue;
      const units = [];
      for (const placement of placements || []) {
        let type = placement.type;
        if (type === 'tacticalBomber' && !tactical) type = 'fighter';
        const existing = units.find((unit) => unit.type === type && unit.owner === placement.owner);
        if (existing) existing.quantity += placement.quantity;
        else units.push({ type, quantity: placement.quantity, owner: placement.owner });
      }
      this.units[territory] = units;
    }

    const capitals = getMap('pacific')?.capitals || {};
    const factionRows = scenario.factions || [];
    for (const player of this.players) {
      const territory = capitals[player.id] || null;
      const faction = factionRows.find((row) => row.id === player.id);
      this.playerState[player.id] = {
        ipcs: faction?.startingPUs || 0,
        hasPlacedCapital: true,
        capitalTerritory: territory,
      };
      this.playerTechs[player.id] = { techTokens: 0, unlockedTechs: [] };
      this.riskCards[player.id] = [];
      this.cardTradeCount[player.id] = 0;
      if (territory && this.territoryState[territory]) {
        this.territoryState[territory].isCapital = true;
        const units = this.units[territory] || [];
        if (!units.some((unit) => unit.type === 'factory' && unit.owner === player.id)) {
          units.push({ type: 'factory', quantity: 1, owner: player.id });
        }
        this.units[territory] = units;
      }
      grantInitialGarrison(this, player.id);
    }

    this._stripDisabledUnitFamilies();

    this.phase = GAME_PHASES.PLAYING;
    this.turnPhase = TURN_PHASES.DEVELOP_TECH;
    this.currentPlayerIndex = 0;
    this._initFriendlyTerritoriesAtTurnStart();
    // Starting PUs are the opening bank. Do not add territory income on top.
    this._seedOpeningIncomeGuard();
    this.skipDevelopTechIfOff();
    this._maybeGrantStartingTech();
  }

  _initRiskMode(selectedPlayers, options = {}) {
    if (this.mapId === 'pacific' && this.gameOptions?.territorySetup === 'pacific1940') {
      this._initPacificHistorical(selectedPlayers);
      return;
    }
    const playerCount = selectedPlayers.length;

    // Lobby passes startingIPCs (default 80). A caller that omits both the
    // option and gameOptions keeps the player-count table.
    const explicitIPCs = (options.gameOptions && options.gameOptions.startingIPCs != null)
      ? this.gameOptions.startingIPCs
      : options.startingIPCs;
    const startingIPCs = explicitIPCs || STARTING_IPCS_BY_PLAYER_COUNT[playerCount] || 18;

    // Randomize player order for initial placement. Local 1-human + AI
    // seats the human first so opening Place Capital is that seat.
    const shuffledPlayers = orderRiskSetupSeats(selectedPlayers, {
      isMultiplayer: this.isMultiplayer === true,
      shuffle: (arr) => this._shuffleArray(arr),
    });

    this.players = shuffledPlayers.map((p, i) => ({
      ...p,
      turnOrder: i,
    }));

    // Initialize player state
    for (const p of this.players) {
      this.playerState[p.id] = {
        ipcs: startingIPCs,
        hasPlacedCapital: false,
        capitalTerritory: null,
      };

      // Initialize tech state
      this.playerTechs[p.id] = {
        techTokens: 0,
        unlockedTechs: [],
      };

      // Initialize RISK cards
      this.riskCards[p.id] = [];
      this.cardTradeCount[p.id] = 0;

      // Initialize units to place (deep copy). Standard army matches
      // RISK_STARTING_UNITS quantity for quantity.
      const pool = this._startingUnitPool();
      this.unitsToPlace[p.id] = [
        ...pool.land.map(u => ({ ...u })),
        ...pool.naval.map(u => ({ ...u })),
      ];
    }

    this.placementRound = 1;
    this.currentPlayerIndex = 0;
    if (this.gameOptions?.territorySetup === 'draft') {
      this._beginTerritoryDraft();
    } else {
      // Randomly assign territories
      this._assignTerritories();

      // Place 1 infantry on each territory
      this._placeStartingInfantry();

      this.phase = GAME_PHASES.CAPITAL_PLACEMENT;
    }
  }

  _beginTerritoryDraft() {
    const ids = this.players.map((player) => player.id);
    this.draft = {
      order: buildSnakeDraftOrder(ids, this.landTerritories.length),
      pickIndex: 0,
      picks: [],
    };
    this.phase = GAME_PHASES.TERRITORY_DRAFT;
    this.turnPhase = SETUP_TURN_PHASE;
    if (!this.draft.order.length) {
      this._completeTerritoryDraft();
      return;
    }
    this._syncDraftSeat();
  }

  _syncDraftSeat() {
    const id = this.draft?.order?.[this.draft.pickIndex];
    if (!id) return;
    const idx = this.players.findIndex((player) => player.id === id);
    if (idx >= 0) this.currentPlayerIndex = idx;
  }

  draftPickerId() {
    if (this.phase !== GAME_PHASES.TERRITORY_DRAFT || !this.draft) return null;
    return this.draft.order[this.draft.pickIndex] || null;
  }

  _draftStateUsable() {
    const draft = this.draft;
    const landCount = this.landTerritories.length;
    if (!draft || !Array.isArray(draft.order) || draft.order.length !== landCount) return false;
    const pickIndex = Number(draft.pickIndex);
    if (!Number.isInteger(pickIndex) || pickIndex < 0 || pickIndex > landCount) return false;
    return true;
  }

  // A stale push can drop `draft` while leaving phase and ownership. Seat
  // order is the player array, so the snake and the next picker come back
  // from the board. pickIndex is how many lands already have an owner.
  _rebuildDraftFromBoard() {
    const ids = (this.players || []).map((player) => player.id).filter(Boolean);
    const lands = this.landTerritories || [];
    const owned = lands.filter((territory) => territory?.name && this.getOwner(territory.name));
    this.draft = {
      order: buildSnakeDraftOrder(ids, lands.length),
      pickIndex: owned.length,
      picks: owned.map((territory) => ({
        playerId: this.getOwner(territory.name),
        territory: territory.name,
      })),
    };
    this._syncDraftSeat();
  }

  // One unowned land territory. Snake order lives in draft.order.
  pickDraftTerritory(territoryName) {
    if (this.phase !== GAME_PHASES.TERRITORY_DRAFT || !this.draft) return false;
    const expectedId = this.draftPickerId();
    if (!expectedId) return false;
    this._syncDraftSeat();
    if (this.currentPlayer?.id !== expectedId) return false;
    const territory = this.territoryByName[territoryName];
    if (!territory || territory.isWater) return false;
    if (this.getOwner(territoryName)) return false;

    this.territoryState[territoryName] = {
      owner: expectedId,
      isCapital: false,
    };
    this.units[territoryName] = [{
      type: 'infantry',
      quantity: 1,
      owner: expectedId,
    }];
    this.draft.picks.push({ playerId: expectedId, territory: territoryName });
    this.draft.pickIndex += 1;

    if (this.draft.pickIndex >= this.draft.order.length) {
      this._completeTerritoryDraft();
    } else {
      this._syncDraftSeat();
    }
    this._notify();
    return true;
  }

  chooseAiDraftTerritory(playerId, random = Math.random) {
    return chooseDraftTerritory(this, playerId, random);
  }

  _completeTerritoryDraft() {
    this.phase = GAME_PHASES.CAPITAL_PLACEMENT;
    this.turnPhase = SETUP_TURN_PHASE;
    this.currentPlayerIndex = 0;
    this.placementRound = 1;
    this.draft = undefined;
  }

  _assignTerritories() {
    const shuffled = [...this.landTerritories].sort(() => Math.random() - 0.5);

    let playerIndex = 0;
    for (const t of shuffled) {
      const player = this.players[playerIndex];
      this.territoryState[t.name] = {
        owner: player.id,
        isCapital: false,
      };
      playerIndex = (playerIndex + 1) % this.players.length;
    }
  }

  _placeStartingInfantry() {
    for (const [territoryName, state] of Object.entries(this.territoryState)) {
      this.units[territoryName] = [{
        type: 'infantry',
        quantity: 1,
        owner: state.owner,
      }];
    }
  }

  getOwner(territoryName) {
    return this.territoryState[territoryName]?.owner || null;
  }

  // New UX helper only. Classic combat-move / NCM still uses getOwner + isEnemy.
  isNcmFriendly(territoryName, playerId) {
    const owner = this.getOwner(territoryName);
    if (owner === playerId || this.areAllies(playerId, owner)) return true;
    return this.capturedThisTurn instanceof Set && this.capturedThisTurn.has(territoryName);
  }

  // What Collect Income adds. omitTerritories drops those lands and
  // any continent that needed them. The preview and the payout share this.
  incomePayout(playerId = this.currentPlayer?.id, { omitTerritories, owners } = {}) {
    if (!playerId) return { amount: 0, lines: [], capitalLost: false };
    const useSnapshot = owners && typeof owners === 'object';
    const ownerOf = (territory) => (useSnapshot ? (owners[territory] ?? null) : this.getOwner(territory));
    const capitalTerritory = this.playerState[playerId]?.capitalTerritory;
    const capitalHeld = !capitalTerritory || ownerOf(capitalTerritory) === playerId;
    if (!useSnapshot && !this.canCollectIncome(playerId)) {
      return {
        amount: 0,
        lines: [{ kind: 'capital', name: 'Capital lost', ipc: 0 }],
        capitalLost: true,
      };
    }
    if (useSnapshot && !capitalHeld) {
      return {
        amount: 0,
        lines: [{ kind: 'capital', name: 'Capital lost', ipc: 0 }],
        capitalLost: true,
      };
    }
    const omit = omitTerritories instanceof Set
      ? omitTerritories
      : new Set(omitTerritories || []);
    const capitalIpc = capitalIpcValue(this.gameOptions);
    const override = nonCapitalIpcOverride(this.gameOptions);
    const lines = [];
    let income = 0;

    const territories = useSnapshot
      ? Object.keys(owners)
      : Object.keys(this.territoryState || {});
    for (const territory of territories) {
      if (ownerOf(territory) !== playerId || omit.has(territory)) continue;
      if (territory === capitalTerritory) {
        income += capitalIpc;
        if (capitalIpc) lines.push({ kind: 'territory', name: territory, ipc: capitalIpc, capital: true });
        continue;
      }
      const cityIpc = cityStateIncome(this, playerId, territory);
      if (cityIpc != null) {
        income += cityIpc;
        if (cityIpc) lines.push({ kind: 'territory', name: territory, ipc: cityIpc, capital: false });
        continue;
      }
      const t = this.territoryByName[territory];
      let prod = 0;
      if (override != null) {
        if (t && !t.isWater) prod = override;
        else if (t && t.production) prod = t.production;
      } else if (t && t.production) {
        prod = t.production;
      }
      if (prod) {
        income += prod;
        lines.push({ kind: 'territory', name: territory, ipc: prod, capital: false });
      }
    }

    for (const continent of this.continents || []) {
      if (!this._controlsContinent(playerId, continent.name, omit, useSnapshot ? owners : null)) continue;
      const bonus = Number(continent.bonus) || 0;
      if (!bonus) continue;
      income += bonus;
      lines.push({ kind: 'bonus', name: continent.name, ipc: bonus });
    }
    return { amount: income, lines, capitalLost: false };
  }

  _controlsContinent(playerId, continentName, omit, owners = null) {
    const continent = (this.continents || []).find((c) => c.name === continentName);
    if (!continent) return false;
    const skip = omit instanceof Set ? omit : new Set();
    const ownerOf = (territory) => (owners ? (owners[territory] ?? null) : this.getOwner(territory));
    return continent.territories.every((t) => !skip.has(t) && ownerOf(t) === playerId);
  }

  _ownerSnapshot() {
    const owners = {};
    for (const [name, state] of Object.entries(this.territoryState || {})) {
      owners[name] = state?.owner ?? null;
    }
    return owners;
  }

  // Preview collect-income IPCs. Does not mutate.
  getCollectIncomeAmount(playerId = this.currentPlayer?.id) {
    return this.incomePayout(playerId).amount;
  }

  isCapital(territoryName) {
    return this.territoryState[territoryName]?.isCapital || false;
  }

  // Get effective IPC value for a territory (capitals are worth 10 IPCs)
  getEffectiveIpc(territoryName) {
    const t = this.territoryByName[territoryName];
    if (!t || t.isWater) return 0;

    if (this.isCapital(territoryName)) {
      return capitalIpcValue(this.gameOptions);
    }

    const holder = this.getOwner(territoryName);
    const cityIpc = cityStateIncome(this, holder, territoryName);
    if (cityIpc != null) return cityIpc;

    const override = nonCapitalIpcOverride(this.gameOptions);
    if (override != null) return override;
    return t.production || 0;
  }

  getFactoryDamage(territoryName) {
    return Math.max(0, Math.floor(Number(this.factoryDamage?.[territoryName]) || 0));
  }

  // Undamaged placement: factory output minus damage, minimum 0.
  // Output is the capital 20 / other 5 capacity, for the owner named here.
  getFactoryPlacementLimit(territoryName, ownerId = null) {
    const owner = ownerId || this.getOwner(territoryName);
    const output = factoryOutput(this, territoryName, owner);
    return undamagedPlacement(output, this.getFactoryDamage(territoryName));
  }

  // Get factory capacity for a territory (capital factory = 20, other factories = 5)
  // Returns null if no factory present
  getFactoryCapacity(territoryName) {
    const units = this.units[territoryName] || [];
    const factory = units.find(u => u.type === 'factory');
    if (!factory) return null;

    const owner = factory.owner || this.getOwner(territoryName);
    const city = cityStateFactoryBase(this, territoryName, owner);
    const base = city != null
      ? city
      : (this.isCapital(territoryName)
        ? factoryProductionLimit(territoryName, territoryName, this.gameOptions)
        : factoryProductionLimit(territoryName, null, this.gameOptions));
    return base + increasedProductionBonus(this, owner);
  }

  getCapital(playerId) {
    return this.playerState[playerId]?.capitalTerritory || null;
  }

  getConnections(territoryName) {
    const territory = this.territoryByName[territoryName];
    const baseConnections = territory?.connections || [];

    // Add land bridge connections
    const landBridgeConnections = [];
    for (const [t1, t2] of this.activeLandBridges()) {
      if (t1 === territoryName && !baseConnections.includes(t2)) {
        landBridgeConnections.push(t2);
      } else if (t2 === territoryName && !baseConnections.includes(t1)) {
        landBridgeConnections.push(t1);
      }
    }

    return [...baseConnections, ...landBridgeConnections];
  }

  // Get all territories reachable by air unit within movement range
  // Air units can fly over any terrain (land or water)
  getReachableTerritoriesForAir(fromTerritory, movementRange, playerId, isCombatMove = false) {
    const reachable = new Map(); // territory -> { distance, path }
    const visited = new Set();
    const queue = [{ territory: fromTerritory, distance: 0, path: [fromTerritory] }];

    while (queue.length > 0) {
      const { territory, distance, path } = queue.shift();

      if (visited.has(territory)) continue;
      visited.add(territory);

      // Don't add starting territory to results
      if (territory !== fromTerritory) {
        reachable.set(territory, { distance, path });
      }

      // Stop if we've reached max movement
      if (distance >= movementRange) continue;

      // Get all connections (including land bridges for air traversal)
      const connections = this.getConnections(territory);

      for (const conn of connections) {
        if (visited.has(conn)) continue;

        queue.push({
          territory: conn,
          distance: distance + 1,
          path: [...path, conn]
        });
      }
    }

    return reachable;
  }

  // Check if air unit can reach destination within movement range
  canAirUnitReach(fromTerritory, toTerritory, movementRange) {
    const reachable = this.getReachableTerritoriesForAir(fromTerritory, movementRange, null, false);
    return reachable.has(toTerritory);
  }

  // Calculate distance between two territories for air units (BFS shortest path)
  // Uses getConnections() which includes land bridges
  _calculateAirDistance(fromTerritory, toTerritory) {
    if (fromTerritory === toTerritory) return 0;

    const visited = new Set([fromTerritory]);
    const queue = [{ territory: fromTerritory, distance: 0 }];

    while (queue.length > 0) {
      const { territory, distance } = queue.shift();

      // Use getConnections to include land bridges
      const connections = this.getConnections(territory);

      for (const conn of connections) {
        if (conn === toTerritory) return distance + 1;
        if (!visited.has(conn)) {
          visited.add(conn);
          queue.push({ territory: conn, distance: distance + 1 });
        }
      }
    }

    return 999; // Unreachable
  }

  // Get valid landing territories for air unit after combat
  // IMPORTANT: Air units can ONLY land in territories that were friendly at the START of the turn
  getAirLandingOptions(territory, unitType, unitDefs, { allowFreshMove = false, remainingMovement: remainingOverride = null, movementUsed = null } = {}) {
    const player = this.currentPlayer;
    if (!player) return [];

    const unitDef = unitDefs[unitType];
    if (!unitDef?.isAir) return [];

    // Get origin tracking info - if no origin tracked, assume unit started here
    const originInfo = this.airUnitOrigins[territory]?.[unitType];
    // A failed path search stores 999. Treating that as "already flew the
    // whole map" left fighters with 0 landing range over open water.
    const rawDistance = originInfo?.distance || 0;
    let distanceTraveled = rawDistance >= 999 ? 0 : rawDistance;
    const stacks = (this.units[territory] || []).filter((unit) => (
      unit?.type === unitType && unit.owner === player.id && !unit.id && (Number(unit.quantity) || 0) > 0
    ));
    if (movementUsed != null && Number.isFinite(Number(movementUsed))) {
      distanceTraveled = Math.max(0, Number(movementUsed) || 0);
    } else if (stacks.length) {
      const spent = stacks.map((unit) => airStackSpent(unit, distanceTraveled)).filter((n) => n > 0);
      if (spent.length) distanceTraveled = Math.min(...spent);
    }
    // Apply Long Range Aircraft tech bonus (+2 movement for fighters and bombers)
    const hasLongRange = this.hasTech(player.id, 'longRangeAircraft');
    const baseMovement = unitDef.movement || 4;
    const totalMovement = hasLongRange ? baseMovement + 2 : baseMovement;
    const remainingMovement = remainingOverride != null && Number.isFinite(Number(remainingOverride))
      ? Math.max(0, Number(remainingOverride))
      : Math.max(0, totalMovement - distanceTraveled);
    const movedWithoutOrigin = !originInfo && (this.units[territory] || []).some((unit) => (
      unit.type === unitType && unit.owner === player.id && unit.moved
    ));

    // Moved aircraft with no origin must not be granted a fresh full move
    // in the landing picker (9.21.26.11 excess options). Automatic
    // phase-exit landing may still search, or those fighters only crash.
    const searchRange = distanceTraveled > 0
      ? remainingMovement
      : (movedWithoutOrigin && !allowFreshMove ? 0 : totalMovement);
    const reachable = this.getReachableTerritoriesForAir(territory, searchRange, player.id, false);
    const validLandings = [];

    // Debug logging for air landing issues
    if (reachable.size === 0) {
      console.warn(`Air landing: No reachable territories from ${territory} with range ${searchRange}`);
    }

    // Get territories that were friendly at turn start. Just-captured land
    // stays illegal even when the saved set is empty (9.21.26.07).

    // CRITICAL FIX: Also check the CURRENT territory (starting position) for carrier landing
    // getReachableTerritoriesForAir excludes the starting territory, but air units CAN land
    // on a carrier in the same sea zone they just attacked in
    const currentT = this.territoryByName[territory];
    const bomber = unitType === 'bomber';
    if (currentT?.isWater && !bomber) {
      const seaUnits = this.units[territory] || [];
      const carriers = seaUnits.filter(u => isLandingCarrier(this, u, player.id));
      const carrierDef = unitDefs.carrier;

      if (carrierDef && carriers.length > 0) {
        let capacity = 0;
        for (const carrier of carriers) {
          const aircraft = carrier.aircraft || [];
          capacity += carrierOpenSlots(carrier, unitDefs, this);
        }
        if (capacity > 0 && carrierDef.canCarry?.includes(unitType)) {
          validLandings.push({ territory: territory, distance: 0, isCarrier: true });
        }
      }
    }

    for (const [destName, info] of reachable) {
      // CRITICAL: Only allow landing in territories that were friendly at the START of the turn
      // Newly captured territories are NOT valid landing spots (unless using fallback)
      const wasFriendlyAtStart = wasFriendlyAtTurnStart(this, destName, player.id);

      // Skip if not friendly at turn start (unless it's a carrier which moves with the fleet)
      const destT = this.territoryByName[destName];

      if (destT?.isWater && !bomber) {
        // Carriers: check if there's a friendly carrier with capacity
        const seaUnits = this.units[destName] || [];
        const carriers = seaUnits.filter(u => isLandingCarrier(this, u, player.id));
        const carrierDef = unitDefs.carrier;

        if (carrierDef && carriers.length > 0) {
          // Check for capacity
          let capacity = 0;
          for (const carrier of carriers) {
            const aircraft = carrier.aircraft || [];
            capacity += carrierOpenSlots(carrier, unitDefs, this);
          }
          if (capacity > 0 && carrierDef.canCarry?.includes(unitType)) {
            validLandings.push({ territory: destName, distance: info.distance, isCarrier: true });
          }
        }
      } else if (wasFriendlyAtStart) {
        // Land territory - must have been friendly at turn start
        validLandings.push({ territory: destName, distance: info.distance, isCarrier: false });
      }
    }

    // Sort by distance (closest first)
    validLandings.sort((a, b) => a.distance - b.distance);

    return validLandings;
  }

  // Clear air unit origins for a territory (after landing resolution)
  clearAirUnitOrigins(territory) {
    delete this.airUnitOrigins[territory];
  }

  // Check if an air unit can land somewhere valid after moving from->to
  // Returns { canLand: boolean, remainingMovement: number }
  checkAirUnitCanLand(fromTerritory, toTerritory, unitType, unitDefs) {
    const player = this.currentPlayer;
    if (!player) return { canLand: false, remainingMovement: 0 };

    const unitDef = unitDefs[unitType];
    if (!unitDef?.isAir) return { canLand: true, remainingMovement: 0 };

    const totalMovement = unitDef.movement || 4;

    // Get current tracking info if the unit already moved
    const existingOrigin = this.airUnitOrigins[fromTerritory]?.[unitType];
    const previousDistance = existingOrigin?.distance || 0;

    // Calculate new distance
    const newDistance = this._calculateAirDistance(fromTerritory, toTerritory);
    const totalDistanceTraveled = previousDistance + newDistance;
    const remainingMovement = Math.max(0, totalMovement - totalDistanceTraveled);

    // The arrival hex itself is a landing when it was friendly at turn start
    // or already holds a friendly carrier. Just-captured land is not.
    const arrived = this.territoryByName[toTerritory];
    if (!arrived?.isWater && wasFriendlyAtTurnStart(this, toTerritory, player.id)) {
      return { canLand: true, remainingMovement };
    }
    if (arrived?.isWater) {
      const here = this.units[toTerritory] || [];
      const carriersHere = here.filter(u => isLandingCarrier(this, u, player.id));
      const carrierDef = unitDefs.carrier;
      if (carrierDef?.canCarry?.includes(unitType) && carriersHere.some((carrier) => {
        const aboard = carrier.aircraft || [];
        return carrierOpenSlots(carrier, unitDefs, this) > 0;
      })) {
        return { canLand: true, remainingMovement };
      }
    }

    const reachable = this.getReachableTerritoriesForAir(toTerritory, remainingMovement, player.id, false);

    for (const [destName] of reachable) {
      const destT = this.territoryByName[destName];

      if (destT?.isWater) {
        const seaUnits = this.units[destName] || [];
        const carriers = seaUnits.filter(u => isLandingCarrier(this, u, player.id));
        if (carriers.length > 0) {
          const carrierDef = unitDefs.carrier;
          if (carrierDef?.canCarry?.includes(unitType)) {
            return { canLand: true, remainingMovement };
          }
        }
      } else if (wasFriendlyAtTurnStart(this, destName, player.id)) {
        return { canLand: true, remainingMovement };
      }
    }

    return { canLand: false, remainingMovement };
  }

  // Get flight path for air unit (for validation and display)
  getAirFlightPath(fromTerritory, toTerritory, movementRange) {
    const reachable = this.getReachableTerritoriesForAir(fromTerritory, movementRange, null, false);
    const info = reachable.get(toTerritory);
    return info ? info.path : null;
  }

  // Get all territories reachable by sea unit within movement range
  // Sea units can only move through water territories
  getReachableTerritoriesForSea(fromTerritory, movementRange, playerId, isCombatMove = false) {
    const reachable = new Map(); // territory -> { distance, path }
    const visited = new Set();
    const queue = [{ territory: fromTerritory, distance: 0, path: [fromTerritory] }];

    while (queue.length > 0) {
      const { territory, distance, path } = queue.shift();

      if (visited.has(territory)) continue;
      visited.add(territory);

      const t = this.territoryByName[territory];
      if (!t) continue;

      // Can only move through water
      if (territory !== fromTerritory && !t.isWater) continue;

      // Hostile sea zone: any enemy unit (including transports) is a battle.
      // Origin is not hostile for pathing — you may still leave it.
      const hasEnemyFleet = territory !== fromTerritory
        && seaZoneHasEnemyForAirAttack(this, territory, playerId);

      // Don't add starting territory to results
      if (territory !== fromTerritory) {
        // In non-combat move, can't enter hostile sea zones
        if (!isCombatMove && hasEnemyFleet) {
          // Can't enter this zone, but don't stop search
        } else {
          reachable.set(territory, { distance, path });
        }
      }

      // Stop if we've reached max movement
      if (distance >= movementRange) continue;

      // Must stop on entering a hostile sea zone. Combat move used to path
      // through, so Confirm Attack could leave the ships uncommitted and a
      // later snapshot drew them back in the origin zone.
      if (hasEnemyFleet) continue;

      // Get all connections
      const connections = this.getConnections(territory);

      for (const conn of connections) {
        if (visited.has(conn)) continue;

        const connT = this.territoryByName[conn];
        // Only move to water territories
        if (!connT?.isWater) continue;
        // Panama canal is one sea step, and only for the player who controls Panama.
        if (!this.canalTransitAllowed(territory, conn, playerId)) continue;

        queue.push({
          territory: conn,
          distance: distance + 1,
          path: [...path, conn]
        });
      }
    }

    return reachable;
  }

  // Check if sea unit can reach destination within movement range
  canSeaUnitReach(fromTerritory, toTerritory, movementRange, playerId, isCombatMove) {
    const reachable = this.getReachableTerritoriesForSea(fromTerritory, movementRange, playerId, isCombatMove);
    return reachable.has(toTerritory);
  }

  // Get all territories reachable by land unit within movement range
  // Land units can only move through friendly/allied land territories (blitzing)
  // In combat move, can pass through friendly to reach enemy
  // In non-combat move, can only enter friendly/allied
  // BLITZ RULE: Units with movement > 1 can pass through UNDEFENDED enemy territories
  // (capturing them as they pass), allowing them to continue and attack
  getReachableTerritoriesForLand(fromTerritory, movementRange, playerId, isCombatMove = false, blitz = null) {
    const canBlitz = !blitz || blitz.canBlitz !== false;
    const allowReturn = blitz?.allowReturn === true;
    const reachable = new Map(); // territory -> { distance, path, blitzedTerritories }
    const visited = new Set();
    const queue = [{ territory: fromTerritory, distance: 0, path: [fromTerritory], blitzed: [] }];

    while (queue.length > 0) {
      const { territory, distance, path, blitzed } = queue.shift();

      if (visited.has(territory)) continue;
      visited.add(territory);

      const t = this.territoryByName[territory];
      if (!t) continue;

      // Can't pass through water (land units)
      if (territory !== fromTerritory && t.isWater) continue;

      // Check ownership for passability
      const owner = this.getOwner(territory);
      const isFriendly = owner === playerId;
      const isAllied = owner && this.areAllies(playerId, owner);
      const isEnemy = owner && owner !== playerId && !isAllied;

      // Check if enemy territory is undefended (can be blitzed)
      let isUndefended = false;
      if (isEnemy) {
        const units = this.units[territory] || [];
        const enemyUnits = units.filter(u => u.owner !== playerId && !this.areAllies(playerId, u.owner));
        isUndefended = enemyUnits.length === 0;
      }

      // Don't add starting territory to results
      if (territory !== fromTerritory) {
        // In combat move: can reach enemy territories as final destination
        // In non-combat move: can only reach friendly/allied
        if (isCombatMove || isFriendly || isAllied || !owner) {
          reachable.set(territory, { distance, path, blitzedTerritories: blitzed });
        }
      }

      // Stop if we've reached max movement
      if (distance >= movementRange) continue;

      // Can continue through friendly/allied territories
      // BLITZ: Also can continue through UNDEFENDED enemy territories (capturing them)
      // (movement must be > 1 for blitz, which is already implied by distance < movementRange)
      let canContinue = isFriendly || isAllied || !owner;
      let newBlitzed = [...blitzed];
      if (!canContinue && isEnemy && isUndefended && isCombatMove && canBlitz && territory !== fromTerritory) {
        // Blitz through this undefended enemy territory. Any enemy unit,
        // including an AA gun or a factory, leaves isUndefended false.
        canContinue = true;
        newBlitzed.push(territory);
        if (allowReturn && distance + 1 <= movementRange) {
          const cameFrom = path.length >= 2 ? path[path.length - 2] : fromTerritory;
          if (cameFrom && cameFrom !== territory && !reachable.has(cameFrom)) {
            reachable.set(cameFrom, {
              distance: distance + 1,
              path: [...path, cameFrom],
              blitzedTerritories: [...newBlitzed],
            });
          }
        }
      }
      if (territory !== fromTerritory && !canContinue) continue;

      // Get all connections (including land bridges)
      const connections = this.getConnections(territory);

      for (const conn of connections) {
        if (visited.has(conn)) continue;
        if (this.landBridgeBlocks(territory, conn, playerId)) continue;

        const connT = this.territoryByName[conn];
        // Skip water territories
        if (connT?.isWater) continue;

        queue.push({
          territory: conn,
          distance: distance + 1,
          path: [...path, conn],
          blitzed: newBlitzed
        });
      }
    }

    return reachable;
  }

  // Check if land unit can reach destination within movement range
  canLandUnitReach(fromTerritory, toTerritory, movementRange, playerId, isCombatMove, blitz = null) {
    const reachable = this.getReachableTerritoriesForLand(fromTerritory, movementRange, playerId, isCombatMove, blitz);
    return reachable.has(toTerritory);
  }

  // Get land unit path for validation and display (includes blitzed territories)
  getLandUnitPath(fromTerritory, toTerritory, movementRange, playerId, isCombatMove, blitz = null) {
    const reachable = this.getReachableTerritoriesForLand(fromTerritory, movementRange, playerId, isCombatMove, blitz);
    const info = reachable.get(toTerritory);
    return info ? { path: info.path, blitzedTerritories: info.blitzedTerritories || [] } : null;
  }

  // Get blitzed territories for a path
  getBlitzedTerritories(fromTerritory, toTerritory, movementRange, playerId, blitz = null) {
    const reachable = this.getReachableTerritoriesForLand(fromTerritory, movementRange, playerId, true, blitz);
    const info = reachable.get(toTerritory);
    return info?.blitzedTerritories || [];
  }

  // Movement still available to the fastest stack of this land type.
  // A stack that entered a defended territory has movementUsed set to its
  // maximum, so it contributes nothing.
  landMovementRemaining(territory, type, playerId, unitDef) {
    const max = (Number(unitDef?.movement) || 1) + statTechMoveBonus(this, playerId, type, unitDef);
    if (!landUnitTracksMovement(type, unitDef)) return max;
    const stacks = (this.units?.[territory] || []).filter((unit) => (
      unit?.type === type && unit.owner === playerId && !unit.id
    ));
    if (!stacks.length) return max;
    return stacks.reduce((best, unit) => (
      Math.max(best, max - (Number(unit.movementUsed) || 0))
    ), 0);
  }

  // The map's own land bridges, plus Classic's optional Pacific crossings.
  // Land bridges off drops that map's own pairs and nothing else.
  // Extra Pacific bridges is a separate Classic switch, off unless the
  // host turns it on. The added pairs are CLASSIC_EXTRA_PACIFIC_BRIDGES,
  // not Pacific's own fourteen. Each added pair is one step, the same as
  // the existing bridges. A pair is skipped when either territory is
  // missing or water on this board. Pacific's own list is not changed.
  activeLandBridges() {
    const own = this.gameOptions?.landBridges === false
      ? []
      : (getMap(this.mapId)?.landBridges || LAND_BRIDGES);
    if (!isClassicFamilyMap(this.mapId || CLASSIC_MAP_ID)) return own;
    if (this.gameOptions?.extraPacificBridges !== true) return own;
    const extras = [];
    for (const pair of CLASSIC_EXTRA_PACIFIC_BRIDGES) {
      const left = this.territoryByName?.[pair[0]];
      const right = this.territoryByName?.[pair[1]];
      if (!left || !right || left.isWater || right.isWater) continue;
      const already = own.some((row) => (
        (row[0] === pair[0] && row[1] === pair[1])
        || (row[0] === pair[1] && row[1] === pair[0])
      ));
      if (already) continue;
      extras.push(pair);
    }
    return extras.length ? own.concat(extras) : own;
  }

  hasLandBridge(t1Name, t2Name) {
    for (const [a, b] of this.activeLandBridges()) {
      if ((a === t1Name && b === t2Name) || (a === t2Name && b === t1Name)) {
        return true;
      }
    }
    return false;
  }

  // The sea zones a land bridge crosses: every zone on a shortest sea
  // route between a zone touching one end and a zone touching the other.
  // Kenya-Rhodesia–Madagascar is Mozambique only.
  // East Indies–Australia is East Indies Sea Zone and West Australia Sea Zone.
  // Australia–New Zealand is South Australia Sea Zone and New Zealand Sea Zone.
  // Brazil–French West Africa is South Brazil and West Africa only.
  // Hawaiian Islands–West US is Hawaii and West US only.
  // When two shortest routes have the same length, the drawn stroke
  // decides. Wake Island–Midway crosses North Pacific, not Hawaii, so a
  // warship in Hawaii Sea Zone blocks Wake–Hawaii and leaves Midway open.
  landBridgeSeaZones(t1Name, t2Name) {
    const key = t1Name < t2Name ? `${t1Name}|${t2Name}` : `${t2Name}|${t1Name}`;
    if (!this._bridgeZoneCache || this._bridgeZoneCacheFor !== this.territoryByName) {
      this._bridgeZoneCache = new Map();
      this._bridgeZoneCacheFor = this.territoryByName;
    }
    if (this._bridgeZoneCache.has(key)) return this._bridgeZoneCache.get(key);
    const override = landBridgeSeaZoneOverride(t1Name, t2Name);
    if (override) {
      const zones = override.filter((zone) => this.territoryByName?.[zone]?.isWater);
      this._bridgeZoneCache.set(key, zones);
      return zones;
    }
    const byName = this.territoryByName || {};
    const seaOf = (name) => (byName[name]?.connections || []).filter((c) => byName[c]?.isWater);
    const starts = seaOf(t1Name);
    const dist = new Map(starts.map((zone) => [zone, 0]));
    const parents = new Map();
    const queue = [...starts];
    while (queue.length) {
      const zone = queue.shift();
      for (const next of byName[zone]?.connections || []) {
        if (!byName[next]?.isWater) continue;
        if (!dist.has(next)) {
          dist.set(next, dist.get(zone) + 1);
          parents.set(next, [zone]);
          queue.push(next);
        } else if (dist.get(next) === dist.get(zone) + 1) {
          parents.get(next).push(zone);
        }
      }
    }
    const distances = (from) => {
      const out = new Map(from.map((zone) => [zone, 0]));
      const walk = [...from];
      while (walk.length) {
        const zone = walk.shift();
        for (const next of byName[zone]?.connections || []) {
          if (!byName[next]?.isWater || out.has(next)) continue;
          out.set(next, out.get(zone) + 1);
          walk.push(next);
        }
      }
      return out;
    };
    const fromLeft = dist;
    const fromRight = distances(seaOf(t2Name));
    let best = Infinity;
    for (const zone of seaOf(t2Name)) {
      if (fromLeft.has(zone)) best = Math.min(best, fromLeft.get(zone));
    }
    let zones = [];
    for (const [zone, d] of fromLeft) {
      if (fromRight.has(zone) && d + fromRight.get(zone) === best) zones.push(zone);
    }
    // Equal-length alternate routes must not share a blockade. Keep a
    // union zone only when the drawn crossing actually traverses it.
    // Shared-shore pairs (best 0) stay on the graph list: the Suez stroke
    // crosses the Red Sea, which does not block that land pair.
    if (best >= 1 && Number.isFinite(best)) {
      const ways = new Map(starts.map((zone) => [zone, 1]));
      const ordered = [...fromLeft.entries()].sort((a, b) => a[1] - b[1]);
      for (const [zone, d] of ordered) {
        if (d === 0) continue;
        let sum = 0;
        for (const prev of parents.get(zone) || []) sum += ways.get(prev) || 0;
        ways.set(zone, sum);
      }
      let pathCount = 0;
      for (const zone of seaOf(t2Name)) {
        if (fromLeft.get(zone) === best) pathCount += ways.get(zone) || 0;
      }
      if (pathCount > 1) {
        const stroke = landBridgeStrokeSeaZones(t1Name, t2Name, byName);
        if (stroke.length) {
          const allowed = new Set(stroke);
          const filtered = zones.filter((zone) => allowed.has(zone));
          if (filtered.length) zones = filtered;
        }
      }
    }
    this._bridgeZoneCache.set(key, zones);
    return zones;
  }

  // A blocked land bridge still exists for air. Land movement refuses a
  // hop that is not already in the territory's own connection list.
  // The optional land-bridge rule: an enemy warship in a sea zone that
  // bridge crosses blocks it. Own and allied ships never block. Transports
  // never block. A submarine still blocks unless the crossing player has
  // a destroyer in that zone. That destroyer does not clear any other
  // enemy warship.
  // Italian East Africa–Saudi Arabia is the exception that is always on:
  // any enemy naval unit other than a transport in the Red Sea Zone blocks
  // that one bridge, with no destroyer exception. Ships in the Red Sea
  // never block Syria Jordan–Anglo Sudan Egypt.
  landBridgeBlocks(t1Name, t2Name, playerId = this.currentPlayer?.id) {
    if (!this.hasLandBridge(t1Name, t2Name)) return false;
    if (isRedSeaArabiaBridge(t1Name, t2Name)) return this._redSeaArabiaBlocked(playerId);
    if (this.gameOptions?.landBridgeBlocking !== true) return false;
    const left = this.territoryByName?.[t1Name]?.connections || [];
    if (left.includes(t2Name)) return false;
    const right = this.territoryByName?.[t2Name]?.connections || [];
    if (right.includes(t1Name)) return false;
    const defs = this._unitDefs || this.unitDefs || null;
    return this.landBridgeSeaZones(t1Name, t2Name).some((zone) => {
      if (isSuezLandPair(t1Name, t2Name) && zone === SUEZ_RED_SEA) return false;
      return this._enemyFleetBlocksLandBridge(zone, playerId, defs);
    });
  }

  // Enemy naval units in the Red Sea Zone, other than transports, close
  // Italian East Africa–Saudi Arabia. Friendly and allied ships do not.
  // A submarine counts. A destroyer beside it does not reopen the bridge.
  _redSeaArabiaBlocked(playerId) {
    const defs = this._unitDefs || this.unitDefs || null;
    const isNaval = (type) => type !== 'transport'
      && (defs?.[type] ? !!defs[type].isSea : BRIDGE_BLOCKING_SHIPS.has(type));
    return (this.units?.[SUEZ_RED_SEA] || []).some((unit) => (
      isNaval(unit?.type)
      && (Number(unit.quantity) || 0) > 0
      && unit.owner
      && unit.owner !== playerId
      && !this.areAllies(playerId, unit.owner)
    ));
  }

  // Enemy warships in the bridge's own sea zone block it. Transports never
  // do. A submarine, including a submerged one, still blocks when other
  // enemy warships are absent, unless the crossing player has a destroyer
  // in that zone. That destroyer does not clear any other enemy warship.
  _enemyFleetBlocksLandBridge(zone, playerId, defs) {
    const isWarship = (type) => type !== 'transport'
      && (defs?.[type] ? !!defs[type].isSea : BRIDGE_BLOCKING_SHIPS.has(type));
    const stacks = this.units?.[zone] || [];
    const enemies = stacks.filter((unit) => (
      isWarship(unit?.type)
      && (Number(unit.quantity) || 0) > 0
      && unit.owner
      && unit.owner !== playerId
      && !this.areAllies(playerId, unit.owner)
    ));
    if (!enemies.length) return false;
    const isSub = (unit) => unit?.type === 'submarine';
    if (enemies.some((unit) => !isSub(unit))) return true;
    const moverDestroyer = stacks.some((unit) => (
      unit?.type === 'destroyer'
      && unit.owner === playerId
      && (Number(unit.quantity) || 0) > 0
    ));
    return !moverDestroyer;
  }

  // One movement. Uncontrolled transit is refused. Zones stay distinct.
  // Panama was already the Caribbean–West Panama hop, and only while the
  // mover owned Panama. A teammate now counts, the same test as Suez.
  // Suez is the existing Red Sea–East Mediteranean hop. Both land sides
  // must be held by the mover or by that mover's team.
  canalTransitAllowed(from, to, playerId = this.currentPlayer?.id) {
    const canal = canalForStep(canalsForMap(getMap(this.mapId)), from, to);
    if (!canal) return true;
    return this._canalLandsHeld(playerId, canal.lands || []);
  }

  _canalLandsHeld(playerId, names) {
    if (!playerId) return false;
    return names.every((name) => {
      const owner = this.getOwner(name);
      if (!owner) return false;
      return owner === playerId || this.areAllies(playerId, owner);
    });
  }

  _canalDeniedMessage(from, to) {
    const canal = canalForStep(canalsForMap(getMap(this.mapId)), from, to);
    const title = canal?.name
      || (canal?.id === 'suez' ? 'Suez Canal' : null)
      || (canal?.id === 'panama' ? 'Panama Canal' : null)
      || 'Canal';
    const lands = (canal?.lands || []).filter(Boolean);
    if (!lands.length) return `${title} requires control of the canal`;
    return `${title} requires control of ${lands.join(' and ')}`;
  }

  _stripDisabledUnitFamilies() {
    if (navalUnitsEnabled(this.gameOptions) && airUnitsEnabled(this.gameOptions)) return;
    for (const name of Object.keys(this.units || {})) {
      const next = [];
      for (const unit of this.units[name] || []) {
        if (!unitFamilyEnabled(this.gameOptions, unit?.type, null)) continue;
        if (!airUnitsEnabled(this.gameOptions) && Array.isArray(unit.aircraft)) {
          unit.aircraft = [];
        }
        next.push(unit);
      }
      this.units[name] = next;
    }
  }

  _familyPurchaseError(unitType, unitDef) {
    if (unitFamilyEnabled(this.gameOptions, unitType, unitDef)) return null;
    return unitDef?.isSea || unitType === 'transport' || unitType === 'submarine'
      ? 'Naval units are off'
      : 'Air units are off';
  }

  isWater(territoryName) {
    const territory = this.territoryByName[territoryName];
    return territory?.isWater || false;
  }

  getUnitsAt(territoryName) {
    return this.units[territoryName] || [];
  }

  getUnits(territoryName, playerId = null) {
    const units = this.units[territoryName] || [];
    if (playerId) {
      return units.filter(u => u.owner === playerId);
    }
    return units;
  }

  getIPCs(playerId) {
    return this.playerState[playerId]?.ipcs || 0;
  }

  getPlayerTerritories(playerId) {
    return Object.entries(this.territoryState)
      .filter(([_, state]) => state.owner === playerId)
      .map(([name, _]) => name);
  }

  controlsContinent(playerId, continentName) {
    const continent = this.continents.find(c => c.name === continentName);
    if (!continent) return false;
    return continent.territories.every(t => this.getOwner(t) === playerId);
  }

  getContinentBonuses(playerId) {
    const bonuses = [];
    for (const c of this.continents) {
      if (this.controlsContinent(playerId, c.name)) {
        bonuses.push({ name: c.name, bonus: c.bonus });
      }
    }
    return bonuses;
  }

  getAdjacentSeaZones(territoryName) {
    const territory = this.territoryByName[territoryName];
    if (!territory) return [];
    return territory.connections.filter(conn => {
      const t = this.territoryByName[conn];
      return t && t.isWater;
    });
  }

  // Place capital for current player (Risk mode)
  placeCapital(territoryName) {
    const player = this.currentPlayer;
    if (!player) return false;

    const state = this.territoryState[territoryName];
    if (!state || state.owner !== player.id) return false;

    state.isCapital = true;
    this.playerState[player.id].hasPlacedCapital = true;
    this.playerState[player.id].capitalTerritory = territoryName;

    // Auto-place AA gun and factory on capital
    const units = this.units[territoryName] || [];
    units.push({ type: 'aaGun', quantity: 1, owner: player.id });
    units.push({ type: 'factory', quantity: 1, owner: player.id });
    this.units[territoryName] = units;
    // This power's garrison lands with the capital, before the seat
    // advances and before that power deploys anything else. Do not hold
    // it until the initial deployment phase ends.
    grantInitialGarrison(this, player.id);

    // Remove factory from units to place (it's been auto-placed on capital)
    const unitsToPlace = this.unitsToPlace[player.id] || [];
    const factoryEntry = unitsToPlace.find(u => u.type === 'factory');
    const factoryTaken = !!(factoryEntry && factoryEntry.quantity > 0);
    if (factoryEntry) {
      factoryEntry.quantity = Math.max(0, factoryEntry.quantity - 1);
    }

    const lastCapital = {
      territory: territoryName,
      playerId: player.id,
      playerIndex: this.currentPlayerIndex,
      prevPhase: this.phase,
      factoryTaken,
    };

    // The log must name this seat. The index below is already the next seat.
    try { this.onCapitalPlaced?.(player, territoryName); } catch { /* the log must not block placement */ }

    // Advance to the next non-surrendered player
    let capGuard = 0;
    do {
      this.currentPlayerIndex++;
      if (this.currentPlayerIndex >= this.players.length) {
        this.currentPlayerIndex = 0;
        this.phase = GAME_PHASES.UNIT_PLACEMENT;
        this.turnPhase = SETUP_TURN_PHASE;
        this.unitsPlacedThisRound = 0;
        this.unitsPlacedThisRoundOwnerId = null;
        this.ensureInitialDeployPools();
      }
      capGuard++;
    } while (this.players[this.currentPlayerIndex]?.surrendered && capGuard < this.players.length);

    this._lastCapital = lastCapital;
    this._notify();
    this.autoSave(); // Persist setup progress — losing capitals to a closed tab is brutal
    return true;
  }

  canUndoLastCapital() {
    return !!this._lastCapital && (this.placementHistory || []).length === 0;
  }

  undoLastCapital() {
    const last = this._lastCapital;
    if (!last || (this.placementHistory || []).length > 0) return false;

    const units = this.units[last.territory] || [];
    const removeOne = (type) => {
      const entry = units.find(u => u.type === type && u.owner === last.playerId);
      if (!entry) return;
      const qty = Number(entry.quantity) || 1;
      if (qty <= 1) units.splice(units.indexOf(entry), 1);
      else entry.quantity = qty - 1;
    };
    removeOne('aaGun');
    removeOne('factory');
    removeOne(GARRISON);
    this.units[last.territory] = units;

    if (last.factoryTaken) {
      const pool = this.unitsToPlace[last.playerId] || [];
      const factory = pool.find(u => u.type === 'factory');
      if (factory) factory.quantity++;
      else pool.push({ type: 'factory', quantity: 1 });
      this.unitsToPlace[last.playerId] = pool;
    }

    const state = this.territoryState[last.territory];
    if (state) state.isCapital = false;
    if (this.playerState[last.playerId]) {
      this.playerState[last.playerId].hasPlacedCapital = false;
      this.playerState[last.playerId].capitalTerritory = null;
    }
    this.currentPlayerIndex = last.playerIndex;
    this.phase = last.prevPhase;
    this._lastCapital = null;
    this._notify();
    return true;
  }

  _startingUnitPool() {
    const resolved = resolvedStartingUnits(RISK_STARTING_UNITS, this.gameOptions);
    return stripDisabledUnitRows({
      land: resolved.land.map((row) => ({ ...row })),
      naval: resolved.naval.map((row) => ({ ...row })),
    }, this.gameOptions);
  }

  // A loaded capital or draft with an empty tray is a zero-unit start.
  // The clamped options are the standard army. Fill only seats that have
  // nothing left to place.
  _restoreEmptyOpeningTrays() {
    if (this.phase !== GAME_PHASES.CAPITAL_PLACEMENT && this.phase !== GAME_PHASES.TERRITORY_DRAFT) return;
    const pool = this._startingUnitPool();
    const rows = [...pool.land, ...pool.naval].map((row) => ({ type: row.type, quantity: row.quantity }));
    if (!rows.length) return;
    for (const player of this.players || []) {
      const have = this.unitsToPlace?.[player.id] || [];
      const total = have.reduce((sum, row) => sum + (Number(row.quantity) || 0), 0);
      if (total > 0) continue;
      this.unitsToPlace[player.id] = rows.map((row) => ({ ...row }));
    }
  }

  _buildStartingDeployPool({ factoryAlreadyPlaced = false } = {}) {
    const land = this._startingUnitPool().land.map((u) => ({ ...u }));
    if (factoryAlreadyPlaced) {
      const factory = land.find((u) => u.type === 'factory');
      if (factory) factory.quantity = 0;
    }
    return [
      ...land.filter((u) => u.quantity > 0),
      ...this._startingUnitPool().naval.map((u) => ({ ...u })),
    ];
  }

  // First UNIT_PLACEMENT wave with no land/air in the seat pool is a
  // deserialize / key miss — not "this faction has no land IPC."
  ensureInitialDeployPools() {
    if (this.phase !== GAME_PHASES.UNIT_PLACEMENT) return false;
    let restored = false;
    for (const [i, p] of (this.players || []).entries()) {
      const rows = resolvePlayerDeployPool(this.unitsToPlace, p.id, [p.name]);
      this.unitsToPlace[p.id] = rows;
      const isCurrentSeat = i === this.currentPlayerIndex;
      if (shouldRestoreStartingDeployPool({
        phase: this.phase,
        placementRound: this.placementRound || 1,
        placedThisRound: isCurrentSeat ? (this.unitsPlacedThisRound || 0) : 0,
        pool: rows,
        isCurrentSeat,
      })) {
        this.unitsToPlace[p.id] = this._buildStartingDeployPool({
          factoryAlreadyPlaced: !!this.playerState?.[p.id]?.hasPlacedCapital,
        });
        restored = true;
      }
    }
    if (restored) this._deployPoolRestored = true;
    return restored;
  }

  // Get units that current player still needs to place (Risk mode)
  getUnitsToPlace(playerId) {
    const player = this.players?.find((p) => p.id === playerId);
    return resolvePlayerDeployPool(this.unitsToPlace, playerId, [
      player?.name,
    ]);
  }

  // Check if player has units left to place.
  // When unitDefs is passed, unknown types (no def) do not count — they
  // cannot be placed and must not keep the pass locked.
  hasUnitsToPlace(playerId, unitDefs) {
    if (unitDefs) return countKnownUnitsToPlace(this.getUnitsToPlace(playerId), unitDefs) > 0;
    const units = this.getUnitsToPlace(playerId);
    return units.some(u => u.quantity > 0);
  }

  getKnownUnitsToPlace(playerId, unitDefs) {
    return knownUnitsToPlace(this.getUnitsToPlace(playerId), unitDefs);
  }

  // Get total unit count left to place
  getTotalUnitsToPlace(playerId, unitDefs) {
    if (unitDefs) return countKnownUnitsToPlace(this.getUnitsToPlace(playerId), unitDefs);
    const units = this.getUnitsToPlace(playerId);
    return units.reduce((sum, u) => sum + u.quantity, 0);
  }

  canFinishPlacementRound(playerId, unitDefs, { allowNavalSkip = false } = {}) {
    return canFinishPlacementRoundPred({
      placedThisRound: this.unitsPlacedThisRound || 0,
      limit: this.getUnitsPerRoundLimit(),
      remainingKnown: this.getTotalUnitsToPlace(playerId, unitDefs),
      hasPlaceable: this.hasPlaceableUnits(playerId, unitDefs),
      onlyNavalRemaining: onlyNavalRemaining(this.getUnitsToPlace(playerId), unitDefs),
      allowNavalSkip,
    });
  }

  // Check if player has any units that can actually be placed (have valid locations)
  hasPlaceableUnits(playerId, unitDefs) {
    const units = this.getUnitsToPlace(playerId);
    if (!units.some(u => u.quantity > 0)) return false;

    // B19: Done/skip leftover ships must not hand the seat straight back.
    if (this.playerState[playerId]?.skipLeftoverNaval
      && onlyNavalRemaining(units, unitDefs)) {
      return false;
    }

    // Get player's owned territories and valid sea zones
    const ownedTerritories = this.getPlayerTerritories(playerId);
    if (ownedTerritories.length === 0) return false;

    // Find valid sea zones (adjacent to owned coastal territories, not occupied by enemies)
    const validSeaZones = new Set();
    for (const tName of ownedTerritories) {
      const t = this.territoryByName[tName];
      if (!t || t.isWater) continue;
      for (const conn of t.connections) {
        const ct = this.territoryByName[conn];
        if (ct && ct.isWater) {
          // Check not occupied by enemy during setup
          const existingUnits = this.units[conn] || [];
          const enemyUnits = existingUnits.filter(u => u.owner !== playerId);
          if (enemyUnits.length === 0) {
            validSeaZones.add(conn);
          }
        }
      }
    }

    // Check each unit type
    for (const unitEntry of units) {
      if (unitEntry.quantity <= 0) continue;
      const def = unitDefs?.[unitEntry.type];
      if (!def) continue;

      // Land units: can place on owned territories
      if (def.isLand) return true;

      // Building units (factories): can place on owned land territories
      if (def.isBuilding) return true;

      // Naval units: can place on valid sea zones
      if (def.isSea && validSeaZones.size > 0) return true;

      // Air units: can place on owned territories OR on carriers in valid sea zones
      if (def.isAir) {
        // Can always place on owned land
        return true;
      }
    }

    return false;
  }

  // Final placement wave: everyone has at most one more than a full round
  // left (7 when the round cap is today's 6).
  isFinalPlacementRound() {
    if (!this.players) return false;
    const threshold = this.getUnitsPerRoundLimit() + 1;
    return this.players.every(p => this.getTotalUnitsToPlace(p.id) <= threshold);
  }

  // Units placed per setup round. Default 6. Host may choose 3–10.
  getUnitsPerRoundLimit() {
    const n = Number(this.gameOptions?.unitsPerRound);
    if (n >= 3 && n <= 10) return n;
    return 6;
  }

  // Place an initial unit during Risk setup (6-unit rounds)
  placeInitialUnit(territoryName, unitType, unitDefs) {
    const player = this.currentPlayer;
    if (!player) return { success: false, error: 'No current player' };

    // Setup-round cap (default 6; host option 3–10).
    const limit = this.getUnitsPerRoundLimit();
    if (this.unitsPlacedThisRound >= limit) {
      return { success: false, error: `You can only place up to ${limit} units per turn. Click "Done" to continue.` };
    }

    // Check if player has this unit to place
    const unitsToPlace = this.getUnitsToPlace(player.id);
    this.unitsToPlace[player.id] = unitsToPlace;
    const unitEntry = unitsToPlace.find(u => u.type === unitType && u.quantity > 0);
    if (!unitEntry) {
      return { success: false, error: `No ${unitType} available to place` };
    }

    const unitDef = unitDefs[unitType];
    if (!unitDef) return { success: false, error: 'Unknown unit type' };
    const familyError = this._familyPurchaseError(unitType, unitDef);
    if (familyError) return { success: false, error: familyError };

    // Validate placement location
    const capital = this.playerState[player.id]?.capitalTerritory;
    const territory = this.territoryByName[territoryName];
    if (!territory) return { success: false, error: 'Unknown territory' };

    // Naval units: can be placed on any sea zone adjacent to ANY owned coastal territory
    if (unitDef.isSea) {
      if (!territory.isWater) {
        return { success: false, error: 'Naval units must be placed on sea zones' };
      }
      const ownedCoastal = this.getPlayerTerritories(player.id).filter(tName => {
        const t = this.territoryByName[tName];
        return t && !t.isWater && t.connections.some(conn => {
          const ct = this.territoryByName[conn];
          return ct && ct.isWater;
        });
      });
      const validSeaZones = new Set();
      for (const coastal of ownedCoastal) {
        const t = this.territoryByName[coastal];
        for (const conn of t.connections) {
          const ct = this.territoryByName[conn];
          if (ct && ct.isWater) validSeaZones.add(conn);
        }
      }
      if (!validSeaZones.has(territoryName)) {
        return { success: false, error: 'Naval units must be placed on sea zones adjacent to your coastal territories' };
      }

      // During setup: prevent placing naval units in sea zones occupied by other players
      if (this.phase === GAME_PHASES.UNIT_PLACEMENT) {
        const existingUnits = this.units[territoryName] || [];
        const enemyUnits = existingUnits.filter(u => u.owner !== player.id);
        if (enemyUnits.length > 0) {
          return { success: false, error: 'Cannot place naval units in a sea zone occupied by another faction during setup' };
        }
      }
    } else {
      // Land/air units: check if can be placed
      const owner = this.getOwner(territoryName);
      const t = this.territoryByName[territoryName];

      // Check if placing on a sea zone with carrier (for fighters) or transport (for ground)
      if (t && t.isWater) {
        const seaUnits = this.units[territoryName] || [];

        if (unitDef.isAir) {
          const loaded = loadOneAirOntoCarrier(this, territoryName, unitType, player.id, unitDefs);
          if (!loaded.success) {
            return { success: false, error: loaded.error || 'No carrier with capacity to hold this aircraft' };
          }
          unitEntry.quantity--;
          // Track placement for undo (special carrier placement)
          this.placementHistory.push({
            territory: territoryName,
            unitType,
            owner: player.id,
            onCarrier: true,
          });
          this.unitsPlacedThisRound++;
          this.unitsPlacedThisRoundOwnerId = player.id;
          this._lastCapital = null;
          this._notify();
          return { success: true, unitsPlacedThisRound: this.unitsPlacedThisRound };
        } else if (unitDef.isLand) {
          // Ground units can be placed on transports
          const transports = orderedCargoHulls(seaUnits, player.id, this);
          const transportDef = unitDefs.transport;
          // Find transport with capacity. A cruiser with the tech holds 1.
          let placed = false;
          for (const transport of transports) {
            const currentCargo = transport.cargo || [];
            if (transportDef && this._canLoadOnTransport(currentCargo, unitType, player.id, transport)) {
              if (transportDef.canCarry?.includes(unitType)) {
                // Place on transport
                unitEntry.quantity--;
                transport.cargo = transport.cargo || [];
                transport.cargo.push({ type: unitType, owner: player.id });
                placed = true;
                break;
              }
            }
          }
          if (!placed) {
            return { success: false, error: 'No transport with capacity to hold this unit' };
          }
          // Track placement for undo (special transport placement)
          this.placementHistory.push({
            territory: territoryName,
            unitType,
            owner: player.id,
            onTransport: true,
          });
          this.unitsPlacedThisRound++;
          this.unitsPlacedThisRoundOwnerId = player.id;
          this._lastCapital = null;
          this._notify();
          return { success: true, unitsPlacedThisRound: this.unitsPlacedThisRound };
        } else {
          return { success: false, error: 'Cannot place this unit type on water' };
        }
      } else if (owner !== player.id) {
        return { success: false, error: 'Must place on your own territory' };
      }
    }

    // Place the unit on land territory
    unitEntry.quantity--;
    const units = this.units[territoryName] || [];
    const existing = units.find(u => u.type === unitType && u.owner === player.id);
    if (existing) {
      existing.quantity++;
    } else {
      units.push({ type: unitType, quantity: 1, owner: player.id });
    }
    this.units[territoryName] = units;

    // Track placement for undo
    this.placementHistory.push({
      territory: territoryName,
      unitType,
      owner: player.id,
    });

    this.unitsPlacedThisRound++;
    this.unitsPlacedThisRoundOwnerId = player.id;
    this._lastCapital = null;

    this._notify();
    return { success: true, unitsPlacedThisRound: this.unitsPlacedThisRound };
  }

  // Deploy N must place N. Pause notifies so a mid-batch re-render cannot
  // put Undo under the Deploy tap (B13/B18) or retarget the remaining drops.
  placeInitialUnitsBatch(territoryName, unitTypes, unitDefs) {
    const types = Array.isArray(unitTypes) ? unitTypes : [];
    const placed = [];
    const failed = [];
    this.pauseNotifications();
    try {
      for (const unitType of types) {
        const result = this.placeInitialUnit(territoryName, unitType, unitDefs);
        if (result?.success) placed.push(unitType);
        else failed.push({ unitType, error: result?.error || 'failed' });
      }
    } finally {
      this.resumeNotifications({ flush: true });
    }
    return {
      placed: placed.length,
      placedTypes: placed,
      requested: types.length,
      failed,
      territory: territoryName,
      unitsPlacedThisRound: this.unitsPlacedThisRound,
    };
  }

  // Undo last unit placement
  undoPlacement() {
    if (this.placementHistory.length === 0) return false;

    const player = this.currentPlayer;
    if (!player) return false;

    const lastPlacement = this.placementHistory.pop();
    if (lastPlacement.owner !== player.id) {
      // Shouldn't happen, but restore and return
      this.placementHistory.push(lastPlacement);
      return false;
    }

    // Handle carrier placement undo
    if (lastPlacement.onCarrier) {
      const seaUnits = this.units[lastPlacement.territory] || [];
      const carriers = seaUnits.filter(u => u.type === 'carrier' && u.owner === player.id);
      for (const carrier of carriers) {
        const aircraft = carrier.aircraft || [];
        const idx = aircraft.findIndex(a => a.type === lastPlacement.unitType && a.owner === player.id);
        if (idx >= 0) {
          aircraft.splice(idx, 1);
          break;
        }
      }
    // Handle transport placement undo
    } else if (lastPlacement.onTransport) {
      const seaUnits = this.units[lastPlacement.territory] || [];
      const transports = orderedCargoHulls(seaUnits, player.id, this);
      for (const transport of transports) {
        const cargo = transport.cargo || [];
        const idx = cargo.findIndex(c => c.type === lastPlacement.unitType && c.owner === player.id);
        if (idx >= 0) {
          cargo.splice(idx, 1);
          break;
        }
      }
    } else {
      // Remove unit from territory (normal placement)
      const units = this.units[lastPlacement.territory] || [];
      const unitEntry = units.find(u => u.type === lastPlacement.unitType && u.owner === player.id);
      if (unitEntry) {
        unitEntry.quantity--;
        if (unitEntry.quantity <= 0) {
          const idx = units.indexOf(unitEntry);
          units.splice(idx, 1);
        }
      }
    }

    // If it was a purchased unit, refund IPCs
    const ipcBefore = ipcMapFromState(this);
    if (lastPlacement.purchased && lastPlacement.cost) {
      this.playerState[player.id].ipcs += lastPlacement.cost;
      this._emitLedger('purchase', {
        playerId: player.id,
        ipcBefore,
        payload: { action: 'undoPlacement', ipcDelta: lastPlacement.cost },
      });
    } else {
      // If it was from starting units, restore to pool
      const unitsToPlace = this.getUnitsToPlace(player.id);
      this.unitsToPlace[player.id] = unitsToPlace;
      const poolEntry = unitsToPlace.find(u => u.type === lastPlacement.unitType);
      if (poolEntry) {
        poolEntry.quantity++;
      } else {
        unitsToPlace.push({ type: lastPlacement.unitType, quantity: 1 });
      }
    }
    // DEPLOYED is unitsPlacedThisRound. Undo must always drop it or the
    // next + looks like it vanished the restored unit (B15).
    this.unitsPlacedThisRound = Math.max(0, this.unitsPlacedThisRound - 1);

    this._notify();
    return true;
  }

  // Finish current player's placement round (6 units max, or all remaining)
  // unitDefs is optional but needed for accurate placeable check
  finishPlacementRound(unitDefs = null, { allowNavalSkip = false } = {}) {
    if (this.phase !== GAME_PHASES.UNIT_PLACEMENT) {
      return { ok: false, reason: 'wrong-phase' };
    }
    const player = this.currentPlayer;
    if (!player) return { ok: false, reason: 'no-player' };
    if (!this.canFinishPlacementRound(player.id, unitDefs, { allowNavalSkip })) {
      return { ok: false, reason: 'not-ready' };
    }
    if (allowNavalSkip && onlyNavalRemaining(this.getUnitsToPlace(player.id), unitDefs)) {
      if (!this.playerState[player.id]) this.playerState[player.id] = {};
      this.playerState[player.id].skipLeftoverNaval = true;
    }

    this.unitsPlacedThisRound = 0;
    this.unitsPlacedThisRoundOwnerId = null;
    this.turnPhase = this.phase === GAME_PHASES.PLAYING
      ? this.turnPhase
      : SETUP_TURN_PHASE;
    this.placementHistory = []; // Clear undo history for this round

    // Check if all players have finished placing - either no units left OR no placeable units
    const anyPlayerCanPlace = this.players.some(p => {
      if (p.surrendered) return false;
      const hasUnits = this.hasUnitsToPlace(p.id, unitDefs);
      if (!hasUnits) return false;
      if (unitDefs) {
        return this.hasPlaceableUnits(p.id, unitDefs);
      }
      return hasUnits;
    });

    if (!anyPlayerCanPlace) {
      // Placement is over. Roll a fresh order once for turn 1 onward.
      this._beginPlayFromPlacement();
    } else {
      // Advance to the next player who still has units to place, skipping fully-deployed
      // and surrendered players. Without this a fully-deployed player must manually click
      // "Next Player" every round even though they have nothing to place.
      let iterations = 0;
      do {
        this.currentPlayerIndex++;
        if (this.currentPlayerIndex >= this.players.length) {
          this.currentPlayerIndex = 0;
          this.placementRound++;
        }
        iterations++;
        const p = this.players[this.currentPlayerIndex];
        if (p.surrendered) continue;
        const hasUnits = this.hasUnitsToPlace(p.id, unitDefs);
        const canPlace = hasUnits && (!unitDefs || this.hasPlaceableUnits(p.id, unitDefs));
        if (canPlace) break;
        // Safety guard: anyPlayerCanPlace confirmed someone can place, so this loop
        // will always find a candidate within one full cycle.
      } while (iterations < this.players.length);
    }

    this._notify();
    this.autoSave(); // Persist deployment progress for hotseat resume
    return {
      ok: true,
      currentPlayerIndex: this.currentPlayerIndex,
      phase: this.phase,
    };
  }

  // Add unit to pending purchases (PURCHASE phase) - units placed during MOBILIZE
  // territory parameter specifies where the unit will be placed during mobilize
  addToPendingPurchases(unitType, unitDefs, territory = null) {
    if (!shouldShowPurchase(this.phase, this.turnPhase)) {
      return { success: false, error: 'Can only purchase during Purchase phase' };
    }
    const player = this.currentPlayer;
    if (!player) return { success: false, error: 'No current player' };

    const unitDef = unitDefs[unitType];
    if (!unitDef) return { success: false, error: 'Unknown unit type' };
    if (unitType === MECHANIZED_INFANTRY && !mechanizedInfantryEnabled(this.gameOptions)) {
      return { success: false, error: 'Mechanized infantry is not in this game' };
    }
    if (unitType === GARRISON || unitDef.unpurchasable) {
      return { success: false, error: 'Garrison cannot be purchased' };
    }
    const familyError = this._familyPurchaseError(unitType, unitDef);
    if (familyError) return { success: false, error: familyError };

    // Check mobilization capacity - cannot buy more units than we can place
    const capacity = this.getMobilizationCapacity(player.id);
    const currentPurchases = this.getPendingPurchaseCount(player.id);
    if (currentPurchases >= capacity) {
      const bonus = increasedProductionBonus(this, player.id);
      const capitalLimit = factoryProductionLimit('capital', 'capital', this.gameOptions) + bonus;
      const factoryLimit = factoryProductionLimit('factory', null, this.gameOptions) + bonus;
      return { success: false, error: `Mobilization capacity reached (${capacity} units max - capital: ${capitalLimit}, factories: ${factoryLimit} each)` };
    }

    // Apply industrial tech discount (-1 IPC, min 1)
    let cost = unitDef.cost;
    if (this.hasTech(player.id, 'industrialTech')) {
      cost = Math.max(1, cost - 1);
    }

    if (this.playerState[player.id].ipcs < cost) {
      return { success: false, error: 'Not enough IPCs' };
    }

    // Deduct IPCs
    const ipcBefore = ipcMapFromState(this);
    this.playerState[player.id].ipcs -= cost;

    // Add to pending purchases - track territory if specified (store actual cost paid)
    const existing = this.pendingPurchases.find(p =>
      p.type === unitType && p.owner === player.id && p.territory === territory
    );
    if (existing) {
      existing.quantity++;
    } else {
      this.pendingPurchases.push({ type: unitType, quantity: 1, owner: player.id, cost, territory });
    }

    this._notify();
    this._notePurchasesChanged();
    this._emitLedger('purchase', {
      territory: territory || null,
      playerId: player.id,
      ipcBefore,
      payload: {
        unitType,
        quantity: 1,
        ipcDelta: -cost,
        territory: territory || null,
      },
    });
    return { success: true };
  }

  // Remove unit from pending purchases (undo during PURCHASE phase)
  removeFromPendingPurchases(unitType, unitDefs) {
    const player = this.currentPlayer;
    if (!player) return { success: false, error: 'No current player' };

    const unitDef = unitDefs[unitType];
    if (!unitDef) return { success: false, error: 'Unknown unit type' };

    const existing = this.pendingPurchases.find(p => p.type === unitType && p.owner === player.id);
    if (!existing || existing.quantity <= 0) {
      return { success: false, error: 'No units to remove' };
    }

    // Refund IPCs (use stored cost which includes any tech discounts)
    const ipcBefore = ipcMapFromState(this);
    const refund = existing.cost || unitDef.cost;
    this.playerState[player.id].ipcs += refund;

    // Remove from pending
    existing.quantity--;
    if (existing.quantity <= 0) {
      const idx = this.pendingPurchases.indexOf(existing);
      this.pendingPurchases.splice(idx, 1);
    }

    this._notify();
    this._notePurchasesChanged();
    this._emitLedger('purchase', {
      playerId: player.id,
      ipcBefore,
      payload: { action: 'undoPurchase', unitType, ipcDelta: refund },
    });
    return { success: true };
  }

  // Undo the last pending purchase (one unit). Purchase + is undoable;
  // leaving the phase / passing the seat is not.
  undoLastPurchase(unitDefs) {
    if (!shouldShowPurchase(this.phase, this.turnPhase)) {
      return { success: false, error: 'Can only undo during purchase' };
    }
    const player = this.currentPlayer;
    if (!player) return { success: false, error: 'No current player' };
    const mine = (this.pendingPurchases || []).filter(p => p.owner === player.id && p.quantity > 0);
    if (mine.length === 0) return { success: false, error: 'No purchases to undo' };
    return this.removeFromPendingPurchases(mine[mine.length - 1].type, unitDefs);
  }

  // Get pending purchases for current player
  getPendingPurchases() {
    const player = this.currentPlayer;
    if (!player) return [];
    return this.pendingPurchases.filter(p => p.owner === player.id);
  }

  // Clear pending purchases (refund IPCs)
  clearPendingPurchases(unitDefs) {
    const player = this.currentPlayer;
    if (!player) return;

    const ipcBefore = ipcMapFromState(this);
    for (const purchase of this.pendingPurchases) {
      if (purchase.owner === player.id) {
        const unitDef = unitDefs[purchase.type];
        if (unitDef) {
          this.playerState[player.id].ipcs += unitDef.cost * purchase.quantity;
        }
      }
    }

    this.pendingPurchases = this.pendingPurchases.filter(p => p.owner !== player.id);
    this._notify();
    this._notePurchasesChanged();
    this._emitLedger('purchase', {
      playerId: player.id,
      ipcBefore,
      payload: { action: 'clearPurchases' },
    });
  }

  _notePurchasesChanged() {
    try { this.onPurchasesChanged?.(); } catch { /* the log must not block a buy */ }
  }

  // Mobilize a single pending unit to a territory (MOBILIZE phase)
  mobilizeUnit(unitType, territoryName, unitDefs, options = {}) {
    const player = this.currentPlayer;
    if (!player) return { success: false, error: 'No current player' };

    const unitDef = unitDefs[unitType];
    if (!unitDef) return { success: false, error: 'Unknown unit type' };

    // Check if we have this unit pending
    const pending = this.pendingPurchases.find(p => p.type === unitType && p.owner === player.id && p.quantity > 0);
    if (!pending) {
      return { success: false, error: 'No pending units of this type' };
    }

    const capital = this.playerState[player.id].capitalTerritory;

    // Validate placement location
    if (unitDef.isSea) {
      // Naval units: placed on sea zones adjacent to territories with factories.
      // The producing factory's cap is spent, and a shared sea zone must name
      // which factory (9.21.26.09 / 09b).
      if (!this.territoryByName[territoryName]?.isWater) {
        return { success: false, error: 'Naval units must be placed on sea zones adjacent to territories with factories' };
      }
      const validSeaZones = this._getValidNavalPlacementZones(player.id);
      if (!validSeaZones.has(territoryName)) {
        return { success: false, error: 'Naval units must be placed on sea zones adjacent to territories with factories' };
      }
      const resolved = resolveSeaMobilizeFactory(
        this, territoryName, player.id, options.sourceFactory || null,
      );
      if (!resolved.ok) {
        return {
          success: false,
          error: resolved.error,
          factories: resolved.factories,
          ambiguous: !!resolved.ambiguous,
        };
      }
      const limit = this.getFactoryPlacementLimit(resolved.factory, player.id);
      const used = factoryProductionUsed(this.mobilizationHistory, resolved.factory, player.id);
      if (used >= limit) {
        return { success: false, error: `Factory production limit reached (${limit} units per turn)` };
      }
      const cost = pending.cost || unitDef.cost;
      pending.quantity--;
      if (pending.quantity <= 0) {
        const idx = this.pendingPurchases.indexOf(pending);
        this.pendingPurchases.splice(idx, 1);
      }
      const units = this.units[territoryName] || [];
      const fresh = {
        type: unitType,
        quantity: 1,
        owner: player.id,
        ...(unitType === 'carrier' ? { aircraft: [], placedThisStep: true } : {}),
        ...(unitType === 'transport' ? { cargo: [] } : {}),
      };
      units.push(fresh);
      this.units[territoryName] = units;
      let placedHull = null;
      if (unitType === 'carrier' || unitType === 'transport') {
        placedHull = this._individualizeShip(territoryName, unitType, player.id);
      }
      let embarked = [];
      if (unitType === 'carrier') {
        const live = (this.units[territoryName] || []).find((unit) => unit?.placedThisStep);
        if (live) {
          individualizeCarrier(this, live);
          placedHull = live;
        }
        if (placedHull) delete placedHull.placedThisStep;
        delete fresh.placedThisStep;
        if (placedHull) {
          embarked = embarkWaitingAir(this, territoryName, placedHull, player.id, unitDefs);
        }
      }
      this.mobilizationHistory.push({
        territory: territoryName,
        unitType,
        owner: player.id,
        cost,
        sourceFactory: resolved.factory,
        ...(embarked.length && placedHull?.id ? { placedShipId: placedHull.id, embarked } : {}),
      });
      this._notePurchasesChanged();
      this._notify();
      return { success: true, sourceFactory: resolved.factory };
    } else if (unitDef.isAir && this.territoryByName[territoryName]?.isWater) {
      // 9.20.26.07 — fighters may mobilize onto a friendly carrier in a
      // factory-adjacent sea zone (same dests as new ships).
      if (!canPlaceAirOnCarrierInSeaZone(this, territoryName, unitType, player.id, unitDefs, {
        requireFactoryAdjacent: true,
      })) {
        return {
          success: false,
          error: 'Aircraft must be placed on a factory or a friendly carrier in a sea zone adjacent to a factory',
        };
      }
      const resolved = resolveSeaMobilizeFactory(
        this, territoryName, player.id, options.sourceFactory || null,
      );
      if (!resolved.ok) {
        return {
          success: false,
          error: resolved.error,
          factories: resolved.factories,
          ambiguous: !!resolved.ambiguous,
        };
      }
      const airLimit = this.getFactoryPlacementLimit(resolved.factory, player.id);
      const airUsed = factoryProductionUsed(this.mobilizationHistory, resolved.factory, player.id);
      if (airUsed >= airLimit) {
        return { success: false, error: `Factory production limit reached (${airLimit} units per turn)` };
      }

      const cost = pending.cost || unitDef.cost;
      pending.quantity--;
      if (pending.quantity <= 0) {
        const idx = this.pendingPurchases.indexOf(pending);
        this.pendingPurchases.splice(idx, 1);
      }

      const loaded = loadOneAirOntoCarrier(this, territoryName, unitType, player.id, unitDefs);
      if (!loaded.success) {
        const restore = this.pendingPurchases.find((p) => p.type === unitType && p.owner === player.id);
        if (restore) restore.quantity++;
        else {
          this.pendingPurchases.push({
            type: unitType,
            quantity: 1,
            owner: player.id,
            cost,
          });
        }
        return loaded;
      }

      this.mobilizationHistory.push({
        territory: territoryName,
        unitType,
        owner: player.id,
        cost,
        onCarrier: true,
        sourceFactory: resolved.factory,
      });
      this._notePurchasesChanged();
      this._notify();
      return { success: true };
    } else if (unitDef.isBuilding) {
      // Factories: placed on owned land territories without a factory
      // CRITICAL: Cannot place on territories captured this turn
      const owner = this.getOwner(territoryName);
      if (owner !== player.id) {
        return { success: false, error: 'Factories must be placed on your own territories' };
      }
      const t = this.territoryByName[territoryName];
      if (t?.isWater) {
        return { success: false, error: 'Factories cannot be placed on water' };
      }
      // Check if territory was owned at turn start (cannot place on newly captured territories)
      const friendlyAtStart = this.friendlyTerritoriesAtTurnStart || new Set();
      if (friendlyAtStart.size > 0 && !friendlyAtStart.has(territoryName)) {
        return { success: false, error: 'Factories cannot be placed on territories captured this turn' };
      }
      // Check if territory already has a factory
      const units = this.units[territoryName] || [];
      const hasFactory = units.some(u => u.type === 'factory');
      if (hasFactory) {
        return { success: false, error: 'Territory already has a factory' };
      }
    } else {
      // Land/air units: placed on territories with factories that existed at turn START
      // Newly built factories cannot accept units in the same turn (A&A rule)
      // Only use fallback if factoriesAtTurnStart was never initialized (old saves)
      const validFactories = (this.factoriesAtTurnStart instanceof Set)
        ? this.factoriesAtTurnStart
        : new Set(this._getFactoryTerritories(player.id));
      if (!validFactories.has(territoryName)) {
        return { success: false, error: 'Units must be placed on territories with factories (factories built this turn cannot accept units)' };
      }

      // Factory production limit check
      // Capital factories can produce 20 units per turn, non-capital 5 units
      const isCapitalFactory = territoryName === capital;
      const productionLimit = this.getFactoryPlacementLimit(territoryName, player.id);
      const unitsPlacedHere = factoryProductionUsed(
        this.mobilizationHistory, territoryName, player.id,
      );
      if (unitsPlacedHere >= productionLimit) {
        return { success: false, error: `Factory production limit reached (${productionLimit} units per turn for ${isCapitalFactory ? 'capital' : 'non-capital'} factories)` };
      }
    }

    // Place the unit
    const cost = pending.cost || unitDef.cost;
    pending.quantity--;
    if (pending.quantity <= 0) {
      const idx = this.pendingPurchases.indexOf(pending);
      this.pendingPurchases.splice(idx, 1);
    }

    const units = this.units[territoryName] || [];
    const existing = units.find(u => u.type === unitType && u.owner === player.id);
    if (existing) {
      existing.quantity++;
    } else {
      units.push({ type: unitType, quantity: 1, owner: player.id });
    }
    this.units[territoryName] = units;

    // Track for undo
    this.mobilizationHistory.push({
      territory: territoryName,
      unitType,
      owner: player.id,
      cost,
    });

    this._notePurchasesChanged();
    this._notify();
    return { success: true };
  }

  // Undo last mobilization (during MOBILIZE phase)
  undoMobilization(unitDefs) {
    if (this.turnPhase !== TURN_PHASES.MOBILIZE) {
      return { success: false, error: 'Can only undo during mobilize phase' };
    }

    if (this.mobilizationHistory.length === 0) {
      return { success: false, error: 'No placements to undo' };
    }

    const player = this.currentPlayer;
    if (!player) return { success: false, error: 'No current player' };

    const lastPlacement = this.mobilizationHistory.pop();
    if (lastPlacement.owner !== player.id) {
      // Shouldn't happen, but restore and return
      this.mobilizationHistory.push(lastPlacement);
      return { success: false, error: 'Cannot undo other player placements' };
    }

    if (Array.isArray(lastPlacement.embarked) && lastPlacement.embarked.length) {
      const seaUnits = this.units[lastPlacement.territory] || [];
      const hull = seaUnits.find((unit) => unit?.id && unit.id === lastPlacement.placedShipId)
        || seaUnits.find((unit) => unit?.type === 'carrier' && unit.owner === player.id);
      restoreWaitingAir(this, lastPlacement.territory, hull, lastPlacement.embarked, player.id);
      const live = this.units[lastPlacement.territory] || [];
      const idx = hull ? live.indexOf(hull) : -1;
      if (idx >= 0) live.splice(idx, 1);
    } else if (lastPlacement.onCarrier) {
      const seaUnits = this.units[lastPlacement.territory] || [];
      let removedCraft = false;
      for (const carrier of seaUnits) {
        if (carrier?.type !== 'carrier' || carrier.owner !== player.id) continue;
        const aircraft = carrier.aircraft || [];
        const idx = aircraft.findIndex((craft) => (
          craft?.type === lastPlacement.unitType
          && (craft.owner || player.id) === player.id
          && !craft.carrierWait
        ));
        if (idx >= 0) {
          aircraft.splice(idx, 1);
          removedCraft = true;
          break;
        }
      }
      if (!removedCraft) {
        unloadOneAirFromCarrier(this, lastPlacement.territory, lastPlacement.unitType, player.id);
      }
    } else {
      // Remove unit from territory
      const units = this.units[lastPlacement.territory] || [];
      const unitEntry = units.find(u => u.type === lastPlacement.unitType && u.owner === player.id);
      if (unitEntry) {
        unitEntry.quantity--;
        if (unitEntry.quantity <= 0) {
          const idx = units.indexOf(unitEntry);
          units.splice(idx, 1);
        }
      }
    }

    // Add back to pending purchases
    const existing = this.pendingPurchases.find(p =>
      p.type === lastPlacement.unitType && p.owner === player.id
    );
    if (existing) {
      existing.quantity++;
    } else {
      const unitDef = unitDefs[lastPlacement.unitType];
      this.pendingPurchases.push({
        type: lastPlacement.unitType,
        quantity: 1,
        owner: player.id,
        cost: lastPlacement.cost || unitDef?.cost || 0,
      });
    }

    const undonePlacement = {
      territory: lastPlacement.territory,
      unitType: lastPlacement.unitType,
      owner: lastPlacement.owner,
      quantity: 1,
    };
    try { this.onMobilizationUndone?.(undonePlacement); } catch { /* the log must not block the undo */ }
    this._notify();
    return { success: true, undonePlacement };
  }

  // Get territories with factories for a player
  _getFactoryTerritories(playerId) {
    const territories = [];
    const capital = this.playerState[playerId]?.capitalTerritory;
    if (capital) territories.push(capital);

    // Check for factory buildings
    for (const [terrName, units] of Object.entries(this.units)) {
      const hasFactory = units.some(u => u.type === 'factory' && u.owner === playerId);
      if (hasFactory && !territories.includes(terrName)) {
        territories.push(terrName);
      }
    }

    return territories;
  }

  // Calculate total mobilization capacity for a player.
  // Capital = 20 units, each additional factory = 5 units, minus damage.
  // When factoriesAtTurnStart is set, only those factories count. A factory
  // taken this turn cannot take units, so it cannot raise the buy cap.
  getMobilizationCapacity(playerId) {
    const capital = this.playerState[playerId]?.capitalTerritory;
    const atStart = this.factoriesAtTurnStart;
    const limitToStart = atStart instanceof Set && atStart.size > 0;
    const allowed = (name) => !limitToStart || atStart.has(name);
    let totalCapacity = 0;

    if (capital && this.getOwner(capital) === playerId && allowed(capital)) {
      totalCapacity += this.getFactoryPlacementLimit(capital, playerId);
    }

    for (const [terrName, units] of Object.entries(this.units)) {
      if (terrName === capital) continue;
      if (!allowed(terrName)) continue;
      if (this.getOwner(terrName) !== playerId) continue;
      const hasFactory = units.some(u => u.type === 'factory' && u.owner === playerId);
      if (hasFactory) {
        totalCapacity += this.getFactoryPlacementLimit(terrName, playerId);
      }
    }

    return totalCapacity;
  }

  // Units still unbought that this turn can place.
  purchaseHeadroom(playerId = this.currentPlayer?.id) {
    if (!playerId) return 0;
    return Math.max(0, this.getMobilizationCapacity(playerId) - this.getPendingPurchaseCount(playerId));
  }

  // How many more of this type the current IPCs and placement room allow.
  maxBuyable(unitType, unitDefs, playerId = this.currentPlayer?.id) {
    const def = unitDefs?.[unitType];
    if (!def || !playerId) return 0;
    const room = this.purchaseHeadroom(playerId);
    if (room <= 0) return 0;
    let cost = Number(def.cost) || 0;
    if (this.hasTech?.(playerId, 'industrialTech')) cost = Math.max(1, cost - 1);
    if (cost <= 0) return room;
    const ipcs = Math.max(0, Math.floor(Number(this.getIPCs(playerId)) || 0));
    return Math.max(0, Math.min(room, Math.floor(ipcs / cost)));
  }

  // Optional repair during Purchase. 1 IPC per damage point. Owner only.
  repairFactoryDamage(territoryName, points = 1) {
    if (this.phase !== GAME_PHASES.PLAYING || this.turnPhase !== TURN_PHASES.PURCHASE) {
      return { success: false, error: 'Factories are repaired during Purchase' };
    }
    const player = this.currentPlayer;
    if (!player) return { success: false, error: 'No current player' };
    if (this.getOwner(territoryName) !== player.id) {
      return { success: false, error: 'Only the owner can repair this factory' };
    }
    const owned = ownedFactoryNames(this, player.id);
    if (!owned.includes(territoryName)) {
      return { success: false, error: 'No factory there' };
    }
    const damage = this.getFactoryDamage(territoryName);
    if (damage <= 0) return { success: false, error: 'Factory is not damaged' };
    const requested = Math.max(0, Math.floor(Number(points) || 0));
    const affordable = Math.max(0, Math.floor(Number(this.getIPCs(player.id)) || 0));
    const spend = Math.min(requested, damage, affordable);
    if (spend <= 0) return { success: false, error: 'Not enough IPCs' };
    const cost = repairCost(spend);
    const ipcsBefore = Math.max(0, Math.floor(Number(this.getIPCs(player.id)) || 0));
    const ipcBefore = ipcMapFromState(this);
    this.playerState[player.id].ipcs -= cost;
    const ipcsAfter = Math.max(0, Math.floor(Number(this.getIPCs(player.id)) || 0));
    this._emitLedger('purchase', {
      territory: territoryName,
      playerId: player.id,
      ipcBefore,
      payload: {
        territory: territoryName,
        repairSpend: cost,
        ipcsBefore,
        ipcsAfter,
      },
    });
    const next = damage - spend;
    if (!this.factoryDamage || typeof this.factoryDamage !== 'object') this.factoryDamage = {};
    if (next > 0) this.factoryDamage[territoryName] = next;
    else delete this.factoryDamage[territoryName];
    this._notePurchaseLog(repairFactoryLogLine(territoryName, cost), {
      territory: territoryName,
      amount: cost,
    });
    this._notify();
    return {
      success: true,
      repaired: spend,
      cost,
      damage: this.getFactoryDamage(territoryName),
      placeable: this.getFactoryPlacementLimit(territoryName, player.id),
    };
  }

  // AI: repair enough damage that combat units can be placed, leaving
  // IPCs to buy those units. Aims at five units a turn when it can.
  repairIfNothingCanBePlaced(playerId = this.currentPlayer?.id) {
    let repaired = 0;
    let last = { success: true, repaired: 0 };
    let guard = 0;
    while (guard++ < 12) {
      const rows = ownedFactoryNames(this, playerId).map((name) => ({
        name,
        output: factoryOutput(this, name, playerId),
        damage: this.getFactoryDamage(name),
        placeable: this.getFactoryPlacementLimit(name, playerId),
      }));
      let unitCost = 3;
      if (this.hasTech?.(playerId, 'industrialTech')) unitCost = 2;
      const choice = aiRepairChoice(rows, this.getIPCs(playerId), { unitCost });
      if (!choice) break;
      last = this.repairFactoryDamage(choice.territory, choice.points);
      if (!last?.success) break;
      repaired += Number(last.repaired) || 0;
    }
    return { ...last, success: last?.success !== false, repaired };
  }

  // Factory AA, then one die per surviving bomber (two with Heavy Bombers).
  // `rolls` is an optional scripted sequence: AA faces first, then damage faces.
  resolveStrategicRaid(territory, _unitDefs = {}, { rolls } = {}) {
    const player = this.currentPlayer;
    if (!player) return { resolved: false, error: 'No current player' };
    this._diceBattle = { territory, battleRound: 1 };
    const queue = Array.isArray(rolls) ? rolls.slice() : null;
    const factoryOwner = this.getOwner(territory);
    const aaNeed = aaGunDefendValue(this, factoryOwner);
    const take = (kind) => {
      if (queue) return Number(queue.shift()) || 0;
      if (kind === 'aa') {
        return this._rollDie({
          context: 'aa', unit: 'factory', side: 'defender', need: aaNeed, playerSeat: factoryOwner,
        });
      }
      return this._rollDie({ context: 'raid', unit: 'bomber', side: 'attacker', need: null });
    };

    const stacks = (this.units[territory] || []).filter((unit) => (
      unit.owner === player.id
      && unit.type === 'bomber'
      && unit.raid === true
      && (Number(unit.quantity) || 0) > 0
    ));
    const bomberCount = stacks.reduce((sum, unit) => sum + (Number(unit.quantity) || 0), 0);
    const aaRolls = [];
    for (let i = 0; i < bomberCount; i += 1) aaRolls.push(take('aa'));
    let toRemove = countAaHits(aaRolls, aaNeed);
    const hits = toRemove;
    for (const stack of stacks) {
      if (toRemove <= 0) break;
      const lose = Math.min(stack.quantity, toRemove);
      stack.quantity -= lose;
      toRemove -= lose;
    }
    this.units[territory] = (this.units[territory] || []).filter((unit) => (Number(unit.quantity) || 0) > 0);

    const survivors = (this.units[territory] || []).filter((unit) => (
      unit.owner === player.id && unit.type === 'bomber' && unit.raid === true
    ));
    const survivorCount = survivors.reduce((sum, unit) => sum + (Number(unit.quantity) || 0), 0);
    const diceEach = bomberDicePerSurvivor(this.hasTech(player.id, 'heavyBombers'));
    const damageRolls = [];
    for (let i = 0; i < survivorCount * diceEach; i += 1) damageRolls.push(take('damage'));

    const owner = this.getOwner(territory);
    const victimIpcsBefore = Math.max(0, Math.floor(Number(this.getIPCs(owner)) || 0));
    const output = factoryOutput(this, territory, owner);
    const cap = maxFactoryDamage(output);
    const hasFactory = (this.units[territory] || []).some((unit) => unit.type === 'factory');
    const rolled = hasFactory ? sumDice(damageRolls) : 0;
    const applied = hasFactory
      ? applyFactoryDamage(this.getFactoryDamage(territory), rolled, cap)
      : { applied: 0, excess: rolled, next: this.getFactoryDamage(territory) };
    if (!this.factoryDamage || typeof this.factoryDamage !== 'object') this.factoryDamage = {};
    if (hasFactory && applied.next > 0) this.factoryDamage[territory] = applied.next;
    else if (hasFactory) delete this.factoryDamage[territory];

    for (const stack of this.units[territory] || []) {
      if (stack.owner === player.id && stack.type === 'bomber' && stack.raid === true) {
        stack.raided = true;
        delete stack.raid;
      }
    }
    this.raidQueue = (this.raidQueue || []).filter((name) => name !== territory);

    const victimIpcsAfter = Math.max(0, Math.floor(Number(this.getIPCs(owner)) || 0));
    const raidLedger = {
      territory,
      attackerOwner: player.id,
      damageDealt: applied.applied,
      victimIpcsBefore,
      victimIpcsAfter,
    };
    this._diceBattle = null;
    this._emitLedger('combat', {
      territory,
      playerId: player.id,
      ipcBefore: ipcMapFromState(this),
      payload: raidLedger,
    });
    this.logCombat({
      territory,
      attacker: player.name || player.id,
      defender: owner,
      attackerId: player.id,
      defenderId: owner || null,
      winner: 'attacker',
      attackerLosses: hits,
      defenderLosses: 0,
      raid: true,
      raidDamage: applied.applied,
      ...raidLedger,
    });
    this._notify();
    return {
      resolved: true,
      territory,
      aaRolls,
      hits,
      damageRolls,
      survivors: survivorCount,
      cap,
      output,
      placeable: undamagedPlacement(output, applied.next),
      ...applied,
    };
  }

  // Get current pending purchase count for a player
  getPendingPurchaseCount(playerId) {
    return this.pendingPurchases
      .filter(p => p.owner === playerId)
      .reduce((sum, p) => sum + (p.quantity || 1), 0);
  }

  // Get valid sea zones for naval unit placement
  _getValidNavalPlacementZones(playerId) {
    const validZones = new Set();
    const factoryTerritories = this._getFactoryTerritories(playerId);

    for (const terrName of factoryTerritories) {
      const t = this.territoryByName[terrName];
      if (!t) continue;

      // Find adjacent sea zones
      for (const conn of t.connections || []) {
        const ct = this.territoryByName[conn];
        if (ct && ct.isWater) {
          validZones.add(conn);
        }
      }
    }

    return validZones;
  }

  // Legacy method - kept for initial deployment phase
  purchaseUnit(unitType, territoryName, unitDefs) {
    const player = this.currentPlayer;
    if (!player) return false;

    const unitDef = unitDefs[unitType];
    if (!unitDef) return false;
    if (unitType === 'tacticalBomber' && !tacticalBombersEnabled(this.gameOptions)) return false;
    if (unitType === MECHANIZED_INFANTRY && !mechanizedInfantryEnabled(this.gameOptions)) return false;
    if (unitType === GARRISON || unitDef.unpurchasable) return false;
    if (this._familyPurchaseError(unitType, unitDef)) return false;

    const cost = unitDef.cost;
    if (this.playerState[player.id].ipcs < cost) return false;

    const capital = this.playerState[player.id].capitalTerritory;

    if (unitDef.isSea) {
      // During unit placement, allow placement on any sea adjacent to ANY owned coastal territory
      const ownedCoastal = this.getPlayerTerritories(player.id).filter(tName => {
        const t = this.territoryByName[tName];
        return t && !t.isWater && t.connections.some(conn => {
          const ct = this.territoryByName[conn];
          return ct && ct.isWater;
        });
      });
      const validSeaZones = new Set();
      for (const coastal of ownedCoastal) {
        const t = this.territoryByName[coastal];
        for (const conn of t.connections) {
          const ct = this.territoryByName[conn];
          if (ct && ct.isWater) validSeaZones.add(conn);
        }
      }
      if (!validSeaZones.has(territoryName)) return false;
    } else {
      // Land/air units can only be placed at capital during purchase
      if (territoryName !== capital) return false;
    }

    const ipcBefore = ipcMapFromState(this);
    this.playerState[player.id].ipcs -= cost;

    const units = this.units[territoryName] || [];
    const existing = units.find(u => u.type === unitType && u.owner === player.id);
    if (existing) {
      existing.quantity++;
    } else {
      units.push({ type: unitType, quantity: 1, owner: player.id });
    }
    this.units[territoryName] = units;

    // Track for undo
    this.placementHistory.push({
      territory: territoryName,
      unitType,
      owner: player.id,
      purchased: true,
      cost,
    });

    this._notify();
    this._emitLedger('purchase', {
      territory: territoryName,
      playerId: player.id,
      ipcBefore,
      payload: { action: 'placePurchase', unitType, territory: territoryName, ipcDelta: -cost },
    });
    return true;
  }

  finishPlacement() {
    this.currentPlayerIndex++;
    if (this.currentPlayerIndex >= this.players.length) {
      this._beginPlayFromPlacement();
    }
    this._notify();
  }

  // Initial deployment keeps its own order. The first playing turn uses a
  // new shuffle, stored on the players array so reload and rejoin do not
  // roll again. Historical setups that never place units do not call this.
  _beginPlayFromPlacement() {
    this._rerollPlayTurnOrder();
    this.phase = GAME_PHASES.PLAYING;
    this.turnPhase = TURN_PHASES.DEVELOP_TECH;
    this._initFriendlyTerritoriesAtTurnStart();
    this._seedOpeningIncomeGuard();
    this.skipDevelopTechIfOff();
    this._maybeGrantStartingTech();
    notePhaseSnapshot(this);
  }

  _rerollPlayTurnOrder() {
    if (this.playTurnOrderRolled) return;
    const seated = [];
    const out = [];
    for (const player of this.players || []) {
      if (player?.surrendered) out.push(player);
      else seated.push(player);
    }
    this._shuffleArray(seated);
    this.players = [...seated, ...out].map((player, index) => ({
      ...player,
      turnOrder: index,
    }));
    this.currentPlayerIndex = 0;
    let guard = 0;
    while (this.players[this.currentPlayerIndex]?.surrendered && guard < this.players.length) {
      this.currentPlayerIndex = (this.currentPlayerIndex + 1) % this.players.length;
      guard += 1;
    }
    this.playTurnOrderRolled = true;
    const names = this.players.filter((player) => !player?.surrendered).map((player) => player.name);
    this.playTurnOrderLine = `Turn order: ${names.join(', ')}`;
    this.turnEvents.push({
      type: 'turn_order',
      round: Number(this.round) || 1,
      message: this.playTurnOrderLine,
      order: names.slice(),
      timestamp: 0,
    });
  }

  // A player is out of play if they surrendered, or are fully eliminated
  // (no territories and no units anywhere, including carried aircraft/cargo).
  // Out-of-play players keep their slot in the players array so saved games and
  // colors stay stable, but they never get a turn again — otherwise a wiped-out
  // player who never logs back in would stall a multiplayer game forever.
  _isOutOfPlay(player) {
    if (!player) return false;
    if (player.surrendered) return true;

    const ownsTerritory = Object.values(this.territoryState).some(s => s.owner === player.id);
    if (ownsTerritory) return false;

    for (const units of Object.values(this.units)) {
      for (const u of units) {
        if (u.owner === player.id && (u.quantity || 1) > 0) return false;
        if (u.aircraft?.some(a => a.owner === player.id)) return false;
        if (u.cargo?.some(c => c.owner === player.id)) return false;
      }
    }
    return true;
  }

  nextTurn() {
    // Turn cycle only exists inside PLAYING. Setup must use
    // finishPlacementRound / placeCapital. An unguarded call during
    // unit_placement leaves phase as unit_placement and sets
    // turnPhase to develop_tech — the V2.73 dump combo.
    if (this.phase !== GAME_PHASES.PLAYING) {
      console.warn(`nextTurn() ignored: game phase is '${this.phase}', not playing`);
      return;
    }
    const endingId = this.currentPlayer?.id;
    this._settleCarrierWait(endingId);
    const partisanLines = spawnPartisans(this, endingId);
    if (partisanLines.length) {
      try { this._rebuildMatchLog(); } catch { /* the log must not block the turn */ }
      for (const message of partisanLines) {
        try { this.onEconomyLog?.(message); } catch { /* the panel may be absent */ }
      }
    }
    respawnOriginalGarrison(this, this.currentPlayer?.id);
    clearRaidedForTurnEnd(this.units);
    clearParadropForTurnEnd(this.units);

    // Advance to the next player still in the game
    let advanceGuard = 0;
    do {
      this.currentPlayerIndex++;
      if (this.currentPlayerIndex >= this.players.length) {
        // End of a full round. Classic victory stays on capital capture.
        if (!this.gameOver && getMap(this.mapId)?.victoryMode === 'pacificVC') {
          applyPacificRoundVictory(this);
        }
        this.currentPlayerIndex = 0;
        this.round++;
        // Clear combat log at start of new round
        this.clearCombatLog();
      }
      advanceGuard++;
    } while (this._isOutOfPlay(this.players[this.currentPlayerIndex]) && advanceGuard < this.players.length);

    // Last player standing wins (everyone else surrendered or was eliminated)
    if (!this.gameOver) {
      const alive = this.players.filter(p => !this._isOutOfPlay(p));
      if (alive.length === 1) {
        this.gameOver = true;
        this.winner = alive[0].name;
        this.winCondition = 'Last player standing';
      }
    }
    // Reset turn state - start with tech development phase
    this.turnPhase = TURN_PHASES.DEVELOP_TECH;
    this.unitsPlacedThisRound = 0;
    this.unitsPlacedThisRoundOwnerId = null;
    this.pendingPurchases = [];
    this.combatQueue = [];
    this.moveHistory = [];
    this.pendingFlyoverAa = [];
    this._flyoverPlan = null;
    this.undoLockMoveCount = 0;
    this.placementHistory = [];
    this.mobilizationHistory = []; // Reset mobilization undo history for new turn
    this.airUnitOrigins = {}; // Reset air unit tracking for new turn
    this.capturedThisTurn = new Set();

    // Track territories that are friendly at the START of this turn (for air landing)
    this._initFriendlyTerritoriesAtTurnStart();

    // Reset per-turn state
    this.amphibiousTerritories = new Set();
    this.amphibiousAssaultDetails = {};
    this.rocketsUsedThisTurn = {};
    this.pendingAirLandings = [];

    // Reset conquered flag for Risk card (one card per turn)
    const player = this.currentPlayer;
    if (player) {
      this.conqueredThisTurn[player.id] = false;
    }
    this._clearMovedFlags();
    // IPCs for the turn that is starting, before Develop Tech.
    this.uiGesture = null;
    this.uiGestureActive = false;
    this.beginTurnIncome();
    this._sweepDeadEspionage();
    this._resolvePendingEspionageFor(this.currentPlayer);
    this.notePhaseLogTurnStart();
    this.skipDevelopTechIfOff();
    this._maybeGrantStartingTech();
    this._notify();
    this.autoSave(); // Auto-save after each turn
    emitGameEvent('phase', {
      gameState: this,
      payload: { action: 'turnStart', round: this.round },
    });
    notePhaseSnapshot(this);
  }

  // Helper: populate friendly territories at turn start (for air landing validation)
  _initFriendlyTerritoriesAtTurnStart() {
    const player = this.currentPlayer;
    this.friendlyTerritoriesAtTurnStart = new Set();
    this.factoriesAtTurnStart = new Set();
    if (player) {
      for (const [terrName, state] of Object.entries(this.territoryState)) {
        if (state.owner === player.id || this.areAllies(player.id, state.owner)) {
          this.friendlyTerritoriesAtTurnStart.add(terrName);
        }
      }
      // Track factories at turn start for mobilization rules
      const factories = this._getFactoryTerritories(player.id);
      for (const terrName of factories) {
        this.factoriesAtTurnStart.add(terrName);
      }
    }
  }

  // Check if a phase should be skipped (nothing to do)
  _shouldSkipPhase(phase) {
    const player = this.currentPlayer;
    if (!player) return false;

    switch (phase) {
      case TURN_PHASES.COMBAT:
        // Skip if no combats and no strategic bombing raids are pending
        this._detectCombats();
        return this.combatQueue.length === 0 && (this.raidQueue || []).length === 0;

      case TURN_PHASES.MOBILIZE:
        // Skip if nothing was purchased
        return this.pendingPurchases.length === 0;

      default:
        return false;
    }
  }

  hasRolledTechThisTurn(playerId) {
    if (!playerId) return false;
    const round = Number(this.round) || 1;
    if (Number(this.techRolledRound?.[playerId]) === round) return true;
    return this._techRolledRound?.[playerId] === this.round;
  }

  hasRolledTechGroupThisTurn(playerId, groupId) {
    if (!playerId || !groupId) return false;
    if (!battleSphereEnabled(this.gameOptions)) return this.hasRolledTechThisTurn(playerId);
    const round = Number(this.round) || 1;
    const row = this.techRolledGroups?.[playerId];
    return Number(row?.round) === round && Array.isArray(row.groups) && row.groups.includes(groupId);
  }

  _markTechRolled(playerId) {
    if (!playerId) return;
    const round = Number(this.round) || 1;
    if (!this._techRolledRound) this._techRolledRound = {};
    this._techRolledRound[playerId] = this.round;
    if (!this.techRolledRound) this.techRolledRound = {};
    this.techRolledRound[playerId] = round;
  }

  _markTechGroupRolled(playerId, groupId) {
    if (!playerId) return;
    if (!battleSphereEnabled(this.gameOptions) || !groupId) {
      this._markTechRolled(playerId);
      return;
    }
    const round = Number(this.round) || 1;
    if (!this.techRolledGroups) this.techRolledGroups = {};
    const prev = this.techRolledGroups[playerId];
    const groups = Number(prev?.round) === round && Array.isArray(prev.groups) ? prev.groups.slice() : [];
    if (!groups.includes(groupId)) groups.push(groupId);
    this.techRolledGroups[playerId] = { round, groups };
    if (!this.mustRollTechDice(playerId)) this._markTechRolled(playerId);
  }

  _ensurePlayerTechs(playerId) {
    if (!playerId) return null;
    if (!this.playerTechs[playerId]) {
      this.playerTechs[playerId] = { techTokens: 0, unlockedTechs: [] };
    }
    const row = this.playerTechs[playerId];
    if (!Array.isArray(row.unlockedTechs)) row.unlockedTechs = [];
    row.techTokens = Math.max(0, Math.floor(Number(row.techTokens) || 0));
    if (battleSphereEnabled(this.gameOptions)) {
      row.techTokensByGroup = normalizeTechTokensByGroup(row.techTokensByGroup);
      const grouped = techTokensByGroupTotal(row.techTokensByGroup);
      if (grouped > 0) row.techTokens = grouped;
    }
    return row;
  }

  techTokensFor(playerId, groupId = null) {
    const row = this._ensurePlayerTechs(playerId);
    if (!row) return 0;
    if (!battleSphereEnabled(this.gameOptions)) return row.techTokens;
    if (!groupId) {
      const grouped = techTokensByGroupTotal(row.techTokensByGroup);
      return grouped > 0 ? grouped : row.techTokens;
    }
    return Math.max(0, Math.floor(Number(row.techTokensByGroup[groupId]) || 0));
  }

  _legacyTechTokens(playerId) {
    const row = this._ensurePlayerTechs(playerId);
    if (!row || !battleSphereEnabled(this.gameOptions)) return 0;
    if (techTokensByGroupTotal(row.techTokensByGroup) > 0) return 0;
    return row.techTokens;
  }

  // Dice a category roll may use. A selected Battle Sphere group never
  // borrows another category's dice or the seat total. Old saves that
  // still store only a scalar count put that count on the first open group.
  techDiceForRoll(playerId, groupId = null) {
    if (!playerId) return 0;
    if (!battleSphereEnabled(this.gameOptions)) return this.techTokensFor(playerId);
    if (!groupId || !BATTLE_SPHERE_GROUP_IDS.includes(groupId)) return 0;
    const grouped = this.techTokensFor(playerId, groupId);
    if (grouped > 0) return grouped;
    const legacy = this._legacyTechTokens(playerId);
    if (legacy <= 0) return 0;
    const host = firstSelectableBattleSphereGroup(this.getAvailableTechs(playerId, null));
    // No open tree left: leftover scalar dice still have to roll so the
    // phase can end. Otherwise only the host category may use them.
    if (!host || groupId === host) return legacy;
    return 0;
  }

  mustRollTechDice(playerId = this.currentPlayer?.id) {
    if (!playerId || this.gameOptions?.techAcquisition === 'buy' || this.gameOptions?.techAcquisition === 'none') return false;
    this._ensurePlayerTechs(playerId);
    if (battleSphereEnabled(this.gameOptions)) {
      if (this._legacyTechTokens(playerId) > 0 && !this.hasRolledTechThisTurn(playerId)) return true;
      return BATTLE_SPHERE_GROUP_IDS.some((groupId) => (
        this.techTokensFor(playerId, groupId) > 0 && !this.hasRolledTechGroupThisTurn(playerId, groupId)
      ));
    }
    return this.techTokensFor(playerId) > 0 && !this.hasRolledTechThisTurn(playerId);
  }

  _techBoughtBook(playerId) {
    const round = Number(this.round) || 1;
    if (!this._techBoughtThisTurn) this._techBoughtThisTurn = {};
    const row = this._techBoughtThisTurn[playerId];
    if (!row || row.round !== round) {
      this._techBoughtThisTurn[playerId] = {
        round,
        classic: 0,
        groups: { air: 0, naval: 0, land: 0, economy: 0 },
      };
    }
    return this._techBoughtThisTurn[playerId];
  }

  techDiceBoughtThisTurn(playerId, groupId = null) {
    const book = this._techBoughtBook(playerId);
    if (battleSphereEnabled(this.gameOptions) && groupId) {
      return Math.max(0, Math.floor(Number(book.groups[groupId]) || 0));
    }
    return Math.max(0, Math.floor(Number(book.classic) || 0));
  }

  _setGroupTechTokens(playerId, groupId, count) {
    const row = this._ensurePlayerTechs(playerId);
    if (!row) return;
    const n = Math.max(0, Math.floor(Number(count) || 0));
    if (battleSphereEnabled(this.gameOptions) && groupId) {
      row.techTokensByGroup = normalizeTechTokensByGroup(row.techTokensByGroup);
      row.techTokensByGroup[groupId] = n;
      row.techTokens = techTokensByGroupTotal(row.techTokensByGroup);
      return;
    }
    row.techTokens = n;
  }

  // Advance to the next turn phase
  nextPhase() {
    // Turn phases only exist inside the PLAYING phase. Refusing to advance
    // here makes setup-phase turnPhase corruption structurally impossible —
    // in the V2.53 playtest a racing client pushed phase=unit_placement with
    // turnPhase=purchase, wedging the game.
    if (this.phase !== GAME_PHASES.PLAYING) {
      console.warn(`nextPhase() ignored: game phase is '${this.phase}', not playing`);
      return;
    }
    if (this.turnPhase === TURN_PHASES.PURCHASE && this.mustCashRiskCards()) {
      console.warn('Cannot leave Purchase: six RISK cards must be cashed');
      return;
    }
    if (this.turnPhase === TURN_PHASES.DEVELOP_TECH) {
      if (this.skipDevelopTechIfOff()) return;
      this._autoPickPendingTech();
      if (this.mustPickTech()) {
        console.warn('Cannot leave Develop Tech until the breakthrough is chosen');
        return;
      }
      if (this.needsCityStateChoice()) {
        console.warn('Cannot leave Develop Tech until City State is chosen');
        return;
      }
      if (this.mustRollTechDice(this.currentPlayer?.id)) {
        console.warn('Cannot leave Develop Tech until research dice are rolled');
        return;
      }
    }
    this.lastNcmAirCrashes = [];

    let currentIndex = TURN_PHASE_ORDER.indexOf(this.turnPhase);
    const leavingPhase = this.turnPhase;
    if (leavingPhase === TURN_PHASES.COMBAT_MOVE || leavingPhase === TURN_PHASES.NON_COMBAT_MOVE) {
      this.commitFlyoverAa(null, this.unitDefs || this._aaUnitDefs || {});
    }
    if (leavingPhase === TURN_PHASES.PURCHASE) {
      try { this.onPurchasesCommitted?.(); } catch { /* the log must not block the phase */ }
    }

    // Fail-closed: named post-combat landings apply on any advance
    // (COMBAT→NCM and leftover NCM overlay → mobilize).
    this.applyPendingAirLandings({ notify: false });

    if (leavingPhase === TURN_PHASES.COMBAT) {
      healConductCombatState(this, { unitDefs: this._unitDefs || this.unitDefs || {} });
    }

    // Loose air over water is legal during the phase (battle hex, or an NCM
    // hop). Landing/crash runs only when that phase actually ends. Doing it
    // before the combat-queue guard pulled attackers out of an unresolved
    // battle and then refused to leave COMBAT (9.21.26.02).
    const landLooseAirIfLeavingAirPhase = () => {
      if (leavingPhase !== TURN_PHASES.COMBAT && leavingPhase !== TURN_PHASES.NON_COMBAT_MOVE) return;
      const defs = this._unitDefs || this.unitDefs || {};
      // NCM end: destroy aircraft that are not already on a legal spot.
      // Do not also run the combat-exit rescue, which would move or crash
      // the same aircraft before this check and either hide them from the
      // warning or destroy them twice.
      if (leavingPhase === TURN_PHASES.NON_COMBAT_MOVE) {
        this._destroyNcmAirWithoutLanding(defs);
        return;
      }
      // Aircraft stay on the battle hex and fly home in non-combat.
      if (airLandsDuringNonCombat(this)) {
        this._releaseAirForNonCombatLanding(defs);
        return;
      }
      this.relocateAirFromCapturedLand(defs);
      this.resolveLooseAirOverWater(defs);
    };

    while (currentIndex < TURN_PHASE_ORDER.length - 1) {
      currentIndex++;
      const nextPhase = TURN_PHASE_ORDER[currentIndex];

      // Handle special phase transitions
      if (nextPhase === TURN_PHASES.COMBAT) {
        this._detectCombats();
        // Skip if no combats and no raids
        if (this.combatQueue.length === 0 && (this.raidQueue || []).length === 0) {
          continue;
        }
      } else if (nextPhase === TURN_PHASES.NON_COMBAT_MOVE) {
        // Block advancing if there are unresolved combats or raids
        if ((this.combatQueue && this.combatQueue.length > 0)
          || (this.raidQueue && this.raidQueue.length > 0)) {
          console.warn('Cannot advance to non-combat move: unresolved combats remain');
          return; // Don't advance, stay in current phase
        }
        this.applyPendingAirLandings({ notify: false });
      } else if (nextPhase === TURN_PHASES.MOBILIZE) {
        // Check if there are any pending purchases to place
        const player = this.currentPlayer;
        const hasPurchases = this.pendingPurchases.some(p => p.owner === player.id);
        if (!hasPurchases) {
          // Skip mobilize phase if nothing to place
          continue;
        }
      } else if (nextPhase === TURN_PHASES.COLLECT_INCOME) {
        // Block advancing from MOBILIZE if there are still pending purchases
        if (this.turnPhase === TURN_PHASES.MOBILIZE) {
          const player = this.currentPlayer;
          const remainingPurchases = this.pendingPurchases.filter(p => p.owner === player.id);
          const totalRemaining = remainingPurchases.reduce((sum, p) => sum + p.quantity, 0);
          if (totalRemaining > 0) {
            console.warn('Cannot advance: must place all purchased units first');
            return; // Don't advance, stay in mobilize phase
          }
        }
        if (!this._resolveEspionageBeforeTurnEnd()) {
          console.warn('Cannot end the turn until an opponent is chosen');
          return;
        }
        landLooseAirIfLeavingAirPhase();
        // Income was paid at the start of this turn. Do not pay it again.
        // Auto-advance to next player
        this.nextTurn();
        return;
      }

      // Leaving combat movement commits those moves. Undo stays available
      // for later NCM moves. Combat phase itself is never undoable.
      if (this.turnPhase === TURN_PHASES.COMBAT_MOVE) {
        this.undoLockMoveCount = this.moveHistory.length;
      }

      // COMBAT→NCM and NCM→mobilize: aircraft cannot remain over open water.
      landLooseAirIfLeavingAirPhase();
      // Raiding bombers stay over the factory through that rescue so the
      // player can fly them home during Non-Combat Move. Clear `moved`
      // only after the rescue, or they would be picked up by it. The
      // return spends only the movement left from the flight to the factory.
      if (nextPhase === TURN_PHASES.NON_COMBAT_MOVE) {
        // Combat was skipped, so the combat-exit release never ran.
        // A bomber that dropped into an empty territory still lands in
        // Non-Combat Move with the movement it has left.
        if (leavingPhase === TURN_PHASES.COMBAT_MOVE) {
          this._releaseAirForNonCombatLanding(this._unitDefs || this.unitDefs || {});
        }
        releaseRaidBombersForNcm(this.units);
      }
      // Set the phase and break
      this.turnPhase = nextPhase;
      if (nextPhase === TURN_PHASES.PURCHASE) {
        grantPurchaseGarrison(this, this.currentPlayer?.id);
        this.notePurchasePhaseLog();
        this._maybeGrantStartingTech();
      }
      if (leavingPhase === TURN_PHASES.DEVELOP_TECH) this.lastTechNotice = null;
      break;
    }

    this.notePhaseLogPhaseChange();
    this._notify();
    this.autoSave(); // Auto-save after each phase change
    emitGameEvent('phase', {
      gameState: this,
      payload: { action: 'nextPhase', turnPhase: this.turnPhase },
    });
    notePhaseSnapshot(this);
  }

  // Get current turn phase name
  getTurnPhaseName() {
    return TURN_PHASE_NAMES[this.turnPhase] || this.turnPhase;
  }

  // Purchase units (during PURCHASE phase)
  purchaseForMobilization(unitType, quantity, unitDefs) {
    if (!shouldShowPurchase(this.phase, this.turnPhase)) return false;

    const player = this.currentPlayer;
    if (!player) return false;

    const unitDef = unitDefs[unitType];
    if (!unitDef) return false;
    if (unitType === 'tacticalBomber' && !tacticalBombersEnabled(this.gameOptions)) return false;
    if (unitType === MECHANIZED_INFANTRY && !mechanizedInfantryEnabled(this.gameOptions)) return false;
    if (unitType === GARRISON || unitDef.unpurchasable) return false;
    if (this._familyPurchaseError(unitType, unitDef)) return false;

    const totalCost = unitDef.cost * quantity;
    if (this.playerState[player.id].ipcs < totalCost) return false;

    const ipcBefore = ipcMapFromState(this);
    this.playerState[player.id].ipcs -= totalCost;

    // Add to pending purchases — owner is required so getPendingPurchases
    // (filters by current player) still sees fighters / air after buy.
    const existing = this.pendingPurchases.find(p => p.type === unitType && p.owner === player.id);
    if (existing) {
      existing.quantity += quantity;
    } else {
      this.pendingPurchases.push({ type: unitType, quantity, owner: player.id });
    }

    this._notify();
    this._emitLedger('purchase', {
      playerId: player.id,
      ipcBefore,
      payload: {
        unitType,
        quantity,
        ipcDelta: -totalCost,
        via: 'purchaseForMobilization',
      },
    });
    return true;
  }

  // Move units (during COMBAT_MOVE or NON_COMBAT_MOVE phase)
  // options.shipIds: array of specific ship IDs to move (for carriers/transports with cargo)
  // options.targetShipId: specific ship to load cargo onto
  moveUnits(fromTerritory, toTerritory, unitsToMove, unitDefs, options = {}) {
    const isCombatMove = this.turnPhase === TURN_PHASES.COMBAT_MOVE;
    const isNonCombatMove = this.turnPhase === TURN_PHASES.NON_COMBAT_MOVE;

    if (!isCombatMove && !isNonCombatMove) return { success: false, error: 'Not in movement phase' };
    if ((unitsToMove || []).some((unit) => unit?.type === GARRISON || unitDefs?.[unit.type]?.immovable)) {
      return { success: false, error: 'Garrison cannot move' };
    }

    const player = this.currentPlayer;
    if (!player) return { success: false, error: 'No current player' };
    this.ensureSplitCargoHulls();

    const fromT = this.territoryByName[fromTerritory];
    const toT = this.territoryByName[toTerritory];
    if (!fromT || !toT) return { success: false, error: 'Invalid territory' };

    // Check for adjacent connection (includes land bridges)
    const connections = this.getConnections(fromTerritory);
    const isAdjacent = connections.includes(toTerritory);
    const isLandBridge = this.hasLandBridge(fromTerritory, toTerritory);
    // Plot Course spends one connection per click. A normal move can still
    // cross several territories in a single call.
    if (options.plotCourseStep && !isAdjacent) {
      return { success: false, error: 'Plot course takes one adjacent step' };
    }

    // Check destination ownership. Sea zones are unowned, so an enemy fleet
    // is what makes sea→sea a combat-move attack.
    const toOwner = this.getOwner(toTerritory);
    const isEnemy = toOwner && toOwner !== player.id && !this.areAllies(player.id, toOwner);
    const isAllied = toOwner && toOwner !== player.id && this.areAllies(player.id, toOwner);
    const hostileSea = !!(toT?.isWater && seaZoneHasEnemyForAirAttack(this, toTerritory, player.id));

    // Humans choose. The AI raids only when the caller passes raid: true
    // (Bombardier factory raids). Every other AI move stays a normal attack
    // and never sees the prompt.
    const raidChoice = player.isAI ? options.raid === true : options.raid;
    let raid = raidChoice === true && enemyFactoryAt(this, toTerritory, player.id);
    if (raidPromptApplies({
      gameState: this,
      player,
      isCombatMove,
      units: unitsToMove,
      territory: toTerritory,
      raidChoice,
    })) {
      return {
        success: false,
        needsRaidChoice: true,
        territory: toTerritory,
        error: 'Choose normal attack or strategic bombing raid',
      };
    }
    const drop = classifyParadropMove({
      gameState: this,
      playerId: player.id,
      isCombatMove,
      isNonCombatMove,
      units: unitsToMove,
      from: fromTerritory,
      to: toTerritory,
      unitDefs,
    });
    if (drop.kind === 'refuse') return { success: false, error: drop.error };
    const carrying = drop.kind === 'drop';
    if (carrying) raid = false;

    // Non-combat move rules
    if (isNonCombatMove) {
      // Cannot enter enemy territory or a sea zone that still has enemies
      if (isEnemy || hostileSea) {
        return { success: false, error: 'Cannot enter enemy territory in non-combat move' };
      }
      // Can freely pass through allied territories
    }

    // Combat move rules - can move through friendly and allied territories to reach enemy
    // (Allied territories are passable during combat move)

    // Validate and move each unit
    const fromUnits = this.units[fromTerritory] || [];

    // Separate units by type for different validation
    const airUnits = unitsToMove.filter(u => unitDefs[u.type]?.isAir);
    const landUnits = unitsToMove.filter(u => unitDefs[u.type]?.isLand);
    const seaUnits = unitsToMove.filter(u => unitDefs[u.type]?.isSea);
    const landBlitz = landBlitzOptions(landUnits, { isCombatMove });

    // Classic: AA guns move in non-combat only. Rockets fires at industry;
    // it does not let an AA gun attack.
    if (isCombatMove && landUnits.some((unit) => unit.type === 'aaGun')) {
      return { success: false, error: 'AA guns move in non-combat only' };
    }
    if (isNonCombatMove && landUnits.some((unit) => unit.type === 'aaGun')) {
      const aaGuns = (this.units[fromTerritory] || []).filter((unit) => (
        unit?.type === 'aaGun'
        && unit.owner === player.id
        && (Number(unit.quantity) || 0) > 0
      ));
      const movableAa = aaGuns
        .filter((unit) => !unit.capturedThisTurn)
        .reduce((sum, unit) => sum + (Number(unit.quantity) || 0), 0);
      const requestedAa = landUnits
        .filter((unit) => unit.type === 'aaGun')
        .reduce((sum, unit) => sum + (Number(unit.quantity) || 0), 0);
      if (requestedAa > movableAa) {
        return { success: false, error: 'A captured AA gun cannot move until the next turn' };
      }
    }

    // For sea units, check if destination is reachable within movement range.
    // Ship ids are a second write path and follow the same rule.
    if ((seaUnits.length > 0 || (options.shipIds && options.shipIds.length > 0)) && !toT?.isWater) {
      return { success: false, error: 'Naval units can only move to sea zones' };
    }
    if ((seaUnits.length > 0 || (options.shipIds && options.shipIds.length > 0))
      && !this.canalTransitAllowed(fromTerritory, toTerritory, player.id)) {
      return { success: false, error: this._canalDeniedMessage(fromTerritory, toTerritory) };
    }
    if (seaUnits.length > 0) {
      // Get max sea movement range of units being moved
      let maxSeaMovement = 0;
      for (const seaUnit of seaUnits) {
        const def = unitDefs[seaUnit.type];
        const seaMax = (def?.movement || 0) + statTechMoveBonus(this, player.id, seaUnit.type, def);
        if (seaMax > maxSeaMovement) {
          maxSeaMovement = seaMax;
        }
      }
      // Check if destination is reachable within movement range
      if (!isAdjacent && maxSeaMovement > 1) {
        if (!this.canSeaUnitReach(fromTerritory, toTerritory, maxSeaMovement, player.id, isCombatMove)) {
          return { success: false, error: 'Sea zone not reachable within movement range' };
        }
      } else if (!isAdjacent) {
        return { success: false, error: 'Sea zones not connected for naval units' };
      }
    }

    // Land-only combat move cannot attack a sea zone. Loading onto a friendly
    // transport (amphibious) is the only water dest, and only when one exists.
    if (isCombatMove && toT?.isWater && airUnits.length === 0 && landUnits.length > 0 && seaUnits.length === 0) {
      const profile = moveSelectionProfile(
        Object.fromEntries(landUnits.map((unit) => [unit.type, unit.quantity])),
        unitDefs,
      );
      const hasFriendlyTransport = orderedCargoHulls(this.units[toTerritory] || [], player.id, this).length > 0;
      if (landOnlySeaAttackIllegal(profile, true) && !hasFriendlyTransport) {
        return { success: false, error: 'Land units cannot attack a sea zone' };
      }
    }

    // For land units, check if destination is reachable (multi-hop for tanks with movement > 1)
    // Also check if loading onto transport is allowed during non-combat
    let loadingOntoTransport = false;
    for (const landUnit of landUnits) {
      const unitDef = unitDefs[landUnit.type];
      if (!unitDef) continue;
      // The infantry flies with the bomber. It does not spend its own move.
      if (carrying && landUnit.type === 'infantry') continue;

      const movementRange = this.landMovementRemaining(fromTerritory, landUnit.type, player.id, unitDef);
      if (landUnitTracksMovement(landUnit.type, unitDef) && movementRange <= 0) {
        return { success: false, error: `${landUnit.type} has no movement remaining` };
      }

      // Check terrain - allow loading onto transport during movement phases
      // Combat move loading allowed for amphibious assaults (per A&A rules)
      if (toT?.isWater) {
        // For units with movement > 1, check if any territory adjacent to the sea zone
        // is reachable within the unit's movement range
        let canReachSeaZone = isAdjacent;

        if (!canReachSeaZone && movementRange > 1 && (isNonCombatMove || isCombatMove)) {
          // Find all land territories adjacent to the sea zone
          const seaZoneConns = toT.connections || [];
          for (const adjTerr of seaZoneConns) {
            const adjT = this.territoryByName[adjTerr];
            if (!adjT || adjT.isWater) continue;

            // Check if this adjacent territory is reachable within (movementRange - 1) steps
            // (we need 1 step left to load onto transport)
            if (adjTerr === fromTerritory) {
              canReachSeaZone = true;
              break;
            }
            if (this.canLandUnitReach(fromTerritory, adjTerr, movementRange - 1, player.id, isCombatMove, landBlitz)) {
              canReachSeaZone = true;
              break;
            }
          }
        }

        if ((isNonCombatMove || isCombatMove) && canReachSeaZone) {
          // Check if there's a transport with capacity
          const seaUnits = this.units[toTerritory] || [];
          const transports = orderedCargoHulls(seaUnits, player.id, this);
          const transportDef = unitDefs.transport;

          if (transportDef && transportDef.canCarry?.includes(landUnit.type)) {
            // Calculate total slots available for this unit type across all transports
            // NOTE: Grouped transports (quantity > 1) have no cargo, individual transports have IDs
            const limitsFor = (ownerId) => transportCargoLimits(this, ownerId);
            const availableSlots = slotsOnTransports(transports, landUnit.type, limitsFor);
            if (availableSlots >= landUnit.quantity) {
              loadingOntoTransport = true;
            } else {
              return { success: false, error: `Not enough transport capacity (need ${landUnit.quantity}, have ${availableSlots} slots)` };
            }
          } else {
            return { success: false, error: 'Land units cannot enter water without transport' };
          }
        } else {
          return { success: false, error: 'Land units cannot enter water without transport' };
        }
      } else if (movementRange > 1) {
        // Units with movement > 1 (like tanks) can blitz through friendly territory
        if (!this.canLandUnitReach(fromTerritory, toTerritory, movementRange, player.id, isCombatMove, landBlitz)) {
          return { success: false, error: `${landUnit.type} cannot reach ${toTerritory} (movement: ${movementRange})` };
        }
      } else {
        // Movement 1 units require adjacency
        if (!isAdjacent) {
          return { success: false, error: `${landUnit.type} can only move to adjacent territories` };
        }
      }
    }

    if (loadingOntoTransport && toT?.isWater && landUnits.length) {
      const types = [];
      for (const unit of landUnits) {
        for (let i = 0; i < unit.quantity; i += 1) types.push(unit.type);
      }
      const ships = orderedCargoHulls(this.units[toTerritory] || [], player.id, this);
      const limitsFor = (ownerId) => transportCargoLimits(this, ownerId);
      if (!cargoSelectionFits(ships, types, limitsFor)) {
        return { success: false, error: 'Not enough transport capacity' };
      }
    }

    // For air units, check if destination is within movement range
    // Also check if landing on carrier is allowed during non-combat
    let landingOnCarrier = false;
    let deferCarrierLanding = false;
    const hasLongRangeAircraft = this.hasTech(player.id, 'longRangeAircraft');
    for (const airUnit of airUnits) {
      const unitDef = unitDefs[airUnit.type];
      if (!unitDef) continue;

      // Apply Long Range Aircraft tech bonus (+2 movement for fighters and bombers)
      const baseMovement = unitDef.movement || 4;
      let movementRange = hasLongRangeAircraft ? baseMovement + 2 : baseMovement;
      const catalogRange = movementRange;
      // A raiding bomber returns with the movement it has not already spent.
      // The same gate covers a human click and an AI moveUnits call.
      if (isNonCombatMove && airUnit.type === 'bomber') {
        const remaining = raiderNcmMovementRange(this, {
          fromTerritory,
          quantity: airUnit.quantity,
          ownerId: player.id,
          totalMovement: movementRange,
        });
        if (remaining != null) movementRange = remaining;
      }
      // Classic aircraft that fought keep only the movement not already spent.
      if (isNonCombatMove) {
        const spent = airUnit.remaining != null
          ? Math.max(0, catalogRange - Number(airUnit.remaining))
          : (airUnit.movementUsed != null ? Number(airUnit.movementUsed) : null);
        const returned = combatAirReturnRange(this, fromTerritory, airUnit.type, catalogRange, spent);
        if (returned != null) movementRange = Math.min(movementRange, returned);
      }
      // Only a plotted continuation passes airSpent. A normal combat move
      // still spends the catalog range from the territory it starts in.
      if (options.plotCourseStep) {
        const spent = airUnit.movementUsed != null
          ? Math.max(0, Number(airUnit.movementUsed) || 0)
          : Math.max(0, Number(options.airSpent?.[airUnit.type]) || 0);
        movementRange = Math.max(0, catalogRange - spent);
      } else {
        // The territory origin belongs to stacks that already flew. An
        // unmoved stack waiting here still has its own full range.
        const groups = new Map();
        for (const unit of (this.units[fromTerritory] || [])) {
          if (!unit || unit.type !== airUnit.type || unit.owner !== player.id || unit.id) continue;
          const spent = Number(unit.movementUsed) || 0;
          if (unit.moved && spent <= 0) continue;
          groups.set(spent, (groups.get(spent) || 0) + (Number(unit.quantity) || 0));
        }
        const need = Number(airUnit.quantity) || 0;
        // Take the least-spent stacks first. A mixed selection is limited
        // by the most-spent stack that selection actually has to include.
        let covered = 0;
        let used = 0;
        for (const [level, count] of [...groups.entries()].sort((a, b) => a[0] - b[0])) {
          if (covered >= need) break;
          covered += count;
          used = level;
        }
        if (used > 0) movementRange = Math.min(movementRange, Math.max(0, catalogRange - used));
      }

      // A carrier in this sea zone is a landing. The reachability search
      // does not list the hex the aircraft is already in.
      const sameZoneCarrier = isNonCombatMove && fromTerritory === toTerritory && !!toT?.isWater;
      // Check if destination is reachable within air unit's movement range
      if (!sameZoneCarrier && !this.canAirUnitReach(fromTerritory, toTerritory, movementRange)) {
        return { success: false, error: `${airUnit.type} cannot reach ${toTerritory} (movement: ${movementRange})` };
      }

      const airDistance = this._calculateAirDistance(fromTerritory, toTerritory);
      const airRemaining = movementRange - airDistance;
      // Just-captured land is friendly to ground units only (9.21.26.07).
      if (!toT?.isWater && !wasFriendlyAtTurnStart(this, toTerritory, player.id) && !(isCombatMove && isEnemy)) {
        return { success: false, error: 'Air cannot land on a territory captured this turn' };
      }
      // Empty enemy or neutral land is not a combat-move attack. Aircraft
      // do not conquer it and must not end the move sitting on it.
      // A strategic bomber sent on a raid may still enter a factory-only territory.
      const bombingThis = raid && airUnit.type === 'bomber' && enemyFactoryAt(this, toTerritory, player.id);
      if (isCombatMove && !toT?.isWater && !airCombatMoveMayOccupy(this, toTerritory, player.id) && !bombingThis
        && !(carrying && airUnit.type === 'bomber')) {
        return { success: false, error: 'Aircraft cannot attack or occupy an empty territory' };
      }
      if (isCombatMove && !hasLegalAirLandingFrom(
        this, toTerritory, airRemaining, airUnit.type, unitDefs, player.id,
      )) {
        return { success: false, error: `${airUnit.type} cannot land after reaching ${toTerritory}` };
      }

      // Check if landing on water (needs carrier OR attacking enemy naval units)
      if (toT?.isWater) {
        const seaUnits = this.units[toTerritory] || [];
        const carriers = seaUnits.filter(u => isLandingCarrier(this, u, player.id));
        const carrierDef = unitDefs.carrier;

        // Check if there are enemy naval units to attack (combat move)
        const enemyNaval = seaUnits.filter(u =>
          u.owner !== player.id && !this.areAllies(player.id, u.owner)
        );
        const hasEnemyNaval = enemyNaval.some(u => u.quantity > 0);

        if (isCombatMove && hasEnemyNaval) {
          // During combat move, air units can attack naval units without landing
          // They will need to land after combat (validated separately)
          // Just ensure they have enough movement to return somewhere
          // This check is done later during air landing phase
          landingOnCarrier = false; // Not landing on carrier, attacking then returning
        } else if (carrierDef && carrierDef.canCarry?.includes(airUnit.type)) {
          // Calculate total capacity available
          let availableCapacity = 0;
          for (const carrier of carriers) {
            availableCapacity += carrierOpenSlots(carrier, unitDefs, this);
          }
          if (availableCapacity >= airUnit.quantity) {
            if (!deferCarrierLanding) landingOnCarrier = true;
          } else if (isNonCombatMove && ncmPurchasedCarrierLanding(
            this, toTerritory, airUnit.type, unitDefs, player.id,
          )) {
            // Bought a carrier this turn. End here loose. Mobilize loads them.
            landingOnCarrier = false;
            deferCarrierLanding = true;
          } else {
            return { success: false, error: 'Not enough carrier capacity for aircraft' };
          }
        } else {
          return { success: false, error: 'Aircraft cannot land on water without a carrier' };
        }
      }
    }

    // Track which ship IDs were moved (for move history)
    const movedShipIds = [];
    const priorShipFlags = {};

    // Handle moving specific ships by ID (carriers/transports with cargo)
    // IMPORTANT: Don't return early - continue to process unitsToMove as well
    if (options.shipIds && options.shipIds.length > 0) {
      const toUnits = this.units[toTerritory] || [];

      for (const shipId of options.shipIds) {
        const shipIdx = fromUnits.findIndex(u => u.id === shipId && u.owner === player.id);
        if (shipIdx < 0) {
          return { success: false, error: `Ship ${shipId} not found` };
        }

        const ship = fromUnits[shipIdx];
        priorShipFlags[shipId] = snapshotMoveFlags(ship);
        const shipDef = unitDefs[ship.type];
        const maxMove = (shipDef?.movement || 2) + statTechMoveBonus(this, player.id, ship.type, shipDef);
        const movementUsed = ship.movementUsed || 0;

        if (movementUsed >= maxMove) {
          return { success: false, error: `Ship ${shipId} has no movement remaining` };
        }
        // shipIds used to accept any sea hex. The same reach search grouped
        // ships use also refuses a canal the player does not control.
        const remaining = maxMove - movementUsed;
        if (!this.canSeaUnitReach(fromTerritory, toTerritory, remaining, player.id, isCombatMove)) {
          return { success: false, error: 'Sea zone not reachable within movement range' };
        }

        // Remove from source
        fromUnits.splice(shipIdx, 1);

        // Add to destination with movement tracked. Entering a hostile sea
        // zone ends the ship's move (A&A must-stop) so Confirm Attack commits.
        if (isCombatMove && hostileSea) {
          ship.movementUsed = maxMove;
          ship.moved = true;
        } else {
          ship.movementUsed = movementUsed + 1;
          ship.moved = ship.movementUsed >= maxMove;
        }
        toUnits.push(ship);
        movedShipIds.push(shipId);
      }

      this.units[toTerritory] = toUnits;
    }

    // Optimize transport loading if loading land units onto transports
    // Sort to load non-infantry first (tanks/artillery have limited slots)
    if (loadingOntoTransport && toT?.isWater) {
      // Build a map of units to load for optimization
      const unitsToLoadMap = {};
      for (const moveUnit of unitsToMove) {
        const unitDef = unitDefs[moveUnit.type];
        if (unitDef?.isLand) {
          unitsToLoadMap[moveUnit.type] = (unitsToLoadMap[moveUnit.type] || 0) + moveUnit.quantity;
        }
      }

      // Get all transports at destination
      const destUnits = this.units[toTerritory] || [];
      const transports = orderedCargoHulls(destUnits, player.id, this);

      // Optimize cargo distribution
      this._optimizeTransportCargo(transports, unitsToLoadMap, player.id);

      // Sort unitsToMove so non-infantry loads first
      unitsToMove.sort((a, b) => {
        const aIsInf = a.type === 'infantry' ? 1 : 0;
        const bIsInf = b.type === 'infantry' ? 1 : 0;
        return aIsInf - bIsInf; // Non-infantry first
      });
    }

    const launchedFromCarrier = {};
    const landPrior = [];
    const airPrior = [];
    const seaPrior = [];
    const loadedSourceFlags = [];
    const destHadEnemyUnits = !toT?.isWater && (this.units[toTerritory] || []).some((unit) => (
      unit
      && unit.owner !== player.id
      && !this.areAllies(player.id, unit.owner)
      && (Number(unit.quantity) || 0) > 0
    ));
    for (const moveUnit of unitsToMove) {
      const unitDef = unitDefs[moveUnit.type];
      if (!unitDef) continue;

      const tracksLand = landUnitTracksMovement(moveUnit.type, unitDef) && !loadingOntoTransport;
      const maxLand = unitDef.movement || 1;
      let hop = 1;
      if (tracksLand && !toT?.isWater) {
        const range = this.landMovementRemaining(fromTerritory, moveUnit.type, player.id, unitDef);
        const info = this.getLandUnitPath(
          fromTerritory, toTerritory, range, player.id, isCombatMove, landBlitz,
        );
        if (info?.path?.length >= 2) hop = info.path.length - 1;
      }
      // Entering a defended territory ends the blitz. An unpaired mechanized
      // infantry also stops on the enemy territory it captures.
      const landLocks = tracksLand && isCombatMove && !toT?.isWater && (
        destHadEnemyUnits
        || (moveUnit.type === MECHANIZED_INFANTRY && landBlitz?.canBlitz !== true && !!isEnemy)
      );
      const landRows = [];

      // Helper to check if unit has remaining movement
      const hasRemainingMovement = (u) => {
        // Plotted aircraft keep moved set and movementUsed as the steps
        // already flown. A normal flight sets moved and leaves movementUsed
        // empty, and that flight is finished.
        if (unitDef.isAir) {
          const maxAir = (unitDef.movement || 1) + (this.hasTech(player.id, 'longRangeAircraft') ? 2 : 0);
          const used = Number(u.movementUsed) || 0;
          if (used >= maxAir) return false;
          if (u.moved && used <= 0) return false;
          return true;
        }
        if (u.moved) return false;
        if (u.type === 'aaGun' && u.capturedThisTurn) return false;
        // For sea units with multi-hop, check movementUsed
        if (unitDef.isSea && (unitDef.movement || 1) > 1) {
          const maxMove = (unitDef.movement || 1) + statTechMoveBonus(this, player.id, moveUnit.type, unitDef);
          const used = u.movementUsed || 0;
          return used < maxMove;
        }
        if (tracksLand) return maxLand - (Number(u.movementUsed) || 0) >= hop;
        return true;
      };

      // Fighters selected on a carrier are not loose stacks. Launch the
      // shortfall off friendly carriers in this sea zone (9.21.26.10).
      if (unitDef.isAir && fromT?.isWater) {
        const loose = fromUnits
          .filter((u) => u.type === moveUnit.type && u.owner === player.id && hasRemainingMovement(u) && !u.id)
          .reduce((sum, u) => sum + (u.quantity || 0), 0);
        if (loose < moveUnit.quantity) {
          const need = moveUnit.quantity - loose;
          const aboard = countCarrierAir(this, fromTerritory, moveUnit.type, player.id);
          if (loose + aboard < moveUnit.quantity) {
            return { success: false, error: `Not enough ${moveUnit.type} to move` };
          }
          const got = takeAirFromCarriers(this, fromTerritory, moveUnit.type, player.id, need);
          if (got > 0) {
            fromUnits.push({ type: moveUnit.type, quantity: got, owner: player.id });
            launchedFromCarrier[moveUnit.type] = (launchedFromCarrier[moveUnit.type] || 0) + got;
          }
        }
      }

      // Find ALL matching units (grouped) that can provide units
      // This handles multiple stacks with different movementUsed values
      let sourceStacks = fromUnits.filter(u =>
        u.type === moveUnit.type &&
        u.owner === player.id &&
        hasRemainingMovement(u) &&
        !u.id // Only grouped units
      );
      // Split cargo hulls are selected by type as well as by ship id.
      // A quantity move takes that many hulls and only their own cargo.
      if (unitDef.isSea && (moveUnit.type === 'transport' || moveUnit.type === 'carrier'
        || (moveUnit.type === 'cruiser' && isCargoHull({ type: 'cruiser', owner: player.id }, this)))) {
        sourceStacks = fromUnits.filter((u) => (
          u.type === moveUnit.type
          && u.owner === player.id
          && hasRemainingMovement(u)
        ));
      }
      // Plot Course moves the stack that already spent this many steps,
      // not a fresh stack sharing the territory.
      if (options.plotCourseStep) {
        const spentKey = unitDef.isAir ? 'airSpent' : (unitDef.isSea ? 'seaSpent' : (tracksLand ? 'landSpent' : null));
        if (spentKey) {
          const spent = moveUnit.movementUsed != null
            ? Math.max(0, Number(moveUnit.movementUsed) || 0)
            : Math.max(0, Number(options[spentKey]?.[moveUnit.type]) || 0);
          sourceStacks = sourceStacks.filter((unit) => (Number(unit.movementUsed) || 0) === spent);
        }
      } else if (unitDef.isAir && (moveUnit.remaining != null || moveUnit.movementUsed != null)) {
        const catalog = (unitDef.movement || 0) + (this.hasTech(player.id, 'longRangeAircraft') ? 2 : 0);
        sourceStacks = sourceStacks.filter((unit) => {
          const left = airStackRemaining(this, unit, moveUnit.type, unitDefs, fromTerritory);
          if (moveUnit.remaining != null) return left === Number(moveUnit.remaining);
          return airStackSpent(unit, 0) === (Number(moveUnit.movementUsed) || 0)
            || (catalog - left) === (Number(moveUnit.movementUsed) || 0);
        });
      }

      // Calculate total available
      const totalAvailable = sourceStacks.reduce((sum, u) => sum + u.quantity, 0);

      if (totalAvailable < moveUnit.quantity) {
        return { success: false, error: `Not enough ${moveUnit.type} to move` };
      }
      if (unitDef.isAir && !options.plotCourseStep) {
        sourceStacks.sort((a, b) => (Number(a.movementUsed) || 0) - (Number(b.movementUsed) || 0));
      }

      // Check movement rules
      // Air units can fly over any terrain (land or water) - already validated above
      if (unitDef.isAir) {
        // Air units validated above for multi-hop movement
        // They can land on water if there's a carrier (handled below)
      } else if (isLandBridge) {
        // Land bridges allow land units to cross without naval transport.
        // Blocking refuses that hop. Air already took the branch above.
        if (unitDef.isSea) {
          return { success: false, error: 'Naval units cannot use land bridges' };
        }
        if (unitDef.isLand && this.landBridgeBlocks(fromTerritory, toTerritory, player.id)) {
          return { success: false, error: 'Land units cannot cross a blocked land bridge' };
        }
      } else {
        // Normal movement rules for land and sea units
        // Allow land units to water if loading onto transport (validated above)
        if (unitDef.isLand && toT?.isWater && !loadingOntoTransport) {
          return { success: false, error: 'Land units cannot enter water' };
        }
        if (unitDef.isSea && !toT?.isWater) {
          return { success: false, error: 'Sea units cannot enter land' };
        }
      }

      // Perform the move - pull from multiple stacks if needed
      // Track how much we took from each stack (for sea units with multi-hop)
      const takenByMovementUsed = {}; // { movementUsed: quantity }
      const airRows = [];
      const carriedAircraft = [];
      const carriedCargo = [];
      let remaining = moveUnit.quantity;

      for (const sourceUnit of sourceStacks) {
        if (remaining <= 0) break;

        const toTake = Math.min(remaining, sourceUnit.quantity);
        const srcMovementUsed = sourceUnit.movementUsed || 0;
        if (loadingOntoTransport && unitDef.isLand && toTake > 0) {
          const row = { type: sourceUnit.type, quantity: toTake };
          if (Object.prototype.hasOwnProperty.call(sourceUnit, 'moved')) row.moved = !!sourceUnit.moved;
          if (Object.prototype.hasOwnProperty.call(sourceUnit, 'movementUsed')) {
            row.movementUsed = Number(sourceUnit.movementUsed) || 0;
          }
          loadedSourceFlags.push(row);
        }

        // Track for sea unit multi-hop
        takenByMovementUsed[srcMovementUsed] = (takenByMovementUsed[srcMovementUsed] || 0) + toTake;
        if (unitDef.isSea && toTake > 0) {
          const maxSea = (unitDef.movement || 1) + statTechMoveBonus(this, player.id, moveUnit.type, unitDef);
          const stopForBattle = isCombatMove && hostileSea;
          const nextUsed = stopForBattle ? maxSea : srcMovementUsed + 1;
          const row = {
            type: moveUnit.type,
            quantity: toTake,
            nextMovementUsed: nextUsed,
            nextMoved: stopForBattle || nextUsed >= maxSea,
          };
          if (Object.prototype.hasOwnProperty.call(sourceUnit, 'moved')) row.moved = !!sourceUnit.moved;
          if (Object.prototype.hasOwnProperty.call(sourceUnit, 'movementUsed')) {
            row.movementUsed = Number(sourceUnit.movementUsed) || 0;
          }
          seaPrior.push(row);
        }
        if (unitDef.isAir && toTake > 0) {
          const row = {
            type: moveUnit.type,
            quantity: toTake,
            moved: !!sourceUnit.moved,
          };
          if (Object.prototype.hasOwnProperty.call(sourceUnit, 'movementUsed')) {
            row.movementUsed = Number(sourceUnit.movementUsed) || 0;
          }
          if (Object.prototype.hasOwnProperty.call(sourceUnit, 'flightDistance')) {
            row.flightDistance = Number(sourceUnit.flightDistance) || 0;
          }
          // Plot Course clears moved only while it takes the stack. Movement
          // already spent means this stack had moved before this step.
          if ((Number(row.movementUsed) || 0) > 0) row.moved = true;
          if (sourceUnit.raid) row.raid = true;
          airRows.push(row);
        }
        if (tracksLand) {
          const nextMovementUsed = landLocks ? maxLand : srcMovementUsed + hop;
          const row = {
            type: moveUnit.type,
            quantity: toTake,
            movementUsed: srcMovementUsed,
            moved: !!sourceUnit.moved,
            nextMovementUsed,
            nextMoved: landLocks || nextMovementUsed >= maxLand,
          };
          landRows.push(row);
          landPrior.push(row);
        }

        // A grouped carrier or transport stores its load on the stack.
        // Moving the hull by quantity used to leave that load behind and
        // then delete it when the stack hit 0.
        if (sourceUnit.type === 'carrier' && Array.isArray(sourceUnit.aircraft)) {
          const room = carrierCapacity(unitDefs, this, player.id) * toTake;
          const last = sourceUnit.quantity - toTake <= 0;
          carriedAircraft.push(...sourceUnit.aircraft.splice(0, last ? sourceUnit.aircraft.length : room));
        }
        if (isCargoHull(sourceUnit, this) && Array.isArray(sourceUnit.cargo)) {
          const perHull = cargoLimitsForHull(this, sourceUnit).maxUnits;
          const room = perHull * toTake;
          const last = sourceUnit.quantity - toTake <= 0;
          carriedCargo.push(...sourceUnit.cargo.splice(0, last ? sourceUnit.cargo.length : room));
        }

        sourceUnit.quantity -= toTake;
        remaining -= toTake;

        if (sourceUnit.quantity <= 0) {
          const idx = fromUnits.indexOf(sourceUnit);
          fromUnits.splice(idx, 1);
        }
      }

      // Remember the stack this air left, and the stack this move created,
      // so undo can put that movement back instead of a fresh allowance.
      if (unitDef.isAir && airRows.length) {
        const onCarrier = !!(landingOnCarrier && toT?.isWater);
        const hopRaw = (carrying && moveUnit.type === 'bomber')
          ? drop.distance
          : this._calculateAirDistance(fromTerritory, toTerritory);
        const hop = hopRaw >= 999 ? 1 : Math.max(1, hopRaw);
        const maxAir = (unitDef.movement || 0) + (this.hasTech(player.id, 'longRangeAircraft') ? 2 : 0);
        const anySpent = Object.keys(takenByMovementUsed).some((key) => (Number(key) || 0) > 0);
        const tracked = !!options.plotCourseStep || anySpent;
        for (const row of airRows) {
          if (onCarrier) {
            row.onCarrier = true;
            continue;
          }
          const src = Object.prototype.hasOwnProperty.call(row, 'movementUsed')
            ? (Number(row.movementUsed) || 0)
            : 0;
          const plain = !tracked || (!options.plotCourseStep && src <= 0);
          row.nextMoved = true;
          row.nextParadrop = !!(carrying && moveUnit.type === 'bomber');
          if (plain) {
            row.nextHasUsed = false;
            row.nextRaid = !!(raid && moveUnit.type === 'bomber');
            const priorFlight = Number(row.flightDistance) || 0;
            row.nextFlightDistance = priorFlight + hop;
          } else {
            row.nextHasUsed = true;
            row.nextMovementUsed = Math.min(maxAir, src + hop);
          }
        }
        airPrior.push(...airRows);
      }

      // Handle special loading onto carriers/transports
      const toUnits = this.units[toTerritory] || [];

      if (unitDef.isAir && landingOnCarrier && toT?.isWater) {
        // Load onto carrier - individualize ship when loading aircraft
        const carrierDef = unitDefs.carrier;
        let remaining = moveUnit.quantity;

        // First try individual carriers (already have IDs)
        const individualCarriers = toUnits.filter(u =>
          isLandingCarrier(this, u, player.id) && (u.id || u.owner !== player.id)
        );

        for (const carrier of individualCarriers) {
          if (remaining <= 0) break;
          carrier.aircraft = carrier.aircraft || [];
          const available = carrierOpenSlots(carrier, unitDefs, this);
          const toLoad = Math.min(remaining, available);

          for (let i = 0; i < toLoad; i++) {
            carrier.aircraft.push({ type: moveUnit.type, owner: player.id });
          }
          remaining -= toLoad;
        }

        // Then use grouped carriers - individualize each one used
        while (remaining > 0) {
          const newCarrier = this._individualizeShip(toTerritory, 'carrier', player.id);
          if (!newCarrier) break;

          newCarrier.aircraft = newCarrier.aircraft || [];
          const available = carrierOpenSlots(newCarrier, unitDefs, this);
          const toLoad = Math.min(remaining, available);

          for (let i = 0; i < toLoad; i++) {
            newCarrier.aircraft.push({ type: moveUnit.type, owner: player.id });
          }
          remaining -= toLoad;
        }
      } else if (unitDef.isLand && loadingOntoTransport && toT?.isWater) {
        // Load onto transport - individualize ship when loading cargo
        let remaining = moveUnit.quantity;

        // First try individual transports (already have IDs)
        const individualTransports = toUnits.filter((u) => (
          isCargoHull(u, this) && u.owner === player.id && u.id
        ));

        for (const transport of individualTransports) {
          if (remaining <= 0) break;
          transport.cargo = transport.cargo || [];

          while (remaining > 0 && this._canLoadOnTransport(transport.cargo, moveUnit.type, transport.owner, transport)) {
            transport.cargo.push({ type: moveUnit.type, owner: player.id });
            remaining--;
          }
        }

        // Then use grouped hulls. Transports fill before cruisers so an
        // ordinary transport load does not spill onto a cruiser first.
        while (remaining > 0) {
          const pool = this.units[toTerritory] || [];
          const grouped = pool.find((u) => (
            u.type === 'transport' && u.owner === player.id && !u.id && (Number(u.quantity) || 0) > 0
          )) || pool.find((u) => (
            u.type === 'cruiser' && isCargoHull(u, this) && !u.id && (Number(u.quantity) || 0) > 0
          ));
          if (!grouped) break;
          const newTransport = this._individualizeShip(toTerritory, grouped.type, player.id);
          if (!newTransport) break;

          while (remaining > 0 && this._canLoadOnTransport(newTransport.cargo, moveUnit.type, newTransport.owner || player.id, newTransport)) {
            newTransport.cargo.push({ type: moveUnit.type, owner: player.id });
            remaining--;
          }
        }
      } else {
        // Normal movement - add to destination
        // For sea units with movement > 1, track movementUsed to allow multi-hop
        const maxMovement = (unitDef.movement || 1) + statTechMoveBonus(this, player.id, moveUnit.type, unitDef);

        if (tracksLand) {
          for (const row of landRows) {
            const destUnit = toUnits.find((unit) => (
              unit.type === moveUnit.type
              && unit.owner === player.id
              && !unit.id
              && (Number(unit.movementUsed) || 0) === row.nextMovementUsed
              && !!unit.moved === !!row.nextMoved
            ));
            if (destUnit) {
              destUnit.quantity += row.quantity;
            } else {
              toUnits.push({
                type: moveUnit.type,
                quantity: row.quantity,
                owner: player.id,
                ...(row.nextMovementUsed ? { movementUsed: row.nextMovementUsed } : {}),
                ...(row.nextMoved ? { moved: true } : {}),
              });
            }
          }
        } else if (unitDef.isAir && (
          options.plotCourseStep
          || Object.keys(takenByMovementUsed).some((key) => (Number(key) || 0) > 0)
        )) {
          const maxAir = maxMovement + (this.hasTech(player.id, 'longRangeAircraft') ? 2 : 0);
          const hopRaw = (carrying && moveUnit.type === 'bomber' && Number.isFinite(drop.distance))
            ? drop.distance
            : this._calculateAirDistance(fromTerritory, toTerritory);
          const hop = hopRaw >= 999 ? 1 : Math.max(1, hopRaw);
          const assignRaid = raid && moveUnit.type === 'bomber';
          for (const [srcStr, quantity] of Object.entries(takenByMovementUsed)) {
            const src = parseInt(srcStr, 10) || 0;
            // A normal flight (nothing spent yet, not a plot step) is
            // finished. It must not join a stack that still has movementUsed,
            // or it would inherit that stack's remaining movement.
            if (!options.plotCourseStep && src <= 0) {
              const plain = toUnits.find((unit) => (
                unit.type === moveUnit.type
                && unit.owner === player.id
                && !unit.id
                && unit.moved
                && !!unit.raid === assignRaid
                && !(Number(unit.movementUsed) > 0)
                && (Number(unit.flightDistance) || hop) === hop
              ));
              if (plain) plain.quantity += quantity;
              else {
                toUnits.push({
                  type: moveUnit.type,
                  quantity,
                  owner: player.id,
                  moved: true,
                  flightDistance: hop,
                  ...(assignRaid ? { raid: true } : {}),
                });
              }
              continue;
            }
            const nextUsed = Math.min(maxAir, src + hop);
            const destUnit = toUnits.find((unit) => (
              unit.type === moveUnit.type
              && unit.owner === player.id
              && !unit.id
              && !unit.raid
              && unit.moved
              && (Number(unit.movementUsed) || 0) === nextUsed
            ));
            if (destUnit) destUnit.quantity += quantity;
            else {
              toUnits.push({
                type: moveUnit.type,
                quantity,
                owner: player.id,
                moved: true,
                movementUsed: nextUsed,
              });
            }
          }
        } else if (unitDef.isSea && maxMovement > 1) {
          // Sea units with multi-hop capability need individual tracking
          // Units from different source stacks (different movementUsed) go to different dest stacks

          for (const [srcMovementStr, quantity] of Object.entries(takenByMovementUsed)) {
            const srcMovement = parseInt(srcMovementStr);
            const stopForBattle = isCombatMove && hostileSea;
            const newMovementUsed = stopForBattle ? maxMovement : srcMovement + 1;
            const isFullyMoved = stopForBattle || newMovementUsed >= maxMovement;

            // Find matching stack at destination with same movement state.
            // An individualized hull keeps its own id and cargo; do not pour
            // another transport onto it.
            const destUnit = toUnits.find(u =>
              u.type === moveUnit.type &&
              u.owner === player.id &&
              !u.id &&
              (u.movementUsed || 0) === newMovementUsed
            );

            if (destUnit) {
              destUnit.quantity += quantity;
              this._giveMovedLoad(destUnit, carriedAircraft, carriedCargo);
            } else {
              const created = {
                type: moveUnit.type,
                quantity: quantity,
                owner: player.id,
                moved: isFullyMoved,
                movementUsed: newMovementUsed
              };
              this._giveMovedLoad(created, carriedAircraft, carriedCargo);
              toUnits.push(created);
            }
          }
        } else {
          // Land/air units or sea units with movement=1: use simple moved flag.
          // Raiding bombers stay on their own stack so a normal attack in
          // the same territory does not absorb them.
          const assignRaid = raid && moveUnit.type === 'bomber';
          const assignParadrop = carrying && (moveUnit.type === 'bomber' || moveUnit.type === 'infantry');
          const airHopRaw = unitDef.isAir
            ? ((carrying && moveUnit.type === 'bomber' && Number.isFinite(drop.distance))
              ? drop.distance
              : this._calculateAirDistance(fromTerritory, toTerritory))
            : 0;
          const airHop = unitDef.isAir ? (airHopRaw >= 999 ? 1 : Math.max(1, airHopRaw)) : 0;
          const priorSpent = unitDef.isAir && airRows.length
            ? Math.max(0, ...airRows.map((row) => Number(row.movementUsed) || 0))
            : 0;
          const flightDistance = unitDef.isAir ? priorSpent + airHop : 0;
          const destUnit = toUnits.find(u => (
            u.type === moveUnit.type
            && u.owner === player.id
            && u.moved
            && !!u.raid === assignRaid
            && !!u.paradropTurn === assignParadrop
            && !(unitDef.isAir && Number(u.movementUsed) > 0)
            && !(unitDef.isAir && (Number(u.flightDistance) || flightDistance) !== flightDistance)
          ));
          if (destUnit) {
            // Merge with existing moved stack of the same drop flag and flight.
            destUnit.quantity += moveUnit.quantity;
            if (unitDef.isAir && flightDistance > 0) destUnit.flightDistance = flightDistance;
          } else {
            // Create new moved stack (separate from any unmoved units in territory)
            toUnits.push({
              type: moveUnit.type,
              quantity: moveUnit.quantity,
              owner: player.id,
              moved: true,
              ...(unitDef.isAir && flightDistance > 0 ? { flightDistance } : {}),
              ...(assignRaid ? { raid: true } : {}),
              ...(assignParadrop ? { paradropTurn: true } : {}),
            });
          }
        }
      }
      this.units[toTerritory] = toUnits;
    }

    // Check if we captured an empty enemy territory (land only, not water)
    // Per A&A rules: Only LAND units can capture territory - air units cannot hold ground
    let captured = false;
    let cardAwarded = null;
    let captureEventIdx = null;

    // Check if we moved any land units (only land units can capture)
    const movedLandUnits = unitsToMove.some(u => {
      const def = unitDefs[u.type];
      return def && def.isLand;
    });

    // TANK BLITZ: Capture undefended enemy territories along the path
    // Only during combat move, only for land units with movement > 1
    let blitzedCaptures = []; // Array of { territory, previousOwner }
    if (isCombatMove && movedLandUnits) {
      // Find max movement range of land units being moved
      let maxLandMovement = 0;
      for (const moveUnit of unitsToMove) {
        const def = unitDefs[moveUnit.type];
        if (def?.isLand && (def.movement || 1) > maxLandMovement) {
          maxLandMovement = def.movement || 1;
        }
      }

      // If we have tanks (movement > 1), check for blitzed territories
      if (maxLandMovement > 1) {
        const blitzedTerritories = this.getBlitzedTerritories(fromTerritory, toTerritory, maxLandMovement, player.id, landBlitz);

        // Capture each blitzed territory
        for (const blitzedTerrName of blitzedTerritories) {
          const blitzedOwner = this.getOwner(blitzedTerrName);
          if (blitzedOwner && blitzedOwner !== player.id) {
            // Capture the territory, then record it so a turn ping can list it.
            this.territoryState[blitzedTerrName].owner = player.id;
            this._sweepRadioDeception();
            const blitzed = {
              territory: blitzedTerrName,
              previousOwner: blitzedOwner,
              captureEventIdx: this._recordTerritoryCapture(blitzedTerrName, blitzedOwner, player.id),
            };
            blitzedCaptures.push(blitzed);

            // Award Risk card for conquering (one per turn per Risk rules)
            if (!this.conqueredThisTurn[player.id]) {
              this.conqueredThisTurn[player.id] = true;
              cardAwarded = this.awardRiskCard(player.id);
            }
          }
        }
      }
    }

    if (!toT?.isWater && isEnemy && movedLandUnits) {
      // Check if there are any enemy units remaining
      const enemyUnits = this.units[toTerritory]?.filter(u =>
        u.owner !== player.id && !this.areAllies(player.id, u.owner)
      ) || [];
      if (enemyUnits.length === 0) {
        // Capture the territory immediately
        this.territoryState[toTerritory].owner = player.id;
        this._sweepRadioDeception();
        captured = true;
        captureEventIdx = this._recordTerritoryCapture(toTerritory, toOwner, player.id);

        // Award Risk card for conquering (one per turn per Risk rules)
        if (!this.conqueredThisTurn[player.id]) {
          this.conqueredThisTurn[player.id] = true;
          cardAwarded = this.awardRiskCard(player.id);
        }
      }
    }

    // The retreat origin is the sea zone the ship entered the battle from,
    // not the zone where a multi-step sail started.
    const seaMove = seaUnits.reduce((max, unit) => {
      const def = unitDefs[unit.type];
      return Math.max(max, (Number(def?.movement) || 0) + statTechMoveBonus(this, player.id, unit.type, def));
    }, 0);
    const enteredFrom = (seaUnits.length > 0 && toT?.isWater)
      ? this._seaEntryZone(fromTerritory, toTerritory, player.id, isCombatMove, seaMove)
      : null;

    // The origin book is rewritten below. Keep the entries this move is
    // about to replace so undo can put the same distance back.
    const priorAirOrigins = {};
    for (const moveUnit of unitsToMove) {
      if (!unitDefs[moveUnit.type]?.isAir || priorAirOrigins[moveUnit.type]) continue;
      const fromInfo = this.airUnitOrigins?.[fromTerritory]?.[moveUnit.type];
      const toInfo = this.airUnitOrigins?.[toTerritory]?.[moveUnit.type];
      priorAirOrigins[moveUnit.type] = {
        from: fromInfo ? { ...fromInfo } : null,
        to: toInfo ? { ...toInfo } : null,
      };
    }

    // Record move with full info for undo
    if (unitDefs) this._aaUnitDefs = unitDefs;
    const moveId = this._pushMove({
      from: fromTerritory,
      to: toTerritory,
      ...(enteredFrom ? { enteredFrom } : {}),
      units: unitsToMove.map(u => ({ ...u })),
      shipIds: movedShipIds.length > 0 ? movedShipIds : undefined,
      priorShipFlags: Object.keys(priorShipFlags).length ? priorShipFlags : undefined,
      player: player.id,
      captured, // Track if territory was captured for undo
      previousOwner: isEnemy ? toOwner : null,
      loadedOntoTransport: loadingOntoTransport, // Track for undo - remove from cargo
      loadedOntoCarrier: landingOnCarrier, // Track for undo - remove from aircraft
      launchedFromCarrier: Object.keys(launchedFromCarrier).length > 0 ? launchedFromCarrier : undefined,
      blitzedCaptures: blitzedCaptures.length > 0 ? blitzedCaptures : undefined, // Track blitzed territories for undo
      ...(landPrior.length ? { landPrior } : {}),
      ...(airPrior.length ? { airPrior } : {}),
      ...(seaPrior.length ? { seaPrior } : {}),
      ...(Object.keys(priorAirOrigins).length ? { priorAirOrigins } : {}),
      ...(loadedSourceFlags.length ? { loadedSourceFlags } : {}),
      ...(Number.isInteger(captureEventIdx) ? { captureEventIdx } : {}),
      ...(raid && unitsToMove.some((unit) => unit.type === 'bomber' && (Number(unit.quantity) || 0) > 0)
        ? { raid: true }
        : {}),
      ...(carrying ? { paradrop: true } : {}),
    });
    this._queueAlwaysOnAa(
      moveId,
      fromTerritory,
      toTerritory,
      unitsToMove,
      unitDefs,
      carrying ? drop.path : null,
    );

    // Track air unit origins for post-combat landing (combat move only)
    if (isCombatMove) {
      for (const moveUnit of unitsToMove) {
        const def = unitDefs[moveUnit.type];
        if (def?.isAir) {
          // Calculate distance traveled
          let distance = this._calculateAirDistance(fromTerritory, toTerritory);
          if (carrying && moveUnit.type === 'bomber' && Number.isFinite(drop.distance)) {
            distance = drop.distance;
          }

          // Store origin info for this territory
          if (!this.airUnitOrigins[toTerritory]) {
            this.airUnitOrigins[toTerritory] = {};
          }

          // Track origin - if moving again, keep original origin
          const existingOrigin = this.airUnitOrigins[fromTerritory]?.[moveUnit.type];
          const arriving = existingOrigin
            ? existingOrigin.distance + distance
            : distance;
          const already = this.airUnitOrigins[toTerritory][moveUnit.type];
          if (existingOrigin) {
            // Already moved once, update destination but keep original origin
            this.airUnitOrigins[toTerritory][moveUnit.type] = {
              origin: existingOrigin.origin,
              distance: already && already.distance !== arriving
                ? Math.max(already.distance, arriving)
                : arriving,
              movement: def.movement,
            };
            // Remove from old location tracking
            delete this.airUnitOrigins[fromTerritory][moveUnit.type];
            if (options.plotCourseStep && this.airUnitOrigins[fromTerritory]
              && !Object.keys(this.airUnitOrigins[fromTerritory]).length) {
              delete this.airUnitOrigins[fromTerritory];
            }
          } else {
            // First move - record origin
            this.airUnitOrigins[toTerritory][moveUnit.type] = {
              origin: fromTerritory,
              distance: already && already.distance !== distance
                ? Math.max(already.distance, distance)
                : distance,
              movement: def.movement,
            };
          }
          // A plotted step records the steps this click spent, not a
          // distance already stored for a different stack of the same type.
          if (options.plotCourseStep) {
            const spent = moveUnit.movementUsed != null
              ? Math.max(0, Number(moveUnit.movementUsed) || 0)
              : Math.max(0, Number(options.airSpent?.[moveUnit.type]) || 0);
            const hop = distance >= 999 ? 1 : distance;
            const written = this.airUnitOrigins[toTerritory][moveUnit.type];
            this.airUnitOrigins[toTerritory][moveUnit.type] = {
              origin: spent > 0 && written?.origin ? written.origin : fromTerritory,
              distance: spent + hop,
              movement: def.movement,
            };
          }
        }
      }
    }

    const paradropLines = [];
    if (carrying) {
      if (!this.turnEvents) this.turnEvents = [];
      for (let i = 0; i < drop.infantry; i += 1) {
        const message = paradropLogLine(player.name, toTerritory);
        paradropLines.push(message);
        this.turnEvents.push({
          type: 'paradrop',
          playerId: player.id,
          round: this.round,
          turnOwnerId: player.id,
          timestamp: Date.now(),
          territory: toTerritory,
          message,
        });
      }
    }

    this._notify();
    const isAttack = isCombatMove && (isEnemy || hostileSea) && !captured;
    this._emitLedger(isAttack ? 'attack' : 'move', {
      territory: toTerritory,
      playerId: player.id,
      payload: {
        from: fromTerritory,
        to: toTerritory,
        units: summarizeUnits(unitsToMove),
        combatMove: isCombatMove,
        captured,
        cardAwarded: cardAwarded || null,
      },
    });
    return {
      success: true,
      from: fromTerritory,
      to: toTerritory,
      units: unitsToMove,
      shipIds: movedShipIds.length > 0 ? movedShipIds : undefined,
      captured,
      cardAwarded,
      isAttack,
      blitzedCaptures: blitzedCaptures.length > 0 ? blitzedCaptures : undefined,
      ...(paradropLines.length ? { paradropLines } : {}),
    };
  }

  _pushMove(entry) {
    if (!this.moveHistory) this.moveHistory = [];
    this._moveSerial = (Number(this._moveSerial) || 0) + 1;
    const id = entry?.id || `mv${this._moveSerial}`;
    this.moveHistory.push({ ...entry, id });
    return id;
  }

  _queueAlwaysOnAa(moveId, from, to, units, unitDefs, path = null) {
    if (!this.pendingFlyoverAa) this.pendingFlyoverAa = [];
    const shots = flyoverShotsForMove(this, {
      moveId,
      from,
      to,
      units,
      unitDefs,
      owner: this.currentPlayer?.id,
      path,
    });
    if (shots.length) this.pendingFlyoverAa.push(...shots);
  }

  prepareFlyoverAa(unitDefs = null) {
    const defs = unitDefs || this.unitDefs || this._aaUnitDefs || {};
    if (this._flyoverPlan) return this._flyoverPlan;
    const active = activeFlyoverShots(this.pendingFlyoverAa, this.moveHistory);
    if (!active.length) {
      this._flyoverPlan = [];
      return this._flyoverPlan;
    }
    this._flyoverPlan = planFlyoverResolution(this, defs);
    this.pendingFlyoverAa = stampFlyoverRolls(this.pendingFlyoverAa, this._flyoverPlan);
    return this._flyoverPlan;
  }

  commitFlyoverAa(choicesByTerritory = null, unitDefs = null) {
    const defs = unitDefs || this.unitDefs || this._aaUnitDefs || {};
    const pending = this.pendingFlyoverAa || [];
    const plan = this._flyoverPlan || (pending.length ? this.prepareFlyoverAa(defs) : []);
    const summary = applyFlyoverPlan(this, plan, choicesByTerritory, defs);
    this.pendingFlyoverAa = [];
    this._flyoverPlan = null;
    if (!summary.length) return summary;
    const phaseName = this.turnPhase === TURN_PHASES.NON_COMBAT_MOVE
      ? 'Non-Combat Movement'
      : 'Combat Movement';
    for (const row of summary) {
      if (!row?.territory) continue;
      this.turnEvents.push({
        type: 'aa_flyover',
        playerId: row.owner || this.currentPlayer?.id || null,
        round: this.round,
        turnOwnerId: this.currentPlayer?.id || row.owner || null,
        timestamp: Date.now(),
        territory: row.territory,
        attackerId: row.owner || null,
        defenderId: row.gunOwner || null,
        attackerLosses: row.losses || {},
        defenderLosses: {},
        phaseName,
        hits: row.hits || 0,
      });
      this.recordCombatTelemetry?.({
        kind: 'aa',
        territory: row.territory,
        hits: row.hits || 0,
        rolls: (row.rolls || []).map((die) => die.roll),
        casualties: { attacker: row.losses || {}, defender: {} },
      });
    }
    this._rebuildMatchLog();
    return summary;
  }

  _ensureMoveIds() {
    if (!this.moveHistory) this.moveHistory = [];
    for (let i = 0; i < this.moveHistory.length; i++) {
      const move = this.moveHistory[i];
      if (move && !move.id) {
        this._moveSerial = (Number(this._moveSerial) || 0) + 1;
        move.id = `mv${this._moveSerial}`;
      }
    }
  }

  _movementUndoPhaseError() {
    if (this.turnPhase === TURN_PHASES.COMBAT) {
      return { success: false, error: 'Cannot undo after combat resolve' };
    }
    if (this.turnPhase !== TURN_PHASES.COMBAT_MOVE && this.turnPhase !== TURN_PHASES.NON_COMBAT_MOVE) {
      return { success: false, error: 'Can only undo during movement phases' };
    }
    return null;
  }

  // Undo the newest movement. Same phase lock as before.
  undoLastMove() {
    const blocked = this._movementUndoPhaseError();
    if (blocked) return blocked;
    if ((this.moveHistory?.length || 0) <= (this.undoLockMoveCount || 0)) {
      return { success: false, error: 'Cannot undo a committed combat move' };
    }
    return this.undoMoveAt(this.moveHistory.length - 1);
  }

  undoMoveById(id) {
    this._ensureMoveIds();
    const want = String(id || '');
    let index = this.moveHistory.findIndex((m) => m && m.id === want);
    if (index < 0) {
      const legacy = /^idx-(\d+)$/.exec(want);
      if (legacy) index = Number(legacy[1]);
    }
    if (index < 0) return { success: false, error: 'Move not found' };
    return this.undoMoveAt(index);
  }

  // Revert every unlocked combat / non-combat move, newest first.
  undoAllMoves() {
    let undone = 0;
    let guard = 0;
    while ((this.moveHistory?.length || 0) > (this.undoLockMoveCount || 0) && guard < 40) {
      guard += 1;
      const before = this.moveHistory.length;
      const result = this.undoLastMove();
      if (!result?.success) break;
      undone += result.undone || 1;
      if (this.moveHistory.length >= before) break;
    }
    return { success: undone > 0, undone };
  }

  _moveHasLaterContinuation(index) {
    const earlier = this.moveHistory?.[index];
    if (!earlier) return false;
    for (let i = index + 1; i < this.moveHistory.length; i++) {
      if (cascadeUndoIndexes(this.moveHistory, index).includes(i) && i !== index) return true;
    }
    return false;
  }

  _moveUnitsStillAtDestination(move) {
    if (!move) return false;
    const toUnits = this.units?.[move.to] || [];
    if (move.shipIds?.length) {
      return move.shipIds.every((id) => toUnits.some((u) => u.id === id));
    }
    if (move.isAmphibious || move.loadedOntoTransport || move.loadedOntoCarrier) return true;
    const units = Array.isArray(move.units) ? move.units : [];
    if (!units.length) return false;
    for (const unit of units) {
      const need = Number(unit.quantity) || 1;
      const have = toUnits
        .filter((stack) => stack.type === unit.type && stack.owner === move.player)
        .reduce((sum, stack) => sum + (Number(stack.quantity) || 0), 0);
      if (have < need) return false;
    }
    return true;
  }

  // One Undo reverts one history row. Later hops stay until their own Undo.
  _indexesForUndo(index) {
    return [index];
  }

  // Undo one listed row. A later hop of the same units is a different row.
  undoMoveAt(index) {
    const blocked = this._movementUndoPhaseError();
    if (blocked) return blocked;
    this._ensureMoveIds();
    const lock = this.undoLockMoveCount || 0;
    if (!Number.isInteger(index) || index < lock || index >= this.moveHistory.length) {
      return { success: false, error: 'Cannot undo a committed combat move' };
    }
    // The clicked row is the only undo. A later hop, load, or unload of
    // these units is a different row and must be undone first.
    if (this._moveHasLaterContinuation(index)) {
      return { success: false, error: 'Undo the later move of these units first' };
    }
    const order = this._indexesForUndo(index);
    const player = this.currentPlayer;
    if (!player) return { success: false, error: 'No current player' };
    for (const i of order) {
      if (this.moveHistory[i]?.player !== player.id) {
        return { success: false, error: 'Cannot undo other player moves' };
      }
    }
    const moves = order.map((i) => this.moveHistory[i]);
    for (const i of order) this.moveHistory.splice(i, 1);
    for (const move of moves) this._applyMoveUndo(move);
    this.pendingFlyoverAa = dropFlyoverShots(this.pendingFlyoverAa, moves.map((move) => move?.id));
    this._flyoverPlan = null;
    const undoneMoves = moves.map((move) => ({
      ...(move?.id ? { id: String(move.id) } : {}),
      from: move?.from,
      to: move?.to,
      units: (Array.isArray(move?.units) ? move.units : []).map((unit) => ({
        type: unit?.type,
        quantity: unit?.quantity,
      })),
    }));
    try { this.onMovementUndone?.(undoneMoves); } catch { /* the log must not block the undo */ }
    this._notify();
    return { success: true, undone: moves.length, id: moves[moves.length - 1]?.id || null };
  }

  _isGroupedSeaMove(move) {
    if (!move || move.shipIds?.length || move.loadedOntoTransport || move.loadedOntoCarrier || move.isAmphibious) {
      return false;
    }
    const fromWater = !!this.territoryByName?.[move.from]?.isWater;
    const toWater = !!this.territoryByName?.[move.to]?.isWater;
    if (!fromWater || !toWater) return false;
    const units = Array.isArray(move.units) ? move.units : [];
    if (!units.length) return false;
    const defs = this._aaUnitDefs || this._unitDefs || this.unitDefs || {};
    return units.every((unit) => unit?.type && (defs[unit.type]?.isSea || isSeaUnitType(unit.type, defs)));
  }

  _restoreSeaPriorFlags(hull, row) {
    if (!hull) return;
    if (row) {
      if (Object.prototype.hasOwnProperty.call(row, 'moved')) hull.moved = !!row.moved;
      else delete hull.moved;
      if (Object.prototype.hasOwnProperty.call(row, 'movementUsed')) {
        hull.movementUsed = Number(row.movementUsed) || 0;
        if (!hull.movementUsed) delete hull.movementUsed;
      } else {
        delete hull.movementUsed;
      }
      return;
    }
    if (hull.movementUsed) {
      hull.movementUsed = Math.max(0, (Number(hull.movementUsed) || 0) - 1);
      if (!hull.movementUsed) delete hull.movementUsed;
    }
    if (!hull.movementUsed) delete hull.moved;
  }

  _putSeaHullBack(fromUnits, hull, playerId) {
    if (!hull) return;
    if (hull.id) {
      fromUnits.push(hull);
      return;
    }
    const match = fromUnits.find((unit) => (
      unit.type === hull.type
      && unit.owner === playerId
      && !unit.id
      && !!unit.moved === !!hull.moved
      && (Number(unit.movementUsed) || 0) === (Number(hull.movementUsed) || 0)
    ));
    if (match) match.quantity = (Number(match.quantity) || 0) + (Number(hull.quantity) || 0);
    else fromUnits.push(hull);
  }

  // Grouped sea hops stay undoable after a later load individualizes the hull.
  // Only hulls still at the destination go back. A sunk or removed ship is
  // not created again at the origin.
  _undoGroupedSeaMove(lastMove, fromUnits, toUnits, player) {
    const priorRows = Array.isArray(lastMove.seaPrior) ? lastMove.seaPrior.map((row) => ({ ...row })) : [];
    for (const moveUnit of lastMove.units || []) {
      let remaining = Math.max(0, Number(moveUnit.quantity) || 0);
      while (remaining > 0) {
        const rowIndex = priorRows.findIndex((row) => row?.type === moveUnit.type && (Number(row.quantity) || 0) > 0);
        const row = rowIndex >= 0 ? priorRows[rowIndex] : null;
        const nextUsed = row && Number.isFinite(Number(row.nextMovementUsed))
          ? Number(row.nextMovementUsed)
          : null;
        const candidates = toUnits.filter((unit) => (
          unit
          && unit.type === moveUnit.type
          && unit.owner === player.id
          && (Number(unit.quantity) || 0) > 0
        ));
        if (!candidates.length) break;
        candidates.sort((a, b) => {
          const score = (unit) => {
            let n = 0;
            if (nextUsed != null && (Number(unit.movementUsed) || 0) === nextUsed) n += 4;
            if (row && !!unit.moved === !!row.nextMoved) n += 2;
            if (unit.id) n += 1;
            return n;
          };
          return score(b) - score(a);
        });
        const hull = candidates[0];
        const have = Number(hull.quantity) || 0;
        const want = row ? Math.min(remaining, Number(row.quantity) || remaining) : remaining;
        const take = Math.min(have, want, remaining);
        if (take <= 0) break;
        let movedHull;
        if (hull.id || take >= have) {
          const idx = toUnits.indexOf(hull);
          if (idx >= 0) toUnits.splice(idx, 1);
          movedHull = hull;
          if (!hull.id) movedHull.quantity = take;
        } else {
          hull.quantity = have - take;
          movedHull = { ...hull, quantity: take };
        }
        this._restoreSeaPriorFlags(movedHull, row);
        // This hop started as a grouped stack. An empty hull can rejoin that
        // stack so a later grouped move still finds it.
        if (movedHull.id && !(movedHull.cargo || []).length && !(movedHull.aircraft || []).length) {
          delete movedHull.id;
        }
        this._putSeaHullBack(fromUnits, movedHull, player.id);
        remaining -= hull.id ? 1 : take;
        if (row) {
          row.quantity = (Number(row.quantity) || 0) - (hull.id ? 1 : take);
          if (row.quantity <= 0) priorRows.splice(rowIndex, 1);
        }
      }
    }
  }

  _applyMoveUndo(lastMove) {
    const player = this.currentPlayer;

    // Move units back from destination to source
    const toUnits = this.units[lastMove.to] || [];
    const fromUnits = this.units[lastMove.from] || [];

    // Handle amphibious unload (cargo was unloaded from transport)
    if (lastMove.isAmphibious && lastMove.transportId) {
      // Find the transport in the source territory (sea zone)
      const transport = fromUnits.find(u => u.id === lastMove.transportId);

      for (const moveUnit of lastMove.units) {
        // Unload marks the landed bodies moved. Take those stacks only, so a
        // garrison that was already ashore is not consumed or duplicated.
        let remaining = Math.max(0, Number(moveUnit.quantity) || 0);
        while (remaining > 0) {
          const destUnit = toUnits.find((u) => (
            u.type === moveUnit.type && u.owner === player.id && !u.id && u.moved
          ));
          if (!destUnit) break;
          const have = Number(destUnit.quantity) || 0;
          const take = Math.min(have, remaining);
          if (take <= 0) break;
          destUnit.quantity = have - take;
          remaining -= take;
          if (destUnit.quantity <= 0) {
            const idx = toUnits.indexOf(destUnit);
            if (idx >= 0) toUnits.splice(idx, 1);
          }
        }
      }

      if (transport && Array.isArray(lastMove.priorCargo)) {
        const restored = lastMove.priorCargo.map((item) => clonePlain(item));
        if (Number.isInteger(lastMove.priorCargoAt)) {
          transport.cargo = Array.isArray(transport.cargo) ? transport.cargo : [];
          const at = Math.max(0, Math.min(lastMove.priorCargoAt, transport.cargo.length));
          transport.cargo.splice(at, 0, ...restored);
        } else {
          transport.cargo = restored;
        }
      } else if (transport) {
        // Older rows stored only the counts. Put one body per slot back.
        for (const moveUnit of lastMove.units || []) {
          transport.cargo = transport.cargo || [];
          const count = Math.max(1, Number(moveUnit.quantity) || 1);
          for (let n = 0; n < count; n++) {
            transport.cargo.push({ type: moveUnit.type, owner: player.id });
          }
        }
      }

      this.units[lastMove.from] = fromUnits;
      this.units[lastMove.to] = toUnits;

      // Check if any friendly units remain in destination - if not, remove from amphibiousTerritories
      const remainingFriendly = toUnits.filter(u => u.owner === player.id);
      if (remainingFriendly.length === 0 && this.amphibiousTerritories) {
        this.amphibiousTerritories.delete(lastMove.to);
      }
      if (lastMove.captured && lastMove.previousOwner && this.territoryState[lastMove.to]) {
        this.territoryState[lastMove.to].owner = lastMove.previousOwner;
        this._sweepRadioDeception();
        this._markCaptureEventUndone(lastMove.captureEventIdx, lastMove.to, lastMove.player);
      }
      return { success: true };
    }

    // Handle individual ships (transports/carriers with cargo) moved by ID
    if (lastMove.shipIds && lastMove.shipIds.length > 0) {
      for (const shipId of lastMove.shipIds) {
        // Find ship in destination
        const shipIdx = toUnits.findIndex(u => u.id === shipId);
        if (shipIdx >= 0) {
          const ship = toUnits.splice(shipIdx, 1)[0];
          const prior = lastMove.priorShipFlags?.[shipId];
          if (prior) {
            restoreMoveFlags(ship, prior);
          } else {
            delete ship.moved;
            if (ship.movementUsed) {
              ship.movementUsed = Math.max(0, ship.movementUsed - 1);
            }
            if (!ship.movementUsed) delete ship.movementUsed;
            for (const item of [...(ship.cargo || []), ...(ship.aircraft || [])]) {
              if (!item) continue;
              delete item.moved;
              delete item.movementUsed;
            }
          }
          fromUnits.push(ship);
        }
      }
    }

    // Handle units loaded onto transports - remove from cargo
    if (lastMove.loadedOntoTransport) {
      for (const moveUnit of lastMove.units) {
        let remaining = moveUnit.quantity;
        // Find transports at destination and remove cargo
        const transports = orderedCargoHulls(toUnits, player.id, this);
        for (const transport of transports) {
          if (remaining <= 0) break;
          const cargo = transport.cargo || [];
          for (let i = cargo.length - 1; i >= 0 && remaining > 0; i--) {
            if (cargo[i].type === moveUnit.type && cargo[i].owner === player.id) {
              cargo.splice(i, 1);
              remaining--;
            }
          }
        }
      }
      const remembered = Array.isArray(lastMove.loadedSourceFlags) && lastMove.loadedSourceFlags.length > 0;
      const rows = remembered
        ? lastMove.loadedSourceFlags
        : (lastMove.units || []).map((unit) => ({ type: unit.type, quantity: unit.quantity }));
      for (const row of rows) {
        if (remembered) {
          restoreLoadedRow(fromUnits, player.id, row);
          continue;
        }
        // Older rows did not store the source flags.
        const sourceUnit = fromUnits.find(u => u.type === row.type && u.owner === player.id && !u.id);
        const qty = Number(row.quantity) || 0;
        if (sourceUnit) {
          sourceUnit.quantity += qty;
          delete sourceUnit.moved;
        } else {
          fromUnits.push({
            type: row.type,
            quantity: qty,
            owner: player.id,
          });
        }
      }
    } else if (lastMove.loadedOntoCarrier) {
      // Handle aircraft loaded onto carriers - remove from carrier.aircraft
      for (const moveUnit of lastMove.units) {
        let remaining = moveUnit.quantity;
        // Find carriers at destination and remove aircraft
        const carriers = toUnits.filter(u => u.type === 'carrier' && u.owner === player.id);
        for (const carrier of carriers) {
          if (remaining <= 0) break;
          const aircraft = carrier.aircraft || [];
          for (let i = aircraft.length - 1; i >= 0 && remaining > 0; i--) {
            if (aircraft[i].type === moveUnit.type && aircraft[i].owner === player.id) {
              aircraft.splice(i, 1);
              remaining--;
            }
          }
        }

        // Add back to source (without moved flag)
        const airRows = (lastMove.airPrior || []).filter((row) => row.type === moveUnit.type);
        if (airRows.length) {
          for (const row of airRows) restoreGroupedAirRow(fromUnits, player.id, row, row.quantity);
        } else {
          const sourceUnit = fromUnits.find(u => u.type === moveUnit.type && u.owner === player.id && !u.id);
          if (sourceUnit) {
            sourceUnit.quantity += moveUnit.quantity;
            delete sourceUnit.moved;
          } else {
            fromUnits.push({
              type: moveUnit.type,
              quantity: moveUnit.quantity,
              owner: player.id,
            });
          }
        }
      }
    } else if (this._isGroupedSeaMove(lastMove)) {
      this._undoGroupedSeaMove(lastMove, fromUnits, toUnits, player);
    } else {
      // Handle regular units (aggregated by type). Only units still at the
      // destination go back. A stack already removed (sunk, captured, or
      // otherwise gone) must not be created again at the origin.
      for (const moveUnit of lastMove.units) {
        const wantRaid = !!lastMove.raid && moveUnit.type === 'bomber';
        const wantParadrop = !!lastMove.paradrop;
        const airRows = (lastMove.airPrior || []).filter((row) => row?.type === moveUnit.type && !row.onCarrier);
        if (airRows.length) {
          for (const row of airRows) {
            const dest = takeMovedAir(toUnits, player.id, row);
            const have = Number(dest?.quantity) || 0;
            const take = Math.min(have, Number(row.quantity) || 0);
            if (!dest || take <= 0) continue;
            dest.quantity = have - take;
            if (dest.quantity <= 0) {
              const idx = toUnits.indexOf(dest);
              if (idx >= 0) toUnits.splice(idx, 1);
            }
            restoreGroupedAirRow(fromUnits, player.id, row, take);
          }
          continue;
        }
        const priorRows = (lastMove.landPrior || []).filter((row) => row?.type === moveUnit.type);
        if (priorRows.length) {
          for (const row of priorRows) {
            const nextUsed = Number(row.nextMovementUsed) || 0;
            let dest = toUnits.find((unit) => (
              unit.type === row.type && unit.owner === player.id && !unit.id
              && (Number(unit.movementUsed) || 0) === nextUsed
              && !!unit.moved === !!row.nextMoved
            ));
            if (!dest) {
              dest = toUnits.find((unit) => (
                unit.type === row.type && unit.owner === player.id && !unit.id && !!unit.moved === !!row.nextMoved
              ));
            }
            const have = Number(dest?.quantity) || 0;
            const take = Math.min(have, Number(row.quantity) || 0);
            if (!dest || take <= 0) continue;
            dest.quantity = have - take;
            if (dest.quantity <= 0) {
              const idx = toUnits.indexOf(dest);
              if (idx >= 0) toUnits.splice(idx, 1);
            }
            const priorUsed = Number(row.movementUsed) || 0;
            const priorMoved = !!row.moved;
            const source = fromUnits.find((unit) => (
              unit.type === row.type && unit.owner === player.id && !unit.id
              && (Number(unit.movementUsed) || 0) === priorUsed
              && !!unit.moved === priorMoved
            ));
            if (source) source.quantity += take;
            else {
              fromUnits.push({
                type: row.type,
                quantity: take,
                owner: player.id,
                ...(priorUsed ? { movementUsed: priorUsed } : {}),
                ...(priorMoved ? { moved: true } : {}),
              });
            }
          }
          continue;
        }
        const destUnit = toUnits.find(u => (
          u.type === moveUnit.type && u.owner === player.id && !u.id
          && !!u.raid === wantRaid && !!u.moved
          && !!u.paradropTurn === wantParadrop
        )) || toUnits.find(u => (
          u.type === moveUnit.type && u.owner === player.id && !u.id
          && !!u.raid === wantRaid
          && !!u.paradropTurn === wantParadrop
        ));
        const have = Number(destUnit?.quantity) || 0;
        const take = Math.min(have, Number(moveUnit.quantity) || 0);
        if (!destUnit || take <= 0) continue;
        destUnit.quantity = have - take;
        if (destUnit.quantity <= 0) {
          const idx = toUnits.indexOf(destUnit);
          toUnits.splice(idx, 1);
        }

        const sourceUnit = fromUnits.find(u => (
          u.type === moveUnit.type && u.owner === player.id && !u.id && !u.moved && !!u.raid === wantRaid
        )) || fromUnits.find(u => u.type === moveUnit.type && u.owner === player.id && !u.id && !u.moved);
        if (sourceUnit) {
          sourceUnit.quantity += take;
        } else {
          fromUnits.push({
            type: moveUnit.type,
            quantity: take,
            owner: player.id,
            ...(wantRaid ? { raid: true } : {}),
          });
        }
      }
      const launched = lastMove.launchedFromCarrier || null;
      if (launched) {
        const defs = this._unitDefs || this.unitDefs || {
          carrier: { aircraftCapacity: 2, canCarry: ['fighter', 'tacticalBomber'] },
        };
        for (const [type, qty] of Object.entries(launched)) {
          let left = Number(qty) || 0;
          const loose = fromUnits.find((u) => u.type === type && u.owner === player.id && !u.id);
          if (!loose || left <= 0) continue;
          const take = Math.min(loose.quantity || 0, left);
          loose.quantity -= take;
          if (loose.quantity <= 0) {
            const idx = fromUnits.indexOf(loose);
            if (idx >= 0) fromUnits.splice(idx, 1);
          }
          for (let i = 0; i < take; i++) {
            loadOneAirOntoCarrier(this, lastMove.from, type, player.id, defs);
          }
        }
      }
    }

    this.units[lastMove.from] = fromUnits;
    this.units[lastMove.to] = toUnits;

    // If territory was captured by this move, restore previous owner
    if (lastMove.captured && lastMove.previousOwner) {
      this.territoryState[lastMove.to].owner = lastMove.previousOwner;
      this._sweepRadioDeception();
      this._markCaptureEventUndone(lastMove.captureEventIdx, lastMove.to, lastMove.player);
    }

    // Restore blitzed territories to their previous owners
    if (lastMove.blitzedCaptures && lastMove.blitzedCaptures.length > 0) {
      for (const blitzed of lastMove.blitzedCaptures) {
        this.territoryState[blitzed.territory].owner = blitzed.previousOwner;
        this._markCaptureEventUndone(blitzed.captureEventIdx, blitzed.territory, lastMove.player);
      }
      this._sweepRadioDeception();
    }

    // Put the air-origin book back to the entries this move replaced.
    // Older rows only know to drop the destination entry.
    if (lastMove.priorAirOrigins) {
      if (!this.airUnitOrigins) this.airUnitOrigins = {};
      for (const [type, snap] of Object.entries(lastMove.priorAirOrigins)) {
        writeOriginSnap(this.airUnitOrigins, lastMove.to, type, snap?.to);
        writeOriginSnap(this.airUnitOrigins, lastMove.from, type, snap?.from);
      }
    } else if (this.airUnitOrigins && this.airUnitOrigins[lastMove.to]) {
      for (const moveUnit of lastMove.units) {
        if (this.airUnitOrigins[lastMove.to][moveUnit.type]) {
          delete this.airUnitOrigins[lastMove.to][moveUnit.type];
        }
      }
      if (Object.keys(this.airUnitOrigins[lastMove.to]).length === 0) {
        delete this.airUnitOrigins[lastMove.to];
      }
    }
    return { success: true };
  }

  // Retreat all attacking units from a combat territory back to where they came from
  retreatFromCombat(combatTerritory) {
    const player = this.currentPlayer;
    if (!player) return { success: false, error: 'No current player' };

    // Find all moves that went TO this combat territory
    const movesToRetreat = this.moveHistory.filter(m =>
      m.to === combatTerritory && m.player === player.id
    );

    if (movesToRetreat.length === 0) {
      return { success: false, error: 'No moves to retreat' };
    }

    const combatUnits = this.units[combatTerritory] || [];
    const unitDefs = this._unitDefs || this.unitDefs || {};

    // Move each unit back to its origin. Sea units only return to sea.
    for (const move of movesToRetreat) {
      const fromUnits = this.units[move.from] || [];
      const originWater = !!this.territoryByName[move.from]?.isWater;

      for (const moveUnit of move.units) {
        const sea = isSeaUnitType(moveUnit.type, unitDefs);
        if (!isAirUnitType(moveUnit.type, unitDefs) && sea !== originWater) continue;
        // Find unit in combat territory
        const combatUnit = combatUnits.find(u =>
          u.type === moveUnit.type && u.owner === player.id && !isRaidMission(u)
        );

        if (combatUnit) {
          // Calculate how many to retreat (might be fewer due to casualties)
          const retreatQty = Math.min(combatUnit.quantity, moveUnit.quantity);

          if (retreatQty > 0) {
            // Remove from combat territory
            combatUnit.quantity -= retreatQty;
            if (combatUnit.quantity <= 0) {
              const idx = combatUnits.indexOf(combatUnit);
              combatUnits.splice(idx, 1);
            }

            // Add back to origin territory
            const originUnit = fromUnits.find(u =>
              u.type === moveUnit.type && u.owner === player.id
            );
            if (originUnit) {
              originUnit.quantity += retreatQty;
            } else {
              fromUnits.push({
                type: moveUnit.type,
                quantity: retreatQty,
                owner: player.id,
              });
            }
            this.units[move.from] = fromUnits;
          }
        }
      }
    }

    this.units[combatTerritory] = combatUnits;
    this._notify();
    return { success: true };
  }

  // Get valid retreat destinations for a combat territory (A&A rule: territories units came from)
  getRetreatDestinations(combatTerritory) {
    const player = this.currentPlayer;
    if (!player) return [];

    // Find all moves that went TO this combat territory
    const movesToRetreat = this.moveHistory.filter(m =>
      m.to === combatTerritory && m.player === player.id
    );

    const battleWater = !!this.territoryByName[combatTerritory]?.isWater;
    if (!battleWater) {
      const origins = this._landRetreatDestinations(player, combatTerritory, movesToRetreat);
      if (!paradropRetreatApplies(this, combatTerritory, player.id)) return origins;
      const extra = [];
      for (const name of adjacentFriendlyLand(this, combatTerritory, player.id)) {
        if (!origins.includes(name)) extra.push(name);
      }
      return origins.concat(extra);
    }

    return this._seaRetreatDestinations(player, combatTerritory, movesToRetreat);
  }

  // Sea retreat: one adjacent sea zone that at least one attacking unit
  // entered the battle from. A two-zone sail stores that last step, and an
  // older row is recovered from the sea path. Hostile ships, an open battle,
  // and a battle already resolved this phase are not destinations.
  _seaRetreatDestinations(player, combatTerritory, movesToRetreat) {
    const destinations = [];
    const seen = new Set();
    for (const move of movesToRetreat || []) {
      const listed = Array.isArray(move?.units) ? move.units : null;
      if (listed && listed.length > 0 && !listed.some((unit) => unit?.type || (Number(unit?.quantity) || 0) > 0)) {
        continue;
      }
      const origin = this._retreatSeaOrigin(move, combatTerritory, player);
      if (!origin || seen.has(origin)) continue;
      seen.add(origin);
      destinations.push(origin);
    }
    return destinations;
  }

  // Last sea zone on the path before the battle. Adjacent sails return from.
  _seaEntryZone(from, to, playerId, isCombatMove = true, movementRange = 4) {
    if (!from || !to || from === to) return null;
    if (!this.territoryByName[from]?.isWater || !this.territoryByName[to]?.isWater) return null;
    if (this.getConnections(to).includes(from)) return from;
    const range = Math.max(1, Number(movementRange) || 1);
    if (range <= 1) return null;
    const path = this.getReachableTerritoriesForSea(from, range, playerId, isCombatMove).get(to)?.path;
    if (!Array.isArray(path) || path.length < 2) return null;
    const entered = path[path.length - 2];
    if (!entered || !this.territoryByName[entered]?.isWater) return null;
    return entered;
  }

  _retreatSeaOrigin(move, combatTerritory, player) {
    const from = move?.from || null;
    const recovered = this._seaEntryZone(from, combatTerritory, player?.id, true, 4);
    const candidates = [move?.enteredFrom, from, recovered];
    const seen = new Set();
    for (const zone of candidates) {
      if (!zone || seen.has(zone) || zone === combatTerritory) continue;
      seen.add(zone);
      if (!this.territoryByName[zone]?.isWater || this.territoryByName[zone]?.impassable) continue;
      const linked = this.getConnections(combatTerritory).includes(zone) || zone === recovered;
      if (!linked) continue;
      if (!this.canalTransitAllowed(combatTerritory, zone, player?.id)) continue;
      if (this._seaRetreatBlocked(player, zone)) continue;
      return zone;
    }
    return null;
  }

  _seaRetreatBlocked(player, zone) {
    if ((this.combatQueue || []).includes(zone)) return true;
    if (this._openBattles?.has(zone)) return true;
    if (this.clearedSeaZones?.has(zone)) return true;
    if (this._resolvedSeaCombats?.has(zone)) return true;
    return !seaZoneIsFriendly(this, zone, player?.id);
  }

  // Land retreat: one adjacent friendly territory that at least one
  // attacking unit moved from. A land bridge counts as adjacent when the
  // same block test that normal land movement uses leaves it open,
  // including the Red Sea bridge. Every land unit in the battle goes there.
  _landRetreatDestinations(player, combatTerritory, movesToRetreat) {
    const adjacent = new Set(this.territoryByName[combatTerritory]?.connections || []);
    const destinations = [];
    const seen = new Set();
    for (const move of movesToRetreat || []) {
      const from = move?.from;
      if (!from || seen.has(from)) continue;
      const info = this.territoryByName[from];
      if (!info || info.isWater || info.impassable) continue;
      const owner = this.getOwner(from);
      if (owner !== player.id && !this.areAllies(player.id, owner)) continue;
      const bridged = this.hasLandBridge(combatTerritory, from);
      if (!adjacent.has(from) && !bridged) continue;
      if (bridged && this.landBridgeBlocks(combatTerritory, from, player.id)) continue;
      seen.add(from);
      destinations.push(from);
    }
    return destinations;
  }

  // Put fighters or tactical bombers onto a friendly carrier already at
  // the retreat sea zone. A bomber is not a carrier type. Returns how
  // many were embarked. The rest stay off the sea zone.
  _embarkRetreatingAir(destination, unit) {
    const unitDefs = this._unitDefs || this.unitDefs || {};
    const carrierDef = unitDefs.carrier || {};
    const allowed = new Set(carrierDef.canCarry || ['fighter', 'tacticalBomber']);
    if (!allowed.has(unit?.type) || unit.type === 'bomber') return 0;
    let left = Math.max(0, Number(unit.quantity) || 0);
    const owner = unit.owner || this.currentPlayer?.id;
    for (const carrier of this.units[destination] || []) {
      if (left <= 0) break;
      if (!isLandingCarrier(this, carrier, owner)) continue;
      const hulls = carrier.id ? 1 : Math.max(1, Number(carrier.quantity) || 1);
      const cap = carrierCapacity(unitDefs, this, carrier.owner) * hulls;
      carrier.aircraft = Array.isArray(carrier.aircraft) ? carrier.aircraft : [];
      const room = Math.max(0, cap - carrier.aircraft.length);
      const take = Math.min(room, left);
      for (let i = 0; i < take; i++) {
        carrier.aircraft.push({ type: unit.type, owner });
      }
      left -= take;
    }
    return (Number(unit.quantity) || 0) - left;
  }

  // AI retreat: each aircraft takes the closest friendly land, otherwise a
  // carrier. No legal option is parked for the end-of-NCM check.
  _landRetreatingAir(combatTerritory, unitDefs = this._unitDefs || this.unitDefs || {}) {
    const player = this.currentPlayer;
    if (!player) return { landed: 0, parked: 0 };
    let landed = 0;
    let parked = 0;
    const stacks = (this.units[combatTerritory] || []).filter((unit) => (
      unit.owner === player.id
      && isAirUnitType(unit.type, unitDefs)
      && (Number(unit.quantity) || 0) > 0
    ));
    for (const unit of stacks) {
      let left = Number(unit.quantity) || 0;
      let guard = 0;
      while (left > 0 && guard++ < 40) {
        const options = (this.getAirLandingOptions(combatTerritory, unit.type, unitDefs) || [])
          .filter((opt) => airMayUseLandingOption(unit.type, opt));
        const choice = this._preferAiAirLanding(options);
        if (!choice?.territory) {
          const origin = this.units[combatTerritory] || [];
          const taken = takeAirUnitsFromTerritory(origin, {
            type: unit.type,
            owner: player.id,
            quantity: left,
          });
          this.units[combatTerritory] = origin;
          if (taken > 0) {
            parked += taken;
            this.addPendingAirLandings(combatTerritory, [{
              id: unit.id || `${unit.type}_retreat`,
              type: unit.type,
              quantity: taken,
              owner: player.id,
              parked: true,
            }]);
          }
          left = 0;
          break;
        }
        const applied = applyAirLandingPlan({
          units: this.units,
          territoryByName: this.territoryByName,
          originTerritory: combatTerritory,
          owner: player.id,
          plan: [{
            id: `${unit.type}_retreat_${guard}`,
            type: unit.type,
            quantity: 1,
            destination: choice.territory,
          }],
          unitDefs,
          gameState: this,
        });
        const moved = (applied || []).reduce((sum, item) => (
          sum + (item.stayed ? 0 : (item.quantity || 0))
        ), 0);
        if (moved <= 0) break;
        landed += moved;
        left -= moved;
      }
    }
    return { landed, parked };
  }

  // Ships and land units retreat together to one territory. Aircraft do not.
  retreatToTerritory(combatTerritory, destination) {
    const player = this.currentPlayer;
    if (!player) return { success: false, error: 'No current player' };

    const validDestinations = this.getRetreatDestinations(combatTerritory);
    if (!validDestinations.includes(destination)) {
      return { success: false, error: 'Invalid retreat destination' };
    }

    // Units already lost this battle belong in the log even when the fleet leaves.
    this._flushCombatLossLedger(combatTerritory, 'defender');

    const combatUnits = this.units[combatTerritory] || [];
    const destUnits = this.units[destination] || [];
    const unitDefs = this._unitDefs || this.unitDefs || {};

    // Move the player's ships and land units to the one destination.
    // Aircraft stay over the battle for the landing picker, using remaining
    // movement. Nothing in range is parked, not deleted.
    const unitsToRetreat = combatUnits.filter(u =>
      u.owner === player.id && u.type !== 'factory' && (Number(u.quantity) || 0) > 0
    );
    const loggedUnits = unitsToRetreat.map((unit) => ({
      type: unit.type,
      quantity: Number(unit.quantity) || 0,
      owner: unit.owner || player.id,
    }));

    const deliver = (unit) => {
      const copy = persistableUnit(unit);
      if (!copy || (Number(copy.quantity) || 0) <= 0) return;
      copy.owner = unit.owner || player.id;
      if (copy.id) {
        const same = destUnits.find((row) => row.id === copy.id);
        if (same) same.quantity = (Number(same.quantity) || 0) + copy.quantity;
        else destUnits.push(copy);
        return;
      }
      const destUnit = destUnits.find((row) => (
        row.type === copy.type && row.owner === copy.owner && !row.id
      ));
      if (destUnit) {
        destUnit.quantity = (Number(destUnit.quantity) || 0) + copy.quantity;
        if (copy.damaged) {
          destUnit.damaged = true;
          destUnit.damagedCount = (Number(destUnit.damagedCount) || 0) + (Number(copy.damagedCount) || 0);
        }
      } else {
        destUnits.push(copy);
      }
    };

    const destWater = !!this.territoryByName[destination]?.isWater;
    for (const unit of unitsToRetreat) {
      if (isAirUnitType(unit.type, unitDefs)) continue;
      // Sea units stay in the sea zone when the chosen origin is land.
      if (isSeaUnitType(unit.type, unitDefs) !== destWater) continue;
      deliver(unit);
      unit.quantity = 0;
    }
    this.units[destination] = destUnits;
    // Aircraft stay in the contested space on every map, land and sea.
    // They land during Noncombat Move, the same as aircraft that fought on.

    // Clean up empty units
    this.units[combatTerritory] = combatUnits.filter(u => (Number(u.quantity) || 0) > 0);
    this.units[destination] = destUnits;
    // The opening AA shot is once per battle. Leaving the round count set
    // made the next battle in this territory skip AA.
    this._endBattle(combatTerritory);

    this._notify();
    this._emitLedger('retreat', {
      territory: combatTerritory,
      playerId: player.id,
      payload: {
        destination,
        units: summarizeUnits(loggedUnits),
      },
    }, { includeDestroyed: false });
    return { success: true };
  }

  // Detect territories where combat should occur
  // Per A&A rules: Naval battles are resolved before land battles (amphibious assaults)
  _detectCombats(unitDefs = this._unitDefs || {}) {
    // Finalize leftover land holds before wiping the queue. Otherwise a
    // dismissed overlay / last-defender-dead hex is dropped and never
    // flips political control (35RB85 / 9.20.26.02).
    finalizeAttackerHoldsOnBoard(this, { unitDefs });
    // A new Conduct Combat phase is a new set of battles. A round count left
    // over from an earlier phase must not skip that battle's opening AA shot.
    this._combatRoundsTracker = {};
    this._openBattles = new Set();
    this.combatQueue = [];
    this.clearedSeaZones = new Set(); // Track sea zones cleared for shore bombardment
    this._resolvedSeaCombats = new Set();
    // Note: amphibiousTerritories is set during combat move and used during combat phase
    const player = this.currentPlayer;
    if (!player) return;

    const navalCombats = [];
    const landCombats = [];
    const raidTerritories = [];

    for (const [territory, units] of Object.entries(this.units)) {
      const hasPlayerUnits = units.some(u => (
        u.owner === player.id && !isRaidMission(u) && (Number(u.quantity) || 0) > 0
      ));
      const hasEnemyUnits = units.some(u =>
        u.owner !== player.id && !this.areAllies(player.id, u.owner)
      );

      if (hasPlayerUnits && hasEnemyUnits) {
        const t = this.territoryByName[territory];
        if (t?.isWater) {
          navalCombats.push(territory);
        } else {
          landCombats.push(territory);
        }
      }

      if (units.some(u => (
        u.owner === player.id && u.raid === true && u.type === 'bomber' && (Number(u.quantity) || 0) > 0
      ))) {
        raidTerritories.push(territory);
      }
    }

    // Naval battles first, then land battles. Raids are a separate queue.
    this.combatQueue = [...navalCombats, ...landCombats];
    this.raidQueue = raidTerritories;
  }

  // Mark a sea zone as cleared for shore bombardment (after winning naval battle)
  markSeaZoneCleared(seaZone) {
    if (!this.clearedSeaZones) this.clearedSeaZones = new Set();
    this.clearedSeaZones.add(seaZone);
  }

  // Check if a sea zone is clear for shore bombardment
  // Per A&A rules: If there was a naval battle, NO bombardment is allowed (even if you won)
  isSeaZoneClearedForBombardment(seaZone) {
    const units = this.units[seaZone] || [];
    const player = this.currentPlayer;
    if (!player) return false;

    // If a naval battle occurred here this turn, no bombardment allowed
    if (this.clearedSeaZones?.has(seaZone)) {
      return false; // Had naval battle - no bombardment per A&A rules
    }

    // Check for enemy combat units (anything that isn't ours or an ally's)
    const hasEnemyCombatUnits = units.some(u => {
      if (u.owner === player.id) return false;
      if (this.areAllies(player.id, u.owner)) return false;
      // Any enemy unit in sea zone blocks bombardment
      return true;
    });

    // Only allow bombardment if no enemy ships and no naval battle
    return !hasEnemyCombatUnits;
  }

  // Check if a territory has amphibious attackers (units unloaded from transports)
  hasAmphibiousAssault(territory) {
    return this.amphibiousTerritories?.has(territory) || false;
  }

  // Get land territories dependent on a specific sea zone for amphibious assault
  getAmphibiousAssaultsFromSeaZone(seaZone) {
    const dependent = [];
    for (const [landTerritory, details] of Object.entries(this.amphibiousAssaultDetails || {})) {
      if (details.seaZone === seaZone) {
        dependent.push(landTerritory);
      }
    }
    return dependent;
  }

  // Cancel amphibious assault when naval combat is lost
  // Per A&A rules: if you lose the naval battle, troops on transports are destroyed
  cancelAmphibiousAssault(landTerritory) {
    const details = this.amphibiousAssaultDetails?.[landTerritory];
    if (!details) return { cancelled: false };

    const player = this.currentPlayer;
    if (!player) return { cancelled: false };

    const units = this.units[landTerritory] || [];
    const destroyedUnits = [];

    // Remove the amphibious units from the land territory
    for (const amphibUnit of details.units) {
      const landUnit = units.find(u =>
        u.type === amphibUnit.type &&
        u.owner === amphibUnit.owner
      );
      if (landUnit) {
        const toRemove = Math.min(landUnit.quantity, amphibUnit.quantity);
        landUnit.quantity -= toRemove;
        destroyedUnits.push({ type: amphibUnit.type, quantity: toRemove });
      }
    }

    // Clean up units with 0 quantity
    this.units[landTerritory] = units.filter(u => u.quantity > 0);

    // Remove from amphibious tracking
    this.amphibiousTerritories.delete(landTerritory);
    delete this.amphibiousAssaultDetails[landTerritory];

    // Remove from combat queue if no attackers remain
    const remainingAttackers = (this.units[landTerritory] || [])
      .filter(u => u.owner === player.id);
    if (remainingAttackers.length === 0) {
      this.combatQueue = this.combatQueue.filter(t => t !== landTerritory);
    }

    this._notify();
    return { cancelled: true, destroyedUnits };
  }

  // Check if a sea zone has a contested naval battle blocking amphibious assault
  hasContestedSeaZoneForAmphibious(landTerritory) {
    const details = this.amphibiousAssaultDetails?.[landTerritory];
    if (!details) return false;

    const seaZone = details.seaZone;
    const player = this.currentPlayer;
    if (!player) return false;

    const seaUnits = this.units[seaZone] || [];
    const hasEnemyShips = seaUnits.some(u =>
      u.owner !== player.id && !this.areAllies(player.id, u.owner)
    );

    return hasEnemyShips;
  }

  // Human combat may pick any queued battle. A land battle whose troops
  // came from a sea zone that is still queued has to wait for that battle.
  amphibiousSeaStillQueued(territory) {
    const seaZone = this.amphibiousAssaultDetails?.[territory]?.seaZone;
    if (!seaZone) return '';
    return (this.combatQueue || []).includes(seaZone) ? seaZone : '';
  }

  moveCombatToFront(territory) {
    const queue = this.combatQueue || [];
    const idx = queue.indexOf(territory);
    if (idx < 0) return { success: false, reason: 'not queued' };
    const blockingSea = this.amphibiousSeaStillQueued(territory);
    if (blockingSea) return { success: false, reason: `after ${blockingSea}` };
    const locked = this.activeCombatSession;
    if (locked && combatSessionLocked(locked) && locked.territory && locked.territory !== territory) {
      return { success: false, reason: 'battle in progress' };
    }
    if (idx > 0) {
      queue.splice(idx, 1);
      queue.unshift(territory);
      this.combatQueue = queue;
      this._notify();
    }
    return { success: true };
  }

  _launchCarrierAircraft(units) {
    for (const unit of units || []) {
      if (unit?.type !== 'carrier' || !Array.isArray(unit.aircraft) || unit.aircraft.length === 0) continue;
      for (const craft of unit.aircraft) {
        if (!craft?.type) continue;
        const qty = Number(craft.quantity) || 1;
        const existing = units.find((other) => (
          other !== unit
          && other.fromCarrier
          && other.type === craft.type
          && other.owner === craft.owner
        ));
        if (existing) existing.quantity = (Number(existing.quantity) || 0) + qty;
        else {
          units.push({
            type: craft.type,
            quantity: qty,
            owner: craft.owner,
            fromCarrier: true,
            ...(craft.moved ? { moved: true } : {}),
          });
        }
      }
      unit.aircraft = [];
    }
  }

  _noteSunkCargo(unit) {
    if (!unit || unit._cargoNoted) return;
    if ((Number(unit.quantity) || 0) > 0) return;
    if (unit.type !== 'transport' && unit.type !== 'carrier' && unit.type !== 'cruiser') return;
    unit._cargoNoted = true;
    const rows = [];
    const manifest = unit.type === 'carrier' ? unit.aircraft : unit.cargo;
    for (const item of manifest || []) {
      if (!item?.type) continue;
      rows.push({
        owner: item.owner || unit.owner,
        type: item.type,
        quantity: Number(item.quantity) || 1,
      });
    }
    if (!this._pendingCarriedLosses) this._pendingCarriedLosses = [];
    this._pendingCarriedLosses.push(...rows);
    if (unit.type === 'transport' || unit.type === 'cruiser') unit.cargo = [];
    if (unit.type === 'carrier') unit.aircraft = [];
  }

  _dropDefenderAirWithoutCarrier(units, attackerId, unitDefs) {
    const carriers = (units || []).filter((unit) => unit.type === 'carrier' && (Number(unit.quantity) || 0) > 0);
    const hasRoom = (owner) => carriers.some((carrier) => (
      carrier.owner === owner || this.areAllies(carrier.owner, owner) || this.areAllies(owner, carrier.owner)
    ));
    for (let i = (units || []).length - 1; i >= 0; i--) {
      const unit = units[i];
      if (!unit?.fromCarrier || !unitDefs?.[unit.type]?.isAir) continue;
      if (unit.owner === attackerId) continue;
      if (hasRoom(unit.owner)) continue;
      units.splice(i, 1);
    }
  }

  _restowCarrierAir(units, unitDefs) {
    const allowed = unitDefs?.carrier?.canCarry;
    for (const air of units || []) {
      if (!air?.fromCarrier || (Number(air.quantity) || 0) <= 0) continue;
      if (Array.isArray(allowed) && !allowed.includes(air.type)) continue;
      let left = Number(air.quantity) || 0;
      const carriers = units.filter((unit) => (
        unit.type === 'carrier'
        && (Number(unit.quantity) || 0) > 0
        && (unit.owner === air.owner || this.areAllies(unit.owner, air.owner) || this.areAllies(air.owner, unit.owner))
      ));
      for (const carrier of carriers) {
        if (left <= 0) break;
        const hulls = carrier.id ? 1 : (Number(carrier.quantity) || 1);
        carrier.aircraft = carrier.aircraft || [];
        const room = Math.max(0, hulls * carrierCapacity(unitDefs, this, carrier.owner) - carrier.aircraft.length);
        const take = Math.min(room, left);
        for (let i = 0; i < take; i++) {
          carrier.aircraft.push({ type: air.type, owner: air.owner });
        }
        left -= take;
      }
      air.quantity = left;
    }
    for (let i = units.length - 1; i >= 0; i--) {
      if (units[i]?.fromCarrier && (Number(units[i].quantity) || 0) <= 0) units.splice(i, 1);
      else if (units[i]?.fromCarrier) delete units[i].fromCarrier;
    }
  }

  _addCarriedLossesToLedger(territory) {
    const ledger = this._combatLossLedger?.[territory];
    const rows = this._pendingCarriedLosses || [];
    this._pendingCarriedLosses = [];
    if (!ledger) return;
    for (const row of rows) {
      if (!row?.owner || !row.type || !(row.quantity > 0)) continue;
      const bucket = ledger.byOwner[row.owner] || (ledger.byOwner[row.owner] = {});
      bucket[row.type] = (bucket[row.type] || 0) + row.quantity;
    }
  }

  // Transports with no hittable escort are removed when the other side can
  // hit them. No dice. A submarine aircraft cannot hit does not escort them.
  _scrapUndefendedTransports(attackers, defenders, unitDefs) {
    const scrap = (list) => {
      for (const unit of list || []) {
        if (unit?.type !== 'transport') continue;
        const qty = Number(unit.quantity) || 0;
        if (qty <= 0) continue;
        unit.quantity = 0;
        this._noteSunkCargo(unit);
      }
    };
    if (transportsLackAShield(defenders, attackers, unitDefs, 'attack')) scrap(defenders);
    if (transportsLackAShield(attackers, defenders, unitDefs, 'defense')) scrap(attackers);
  }

  // A battle is open until it resolves or retreats. A leftover round count
  // from an earlier battle must not skip this battle's opening AA shot.
  _beginBattleRound(territory) {
    if (!this._openBattles) this._openBattles = new Set();
    if (!this._combatRoundsTracker) this._combatRoundsTracker = {};
    if (!this._openBattles.has(territory)) {
      this._openBattles.add(territory);
      this._combatRoundsTracker[territory] = 0;
    }
    this._combatRoundsTracker[territory] = (this._combatRoundsTracker[territory] || 0) + 1;
    return this._combatRoundsTracker[territory];
  }

  _endBattle(territory) {
    if (this._combatRoundsTracker) delete this._combatRoundsTracker[territory];
    this._openBattles?.delete(territory);
    if (territory && this.territoryByName?.[territory]?.isWater) {
      if (!this._resolvedSeaCombats) this._resolvedSeaCombats = new Set();
      this._resolvedSeaCombats.add(territory);
    }
  }

  // Opening AA shot, once, when an auto-resolved land battle starts. Human
  // combat rolls the same shot once, when the battle opens. One die per
  // attacking aircraft, and that die's hit kills that aircraft. Classic hits
  // on 1. Wasserfall hits on 2 or less. A later round of the same battle
  // does not fire again. Catalog defense stays 0, so this shot is not the
  // general combat roll. Factory AA is a separate raid and does not come
  // through here.
  _fireOpeningAaVolley(attackers, defenders, unitDefs) {
    const guns = (defenders || []).filter((unit) => (
      unit?.type === 'aaGun' && (Number(unit.quantity) || 0) > 0
    ));
    if (!guns.length) return null;
    const need = defendingAaNeed(this, guns);
    let seat = null;
    for (const gun of guns) {
      if (aaGunDefendValue(this, gun.owner) !== need) continue;
      seat = gun.owner || null;
      if (seat) break;
    }
    if (!seat) seat = guns[0].owner || null;
    const shots = aaPlaneShots(attackers, unitDefs);
    if (!shots.length) return null;
    const rolls = [];
    let hits = 0;
    for (const shot of shots) {
      const roll = this._rollDie({
        context: 'aa',
        side: 'defender',
        unit: 'aaGun',
        need,
        playerSeat: seat,
      });
      const hit = roll <= need;
      rolls.push({ roll, hit, planeId: shot.id, type: shot.type });
      if (hit) hits += 1;
    }
    const beforeBombers = paradropBomberCount(attackers);
    const losses = applyAaRolls(shots, rolls, unitDefs);
    const cargo = removeParadropInfantry(attackers, beforeBombers - paradropBomberCount(attackers));
    if (cargo > 0) losses.infantry = (losses.infantry || 0) + cargo;
    return { need, rolls, hits, losses };
  }

  _finishOpeningAaWipe(territory, beforeCounts, player, aaLosses) {
    if (aaLosses && Object.keys(aaLosses).length) {
      this._pushAaCasualtyStep(territory, aaLosses, player?.id);
    } else {
      this._noteCombatRoundLosses(territory, beforeCounts, { asVolley: false });
    }
    this._flushCombatLossLedger(territory, 'defender');
    this.combatQueue = this.combatQueue.filter((name) => name !== territory);
    this._endBattle(territory);
    this._diceBattle = null;
    this._notify();
    flushDiceBuffer(this);
    this._emitLedger('combat', {
      territory,
      playerId: player.id,
      payload: { action: 'resolveCombat', winner: 'defender' },
    });
  }

  // Resolve combat in a territory (dice combat with naval rules)
  resolveCombat(territory, unitDefs) {
    const units = this.units[territory] || [];
    const player = this.currentPlayer;
    if (!player) return null;

    const t = this.territoryByName[territory];
    const isNavalBattle = t?.isWater;
    if (isNavalBattle) this._launchCarrierAircraft(units);

    let attackers = units.filter(u => (
      u.owner === player.id && !isRaidMission(u) && (Number(u.quantity) || 0) > 0
    ));
    // All enemy units in territory (for rolling dice - AA guns still roll at aircraft)
    let allDefenders = units.filter(u => u.owner !== player.id && !this.areAllies(player.id, u.owner) && (Number(u.quantity) || 0) > 0);
    const navalDefenderId = isNavalBattle ? this._mainEnemyOwner(allDefenders, player.id) : null;
    const navalBefore = isNavalBattle ? this._combatUnitCounts(units) : null;
    if (isNavalBattle) {
      this._openCombatLossLedger(territory, player.id, navalDefenderId);
      this._pendingCarriedLosses = [];
      this._scrapUndefendedTransports(attackers, allDefenders, unitDefs);
      attackers = attackers.filter((u) => (Number(u.quantity) || 0) > 0);
      allDefenders = allDefenders.filter((u) => (Number(u.quantity) || 0) > 0);
      this.units[territory] = units.filter((u) => (Number(u.quantity) || 0) > 0 || u.type === 'factory');
      this._noteCombatRoundLosses(territory, navalBefore, { asVolley: false });
      this._addCarriedLossesToLedger(territory);
    }
    const flushNavalOpeningLosses = (winner) => {
      if (!isNavalBattle) return;
      this._flushCombatLossLedger(territory, winner);
    };
    // Combat defenders - units that can actually stop an attack (exclude factories and 0/0 units)
    const combatDefenders = allDefenders.filter(u => {
      // Factories are captured, not combat units
      if (u.type === 'factory') return false;
      // Units with 0 attack and 0 defense can't stop an attack
      const def = unitDefs[u.type];
      if (def && def.defense === 0 && def.attack === 0) return false;
      return true;
    });

    if (isNavalBattle && (
      airVersusSubStalemate(attackers, allDefenders, unitDefs)
      || battleHasNoLegalHit(attackers, allDefenders, unitDefs)
    )) {
      // Aircraft that launched for a fight nobody can hit go back aboard.
      // Leaving them loose over water deletes them at the end of non-combat.
      this._restowCarrierAir(units, unitDefs);
      this.units[territory] = units.filter((u) => (Number(u.quantity) || 0) > 0 || u.type === 'factory');
      flushNavalOpeningLosses('submerged');
      this.combatQueue = this.combatQueue.filter((name) => name !== territory);
      this._endBattle(territory);
      this._notify();
      this._emitLedger('combat', {
        territory,
        playerId: player.id,
        payload: { action: 'resolveCombat', winner: 'submerged' },
      });
      return {
        resolved: true,
        winner: 'submerged',
        submerged: true,
        attackHits: 0,
        defenseHits: 0,
        attackersRemaining: attackers.reduce((sum, u) => sum + (Number(u.quantity) || 0), 0),
        defendersRemaining: allDefenders.reduce((sum, u) => sum + (Number(u.quantity) || 0), 0),
      };
    }

    if (attackers.length === 0 || combatDefenders.length === 0) {
      if (!isNavalBattle && attackers.length > 0) {
        const beforeAa = this._combatUnitCounts(units);
        const openingRound = this._beginBattleRound(territory);
        const guided = openingRound === 1
          ? this._fireOpeningAaVolley(attackers, allDefenders, unitDefs)
          : null;
        if (guided) {
          attackers = attackers.filter((u) => (Number(u.quantity) || 0) > 0);
          this.units[territory] = units.filter((u) => (Number(u.quantity) || 0) > 0 || u.type === 'factory');
          this.recordCombatTelemetry({
            kind: 'aa',
            territory,
            hits: guided.hits,
            rolls: guided.rolls.map((row) => row.roll),
            wiped: attackers.length === 0,
          });
          const owner = this.getOwner(territory);
          this._openCombatLossLedger(
            territory,
            player.id,
            owner || this._mainEnemyOwner(allDefenders, player.id),
          );
          if (attackers.length === 0) {
            this._finishOpeningAaWipe(territory, beforeAa, player, guided.losses);
            return {
              resolved: true,
              winner: 'defender',
              conquered: false,
              aaHits: guided.hits,
              attackersRemaining: 0,
              defendersRemaining: allDefenders.reduce((sum, u) => sum + (Number(u.quantity) || 0), 0),
            };
          }
          this._pushAaCasualtyStep(territory, guided.losses, player.id);
          this._flushCombatLossLedger(territory, 'attacker');
        }
      }
      this.units[territory] = units.filter((u) => (Number(u.quantity) || 0) > 0 || u.type === 'factory');
      if (isNavalBattle) flushNavalOpeningLosses(attackers.length > 0 ? 'attacker' : 'defender');
      else this._pendingCarriedLosses = [];
      // Shared land-hold capture (9.20.26.02). Air-only / attacker wipe
      // leave the original owner — same gate as combatUI + Experimental.
      const capture = attackers.length > 0
        ? captureIfAttackerHolds(this, territory, {
          playerId: player.id,
          unitDefs,
        })
        : { captured: false };
      // Repair damaged ships at end of combat
      this._repairDamagedShips(units, unitDefs);
      // Remove from combat queue. Drop the round count with it so the next
      // battle here, even in this same phase, is allowed its opening AA shot.
      this.combatQueue = this.combatQueue.filter(t => t !== territory);
      this._endBattle(territory);
      this._notify();
      this._emitLedger('combat', {
        territory,
        playerId: player.id,
        payload: { action: 'resolveCombat', winner: attackers.length > 0 ? 'attacker' : 'defender' },
      });
      return {
        resolved: true,
        winner: attackers.length > 0 ? 'attacker' : 'defender',
        conquered: !!capture.captured,
      };
    }

    // Count diff for the turn ping. attackerCasualties are the defender's
    // hits, so the arrays are the wrong source; a damaged battleship is not
    // a loss until its quantity drops. Ledger is in-memory only (not saved).
    const beforeCounts = this._combatUnitCounts(units);
    const landOwner = this.getOwner(territory);
    if (!isNavalBattle) {
      this._openCombatLossLedger(
        territory,
        player.id,
        landOwner || this._mainEnemyOwner(allDefenders, player.id),
      );
    }
    this._pendingCarriedLosses = [];

    // Shore bombardment and AA are first-round only. A stale round count from
    // an earlier battle in this territory is cleared when the battle opens.
    const battleRound = this._beginBattleRound(territory);
    let bombardmentHits = 0;
    let bombardmentRolls = [];
    if (!isNavalBattle && battleRound === 1) {
      const bombardmentResult = this._calculateShoreBombardment(territory, player.id, unitDefs);
      bombardmentHits = bombardmentResult.hits;
      bombardmentRolls = bombardmentResult.rolls;
    }
    this._diceBattle = { territory, battleRound };

    // Submarine sneak shot once per battle, on round 1, matching the combat
    // screen. Each side sneak-shots when the opposing side has no destroyer
    // and at least one unit those hits can be assigned to. When both sides
    // qualify they fire together. That shot replaces their roll in the
    // general step this round. A side that does not sneak-shot (enemy
    // destroyer present) still rolls its subs once in the general step.
    // Later rounds roll subs only in the general step. Casualties from the
    // sneak shot are removed before the general step, so those units do
    // not fire back.
    const attackerHasDestroyer = attackers.some((u) => u.type === 'destroyer' && (Number(u.quantity) || 0) > 0);
    const defenderHasDestroyer = allDefenders.some((u) => u.type === 'destroyer' && (Number(u.quantity) || 0) > 0);
    const attackerSubs = attackers.filter((u) => u.type === 'submarine');
    const defenderSubs = allDefenders.filter((u) => u.type === 'submarine');
    const forceSnap = (list) => (list || [])
      .filter((u) => (Number(u?.quantity) || 0) > 0)
      .map((u) => ({ type: u.type, quantity: Number(u.quantity) || 0 }));
    let firstStrikeAttackDice = 0;
    let firstStrikeDefenseDice = 0;
    let attackerSubsStruck = false;
    let defenderSubsStruck = false;
    let surpriseAttackHits = 0;
    let surpriseDefenseHits = 0;
    let surpriseAttackerLosses = [];
    let surpriseDefenderLosses = [];
    const preStrikeAttack = forceSnap(attackers);
    const preStrikeDefense = forceSnap(allDefenders);
    if (!isNavalBattle && battleRound === 1) {
      const guided = this._fireOpeningAaVolley(attackers, allDefenders, unitDefs);
      if (guided) {
        attackers = attackers.filter((u) => (Number(u.quantity) || 0) > 0);
        this.recordCombatTelemetry({
          kind: 'aa',
          territory,
          hits: guided.hits,
          rolls: guided.rolls.map((row) => row.roll),
          attackForce: preStrikeAttack,
          defenseForce: preStrikeDefense,
          survivors: forceSnap(attackers),
          wiped: attackers.length === 0,
        });
        if (attackers.length === 0) {
          this.units[territory] = units.filter((u) => (Number(u.quantity) || 0) > 0 || u.type === 'factory');
          this._finishOpeningAaWipe(territory, beforeCounts, player, guided.losses);
          return {
            resolved: true,
            winner: 'defender',
            conquered: false,
            aaHits: guided.hits,
            attackHits: 0,
            defenseHits: 0,
            attackersRemaining: 0,
            defendersRemaining: allDefenders.reduce((sum, u) => sum + (Number(u.quantity) || 0), 0),
          };
        }
        this._pushAaCasualtyStep(territory, guided.losses, player.id);
      }
    }
    const volleyBefore = this._combatUnitCounts(units);
    if (this._combatRoundsTracker[territory] === 1) {
      const attackerSneak = attackerCanSneakShot(attackerSubs, allDefenders, defenderHasDestroyer, unitDefs);
      const defenderSneak = defenderCanSneakShot(defenderSubs, attackers, attackerHasDestroyer, unitDefs);
      let attackerStrike = null;
      let defenderStrike = null;
      if (attackerSneak) {
        attackerStrike = this._rollCombatWithRolls(attackerSubs, 'attack', unitDefs, 'sub');
        firstStrikeAttackDice = attackerStrike.rolls.length;
        attackerSubsStruck = attackerStrike.rolls.length > 0;
        surpriseAttackHits = attackerStrike.hits;
      }
      if (defenderSneak) {
        defenderStrike = this._rollCombatWithRolls(defenderSubs, 'defense', unitDefs, 'sub');
        firstStrikeDefenseDice = defenderStrike.rolls.length;
        defenderSubsStruck = defenderStrike.rolls.length > 0;
        surpriseDefenseHits = defenderStrike.hits;
      }
      if (attackerStrike) {
        const targets = allDefenders.filter((u) => unitIsFirstStrikeTarget(u, unitDefs));
        surpriseDefenderLosses = this._applyCasualtiesWithDamage(targets, attackerStrike.hits, unitDefs, isNavalBattle, {
          enemies: attackers,
          enemyRoll: 'attack',
        });
      }
      if (defenderStrike) {
        const targets = attackers.filter((u) => unitIsFirstStrikeTarget(u, unitDefs));
        surpriseAttackerLosses = this._applyCasualtiesWithDamage(targets, defenderStrike.hits, unitDefs, isNavalBattle, {
          enemies: allDefenders,
          enemyRoll: 'defense',
        });
      }
    }
    if (firstStrikeAttackDice > 0 || firstStrikeDefenseDice > 0) {
      this.recordCombatTelemetry({
        kind: 'combat',
        step: 'surprise',
        territory,
        roundIndex: this._combatRoundsTracker[territory],
        hits: { attack: surpriseAttackHits, defense: surpriseDefenseHits },
        attackForce: preStrikeAttack,
        defenseForce: preStrikeDefense,
        casualties: {
          attacker: surpriseAttackerLosses,
          defender: surpriseDefenderLosses,
        },
      });
    }
    const preRollAttack = forceSnap(attackers);
    const preRollDefense = forceSnap(allDefenders);

    // Roll dice for combat (allDefenders includes AA guns which can fire at aircraft).
    // Subs that just struck are omitted; everyone else still rolls.
    const { hits: attackHits, rolls: attackRolls } = this._rollCombatWithRolls(
      unitsSubsMayRoll(unitsForGeneralCombat(attackers, attackerSubsStruck), allDefenders, unitDefs),
      'attack',
      unitDefs,
      'combat',
      attackers,
    );
    const { hits: defenseHits, rolls: defenseRolls } = this._rollCombatWithRolls(
      unitsSubsMayRoll(unitsForGeneralCombat(allDefenders, defenderSubsStruck), attackers, unitDefs),
      'defense',
      unitDefs,
    );

    // Add bombardment hits to attack hits
    const totalAttackHits = attackHits + bombardmentHits;

    // Aircraft hits cannot be assigned to subs unless that side still has a
    // destroyer. First-strike losses above already removed a sunk destroyer.
    const attackerSpotsSubs = sideHasDestroyer(attackers);
    const defenderSpotsSubs = sideHasDestroyer(allDefenders);
    const attackerCasualties = this._applyCasualtiesWithDamage(allDefenders, totalAttackHits, unitDefs, isNavalBattle, {
      airHits: countAirHits(attackRolls, unitDefs),
      subHits: countSubHits(attackRolls),
      canAirHitSubs: attackerSpotsSubs,
      enemies: attackers,
      enemyRoll: 'attack',
    });
    const defenderCasualties = this._applyCasualtiesWithDamage(attackers, defenseHits, unitDefs, isNavalBattle, {
      airHits: countAirHits(defenseRolls, unitDefs),
      subHits: countSubHits(defenseRolls),
      canAirHitSubs: defenderSpotsSubs,
      enemies: allDefenders,
      enemyRoll: 'defense',
    });

    if (isNavalBattle) this._dropDefenderAirWithoutCarrier(units, player.id, unitDefs);
    // An escort that died this round no longer shields transports. Remove them
    // before the loss ledger so the hull and its cargo are both recorded.
    if (isNavalBattle) this._scrapUndefendedTransports(attackers, allDefenders, unitDefs);

    // Clean up destroyed units (quantity <= 0)
    // IMPORTANT: Preserve factories - they are captured, never destroyed
    this.units[territory] = units.filter(u => u.quantity > 0 || u.type === 'factory');
    this._noteCombatRoundLosses(territory, volleyBefore);
    this._addCarriedLossesToLedger(territory);
    if (isNavalBattle) this._restowCarrierAir(this.units[territory], unitDefs);

    const remainingAttackers = this.units[territory].filter(u => (
      u.owner === player.id && !isRaidMission(u) && (Number(u.quantity) || 0) > 0
    ));
    const remainingDefenders = this.units[territory].filter(u => {
      if (u.owner === player.id || this.areAllies(player.id, u.owner)) return false;
      // Factories are captured, not combat units - don't count them as defenders
      if (u.type === 'factory') return false;
      // AA guns with 0 defense can't stop an attack - they're captured with the territory
      const def = unitDefs[u.type];
      if (def && def.defense === 0 && def.attack === 0) return false;
      return true;
    });

    const result = {
      attackHits,
      defenseHits,
      bombardmentHits,
      bombardmentRolls,
      attackRolls,
      defenseRolls,
      firstStrikeAttackDice,
      firstStrikeDefenseDice,
      attackerCasualties,
      defenderCasualties,
      attackersRemaining: remainingAttackers.reduce((sum, u) => sum + u.quantity, 0),
      defendersRemaining: remainingDefenders.reduce((sum, u) => sum + u.quantity, 0),
    };

    if (isNavalBattle && airVersusSubStalemate(remainingAttackers, remainingDefenders, unitDefs)) {
      // Subs stay in the zone. Aircraft stay. The battle does not roll again.
      result.resolved = true;
      result.winner = 'submerged';
      result.submerged = true;
      this.combatQueue = this.combatQueue.filter((name) => name !== territory);
      this._endBattle(territory);
    } else if (remainingDefenders.length === 0) {
      // Attacker wins. Combat event first, then the capture, matching combatUI.
      this._flushCombatLossLedger(territory, 'attacker');
      let conquered = false;
      if (isNavalBattle) {
        // Naval battle won - mark sea zone as cleared for shore bombardment
        this.markSeaZoneCleared(territory);
      } else {
        // Land battle won. A land unit is required to take the territory.
        // Air-only leaves the owner. A captured AA gun follows that capture.
        const capture = captureIfAttackerHolds(this, territory, {
          playerId: player.id,
          unitDefs,
        });
        conquered = !!capture.captured;
        if (capture.cardAwarded) result.cardAwarded = capture.cardAwarded;
      }
      // Repair surviving damaged ships
      this._repairDamagedShips(this.units[territory], unitDefs);
      this.combatQueue = this.combatQueue.filter(t => t !== territory);
      this._endBattle(territory);
      result.resolved = true;
      result.winner = 'attacker';
      result.conquered = conquered;
    } else if (remainingAttackers.length === 0) {
      this._flushCombatLossLedger(territory, 'defender');
      // Repair surviving damaged ships
      this._repairDamagedShips(this.units[territory], unitDefs);
      this.combatQueue = this.combatQueue.filter(t => t !== territory);
      // Clean up combat rounds tracker
      this._endBattle(territory);
      result.resolved = true;
      result.winner = 'defender';
    } else {
      result.resolved = false;
    }

    this.recordCombatTelemetry({
      kind: 'combat',
      step: 'round',
      territory,
      roundIndex: this._combatRoundsTracker[territory],
      hits: { attack: totalAttackHits, defense: defenseHits },
      attackRolls: attackRolls.map((r) => r.roll),
      defenseRolls: defenseRolls.map((r) => r.roll),
      attackForce: preRollAttack,
      defenseForce: preRollDefense,
      casualties: {
        attacker: defenderCasualties,
        defender: attackerCasualties,
      },
      survivors: remainingAttackers,
      wiped: remainingAttackers.length === 0,
    });

    this._notify();
    flushDiceBuffer(this);
    this._diceBattle = null;
    this._emitLedger('combat', {
      territory,
      playerId: player.id,
      payload: { action: 'resolveCombat', winner: result.winner || null },
    });
    return result;
  }

  // Central d6 roller (Bug 4). Every die in the game funnels through here so
  // rolls can be logged for empirical fairness auditing. Gameplay is UNCHANGED:
  // still an unseeded Math.random() d6 — there is no seeding anywhere. The
  // "predetermined rolls" report was a byproduct of Bug 1 (the same combat
  // re-resolved across refreshes on un-persisted state → similar outcomes).
  // The log is in-memory only (never serialized into toJSON / Firestore) and
  // bounded to the last 500 rolls; inspect via getRollLog() from the console.
  //
  // context may be a string (legacy) or
  // {context, side, unit, need, playerSeat}. The observe-only tracker records
  // the face after it is chosen and never changes it. Tracker state is not
  // part of the save (schema stays 11).
  _rollDie(context = 'combat') {
    const roll = Math.floor(Math.random() * 6) + 1;
    if (!this._rollLog) this._rollLog = [];
    const label = typeof context === 'string' ? context : (context?.context || 'combat');
    this._rollLog.push({ t: Date.now(), context: label, roll });
    if (this._rollLog.length > 500) this._rollLog.shift();
    try {
      observeRolledDie(this, context, roll);
    } catch (err) {
      try { console.debug('[dice] record skipped', err?.message || err); } catch { /* ignore */ }
    }
    return roll;
  }

  // Snapshot of recent die rolls for auditing (Bug 4 investigation aid).
  getRollLog() {
    return this._rollLog ? this._rollLog.slice() : [];
  }

  // Persist a compact combat-round snapshot (AA or regular dice) on the
  // game doc so a reload / other client can still see what was rolled.
  // In-memory _rollLog is not enough — it never survived Firestore.
  recordCombatTelemetry(entry = {}) {
    if (!this.combatTelemetry) this.combatTelemetry = [];
    const capRolls = (rolls) => {
      const list = Array.isArray(rolls) ? rolls.slice(0, 24) : [];
      return list.map((n) => Number(n) || 0);
    };
    const capForce = (force) => (Array.isArray(force) ? force.slice(0, 16).map((u) => ({
      type: u?.type || 'unit',
      quantity: Number(u?.quantity) || 0,
    })) : []);
    const capCasualties = (value) => {
      if (!value) return [];
      if (Array.isArray(value)) {
        const grouped = new Map();
        for (const row of value) {
          if (!row?.type) continue;
          const damaged = !!(row.damaged && !row.destroyed);
          const key = `${row.type}:${damaged ? 'damaged' : 'lost'}`;
          const prev = grouped.get(key) || { type: row.type, quantity: 0, damaged };
          prev.quantity += Number(row.quantity) || 1;
          grouped.set(key, prev);
        }
        return [...grouped.values()].slice(0, 16).map((row) => (
          row.damaged ? { type: row.type, quantity: row.quantity, damaged: true } : { type: row.type, quantity: row.quantity }
        ));
      }
      return Object.entries(value).slice(0, 16).map(([type, quantity]) => ({
        type,
        quantity: Number(quantity) || 0,
      })).filter((row) => row.quantity > 0);
    };
    const stored = {
      t: Date.now(),
      round: this.round,
      kind: entry.kind || 'combat',
      territory: entry.territory || null,
      hits: entry.hits ?? 0,
      rolls: capRolls(entry.rolls),
      attackRolls: capRolls(entry.attackRolls),
      defenseRolls: capRolls(entry.defenseRolls),
      attackForce: capForce(entry.attackForce),
      defenseForce: capForce(entry.defenseForce),
      survivors: capForce(entry.survivors),
      wiped: !!entry.wiped,
    };
    if (entry.step) stored.step = entry.step;
    if (entry.roundIndex != null) stored.roundIndex = entry.roundIndex;
    if (entry.casualties) {
      stored.casualties = {
        attacker: capCasualties(entry.casualties.attacker),
        defender: capCasualties(entry.casualties.defender),
      };
    }
    this.combatTelemetry.push(stored);
    if (this.combatTelemetry.length > 40) {
      this.combatTelemetry = this.combatTelemetry.slice(-40);
    }
    const kind = entry.kind === 'aa' ? 'aa' : 'combat';
    emitGameEvent(kind, {
      gameState: this,
      territory: entry.territory || null,
      payload: {
        hits: entry.hits ?? 0,
        rolls: capRolls(entry.rolls),
        attackRolls: capRolls(entry.attackRolls),
        defenseRolls: capRolls(entry.defenseRolls),
        forcesBefore: {
          attack: capForce(entry.attackForce),
          defense: capForce(entry.defenseForce),
        },
        forcesAfter: { attack: capForce(entry.survivors) },
        wiped: !!entry.wiped,
        via: 'combatTelemetry',
        ...(entry.step ? { step: entry.step } : {}),
        ...(entry.roundIndex != null ? { roundIndex: entry.roundIndex } : {}),
        ...(entry.casualties ? {
          casualties: {
            attacker: capCasualties(entry.casualties.attacker),
            defender: capCasualties(entry.casualties.defender),
          },
        } : {}),
      },
    });
  }

  getCombatTelemetry() {
    return this.combatTelemetry ? this.combatTelemetry.slice() : [];
  }

  _rollCombatWithRolls(units, type, unitDefs, contextLabel = 'combat', supportUnits = null) {
    // Same dice as the combat screen (Discord 1567685171657052314,
    // unified.69): attacking infantry paired with artillery roll at 2,
    // exactly like the played battle. Defense never gets the bonus.
    // Jets, super submarines, and heavy bombers also match.
    const seatOwner = (units || []).find((unit) => unit?.owner)?.owner || null;
    return rollCombatSide({
      units,
      supportUnits,
      type,
      unitDefs,
      gameState: this,
      rollDie: (meta) => this._rollDie(meta),
      applyInfantry: type === 'attack',
      contextLabel,
      side: type === 'attack' ? 'attacker' : 'defender',
      seatOwner,
      gameOptions: this.gameOptions,
    });
  }

  _rollCombat(units, type, unitDefs) {
    return this._rollCombatWithRolls(units, type, unitDefs).hits;
  }

  // Calculate shore bombardment from ships in adjacent sea zones
  _calculateShoreBombardment(territory, attackerId, unitDefs) {
    let hits = 0;
    const rolls = [];

    // Find adjacent sea zones
    const t = this.territoryByName[territory];
    if (!t || t.isWater) return { hits: 0, rolls: [] };

    const connections = t.connections || [];
    for (const connName of connections) {
      const connT = this.territoryByName[connName];
      if (!connT?.isWater) continue;

      // Per A&A rules: Shore bombardment only allowed from sea zones where:
      // 1. There are no enemy ships, OR
      // 2. The naval battle was already won (sea zone cleared)
      if (!this.isSeaZoneClearedForBombardment(connName)) {
        continue; // Skip - naval battle not yet resolved
      }

      // Check for friendly ships that can bombard
      const seaUnits = this.units[connName] || [];
      for (const unit of seaUnits) {
        if (unit.owner !== attackerId) continue;

        const def = unitDefs[unit.type];
        if (!def?.isSea) continue;

        // Ships that can bombard: battleships (attack 4) and cruisers (attack 3)
        // In A&A, only battleships and cruisers can shore bombard
        if (unit.type === 'battleship' || unit.type === 'cruiser') {
          const bombardValue = def.attack;
          const shots = bombardShotsForShip(this, unit);
          for (let i = 0; i < unit.quantity; i++) {
            for (let shot = 0; shot < shots; shot++) {
              const roll = this._rollDie({
                context: 'bombard',
                side: 'attacker',
                unit: unit.type,
                need: bombardValue,
                playerSeat: attackerId,
              });
              const isHit = roll <= bombardValue;
              rolls.push({ unit: unit.type, roll, hit: isHit, source: connName });
              if (isHit) hits++;
            }
          }
        }
      }
    }

    return { hits, rolls };
  }

  _applyCasualtiesWithDamage(units, hits, unitDefs, isNavalBattle, profile) {
    const casualties = [];
    const shieldTransports = sideHasNonTransportUnit(
      units,
      profile?.enemies,
      unitDefs,
      profile?.enemyRoll || 'attack',
    );
    let otherLeft = Math.max(0, Number(hits) || 0);
    let airLeft = 0;
    let subLeft = 0;
    let freshDamage = 0;
    // Air hits are spent on non-subs first so a surface hit still follows
    // today's cheapest / battleship order. Subs refuse those air hits.
    if (profile?.canAirHitSubs === false) {
      airLeft = Math.min(Math.max(0, Number(profile?.airHits) || 0), otherLeft);
      otherLeft -= airLeft;
    }
    // Sub hits are part of the same total. They can only land on sea units.
    subLeft = Math.min(Math.max(0, Number(profile?.subHits) || 0), otherLeft);
    otherLeft -= subLeft;
    const hitsLeft = () => airLeft + otherLeft + subLeft;
    const takeHit = (unit) => {
      const air = !!(unit && unitDefs?.[unit.type]?.isAir);
      if (air) {
        if (airLeft > 0) {
          airLeft -= 1;
          return true;
        }
        if (otherLeft > 0) {
          otherLeft -= 1;
          return true;
        }
        return false;
      }
      if (unit?.type === 'submarine') {
        if (otherLeft <= 0) return false;
        otherLeft -= 1;
        return true;
      }
      if (subLeft > 0) {
        subLeft -= 1;
        return true;
      }
      if (airLeft > 0) {
        airLeft -= 1;
        return true;
      }
      if (otherLeft > 0) {
        otherLeft -= 1;
        return true;
      }
      return false;
    };

    // For naval battles, first try to damage multi-hit ships before destroying units
    if (isNavalBattle) {
      // Prioritize damaging already-damaged ships to destroy them
      const multiHitShips = units.filter(u => {
        const def = unitDefs[u.type];
        return def?.hp > 1;
      });

      // First, finish off damaged ships
      for (const unit of multiHitShips) {
        if (hitsLeft() <= 0) break;
        if (unit.damaged && unit.quantity > 0 && takeHit(unit)) {
          // Destroy damaged ship
          unit.quantity--;
          casualties.push({ type: unit.type, destroyed: true, wasDamaged: true });
          this._noteSunkCargo(unit);
        }
      }

      // Then, damage undamaged multi-hit ships
      for (const unit of multiHitShips) {
        if (hitsLeft() <= 0) break;
        const undamaged = unit.quantity - (unit.damagedCount || 0);
        if (undamaged > 0 && takeHit(unit)) {
          // Damage the ship instead of destroying. A second hit, below,
          // is what sinks a ship damaged in this same pass.
          unit.damagedCount = (unit.damagedCount || 0) + 1;
          unit.damaged = true;
          freshDamage += 1;
          casualties.push({ type: unit.type, damaged: true });
        }
      }
    }

    // Apply remaining hits to cheapest units first
    const sorted = [...units].filter(u => {
      const def = unitDefs[u.type];
      // Skip factories - they are captured, not destroyed.
      // A garrison is spent only after every other unit.
      if (u.type === 'factory' || u.type === GARRISON || u.type === 'aaGun') return false;
      // A hittable escort still shields transports for this whole round.
      if (u.type === 'transport' && shieldTransports) return false;
      // Skip multi-hit ships that are only damaged (not destroyed)
      return !(def?.hp > 1 && u.damaged && !u.destroyed);
    }).sort((a, b) => {
      const costA = unitDefs[a.type]?.cost || 0;
      const costB = unitDefs[b.type]?.cost || 0;
      return costA - costB;
    });

    for (const unit of sorted) {
      if (hitsLeft() <= 0) break;
      let remove = 0;
      while (remove < unit.quantity && hitsLeft() > 0) {
        if (!takeHit(unit)) break;
        remove += 1;
      }
      if (remove <= 0) continue;
      unit.quantity -= remove;
      this._noteSunkCargo(unit);
      for (let i = 0; i < remove; i++) {
        casualties.push({ type: unit.type, destroyed: true });
      }
    }

    for (const unit of units) {
      if (hitsLeft() <= 0) break;
      if (unit?.type !== GARRISON || (Number(unit.quantity) || 0) <= 0) continue;
      let remove = 0;
      while (remove < unit.quantity && hitsLeft() > 0) {
        if (!takeHit(unit)) break;
        remove += 1;
      }
      if (remove <= 0) continue;
      unit.quantity -= remove;
      for (let i = 0; i < remove; i++) {
        casualties.push({ type: unit.type, destroyed: true });
      }
    }

    // An undamaged battleship took its first hit above. A hit still left
    // after every cheaper unit is the second hit and sinks that hull.
    while (freshDamage > 0 && hitsLeft() > 0) {
      let sunk = false;
      for (const unit of units) {
        if (freshDamage <= 0 || hitsLeft() <= 0) break;
        const def = unitDefs?.[unit.type];
        if (!(def?.hp > 1) || !(unit.quantity > 0) || !(unit.damagedCount > 0)) continue;
        if (!takeHit(unit)) break;
        unit.quantity -= 1;
        unit.damagedCount = Math.max(0, (unit.damagedCount || 0) - 1);
        unit.damaged = unit.quantity > 0 && unit.damagedCount > 0;
        this._noteSunkCargo(unit);
        casualties.push({ type: unit.type, destroyed: true, wasDamaged: true });
        freshDamage -= 1;
        sunk = true;
        break;
      }
      if (!sunk) break;
    }

    return casualties;
  }

  _applyCasualties(units, hits, unitDefs) {
    this._applyCasualtiesWithDamage(units, hits, unitDefs, false);
  }

  // Repair damaged ships at end of combat
  _repairDamagedShips(units, unitDefs) {
    for (const unit of units) {
      const def = unitDefs?.[unit.type];
      if (def?.hp > 1 && unit.damaged) {
        // Ship survived combat - repair it
        unit.damaged = false;
        unit.damagedCount = 0;
      }
    }
  }

  // Repair all damaged battleships owned by a player at end of turn (A&A Anniversary rule)
  _repairPlayerBattleships(playerId) {
    for (const [territory, units] of Object.entries(this.units)) {
      for (const unit of units) {
        if (unit.owner === playerId && unit.type === 'battleship' && unit.damaged) {
          unit.damaged = false;
          unit.damagedCount = 0;
        }
      }
    }
  }

  // Fisher-Yates shuffle for randomizing player order
  _shuffleArray(array) {
    for (let i = array.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [array[i], array[j]] = [array[j], array[i]];
    }
    return array;
  }

  // Apply specific casualties (for player selection)
  applyCasualtiesManual(territory, casualties, isAttacker, unitDefs) {
    const units = this.units[territory] || [];
    const player = this.currentPlayer;
    if (!player) return { success: false };

    const targetUnits = isAttacker
      ? units.filter(u => u.owner === player.id)
      : units.filter(u => u.owner !== player.id);

    const selected = {};
    for (const casualty of casualties) {
      if (!casualty?.type && !casualty?.damage) continue;
      if (casualty.damage) {
        selected.battleship_damage = (selected.battleship_damage || 0) + 1;
      } else if (casualty.type) {
        selected[casualty.type] = (selected[casualty.type] || 0) + 1;
      }
    }
    applyCasualtySelection(targetUnits, clampGarrisonSelection(targetUnits, selected));

    // Clean up destroyed units
    this.units[territory] = units.filter(u => u.quantity > 0);
    this._notify();
    this._emitLedger('combat', {
      territory,
      playerId: player.id,
      payload: { action: 'casualties' },
    });
    return { success: true };
  }

  // Place purchased units at their designated territories (selected during purchase phase)
  _mobilizePurchases() {
    const player = this.currentPlayer;
    if (!player) return;

    // Get player's pending purchases
    const playerPurchases = this.pendingPurchases.filter(p => p.owner === player.id);
    if (playerPurchases.length === 0) return;

    // Place each purchase at its designated territory
    const unitDefs = this._unitDefs || this.unitDefs || {};
    for (const purchase of playerPurchases) {
      const territory = purchase.territory;
      if (!territory) {
        console.warn('Purchase missing territory:', purchase);
        continue;
      }
      if (isSeaUnitType(purchase.type, unitDefs) && !this.territoryByName[territory]?.isWater) {
        console.warn(`Refused to mobilize ${purchase.quantity}x ${purchase.type} onto land ${territory}`);
        continue;
      }

      const units = this.units[territory] || [];
      const existing = units.find(u => u.type === purchase.type && u.owner === player.id);
      if (existing) {
        existing.quantity += purchase.quantity;
      } else {
        units.push({ type: purchase.type, quantity: purchase.quantity, owner: player.id });
      }
      this.units[territory] = units;
    }

    // Remove player's purchases from pending
    this.pendingPurchases = this.pendingPurchases.filter(p => p.owner !== player.id);
    this._emitLedger('ui', {
      playerId: player.id,
      payload: { action: 'mobilize' },
    });
  }

  // The round play begins is already funded by starting IPCs.
  _seedOpeningIncomeGuard() {
    const round = Number(this.round) || 1;
    if (!this.lastIncomeRound || typeof this.lastIncomeRound !== 'object') this.lastIncomeRound = {};
    for (const player of this.players || []) {
      if (player?.id) this.lastIncomeRound[player.id] = round;
    }
  }

  // Pay this turn's income once, from the start-of-turn snapshot when one
  // was taken. lastIncomeRound blocks a second payout in the same round.
  beginTurnIncome() {
    const player = this.currentPlayer;
    if (!player || this.phase !== GAME_PHASES.PLAYING) return;
    const round = Number(this.round) || 1;
    if (this.lastIncomeRound?.[player.id] === round) return;
    this.incomeHoldingsSnapshot = {
      playerId: player.id,
      round,
      owners: this._ownerSnapshot(),
    };
    this._collectIncome({ owners: this.incomeHoldingsSnapshot.owners });
  }

  // Collect income from territories, then War Bonds and Convoy Blockades.
  // The dice are rolled here, once, and the IPC total is what gets saved.
  // lastIncomeRound blocks a second payout, including a reload.
  _collectIncome({ owners = null } = {}) {
    const player = this.currentPlayer;
    if (!player) return;
    const round = Number(this.round) || 1;
    if (!this.lastIncomeRound || typeof this.lastIncomeRound !== 'object') this.lastIncomeRound = {};
    if (this.lastIncomeRound[player.id] === round) return;

    // Repair damaged battleships when income is paid.
    this._repairPlayerBattleships(player.id);

    const payout = this.incomePayout(player.id, owners ? { owners } : {});
    let gained = payout.capitalLost ? 0 : (Number(payout.amount) || 0);
    const lines = [];
    if (!payout.capitalLost) {
      if (this.hasTech(player.id, WAR_BONDS)) {
        const bonus = (Number(this._rollDie('warBonds')) || 0) + (Number(this._rollDie('warBonds')) || 0);
        const amount = Math.max(0, Math.floor(bonus));
        gained += amount;
        lines.push({ kind: WAR_BONDS, message: warBondsLogLine(amount) });
      }
      if (this.hasTech(player.id, CONVOY_BLOCKADES)) {
        const bonus = convoyBlockadeIpc(this, player.id);
        if (bonus > 0) {
          gained += bonus;
          lines.push({ kind: CONVOY_BLOCKADES, message: convoyLogLine(bonus) });
        }
      }
    }
    const ipcBefore = ipcMapFromState(this);
    if (gained > 0 && this.playerState[player.id]) {
      this.playerState[player.id].ipcs += gained;
    }
    this.lastIncomeRound[player.id] = round;
    for (const line of lines) this._noteEconomy(player.id, line.kind, line.message);
    if (gained > 0) {
      this._emitLedger('ui', {
        playerId: player.id,
        ipcBefore,
        payload: { action: 'collectIncome', ipcDelta: gained },
      });
    }
  }

  _economyMarked(playerId, kind) {
    const round = Number(this.round) || 1;
    return (this.turnEvents || []).some((ev) => (
      ev
      && ev.type === 'economy'
      && ev.kind === kind
      && ev.playerId === playerId
      && Number(ev.round) === round
      && ev.undone !== true
    ));
  }

  _noteEconomy(playerId, kind, message, extra = {}) {
    if (!this.turnEvents) this.turnEvents = [];
    const row = {
      type: 'economy',
      kind,
      playerId,
      round: Number(this.round) || 1,
      turnOwnerId: this.currentPlayer?.id || playerId,
      timestamp: Date.now(),
      message: String(message ?? ''),
    };
    if (extra.targetId) row.targetId = String(extra.targetId);
    if (Number.isFinite(extra.lost)) row.lost = extra.lost;
    this.turnEvents.push(row);
    try { this._rebuildMatchLog(); } catch { /* the log must not block the payout */ }
    if (kind !== 'espionage' && kind !== 'espionage-hit' && kind !== 'espionage-miss') {
      // Starting-tech income passes the owning seat. Other economy rows
      // keep the previous call shape.
      try {
        if (extra.actor) this.onEconomyLog?.(row.message, extra.actor);
        else this.onEconomyLog?.(row.message);
      } catch { /* the panel may be absent */ }
    }
  }

  _pendingEspionageForActor(actorId) {
    const id = String(actorId || '');
    return (this.pendingEspionage || []).some((row) => row?.actorId === id);
  }

  _opponentHasTakenTurn(targetId) {
    const players = this.players || [];
    const current = Number(this.currentPlayerIndex) || 0;
    const idx = players.findIndex((player) => player?.id === targetId);
    if (idx < 0) return false;
    return idx < current;
  }

  _anticipatedIpcs(playerId) {
    const onHand = Math.max(0, Math.floor(Number(this.playerState?.[playerId]?.ipcs) || 0));
    const territoryValue = Math.max(0, Math.floor(Number(this.getCollectIncomeAmount?.(playerId)) || 0));
    return onHand + territoryValue;
  }

  // Living non-allied opponents. Empty means the tech does nothing this turn.
  espionageTargetRows() {
    const player = this.currentPlayer;
    if (!player) return [];
    return espionageTargets(this, player.id).map((target) => {
      const ipcs = Math.max(0, Math.floor(Number(this.playerState?.[target.id]?.ipcs) || 0));
      const takenTurn = this._opponentHasTakenTurn(target.id);
      return {
        id: target.id,
        name: String(target.name || target.id),
        ipcs,
        takenTurn,
        anticipatedIpcs: takenTurn ? this._anticipatedIpcs(target.id) : ipcs,
      };
    });
  }

  needsEspionageChoice() {
    const player = this.currentPlayer;
    if (!player || player.isAI) return false;
    if (this.phase !== GAME_PHASES.PLAYING) return false;
    if (!this.hasTech(player.id, INDUSTRIAL_ESPIONAGE)) return false;
    if (this._economyMarked(player.id, 'espionage') || this._pendingEspionageForActor(player.id)) return false;
    return espionageTargets(this, player.id).length > 0;
  }

  // A human choice, held until the turn actually ends. The roll waits
  // for the target's next turn.
  armEspionageChoice(targetId) {
    const id = String(targetId || '');
    const ok = espionageTargets(this, this.currentPlayer?.id).some((player) => player.id === id);
    this._espionageChoice = ok ? id : null;
    return !!this._espionageChoice;
  }

  // False means a human still has to pick. The turn does not end.
  // The AI picks here and never opens the picker. The roll itself waits.
  _resolveEspionageBeforeTurnEnd() {
    const player = this.currentPlayer;
    if (!player || !this.hasTech(player.id, INDUSTRIAL_ESPIONAGE)) return true;
    if (this._economyMarked(player.id, 'espionage') || this._pendingEspionageForActor(player.id)) return true;
    const targets = espionageTargets(this, player.id);
    if (!targets.length) return true;
    if (player.isAI) {
      const pick = pickEspionageTarget(this, player.id, targets);
      if (!pick) return true;
      this._queueEspionage(player, pick);
      return true;
    }
    const chosen = targets.find((row) => row.id === this._espionageChoice);
    if (!chosen) return false;
    this._espionageChoice = null;
    this._queueEspionage(player, chosen);
    return true;
  }

  _queueEspionage(actor, target) {
    if (!actor || !target) return;
    if (this._pendingEspionageForActor(actor.id) || this._economyMarked(actor.id, 'espionage')) return;
    if (!Array.isArray(this.pendingEspionage)) this.pendingEspionage = [];
    this.pendingEspionage.push({
      actorId: actor.id,
      actorName: String(actor.name || actor.id),
      targetId: target.id,
      queuedRound: Math.max(1, Number(this.round) || 1),
    });
    this._noteEconomy(
      actor.id,
      'espionage',
      `Industrial Espionage queued against ${target.name || target.id}`,
      { targetId: target.id },
    );
  }

  _sweepDeadEspionage() {
    if (!Array.isArray(this.pendingEspionage) || !this.pendingEspionage.length) return;
    if (this.gameOver) {
      this.pendingEspionage = [];
      return;
    }
    const kept = [];
    for (const row of this.pendingEspionage) {
      const target = (this.players || []).find((player) => player?.id === row.targetId);
      if (!target || this._isOutOfPlay(target)) {
        this._noteEconomy(
          row.actorId,
          'espionage-miss',
          espionageMissedLogLine(target?.name || row.targetId),
          { targetId: row.targetId },
        );
        continue;
      }
      kept.push(row);
    }
    this.pendingEspionage = kept;
  }

  // Roll at the beginning of the target's turn, after income.
  _resolvePendingEspionageFor(player) {
    if (!player || this.gameOver) return;
    this._sweepDeadEspionage();
    const due = (this.pendingEspionage || []).filter((row) => row?.targetId === player.id);
    if (!due.length) return;
    this.pendingEspionage = (this.pendingEspionage || []).filter((row) => row?.targetId !== player.id);
    for (const row of due) {
      const actor = (this.players || []).find((seat) => seat?.id === row.actorId) || {
        id: row.actorId,
        name: row.actorName || row.actorId,
      };
      this._applyEspionage(actor, player);
    }
  }

  _applyEspionage(actor, target) {
    if (!actor || !target || !this.playerState?.[target.id]) return;
    const rolled = (Number(this._rollDie('espionage')) || 0) + (Number(this._rollDie('espionage')) || 0);
    const state = this.playerState[target.id];
    const before = Math.max(0, Math.floor(Number(state.ipcs) || 0));
    const lost = Math.min(before, Math.max(0, Math.floor(rolled)));
    const ipcBefore = ipcMapFromState(this);
    state.ipcs = before - lost;
    if (!this.espionageHits || typeof this.espionageHits !== 'object') this.espionageHits = {};
    this.espionageHits[target.id] = {
      round: Math.max(1, Number(this.round) || 1),
      lost,
      actorId: actor.id,
      actorName: String(actor.name || actor.id),
    };
    this._noteEconomy(
      actor.id,
      'espionage-hit',
      espionageLogLine(actor.name || actor.id, lost),
      { targetId: target.id, lost },
    );
    this._emitLedger('ui', {
      playerId: actor.id,
      ipcBefore,
      payload: { action: 'espionage', targetId: target.id, ipcDelta: -lost },
    });
  }

  _espionageHitThisTurn(playerId) {
    const hit = this.espionageHits?.[playerId];
    if (!hit) return null;
    if (Number(hit.round) !== (Number(this.round) || 1)) return null;
    return hit;
  }

  _notePurchaseLog(message, extra = {}) {
    const player = this.currentPlayer;
    if (!player || !message) return;
    try {
      this.onPurchaseLog?.(String(message), player, extra);
    } catch { /* the panel may be absent */ }
    try {
      this.appendPhaseLog?.({
        type: 'purchase-note',
        round: Math.max(1, Number(this.round) || 1),
        player,
        data: {
          message: String(message),
          phase: 'Purchase Units',
          ...(extra.territory ? { territory: extra.territory } : {}),
          ...(Number.isFinite(extra.amount) ? { amount: extra.amount } : {}),
        },
      });
    } catch { /* the log must not block the purchase */ }
  }

  notePurchasePhaseLog() {
    const player = this.currentPlayer;
    if (!player || this.phase !== GAME_PHASES.PLAYING) return;
    const round = Math.max(1, Number(this.round) || 1);
    const already = (this.phaseLog || []).some((row) => (
      row?.type === 'purchase-note'
      && Number(row.round) === round
      && String(row.playerId || '') === String(player.id || '')
      && /^Starting IPCs:/.test(String(row.data?.message || ''))
    ));
    if (already) return;
    const current = Math.max(0, Math.floor(Number(this.getIPCs(player.id)) || 0));
    const hit = this._espionageHitThisTurn(player.id);
    const lost = hit ? Math.max(0, Math.floor(Number(hit.lost) || 0)) : 0;
    const starting = current + lost;
    this._notePurchaseLog(startingIpcsLogLine(starting));
    if (hit) {
      this._notePurchaseLog(espionageTakenLogLine(lost));
      this._notePurchaseLog(finalIpcsLogLine(current));
    }
  }

  // A moved air stack with no movementUsed is a finished normal flight.
  // movementUsed at or above the allowance is fully spent. A smaller
  // movementUsed is movement still left and survives a local reload.
  // Online docs are not rewritten.
  _lockReloadedAirFlights() {
    if (this.isMultiplayer === true) return;
    const air = new Set(['fighter', 'bomber', 'tacticalBomber']);
    const defs = this._unitDefs || this.unitDefs || {};
    const totalFor = (type, owner) => {
      const base = Number(defs[type]?.movement) || (type === 'bomber' ? 6 : 4);
      const longRange = owner && this.hasTech?.(owner, 'longRangeAircraft') ? 2 : 0;
      return base + longRange;
    };
    for (const stacks of Object.values(this.units || {})) {
      for (const unit of stacks || []) {
        if (!unit?.moved || !air.has(unit.type)) continue;
        const used = Number(unit.movementUsed) || 0;
        if (used <= 0 || used >= totalFor(unit.type, unit.owner)) delete unit.movementUsed;
      }
    }
  }

  _clearMovedFlags() {
    this._scrubDeadUnits();
    this.ensureSplitCargoHulls();
    // Clear moved flags and consolidate duplicate stacks
    for (const territory of Object.keys(this.units)) {
      const units = this.units[territory];

      // Clear flags first
      for (const unit of units) {
        delete unit.moved;
        delete unit.movementUsed;
        delete unit.capturedThisTurn;
        // Fighters that landed on a carrier keep their own moved flag.
        // Clearing only the carrier left prior-turn air unable to attack.
        if (Array.isArray(unit.aircraft)) {
          for (const craft of unit.aircraft) {
            if (!craft) continue;
            delete craft.moved;
            delete craft.movementUsed;
            delete craft.carrierWait;
          }
        }
        if (Array.isArray(unit.cargo)) {
          for (const item of unit.cargo) {
            if (!item) continue;
            delete item.moved;
            delete item.movementUsed;
          }
        }
      }

      // Consolidate duplicate stacks (same type + owner, no special properties)
      // Skip units with IDs, cargo, or aircraft - those need to stay individual
      const consolidated = [];
      const grouped = new Map(); // key: "type_owner" -> quantity

      for (const unit of units) {
        // Keep individual ships (with IDs) and units with cargo/aircraft separate
        if (unit.id || (unit.cargo && unit.cargo.length > 0) || (unit.aircraft && unit.aircraft.length > 0)) {
          consolidated.push(unit);
        } else {
          const key = `${unit.type}_${unit.owner}`;
          const existing = grouped.get(key);
          if (existing) {
            absorbLedgerIds(existing, unit);
            existing.quantity += unit.quantity;
          } else {
            grouped.set(key, {
              type: unit.type,
              owner: unit.owner,
              quantity: unit.quantity,
              ledgerId: unit.ledgerId,
              alsoIds: Array.isArray(unit.alsoIds) ? unit.alsoIds.slice() : [],
            });
          }
        }
      }

      // Add consolidated groups
      for (const unit of grouped.values()) {
        consolidated.push(unit);
      }

      this.units[territory] = consolidated;
    }
  }

  // Handle capital capture - called when territory ownership changes
  handleCapitalCapture(territory, newOwner, previousOwner) {
    // Check if this territory is a capital
    const state = this.territoryState[territory];
    if (!state || !state.isCapital) return;

    // Find the player who lost their capital
    const loser = this.players.find(p =>
      this.playerState[p.id]?.capitalTerritory === territory
    );

    if (!loser) return;

    // Transfer IPCs from loser to captor
    const captorState = this.playerState[newOwner];
    const loserState = this.playerState[loser.id];

    if (captorState && loserState) {
      const ipcBefore = ipcMapFromState(this);
      const stolen = Math.max(0, Math.floor(Number(loserState.ipcs) || 0));
      captorState.ipcs += stolen;
      loserState.ipcs = 0;
      loserState.capitalCaptured = true;
      this._emitLedger('ui', {
        territory,
        playerId: newOwner,
        ipcBefore,
        payload: {
          action: 'plunder',
          territory,
          fromPlayer: loser.id,
          toPlayer: newOwner,
          ipcDelta: stolen,
        },
      });
    }

    // Check victory conditions
    this._checkVictoryConditions();
  }

  // Check if victory conditions are met
  _checkVictoryConditions() {
    if (this.gameOver) return;

    const mode = getMap(this.mapId)?.victoryMode || 'classic';
    switch (mode) {
      case 'classic':
        if (this.gameMode === 'classic' || this.alliancesEnabled) {
          this._checkAllianceVictory();
        } else if (this.teamsEnabled) {
          this._checkTeamVictory();
        } else {
          this._checkCapitalVictory();
        }
        break;
      case 'pacificVC':
        // Victory cities are checked when a full round ends, not on capture.
        break;
      default:
        // A named mode this build does not implement does not declare a winner.
        break;
    }
  }

  // Team victory: a team wins when they control all enemy capitals
  _checkTeamVictory() {
    // Group players by team
    const teams = {};
    const noTeamPlayers = [];

    for (const player of this.players) {
      if (player.teamId) {
        if (!teams[player.teamId]) {
          teams[player.teamId] = [];
        }
        teams[player.teamId].push(player.id);
      } else {
        noTeamPlayers.push(player.id);
      }
    }

    // Count capitals controlled by each team
    const teamCapitals = {};
    const totalCapitals = {};

    for (const [territory, state] of Object.entries(this.territoryState)) {
      if (state.isCapital) {
        const owner = state.owner;
        if (!owner) continue;

        const ownerPlayer = this.getPlayer(owner);
        const teamId = ownerPlayer?.teamId;

        if (teamId) {
          teamCapitals[teamId] = (teamCapitals[teamId] || 0) + 1;
        }

        // Count total capitals per original owner's team for victory threshold
        const originalOwnerId = state.originalOwner || owner;
        const originalPlayer = this.getPlayer(originalOwnerId);
        const originalTeam = originalPlayer?.teamId;

        if (originalTeam) {
          totalCapitals[originalTeam] = (totalCapitals[originalTeam] || 0) + 1;
        }
      }
    }

    // Check if any team controls all enemy capitals
    const teamIds = Object.keys(teams);

    for (const teamId of teamIds) {
      // Calculate enemy capitals (capitals belonging to other teams)
      let enemyCapitals = 0;
      let enemyCapitalsControlled = 0;

      for (const [territory, state] of Object.entries(this.territoryState)) {
        if (state.isCapital) {
          const originalOwnerId = state.originalOwner || state.owner;
          const originalPlayer = this.getPlayer(originalOwnerId);
          const originalTeam = originalPlayer?.teamId;

          // If this capital belongs to a different team
          if (originalTeam && originalTeam !== parseInt(teamId)) {
            enemyCapitals++;
            // Check if current owner is on our team
            const currentOwner = state.owner;
            const currentPlayer = this.getPlayer(currentOwner);
            if (currentPlayer?.teamId === parseInt(teamId)) {
              enemyCapitalsControlled++;
            }
          }
        }
      }

      // Team wins if they control all enemy capitals
      if (enemyCapitals > 0 && enemyCapitalsControlled === enemyCapitals) {
        const teamPlayers = teams[teamId].map(id => this.getPlayer(id)?.name).join(', ');
        this.gameOver = true;
        this.winner = `Team ${teamId}`;
        this.winCondition = `Team Victory - ${teamPlayers} captured all enemy capitals`;
        this._notify();
        return;
      }
    }
  }

  _checkAllianceVictory() {
    // Get capitals by alliance
    const alliedCapitals = ['Russia', 'United Kingdom', 'East US'];
    const axisCapitals = ['Germany', 'Japan'];

    const alliedControlled = alliedCapitals.filter(t => {
      const owner = this.getOwner(t);
      return owner && this.getAlliance(owner) === 'Allies';
    });

    const axisControlled = axisCapitals.filter(t => {
      const owner = this.getOwner(t);
      return owner && this.getAlliance(owner) === 'Axis';
    });

    // Axis wins: Control 2/3 Allied capitals while holding both Axis capitals
    if (axisControlled.length === 2) {
      const axisCapturedAllied = alliedCapitals.filter(t => {
        const owner = this.getOwner(t);
        return owner && this.getAlliance(owner) === 'Axis';
      });

      if (axisCapturedAllied.length >= 2) {
        this.gameOver = true;
        this.winner = 'Axis';
        this.winCondition = 'Capital Victory - Axis controls 2 Allied capitals';
        this._notify();
        return;
      }
    }

    // Allies win: Control both Axis capitals while holding all 3 Allied capitals
    if (alliedControlled.length === 3) {
      const alliedCapturedAxis = axisCapitals.filter(t => {
        const owner = this.getOwner(t);
        return owner && this.getAlliance(owner) === 'Allies';
      });

      if (alliedCapturedAxis.length === 2) {
        this.gameOver = true;
        this.winner = 'Allies';
        this.winCondition = 'Capital Victory - Allies controls both Axis capitals';
        this._notify();
        return;
      }
    }
  }

  _checkCapitalVictory() {
    // Count total capitals and who controls what
    const capitalControl = {};
    let totalCapitals = 0;

    for (const [territory, state] of Object.entries(this.territoryState)) {
      if (state.isCapital) {
        totalCapitals++;
        const owner = state.owner;
        capitalControl[owner] = (capitalControl[owner] || 0) + 1;
      }
    }

    // Determine victory threshold based on player count
    const playerCount = this.players.length;
    let requiredCapitals;

    if (playerCount <= 3) {
      // 2-3 players: must control ALL capitals
      requiredCapitals = totalCapitals;
    } else {
      // 4+ players: must control majority (more than half)
      requiredCapitals = Math.floor(totalCapitals / 2) + 1;
    }

    for (const [playerId, count] of Object.entries(capitalControl)) {
      if (count >= requiredCapitals) {
        const player = this.getPlayer(playerId);
        this.gameOver = true;
        this.winner = player?.name || playerId;
        const condition = playerCount <= 3 ? 'all capitals' : `${count}/${totalCapitals} capitals (majority)`;
        this.winCondition = `Capital Victory - Controls ${condition}`;
        this._notify();
        return;
      }
    }
  }

  // Check if a player can collect income (capital not captured)
  canCollectIncome(playerId) {
    const pState = this.playerState[playerId];
    if (!pState) return false;

    const capitalTerritory = pState.capitalTerritory;
    if (!capitalTerritory) return true;

    // Check if capital is still owned by this player
    return this.getOwner(capitalTerritory) === playerId;
  }

  // Check if a player is eliminated (no units and no capital)
  isPlayerEliminated(playerId) {
    // Check if they own any territories
    const ownedTerritories = Object.entries(this.territoryState)
      .filter(([_, state]) => state.owner === playerId);

    if (ownedTerritories.length === 0) return true;

    // Check if they have any units
    let hasUnits = false;
    for (const units of Object.values(this.units)) {
      if (units.some(u => u.owner === playerId && u.quantity > 0)) {
        hasUnits = true;
        break;
      }
    }

    return !hasUnits && ownedTerritories.length === 0;
  }

  // Per-owner unit counts, factories excluded. Numbers only, so later
  // casualty mutation cannot change the snapshot.
  _combatUnitCounts(units) {
    const byOwner = {};
    for (const unit of units || []) {
      if (!unit || unit.type === 'factory' || !unit.owner || !unit.type) continue;
      const qty = Number(unit.quantity) || 0;
      if (qty <= 0) continue;
      const bucket = byOwner[unit.owner] || (byOwner[unit.owner] = {});
      bucket[unit.type] = (bucket[unit.type] || 0) + qty;
    }
    return byOwner;
  }

  // Sea zones have no owner. The main defender is whoever has the most
  // enemy units; the first owner wins a tie.
  _mainEnemyOwner(units, attackerId) {
    const totals = new Map();
    let best = null;
    let bestQty = -1;
    for (const unit of units || []) {
      if (!unit || unit.type === 'factory' || !unit.owner) continue;
      if (unit.owner === attackerId || this.areAllies(attackerId, unit.owner)) continue;
      const qty = Number(unit.quantity) || 0;
      if (qty <= 0) continue;
      const next = (totals.get(unit.owner) || 0) + qty;
      totals.set(unit.owner, next);
      if (next > bestQty) {
        bestQty = next;
        best = unit.owner;
      }
    }
    return best;
  }

  _openCombatLossLedger(territory, attackerId, defenderId) {
    if (!this._combatLossLedger) this._combatLossLedger = {};
    if (!this._combatLossLedger[territory]) {
      const counts = this._combatUnitCounts(this.units[territory]);
      this._combatLossLedger[territory] = {
        attackerId,
        defenderId: defenderId || null,
        byOwner: {},
        attackerForce: { ...(counts[attackerId] || {}) },
        defenderForce: { ...(defenderId ? (counts[defenderId] || {}) : {}) },
      };
    }
  }

  _noteCombatRoundLosses(territory, beforeCounts, { asVolley = true } = {}) {
    const ledger = this._combatLossLedger?.[territory];
    if (!ledger) return;
    const after = this._combatUnitCounts(this.units[territory]);
    const step = {};
    for (const [owner, types] of Object.entries(beforeCounts || {})) {
      for (const [type, n] of Object.entries(types)) {
        const lost = n - (after[owner]?.[type] || 0);
        if (lost <= 0) continue;
        const bucket = ledger.byOwner[owner] || (ledger.byOwner[owner] = {});
        bucket[type] = (bucket[type] || 0) + lost;
        const roundBucket = step[owner] || (step[owner] = {});
        roundBucket[type] = lost;
      }
    }
    if (asVolley && Object.keys(step).length) {
      if (!ledger.steps) ledger.steps = [];
      ledger.steps.push({
        kind: 'volley',
        n: this._combatRoundsTracker?.[territory] || 1,
        byOwner: step,
      });
    }
  }

  _pushAaCasualtyStep(territory, losses, ownerId) {
    const ledger = this._combatLossLedger?.[territory];
    if (!ledger) return;
    const copy = this._copyLossMap(losses);
    if (!Object.keys(copy).length) return;
    const owner = ownerId || ledger.attackerId;
    if (owner) {
      const bucket = ledger.byOwner[owner] || (ledger.byOwner[owner] = {});
      for (const [type, n] of Object.entries(copy)) bucket[type] = (bucket[type] || 0) + n;
    }
    if (!ledger.steps) ledger.steps = [];
    ledger.steps.push({ kind: 'aa', losses: copy });
  }

  _casualtyOrderFromSteps(ledger) {
    const steps = ledger?.steps || [];
    if (!steps.length) return undefined;
    return steps.map((step) => {
      if (step.kind === 'aa') return { kind: 'aa', losses: this._copyLossMap(step.losses) };
      const attackerLosses = this._copyLossMap(step.byOwner?.[ledger.attackerId]);
      const defenderLosses = this._copyLossMap(step.byOwner?.[ledger.defenderId]);
      const sides = [];
      for (const [owner, types] of Object.entries(step.byOwner || {})) {
        if (owner === ledger.attackerId) continue;
        const losses = this._copyLossMap(types);
        if (Object.keys(losses).length) sides.push({ ownerId: owner, losses });
      }
      return {
        kind: 'volley',
        n: step.n || 1,
        attackerLosses,
        defenderLosses,
        ...(sides.length ? { sides } : {}),
      };
    });
  }

  _copyLossMap(map) {
    const out = {};
    if (!map) return out;
    for (const [type, n] of Object.entries(map)) {
      const qty = Number(n) || 0;
      if (type && qty > 0) out[type] = qty;
    }
    return out;
  }

  _playerLabel(playerId) {
    if (!playerId) return null;
    return this.getPlayer(playerId)?.name || playerId;
  }

  // One combat event for the battle, plus one per other owner who lost units.
  // Drop the ledger. It is not part of the save.
  _flushCombatLossLedger(territory, winner) {
    const ledger = this._combatLossLedger?.[territory];
    if (this._combatLossLedger) delete this._combatLossLedger[territory];
    if (!ledger) return;
    const player = this.currentPlayer;
    if (!player) return;
    const attackerName = player.name || player.id || null;
    const defenderId = ledger.defenderId || null;
    this.logCombat({
      territory,
      attacker: attackerName,
      defender: this._playerLabel(defenderId),
      attackerId: player.id,
      defenderId,
      winner,
      attackerLosses: this._copyLossMap(ledger.byOwner[player.id]),
      defenderLosses: this._copyLossMap(defenderId ? ledger.byOwner[defenderId] : null),
      attackerForce: this._copyLossMap(ledger.attackerForce),
      defenderForce: this._copyLossMap(ledger.defenderForce),
      casualtyOrder: this._casualtyOrderFromSteps(ledger),
    });
    for (const owner of Object.keys(ledger.byOwner)) {
      if (owner === player.id) continue;
      if (defenderId && owner === defenderId) continue;
      const defenderLosses = this._copyLossMap(ledger.byOwner[owner]);
      if (!Object.keys(defenderLosses).length) continue;
      this.logCombat({
        territory,
        attacker: attackerName,
        defender: this._playerLabel(owner),
        attackerId: player.id,
        defenderId: owner,
        winner,
        attackerLosses: {},
        defenderLosses,
      });
    }
  }

  _recordTerritoryCapture(territory, fromPlayer, toPlayer) {
    this.logTerritoryCapture(territory, fromPlayer ?? null, toPlayer ?? null);
    return this.turnEvents.length - 1;
  }

  // Ping cursors are event indexes, so an undo marks the row instead of
  // splicing it. A stale index that no longer matches is left alone.
  _markCaptureEventUndone(eventIdx, territory, toPlayer) {
    if (!Number.isInteger(eventIdx) || eventIdx < 0) return;
    const ev = this.turnEvents?.[eventIdx];
    if (!ev || ev.type !== 'territory_captured') return;
    if (ev.territory !== territory || ev.toPlayer !== toPlayer) return;
    ev.undone = true;
  }

  appendPhaseLog(entry) {
    const used = (this.phaseLog || []).map((row) => {
      const match = /^pl(\d+)$/.exec(String(row?.id || ''));
      return match ? Number(match[1]) : 0;
    });
    this._phaseLogSeq = Math.max(Number(this._phaseLogSeq) || 0, 0, ...used) + 1;
    const row = compactPhaseLogRow({
      ...entry,
      logId: entry?.logId || `pl${this._phaseLogSeq}`,
    });
    if (!row) return null;
    this.phaseLog = mergePhaseLogRows(this.phaseLog, [row]);
    return row;
  }

  replacePhaseLogRow(match, entry) {
    const list = Array.isArray(this.phaseLog) ? this.phaseLog : [];
    const index = list.findIndex((row) => match(row));
    if (index < 0) return this.appendPhaseLog(entry);
    const next = compactPhaseLogRow({ ...list[index], ...entry, id: list[index].id, data: entry?.data || list[index].data });
    if (!next) return list[index];
    list[index] = next;
    this.phaseLog = trimPhaseLogRows(list);
    return next;
  }

  notePhaseLogTurnStart() {
    const player = this.currentPlayer;
    if (!player) return;
    const round = Math.max(1, Number(this.round) || 1);
    const message = `Round ${round} - ${possessivePhrase(player.name, 'turn')} begins`;
    const already = (this.phaseLog || []).some((row) => (
      row?.type === 'turn'
      && Number(row.round) === round
      && String(row.playerId || '') === String(player.id || '')
    ));
    if (already) return;
    this.appendPhaseLog({
      type: 'turn',
      round,
      player,
      data: { message, round },
    });
  }

  notePhaseLogPhaseChange() {
    const player = this.currentPlayer;
    if (!player || this.phase !== GAME_PHASES.PLAYING) return;
    const phase = this.getTurnPhaseName();
    if (!phase) return;
    const round = Math.max(1, Number(this.round) || 1);
    const already = (this.phaseLog || []).some((row) => (
      row?.type === 'phase'
      && Number(row.round) === round
      && String(row.playerId || '') === String(player.id || '')
      && String(row.data?.phase || '') === String(phase)
    ));
    if (already) return;
    this.appendPhaseLog({
      type: 'phase',
      round,
      player,
      data: { message: `${player.name}: ${phase}`, phase },
    });
  }

  // Add a combat result to the log
  logCombat(result) {
    const attackerLosses = result.attackerLosses ?? 0;
    const defenderLosses = result.defenderLosses ?? 0;
    this.combatLog.push({
      round: this.round,
      timestamp: Date.now(),
      ...result,
      attackerLosses,
      defenderLosses,
    });

    // Also add to turnEvents for turn summary modal (multiplayer).
    // Do not write undefined — Firestore rejects the whole game-doc push
    // (hiccup → exhaust → capture rolls back).
    const attackerId = result.attackerId || this.currentPlayer?.id || null;
    const casualtyOrder = Array.isArray(result.casualtyOrder) && result.casualtyOrder.length
      ? result.casualtyOrder
      : null;
    this.turnEvents.push({
      type: 'combat',
      playerId: attackerId,
      round: this.round,
      turnOwnerId: this.currentPlayer?.id || attackerId,
      timestamp: Date.now(),
      territory: result.territory ?? null,
      attacker: result.attacker ?? null,
      defender: result.defender ?? null,
      attackerId,
      defenderId: result.defenderId ?? null,
      outcome: result.winner === 'attacker' ? 'attacker' : 'defender',
      attackerLosses,
      defenderLosses,
      ...(result.attackerForce ? { attackerForce: result.attackerForce } : {}),
      ...(result.defenderForce ? { defenderForce: result.defenderForce } : {}),
      ...(casualtyOrder ? { casualtyOrder } : {}),
      ...(result.raid ? {
        attackerOwner: result.attackerOwner ?? attackerId,
        damageDealt: Number(result.damageDealt) || 0,
        victimIpcsBefore: Number(result.victimIpcsBefore) || 0,
        victimIpcsAfter: Number(result.victimIpcsAfter) || 0,
      } : {}),
    });
    this._rebuildMatchLog();
  }

  // One collapsible section per player turn, in the turn-ping line shape.
  _rebuildMatchLog() {
    const groups = new Map();
    for (const ev of this.turnEvents || []) {
      if (!ev || ev.undone === true) continue;
      if (ev.type !== 'combat' && ev.type !== 'territory_captured' && ev.type !== 'aa_flyover' && ev.type !== 'economy'
        && !(ev.type === 'tech' && ev.starting === true)) continue;
      const round = Number(ev.round) || 1;
      const playerId = ev.turnOwnerId || ev.attackerId || ev.playerId || ev.toPlayer || '';
      if (!playerId) continue;
      const key = `${round}:${playerId}`;
      if (!groups.has(key)) {
        groups.set(key, {
          key,
          round,
          playerId,
          playerName: this._playerLabel(playerId) || playerId,
          events: [],
        });
      }
      groups.get(key).events.push(ev);
    }
    this.matchLog = [...groups.values()].map((group) => ({
      key: group.key,
      round: group.round,
      playerId: group.playerId,
      playerName: group.playerName,
      lines: matchLogLines(group.events, group.playerId, this.players || []),
    }));
    return this.matchLog;
  }

  // Get combat log for display
  getCombatLog() {
    return this.combatLog;
  }

  // Clear combat log (called at start of new round)
  clearCombatLog() {
    this.combatLog = [];
  }

  // --- Turn Events for Turn Summary Modal ---

  // Add a territory captured event
  logTerritoryCapture(territory, fromPlayer, toPlayer) {
    this.turnEvents.push({
      type: 'territory_captured',
      playerId: toPlayer,
      round: this.round,
      turnOwnerId: this.currentPlayer?.id || toPlayer,
      timestamp: Date.now(),
      territory,
      fromPlayer,
      toPlayer
    });
    this._rebuildMatchLog();
  }

  // Get turn events since a given index
  getTurnEventsSince(index) {
    return this.turnEvents.slice(index);
  }

  // Get the current index (length) of turn events
  getTurnEventsLastIndex() {
    return this.turnEvents.length;
  }

  // Clear turn events (called when starting a new game)
  clearTurnEvents() {
    this.turnEvents = [];
  }

  // --- Tech Research System ---

  // Purchase tech research dice (5 IPCs each).
  // Battle Sphere dice lock to options.groupId. A category already rolled
  // this turn cannot buy more; other categories still can.
  purchaseTechDice(playerId, count, options = {}) {
    if (this.gameOptions?.techAcquisition === 'buy' || this.gameOptions?.techAcquisition === 'none') return false;
    const pState = this.playerState[playerId];
    if (!pState) return false;
    const n = Math.max(0, Math.floor(Number(count) || 0));
    if (n <= 0) return false;

    const sphere = battleSphereEnabled(this.gameOptions);
    const groupId = sphere ? (options?.groupId || null) : null;
    if (sphere) {
      if (this.hasRolledTechGroupThisTurn(playerId, groupId)) return false;
      const open = this.getAvailableTechs(playerId, null);
      const group = battleSphereGroupRows(open).find((row) => row.id === groupId);
      if (!group?.selectable) return false;
    } else if (this.hasRolledTechThisTurn(playerId)) {
      return false;
    }

    const cost = n * 5;
    if (pState.ipcs < cost) return false;

    const ipcBefore = ipcMapFromState(this);
    pState.ipcs -= cost;

    const techState = this._ensurePlayerTechs(playerId);
    if (sphere) {
      const current = this.techTokensFor(playerId, groupId);
      this._setGroupTechTokens(playerId, groupId, current + n);
    } else {
      techState.techTokens += n;
    }
    const bought = this._techBoughtBook(playerId);
    if (sphere && groupId) bought.groups[groupId] = (bought.groups[groupId] || 0) + n;
    else bought.classic += n;

    this._notify();
    this._emitLedger('purchase', {
      playerId,
      ipcBefore,
      payload: { action: 'techDice', count: n, ipcDelta: -cost, ...(groupId ? { groupId } : {}) },
    });
    return true;
  }

  refundTechDice(playerId, count, options = {}) {
    if (this.gameOptions?.techAcquisition === 'buy' || this.gameOptions?.techAcquisition === 'none') return false;
    const pState = this.playerState[playerId];
    if (!pState) return false;
    const sphere = battleSphereEnabled(this.gameOptions);
    const groupId = sphere ? (options?.groupId || null) : null;
    if (sphere && this.hasRolledTechGroupThisTurn(playerId, groupId)) return false;
    if (!sphere && this.hasRolledTechThisTurn(playerId)) return false;
    const want = Math.max(0, Math.floor(Number(count) || 0));
    const bought = this.techDiceBoughtThisTurn(playerId, groupId);
    const held = this.techTokensFor(playerId, groupId);
    const n = Math.min(want, bought, held);
    if (n <= 0) return false;
    if (sphere) this._setGroupTechTokens(playerId, groupId, held - n);
    else this._ensurePlayerTechs(playerId).techTokens = held - n;
    const book = this._techBoughtBook(playerId);
    if (sphere && groupId) book.groups[groupId] = bought - n;
    else book.classic = bought - n;
    pState.ipcs += n * 5;
    this._notify();
    return true;
  }

  // Roll tech dice - returns { success: bool, rolls: [], tech?: string }
  // options.groupId is the Battle Sphere group for this roll only.
  rollTechDice(playerId, options = {}) {
    if (this.gameOptions?.techAcquisition === 'none') {
      return { success: false, rolls: [], picks: 0, error: 'no-technology' };
    }
    const techState = this._ensurePlayerTechs(playerId);
    const sphere = battleSphereEnabled(this.gameOptions);
    const groupId = sphere ? (options?.groupId || null) : null;
    if (sphere) {
      if (!groupId || !BATTLE_SPHERE_GROUP_IDS.includes(groupId)) {
        return { success: false, rolls: [], picks: 0, error: 'empty-group' };
      }
      if (this.hasRolledTechGroupThisTurn(playerId, groupId)) {
        return { success: false, rolls: [], picks: 0, error: 'already-rolled' };
      }
    } else if (this.hasRolledTechThisTurn(playerId)) {
      return { success: false, rolls: [], picks: 0, error: 'already-rolled' };
    }
    const dice = sphere
      ? this.techDiceForRoll(playerId, groupId)
      : this.techTokensFor(playerId, groupId);
    if (!techState || dice <= 0) {
      return { success: false, rolls: [] };
    }

    const rolls = [];

    for (let i = 0; i < dice; i++) {
      const roll = this._rollDie({
        context: 'tech',
        side: 'attacker',
        unit: 'tech',
        need: 6,
        playerSeat: playerId,
      });
      rolls.push(roll);
    }

    const pool = this.getAvailableTechs(playerId, groupId)
      .filter((techId) => !this.hasTech(playerId, techId));
    // Off: any 6 is one breakthrough. On: each 6 is its own pick, capped
    // at the technologies still open in this tree or category.
    const rawPicks = techPicksFromRolls(rolls, {
      multipleTech: this.gameOptions?.multipleTech === true,
    });
    const picks = pool.length > 0 ? Math.min(rawPicks, pool.length) : 0;
    const keep = this.gameOptions?.techAcquisition === 'keep';
    const keptCount = techDiceKeptAfterRoll(dice, picks, keep);
    const kept = keptCount > 0;
    if (sphere && groupId) this._setGroupTechTokens(playerId, groupId, keptCount);
    else techState.techTokens = keptCount;
    this._markTechGroupRolled(playerId, groupId);
    if (picks > 0 && pool.length > 0) {
      if (!choosesTechnology(this.gameOptions)) {
        this.pendingTechPick = null;
        const assigned = [];
        let left = picks;
        let drawPool = pool.slice();
        while (left > 0 && drawPool.length > 0) {
          const techId = this._pickFromTechPool(drawPool);
          if (!techId) break;
          drawPool = drawPool.filter((id) => id !== techId);
          if (this.hasTech(playerId, techId)) continue;
          if (this.unlockTech(playerId, techId)) assigned.push(techId);
          left -= 1;
        }
        const lines = this._noteTechResearch(playerId, assigned);
        this._notify();
        flushDiceBuffer(this);
        return { success: assigned.length > 0, rolls, picks, assigned, lines, kept };
      }
      this.pendingTechPick = {
        playerId,
        picks,
        rolls: rolls.slice(),
        ...(groupId ? { groupId } : {}),
      };
    }

    this._notify();
    flushDiceBuffer(this);
    return { success: picks > 0, rolls, picks, kept };
  }

  rollAllTechDice(playerId) {
    if (!battleSphereEnabled(this.gameOptions)) return this.rollTechDice(playerId);
    const rolls = [];
    const assigned = [];
    const lines = [];
    let picks = 0;
    const legacy = this._legacyTechTokens(playerId);
    const groups = legacy > 0
      ? [firstSelectableBattleSphereGroup(this.getAvailableTechs(playerId, null)) || 'economy']
      : BATTLE_SPHERE_GROUP_IDS;
    for (const groupId of groups) {
      if (this.mustPickTech(playerId) || this.needsCityStateChoice()) break;
      if (legacy <= 0 && this.techTokensFor(playerId, groupId) <= 0) continue;
      if (this.hasRolledTechGroupThisTurn(playerId, groupId)) continue;
      const result = this.rollTechDice(playerId, { groupId });
      rolls.push(...(result.rolls || []));
      picks += Number(result.picks) || 0;
      if (Array.isArray(result.assigned)) assigned.push(...result.assigned);
      if (Array.isArray(result.lines)) lines.push(...result.lines);
    }
    return {
      success: picks > 0,
      rolls,
      picks,
      assigned: assigned.length ? assigned : undefined,
      lines: lines.length ? lines : undefined,
      kept: this.techTokensFor(playerId) > 0,
    };
  }

  // Shared with the tech dice. A seeded _rollDie (tests, and any peer
  // that replays the same sequence) draws the same technology.
  // One d6. A pool of 6 or more only reaches the first six ids.
  // Research keeps this. Starting tech does not.
  _pickFromTechPool(ids) {
    const pool = (ids || []).filter(Boolean);
    if (!pool.length) return null;
    const span = pool.length;
    const limit = Math.floor(6 / span) * span;
    const faceOf = () => this._rollDie({
      context: 'tech',
      side: 'attacker',
      unit: 'tech',
      need: null,
    });
    let guard = 0;
    while (guard++ < 12) {
      const zero = (Number(faceOf()) || 1) - 1;
      if (span >= 6 || zero < limit) return pool[((zero % span) + span) % span];
    }
    const zero = (Number(faceOf()) || 1) - 1;
    return pool[((zero % span) + span) % span];
  }

  // Uniform index in [0, length) from two d6 (36 outcomes). Reject the
  // remainder so every index is equally likely, then retry. Starting tech
  // only. Research still uses _pickFromTechPool.
  _uniformIndexFromDice(length) {
    const n = Math.floor(Number(length) || 0);
    if (n <= 1) return 0;
    const outcomes = 36;
    const limit = Math.floor(outcomes / n) * n;
    const face = () => {
      const raw = Number(this._rollDie({
        context: 'tech',
        side: 'attacker',
        unit: 'tech',
        need: null,
      }));
      const die = Number.isFinite(raw) ? Math.floor(raw) : 1;
      if (die < 1) return 1;
      if (die > 6) return 6;
      return die;
    };
    let guard = 0;
    while (guard++ < 16) {
      const value = (face() - 1) * 6 + (face() - 1);
      if (value < limit) return value % n;
    }
    const value = (face() - 1) * 6 + (face() - 1);
    return value % n;
  }

  _noteTechResearch(playerId, techIds) {
    const player = this.getPlayer?.(playerId);
    const name = player?.name || String(playerId || 'Player');
    const lines = [];
    if (!this.turnEvents) this.turnEvents = [];
    for (const techId of techIds || []) {
      const techName = techDisplayName(techId, this.gameOptions);
      if (techId === CITY_STATE && this._cityStateLine) {
        lines.push(this._cityStateLine);
        this._cityStateLine = null;
        continue;
      }
      const message = `${name} researched ${techName}`;
      lines.push(message);
      this.turnEvents.push({
        type: 'tech',
        playerId,
        round: Number(this.round) || 1,
        turnOwnerId: this.currentPlayer?.id || playerId,
        timestamp: Date.now(),
        techId,
        message,
      });
    }
    this.lastTechNotice = lines;
    return lines;
  }

  // Buy directly: one technology for a fixed IPC cost during Purchase.
  buyTech(playerId, techId, options = {}) {
    if (this.gameOptions?.techAcquisition !== 'buy') return false;
    if (this.phase !== GAME_PHASES.PLAYING || this.turnPhase !== TURN_PHASES.PURCHASE) return false;
    const pState = this.playerState[playerId];
    if (!pState || pState.ipcs < DIRECT_TECH_IPC_COST) return false;
    if (!this._techIsResearchable(techId)) return false;
    if (!this.playerTechs[playerId]) {
      this.playerTechs[playerId] = { techTokens: 0, unlockedTechs: [] };
    }
    const unlocked = this.playerTechs[playerId].unlockedTechs || [];
    if (unlocked.includes(techId)) return false;
    const ipcBefore = ipcMapFromState(this);
    pState.ipcs -= DIRECT_TECH_IPC_COST;
    if (!this.unlockTech(playerId, techId, options)) {
      pState.ipcs += DIRECT_TECH_IPC_COST;
      return false;
    }
    this._emitLedger('purchase', {
      playerId,
      ipcBefore,
      payload: { action: 'buyTech', techId, ipcDelta: -DIRECT_TECH_IPC_COST },
    });
    return true;
  }

  // Turn-1 Purchase grant for the seat whose Purchase phase just began.
  // Games already past turn 1 are not repaired. A .120 save that already
  // rolled at setup keeps those techs and does not grant a second one.
  _maybeGrantStartingTech() {
    if (this.phase !== GAME_PHASES.PLAYING) return [];
    if (this.turnPhase !== TURN_PHASES.PURCHASE) return [];
    if ((Number(this.round) || 1) !== 1) return [];
    const player = this.currentPlayer;
    if (!player?.id) return [];
    return this._grantStartingTechFor(player);
  }

  // Direct test seam and the per-seat grant. Production play calls
  // _maybeGrantStartingTech when that seat's turn-1 Purchase begins.
  _grantStartingTechs() {
    if (this.gameOptions?.techAcquisition === 'none') return [];
    if (this.gameOptions?.startWithRandomTech !== true) return [];
    const lines = [];
    for (const player of this.players || []) {
      lines.push(...this._grantStartingTechFor(player));
    }
    const notices = (this.turnEvents || [])
      .filter((ev) => ev?.starting === true && typeof ev.message === 'string')
      .map((ev) => ev.message);
    this.lastTechNotice = notices.length ? notices : lines;
    return lines;
  }

  _startingTechAlreadyGranted(playerId) {
    if (this.startingTechGranted?.[playerId] === true) return true;
    if ((this.turnEvents || []).some((ev) => ev?.starting === true && ev.playerId === playerId)) {
      return true;
    }
    // A .120 save rolled every seat at setup. Keep those techs. A seat
    // that was logged and never unlocked can still receive the grant on
    // its own turn-1 Purchase.
    if (this.startingTechRolled === true && (this.playerTechs?.[playerId]?.unlockedTechs || []).length > 0) {
      return true;
    }
    return false;
  }

  _grantStartingTechFor(player) {
    if (!player?.id) return [];
    if (this.gameOptions?.techAcquisition === 'none') return [];
    if (this.gameOptions?.startWithRandomTech !== true) return [];
    if (this._startingTechAlreadyGranted(player.id)) {
      if (!this.startingTechGranted) this.startingTechGranted = {};
      this.startingTechGranted[player.id] = true;
      return [];
    }
    this._ensurePlayerTechs(player.id);
    const owned = new Set(this.playerTechs[player.id]?.unlockedTechs || []);
    const pool = researchableTechIds(Object.keys(TECHNOLOGIES), this.gameOptions)
      .filter((techId) => !owned.has(techId));
    if (!pool.length) {
      if (!this.startingTechGranted) this.startingTechGranted = {};
      this.startingTechGranted[player.id] = true;
      this._noteStartingTechComplete();
      return [];
    }
    const techId = pool[this._uniformIndexFromDice(pool.length)] || null;
    // Shared unlock body: the multiplayer turn guard must not refuse a
    // grant for a seat that is current on its own Purchase phase, and a
    // reload must not roll again.
    if (!techId || this.hasTech(player.id, techId) || this._commitTechUnlock(player.id, techId) !== true) {
      return [];
    }
    if (!this.startingTechGranted) this.startingTechGranted = {};
    this.startingTechGranted[player.id] = true;
    const techName = techDisplayName(techId, this.gameOptions);
    const message = `${player.name || player.id} starts with ${techName}`;
    if (!this.turnEvents) this.turnEvents = [];
    this.turnEvents.push({
      type: 'tech',
      starting: true,
      playerId: player.id,
      round: Number(this.round) || 1,
      turnOwnerId: player.id,
      timestamp: Date.now(),
      techId,
      message,
    });
    this.lastTechNotice = [...(Array.isArray(this.lastTechNotice) ? this.lastTechNotice : []), message];
    try { this.onEconomyLog?.(message, player); } catch { /* the log must not block the grant */ }
    try { this._rebuildMatchLog(); } catch { /* the log must not block the grant */ }
    this._applyStartingTechIncome(player.id);
    this._noteStartingTechComplete();
    this._notify();
    return [message];
  }

  _noteStartingTechComplete() {
    const seats = (this.players || []).filter((player) => player?.id);
    if (seats.length && seats.every((player) => this.startingTechGranted?.[player.id] === true)) {
      this.startingTechRolled = true;
    }
  }

  // Income is paid at turn start, before Purchase. A Convoy Blockades or
  // War Bonds grant at Purchase still has to change this turn's IPCs.
  _applyStartingTechIncome(playerId) {
    const round = Number(this.round) || 1;
    if (this.lastIncomeRound?.[playerId] !== round) return;
    const pState = this.playerState?.[playerId];
    if (!pState) return;
    let gained = 0;
    const actor = this.getPlayer(playerId) || { id: playerId };
    const who = actor.name || actor.id || playerId;
    if (this.hasTech(playerId, WAR_BONDS) && !this._economyMarked(playerId, WAR_BONDS)) {
      const bonus = (Number(this._rollDie('warBonds')) || 0) + (Number(this._rollDie('warBonds')) || 0);
      const amount = Math.max(0, Math.floor(bonus));
      gained += amount;
      this._noteEconomy(playerId, WAR_BONDS, `${who} ${warBondsLogLine(amount)}`, { actor });
    }
    if (this.hasTech(playerId, CONVOY_BLOCKADES) && !this._economyMarked(playerId, CONVOY_BLOCKADES)) {
      const bonus = convoyBlockadeIpc(this, playerId);
      if (bonus > 0) {
        gained += bonus;
        this._noteEconomy(playerId, CONVOY_BLOCKADES, `${who} ${convoyLogLine(bonus)}`, { actor });
      }
    }
    if (gained > 0) pState.ipcs += gained;
  }

  // Unlock a specific tech (called after breakthrough)
  unlockTech(playerId, techId, options = {}) {
    return this._commitTechUnlock(playerId, techId, options);
  }

  // Shared unlock body. Start with Random Tech calls this directly so the
  // multiplayer turn guard cannot refuse a grant for a seat that is not
  // current after the opening turn-order roll.
  _commitTechUnlock(playerId, techId, options = {}) {
    const techState = this.playerTechs[playerId];
    if (!techState) return false;

    if (!this._techIsResearchable(techId)) return false;
    if (techState.unlockedTechs.includes(techId)) return false;

    techState.unlockedTechs.push(techId);
    if (techId === CITY_STATE) this._finishCityState(playerId, options?.territory || null);
    const pending = this.pendingTechPick;
    if (pending && pending.playerId === playerId && Number(pending.picks) > 0) {
      pending.picks -= 1;
      if (pending.picks <= 0 || this.getAvailableTechs(playerId).length === 0) {
        this.pendingTechPick = null;
      }
    }
    this._notify();
    return true;
  }

  cityStateTargetRows(playerId = this.currentPlayer?.id) {
    return cityStateRows(this, playerId);
  }

  _cityStateClosed(playerId) {
    return (this.turnEvents || []).some((ev) => (
      ev?.type === 'tech'
      && ev.playerId === playerId
      && ev.techId === CITY_STATE
      && typeof ev.message === 'string'
      && ev.message.startsWith('City State:')
    ));
  }

  needsCityStateChoice(playerId = this.currentPlayer?.id) {
    const id = playerId || this.currentPlayer?.id;
    if (!id || this.getPlayer(id)?.isAI) return false;
    if (!this.hasTech(id, CITY_STATE)) return false;
    if (cityStateTerritoryName(this, id)) return false;
    if (this._cityStateClosed(id)) return false;
    return eligibleCityStateTerritories(this, id).length > 0;
  }

  _logCityState(playerId, territoryName) {
    const message = cityStateLogLine(territoryName);
    if (!this.turnEvents) this.turnEvents = [];
    this.turnEvents.push({
      type: 'tech',
      playerId,
      round: Number(this.round) || 1,
      turnOwnerId: this.currentPlayer?.id || playerId,
      timestamp: Date.now(),
      techId: CITY_STATE,
      territory: territoryName || null,
      message,
    });
    this._cityStateLine = message;
    this.lastTechNotice = [message];
    return message;
  }

  _placeCityState(playerId, territoryName) {
    if (!this.playerState[playerId]) this.playerState[playerId] = {};
    this.playerState[playerId].cityStateTerritory = territoryName;
    const units = this.units[territoryName] || [];
    const hasFactory = units.some((unit) => unit?.type === 'factory' && (Number(unit.quantity) || 0) > 0);
    if (!hasFactory) units.push({ type: 'factory', quantity: 1, owner: playerId });
    const aa = units.find((unit) => unit?.type === 'aaGun' && unit.owner === playerId);
    if (aa) aa.quantity = (Number(aa.quantity) || 0) + 1;
    else units.push({ type: 'aaGun', quantity: 1, owner: playerId });
    this.units[territoryName] = units;
  }

  // AI picks here. A human pick is confirmCityState, unless the territory
  // was already chosen in this same unlock.
  _finishCityState(playerId, territoryName) {
    if (cityStateTerritoryName(this, playerId) || this._cityStateClosed(playerId)) return;
    const eligible = eligibleCityStateTerritories(this, playerId);
    if (!eligible.length) {
      this._logCityState(playerId, null);
      return;
    }
    const player = this.getPlayer(playerId);
    let chosen = null;
    if (player?.isAI) chosen = pickCityStateTerritory(this, playerId);
    else if (territoryName && eligible.includes(territoryName)) chosen = territoryName;
    if (!chosen) return;
    this._placeCityState(playerId, chosen);
    this._logCityState(playerId, chosen);
  }

  confirmCityState(playerId, territoryName) {
    const id = playerId || this.currentPlayer?.id;
    if (!id || !this.hasTech(id, CITY_STATE)) return { success: false, error: 'No City State' };
    const existing = cityStateTerritoryName(this, id);
    if (existing) return { success: true, territory: existing, already: true };
    if (this._cityStateClosed(id)) return { success: false, error: 'City State is already settled' };
    const eligible = eligibleCityStateTerritories(this, id);
    if (!eligible.includes(territoryName)) return { success: false, error: 'Not eligible' };
    this._placeCityState(id, territoryName);
    const message = this._logCityState(id, territoryName);
    this._notify();
    return { success: true, territory: territoryName, message };
  }

  // A breakthrough is still unpicked. End Phase stays in Develop Tech.
  mustPickTech(playerId) {
    const pending = this.pendingTechPick;
    if (!pending || !(Number(pending.picks) > 0)) return false;
    const id = playerId || this.currentPlayer?.id;
    if (!id || pending.playerId !== id) return false;
    if (this.phase !== GAME_PHASES.PLAYING || this.turnPhase !== TURN_PHASES.DEVELOP_TECH) return false;
    return this.getAvailableTechs(id).length > 0;
  }

  // AI chooses the first researchable technology. A human pick is explicit.
  _autoPickPendingTech() {
    const player = this.currentPlayer;
    if (!player?.isAI) return;
    let guard = 0;
    while (this.mustPickTech(player.id) && guard++ < 16) {
      const techId = this.getAvailableTechs(player.id)[0];
      if (!techId || !this.unlockTech(player.id, techId)) {
        this.pendingTechPick = null;
        break;
      }
    }
  }

  // Check if player has a tech
  hasTech(playerId, techId) {
    const list = this.playerTechs?.[playerId]?.unlockedTechs;
    return Array.isArray(list) && list.includes(techId);
  }

  _techIsResearchable(techId) {
    return researchableTechIds(Object.keys(TECHNOLOGIES), this.gameOptions).includes(techId);
  }

  _sweepRadioDeception() {
    sweepRadioDeception(this);
  }

  // One active Radio Deception placement. A new placement replaces the old.
  placeRadioDeception(territory, mode, units) {
    const player = this.currentPlayer;
    if (!player) return { success: false, error: 'No current player' };
    const verdict = validateRadioPlacement(this, player.id, territory, mode, units);
    if (!verdict.ok) return { success: false, error: verdict.error };
    this.radioDeception = {
      ...(this.radioDeception || {}),
      [player.id]: verdict.placement,
    };
    this._notify();
    return { success: true, placement: verdict.placement };
  }

  clearRadioDeception(playerId) {
    const id = playerId || this.currentPlayer?.id;
    if (!id) return { success: false, error: 'No player' };
    if (this.currentPlayer && this.currentPlayer.id !== id) {
      return { success: false, error: 'Not your turn' };
    }
    if (!expandedTechEnabled(this.gameOptions)) {
      return { success: false, error: 'Expanded tech is off' };
    }
    if (!this.radioDeception?.[id]) return { success: true };
    const next = { ...(this.radioDeception || {}) };
    delete next[id];
    this.radioDeception = next;
    this._notify();
    return { success: true };
  }

  // Get available techs for player (ones they don't have yet).
  // groupId undefined uses the group on an outstanding Battle Sphere pick.
  // groupId null lists the whole tree for the current tech set.
  getAvailableTechs(playerId, groupId = undefined) {
    const unlocked = this.playerTechs[playerId]?.unlockedTechs || [];
    const researchable = researchableTechIds(Object.keys(TECHNOLOGIES), this.gameOptions)
      .filter((techId) => !unlocked.includes(techId) && !this.hasTech(playerId, techId));
    let group = groupId;
    if (group === undefined) {
      const pending = this.pendingTechPick;
      if (pending && pending.playerId === playerId && pending.groupId) group = pending.groupId;
    }
    if (!group) return researchable;
    const allowed = new Set(researchable);
    return groupTechIds(group).filter((techId) => allowed.has(techId));
  }

  // --- RISK Cards System ---

  // Award a RISK card to player (called on successful territory capture)
  awardRiskCard(playerId) {
    if (!this.riskCards[playerId]) {
      this.riskCards[playerId] = [];
    }

    // RISK card types: infantry, cavalry, artillery, wild
    const cardTypes = ['infantry', 'cavalry', 'artillery', 'wild'];
    // Wild is rarer
    const weights = [30, 30, 30, 10];
    const totalWeight = weights.reduce((a, b) => a + b, 0);
    let roll = Math.random() * totalWeight;

    let cardType = cardTypes[0];
    for (let i = 0; i < weights.length; i++) {
      roll -= weights[i];
      if (roll <= 0) {
        cardType = cardTypes[i];
        break;
      }
    }

    this.riskCards[playerId].push(cardType);
    this._notify();
    return cardType;
  }

  // Six cards and a legal set: Purchase cannot end until one set is cashed.
  mustCashRiskCards(playerId) {
    const id = playerId || this.currentPlayer?.id;
    if (!id) return false;
    const cards = this.riskCards?.[id] || [];
    return cards.length >= 6 && this.canTradeRiskCards(id);
  }

  // Check if player can trade cards (needs 3+ cards with a valid set)
  canTradeRiskCards(playerId) {
    const cards = this.riskCards[playerId] || [];
    if (cards.length < 3) return false;

    // Check for valid sets: 3 of a kind, or 1 of each, or 2 + wild, or 3 wilds
    return this._findValidCardSet(cards) !== null;
  }

  // Find all valid card sets that can be traded
  _findAllValidCardSets(cards) {
    const counts = { infantry: 0, cavalry: 0, artillery: 0, wild: 0 };
    for (const c of cards) counts[c]++;

    const validSets = [];

    // 3 of same type
    for (const type of ['infantry', 'cavalry', 'artillery']) {
      if (counts[type] >= 3) validSets.push([type, type, type]);
    }

    // 3 wilds
    if (counts.wild >= 3) validSets.push(['wild', 'wild', 'wild']);

    // 1 of each (no wilds used)
    if (counts.infantry >= 1 && counts.cavalry >= 1 && counts.artillery >= 1) {
      validSets.push(['infantry', 'cavalry', 'artillery']);
    }

    // 2 of a kind + 1 wild
    for (const type of ['infantry', 'cavalry', 'artillery']) {
      if (counts[type] >= 2 && counts.wild >= 1) {
        validSets.push([type, type, 'wild']);
      }
    }

    // 1 of a kind + 2 wilds
    for (const type of ['infantry', 'cavalry', 'artillery']) {
      if (counts[type] >= 1 && counts.wild >= 2) {
        validSets.push([type, 'wild', 'wild']);
      }
    }

    // 2 different types + 1 wild (making "1 of each" with wild)
    const types = ['infantry', 'cavalry', 'artillery'].filter(t => counts[t] >= 1);
    if (types.length >= 2 && counts.wild >= 1) {
      // Add all combinations of 2 types + wild
      for (let i = 0; i < types.length; i++) {
        for (let j = i + 1; j < types.length; j++) {
          validSets.push([types[i], types[j], 'wild']);
        }
      }
    }

    return validSets;
  }

  _findValidCardSet(cards) {
    const sets = this._findAllValidCardSets(cards);
    return sets.length > 0 ? sets[0] : null;
  }

  // Get all valid card sets for selection UI
  getValidCardSets(playerId) {
    const cards = this.riskCards[playerId] || [];
    return this._findAllValidCardSets(cards);
  }

  // Trade RISK cards for IPCs
  tradeRiskCards(playerId) {
    // Can only trade during PLAYING + purchase phase
    if (!shouldShowPurchase(this.phase, this.turnPhase)) {
      return { success: false, ipcs: 0, error: 'Can only trade cards during Purchase phase' };
    }

    const cards = this.riskCards[playerId] || [];
    const set = this._findValidCardSet(cards);
    if (!set) return { success: false, ipcs: 0 };

    // Remove the cards used
    for (const cardType of set) {
      const idx = cards.indexOf(cardType);
      if (idx >= 0) cards.splice(idx, 1);
    }

    // Shared ladder. The seat's own count still increments so an old
    // save can be summed if this field is ever dropped.
    const tradeNum = this.currentRiskTradeCount();
    const value = RISK_CARD_VALUES[Math.min(tradeNum, RISK_CARD_VALUES.length - 1)];

    const ipcBefore = ipcMapFromState(this);
    this.riskTradeCount = tradeNum + 1;
    this._riskLadderExplicit = true;
    this.cardTradeCount[playerId] = (this.cardTradeCount[playerId] || 0) + 1;
    this.playerState[playerId].ipcs += value;

    this._notify();
    this._emitLedger('ui', {
      playerId,
      ipcBefore,
      payload: { action: 'cards', ipcDelta: value, cards: set },
    });
    return { success: true, ipcs: value };
  }

  // Sets cashed on the shared ladder. A live game uses riskTradeCount.
  // A state that only has the old per-player map uses their sum.
  currentRiskTradeCount() {
    const explicit = Math.max(0, Math.floor(Number(this.riskTradeCount) || 0));
    if (this._riskLadderExplicit) return explicit;
    return Math.max(explicit, deriveRiskTradeCount(this.cardTradeCount));
  }

  // Next cash-in for any player. playerId is kept so older callers
  // still pass a seat; the ladder does not read it.
  getNextRiskCardValue(_playerId) {
    const tradeNum = this.currentRiskTradeCount();
    return RISK_CARD_VALUES[Math.min(tradeNum, RISK_CARD_VALUES.length - 1)];
  }

  // Trade a specific set of RISK cards (for UI selection)
  tradeSpecificCards(playerId, cardSet) {
    // Can only trade during PLAYING + purchase phase
    if (!shouldShowPurchase(this.phase, this.turnPhase)) {
      return { success: false, ipcs: 0, error: 'Can only trade cards during Purchase phase' };
    }

    const cards = this.riskCards[playerId] || [];
    const wanted = Array.isArray(cardSet) ? cardSet.map(String) : [];
    const isListedSet = this._findAllValidCardSets(cards).some((set) => {
      if (set.length !== wanted.length) return false;
      const left = wanted.slice();
      for (const card of set) {
        const idx = left.indexOf(card);
        if (idx < 0) return false;
        left.splice(idx, 1);
      }
      return left.length === 0;
    });
    if (!isListedSet) return { success: false, ipcs: 0, error: 'Invalid card set' };

    // Validate the set exists in player's hand
    const tempCards = [...cards];
    for (const cardType of cardSet) {
      const idx = tempCards.indexOf(cardType);
      if (idx < 0) {
        return { success: false, ipcs: 0, error: 'Invalid card set' };
      }
      tempCards.splice(idx, 1);
    }

    // Remove the cards from player's hand
    for (const cardType of cardSet) {
      const idx = cards.indexOf(cardType);
      if (idx >= 0) cards.splice(idx, 1);
    }

    const tradeNum = this.currentRiskTradeCount();
    const value = RISK_CARD_VALUES[Math.min(tradeNum, RISK_CARD_VALUES.length - 1)];

    const ipcBefore = ipcMapFromState(this);
    this.riskTradeCount = tradeNum + 1;
    this._riskLadderExplicit = true;
    this.cardTradeCount[playerId] = (this.cardTradeCount[playerId] || 0) + 1;
    this.playerState[playerId].ipcs += value;

    this._notify();
    this._emitLedger('ui', {
      playerId,
      ipcBefore,
      payload: { action: 'cards', ipcDelta: value, cards: cardSet },
    });
    return { success: true, ipcs: value };
  }

  // --- Transport & Carrier System ---

  // Land units that unload into an empty hostile territory take it.
  // A territory that still has defenders stays for the combat phase.
  _captureEmptyHostileLand(territoryName) {
    if (this.turnPhase !== TURN_PHASES.COMBAT_MOVE) return null;
    const zone = this.territoryByName?.[territoryName];
    if (!zone || zone.isWater) return null;
    const player = this.currentPlayer;
    if (!player) return null;
    const owner = this.getOwner(territoryName);
    const hostile = !!(owner && owner !== player.id && !this.areAllies(player.id, owner));
    if (owner && !hostile) return null;
    const defenders = (this.units[territoryName] || []).some((unit) => (
      unit
      && unit.owner !== player.id
      && !this.areAllies(player.id, unit.owner)
      && (Number(unit.quantity) || 0) > 0
      && unit.type !== 'factory'
    ));
    if (defenders) return null;
    if (!this.territoryState[territoryName]) this.territoryState[territoryName] = {};
    this.territoryState[territoryName].owner = player.id;
    this._sweepRadioDeception();
    if (!(this.capturedThisTurn instanceof Set)) this.capturedThisTurn = new Set();
    this.capturedThisTurn.add(territoryName);
    let cardAwarded = null;
    if (!this.conqueredThisTurn[player.id]) {
      this.conqueredThisTurn[player.id] = true;
      cardAwarded = this.awardRiskCard(player.id);
    }
    const eventIdx = this._recordTerritoryCapture(territoryName, owner || null, player.id);
    return { captured: true, previousOwner: owner || null, cardAwarded, eventIdx };
  }

  // Load a unit onto a transport in the same sea zone
  loadTransport(seaZone, transportIndex, unitType, landTerritory, unitDefs) {
    const player = this.currentPlayer;
    if (!player) return { success: false, error: 'No current player' };

    const seaUnits = this.units[seaZone] || [];
    const transports = orderedCargoHulls(seaUnits, player.id, this);
    if (transportIndex >= transports.length) {
      return { success: false, error: 'Invalid transport' };
    }

    const transport = transports[transportIndex];
    const transportDef = unitDefs.transport;

    // Check if transport can carry this unit type
    if (!transportDef.canCarry?.includes(unitType)) {
      return { success: false, error: `Transports cannot carry ${unitType}` };
    }

    // Check cargo capacity
    const currentCargo = transport.cargo || [];
    const canLoad = this._canLoadOnTransport(currentCargo, unitType, transport.owner, transport);
    if (!canLoad) {
      return { success: false, error: 'Transport is full' };
    }

    // Check if unit exists in adjacent land territory
    const landUnits = this.units[landTerritory] || [];
    const sourceUnit = landUnits.find(u => u.type === unitType && u.owner === player.id && !u.moved);
    if (!sourceUnit || sourceUnit.quantity < 1) {
      return { success: false, error: `No ${unitType} available to load` };
    }

    // Move unit to transport
    sourceUnit.quantity--;
    if (sourceUnit.quantity <= 0) {
      const idx = landUnits.indexOf(sourceUnit);
      landUnits.splice(idx, 1);
    }

    transport.cargo = transport.cargo || [];
    transport.cargo.push({ type: unitType, owner: player.id });

    this._notify();
    return { success: true };
  }

  // The resulting cargo set is checked, so the loading order does not matter.
  // Without Large Transports: 2 units, at most 1 not infantry.
  // With it, on this owner's transports: 3 units, at most 2 not infantry.
  _canLoadOnTransport(cargo, unitType, ownerId = null, hull = null) {
    const ship = hull && typeof hull === 'object' ? hull : { type: 'transport', owner: ownerId };
    return cargoWouldFit(cargo, unitType, cargoLimitsForHull(this, ship));
  }

  _countAvailableSlotsForType(cargo, unitType, ownerId = null, hull = null) {
    const ship = hull && typeof hull === 'object' ? hull : { type: 'transport', owner: ownerId };
    return slotsRemainingForType(cargo, unitType, cargoLimitsForHull(this, ship));
  }

  // Optimize transport cargo to maximize loading capacity
  // Reorganizes existing cargo to make room for non-infantry units
  _optimizeTransportCargo(transports, unitsToLoad, playerId) {
    // Cruisers hold one unit and are not rearranged. Large Transports
    // validates the whole set before loading. The classic rearrange below
    // assumes one non-infantry per transport hull.
    transports = (transports || []).filter((unit) => unit?.type === 'transport');
    if (this.hasTech(playerId, LARGE_TRANSPORTS)) return;
    // unitsToLoad: { infantry: 10, armour: 2, artillery: 1, ... }
    const nonInfantryTypes = Object.keys(unitsToLoad).filter(t => t !== 'infantry');
    const nonInfantryCount = nonInfantryTypes.reduce((sum, t) => sum + unitsToLoad[t], 0);
    const infantryCount = unitsToLoad.infantry || 0;

    if (nonInfantryCount === 0) return; // No optimization needed

    // Calculate current state
    let transportsWithOnlyInfantry = [];
    let transportsWithNonInfantry = [];
    let emptyTransports = [];

    for (const transport of transports) {
      const cargo = transport.cargo || [];
      const hasNonInfantry = cargo.some(c => c.type !== 'infantry');
      const infantryOnBoard = cargo.filter(c => c.type === 'infantry').length;

      if (cargo.length === 0) {
        emptyTransports.push(transport);
      } else if (hasNonInfantry) {
        transportsWithNonInfantry.push(transport);
      } else if (infantryOnBoard > 0) {
        transportsWithOnlyInfantry.push(transport);
      }
    }

    // Calculate how many transports we need for non-infantry
    // Each transport can hold at most 1 non-infantry unit
    const transportsNeededForNonInf = nonInfantryCount;

    // Available slots for non-infantry = empty transports + transports with only 1 infantry
    const availableForNonInf = emptyTransports.length +
      transportsWithOnlyInfantry.filter(t => (t.cargo || []).length === 1).length;

    // If we have enough slots, great. Otherwise, we need to rearrange.
    if (availableForNonInf >= transportsNeededForNonInf) {
      // Rearrange: move infantry from half-full transports to make room for non-infantry
      // Priority: use empty transports first, then half-full (1 infantry) transports

      // Sort half-full transports by having exactly 1 infantry
      const halfFullTransports = transportsWithOnlyInfantry.filter(t => (t.cargo || []).length === 1);

      // For each non-infantry to load, ensure we have a spot
      let nonInfSlotsNeeded = nonInfantryCount;

      // Empty transports can each take 1 non-infantry
      nonInfSlotsNeeded -= emptyTransports.length;

      // If we still need slots, we need to convert some half-full (1 inf) transports
      // Those already have room for 1 non-infantry (1 inf + 1 tank is valid)
      // No rearrangement needed for those

      // But if we have transports with 2 infantry and need more non-inf slots,
      // we need to move 1 infantry off to make room
      if (nonInfSlotsNeeded > halfFullTransports.length) {
        const fullInfantryTransports = transportsWithOnlyInfantry.filter(t => (t.cargo || []).length === 2);
        const slotsToFree = nonInfSlotsNeeded - halfFullTransports.length;

        // Try to move infantry from full-infantry transports to other transports
        for (let i = 0; i < Math.min(slotsToFree, fullInfantryTransports.length); i++) {
          const sourceTransport = fullInfantryTransports[i];
          const cargo = sourceTransport.cargo || [];

          // Find infantry to move
          const infIndex = cargo.findIndex(c => c.type === 'infantry');
          if (infIndex === -1) continue;

          // Find a transport that can accept infantry
          // Look for empty transports first, then half-full with 1 non-infantry
          let targetTransport = emptyTransports.find(t => (t.cargo || []).length < 2);
          if (!targetTransport) {
            targetTransport = transportsWithNonInfantry.find(t => (t.cargo || []).length < 2);
          }

          if (targetTransport) {
            // Move infantry
            const inf = cargo.splice(infIndex, 1)[0];
            targetTransport.cargo = targetTransport.cargo || [];
            targetTransport.cargo.push(inf);
          }
        }
      }
    }
  }

  // Unload units from transport to coastal territory
  unloadTransport(seaZone, transportIndex, coastalTerritory) {
    const player = this.currentPlayer;
    if (!player) return { success: false, error: 'No current player' };

    const seaUnits = this.units[seaZone] || [];
    const transports = orderedCargoHulls(seaUnits, player.id, this);
    if (transportIndex >= transports.length) {
      return { success: false, error: 'Invalid transport' };
    }

    const transport = transports[transportIndex];
    if (!transport.cargo || transport.cargo.length === 0) {
      return { success: false, error: 'Transport has no cargo' };
    }

    // A grouped stack must split before it gets an id, or the panel shows
    // one hull and a later move takes every transport in the stack.
    this.ensureSplitCargoHulls();
    const liveHulls = orderedCargoHulls(this.units[seaZone] || [], player.id, this);
    const liveTransport = liveHulls[transportIndex] || transport;
    if (!liveTransport.id) {
      liveTransport.id = this._generateShipId(liveTransport.type || 'transport');
    }

    // Check adjacency
    const seaT = this.territoryByName[seaZone];
    if (!seaT || !seaT.connections.includes(coastalTerritory)) {
      return { success: false, error: 'Territory not adjacent to sea zone' };
    }

    const coastalT = this.territoryByName[coastalTerritory];
    if (coastalT?.isWater) {
      return { success: false, error: 'Cannot unload to water' };
    }

    // Unload all cargo to coastal territory
    // IMPORTANT: Don't merge with unmoved units - keep them separate so they can still move
    const coastalUnits = this.units[coastalTerritory] || [];
    const unloadedUnits = []; // Track for move history

    for (const cargo of liveTransport.cargo) {
      const existing = coastalUnits.find(u => u.type === cargo.type && u.owner === cargo.owner && u.moved);
      if (existing) {
        existing.quantity++;
      } else {
        coastalUnits.push({ type: cargo.type, quantity: 1, owner: cargo.owner, moved: true });
      }
      // Track each unit for undo
      const tracked = unloadedUnits.find(u => u.type === cargo.type);
      if (tracked) {
        tracked.quantity++;
      } else {
        unloadedUnits.push({ type: cargo.type, quantity: 1 });
      }
    }
    this.units[coastalTerritory] = coastalUnits;

    // Mark as amphibious assault if unloading during combat move to non-friendly territory
    // This includes enemy territories AND undefended/neutral territories (for shore bombardment)
    if (this.turnPhase === TURN_PHASES.COMBAT_MOVE) {
      const owner = this.getOwner(coastalTerritory);
      // Mark as amphibious if: no owner (undefended), or enemy owned, or not an ally
      const isNonFriendly = !owner || (owner !== player.id && !this.areAllies(player.id, owner));
      if (isNonFriendly) {
        this.amphibiousTerritories.add(coastalTerritory);

        // Track amphibious assault details for naval combat dependency
        // If naval combat in this sea zone is lost, these units will be destroyed
        if (!this.amphibiousAssaultDetails[coastalTerritory]) {
          this.amphibiousAssaultDetails[coastalTerritory] = {
            seaZone: seaZone,
            units: []
          };
        }
        for (const unit of unloadedUnits) {
          this.amphibiousAssaultDetails[coastalTerritory].units.push({
            type: unit.type,
            quantity: unit.quantity,
            owner: player.id
          });
        }
      }
    }

    const capture = this._captureEmptyHostileLand(coastalTerritory);

    // Track in move history for undo - mark as amphibious unload
    if (unloadedUnits.length > 0) {
      this._pushMove({
        from: seaZone,
        to: coastalTerritory,
        units: unloadedUnits,
        player: player.id,
        isAmphibious: true,
        transportId: liveTransport.id,
        captured: !!capture?.captured,
        previousOwner: capture?.previousOwner || null,
        priorCargo: (liveTransport.cargo || []).map((item) => clonePlain(item)),
        ...(Number.isInteger(capture?.eventIdx) ? { captureEventIdx: capture.eventIdx } : {}),
      });
    }

    // Clear transport cargo
    liveTransport.cargo = [];

    this._notify();
    return { success: true };
  }

  // Unload a single unit from transport to coastal territory
  unloadSingleUnit(seaZone, transportIndex, unitType, coastalTerritory) {
    const player = this.currentPlayer;
    if (!player) return { success: false, error: 'No current player' };

    const seaUnits = this.units[seaZone] || [];
    const transports = orderedCargoHulls(seaUnits, player.id, this);
    if (transportIndex >= transports.length) {
      return { success: false, error: 'Invalid transport' };
    }

    this.ensureSplitCargoHulls();
    const liveHulls = orderedCargoHulls(this.units[seaZone] || [], player.id, this);
    const transport = liveHulls[transportIndex] || transports[transportIndex];
    if (!transport.cargo || transport.cargo.length === 0) {
      return { success: false, error: 'Transport has no cargo' };
    }

    // Ensure transport has a unique ID for undo tracking
    if (!transport.id) {
      transport.id = this._generateShipId(transport.type || 'transport');
    }

    // Find the unit in cargo
    const cargoIdx = transport.cargo.findIndex(c => c.type === unitType && c.owner === player.id);
    if (cargoIdx < 0) {
      return { success: false, error: `No ${unitType} in transport` };
    }

    // Check adjacency
    const seaT = this.territoryByName[seaZone];
    if (!seaT || !seaT.connections.includes(coastalTerritory)) {
      return { success: false, error: 'Territory not adjacent to sea zone' };
    }

    const coastalT = this.territoryByName[coastalTerritory];
    if (coastalT?.isWater) {
      return { success: false, error: 'Cannot unload to water' };
    }

    // Remove from transport cargo. Keep the body, including false and zero
    // flags, so undo can put that same slot back.
    const priorCargo = [clonePlain(transport.cargo[cargoIdx])];
    const priorCargoAt = cargoIdx;
    transport.cargo.splice(cargoIdx, 1);

    // Add to coastal territory
    // IMPORTANT: Don't merge with unmoved units - keep them separate so they can still move
    const coastalUnits = this.units[coastalTerritory] || [];
    const existing = coastalUnits.find(u => u.type === unitType && u.owner === player.id && u.moved);
    if (existing) {
      existing.quantity++;
    } else {
      coastalUnits.push({ type: unitType, quantity: 1, owner: player.id, moved: true });
    }
    this.units[coastalTerritory] = coastalUnits;

    // Mark as amphibious assault if unloading during combat move to non-friendly territory
    // This includes enemy territories AND undefended/neutral territories (for shore bombardment)
    if (this.turnPhase === TURN_PHASES.COMBAT_MOVE) {
      const owner = this.getOwner(coastalTerritory);
      // Mark as amphibious if: no owner (undefended), or enemy owned, or not an ally
      const isNonFriendly = !owner || (owner !== player.id && !this.areAllies(player.id, owner));
      if (isNonFriendly) {
        this.amphibiousTerritories.add(coastalTerritory);

        // Track amphibious assault details for naval combat dependency
        // If naval combat in this sea zone is lost, these units will be destroyed
        if (!this.amphibiousAssaultDetails[coastalTerritory]) {
          this.amphibiousAssaultDetails[coastalTerritory] = {
            seaZone: seaZone,
            units: []
          };
        }
        this.amphibiousAssaultDetails[coastalTerritory].units.push({
          type: unitType,
          quantity: 1,
          owner: player.id
        });
      }
    }

    const capture = this._captureEmptyHostileLand(coastalTerritory);

    // Track in move history for undo - mark as amphibious unload
    this._pushMove({
      from: seaZone,
      to: coastalTerritory,
      units: [{ type: unitType, quantity: 1 }],
      player: player.id,
      isAmphibious: true,
      transportId: transport.id,
      captured: !!capture?.captured,
      previousOwner: capture?.previousOwner || null,
      priorCargo,
      priorCargoAt,
      ...(Number.isInteger(capture?.eventIdx) ? { captureEventIdx: capture.eventIdx } : {}),
    });

    this._notify();
    return { success: true };
  }

  // Land a fighter on a carrier
  landOnCarrier(seaZone, carrierIndex, fighterType, fromTerritory, unitDefs) {
    const player = this.currentPlayer;
    if (!player) return { success: false, error: 'No current player' };

    const seaUnits = this.units[seaZone] || [];
    const ownCarriers = seaUnits.filter(u => u.type === 'carrier' && u.owner === player.id);
    const alliedCarriers = seaUnits.filter(u => isLandingCarrier(this, u, player.id) && u.owner !== player.id);
    const carriers = [...ownCarriers, ...alliedCarriers];
    if (carrierIndex >= carriers.length) {
      return { success: false, error: 'Invalid carrier' };
    }

    const carrier = carriers[carrierIndex];
    const carrierDef = unitDefs.carrier;

    // Check if carrier can carry this aircraft type
    if (!carrierDef.canCarry?.includes(fighterType)) {
      return { success: false, error: `Carriers cannot carry ${fighterType}` };
    }

    // Check capacity
    const currentAircraft = carrier.aircraft || [];
    if (carrierOpenSlots(carrier, unitDefs, this) <= 0) {
      return { success: false, error: 'Carrier is full' };
    }

    // Find the fighter in source territory
    const sourceUnits = this.units[fromTerritory] || [];
    const sourceUnit = sourceUnits.find(u => u.type === fighterType && u.owner === player.id);
    if (!sourceUnit || sourceUnit.quantity < 1) {
      return { success: false, error: `No ${fighterType} available` };
    }

    // Move fighter to carrier. A grouped stack is peeled first so
    // individualizeCarrier cannot collapse the other hulls to quantity 1.
    sourceUnit.quantity--;
    if (sourceUnit.quantity <= 0) {
      const idx = sourceUnits.indexOf(sourceUnit);
      sourceUnits.splice(idx, 1);
    }

    let hull = carrier;
    if (!hull.id && (hull.quantity || 1) > 1) {
      hull.quantity -= 1;
      const peeled = {
        type: 'carrier',
        quantity: 1,
        owner: hull.owner,
        aircraft: [],
        cargo: [],
        moved: !!hull.moved,
        movementUsed: hull.movementUsed || 0,
      };
      seaUnits.push(peeled);
      hull = peeled;
    }
    individualizeCarrier(this, hull);
    hull.aircraft = hull.aircraft || [];
    hull.aircraft.push({ type: fighterType, owner: player.id });

    this._notify();
    return { success: true };
  }

  // Launch aircraft from carrier (they can then move independently)
  launchFromCarrier(seaZone, carrierIndex, aircraftIndex) {
    const player = this.currentPlayer;
    if (!player) return { success: false, error: 'No current player' };

    const seaUnits = this.units[seaZone] || [];
    const ownCarriers = seaUnits.filter(u => u.type === 'carrier' && u.owner === player.id);
    const alliedCarriers = seaUnits.filter(u => isLandingCarrier(this, u, player.id) && u.owner !== player.id);
    const carriers = [...ownCarriers, ...alliedCarriers];
    if (carrierIndex >= carriers.length) {
      return { success: false, error: 'Invalid carrier' };
    }

    const carrier = carriers[carrierIndex];
    if (!carrier.aircraft || aircraftIndex >= carrier.aircraft.length) {
      return { success: false, error: 'Invalid aircraft' };
    }

    const aircraft = carrier.aircraft[aircraftIndex];

    // Add aircraft to the sea zone as a unit (it will need to land somewhere at end of turn)
    const existing = seaUnits.find(u => u.type === aircraft.type && u.owner === aircraft.owner);
    if (existing) {
      existing.quantity++;
    } else {
      seaUnits.push({ type: aircraft.type, quantity: 1, owner: aircraft.owner });
    }

    // Remove from carrier
    carrier.aircraft.splice(aircraftIndex, 1);

    this._notify();
    return { success: true };
  }

  // Get transport cargo summary for UI
  getTransportCargo(seaZone, playerId) {
    const units = this.units[seaZone] || [];
    const transports = orderedCargoHulls(units, playerId, this);
    return transports.map((t, i) => ({
      index: i,
      type: t.type,
      cargo: t.cargo || [],
      capacity: cargoLimitsForHull(this, t).maxUnits,
    }));
  }

  // Get carrier aircraft summary for UI
  getCarrierAircraft(seaZone, playerId) {
    const units = this.units[seaZone] || [];
    const carriers = units.filter(u => u.type === 'carrier' && u.owner === playerId);
    return carriers.map((c, i) => ({
      index: i,
      aircraft: c.aircraft || [],
      capacity: 2,
      damaged: c.damaged || false
    }));
  }

  // === ROCKETS TECHNOLOGY ===

  // Get available AA guns for rocket attacks (ones that haven't fired this turn)
  getAvailableRocketAAguns(playerId) {
    if (!this.hasTech(playerId, 'rockets')) return [];

    const available = [];
    for (const [terrName, units] of Object.entries(this.units)) {
      const territory = this.territoryByName[terrName];
      if (!territory || territory.isWater) continue;
      if (this.getOwner(terrName) !== playerId) continue;

      const aaGuns = units.filter(u => u.type === 'aaGun' && u.owner === playerId);
      const totalAA = aaGuns.reduce((sum, u) => sum + (u.quantity || 1), 0);
      const usedCount = this.rocketsUsedThisTurn[terrName] || 0;
      const availableCount = totalAA - usedCount;

      if (availableCount > 0) {
        available.push({
          territory: terrName,
          aaCount: totalAA,
          availableCount,
          usedCount
        });
      }
    }
    return available;
  }

  // Get valid rocket targets from a territory (adjacent enemy factories)
  getRocketTargets(fromTerritory) {
    const player = this.currentPlayer;
    if (!player) return [];

    const territory = this.territoryByName[fromTerritory];
    if (!territory) return [];

    const targets = [];
    for (const connName of territory.connections || []) {
      const conn = this.territoryByName[connName];
      if (!conn || conn.isWater) continue;

      const owner = this.getOwner(connName);
      if (!owner || owner === player.id || this.areAllies(player.id, owner)) continue;

      // Check for factory
      const units = this.units[connName] || [];
      const hasFactory = units.some(u => u.type === 'factory' && u.owner === owner);
      if (hasFactory) {
        const ownerPlayer = this.getPlayer(owner);
        targets.push({
          territory: connName,
          owner,
          ownerName: ownerPlayer?.name || owner,
          ownerIPCs: this.getIPCs(owner)
        });
      }
    }
    return targets;
  }

  // Rockets left the main technology group. A saved id is stripped on load.
  // This stays so an old client call does not throw.
  launchRocket(fromTerritory, targetTerritory) {
    void fromTerritory;
    void targetTerritory;
    return { success: false, error: 'Rockets are not available' };
  }

  // End of the turn. Planes marked carrierWait at Non-Combat end that
  // never found a hull are removed once, with the usual loss line.
  _settleCarrierWait(playerId) {
    if (!playerId) return [];
    const removed = destroyCarrierWaitAir(this, playerId);
    if (!removed.length) return [];
    const who = this.getPlayer?.(playerId)?.name || playerId;
    const copy = carrierWaitLossCopy(removed, who);
    this.turnEvents = this.turnEvents || [];
    this.turnEvents.push({
      type: 'air_destroyed',
      playerId,
      round: this.round,
      turnOwnerId: playerId,
      timestamp: Date.now(),
      phaseName: 'Mobilize Units',
      collapsed: copy.collapsed === true,
      message: copy.lines.join('; '),
      lines: copy.lines,
      units: removed.map((row) => ({
        territory: row.territory,
        type: row.type,
        quantity: Number(row.quantity) || 0,
        owner: row.owner || playerId,
      })),
    });
    return removed;
  }

  // NCM end only. Combat exit still rescues or crashes via the two
  // methods below; this does not run then, so a crash is not logged twice.
  _destroyNcmAirWithoutLanding(unitDefs = this._unitDefs || this.unitDefs || {}) {
    const player = this.currentPlayer;
    this.lastNcmAirCrashes = [];
    if (!player) return [];
    const destroyed = destroyIllegalAir(this, unitDefs, player.id);
    this.lastNcmAirCrashes = destroyed;
    if (!destroyed.length) return destroyed;
    const copy = ncmAirWarningCopy(destroyed);
    this.turnEvents = this.turnEvents || [];
    this.turnEvents.push({
      type: 'air_destroyed',
      playerId: player.id,
      round: this.round,
      turnOwnerId: player.id,
      timestamp: Date.now(),
      message: copy.title,
      lines: copy.lines,
      units: destroyed.map((row) => ({
        territory: row.territory,
        type: row.type,
        quantity: Number(row.quantity) || 0,
        owner: row.owner || player.id,
      })),
    });
    if (typeof this.onNcmAirDestroyed === 'function') {
      try { this.onNcmAirDestroyed(destroyed, copy); } catch { /* log must not block the phase */ }
    }
    this._notify();
    this._emitLedger('combat', {
      playerId: player.id,
      payload: { action: 'ncmAirDestroyed' },
    });
    return destroyed;
  }

  previewNcmAirDestruction(unitDefs = this._unitDefs || this.unitDefs || {}) {
    return previewNcmAir(this, unitDefs);
  }

  // Air that survived on land taken this turn must leave before the phase
  // ends. Bots never open the landing picker (9.21.26.07).
  relocateAirFromCapturedLand(unitDefs = this._unitDefs || this.unitDefs || {}) {
    const player = this.currentPlayer;
    if (!player) return { moved: 0, crashed: 0 };
    let moved = 0;
    let crashed = 0;
    for (const [name, stacks] of Object.entries(this.units || {})) {
      const territory = this.territoryByName?.[name];
      if (!territory || territory.isWater) continue;
      if (wasFriendlyAtTurnStart(this, name, player.id)) continue;
      for (const unit of [...(stacks || [])]) {
        if (unit.owner !== player.id || !unitDefs[unit.type]?.isAir) continue;
        // Raiders land in Non-Combat Move. The end-of-NCM check destroys
        // them if they are still not on a legal spot. Do not fly them home here.
        if (isRaidMission(unit)) continue;
        let left = unit.quantity || 0;
        let guard = 0;
        while (left > 0 && guard++ < 40) {
          const options = (this.getAirLandingOptions(name, unit.type, unitDefs, {
            allowFreshMove: true,
          }) || []).filter((opt) => opt.territory && opt.territory !== name);
          const choice = this._preferAiAirLanding(options);
          if (!choice?.territory) {
            const origin = this.units[name] || [];
            crashed += takeAirUnitsFromTerritory(origin, {
              type: unit.type,
              owner: player.id,
              quantity: left,
            });
            this.units[name] = origin;
            left = 0;
            break;
          }
          const applied = applyAirLandingPlan({
            units: this.units,
            territoryByName: this.territoryByName,
            originTerritory: name,
            owner: player.id,
            plan: [{
              id: `${unit.type}_cap_${guard}`,
              type: unit.type,
              quantity: 1,
              destination: choice.territory,
            }],
            unitDefs,
            gameState: this,
          });
          const n = (applied || []).reduce((sum, item) => sum + (item.stayed ? 0 : (item.quantity || 0)), 0);
          if (n <= 0) {
            const origin = this.units[name] || [];
            const taken = takeAirUnitsFromTerritory(origin, {
              type: unit.type,
              owner: player.id,
              quantity: 1,
            });
            this.units[name] = origin;
            crashed += taken;
            left -= taken;
            continue;
          }
          moved += n;
          left -= n;
        }
      }
    }
    return { moved, crashed };
  }

  // Fighters/bombers cannot end combat over open water.
  // Land on the nearest legal territory, else a friendly carrier.
  // With no legal spot, park them in pendingAirLandings. Do not delete them.
  resolveLooseAirOverWater(unitDefs = this._unitDefs || this.unitDefs || {}) {
    const player = this.currentPlayer;
    if (!player) return { landed: 0, crashed: 0, parked: 0 };
    const loose = looseAirOverWater(this.units, this.territoryByName, player.id, unitDefs);
    let landed = 0;
    let crashed = 0;
    let parked = 0;
    for (const group of loose) {
      let left = group.quantity;
      let guard = 0;
      while (left > 0 && guard++ < 40) {
        const options = this.getAirLandingOptions(group.territory, group.type, unitDefs, {
          allowFreshMove: true,
        }) || [];
        const choice = this._preferAiAirLanding(options);
        const sameHex = choice?.territory === group.territory;
        if (!choice?.territory || (sameHex && !choice.isCarrier)) {
          // No legal landing. Park the aircraft for the end-of-NCM check.
          // Do not delete them on the way out of combat.
          const origin = this.units[group.territory] || [];
          const taken = takeAirUnitsFromTerritory(origin, {
            type: group.type,
            owner: player.id,
            quantity: left,
          });
          this.units[group.territory] = origin;
          if (taken > 0) {
            parked += taken;
            this.addPendingAirLandings(group.territory, [{
              id: `${group.type}_return_${guard}`,
              type: group.type,
              quantity: taken,
              parked: true,
            }]);
          }
          left = 0;
          break;
        }
        const applied = applyAirLandingPlan({
          units: this.units,
          territoryByName: this.territoryByName,
          originTerritory: group.territory,
          owner: player.id,
          plan: [{
            id: `${group.type}_land_${guard}`,
            type: group.type,
            quantity: 1,
            destination: choice.territory,
          }],
          unitDefs,
          gameState: this,
        });
        const moved = (applied || []).reduce((sum, item) => sum + (item.stayed ? 0 : (item.quantity || 0)), 0);
        if (moved <= 0) {
          const origin = this.units[group.territory] || [];
          const taken = takeAirUnitsFromTerritory(origin, {
            type: group.type,
            owner: player.id,
            quantity: 1,
          });
          this.units[group.territory] = origin;
          if (taken > 0) {
            parked += taken;
            this.addPendingAirLandings(group.territory, [{
              id: `${group.type}_return_${guard}`,
              type: group.type,
              quantity: taken,
              parked: true,
            }]);
          }
          left -= taken;
          continue;
        }
        landed += moved;
        left -= moved;
      }
    }
    if (landed > 0 || crashed > 0 || parked > 0) this._notify();
    return { landed, crashed, parked };
  }

  // Classic only. Aircraft that fought and are not already on a legal
  // landing can fly during non-combat, using the movement already tracked
  // on airUnitOrigins. Friendly land they reached in combat move stays put.
  _releaseAirForNonCombatLanding(unitDefs = this._unitDefs || this.unitDefs || {}) {
    const player = this.currentPlayer;
    if (!player) return;
    for (const [name, stacks] of Object.entries(this.units || {})) {
      const territory = this.territoryByName?.[name];
      if (!territory) continue;
      if (!territory.isWater && wasFriendlyAtTurnStart(this, name, player.id)) continue;
      for (const unit of stacks || []) {
        if (unit?.owner !== player.id || !isAirUnitType(unit.type, unitDefs)) continue;
        if (!unit.moved) continue;
        const originRaw = Number(this.airUnitOrigins?.[name]?.[unit.type]?.distance) || 0;
        const origin = originRaw >= 999 ? 0 : originRaw;
        const spent = airStackSpent(unit, origin);
        if (spent > 0 && !(Number(unit.movementUsed) > 0)) unit.movementUsed = spent;
        delete unit.flightDistance;
        delete unit.moved;
      }
    }
  }

  _preferAiAirLanding(options) {
    const player = this.currentPlayer;
    if (player?.isAI) {
      return preferProtectedAirLandingOption(options, this, player.id);
    }
    return preferAirLandingOption(options);
  }

  // Host AI turn: fly aircraft that are still airborne to the nearest
  // legal landing. No legal spot stays on the board until the end of
  // non-combat destroys it. Every map uses this path.
  landAirDuringNonCombat(unitDefs = this._unitDefs || this.unitDefs || {}) {
    if (!airLandsDuringNonCombat(this)) return { landed: 0 };
    const player = this.currentPlayer;
    if (!player) return { landed: 0 };
    let landed = 0;
    for (const name of Object.keys(this.units || {})) {
      const territory = this.territoryByName?.[name];
      if (!territory) continue;
      if (!territory.isWater && wasFriendlyAtTurnStart(this, name, player.id)) continue;
      const groups = [];
      for (const unit of this.units[name] || []) {
        if (unit?.owner !== player.id || !isAirUnitType(unit.type, unitDefs)) continue;
        const quantity = Number(unit.quantity) || 0;
        if (quantity <= 0) continue;
        const remaining = airStackRemaining(this, unit, unit.type, unitDefs, name);
        groups.push({ type: unit.type, quantity, remaining, movementUsed: airStackSpent(unit, 0) });
      }
      for (const group of groups) {
        let left = group.quantity;
        let guard = 0;
        while (left > 0 && guard++ < 80) {
          const options = (this.getAirLandingOptions(name, group.type, unitDefs, {
            remainingMovement: group.remaining,
            movementUsed: group.movementUsed,
          }) || [])
            .filter((opt) => opt?.territory && (opt.territory !== name || opt.isCarrier));
          const choice = this._preferAiAirLanding(options);
          if (!choice?.territory) break;
          const applied = applyAirLandingPlan({
            units: this.units,
            territoryByName: this.territoryByName,
            originTerritory: name,
            owner: player.id,
            plan: [{
              id: `${group.type}_ncm_${guard}`,
              type: group.type,
              quantity: 1,
              destination: choice.territory,
              movementUsed: group.movementUsed,
            }],
            unitDefs,
            gameState: this,
          });
          const moved = (applied || []).reduce((sum, item) => (
            sum + (item.stayed ? 0 : (item.quantity || 0))
          ), 0);
          if (moved <= 0) break;
          landed += moved;
          left -= moved;
        }
      }
    }
    if (landed > 0) this._notify();
    return { landed };
  }

  // === PENDING AIR LANDINGS ===

  // Add air units needing landing from a completed combat
  addPendingAirLandings(originTerritory, airUnits) {
    if (!airUnits || airUnits.length === 0) return;

    for (const unit of airUnits) {
      this.pendingAirLandings = upsertPendingAirLanding(this.pendingAirLandings, {
        originTerritory,
        id: unit.id,
        type: unit.type,
        quantity: unit.quantity || 1,
        destination: unit.destination || null,
        applied: !!unit.applied,
        parked: !!unit.parked,
      });
    }
  }

  // Record one selected landing immediately so Confirm / NCM / a reload
  // still has the destination even if the combat overlay is gone.
  recordAirLandingSelection({
    originTerritory,
    id,
    type,
    quantity = 1,
    destination,
    notify = true,
  } = {}) {
    if (!originTerritory || !type || !destination) return this.pendingAirLandings;
    this.pendingAirLandings = upsertPendingAirLanding(this.pendingAirLandings, {
      originTerritory,
      id,
      type,
      quantity,
      destination,
    });
    if (notify) this._notify();
    return this.pendingAirLandings;
  }

  clearAirLandingSelections(originTerritory = null, { notify = true } = {}) {
    this.pendingAirLandings = clearPendingLandingDestinations(
      this.pendingAirLandings,
      originTerritory,
    );
    if (notify) this._notify();
    return this.pendingAirLandings;
  }

  // Board-level apply. Combat overlay callers must also drop those aircraft
  // from combatState.attackers so _finalizeCombat cannot write them back.
  applyAirLandings(originTerritory, {
    landings = {},
    airUnitsToLand = [],
    unitDefs = {},
    notify = true,
  } = {}) {
    const player = this.currentPlayer;
    if (!player || !originTerritory) {
      return { success: false, applied: [], error: 'No origin or current player' };
    }

    const sourceUnits = airUnitsToLand.length > 0
      ? airUnitsToLand
      : (this.pendingAirLandings.find((entry) => entry.originTerritory === originTerritory)?.units || []);
    const plan = buildLandingPlan(sourceUnits, landings);
    const applied = applyAirLandingPlan({
      units: this.units,
      territoryByName: this.territoryByName,
      originTerritory,
      owner: player.id,
      plan,
      unitDefs,
      gameState: this,
    });

    this.pendingAirLandings = markPendingAirLandingsApplied(
      this.pendingAirLandings,
      originTerritory,
      applied
    );
    if (applied.length > 0) {
      this.clearAirUnitOrigins(originTerritory);
    }
    if (notify) this._notify();
    return { success: true, applied };
  }

  applyPendingAirLandings({ unitDefs = {}, notify = true } = {}) {
    const leftover = unappliedLandingPlan(this.pendingAirLandings);
    const appliedAll = [];
    for (const entry of leftover) {
      const result = this.applyAirLandings(entry.originTerritory, {
        airUnitsToLand: entry.units,
        landings: Object.fromEntries(
          (entry.units || [])
            .filter((unit) => unit.id && unit.destination)
            .map((unit) => [unit.id, unit.destination])
        ),
        unitDefs,
        notify: false,
      });
      if (result.applied?.length) appliedAll.push(...result.applied);
    }
    if (notify && appliedAll.length > 0) this._notify();
    return { success: true, applied: appliedAll };
  }

  // Check if there are pending air landings
  hasPendingAirLandings() {
    return this.pendingAirLandings.length > 0;
  }

  // Get all pending air landings
  getPendingAirLandings() {
    return this.pendingAirLandings;
  }

  // Clear pending air landings after they've been processed
  clearPendingAirLandings() {
    this.pendingAirLandings = [];
  }

  subscribe(callback) {
    this._listeners.push(callback);
    return () => {
      this._listeners = this._listeners.filter(cb => cb !== callback);
    };
  }

  pauseNotifications() {
    this._notifyPauseDepth++;
  }

  resumeNotifications({ flush = true } = {}) {
    if (this._notifyPauseDepth > 0) this._notifyPauseDepth--;
    if (this._notifyPauseDepth === 0 && flush) this._notify();
  }

  _notify() {
    this._destEpoch = (this._destEpoch || 0) + 1;
    if (this._notifyPauseDepth > 0) return;
    // Every board change persists. Remote apply sets _suppressPersist so a
    // snapshot echo cannot bump actionSeq and then refuse the next snapshot.
    if (!this._suppressPersist) {
      this.actionSeq = (Number(this.actionSeq) || 0) + 1;
      this.autoSave();
    }
    for (const cb of this._listeners) {
      cb(this);
    }
    // Note: multiplayer state push is handled by the subscription in main.js,
    // which correctly guards against pushing during remote state loads (isLoading check).
    // Do NOT push directly here — it bypasses that guard.
  }

  toJSON() {
    return omitUndefinedDeep({
      version: 13, // v13: deferred Industrial Espionage
      // Additive (no schema bump). Missing on old saves loads as classic.
      mapId: this.mapId || CLASSIC_MAP_ID,
      gameMode: this.gameMode,
      alliancesEnabled: this.alliancesEnabled,
      teamsEnabled: this.teamsEnabled,
      isMultiplayer: this.isMultiplayer,
      localMatchId: this.localMatchId || undefined,
      players: this.players, // Players now include oderId for multiplayer
      currentPlayerIndex: this.currentPlayerIndex,
      round: this.round,
      phase: this.phase,
      turnPhase: resolvePersistedTurnPhase(this.phase, this.turnPhase),
      territoryState: this.territoryState,
      units: this.units,
      playerState: this.playerState,
      pendingPurchases: this.pendingPurchases,
      combatQueue: this.combatQueue,
      // Additive (no schema bump). Sea zones whose battle already ended this
      // phase. Omitted when empty. A reload must not offer them as a retreat.
      resolvedSeaCombats: this._resolvedSeaCombats?.size
        ? [...this._resolvedSeaCombats]
        : undefined,
      // Additive (no schema bump). Human naval battles end in this set.
      // Omitted when empty. A reload must not offer them as a retreat.
      clearedSeaZones: this.clearedSeaZones?.size
        ? [...this.clearedSeaZones]
        : undefined,
      // Additive (no schema bump): pending raids and factory damage.
      // Omitted when empty so an old client and an old save stay quiet.
      raidQueue: (this.raidQueue || []).length ? this.raidQueue.slice() : undefined,
      factoryDamage: Object.keys(normalizeFactoryDamage(this.factoryDamage)).length
        ? normalizeFactoryDamage(this.factoryDamage)
        : undefined,
      gameOver: this.gameOver,
      winner: this.winner,
      winCondition: this.winCondition,
      playerTechs: this.playerTechs,
      // Additive (no schema bump). A 6 that still needs a technology.
      pendingTechPick: this.pendingTechPick && Number(this.pendingTechPick.picks) > 0
        ? {
          playerId: this.pendingTechPick.playerId,
          picks: Number(this.pendingTechPick.picks) || 0,
          rolls: Array.isArray(this.pendingTechPick.rolls) ? this.pendingTechPick.rolls.slice() : [],
          ...(this.pendingTechPick.groupId ? { groupId: this.pendingTechPick.groupId } : {}),
        }
        : undefined,
      // Additive (no schema bump). One placement per player. Omitted when
      // empty so an old save stays quiet. Lost territories are dropped first.
      radioDeception: (() => {
        this._sweepRadioDeception();
        const book = normalizeRadioBook(this.radioDeception);
        this.radioDeception = book;
        return Object.keys(book).length ? book : undefined;
      })(),
      riskCards: this.riskCards,
      cardTradeCount: this.cardTradeCount,
      // Additive (no schema bump). Shared RISK ladder. Omitted on old
      // saves; those load as the sum of cardTradeCount.
      riskTradeCount: Math.max(0, Math.floor(Number(this.riskTradeCount) || 0)),
      unitsToPlace: cloneUnitsToPlace(this.unitsToPlace),
      placementRound: this.placementRound,
      // Additive (no schema bump). The post-placement turn order, rolled once.
      playTurnOrderRolled: this.playTurnOrderRolled === true ? true : undefined,
      // Additive (no schema bump). Set only after Start with Random Tech
      // has rolled, so a reload does not roll again. Omitted when off.
      startingTechRolled: this.startingTechRolled === true ? true : undefined,
      startingTechGranted: (() => {
        const book = this.startingTechGranted && typeof this.startingTechGranted === 'object'
          ? this.startingTechGranted
          : {};
        const out = {};
        for (const [id, granted] of Object.entries(book)) {
          if (id && granted === true) out[id] = true;
        }
        return Object.keys(out).length ? out : undefined;
      })(),
      // Additive (no schema bump). Seat -> round of the research roll
      // already made. Omitted when empty so an old save can still roll.
      techRolledRound: (() => {
        const book = this.techRolledRound && typeof this.techRolledRound === 'object'
          ? this.techRolledRound
          : {};
        const out = {};
        for (const [id, round] of Object.entries(book)) {
          const n = Math.floor(Number(round) || 0);
          if (id && n > 0) out[id] = n;
        }
        return Object.keys(out).length ? out : undefined;
      })(),
      // Additive (no schema bump). Battle Sphere categories already rolled
      // this round. Omitted when empty so an old save can still roll.
      techRolledGroups: (() => {
        const book = this.techRolledGroups && typeof this.techRolledGroups === 'object'
          ? this.techRolledGroups
          : {};
        const out = {};
        for (const [id, row] of Object.entries(book)) {
          const round = Math.floor(Number(row?.round) || 0);
          const groups = Array.isArray(row?.groups)
            ? row.groups.filter((groupId) => BATTLE_SPHERE_GROUP_IDS.includes(groupId))
            : [];
          if (id && round > 0 && groups.length) out[id] = { round, groups };
        }
        return Object.keys(out).length ? out : undefined;
      })(),
      playTurnOrderLine: this.playTurnOrderLine || undefined,
      // Additive (no schema bump): mid-wave rejoin must restore the 6-unit cap.
      unitsPlacedThisRound: this.unitsPlacedThisRound || 0,
      // Additive (no schema bump): undo must survive refresh and peer hydrate.
      placementHistory: (this.placementHistory || []).map((row) => ({ ...row })),
      // v8: Save air unit origin tracking for proper landing calculation after load
      airUnitOrigins: this.airUnitOrigins,
      friendlyTerritoriesAtTurnStart: Array.from(this.friendlyTerritoriesAtTurnStart || []),
      // v9: Save factories at turn start for mobilization validation
      factoriesAtTurnStart: Array.from(this.factoriesAtTurnStart || []),
      // v11: Turn events for turn summary modal (multiplayer)
      turnEvents: this.turnEvents,
      turnPingWindowStart: this.turnPingWindowStart && Object.keys(this.turnPingWindowStart).length
        ? { ...this.turnPingWindowStart }
        : undefined,
      // v12: whole-match log, income guard, and the open combat round.
      matchLog: (this.matchLog || []).map((section) => ({
        ...section,
        lines: Array.isArray(section?.lines) ? section.lines.slice() : [],
      })),
      // Additive (no schema bump). Compact right-pane lines for every phase.
      // Omitted when empty so an old save stays unchanged.
      phaseLog: (this.phaseLog || []).length
        ? trimPhaseLogRows(this.phaseLog)
        : undefined,
      lastIncomeRound: { ...(this.lastIncomeRound || {}) },
      pendingEspionage: (this.pendingEspionage || []).length
        ? this.pendingEspionage.map((row) => ({
          actorId: String(row.actorId || ''),
          actorName: String(row.actorName || ''),
          targetId: String(row.targetId || ''),
          queuedRound: Math.max(1, Number(row.queuedRound) || 1),
        }))
        : undefined,
      espionageHits: (() => {
        const book = this.espionageHits && typeof this.espionageHits === 'object' ? this.espionageHits : {};
        const out = {};
        for (const [id, hit] of Object.entries(book)) {
          if (!id || !hit) continue;
          out[id] = {
            round: Math.max(1, Number(hit.round) || 1),
            lost: Math.max(0, Math.floor(Number(hit.lost) || 0)),
            actorId: String(hit.actorId || ''),
            actorName: String(hit.actorName || ''),
          };
        }
        return Object.keys(out).length ? out : undefined;
      })(),
      incomeHoldingsSnapshot: this.incomeHoldingsSnapshot || null,
      activeCombatSession: this.activeCombatSession
        ? { ...this.activeCombatSession }
        : null,
      // Additive (no schema bump): last ~40 AA/combat dice + force snapshots.
      combatTelemetry: (this.combatTelemetry || []).map((entry) => ({ ...entry })),
      // Additive config (no schema bump): AI-when-unattended policy (Bug 2).
      // Default false = AI pauses when no human is present. Old clients ignore
      // the extra field; a missing field loads as false. See aiPolicy.js.
      aiRunsWhenUnattended: this.aiRunsWhenUnattended ?? false,
      // Additive (no schema bump): host game options. Missing on old saves
      // loads as today's rules. See gameOptions.js.
      gameOptions: normalizeGameOptions(this.gameOptions),
      // Additive (no schema bump): present only while a draft is in progress.
      // Old saves omit it. minClientVersion tells an older build to refuse.
      draft: this.phase === GAME_PHASES.TERRITORY_DRAFT
        ? normalizeDraftState(this.draft)
        : undefined,
      minClientVersion: this.phase === GAME_PHASES.TERRITORY_DRAFT
        ? DRAFT_MIN_CLIENT
        : undefined,
      // Additive (no schema bump): per-row Undo for the current turn.
      // Old saves omit the fields and load as [] / 0. nextTurn still clears
      // both. Undo refuses a row whose player is not the current seat.
      moveHistory: cloneMoveHistory(this.moveHistory),
      undoLockMoveCount: Number(this.undoLockMoveCount) || 0,
      // Additive (no schema bump). Flyover AA queued in the open move
      // phase. Every peer resolves the same shots. Cleared at phase end.
      // Omitted when empty so an old save stays unchanged.
      pendingFlyoverAa: (this.pendingFlyoverAa || []).length
        ? this.pendingFlyoverAa.map((shot) => ({
          moveId: shot.moveId,
          owner: shot.owner,
          territory: shot.territory,
          gunOwner: shot.gunOwner || null,
          aircraft: (shot.aircraft || []).map((row) => ({
            type: row.type,
            quantity: Math.max(0, Math.floor(Number(row.quantity) || 0)),
          })).filter((row) => row.type && row.quantity > 0),
          ...(shot.rolled === true ? {
            rolled: true,
            hits: Math.max(0, Math.floor(Number(shot.hits) || 0)),
            rolls: (shot.rolls || []).map((row) => ({
              roll: Math.max(1, Math.min(6, Math.floor(Number(row?.roll) || 1))),
              hit: !!row?.hit,
            })),
          } : {}),
        }))
        : undefined,
      // Monotonic board revision. A cloud snapshot with a lower seq must not
      // clobber in-progress moves (9.21.26.04).
      actionSeq: Number(this.actionSeq) || 0,
      uiGesture: this.uiGesture || null,
      // Additive: post-combat air landing plan. Must survive a mid-landing
      // reload so Confirm / NCM can still move the aircraft.
      pendingAirLandings: (this.pendingAirLandings || []).map((entry) => ({
        originTerritory: entry.originTerritory,
        units: (entry.units || []).map((unit) => ({ ...unit })),
      })),
    });
  }

  loadFromJSON(data) {
    const map = loadMapDecision(data?.mapId);
    if (!map.ok) {
      const err = new Error(map.message || UNKNOWN_MAP_MESSAGE);
      err.code = map.code || 'unknown_map';
      err.mapId = map.raw;
      throw err;
    }
    const refusal = draftOpenRefusal(data, GAME_VERSION);
    if (refusal) {
      const err = new Error('This game is in a territory draft. Update Tactical Risk to open it.');
      err.code = refusal.reason;
      err.minClientVersion = refusal.minClientVersion;
      throw err;
    }
    if (data.version < 3) throw new Error('Incompatible save version');
    this._suppressPersist = true;
    try {
      this._loadFromJSONBody(data);
      try { this.onPurchasesChanged?.(); } catch { /* the log must not block a load */ }
    } finally {
      this._suppressPersist = false;
    }
  }

  _loadFromJSONBody(data) {
    this._destEpoch = (this._destEpoch || 0) + 1;
    this._destCache = null;
    const prevPlayerId = this.currentPlayer?.id;
    const prevRound = this.round;
    const prevTurnPhase = this.turnPhase;
    const prevPlacedThisRound = this.unitsPlacedThisRound || 0;
    const prevPlacementRound = this.placementRound || 0;
    const prevActionSeq = Number(this.actionSeq) || 0;
    this.mapId = resolveMapId(data.mapId).mapId;
    this._adoptRegisteredBoard(this.mapId);
    this.gameMode = data.gameMode;
    this.alliancesEnabled = data.alliancesEnabled ?? (data.gameMode === 'classic');
    this.teamsEnabled = data.teamsEnabled ?? false;
    // v10: Multiplayer flag (don't overwrite if already set - syncManager sets it before load)
    if (data.isMultiplayer !== undefined && !this.isMultiplayer) {
      this.isMultiplayer = data.isMultiplayer;
    }
    this.players = Array.isArray(data.players)
      ? data.players.map((player) => {
        if (!player?.isAI) return player;
        return {
          ...player,
          aiSpecialization: normalizeAiSpecialization(player.aiSpecialization, data.gameOptions),
        };
      })
      : data.players;
    this.currentPlayerIndex = data.currentPlayerIndex;
    this.round = data.round;
    this.phase = data.phase;
    this.turnPhase = resolvePersistedTurnPhase(this.phase, data.turnPhase);
    // Load AND apply (syncManager uses this method) share one rule:
    // setup phases ignore turnPhase. Do not rewrite leftover `purchase`
    // into `develop_tech` — that "heal" created/preserved the V2.73
    // dump (unit_placement + develop_tech) and then treated it as valid.
    // Playing UI / techUI / AI playing paths require phase === PLAYING.
    this._normalizeAfterLoad();
    this.territoryState = data.territoryState;
    this.units = data.units;
    this._ensureBoardTerritorySlots();
    this._scrubDeadUnits();
    this._seaOnLandRepairs = repairSeaUnitsOnLand(this, this._unitDefs || this.unitDefs || {});
    this.ensureSplitCargoHulls();
    this.playerState = data.playerState;
    this.pendingPurchases = data.pendingPurchases || [];
    this.combatQueue = data.combatQueue || [];
    this._resolvedSeaCombats = new Set(
      Array.isArray(data.resolvedSeaCombats) ? data.resolvedSeaCombats.filter((name) => name) : [],
    );
    this.clearedSeaZones = new Set(
      Array.isArray(data.clearedSeaZones) ? data.clearedSeaZones.filter((name) => name) : [],
    );
    this.raidQueue = Array.isArray(data.raidQueue) ? data.raidQueue.slice() : [];
    this.factoryDamage = normalizeFactoryDamage(data.factoryDamage);
    this.gameOver = data.gameOver || false;
    this.winner = data.winner || null;
    this.winCondition = data.winCondition || null;
    this.playerTechs = stripRetiredTechIds(data.playerTechs || {});
    this.localMatchId = data.localMatchId || this.localMatchId || newLocalMatchId();
    this._lockReloadedAirFlights();
    const pendingPick = data.pendingTechPick;
    this.pendingTechPick = pendingPick && pendingPick.playerId && Number(pendingPick.picks) > 0
      ? {
        playerId: pendingPick.playerId,
        picks: Number(pendingPick.picks) || 0,
        rolls: Array.isArray(pendingPick.rolls) ? pendingPick.rolls.slice() : [],
        ...(typeof pendingPick.groupId === 'string' && pendingPick.groupId
          ? { groupId: pendingPick.groupId }
          : {}),
      }
      : null;
    this.playTurnOrderRolled = data.playTurnOrderRolled === true;
    this.startingTechRolled = data.startingTechRolled === true;
    this.startingTechGranted = {};
    if (data.startingTechGranted && typeof data.startingTechGranted === 'object') {
      for (const [id, granted] of Object.entries(data.startingTechGranted)) {
        if (id && granted === true) this.startingTechGranted[id] = true;
      }
    }
    this.techRolledRound = {};
    if (data.techRolledRound && typeof data.techRolledRound === 'object') {
      for (const [id, round] of Object.entries(data.techRolledRound)) {
        const n = Math.floor(Number(round) || 0);
        if (id && n > 0) this.techRolledRound[id] = n;
      }
    }
    this._techRolledRound = { ...this.techRolledRound };
    this.techRolledGroups = {};
    if (data.techRolledGroups && typeof data.techRolledGroups === 'object') {
      for (const [id, row] of Object.entries(data.techRolledGroups)) {
        const round = Math.floor(Number(row?.round) || 0);
        const groups = Array.isArray(row?.groups)
          ? row.groups.filter((groupId) => BATTLE_SPHERE_GROUP_IDS.includes(groupId))
          : [];
        if (id && round > 0 && groups.length) this.techRolledGroups[id] = { round, groups };
      }
    }
    this._techBoughtThisTurn = {};
    this.playTurnOrderLine = typeof data.playTurnOrderLine === 'string' ? data.playTurnOrderLine : '';
    this.radioDeception = normalizeRadioBook(data.radioDeception);
    this._sweepRadioDeception();
    this.riskCards = data.riskCards || {};
    this.cardTradeCount = data.cardTradeCount || {};
    this.riskTradeCount = resolveRiskTradeCount(data);
    this._riskLadderExplicit = true;
    this.unitsToPlace = cloneUnitsToPlace(data.unitsToPlace || {});
    this.placementRound = data.placementRound || 0;
    // Same seat + stale remote 0/missing must not wipe a local 1/6 (B28).
    const nextPlayerId = this.players?.[this.currentPlayerIndex]?.id;
    const remoteActionSeq = Number(data.actionSeq) || 0;
    this.unitsPlacedThisRound = resolveDeployedThisRoundAfterLoad({
      prevPlayerId,
      nextPlayerId,
      remotePlacedThisRound: data.unitsPlacedThisRound,
      localPlacedThisRound: prevPlacedThisRound,
      prevPlacementRound,
      nextPlacementRound: this.placementRound,
      localPlacedOwnerId: this.unitsPlacedThisRoundOwnerId,
      remoteActionSeq,
      localActionSeq: prevActionSeq,
    });
    if (remoteActionSeq >= prevActionSeq) {
      this.placementHistory = Array.isArray(data.placementHistory)
        ? data.placementHistory.map((row) => ({ ...row }))
        : [];
    }
    this.unitsPlacedThisRoundOwnerId = this.unitsPlacedThisRound > 0
      ? (this.unitsPlacedThisRoundOwnerId && this.unitsPlacedThisRoundOwnerId === nextPlayerId
        ? this.unitsPlacedThisRoundOwnerId
        : nextPlayerId || null)
      : null;
    // Clamp before the placement restore so a synced zero army cannot
    // restock from the previous options.
    this.gameOptions = clampStartingUnitOptions(data.gameOptions, {
      teamsEnabled: this.teamsEnabled,
    });
    this._syncContinentIpcBonuses();
    for (const playerId of Object.keys(this.playerTechs || {})) {
      this._ensurePlayerTechs(playerId);
    }
    if (data.gameOptions && data.gameOptions.teams !== undefined) {
      this.teamsEnabled = this.gameOptions.teams;
    }
    this.ensureInitialDeployPools();
    this._restoreEmptyOpeningTrays();

    // v8: Restore air unit tracking for proper landing calculation
    this.airUnitOrigins = data.airUnitOrigins || {};
    if (data.friendlyTerritoriesAtTurnStart) {
      this.friendlyTerritoriesAtTurnStart = new Set(data.friendlyTerritoriesAtTurnStart);
    } else {
      // Older saves (v7 and below): Re-initialize friendly territories
      // This is approximate but better than empty - includes all currently owned territories
      this._initFriendlyTerritoriesAtTurnStart();
    }

    // v9: Restore factories at turn start for mobilization validation
    if (data.factoriesAtTurnStart) {
      this.factoriesAtTurnStart = new Set(data.factoriesAtTurnStart);
    } else {
      // Older saves (v8 and below): Initialize from current factories
      // This allows placing on any currently owned factory (less restrictive, but better than broken)
      this.factoriesAtTurnStart = new Set(this._getFactoryTerritories(this.currentPlayer?.id));
    }

    // v11: Restore turn events for turn summary modal
    this.turnEvents = data.turnEvents || [];
    this.turnPingWindowStart = data.turnPingWindowStart && typeof data.turnPingWindowStart === 'object'
      ? { ...data.turnPingWindowStart }
      : (this.turnPingWindowStart || {});
    this.matchLog = Array.isArray(data.matchLog)
      ? data.matchLog.map((section) => ({
        ...section,
        lines: Array.isArray(section?.lines) ? section.lines.slice() : [],
      }))
      : [];
    if (!this.matchLog.length && this.turnEvents.length) this._rebuildMatchLog();
    // Union: a snapshot that omits phaseLog (old client / old save) must not
    // wipe lines this seat already holds. Incoming rows fill other seats.
    this.phaseLog = mergePhaseLogRows(this.phaseLog, data.phaseLog);
    this._phaseLogSeq = Math.max(
      Number(this._phaseLogSeq) || 0,
      ...(this.phaseLog || []).map((row) => {
        const match = /^pl(\d+)$/.exec(String(row?.id || ''));
        return match ? Number(match[1]) : 0;
      }),
      0,
    );
    if (data.lastIncomeRound && typeof data.lastIncomeRound === 'object' && !Array.isArray(data.lastIncomeRound)) {
      this.lastIncomeRound = { ...data.lastIncomeRound };
    } else if (this.phase === GAME_PHASES.PLAYING && this.players?.[this.currentPlayerIndex]?.id) {
      // An in-progress game from before turn-start income must not be paid
      // again for the turn it is already in.
      const id = this.players[this.currentPlayerIndex].id;
      this.lastIncomeRound = { [id]: Number(this.round) || 1 };
    } else {
      this.lastIncomeRound = {};
    }
    this.pendingEspionage = Array.isArray(data.pendingEspionage)
      ? data.pendingEspionage
        .filter((row) => row && row.actorId && row.targetId)
        .map((row) => ({
          actorId: String(row.actorId),
          actorName: String(row.actorName || ''),
          targetId: String(row.targetId),
          queuedRound: Math.max(1, Number(row.queuedRound) || 1),
        }))
      : [];
    this.espionageHits = {};
    if (data.espionageHits && typeof data.espionageHits === 'object' && !Array.isArray(data.espionageHits)) {
      for (const [id, hit] of Object.entries(data.espionageHits)) {
        if (!id || !hit) continue;
        this.espionageHits[id] = {
          round: Math.max(1, Number(hit.round) || 1),
          lost: Math.max(0, Math.floor(Number(hit.lost) || 0)),
          actorId: String(hit.actorId || ''),
          actorName: String(hit.actorName || ''),
        };
      }
    }
    this.incomeHoldingsSnapshot = data.incomeHoldingsSnapshot && typeof data.incomeHoldingsSnapshot === 'object'
      ? data.incomeHoldingsSnapshot
      : null;
    // Local resume: if this seat's turn already started and a queued roll
    // is still waiting, resolve it once. Online seats wait for the host.
    if (!this.isMultiplayer && this.phase === GAME_PHASES.PLAYING && this.currentPlayer) {
      this._resolvePendingEspionageFor(this.currentPlayer);
    }
    this.activeCombatSession = data.activeCombatSession && typeof data.activeCombatSession === 'object'
      ? { ...data.activeCombatSession }
      : null;
    this.combatTelemetry = Array.isArray(data.combatTelemetry)
      ? data.combatTelemetry.map((entry) => ({ ...entry }))
      : [];

    // AI-when-unattended policy (Bug 2). Default false: pause AI when no human
    // is present. Older docs without the field load as the safe default.
    this.aiRunsWhenUnattended = data.aiRunsWhenUnattended ?? false;
    this.draft = normalizeDraftState(data.draft);
    if (this.phase === GAME_PHASES.TERRITORY_DRAFT) {
      if (!this._draftStateUsable()) this._rebuildDraftFromBoard();
      else this._syncDraftSeat();
    }

    // Reset per-turn state on load (fresh state for the turn)
    this.rocketsUsedThisTurn = {};
    // Restore named landings. Wiping this on every snapshot was the
    // multiplayer path that discarded Eastern US after combat (Robert 19 Sep).
    this.pendingAirLandings = (data.pendingAirLandings || []).map((entry) => ({
      originTerritory: entry.originTerritory,
      units: (entry.units || []).map((unit) => ({ ...unit })),
    }));
    this.actionSeq = Number(data.actionSeq) || 0;
    this.uiGesture = data.uiGesture || null;
    const seatChanged = prevPlayerId != null && (
      this.currentPlayer?.id !== prevPlayerId || this.round !== prevRound
    );
    if (seatChanged || (this.uiGesture && (
      this.uiGesture.playerId !== this.currentPlayer?.id
      || this.uiGesture.turnPhase !== this.turnPhase
    ))) {
      this.uiGesture = null;
    }
    this._movementEpoch = `${this.round}:${this.currentPlayer?.id || ''}:${this.turnPhase}`;
    this._movementEpochChanged = prevPlayerId != null && (
      this._movementEpoch !== `${prevRound}:${prevPlayerId}:${prevTurnPhase}`
    );
    if (this._movementEpochChanged) this._moveRefusalKeys = new Set();
    this.uiGestureActive = !!(
      this.uiGesture?.active
      || (this.uiGesture?.selectedUnits && Object.values(this.uiGesture.selectedUnits).some((n) => Number(n) > 0))
      || this.uiGesture?.landing
    );
    // Start-of-turn phases have no legal "already moved" air. A stuck moved
    // flag from the previous turn made Attack a no-op (9.21.26.03).
    if (this.turnPhase === TURN_PHASES.DEVELOP_TECH || this.turnPhase === TURN_PHASES.PURCHASE) {
      this._clearMovedFlags();
    }
    this.amphibiousTerritories = new Set();
    this.amphibiousAssaultDetails = {};
    // Optional fields. A save from before this build has neither.
    this.moveHistory = cloneMoveHistory(data.moveHistory);
    this.pendingFlyoverAa = Array.isArray(data.pendingFlyoverAa)
      ? data.pendingFlyoverAa.map((shot) => ({
        moveId: shot?.moveId || '',
        owner: shot?.owner || null,
        territory: shot?.territory || '',
        gunOwner: shot?.gunOwner || null,
        aircraft: Array.isArray(shot?.aircraft)
          ? shot.aircraft.map((row) => ({
            type: row?.type,
            quantity: Math.max(0, Math.floor(Number(row?.quantity) || 0)),
          })).filter((row) => row.type && row.quantity > 0)
          : [],
        ...(shot?.rolled === true ? {
          rolled: true,
          hits: Math.max(0, Math.floor(Number(shot.hits) || 0)),
          rolls: Array.isArray(shot.rolls)
            ? shot.rolls.map((row) => ({
              roll: Math.max(1, Math.min(6, Math.floor(Number(row?.roll) || 1))),
              hit: !!row?.hit,
            }))
            : [],
        } : {}),
      })).filter((shot) => shot.moveId && shot.territory && shot.aircraft.length)
      : [];
    this._flyoverPlan = null;
    this.undoLockMoveCount = Number.isFinite(Number(data.undoLockMoveCount))
      ? Number(data.undoLockMoveCount)
      : 0;
    this.conqueredThisTurn = {};
    this.capturedThisTurn = new Set(data.capturedThisTurn || []);
    this._ledgerReady = false;
    syncLedgerIdSeq(this.units);
    this._resetLedgerBaseline();

    if (this.phase === GAME_PHASES.PLAYING && this.turnPhase === TURN_PHASES.COMBAT) {
      healConductCombatState(this, { unitDefs: this._unitDefs || this.unitDefs || {} });
    }
    this.skipDevelopTechIfOff();

    this._notify();
  }

  // After load/apply: a wedged setup doc must present as setup, not
  // Research. turnPhase is unused storage until phase === PLAYING.
  _normalizeAfterLoad() {
    if (this.phase !== GAME_PHASES.PLAYING) {
      this.turnPhase = SETUP_TURN_PHASE;
    }
  }

  noteNoTechnologyLog() {
    const player = this.currentPlayer;
    if (!player || this.gameOptions?.techAcquisition !== 'none') return;
    const round = Math.max(1, Number(this.round) || 1);
    const message = 'Technology is not available this game.';
    if (!this.turnEvents) this.turnEvents = [];
    const already = this.turnEvents.some((ev) => (
      ev?.type === 'tech'
      && ev.message === message
      && Number(ev.round) === round
      && String(ev.playerId || '') === String(player.id || '')
    ));
    if (already) return;
    this.turnEvents.push({
      type: 'tech',
      playerId: player.id,
      round,
      turnOwnerId: player.id,
      timestamp: Date.now(),
      message,
    });
    this.appendPhaseLog({
      type: 'tech',
      round,
      player,
      data: { message, phase: 'Develop Tech' },
    });
  }

  skipDevelopTechIfOff() {
    if (this.phase !== GAME_PHASES.PLAYING) return false;
    if (this.gameOptions?.techAcquisition !== 'none') return false;
    this.noteNoTechnologyLog();
    if (this.turnPhase !== TURN_PHASES.DEVELOP_TECH) return true;
    this.turnPhase = TURN_PHASES.PURCHASE;
    grantPurchaseGarrison(this, this.currentPlayer?.id);
    this.notePurchasePhaseLog();
    this.notePhaseLogPhaseChange();
    this._maybeGrantStartingTech();
    return true;
  }

  saveToFile() {
    const data = JSON.stringify(this.toJSON(), null, 2);
    const blob = new Blob([data], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `tactical-risk-save.json`;
    a.click();
    URL.revokeObjectURL(url);
  }

  loadFromFile() {
    return new Promise((resolve, reject) => {
      const input = document.createElement('input');
      input.type = 'file';
      input.accept = '.json';
      input.onchange = (e) => {
        const file = e.target.files[0];
        if (!file) return reject(new Error('No file'));
        const reader = new FileReader();
        reader.onload = (ev) => {
          try {
            this.loadFromJSON(JSON.parse(ev.target.result));
            this._acceptOlderAutosave = true;
            resolve();
          } catch (err) {
            reject(err);
          }
        };
        reader.readAsText(file);
      };
      input.click();
    });
  }

  setActiveCombatSession(session) {
    if (!session) {
      this.activeCombatSession = null;
    } else {
      const copy = {
        territory: session.territory || null,
        combatRound: Number(session.combatRound) || 1,
        phase: session.phase || 'ready',
        pendingAttackerCasualties: Number(session.pendingAttackerCasualties) || 0,
        pendingDefenderCasualties: Number(session.pendingDefenderCasualties) || 0,
        aaFired: !!session.aaFired,
        bombardmentFired: !!session.bombardmentFired,
        submarineFirstStrikeFired: !!session.submarineFirstStrikeFired,
        attackerSubmergedSubs: Number(session.attackerSubmergedSubs) || 0,
        defenderSubmergedSubs: Number(session.defenderSubmergedSubs) || 0,
        attackerSubHits: Number(session.attackerSubHits) || 0,
        defenderSubHits: Number(session.defenderSubHits) || 0,
        attackerAirHits: Number(session.attackerAirHits) || 0,
        defenderAirHits: Number(session.defenderAirHits) || 0,
        attackerHasDestroyer: !!session.attackerHasDestroyer,
        defenderHasDestroyer: !!session.defenderHasDestroyer,
      };
      if (session.selectedAttackerCasualties) {
        copy.selectedAttackerCasualties = { ...session.selectedAttackerCasualties };
      }
      if (session.selectedDefenderCasualties) {
        copy.selectedDefenderCasualties = { ...session.selectedDefenderCasualties };
      }
      if (session.lastRolls && typeof session.lastRolls === 'object') {
        copy.lastRolls = {
          attackRolls: Array.isArray(session.lastRolls.attackRolls) ? session.lastRolls.attackRolls.map((row) => ({ ...row })) : [],
          defenseRolls: Array.isArray(session.lastRolls.defenseRolls) ? session.lastRolls.defenseRolls.map((row) => ({ ...row })) : [],
          attackHits: Number(session.lastRolls.attackHits) || 0,
          defenseHits: Number(session.lastRolls.defenseHits) || 0,
          attackerSubHits: Number(session.lastRolls.attackerSubHits) || 0,
          defenderSubHits: Number(session.lastRolls.defenderSubHits) || 0,
          attackerAirHits: Number(session.lastRolls.attackerAirHits) || 0,
          defenderAirHits: Number(session.lastRolls.defenderAirHits) || 0,
        };
      }
      this.activeCombatSession = copy;
    }
    // Combat rounds have to reach the cloud before the dice are shown.
    // Notify so the online push runs; local autosave still happens there.
    if (!this._suppressPersist) this._notify();
  }

  // Auto-save to localStorage for pass-and-play
  autoSave() {
    // Online games persist in Firestore — never write them to the local
    // autosave slot, or they'd overwrite a hotseat save AND show up in
    // "My Games" as a broken 'local' game with no sync manager
    if (this.isMultiplayer) return false;
    try {
      const next = this.toJSON();
      if (isFinishedLocalSave(next)) {
        GameState.clearAutoSave();
        return false;
      }
      let previous = null;
      try {
        const raw = localStorage.getItem('tacticalRisk_autoSave');
        previous = raw ? JSON.parse(raw) : null;
      } catch {
        previous = null;
      }
      if (!this._acceptOlderAutosave && !shouldAcceptDesktopAutosave(previous, next)) {
        return false;
      }
      this._acceptOlderAutosave = false;
      const data = JSON.stringify(next);
      try {
        localStorage.setItem('tacticalRisk_autoSave', data);
        localStorage.setItem('tacticalRisk_autoSave_time', new Date().toISOString());
      } catch (err) {
        if (!isQuotaError(err)) throw err;
        console.warn('Auto-save needs room. Dropping the action log and retrying.', err);
        const wrote = freeActionLogSpaceForAutosave(localStorage, {
          currentMatchId: next.localMatchId,
          write: () => {
            localStorage.setItem('tacticalRisk_autoSave', data);
            localStorage.setItem('tacticalRisk_autoSave_time', new Date().toISOString());
            return true;
          },
        });
        if (!wrote) throw err;
      }
      const prevId = String(previous?.localMatchId || '');
      const nextId = String(next.localMatchId || '');
      if (prevId && nextId && prevId !== nextId) forgetActionLog(localStorage, prevId);
      return true;
    } catch (err) {
      console.warn('Auto-save failed:', err);
      return false;
    }
  }

  // Load from auto-save
  static loadAutoSave() {
    try {
      const data = localStorage.getItem('tacticalRisk_autoSave');
      if (!data) return null;
      return JSON.parse(data);
    } catch (err) {
      console.warn('Load auto-save failed:', err);
      return null;
    }
  }

  // Check if auto-save exists
  static hasAutoSave() {
    return localStorage.getItem('tacticalRisk_autoSave') !== null;
  }

  // Get auto-save timestamp
  static getAutoSaveTime() {
    return localStorage.getItem('tacticalRisk_autoSave_time');
  }

  // Clear auto-save
  static clearAutoSave() {
    localStorage.removeItem('tacticalRisk_autoSave');
    localStorage.removeItem('tacticalRisk_autoSave_time');
  }
}

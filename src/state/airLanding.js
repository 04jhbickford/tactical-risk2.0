import { carrierCapacity, individualizeCarrier, seaZoneCarrierCapacity } from './carrierPlacement.js';

// Filled by ncmAirCheck after both modules load. Avoids an import cycle.
let purchasedCarrierLanding = () => false;
export function registerPurchasedCarrierLanding(fn) {
  purchasedCarrierLanding = typeof fn === 'function' ? fn : () => false;
}

// Post-combat air landing plan + board apply.
// Selections must live on GameState (not only the combat overlay) so a
// Confirm, a phase advance, or a multiplayer reload still lands the aircraft.

export function landingKeyFor(unit, index = 0) {
  if (!unit) return `unit_${index}`;
  return unit.id || `${unit.type}_${index}`;
}

export function resolveLandingDestination(unit, index = 0, selectedLandings = {}) {
  if (!unit || !selectedLandings) return unit?.destination || null;
  // Unique keys first. Never let a type-wide key steal a second fighter
  // (9.20.26.05 — one landing must not force every same-type aircraft).
  const uniqueKeys = [
    unit.id,
    `${unit.type}_${index}`,
    landingKeyFor(unit, index),
  ].filter(Boolean);
  for (const key of uniqueKeys) {
    const dest = selectedLandings[key];
    if (dest) return dest;
  }
  if (!unit.id && selectedLandings[unit.type]) return selectedLandings[unit.type];
  return unit.destination || null;
}

// Overlay / pending dests merge by unique id / type_index only.
// Type-wide keys are not written — they assigned every fighter together.
export function mergeLandingSelections(selectedLandings = {}, pendingUnits = []) {
  const merged = { ...(selectedLandings || {}) };
  for (const unit of pendingUnits || []) {
    if (!unit?.destination) continue;
    if (unit.id && !merged[unit.id]) merged[unit.id] = unit.destination;
    const typed = unit.id || landingKeyFor(unit, 0);
    if (typed && !merged[typed]) merged[typed] = unit.destination;
  }
  return merged;
}

export function clearPendingLandingDestinations(pending = [], originTerritory = null) {
  const list = Array.isArray(pending) ? pending.map((entry) => ({
    originTerritory: entry.originTerritory,
    units: (entry.units || []).map((unit) => ({ ...unit })),
  })) : [];
  for (const entry of list) {
    if (originTerritory && entry.originTerritory !== originTerritory) continue;
    for (const unit of entry.units || []) {
      unit.destination = null;
      unit.applied = false;
    }
  }
  return list;
}

// Aircraft with no landing options crash — they do not block Done.
// A named dest on id / type_index / type / unit.destination counts.
export function remainingAirLandingsToAssign(airUnitsToLand = [], selectedLandings = {}) {
  let remaining = 0;
  for (let index = 0; index < (airUnitsToLand || []).length; index++) {
    const unit = airUnitsToLand[index];
    if (!unit) continue;
    if (Array.isArray(unit.landingOptions) && unit.landingOptions.length === 0) continue;
    if (resolveLandingDestination(unit, index, selectedLandings)) continue;
    remaining++;
  }
  return remaining;
}

export function buildLandingPlan(airUnitsToLand = [], selectedLandings = {}) {
  const plan = [];
  airUnitsToLand.forEach((unit, index) => {
    if (!unit?.type) return;
    const destination = resolveLandingDestination(unit, index, selectedLandings);
    if (!destination) return;
    plan.push({
      id: landingKeyFor(unit, index),
      type: unit.type,
      quantity: unit.quantity || 1,
      destination,
      ...(unit.parked ? { parked: true } : {}),
    });
  });
  return plan;
}

export function upsertPendingAirLanding(pending, {
  originTerritory,
  id,
  type,
  quantity = 1,
  destination = null,
  applied = false,
  parked = false,
} = {}) {
  const list = Array.isArray(pending) ? pending.map((entry) => ({
    originTerritory: entry.originTerritory,
    units: [...(entry.units || [])],
  })) : [];
  if (!originTerritory || !type) return list;

  let group = list.find((entry) => entry.originTerritory === originTerritory);
  if (!group) {
    group = { originTerritory, units: [] };
    list.push(group);
  }

  const key = id || landingKeyFor({ type }, group.units.length);
  const existing = group.units.find((unit) => (unit.id || landingKeyFor(unit, 0)) === key);
  if (existing) {
    if (destination) existing.destination = destination;
    if (quantity) existing.quantity = quantity;
    if (applied) existing.applied = true;
    if (parked) existing.parked = true;
  } else {
    group.units.push({
      id: key,
      type,
      quantity,
      destination,
      applied: !!applied,
      ...(parked ? { parked: true } : {}),
    });
  }
  return list;
}

export function markPendingAirLandingsApplied(pending, originTerritory, appliedPlan = []) {
  const list = Array.isArray(pending) ? pending : [];
  const group = list.find((entry) => entry.originTerritory === originTerritory);
  if (!group) return list;
  const destById = new Map(appliedPlan.map((item) => [item.id, item.destination]));
  const destByType = new Map();
  for (const item of appliedPlan) {
    destByType.set(item.type, item.destination);
  }
  for (const unit of group.units) {
    const key = unit.id || landingKeyFor(unit, 0);
    if (destById.has(key) || destByType.has(unit.type)) {
      unit.applied = true;
      unit.destination = destById.get(key) || destByType.get(unit.type) || unit.destination;
    }
  }
  return list;
}

export function unappliedLandingPlan(pending = []) {
  const planByOrigin = [];
  for (const entry of pending) {
    const units = (entry.units || []).filter((unit) => unit.destination && !unit.applied);
    if (units.length > 0) {
      planByOrigin.push({
        originTerritory: entry.originTerritory,
        units,
      });
    }
  }
  return planByOrigin;
}

export function takeAirUnitsFromTerritory(territoryUnits, { type, owner, quantity, movementUsed = null }) {
  if (!Array.isArray(territoryUnits) || !type || quantity <= 0) return 0;
  let remaining = quantity;
  const wantSpent = movementUsed == null ? null : Math.max(0, Number(movementUsed) || 0);

  const takeFrom = (movedOnly) => {
    for (const unit of territoryUnits) {
      if (remaining <= 0) break;
      if (unit.type !== type || unit.owner !== owner) continue;
      if (movedOnly && !unit.moved) continue;
      if (!movedOnly && unit.moved) continue;
      if (wantSpent != null && airStackSpent(unit, 0) !== wantSpent) continue;
      const avail = unit.quantity || 1;
      const take = Math.min(avail, remaining);
      unit.quantity = avail - take;
      remaining -= take;
    }
  };

  takeFrom(true);
  takeFrom(false);

  for (let i = territoryUnits.length - 1; i >= 0; i--) {
    const unit = territoryUnits[i];
    if (unit.type === type && unit.owner === owner && (unit.quantity || 0) <= 0) {
      territoryUnits.splice(i, 1);
    }
  }

  return quantity - remaining;
}

function peelCarrierHull(destUnits, carrier) {
  if (!carrier || carrier.id || (carrier.quantity || 1) <= 1) return carrier;
  carrier.quantity -= 1;
  const hull = {
    type: 'carrier',
    quantity: 1,
    owner: carrier.owner,
    aircraft: [],
    cargo: [],
    moved: !!carrier.moved,
    movementUsed: carrier.movementUsed || 0,
  };
  destUnits.push(hull);
  if (carrier.quantity <= 0) {
    const idx = destUnits.indexOf(carrier);
    if (idx >= 0) destUnits.splice(idx, 1);
  }
  return hull;
}

export function addMovedAirToTerritory(unitsByTerr, {
  destination,
  type,
  owner,
  quantity,
  destIsWater = false,
  unitDefs = {},
  gameState = null,
} = {}) {
  if (!destination || !type || quantity <= 0) return 0;
  const destUnits = unitsByTerr[destination] || [];

  if (destIsWater) {
    const carrierDef = unitDefs.carrier || { aircraftCapacity: 2, canCarry: ['fighter', 'tacticalBomber'] };
    if (!carrierDef.canCarry || carrierDef.canCarry.includes(type)) {
      let remaining = quantity;
      const perHullOf = (hull) => carrierCapacity(unitDefs, gameState, hull?.owner);
      const carriers = destUnits.filter((unit) => {
        if (unit.type !== 'carrier') return false;
        if (unit.owner === owner) return true;
        if (!gameState?.areAllies) return false;
        return gameState.areAllies(owner, unit.owner) || gameState.areAllies(unit.owner, owner);
      });
      for (const carrier of carriers) {
        if (remaining <= 0) break;
        let hull = carrier;
        if (!hull.id && (hull.quantity || 1) > 1) hull = peelCarrierHull(destUnits, hull);
        individualizeCarrier(gameState, hull);
        hull.aircraft = hull.aircraft || [];
        const capacity = Math.max(0, perHullOf(hull) - hull.aircraft.length);
        const toAdd = Math.min(remaining, capacity);
        for (let i = 0; i < toAdd; i++) {
          hull.aircraft.push({ type, owner, moved: true });
        }
        remaining -= toAdd;
      }
      unitsByTerr[destination] = destUnits;
      return quantity - remaining;
    }
    return 0;
  }

  const existing = destUnits.find((unit) => unit.type === type && unit.owner === owner && unit.moved);
  if (existing) {
    existing.quantity = (existing.quantity || 1) + quantity;
  } else {
    destUnits.push({
      type,
      quantity,
      owner,
      moved: true,
    });
  }
  unitsByTerr[destination] = destUnits;
  return quantity;
}

export function applyAirLandingPlan({
  units = {},
  territoryByName = {},
  originTerritory,
  owner,
  plan = [],
  unitDefs = {},
  gameState = null,
} = {}) {
  const applied = [];
  if (!originTerritory || !owner || !Array.isArray(plan)) return applied;

  const originUnits = units[originTerritory] || [];
  units[originTerritory] = originUnits;

  for (const item of plan) {
    if (!item?.type || !item.destination) continue;
    if (item.destination === originTerritory) {
      const here = territoryByName[item.destination];
      if (here?.isWater) {
        const takenHere = takeAirUnitsFromTerritory(originUnits, {
          type: item.type,
          owner,
          quantity: item.quantity || 1,
          movementUsed: item.movementUsed,
        });
        const placedHere = addMovedAirToTerritory(units, {
          destination: item.destination,
          type: item.type,
          owner,
          quantity: takenHere,
          destIsWater: true,
          unitDefs,
          gameState,
        });
        if (placedHere > 0) {
          applied.push({ ...item, quantity: placedHere });
        } else if (takenHere > 0) {
          originUnits.push({ type: item.type, quantity: takenHere, owner, moved: true });
        } else {
          applied.push({ ...item, stayed: true });
        }
      } else {
        applied.push({ ...item, stayed: true });
      }
      continue;
    }
    const requested = item.quantity || 1;
    const taken = takeAirUnitsFromTerritory(originUnits, {
      type: item.type,
      owner,
      quantity: requested,
      movementUsed: item.movementUsed,
    });
    const parkedOffBoard = taken <= 0 && (item.parked || (gameState?.pendingAirLandings || []).some((entry) => (
      entry.originTerritory === originTerritory
      && (entry.units || []).some((unit) => (
        unit.type === item.type && unit.parked && !unit.applied && (Number(unit.quantity) || 0) > 0
      ))
    )));
    const moving = taken > 0 ? taken : (parkedOffBoard ? requested : 0);
    if (moving <= 0) continue;

    const destT = territoryByName[item.destination];
    const placed = addMovedAirToTerritory(units, {
      destination: item.destination,
      type: item.type,
      owner,
      quantity: moving,
      destIsWater: !!destT?.isWater,
      unitDefs,
      gameState,
    });
    const unplaced = moving - placed;
    if (unplaced > 0 && taken > 0) {
      // A sea landing with no carrier room must not delete the aircraft.
      // Parked aircraft that could not land stay in pendingAirLandings.
      const back = units[originTerritory] || [];
      const existing = back.find((unit) => unit.type === item.type && unit.owner === owner && unit.moved);
      if (existing) existing.quantity = (existing.quantity || 0) + unplaced;
      else back.push({ type: item.type, quantity: unplaced, owner, moved: true });
      units[originTerritory] = back;
    }
    if (placed > 0) applied.push({ ...item, quantity: placed });
  }

  return applied;
}

export function shouldOfferEndPhaseDuringMove({
  airLandingActive = false,
  airLandingsRemaining = null,
  movePendingDest = null,
  selectedMoveCount = 0,
  hideMoveConfirm = false,
} = {}) {
  // Hide End Phase only while landings are still unnamed. 0 remaining
  // (TripleA-class "0 / N UNITS REMAINING") must leave Done clickable.
  if (airLandingActive) {
    if (airLandingsRemaining == null || Number(airLandingsRemaining) > 0) {
      return false;
    }
  }
  const readyMoveConfirm = !!movePendingDest
    && Number(selectedMoveCount) > 0
    && !hideMoveConfirm;
  return !readyMoveConfirm;
}

// Combat queue must not grey Done when named landings are ready — clicking
// Done commits those landings and finalizes the current battle.
export function shouldDisableEndPhaseForCombat({
  hasCombatQueue = false,
  airLandingReady = false,
} = {}) {
  return !!hasCombatQueue && !airLandingReady;
}

export function selectedMoveCount(selected = {}) {
  return Object.values(selected || {}).reduce((sum, n) => sum + (Number(n) || 0), 0);
}

const KNOWN_AIR = new Set(['fighter', 'bomber', 'tacticalBomber']);

export function isAirUnitType(type, unitDefs = {}) {
  if (!type) return false;
  if (unitDefs?.[type]?.isAir) return true;
  return KNOWN_AIR.has(type);
}

// Every map leaves aircraft in the contested space. They land during
// non-combat movement, within the range they have left.
export function airLandsDuringNonCombat(gameState) {
  return !!gameState;
}

// Movement left after the combat-move flight. Null means this hop is not
// a Classic return, so the caller keeps the range it already computed.
export function combatAirReturnRange(gameState, fromTerritory, type, totalMovement, movementUsed = null) {
  if (!airLandsDuringNonCombat(gameState)) return null;
  const total = Math.max(0, Number(totalMovement) || 0);
  if (movementUsed != null && Number.isFinite(Number(movementUsed))) {
    return Math.max(0, total - Math.max(0, Number(movementUsed) || 0));
  }
  const ownerId = gameState?.currentPlayer?.id;
  const stacks = (gameState?.units?.[fromTerritory] || []).filter((unit) => (
    unit?.type === type && !unit.id && (Number(unit.quantity) || 0) > 0
    && (!ownerId || unit.owner === ownerId)
  ));
  const spentOnStacks = stacks
    .map((unit) => airStackSpent(unit, 0))
    .filter((spent) => spent > 0);
  if (spentOnStacks.length) {
    // Least-spent first: a mixed type selection is limited later by moveUnits.
    const spent = Math.min(...spentOnStacks);
    return Math.max(0, total - spent);
  }
  const origin = gameState?.airUnitOrigins?.[fromTerritory]?.[type];
  if (!origin) return null;
  const spent = Number(origin.distance) >= 999 ? 0 : Math.max(0, Number(origin.distance) || 0);
  return Math.max(0, total - spent);
}

// Fighters and bombers sitting in a sea zone as their own stack are over
// open water. Aircraft stored on carrier.aircraft are already landed.
export function looseAirOverWater(units = {}, territoryByName = {}, owner, unitDefs = {}) {
  if (!owner) return [];
  const stranded = [];
  for (const [name, stacks] of Object.entries(units || {})) {
    if (!territoryByName?.[name]?.isWater) continue;
    for (const unit of stacks || []) {
      if (!unit || unit.owner !== owner) continue;
      if (!isAirUnitType(unit.type, unitDefs)) continue;
      const quantity = Number(unit.quantity) || 0;
      if (quantity <= 0) continue;
      stranded.push({ territory: name, type: unit.type, quantity });
    }
  }
  return stranded;
}

export function preferAirLandingOption(options = []) {
  const list = options || [];
  return list.find((opt) => opt?.territory && !opt.isCarrier)
    || list.find((opt) => opt?.territory)
    || null;
}

function territoryHasOwnInfantry(gameState, name, playerId) {
  return (gameState?.units?.[name] || []).some((unit) => (
    unit?.owner === playerId
    && unit.type === 'infantry'
    && (Number(unit.quantity) || 0) > 0
  ));
}

// AI landing: a legal land hex with own infantry beats an empty land hex,
// and land still beats a carrier. Humans keep the original nearest-land pick.
export function preferProtectedAirLandingOption(options = [], gameState, playerId) {
  const list = options || [];
  const screened = list.find((opt) => (
    opt?.territory
    && !opt.isCarrier
    && territoryHasOwnInfantry(gameState, opt.territory, playerId)
  ));
  return screened || preferAirLandingOption(list);
}

// Land that was friendly when the turn began. A territory taken this turn
// is not a legal air landing, even after the owner flag flips.
export function wasFriendlyAtTurnStart(gameState, name, playerId) {
  if (!gameState || !name || !playerId) return false;
  if (gameState.capturedThisTurn instanceof Set && gameState.capturedThisTurn.has(name)) {
    return false;
  }
  const friendly = gameState.friendlyTerritoriesAtTurnStart;
  if (friendly instanceof Set && friendly.size > 0) return friendly.has(name);
  const owner = gameState.getOwner?.(name);
  return owner === playerId || !!gameState.areAllies?.(playerId, owner);
}

function carrierRoom(gameState, seaName, playerId, unitType, unitDefs) {
  return seaZoneCarrierCapacity(gameState, seaName, playerId, unitDefs, unitType, { includeAllies: true }) > 0;
}

// After flying `remaining` movement from `origin`, can this aircraft end
// on start-of-turn friendly land or a friendly carrier?
export function hasLegalAirLandingFrom(gameState, origin, remaining, unitType, unitDefs, playerId) {
  if (!gameState || !origin || !unitType || !playerId) return false;
  const left = Number(remaining);
  if (!Number.isFinite(left) || left < 0) return false;
  const here = gameState.territoryByName?.[origin];
  if (here?.isWater && (
    carrierRoom(gameState, origin, playerId, unitType, unitDefs)
    || purchasedCarrierLanding(gameState, origin, unitType, unitDefs, playerId)
  )) return true;
  if (!here?.isWater && wasFriendlyAtTurnStart(gameState, origin, playerId)) return true;
  if (left <= 0 || typeof gameState.getReachableTerritoriesForAir !== 'function') return false;
  const reachable = gameState.getReachableTerritoriesForAir(origin, left, playerId, false);
  for (const [name, info] of reachable) {
    if ((info?.distance || 0) > left) continue;
    const dest = gameState.territoryByName?.[name];
    if (dest?.isWater) {
      if (carrierRoom(gameState, name, playerId, unitType, unitDefs)
        || purchasedCarrierLanding(gameState, name, unitType, unitDefs, playerId)) return true;
    } else if (wasFriendlyAtTurnStart(gameState, name, playerId)) {
      return true;
    }
  }
  return false;
}

function looseCraftUnit(craft) {
  if (!craft?.type) return null;
  return {
    type: craft.type,
    quantity: Number(craft.quantity) || 1,
    owner: craft.owner ?? null,
    ...(craft.moved ? { moved: true } : {}),
  };
}

function pushLooseCraft(result, craft) {
  const loose = looseCraftUnit(craft);
  if (!loose) return;
  const existing = result.find((unit) => (
    unit.type === loose.type && unit.owner === loose.owner && !unit.id && !Array.isArray(unit.aircraft)
  ));
  if (existing) existing.quantity = (Number(existing.quantity) || 1) + loose.quantity;
  else result.push(loose);
}

// Combat finalize rebuilds a sea zone from the overlay copy and drops
// aircraft that landing just pushed onto the live carrier. Match by id
// first, then by owner and order, and never throw an unmatched aircraft away.
export function mergeLiveCarrierLoads(liveUnits = [], nextUnits = []) {
  const liveCarriers = (liveUnits || []).filter((unit) => unit?.type === 'carrier');
  const used = new Set();
  const result = (nextUnits || []).map((unit) => ({ ...unit }));

  const takeById = (unit) => {
    if (!unit?.id) return null;
    const idx = liveCarriers.findIndex((carrier, i) => !used.has(i) && carrier.id === unit.id);
    if (idx < 0) return null;
    used.add(idx);
    return liveCarriers[idx];
  };

  for (const unit of result) {
    if (unit?.type !== 'carrier') continue;
    const live = takeById(unit);
    if (!live || !Array.isArray(live.aircraft)) continue;
    unit.aircraft = live.aircraft.map((craft) => ({ ...craft }));
  }

  const unmatched = liveCarriers
    .map((carrier, index) => ({ carrier, index }))
    .filter(({ index, carrier }) => !used.has(index) && Array.isArray(carrier.aircraft) && carrier.aircraft.length > 0);

  for (const unit of result) {
    if (unit?.type !== 'carrier') continue;
    if (Array.isArray(unit.aircraft) && unit.aircraft.length > 0) continue;
    const idx = unmatched.findIndex(({ carrier }) => carrier.owner === unit.owner);
    if (idx < 0) continue;
    const [{ carrier, index }] = unmatched.splice(idx, 1);
    used.add(index);
    unit.aircraft = carrier.aircraft.map((craft) => ({ ...craft }));
    if (!unit.id && carrier.id) unit.id = carrier.id;
  }

  for (const { carrier } of unmatched) {
    for (const craft of carrier.aircraft || []) pushLooseCraft(result, craft);
  }
  return result;
}

// Moves still available for an aircraft listed or selected in a movement
// phase. Distance already flown this turn comes from airUnitOrigins.
// Long Range Aircraft adds 2. A unit that is not aircraft returns null.
export function airMoveTotal(gameState, type, unitDefs) {
  const movement = Number(unitDefs?.[type]?.movement) || 0;
  const playerId = gameState?.currentPlayer?.id;
  const longRange = !!(playerId && gameState?.hasTech?.(playerId, 'longRangeAircraft'));
  return movement + (longRange ? 2 : 0);
}

// Distance already flown. Stack movementUsed / flightDistance wins over the
// per-type origin, so two fighter groups in one hex keep their own spend.
export function airStackSpent(unit, originDistance = 0) {
  const used = Number(unit?.movementUsed) || 0;
  if (used > 0) return used;
  const flown = Number(unit?.flightDistance) || 0;
  if (flown > 0) return flown;
  const origin = Number(originDistance) || 0;
  if (unit?.moved && origin > 0 && origin < 999) return origin;
  return 0;
}

export function airStackRemaining(gameState, unit, type, unitDefs, territoryName = '') {
  const total = airMoveTotal(gameState, type, unitDefs);
  const raw = Number(gameState?.airUnitOrigins?.[territoryName]?.[type]?.distance) || 0;
  const origin = raw >= 999 ? 0 : raw;
  const spent = airStackSpent(unit, 0);
  if (spent > 0) return Math.max(0, total - spent);
  const siblings = (gameState?.units?.[territoryName] || []).filter((row) => (
    row?.type === type && !row.id && (Number(row.quantity) || 0) > 0
  ));
  const tracked = siblings.some((row) => airStackSpent(row, 0) > 0);
  if (!tracked && origin > 0) return Math.max(0, total - origin);
  if (unit?.moved && origin > 0) return Math.max(0, total - origin);
  return total;
}

export function airMoveGroupKey(type, remaining) {
  if (!type) return null;
  const left = Math.max(0, Number(remaining) || 0);
  return `${type}@${left}`;
}

export function parseAirMoveGroupKey(key) {
  if (typeof key !== 'string') return null;
  const at = key.lastIndexOf('@');
  if (at <= 0) return null;
  const type = key.slice(0, at);
  const remaining = Number(key.slice(at + 1));
  if (!type || !Number.isFinite(remaining) || remaining < 0) return null;
  return { type, remaining };
}

export function listedAircraftMoveLabel(gameState, territoryName, type, unitDefs, stack = null) {
  if (!isAirUnitType(type, unitDefs)) return null;
  const movement = Number(unitDefs?.[type]?.movement) || 0;
  const playerId = gameState?.currentPlayer?.id;
  const longRange = !!(playerId && gameState.hasTech?.(playerId, 'longRangeAircraft'));
  let distance;
  if (stack && (Number(stack.movementUsed) > 0 || Number(stack.flightDistance) > 0 || stack.remaining != null)) {
    if (stack.remaining != null && !(Number(stack.movementUsed) > 0) && !(Number(stack.flightDistance) > 0)) {
      const total = movement + (longRange ? 2 : 0);
      distance = Math.max(0, total - (Number(stack.remaining) || 0));
    } else {
      distance = airStackSpent(stack, 0);
    }
  } else {
    const raw = Number(gameState?.airUnitOrigins?.[territoryName]?.[type]?.distance) || 0;
    distance = raw >= 999 ? 0 : raw;
  }
  return airMovementBadge({ movement, distance, longRange });
}

export function airMovementBadge({
  movement = 0,
  distance = 0,
  longRange = false,
} = {}) {
  const traveled = Number(distance) >= 999 ? 0 : (Number(distance) || 0);
  const total = (Number(movement) || 0) + (longRange ? 2 : 0);
  const remaining = Math.max(0, total - traveled);
  return {
    remaining,
    total,
    label: `M${remaining}/${total}`,
    title: `Movement ${remaining} of ${total}`,
  };
}

export function assignLandingToIndexes(units, indexes, destination, selections = {}) {
  const next = { ...(selections || {}) };
  const list = Array.isArray(indexes) ? indexes : [];
  for (const index of list) {
    const unit = units?.[index];
    if (!unit) continue;
    const legal = (unit.landingOptions || []).some((opt) => opt.territory === destination);
    if (!legal) continue;
    next[landingKeyFor(unit, index)] = destination;
  }
  return next;
}

// Origin is assigned only when that territory is already a legal landing.
// Friendly land is legal. A carrier sea zone is legal for a fighter or
// tactical bomber. A bomber is never sent back to a sea zone.
export function returnToBaseAssignments(units, originsByType, selections = {}) {
  const next = { ...(selections || {}) };
  const unresolved = [];
  (units || []).forEach((unit, index) => {
    const key = landingKeyFor(unit, index);
    if (next[key]) return;
    const origin = originsByType?.[unit.type]?.origin || '';
    const option = (unit.landingOptions || []).find((opt) => opt?.territory === origin);
    const carrierOk = !!option?.isCarrier && unit?.type !== 'bomber';
    const landOk = !!option && !option.isCarrier;
    if (origin && (landOk || carrierOk)) next[key] = origin;
    else unresolved.push(key);
  });
  return { selections: next, unresolved };
}

const NON_COMBAT_MOVE = 'non_combat_move';

function airReturnTotal(gameState, type, unitDefs, playerId) {
  const base = Number(unitDefs?.[type]?.movement) || 0;
  const bonus = playerId && gameState?.hasTech?.(playerId, 'longRangeAircraft') ? 2 : 0;
  return base + bonus;
}

function airReturnSpent(unit, originInfo) {
  const fromStack = Number(unit?.movementUsed) || 0;
  const raw = Number(originInfo?.distance) || 0;
  const fromOrigin = raw >= 999 ? 0 : raw;
  return Math.max(fromStack, fromOrigin);
}

// Unmoved aircraft, and plotted aircraft that still have movement left.
// A normal flight sets moved and leaves movementUsed empty; that stack
// is finished and is not counted.
function airCanStillFly(unit, gameState, territory, type, playerId, unitDefs) {
  if (!unit || unit.type !== type || unit.owner !== playerId || unit.id) return false;
  const total = airReturnTotal(gameState, type, unitDefs, playerId);
  if (total <= 0) return false;
  const originInfo = gameState?.airUnitOrigins?.[territory]?.[type];
  const used = airReturnSpent(unit, originInfo);
  if (used >= total) return false;
  if (unit.moved && used <= 0) return false;
  return true;
}

function looseUnmovedAirQty(gameState, territory, type, playerId, unitDefs = {}) {
  return (gameState?.units?.[territory] || [])
    .filter((unit) => airCanStillFly(unit, gameState, territory, type, playerId, unitDefs))
    .reduce((sum, unit) => sum + (Number(unit.quantity) || 0), 0);
}

// Non-combat on every map. Each airborne stack with movement left and a
// recorded origin that is already a legal landing can go home. Friendly
// land the aircraft already occupies is not airborne.
export function listNcmReturnToBaseMoves(gameState, unitDefs = {}) {
  if (!airLandsDuringNonCombat(gameState)) return [];
  if (gameState?.turnPhase !== NON_COMBAT_MOVE) return [];
  const player = gameState.currentPlayer;
  if (!player || player.isAI) return [];
  if (typeof gameState.getAirLandingOptions !== 'function') return [];

  const moves = [];
  for (const [from, stacks] of Object.entries(gameState.units || {})) {
    const originsByType = gameState.airUnitOrigins?.[from];
    if (!originsByType) continue;
    const here = gameState.territoryByName?.[from];
    // Friendly land the aircraft already occupies is not airborne.
    if (here && !here.isWater && wasFriendlyAtTurnStart(gameState, from, player.id)) continue;

    const rows = [];
    for (const unit of stacks || []) {
      if (!airCanStillFly(unit, gameState, from, unit?.type, player.id, unitDefs)) continue;
      const quantity = Number(unit.quantity) || 0;
      if (quantity <= 0 || !isAirUnitType(unit.type, unitDefs)) continue;
      if (!originsByType[unit.type]?.origin || originsByType[unit.type].origin === from) continue;
      const landingOptions = gameState.getAirLandingOptions(from, unit.type, unitDefs) || [];
      rows.push({ type: unit.type, quantity, landingOptions });
    }
    if (!rows.length) continue;

    const assigned = returnToBaseAssignments(rows, originsByType, {});
    rows.forEach((row, index) => {
      const to = assigned.selections[landingKeyFor(row, index)];
      if (!to) return;
      moves.push({ from, to, type: row.type, quantity: row.quantity });
    });
  }
  return moves;
}

// Sends those stacks home through moveUnits, so range, carriers, allies,
// move history, and airUnitOrigins match a manual non-combat hop. A stack
// that cannot legally finish the hop stays put.
export function applyNcmReturnToBase(gameState, unitDefs = {}) {
  const playerId = gameState?.currentPlayer?.id;
  const planned = listNcmReturnToBaseMoves(gameState, unitDefs);
  const applied = [];
  let moved = 0;
  if (!playerId || typeof gameState?.moveUnits !== 'function') {
    return { moved, applied };
  }

  for (const step of planned) {
    const available = looseUnmovedAirQty(gameState, step.from, step.type, playerId, unitDefs);
    const want = Math.min(step.quantity, available);
    if (want <= 0) continue;

    const full = gameState.moveUnits(
      step.from,
      step.to,
      [{ type: step.type, quantity: want }],
      unitDefs,
    );
    if (full?.success) {
      moved += want;
      applied.push({ ...step, quantity: want });
      continue;
    }

    let got = 0;
    while (got < want) {
      const before = looseUnmovedAirQty(gameState, step.from, step.type, playerId, unitDefs);
      const one = gameState.moveUnits(
        step.from,
        step.to,
        [{ type: step.type, quantity: 1 }],
        unitDefs,
      );
      const after = looseUnmovedAirQty(gameState, step.from, step.type, playerId, unitDefs);
      if (!one?.success || after >= before) break;
      got += before - after;
    }
    if (got > 0) {
      moved += got;
      applied.push({ ...step, quantity: got });
    }
  }
  return { moved, applied };
}

function territoryHasEnemyAaGun(gameState, name, playerId) {
  if (!gameState || !name || !playerId) return false;
  return (gameState.units?.[name] || []).some((unit) => (
    unit?.type === 'aaGun'
    && (Number(unit.quantity) || 0) > 0
    && unit.owner
    && unit.owner !== playerId
    && !gameState.areAllies?.(playerId, unit.owner)
  ));
}

// Territories on the flight home that hold an enemy AA gun. Warning only.
export function returnHomeAaTerritories(gameState, unitDefs = {}) {
  const playerId = gameState?.currentPlayer?.id;
  if (!playerId || typeof gameState?.getReachableTerritoriesForAir !== 'function') return [];
  const names = new Set();
  for (const step of listNcmReturnToBaseMoves(gameState, unitDefs)) {
    const total = airReturnTotal(gameState, step.type, unitDefs, playerId);
    const origin = gameState.airUnitOrigins?.[step.from]?.[step.type];
    const used = origin && Number(origin.distance) < 999 ? (Number(origin.distance) || 0) : 0;
    const remaining = Math.max(0, total - used);
    const info = gameState.getReachableTerritoriesForAir(step.from, remaining, playerId, false)?.get?.(step.to);
    const path = info?.path || [step.from, step.to];
    for (const name of path) {
      if (name === step.from) continue;
      if (territoryHasEnemyAaGun(gameState, name, playerId)) names.add(name);
    }
  }
  return [...names];
}

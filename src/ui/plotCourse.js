// Plot Course — combat-move UI for spending multi-move units one territory
// at a time. Every step is one moveUnits call. The session itself is not
// saved; the moves it makes are ordinary history rows.

import { airStackRemaining as stackMovesLeft, hasLegalAirLandingFrom, listedAircraftMoveLabel, parseAirMoveGroupKey } from '../state/airLanding.js';
import { airCombatMoveMayOccupy, airSelectionType, seaZoneHasEnemyForAirAttack } from '../state/combatMoveEligibility.js';
import { seaZoneCarrierCapacity } from '../state/carrierPlacement.js';
import { landBlitzOptions } from '../state/mechanizedInfantry.js';
import { enemyFactoryAt } from '../state/strategicBombing.js';
import { cascadeUndoIndexes } from '../state/moveUndo.js';
import {
  listNcmParadropDestinations,
  listParadropDestinations,
  ncmCarryReady,
  playerHasParatroopers,
  pureParadropSelection,
} from '../state/paratroopers.js';
import { cargoSelectionFits, isCargoHull, statTechMoveBonus, transportCargoLimits } from '../state/techStats.js';

const COMBAT_MOVE = 'combat_move';
const NON_COMBAT_MOVE = 'non_combat_move';

export function escapePlotText(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function positive(value) {
  const n = Number(value) || 0;
  return n > 0 ? n : 0;
}

function playerIdOf(gameState) {
  return gameState?.currentPlayer?.id || null;
}

function defForKey(key, unitDefs, gameState, fromName) {
  if (!key || key.startsWith('cargo:')) return null;
  if (key.startsWith('ship:')) {
    const id = key.slice(5);
    const ship = (gameState?.units?.[fromName] || []).find((unit) => unit?.id === id);
    return ship ? { type: ship.type, def: unitDefs?.[ship.type], ship } : null;
  }
  const type = airSelectionType(key);
  const def = unitDefs?.[type];
  return def ? { type, def, ship: null } : null;
}

// Keys the plot will actually move: catalog movement greater than 1.
export function multiMoveSelection(selection, unitDefs, gameState, fromName) {
  const out = {};
  for (const [key, raw] of Object.entries(selection || {})) {
    const qty = positive(raw);
    if (!qty) continue;
    const info = defForKey(key, unitDefs, gameState, fromName);
    if (!info?.def || info.def.isBuilding) continue;
    if ((Number(info.def.movement) || 0) <= 1) continue;
    out[key] = key.startsWith('ship:') ? 1 : qty;
  }
  return out;
}

function airMoveTotal(gameState, type, unitDefs) {
  return longRangeTotal(gameState, type, unitDefs);
}

// A normal air move sets moved and leaves movementUsed empty: that flight
// is spent. A plotted stack keeps movementUsed, and moved stays set so a
// reload still sees the flight, but the rest of the turn's budget remains.
function airStackRemaining(unit, total) {
  const used = Number(unit?.movementUsed) || 0;
  if (used >= total) return 0;
  if (unit?.moved && used <= 0) return 0;
  return Math.max(0, total - used);
}

function stillAbleToMove(gameState, fromName, key, unitDefs, quantity) {
  const info = defForKey(key, unitDefs, gameState, fromName);
  if (!info?.def || !fromName) return false;
  const id = playerIdOf(gameState);
  const need = positive(quantity);
  if (need <= 0) return false;
  if (info.ship) {
    const ship = (gameState?.units?.[fromName] || []).find((unit) => unit?.id === info.ship.id);
    if (!ship || ship.owner !== id) return false;
    const max = (Number(info.def.movement) || 1) + statTechMoveBonus(gameState, id, info.type, info.def);
    return !ship.moved && (Number(ship.movementUsed) || 0) < max;
  }
  const max = info.def.isAir
    ? airMoveTotal(gameState, info.type, unitDefs)
    : (Number(info.def.movement) || 1) + statTechMoveBonus(gameState, id, info.type, info.def);
  const grouped = parseAirMoveGroupKey(key);
  let have = 0;
  for (const unit of gameState?.units?.[fromName] || []) {
    if (!unit || unit.type !== info.type || unit.owner !== id || unit.id) continue;
    if (info.def.isAir) {
      const left = stackMovesLeft(gameState, unit, info.type, unitDefs, fromName);
      if (left <= 0) continue;
      if (grouped && left !== grouped.remaining) continue;
    } else if (unit.moved || (Number(unit.movementUsed) || 0) >= max) continue;
    have += positive(unit.quantity);
  }
  return have >= need;
}

export function unitsOfKeyAt(gameState, territory, key, unitDefs) {
  const info = defForKey(key, unitDefs, gameState, territory);
  if (!info || !territory) return 0;
  const id = playerIdOf(gameState);
  if (info.ship) {
    return (gameState?.units?.[territory] || []).some((unit) => unit?.id === info.ship.id) ? 1 : 0;
  }
  const grouped = parseAirMoveGroupKey(key);
  return (gameState?.units?.[territory] || []).reduce((sum, unit) => {
    if (!(unit?.type === info.type && unit.owner === id && !unit.id)) return sum;
    if (grouped && stackMovesLeft(gameState, unit, info.type, unitDefs, territory) !== grouped.remaining) {
      return sum;
    }
    return sum + positive(unit.quantity);
  }, 0);
}

function selectionIsOnlyAir(selection, unitDefs, gameState, fromName) {
  const moving = multiMoveSelection(selection, unitDefs, gameState, fromName);
  const keys = Object.keys(moving);
  if (!keys.length) return false;
  return keys.every((key) => {
    if (key.startsWith('ship:') || key.startsWith('cargo:')) return false;
    const type = airSelectionType(key);
    return !!unitDefs?.[type]?.isAir;
  });
}

export function plotCourseOffered({ turnPhase, selection, unitDefs, gameState, fromName } = {}) {
  const combat = turnPhase === COMBAT_MOVE;
  // Non-combat offers Plot Course for aircraft, including a flight that
  // does not cross an enemy AA gun. Tanks and ships keep the normal move.
  const airNcm = turnPhase === NON_COMBAT_MOVE
    && selectionIsOnlyAir(selection, unitDefs, gameState, fromName);
  if (!combat && !airNcm) return false;
  const moving = multiMoveSelection(selection, unitDefs, gameState, fromName);
  const keys = Object.keys(moving);
  if (!keys.length || !fromName) return false;
  return keys.every((key) => stillAbleToMove(gameState, fromName, key, unitDefs, moving[key]));
}

function stackSpent(unit) {
  return Number(unit?.movementUsed) || 0;
}

function baselineFor(gameState, fromName, key, info, quantity, unitDefs) {
  if (info.ship) return stackSpent(info.ship);
  if (info.def.isAir) {
    const id = playerIdOf(gameState);
    const bonus = id && gameState?.hasTech?.(id, 'longRangeAircraft') ? 2 : 0;
    const total = (Number(info.def.movement) || 0) + bonus;
    // A territory origin belongs to aircraft that already flew. Unmoved
    // stacks waiting here still start at 0. If the selection is those
    // fresh stacks, do not charge another stack's movementUsed either.
    const grouped = parseAirMoveGroupKey(key);
    let fresh = 0;
    let freshSpent = null;
    let partial = null;
    for (const unit of gameState?.units?.[fromName] || []) {
      if (!unit || unit.type !== info.type || unit.id || unit.owner !== id) continue;
      const left = stackMovesLeft(gameState, unit, info.type, unitDefs, fromName);
      if (left <= 0) continue;
      if (grouped && left !== grouped.remaining) continue;
      const spent = stackSpent(unit) || Math.max(0, total - left);
      if (!unit.moved) {
        fresh += positive(unit.quantity);
        freshSpent = freshSpent == null ? spent : Math.min(freshSpent, spent);
      } else if (spent > 0) {
        partial = partial == null ? spent : Math.min(partial, spent);
      }
    }
    if (grouped) {
      if (freshSpent != null) return freshSpent;
      if (partial != null) return partial;
      return Math.max(0, total - grouped.remaining);
    }
    // A bare type key with several spends must not inherit the other group's budget.
    const levels = new Map();
    for (const unit of gameState?.units?.[fromName] || []) {
      if (!unit || unit.type !== info.type || unit.id || unit.owner !== id) continue;
      const left = stackMovesLeft(gameState, unit, info.type, unitDefs, fromName);
      if (left <= 0) continue;
      const spent = stackSpent(unit) || Math.max(0, total - left);
      levels.set(spent, (levels.get(spent) || 0) + positive(unit.quantity));
    }
    if (levels.size > 1) {
      const exact = [...levels.entries()].filter(([, count]) => count === quantity);
      if (exact.length === 1) return exact[0][0];
    }
    if (fresh >= quantity) return freshSpent || 0;
    if (partial != null) return partial;
    return 0;
  }
  const total = (Number(info.def.movement) || 1) + statTechMoveBonus(gameState, playerIdOf(gameState), info.type, info.def);
  const groups = new Map();
  for (const unit of gameState?.units?.[fromName] || []) {
    if (!unit || unit.type !== info.type || unit.id) continue;
    if (unit.owner !== playerIdOf(gameState)) continue;
    const used = stackSpent(unit);
    if (used >= total || unit.moved) continue;
    groups.set(used, (groups.get(used) || 0) + positive(unit.quantity));
  }
  const levels = [...groups.keys()].sort((a, b) => a - b);
  for (const used of levels) {
    if (groups.get(used) >= quantity) return used;
  }
  return levels.length ? levels[0] : 0;
}

export function createPlotSession({ from, selection, unitDefs, gameState, signature = '' } = {}) {
  const moving = multiMoveSelection(selection, unitDefs, gameState, from);
  const baseline = {};
  for (const [key, qty] of Object.entries(moving)) {
    const info = defForKey(key, unitDefs, gameState, from);
    baseline[key] = info ? baselineFor(gameState, from, key, info, qty, unitDefs) : 0;
  }
  return {
    active: true,
    origin: from,
    moving,
    baseline,
    steps: [],
    signature,
  };
}

export function plotCurrentName(session) {
  const steps = session?.steps || [];
  if (!steps.length) return session?.origin || '';
  return steps[steps.length - 1].territory;
}

function expectedSpent(session, key) {
  return (Number(session?.baseline?.[key]) || 0) + (session?.steps?.length || 0);
}

function longRangeTotal(gameState, type, unitDefs) {
  const base = Number(unitDefs?.[type]?.movement) || 0;
  const id = playerIdOf(gameState);
  const bonus = id && gameState?.hasTech?.(id, 'longRangeAircraft') ? 2 : 0;
  return base + bonus;
}

function enemyBodies(gameState, name, playerId) {
  return (gameState?.units?.[name] || []).some((unit) => (
    unit
    && unit.owner
    && unit.owner !== playerId
    && !gameState.areAllies?.(playerId, unit.owner)
    && positive(unit.quantity) > 0
    && unit.type !== 'factory'
  ));
}

function hasAir(session, unitDefs) {
  return Object.keys(session?.moving || {}).some((key) => {
    if (key.startsWith('ship:') || key.startsWith('cargo:')) return false;
    return !!unitDefs?.[airSelectionType(key)]?.isAir;
  });
}

function airLocked(gameState, session, unitDefs) {
  if (!hasAir(session, unitDefs)) return false;
  const here = plotCurrentName(session);
  const id = playerIdOf(gameState);
  const zone = gameState?.territoryByName?.[here];
  if (!zone || !id) return false;
  if (zone.isWater) return seaZoneHasEnemyForAirAttack(gameState, here, id);
  return enemyBodies(gameState, here, id);
}

function airQuantityAtSpent(gameState, territory, type, playerId, spent, unitDefs) {
  const total = longRangeTotal(gameState, type, unitDefs);
  return (gameState?.units?.[territory] || []).reduce((sum, unit) => {
    if (!unit || unit.type !== type || unit.owner !== playerId || unit.id) return sum;
    if (stackSpent(unit) !== spent) return sum;
    if (airStackRemaining(unit, total) <= 0) return sum;
    return sum + positive(unit.quantity);
  }, 0);
}

function quantityAt(gameState, territory, type, playerId, spent, { moved = null } = {}) {
  return (gameState?.units?.[territory] || []).reduce((sum, unit) => {
    if (!unit || unit.type !== type || unit.owner !== playerId || unit.id) return sum;
    if (moved === true && !unit.moved) return sum;
    if (moved === false && unit.moved) return sum;
    if (spent != null && stackSpent(unit) !== spent) return sum;
    return sum + positive(unit.quantity);
  }, 0);
}

function budgetFor(gameState, session, key, unitDefs) {
  const from = plotCurrentName(session);
  const info = defForKey(key, unitDefs, gameState, from);
  const def = info?.def;
  if (!def) return null;
  const total = def.isAir
    ? longRangeTotal(gameState, info.type, unitDefs)
    : (Number(def.movement) || 1) + statTechMoveBonus(gameState, playerIdOf(gameState), info.type, def);
  const steps = session.steps?.length || 0;
  const expected = expectedSpent(session, key);
  if (def.isAir) {
    // Session steps are the budget. A missing or stale move label used to
    // report the full total after the first step (`!badge` or distance 0).
    // Session steps are the budget. A shared territory origin must not
    // shrink an unmoved stack, and a missing label must not restore the
    // full total after a step.
    const cap = Math.max(0, total - expected);
    const badge = listedAircraftMoveLabel(gameState, from, info.type, unitDefs);
    return {
      remaining: cap,
      total: badge?.total || total,
      kind: 'air',
      type: info.type,
    };
  }
  if (info.ship) {
    const used = stackSpent(info.ship);
    if (used >= total) return { remaining: 0, total, kind: 'sea', type: info.type };
    if (steps > 0 && used !== expected) return { remaining: 0, total, kind: 'sea', type: info.type };
    return { remaining: Math.max(0, total - used), total, kind: 'sea', type: info.type };
  }
  const id = playerIdOf(gameState);
  const have = quantityAt(gameState, from, info.type, id, expected);
  if (steps > 0 && have < positive(session.moving[key])) {
    return { remaining: 0, total, kind: def.isSea ? 'sea' : 'land', type: info.type };
  }
  const used = steps > 0 ? expected : (Number(session.baseline?.[key]) || 0);
  return {
    remaining: Math.max(0, total - used),
    total,
    kind: def.isSea ? 'sea' : 'land',
    type: info.type,
  };
}

export function plotTally(gameState, session, unitDefs) {
  const rows = Object.keys(session?.moving || {})
    .map((key) => budgetFor(gameState, session, key, unitDefs))
    .filter((row) => row && row.total > 0);
  if (!rows.length) return { remaining: 0, total: 0 };
  rows.sort((a, b) => a.remaining - b.remaining || a.total - b.total);
  return { remaining: rows[0].remaining, total: rows[0].total };
}

export function territoryHasEnemyAa(gameState, name, playerId) {
  if (!gameState || !name || !playerId) return false;
  return (gameState.units?.[name] || []).some((unit) => (
    unit?.type === 'aaGun'
    && positive(unit.quantity) > 0
    && unit.owner
    && unit.owner !== playerId
    && !gameState.areAllies?.(playerId, unit.owner)
  ));
}

function airCanStep(gameState, to, type, unitDefs, playerId, remaining) {
  if (remaining < 1) return false;
  const toT = gameState.territoryByName?.[to];
  if (!toT) return false;
  if (!toT.isWater && !airCombatMoveMayOccupy(gameState, to, playerId)) {
    if (!(type === 'bomber' && enemyFactoryAt(gameState, to, playerId))) return false;
  }
  if (toT.isWater && !seaZoneHasEnemyForAirAttack(gameState, to, playerId)) {
    if (seaZoneCarrierCapacity(gameState, to, playerId, unitDefs, type, { includeAllies: true }) <= 0) {
      return false;
    }
  }
  return hasLegalAirLandingFrom(gameState, to, remaining - 1, type, unitDefs, playerId);
}

function airCanStepHome(gameState, to, type, unitDefs, playerId, remaining) {
  if (remaining < 1) return false;
  const toT = gameState.territoryByName?.[to];
  if (!toT) return false;
  if (!toT.isWater) {
    const owner = gameState.getOwner?.(to);
    if (owner && owner !== playerId && !gameState.areAllies?.(playerId, owner)) return false;
  } else if (seaZoneHasEnemyForAirAttack(gameState, to, playerId)) {
    return false;
  }
  if (toT.isWater && seaZoneCarrierCapacity(gameState, to, playerId, unitDefs, type, { includeAllies: true }) <= 0) {
    return hasLegalAirLandingFrom(gameState, to, remaining - 1, type, unitDefs, playerId);
  }
  return hasLegalAirLandingFrom(gameState, to, remaining - 1, type, unitDefs, playerId);
}

function landUnitsOf(session, unitDefs) {
  const land = [];
  for (const [key, qty] of Object.entries(session?.moving || {})) {
    if (key.startsWith('ship:') || key.startsWith('aircraft:')) continue;
    const type = airSelectionType(key);
    const def = unitDefs?.[type];
    if (def?.isLand) land.push({ type, quantity: qty, def });
  }
  return land;
}

function unitCanStep(gameState, session, key, to, unitDefs) {
  const from = plotCurrentName(session);
  const info = defForKey(key, unitDefs, gameState, from);
  if (!info?.def) return false;
  const id = playerIdOf(gameState);
  const budget = budgetFor(gameState, session, key, unitDefs);
  if (!budget || budget.remaining < 1) return false;
  const adjacent = (gameState.getConnections?.(from) || []).includes(to);
  if (!adjacent) return false;
  const qty = positive(session.moving[key]);
  const expected = expectedSpent(session, key);

  if (info.def.isAir) {
    const home = gameState?.turnPhase === NON_COMBAT_MOVE;
    if (!home && airLocked(gameState, session, unitDefs)) return false;
    const have = airQuantityAtSpent(gameState, from, info.type, id, expected, unitDefs);
    if (have < qty) return false;
    const step = home ? airCanStepHome : airCanStep;
    return step(gameState, to, info.type, unitDefs, id, budget.remaining);
  }

  if (info.ship) {
    const toT = gameState.territoryByName?.[to];
    if (!toT?.isWater) return false;
    return !!gameState.canSeaUnitReach?.(from, to, 1, id, true);
  }

  const have = quantityAt(gameState, from, info.type, id, expected);
  if (have < qty) return false;
  const toT = gameState.territoryByName?.[to];
  if (!toT) return false;
  if (info.def.isSea) {
    if (!toT.isWater) return false;
    return !!gameState.canSeaUnitReach?.(from, to, 1, id, true);
  }
  if (toT.isWater) {
    if (seaZoneHasEnemyForAirAttack(gameState, to, id)) return false;
    const ships = (gameState.units?.[to] || []).filter((unit) => (
      isCargoHull(unit, gameState) && unit.owner === id && positive(unit.quantity) > 0
    ));
    const types = [];
    for (const unit of landUnitsOf(session, unitDefs)) {
      const n = Math.max(0, Number(unit.quantity) || 0);
      for (let i = 0; i < n; i += 1) types.push(unit.type);
    }
    if (!types.length) types.push(info.type);
    return cargoSelectionFits(ships, types, (ownerId) => transportCargoLimits(gameState, ownerId));
  }
  const blitz = landBlitzOptions(landUnitsOf(session, unitDefs), { isCombatMove: true });
  return !!gameState.canLandUnitReach?.(from, to, 1, id, true, blitz);
}

function movingUnits(session) {
  return Object.entries(session?.moving || {}).map(([key, quantity]) => ({
    type: airSelectionType(key),
    quantity,
  }));
}

function paradropPlotRows(gameState, session, unitDefs) {
  const combat = gameState?.turnPhase === COMBAT_MOVE;
  const ncm = gameState?.turnPhase === NON_COMBAT_MOVE;
  if (!combat && !ncm) return null;
  const id = playerIdOf(gameState);
  if (!playerHasParatroopers(gameState, id)) return null;
  const counts = pureParadropSelection(movingUnits(session));
  if (!counts) return null;
  if (counts.infantry > counts.bombers) return [];
  const from = plotCurrentName(session);
  if (ncm && !ncmCarryReady(gameState, from, id, counts)) return [];
  return combat
    ? listParadropDestinations(gameState, from, id, unitDefs)
    : listNcmParadropDestinations(gameState, from, id, unitDefs);
}

export function plotNextNames(gameState, session, unitDefs) {
  if (session?.active === false) return [];
  const from = plotCurrentName(session);
  if (!from || !gameState) return [];
  const dropRows = paradropPlotRows(gameState, session, unitDefs);
  if (dropRows) {
    const adjacent = new Set(gameState.getConnections?.(from) || []);
    return dropRows.filter((row) => adjacent.has(row.name)).map((row) => row.name);
  }
  const keys = Object.keys(session.moving || {});
  if (!keys.length) return [];
  const names = gameState.getConnections?.(from) || [];
  const next = [];
  for (const name of names) {
    if (name === from) continue;
    if (keys.every((key) => unitCanStep(gameState, session, key, name, unitDefs))) {
      next.push(name);
    }
  }
  return next;
}

function destIsEnemy(gameState, name, playerId) {
  const zone = gameState?.territoryByName?.[name];
  if (zone?.isWater) return seaZoneHasEnemyForAirAttack(gameState, name, playerId);
  const owner = gameState?.getOwner?.(name);
  return !!(owner && owner !== playerId && !gameState.areAllies?.(playerId, owner));
}

export function plotOverlay(gameState, session, unitDefs) {
  const current = plotCurrentName(session);
  const next = plotNextNames(gameState, session, unitDefs);
  const id = playerIdOf(gameState);
  const isEnemy = {};
  for (const name of next) isEnemy[name] = destIsEnemy(gameState, name, id);
  const tally = plotTally(gameState, session, unitDefs);
  const numbers = {};
  for (const step of session?.steps || []) numbers[step.territory] = step.number;
  const destinations = plotDestinationRows(gameState, session, unitDefs);
  return {
    current,
    next,
    isEnemy,
    skulls: next.filter((name) => territoryHasEnemyAa(gameState, name, id)),
    numbers,
    route: [session?.origin, ...(session?.steps || []).map((step) => step.territory)].filter(Boolean),
    bright: [current, ...next].filter(Boolean),
    tallyText: `${tally.remaining} of ${tally.total} movement remaining`,
    stepsNewestFirst: [...(session?.steps || [])].reverse(),
    destinations,
  };
}

function sessionReach(gameState, session, unitDefs) {
  const from = plotCurrentName(session);
  const range = plotTally(gameState, session, unitDefs).remaining;
  if (!from || range < 1 || !gameState) return new Map();
  const id = playerIdOf(gameState);
  const combat = gameState.turnPhase !== NON_COMBAT_MOVE;
  let shared = null;
  for (const key of Object.keys(session?.moving || {})) {
    const info = defForKey(key, unitDefs, gameState, from);
    if (!info?.def) continue;
    let reach = null;
    if (info.def.isAir && typeof gameState.getReachableTerritoriesForAir === 'function') {
      reach = gameState.getReachableTerritoriesForAir(from, range, id, combat);
    } else if ((info.def.isSea || info.ship) && typeof gameState.getReachableTerritoriesForSea === 'function') {
      reach = gameState.getReachableTerritoriesForSea(from, range, id, combat);
    } else if (info.def.isLand && typeof gameState.getReachableTerritoriesForLand === 'function') {
      const blitz = landBlitzOptions(landUnitsOf(session, unitDefs), { isCombatMove: combat });
      reach = gameState.getReachableTerritoriesForLand(from, range, id, combat, blitz);
    }
    if (!reach) continue;
    if (!shared) {
      shared = new Map(reach);
      continue;
    }
    for (const name of [...shared.keys()]) {
      if (!reach.has(name)) shared.delete(name);
    }
  }
  return shared || new Map();
}

function airPlanRows(gameState, session, unitDefs) {
  const start = plotCurrentName(session);
  const id = playerIdOf(gameState);
  const keys = Object.keys(session?.moving || {});
  const infos = keys.map((key) => ({ key, info: defForKey(key, unitDefs, gameState, start) }));
  if (!infos.length || infos.some((row) => !row.info?.def?.isAir)) return null;
  const remaining = plotTally(gameState, session, unitDefs).remaining;
  if (remaining < 1) return [];
  const home = gameState?.turnPhase === NON_COMBAT_MOVE;
  const rows = [];
  const seen = new Set([start]);
  const queue = [{ name: start, path: [] }];
  while (queue.length) {
    const { name, path } = queue.shift();
    if (path.length >= remaining) continue;
    const here = path.length === 0 ? start : path[path.length - 1];
    const connections = gameState.getConnections?.(here) || [];
    for (const next of connections) {
      if (seen.has(next)) continue;
      const left = remaining - path.length;
      const ok = infos.every((row) => (
        path.length === 0
          ? unitCanStep(gameState, session, row.key, next, unitDefs)
          : (home ? airCanStepHome : airCanStep)(gameState, next, row.info.type, unitDefs, id, left)
      ));
      if (!ok) continue;
      seen.add(next);
      const stepPath = path.concat(next);
      rows.push({
        name: next,
        distance: stepPath.length,
        isEnemy: destIsEnemy(gameState, next, id),
        path: stepPath,
      });
      queue.push({ name: next, path: stepPath });
    }
  }
  return rows;
}

export function plotDestinationRows(gameState, session, unitDefs) {
  const dropRows = paradropPlotRows(gameState, session, unitDefs);
  if (dropRows) {
    const combat = gameState?.turnPhase === COMBAT_MOVE;
    return dropRows.map((row) => ({
      name: row.name,
      distance: row.distance,
      isEnemy: combat,
      path: (row.path || []).slice(1),
    }));
  }
  const planned = airPlanRows(gameState, session, unitDefs);
  if (planned) {
    planned.sort((a, b) => a.distance - b.distance || a.name.localeCompare(b.name));
    return planned;
  }
  const id = playerIdOf(gameState);
  const adjacent = plotNextNames(gameState, session, unitDefs);
  const adjacentSet = new Set(adjacent);
  const remaining = plotTally(gameState, session, unitDefs).remaining;
  const rows = adjacent.map((name) => ({
    name,
    distance: 1,
    isEnemy: destIsEnemy(gameState, name, id),
    path: [name],
  }));
  if (remaining < 2) {
    rows.sort((a, b) => a.name.localeCompare(b.name));
    return rows;
  }
  for (const [name, info] of sessionReach(gameState, session, unitDefs)) {
    if (adjacentSet.has(name) || !info?.path || info.path.length < 3) continue;
    const path = info.path.slice(1);
    if (!adjacentSet.has(path[0]) || path.length > remaining) continue;
    rows.push({
      name,
      distance: path.length,
      isEnemy: destIsEnemy(gameState, name, id),
      path,
    });
  }
  rows.sort((a, b) => a.distance - b.distance || a.name.localeCompare(b.name));
  return rows;
}

export function plotRouteNames(gameState, session, toName, unitDefs) {
  if (!toName) return null;
  const row = plotDestinationRows(gameState, session, unitDefs).find((item) => item.name === toName);
  return row?.path?.length ? row.path.slice() : null;
}

export function plotPaneHtml(overlay, { busy = false } = {}) {
  const steps = (overlay?.stepsNewestFirst || []).map((step) => `
    <button type="button" class="pp-plot-step" data-action="undo-plot" data-move-id="${escapePlotText(step.id)}"${busy ? ' disabled' : ''}>
      <span class="pp-plot-num">${escapePlotText(step.number)}</span>
      <span class="pp-plot-where">${escapePlotText(step.territory)}</span>
    </button>`).join('');
  const options = (overlay?.destinations || []).map((row) => {
    const name = escapePlotText(row.name);
    const attack = row.isEnemy ? ' ⚔ Attack' : '';
    const dist = row.distance > 1 ? ` (${row.distance} spaces)` : '';
    return `<option value="${name}">${name}${attack}${dist}</option>`;
  }).join('');
  return `
    <div class="pp-plot" data-plot-course="1">
      <p class="pp-plot-tally" aria-live="polite">${escapePlotText(overlay?.tallyText || '')}</p>
      <div class="pp-move-destinations">
        <span class="pp-move-label">Move to:</span>
        <select class="pp-dest-dropdown" data-action="select-dest-dropdown" data-plot-move-to="1"${busy ? ' disabled' : ''}>
          <option value="">-- Select destination or click map --</option>
          ${options}
        </select>
      </div>
      <div class="pp-plot-actions">
        <button type="button" class="pp-action-btn" data-action="end-plot"${busy ? ' disabled' : ''}>End Plotting</button>
      </div>
      ${steps ? `<div class="pp-plot-log">${steps}</div>` : ''}
    </div>`;
}

function moveOrders(session, unitDefs, gameState) {
  const units = [];
  const shipIds = [];
  const airSpent = {};
  const landSpent = {};
  const seaSpent = {};
  const airArm = [];
  const from = plotCurrentName(session);
  const steps = session.steps?.length || 0;
  for (const [key, qty] of Object.entries(session.moving || {})) {
    const spent = expectedSpent(session, key);
    if (key.startsWith('ship:')) {
      shipIds.push(key.slice(5));
      continue;
    }
    const type = airSelectionType(key);
    const def = unitDefs?.[type];
    if (!def) continue;
    units.push({ type, quantity: qty, movementUsed: spent });
    if (def.isAir) {
      airSpent[key] = spent;
      airSpent[type] = spent;
      if (steps > 0) airArm.push({ type, quantity: qty, spent, key });
    } else if (def.isSea) {
      seaSpent[type] = spent;
    } else if (def.isLand) {
      landSpent[type] = spent;
    }
  }
  return { units, shipIds, airSpent, landSpent, seaSpent, airArm, from };
}

function armPlottedAir(gameState, from, orders, playerId) {
  const restores = [];
  const stacks = gameState.units?.[from] || [];
  const fail = (error) => {
    for (const row of restores.reverse()) row.undo();
    return { ok: false, error, restore() {} };
  };
  for (const order of orders || []) {
    let need = positive(order.quantity);
    for (const stack of [...stacks]) {
      if (need <= 0) break;
      if (!stack || stack.type !== order.type || stack.owner !== playerId || stack.id || !stack.moved) continue;
      if (order.spent != null && stackSpent(stack) !== Number(order.spent) && !(stackSpent(stack) === 0 && Number(order.spent) === 0)) continue;
      const have = positive(stack.quantity);
      const take = Math.min(have, need);
      if (take <= 0) continue;
      if (take === have) {
        const prevMoved = stack.moved;
        const prevUsed = stack.movementUsed;
        stack.moved = false;
        stack.movementUsed = order.spent;
        restores.push({
          undo() {
            stack.moved = prevMoved;
            if (prevUsed == null) delete stack.movementUsed;
            else stack.movementUsed = prevUsed;
          },
        });
      } else {
        stack.quantity = have - take;
        const created = {
          type: order.type,
          quantity: take,
          owner: playerId,
          moved: false,
          movementUsed: order.spent,
        };
        stacks.push(created);
        restores.push({
          undo() {
            const idx = stacks.indexOf(created);
            if (idx >= 0) stacks.splice(idx, 1);
            stack.quantity = (Number(stack.quantity) || 0) + take;
          },
        });
      }
      need -= take;
    }
    if (need > 0) return fail('Not enough aircraft to keep plotting');
  }
  return {
    ok: true,
    restore() {
      for (const row of restores.reverse()) row.undo();
    },
  };
}

function markAirMoved(gameState, territory, type, playerId, quantity, spent = null) {
  const stacks = gameState.units?.[territory] || [];
  const stampSpent = () => {
    if (spent == null) return;
    let left = positive(quantity);
    for (const stack of stacks) {
      if (left <= 0) break;
      if (!stack || stack.type !== type || stack.owner !== playerId || stack.id || !stack.moved || stack.raid) continue;
      const have = stackSpent(stack);
      if (have > 0 && have !== spent) continue;
      stack.movementUsed = spent;
      left -= positive(stack.quantity);
    }
  };
  const already = stacks.reduce((sum, unit) => {
    if (!(unit?.type === type && unit.owner === playerId && !unit.id && unit.moved)) return sum;
    if (spent != null && stackSpent(unit) > 0 && stackSpent(unit) !== spent) return sum;
    return sum + positive(unit.quantity);
  }, 0);
  let need = positive(quantity) - already;
  if (need <= 0) {
    stampSpent();
    return;
  }
  for (const stack of [...stacks]) {
    if (need <= 0) break;
    if (!stack || stack.type !== type || stack.owner !== playerId || stack.id || stack.moved) continue;
    if (spent != null && stackSpent(stack) > 0 && stackSpent(stack) !== Math.max(0, spent - 1) && stackSpent(stack) !== spent) continue;
    const have = positive(stack.quantity);
    const take = Math.min(have, need);
    if (take <= 0) continue;
    stack.quantity = have - take;
    if (stack.quantity <= 0) {
      const idx = stacks.indexOf(stack);
      if (idx >= 0) stacks.splice(idx, 1);
    }
    const dest = stacks.find((unit) => (
      unit.type === type && unit.owner === playerId && !unit.id && unit.moved && !unit.raid
    ));
    if (dest) {
      dest.quantity += take;
      if (spent != null) dest.movementUsed = spent;
    } else {
      stacks.push({
        type,
        quantity: take,
        owner: playerId,
        moved: true,
        ...(spent != null ? { movementUsed: spent } : {}),
      });
    }
    need -= take;
  }
  stampSpent();
}

function writeAirOrigin(gameState, territory, type, origin, distance, movement) {
  if (!gameState.airUnitOrigins) gameState.airUnitOrigins = {};
  if (distance <= 0) {
    if (gameState.airUnitOrigins[territory]) {
      delete gameState.airUnitOrigins[territory][type];
      if (!Object.keys(gameState.airUnitOrigins[territory]).length) {
        delete gameState.airUnitOrigins[territory];
      }
    }
    return;
  }
  if (!gameState.airUnitOrigins[territory]) gameState.airUnitOrigins[territory] = {};
  gameState.airUnitOrigins[territory][type] = {
    origin,
    distance,
    movement,
  };
}

export function repairPlottedAir(gameState, session, unitDefs) {
  if (!gameState || !session) return;
  const id = playerIdOf(gameState);
  const current = plotCurrentName(session);
  const steps = session.steps?.length || 0;
  for (const [key, qty] of Object.entries(session.moving || {})) {
    if (key.startsWith('ship:')) continue;
    const type = airSelectionType(key);
    const def = unitDefs?.[type];
    if (!def?.isAir) continue;
    if (steps <= 0) {
      const baseline = Number(session.baseline?.[key]) || 0;
      if (baseline > 0) {
        // This session added no steps. The undo restored the movement
        // the stack already had. Do not write a fresh origin over it.
        markAirMoved(gameState, current, type, id, qty, baseline);
      } else {
        writeAirOrigin(gameState, session.origin, type, session.origin, 0, def.movement);
      }
      continue;
    }
    const spent = (Number(session.baseline?.[key]) || 0) + steps;
    writeAirOrigin(gameState, current, type, session.origin, spent, def.movement);
    markAirMoved(gameState, current, type, id, qty, spent);
  }
}

async function defaultMove(gameState, from, to, units, unitDefs, options) {
  return gameState.moveUnits(from, to, units, unitDefs, options);
}

export async function applyPlotStep(gameState, session, toName, unitDefs, moveFn = defaultMove) {
  if (!session || !gameState || !toName) return { success: false, error: 'Nothing to plot' };
  const next = plotNextNames(gameState, session, unitDefs);
  if (!next.includes(toName)) return { success: false, error: 'Not a next step' };
  const orders = moveOrders(session, unitDefs, gameState);
  const id = playerIdOf(gameState);
  const armed = armPlottedAir(gameState, orders.from, orders.airArm, id);
  if (!armed.ok) return { success: false, error: armed.error || 'Not enough aircraft' };
  let result;
  try {
    result = await moveFn(gameState, orders.from, toName, orders.units, unitDefs, {
      plotCourseStep: true,
      airSpent: orders.airSpent,
      landSpent: orders.landSpent,
      seaSpent: orders.seaSpent,
      shipIds: orders.shipIds,
    });
  } catch (err) {
    armed.restore();
    throw err;
  }
  if (!result?.success) {
    armed.restore();
    return result || { success: false, error: 'Move failed' };
  }
  const moveId = gameState.moveHistory?.[gameState.moveHistory.length - 1]?.id || null;
  session.steps.push({
    id: moveId,
    territory: toName,
    number: session.steps.length + 1,
  });
  return {
    success: true,
    id: moveId,
    from: orders.from,
    to: toName,
    units: orders.units,
    paradropLines: result.paradropLines || [],
  };
}

export async function applyPlotRoute(gameState, session, toName, unitDefs, moveFn = defaultMove) {
  const route = plotRouteNames(gameState, session, toName, unitDefs);
  if (!route?.length) return { success: false, error: 'Not a next step' };
  const drop = paradropPlotRows(gameState, session, unitDefs);
  if (drop?.some((row) => row.name === toName)) {
    const orders = moveOrders(session, unitDefs, gameState);
    const result = await moveFn(gameState, orders.from, toName, orders.units, unitDefs, {});
    if (!result?.success) return result || { success: false, error: 'Move failed' };
    const moveId = gameState.moveHistory?.[gameState.moveHistory.length - 1]?.id || null;
    session.steps.push({
      id: moveId,
      territory: toName,
      number: (session.steps?.length || 0) + 1,
    });
    return {
      success: true,
      steps: [{
        id: moveId,
        from: orders.from,
        to: toName,
        units: orders.units,
        paradropLines: result.paradropLines || [],
      }],
      from: orders.from,
      to: toName,
      units: orders.units,
      paradropLines: result.paradropLines || [],
    };
  }
  const applied = [];
  for (const name of route) {
    const step = await applyPlotStep(gameState, session, name, unitDefs, moveFn);
    if (!step?.success) {
      if (!applied.length) return step || { success: false, error: 'Move failed' };
      break;
    }
    applied.push(step);
  }
  const last = applied[applied.length - 1];
  return {
    success: true,
    steps: applied,
    from: applied[0].from,
    to: last.to,
    units: last.units,
  };
}

function renumber(session) {
  session.steps.forEach((step, index) => {
    step.number = index + 1;
  });
}

function persistRepairedPlot(gameState) {
  if (!gameState || (Number(gameState._notifyPauseDepth) || 0) > 0) return;
  gameState._notify?.();
}

export function undoPlotTo(gameState, session, moveId, unitDefs) {
  const history = gameState?.moveHistory || [];
  const index = history.findIndex((move) => move && move.id === moveId);
  if (index < 0) return { success: false, error: 'Move not found' };
  const cascade = cascadeUndoIndexes(history, index);
  const ids = cascade.map((i) => history[i]?.id).filter(Boolean);
  const removed = [];
  const canPause = typeof gameState.pauseNotifications === 'function';
  if (canPause) gameState.pauseNotifications();
  let result = { success: true, undone: 0 };
  try {
    for (const id of ids) {
      const undone = gameState.undoMoveById(id);
      if (!undone?.success) {
        session.steps = session.steps.filter((step) => !removed.includes(step.id));
        renumber(session);
        repairPlottedAir(gameState, session, unitDefs);
        sweepEmptyAirOrigins(gameState);
        result = undone || { success: false, error: 'Undo failed' };
        return result;
      }
      removed.push(id);
    }
    session.steps = session.steps.filter((step) => !ids.includes(step.id));
    renumber(session);
    repairPlottedAir(gameState, session, unitDefs);
    sweepEmptyAirOrigins(gameState);
    result = { success: true, undone: removed.length };
    return result;
  } finally {
    if (canPause) gameState.resumeNotifications();
    else persistRepairedPlot(gameState);
  }
}

export function sweepEmptyAirOrigins(gameState) {
  const book = gameState?.airUnitOrigins;
  if (!book || typeof book !== 'object') return;
  for (const name of Object.keys(book)) {
    const row = book[name];
    if (!row || typeof row !== 'object') {
      delete book[name];
      continue;
    }
    for (const type of Object.keys(row)) {
      const info = row[type];
      if (!info || typeof info !== 'object' || !Object.keys(info).length) delete row[type];
    }
    if (!Object.keys(row).length) delete book[name];
  }
}

export function endPlotSession(gameState, session, unitDefs) {
  if (!session) return;
  if ((session.steps || []).length > 0) repairPlottedAir(gameState, session, unitDefs);
  sweepEmptyAirOrigins(gameState);
  session.active = false;
  persistRepairedPlot(gameState);
}

// Territories the pointer actually entered, in order. A gap that is not
// the next connected territory is not filled with a shorter path, so a
// drag can steer through Mongolia instead of the shortest route.
export function plotDragSteps(gameState, session, crossed) {
  const steps = [];
  let cursor = plotCurrentName(session);
  if (!cursor) return steps;
  for (const name of crossed || []) {
    if (!name || name === cursor) continue;
    const connections = gameState?.getConnections?.(cursor)
      || gameState?.territoryByName?.[cursor]?.connections
      || [];
    if (!connections.includes(name)) break;
    steps.push(name);
    cursor = name;
  }
  return steps;
}

export async function applyPlotCrossings(gameState, session, crossed, unitDefs, moveFn = defaultMove) {
  const route = plotDragSteps(gameState, session, crossed);
  if (!route.length) return { success: false, error: 'Not a next step' };
  const applied = [];
  for (const name of route) {
    const step = await applyPlotStep(gameState, session, name, unitDefs, moveFn);
    if (!step?.success) {
      if (!applied.length) return step || { success: false, error: 'Move failed' };
      break;
    }
    applied.push(step);
  }
  const last = applied[applied.length - 1];
  return {
    success: true,
    steps: applied,
    from: applied[0].from,
    to: last.to,
    units: last.units,
  };
}

// Bottom-anchored phone peek. Heights match the 44px plot controls and the
// phase bar. A control that would sit above the screen or past the bottom fails.
export function phonePlotViewportBoxes({
  viewportWidth = 390,
  viewportHeight = 844,
  mode = 'offer',
  steps = 0,
} = {}) {
  const padBottom = 28;
  const endPhase = 52;
  const control = 44;
  const tally = 24;
  const gap = 6;
  let top = viewportHeight - padBottom;
  const boxes = [];
  const add = (name, height) => {
    top -= height;
    boxes.push({
      name,
      top,
      height,
      left: 8,
      width: Math.max(0, viewportWidth - 16),
    });
    top -= gap;
  };
  add('end-phase', endPhase);
  if (mode === 'plotting') {
    for (let i = 0; i < steps; i += 1) add(`step-${i}`, control);
    add('end-plot', control);
    add('move-to', control);
    add('tally', tally);
  } else {
    add('plot-course', control);
  }
  return boxes;
}

export function reconcilePlotSteps(session, history) {
  if (!session) return false;
  const ids = new Set((history || []).map((move) => move?.id).filter(Boolean));
  const before = session.steps.length;
  session.steps = session.steps.filter((step) => ids.has(step.id));
  if (session.steps.length === before) return false;
  renumber(session);
  return true;
}

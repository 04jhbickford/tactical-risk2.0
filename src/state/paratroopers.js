// Battle Sphere Paratroopers. One bomber carries one infantry.
// Combat Move drops it in the first hostile land territory.
// Non-Combat Move carries it to a friendly land territory when neither
// unit moved in Combat Move, and the path does not enter hostile land.
// The only extra field on the synced doc is paradropTurn, on the
// carrying bomber and the carried infantry, cleared at turn end.

import { hasLegalAirLandingFrom, wasFriendlyAtTurnStart } from './airLanding.js';
import { battleSphereEnabled } from './battleSphere.js';
import { playerHasTech } from './techStats.js';

export const PARATROOPERS = 'paratroopers';
export const PARADROP_FLAG = 'paradropTurn';

export const BATTLE_SPHERE_PARATROOPERS_TECH = Object.freeze({
  [PARATROOPERS]: Object.freeze({
    name: 'Paratroopers',
    description: 'Each bomber carries one infantry into the first hostile territory, or to a friendly territory in non-combat if neither has moved',
  }),
});

export function playerHasParatroopers(gameState, playerId) {
  if (!battleSphereEnabled(gameState?.gameOptions)) return false;
  return playerHasTech(gameState, playerId, PARATROOPERS);
}

export function paradropLogLine(ownerName, territory) {
  return `Paratroopers: ${String(ownerName || 'Player')} drops 1 infantry into ${String(territory || '')}`;
}

export function isHostileLand(gameState, name, playerId) {
  const zone = gameState?.territoryByName?.[name];
  if (!zone || zone.isWater || zone.impassable) return false;
  const owner = gameState.getOwner?.(name);
  if (!owner || !playerId || owner === playerId) return false;
  if (gameState.areAllies?.(playerId, owner)) return false;
  return true;
}

export function isFriendlyLand(gameState, name, playerId) {
  const zone = gameState?.territoryByName?.[name];
  if (!zone || zone.isWater || zone.impassable || !playerId) return false;
  const owner = gameState.getOwner?.(name);
  if (!owner) return false;
  return owner === playerId || !!gameState.areAllies?.(playerId, owner);
}

export function bomberRange(gameState, playerId, unitDefs) {
  const base = Number(unitDefs?.bomber?.movement) || 6;
  return base + (gameState?.hasTech?.(playerId, 'longRangeAircraft') ? 2 : 0);
}

export function adjacentFriendlyLand(gameState, territory, playerId) {
  const names = gameState?.territoryByName?.[territory]?.connections || [];
  const out = [];
  for (const name of names) {
    if (isFriendlyLand(gameState, name, playerId)) out.push(name);
  }
  return out;
}

function unitCounts(units) {
  let bombers = 0;
  let infantry = 0;
  let other = 0;
  for (const unit of units || []) {
    const n = Math.max(0, Math.floor(Number(unit?.quantity) || 0));
    if (n <= 0 || !unit?.type) continue;
    if (unit.type === 'bomber') bombers += n;
    else if (unit.type === 'infantry') infantry += n;
    else other += n;
  }
  return { bombers, infantry, other };
}

// Bombers and infantry only, at least one of each. Anything else is not a drop.
export function pureParadropSelection(units) {
  const counts = unitCounts(units);
  if (counts.other > 0 || counts.bombers <= 0 || counts.infantry <= 0) return null;
  return counts;
}

export function paradropBlocksRaid(gameState, player, units) {
  if (!player || player.isAI) return false;
  if (!playerHasParatroopers(gameState, player.id)) return false;
  return !!pureParadropSelection(units);
}

// Shortest path that never leaves a hostile land territory. Sea, friendly
// land, and unowned land are crossed. A hostile land territory is a stop:
// it is recorded, and the search does not continue past it. The player
// chooses among those stops. Distance is this path's length, not the
// overall shortest flight.
export function cleanParadropPaths(gameState, from, playerId, range) {
  const limit = Math.max(0, Math.floor(Number(range) || 0));
  const best = new Map();
  if (!gameState || !from || limit <= 0) return best;
  const visited = new Set([from]);
  const queue = [{ name: from, distance: 0, path: [from] }];
  while (queue.length) {
    const { name, distance, path } = queue.shift();
    if (distance >= limit) continue;
    if (name !== from && isHostileLand(gameState, name, playerId)) continue;
    const nexts = typeof gameState.getConnections === 'function'
      ? gameState.getConnections(name)
      : (gameState.territoryByName?.[name]?.connections || []);
    for (const next of nexts || []) {
      if (!next || visited.has(next)) continue;
      visited.add(next);
      const stepPath = path.concat(next);
      const stepDistance = distance + 1;
      best.set(next, { distance: stepDistance, path: stepPath });
      queue.push({ name: next, distance: stepDistance, path: stepPath });
    }
  }
  return best;
}

// Non-combat carry. Hostile land is recorded and not crossed. Sea,
// friendly land, and unowned land are crossed. The destination list is
// friendly land the bomber may end on.
export function cleanNcmCarryPaths(gameState, from, playerId, range) {
  const limit = Math.max(0, Math.floor(Number(range) || 0));
  const best = new Map();
  if (!gameState || !from || limit <= 0) return best;
  const visited = new Set([from]);
  const queue = [{ name: from, distance: 0, path: [from] }];
  while (queue.length) {
    const { name, distance, path } = queue.shift();
    if (distance >= limit) continue;
    if (name !== from && isHostileLand(gameState, name, playerId)) continue;
    const nexts = typeof gameState.getConnections === 'function'
      ? gameState.getConnections(name)
      : (gameState.territoryByName?.[name]?.connections || []);
    for (const next of nexts || []) {
      if (!next || visited.has(next)) continue;
      const zone = gameState.territoryByName?.[next];
      if (zone?.impassable) continue;
      visited.add(next);
      const stepPath = path.concat(next);
      const stepDistance = distance + 1;
      best.set(next, { distance: stepDistance, path: stepPath });
      if (isHostileLand(gameState, next, playerId)) continue;
      queue.push({ name: next, distance: stepDistance, path: stepPath });
    }
  }
  return best;
}

export function listNcmParadropDestinations(gameState, from, playerId, unitDefs) {
  const range = bomberRange(gameState, playerId, unitDefs);
  const paths = cleanNcmCarryPaths(gameState, from, playerId, range);
  const out = [];
  for (const [name, info] of paths) {
    if (!isFriendlyLand(gameState, name, playerId)) continue;
    if (!wasFriendlyAtTurnStart(gameState, name, playerId)) continue;
    out.push({
      name,
      distance: info.distance,
      path: info.path.slice(),
      via: 'paradrop',
    });
  }
  out.sort((a, b) => a.distance - b.distance || a.name.localeCompare(b.name));
  return out;
}

export function listParadropDestinations(gameState, from, playerId, unitDefs) {
  const range = bomberRange(gameState, playerId, unitDefs);
  const paths = cleanParadropPaths(gameState, from, playerId, range);
  const out = [];
  for (const [name, info] of paths) {
    if (!isHostileLand(gameState, name, playerId)) continue;
    const distance = info.distance;
    const remaining = range - distance;
    if (!hasLegalAirLandingFrom(gameState, name, remaining, 'bomber', unitDefs, playerId)) continue;
    out.push({
      name,
      distance,
      path: info.path.slice(),
      via: 'paradrop',
    });
  }
  out.sort((a, b) => a.distance - b.distance || a.name.localeCompare(b.name));
  return out;
}

// The live client keeps unit definitions on the panels, not on the game.
// These are the land types in data/units.json, used only when a type has
// no definition on the game. Factory is a building, not a land attacker.
const LAND_TYPES = new Set([
  'infantry', 'mechanizedInfantry', 'armour', 'artillery', 'aaGun', 'garrison',
]);

function isLandAttacker(unit, defs) {
  if (!unit || unit.type === 'factory') return false;
  const def = defs?.[unit.type];
  if (def) return !!def.isLand && !def.isBuilding;
  return LAND_TYPES.has(unit.type);
}

// Extra retreat lands are offered only when every land attacker this
// player still has in the battle was dropped. Other land attackers keep
// the ordinary origin retreat, and the dropped infantry goes with them.
export function paradropRetreatApplies(gameState, territory, playerId) {
  if (!gameState || !territory || !playerId) return false;
  const defs = gameState._unitDefs || gameState.unitDefs || {};
  let land = 0;
  let dropped = 0;
  for (const unit of gameState.units?.[territory] || []) {
    if (!unit || unit.owner !== playerId) continue;
    const n = Math.max(0, Math.floor(Number(unit.quantity) || 0));
    if (n <= 0 || !isLandAttacker(unit, defs)) continue;
    land += n;
    if (unit.type === 'infantry' && unit.paradropTurn) dropped += n;
  }
  return land > 0 && land === dropped;
}

function stackMovedThisTurn(gameState, from, stack) {
  if (!stack) return true;
  if (stack.moved || stack.paradropTurn) return true;
  if ((Number(stack.movementUsed) || 0) > 0) return true;
  if (stack.type !== 'bomber') return false;
  const zone = gameState?.territoryByName?.[from];
  const friendly = zone && !zone.isWater && wasFriendlyAtTurnStart(gameState, from, stack.owner);
  if (friendly) return false;
  const spent = Number(gameState?.airUnitOrigins?.[from]?.bomber?.distance) || 0;
  return spent > 0 && spent < 999;
}

function carryStacks(gameState, from, playerId, type) {
  let unmoved = 0;
  let moved = 0;
  for (const stack of gameState?.units?.[from] || []) {
    if (stack?.type !== type || stack.owner !== playerId || stack.id) continue;
    const n = Math.max(0, Math.floor(Number(stack.quantity) || 0));
    if (n <= 0) continue;
    if (stackMovedThisTurn(gameState, from, stack)) moved += n;
    else unmoved += n;
  }
  return { unmoved, moved };
}

function unmovedInfantry(gameState, from, playerId) {
  return carryStacks(gameState, from, playerId, 'infantry');
}

export function ncmCarryReady(gameState, from, playerId, counts) {
  if (!counts) return false;
  const infantry = carryStacks(gameState, from, playerId, 'infantry');
  const bombers = carryStacks(gameState, from, playerId, 'bomber');
  return infantry.unmoved >= counts.infantry && bombers.unmoved >= counts.bombers;
}

// none: not a paradrop attempt, so the caller keeps the normal move.
// refuse: it is an attempt and the whole move is illegal.
// drop: bomber and infantry both go to the first hostile land territory.
function classifyCombatParadrop({ gameState, playerId, from, to, unitDefs, counts }) {
  const have = unmovedInfantry(gameState, from, playerId);
  if (have.unmoved < counts.infantry) {
    if (have.moved > 0) return { kind: 'refuse', error: 'Infantry has already moved' };
    return { kind: 'refuse', error: 'Infantry must start with the bomber' };
  }
  const zone = gameState?.territoryByName?.[to];
  if (!zone || zone.isWater || !isHostileLand(gameState, to, playerId)) {
    return { kind: 'refuse', error: 'Paratroopers drop only in a hostile territory' };
  }
  const dest = listParadropDestinations(gameState, from, playerId, unitDefs)
    .find((row) => row.name === to);
  if (!dest) {
    return { kind: 'refuse', error: 'Paratroopers stop in the first hostile territory' };
  }
  return {
    kind: 'drop',
    bombers: counts.bombers,
    infantry: counts.infantry,
    distance: dest.distance,
    path: dest.path,
  };
}

function classifyNcmParadrop({ gameState, playerId, from, to, unitDefs, counts }) {
  const infantry = carryStacks(gameState, from, playerId, 'infantry');
  if (infantry.unmoved < counts.infantry) {
    if (infantry.moved > 0) return { kind: 'refuse', error: 'Infantry has already moved' };
    return { kind: 'refuse', error: 'Infantry must start with the bomber' };
  }
  const bombers = carryStacks(gameState, from, playerId, 'bomber');
  if (bombers.unmoved < counts.bombers) {
    if (bombers.moved > 0) return { kind: 'refuse', error: 'Bomber has already moved' };
    return { kind: 'refuse', error: 'Bomber must start with the infantry' };
  }
  const zone = gameState?.territoryByName?.[to];
  if (!zone || zone.isWater || isHostileLand(gameState, to, playerId) || !isFriendlyLand(gameState, to, playerId)) {
    return { kind: 'refuse', error: 'Paratroopers land only in a friendly territory' };
  }
  const dest = listNcmParadropDestinations(gameState, from, playerId, unitDefs)
    .find((row) => row.name === to);
  if (!dest) {
    return { kind: 'refuse', error: 'Paratroopers cannot cross hostile land' };
  }
  return {
    kind: 'drop',
    bombers: counts.bombers,
    infantry: counts.infantry,
    distance: dest.distance,
    path: dest.path,
  };
}

// none: not a paradrop attempt, so the caller keeps the normal move.
// refuse: it is an attempt and the whole move is illegal.
// drop: bomber and infantry both go to the destination.
export function classifyParadropMove({
  gameState,
  playerId,
  isCombatMove = false,
  isNonCombatMove = false,
  units = [],
  from = '',
  to = '',
  unitDefs = {},
} = {}) {
  if ((!isCombatMove && !isNonCombatMove) || !playerHasParatroopers(gameState, playerId)) {
    return { kind: 'none' };
  }
  const counts = pureParadropSelection(units);
  if (!counts) return { kind: 'none' };
  if (counts.infantry > counts.bombers) {
    return { kind: 'refuse', error: 'A bomber carries one infantry' };
  }
  const args = { gameState, playerId, from, to, unitDefs, counts };
  return isCombatMove ? classifyCombatParadrop(args) : classifyNcmParadrop(args);
}

export function clearParadropForTurnEnd(units) {
  let cleared = 0;
  for (const stacks of Object.values(units || {})) {
    for (const unit of stacks || []) {
      if (!unit?.paradropTurn) continue;
      delete unit.paradropTurn;
      cleared += Math.max(0, Math.floor(Number(unit.quantity) || 0));
    }
  }
  return cleared;
}

export function paradropBomberCount(stacks) {
  let n = 0;
  for (const unit of stacks || []) {
    if (unit?.type !== 'bomber' || !unit.paradropTurn) continue;
    n += Math.max(0, Math.floor(Number(unit.quantity) || 0));
  }
  return n;
}

export function removeParadropInfantry(stacks, count) {
  let left = Math.max(0, Math.floor(Number(count) || 0));
  let removed = 0;
  for (const unit of stacks || []) {
    if (left <= 0) break;
    if (unit?.type !== 'infantry' || !unit.paradropTurn) continue;
    const qty = Math.max(0, Math.floor(Number(unit.quantity) || 0));
    const take = Math.min(qty, left);
    if (take <= 0) continue;
    unit.quantity = qty - take;
    left -= take;
    removed += take;
  }
  return removed;
}

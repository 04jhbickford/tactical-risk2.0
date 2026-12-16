// Battle Sphere Paratroopers. One bomber carries one infantry during
// Combat Move and must drop it in the first hostile land territory.
// The only extra field on the synced doc is paradropTurn, on the
// carrying bomber and the dropped infantry, cleared at turn end.

import { hasLegalAirLandingFrom } from './airLanding.js';
import { battleSphereEnabled } from './battleSphere.js';
import { playerHasTech } from './techStats.js';

export const PARATROOPERS = 'paratroopers';
export const PARADROP_FLAG = 'paradropTurn';

export const BATTLE_SPHERE_PARATROOPERS_TECH = Object.freeze({
  [PARATROOPERS]: Object.freeze({
    name: 'Paratroopers',
    description: 'Each bomber drops one infantry in the first hostile territory and cannot raid that turn',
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

export function listParadropDestinations(gameState, from, playerId, unitDefs) {
  const range = bomberRange(gameState, playerId, unitDefs);
  const reachable = gameState?.getReachableTerritoriesForAir?.(from, range, playerId, true);
  const out = [];
  if (!reachable) return out;
  for (const [name, info] of reachable) {
    const path = Array.isArray(info?.path) ? info.path : [];
    let first = null;
    for (const step of path) {
      if (isHostileLand(gameState, step, playerId)) {
        first = step;
        break;
      }
    }
    if (first !== name) continue;
    const distance = Number(info?.distance) || Math.max(0, path.length - 1);
    const remaining = range - distance;
    if (!hasLegalAirLandingFrom(gameState, name, remaining, 'bomber', unitDefs, playerId)) continue;
    out.push({
      name,
      distance,
      path: path.slice(),
      via: 'paradrop',
    });
  }
  out.sort((a, b) => a.distance - b.distance || a.name.localeCompare(b.name));
  return out;
}

function unmovedInfantry(gameState, from, playerId) {
  let unmoved = 0;
  let moved = 0;
  for (const stack of gameState?.units?.[from] || []) {
    if (stack?.type !== 'infantry' || stack.owner !== playerId || stack.id) continue;
    const n = Math.max(0, Math.floor(Number(stack.quantity) || 0));
    if (stack.moved) moved += n;
    else unmoved += n;
  }
  return { unmoved, moved };
}

// none: not a paradrop attempt, so the caller keeps the normal move.
// refuse: it is an attempt and the whole move is illegal.
// drop: bomber and infantry both go to the first hostile land territory.
export function classifyParadropMove({
  gameState,
  playerId,
  isCombatMove = false,
  units = [],
  from = '',
  to = '',
  unitDefs = {},
} = {}) {
  if (!isCombatMove || !playerHasParatroopers(gameState, playerId)) return { kind: 'none' };
  const counts = pureParadropSelection(units);
  if (!counts) return { kind: 'none' };
  if (counts.infantry > counts.bombers) {
    return { kind: 'refuse', error: 'A bomber carries one infantry' };
  }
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

export function stampParadropStacks(stacks, owner, type, qty) {
  let left = Math.max(0, Math.floor(Number(qty) || 0));
  for (const unit of stacks || []) {
    if (left <= 0) break;
    if (!unit || unit.type !== type || unit.owner !== owner || unit.id || !unit.moved) continue;
    const n = Math.max(0, Math.floor(Number(unit.quantity) || 0));
    if (n <= 0) continue;
    unit.paradropTurn = true;
    left -= n;
  }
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

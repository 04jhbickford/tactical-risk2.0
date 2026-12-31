// Core In-Game AI Gameplay Strategies. Every difficulty uses these.
// Difficulty still sets attack ratio, attack cap, and garrison habits.

export const CORE_STRATEGY_FOLLOW_LINE = 'Follows Core In-Game AI Gameplay Strategies';

export const CORE_STRATEGY_IDS = Object.freeze([
  'setupCapitalDefense',
  'defendCapital',
  'recaptureCapital',
  'claimContinents',
  'denyContinents',
  'repairFactories',
  'protectExpensiveUnits',
]);

export const LARGE_FORCE_POWER = 6;

export function isLargeForce(power, ownDefense = 0) {
  const force = Number(power) || 0;
  const defense = Number(ownDefense) || 0;
  if (force <= 0) return false;
  if (force >= LARGE_FORCE_POWER) return true;
  return defense > 0 && force >= defense;
}

export function landNeighborsOf(gameState, name) {
  return (gameState?.getConnections?.(name) || []).filter((next) => {
    const territory = gameState.territoryByName?.[next]
      || gameState.territories?.find((row) => row.name === next);
    return !!(territory && !territory.isWater);
  });
}

export function territoriesWithinLandSteps(gameState, origin, steps) {
  const limit = Math.max(0, Number(steps) || 0);
  const seen = new Map([[origin, 0]]);
  const queue = [origin];
  while (queue.length) {
    const current = queue.shift();
    const dist = seen.get(current);
    if (dist >= limit) continue;
    for (const next of landNeighborsOf(gameState, current)) {
      if (seen.has(next)) continue;
      seen.set(next, dist + 1);
      queue.push(next);
    }
  }
  seen.delete(origin);
  return seen;
}

export function enemyAttackPower(gameState, territory, playerId, calculatePower) {
  const owner = gameState.getOwner?.(territory);
  if (!owner || owner === playerId) return 0;
  if (gameState.areAllies?.(playerId, owner)) return 0;
  const units = gameState.units?.[territory] || [];
  return calculatePower(units.filter((unit) => unit.owner === owner), true);
}

export function capitalDefensePower(gameState, capital, playerId, calculatePower) {
  const units = (gameState.units?.[capital] || []).filter((unit) => unit.owner === playerId);
  return calculatePower(units, false);
}

// Enemy stacks one or two land steps from the capital.
export function capitalApproachThreats(gameState, playerId, capital, calculatePower) {
  if (!gameState || !playerId || !capital) {
    return { totalPower: 0, largePower: 0, adjacent: [], nearby: [], largeNearby: false };
  }
  const ownDefense = capitalDefensePower(gameState, capital, playerId, calculatePower);
  const reach = territoriesWithinLandSteps(gameState, capital, 2);
  const adjacent = [];
  const nearby = [];
  let totalPower = 0;
  let largePower = 0;
  for (const [name, dist] of reach.entries()) {
    const power = enemyAttackPower(gameState, name, playerId, calculatePower);
    if (power <= 0) continue;
    const row = { territory: name, owner: gameState.getOwner(name), power, dist };
    nearby.push(row);
    totalPower += power;
    if (dist === 1) adjacent.push(row);
    if (isLargeForce(power, ownDefense)) largePower += power;
  }
  return {
    totalPower,
    largePower,
    adjacent,
    nearby,
    largeNearby: largePower > 0,
    ownDefense,
  };
}

export function capitalIsLost(gameState, playerId, capital) {
  if (!capital) return false;
  const owner = gameState.getOwner?.(capital);
  return !!owner && owner !== playerId && !gameState.areAllies?.(playerId, owner);
}

export function pickStrafeTarget(approach) {
  const adjacent = approach?.adjacent || [];
  const large = adjacent.filter((row) => isLargeForce(row.power, approach.ownDefense));
  if (!large.length) return null;
  large.sort((a, b) => b.power - a.power);
  return large[0];
}

// A strafe is legal when capital land units can attack the adjacent stack
// and the capital stays a retreat destination. Skip a fight that cannot
// survive the opening round with anyone left to walk home.
export function strafeIsLegal({
  capitalPower,
  enemyPower,
  canRetreatToCapital,
} = {}) {
  if (!canRetreatToCapital) return false;
  const attack = Number(capitalPower) || 0;
  const defense = Number(enemyPower) || 0;
  if (attack <= 0) return false;
  if (defense <= 0) return false;
  return attack * 2 >= defense;
}

function unitQty(unit) {
  const raw = unit?.quantity;
  if (raw == null) return 1;
  return Math.max(0, Number(raw) || 0);
}

function stackPower(units, unitDefs, attack) {
  let power = 0;
  for (const unit of units || []) {
    const def = unitDefs?.[unit?.type];
    if (!def) continue;
    const qty = unitQty(unit);
    if (qty <= 0) continue;
    power += (attack ? (Number(def.attack) || 0) : (Number(def.defense) || 0)) * qty;
    for (const nested of [...(unit.aircraft || []), ...(unit.cargo || [])]) {
      const nestedDef = unitDefs?.[nested?.type];
      if (!nestedDef) continue;
      const nestedQty = unitQty(nested);
      if (nestedQty <= 0) continue;
      power += (attack ? (Number(nestedDef.attack) || 0) : (Number(nestedDef.defense) || 0)) * nestedQty;
    }
  }
  return power;
}

function isEnemyOwner(gameState, playerId, owner) {
  if (!owner || owner === playerId) return false;
  if (gameState.areAllies?.(playerId, owner)) return false;
  return true;
}

function territoryInfo(gameState, name) {
  return gameState?.territoryByName?.[name]
    || gameState?.territories?.find((row) => row.name === name)
    || null;
}

function anyStepsFrom(gameState, origin, limit) {
  const cap = Math.max(0, Number(limit) || 0);
  const seen = new Map([[origin, 0]]);
  const queue = [origin];
  while (queue.length) {
    const current = queue.shift();
    const dist = seen.get(current);
    if (dist >= cap) continue;
    for (const next of gameState.getConnections?.(current) || []) {
      if (seen.has(next)) continue;
      seen.set(next, dist + 1);
      queue.push(next);
    }
  }
  seen.delete(origin);
  return seen;
}

function landUnitCanReachCapital(gameState, from, capital, movement) {
  const range = Math.max(0, Number(movement) || 0);
  if (range <= 0) return false;
  if (from === capital) return false;
  const steps = territoriesWithinLandSteps(gameState, capital, range);
  return steps.has(from);
}

function airCanReachCapital(gameState, from, capital, movement) {
  const range = Math.max(0, Number(movement) || 0);
  if (range <= 0 || !from || !capital) return false;
  if (typeof gameState.canAirUnitReach === 'function') {
    return gameState.canAirUnitReach(from, capital, range);
  }
  return anyStepsFrom(gameState, capital, range).has(from);
}

function remainingPoolAttack(gameState, opponentId, unitDefs) {
  const pool = gameState.getUnitsToPlace?.(opponentId)
    || gameState.unitsToPlace?.[opponentId]
    || [];
  let power = 0;
  for (const row of pool) {
    const def = unitDefs?.[row?.type];
    if (!def || def.isSea || def.isBuilding) continue;
    const qty = Math.max(0, Number(row.quantity) || 0);
    power += (Number(def.attack) || 0) * qty;
  }
  return power;
}

function opponentOwnsLandInReach(gameState, opponentId, reach) {
  for (const name of reach.keys()) {
    if (gameState.getOwner?.(name) === opponentId) return true;
  }
  return false;
}

// First-turn attack that can hit the capital: land units whose movement
// covers the land steps, air that can fly there, ships that can bombard
// or unload from an adjacent sea, and unplaced land/air still in an
// opponent tray when that opponent already owns land in reach.
export function firstTurnCapitalThreat(gameState, playerId, capital, unitDefs) {
  if (!gameState || !playerId || !capital) {
    return { attackPower: 0, sources: [] };
  }
  const sources = [];
  let attackPower = 0;
  const landReach = territoriesWithinLandSteps(gameState, capital, 2);
  const seas = (gameState.getConnections?.(capital) || []).filter((name) => territoryInfo(gameState, name)?.isWater);

  const add = (power, row) => {
    if (!(power > 0)) return;
    attackPower += power;
    sources.push({ ...row, power });
  };

  for (const [name, dist] of landReach.entries()) {
    const owner = gameState.getOwner?.(name);
    const stacks = gameState.units?.[name] || [];
    for (const unit of stacks) {
      if (!isEnemyOwner(gameState, playerId, unit.owner)) continue;
      const def = unitDefs?.[unit.type];
      if (!def) continue;
      const qty = unitQty(unit);
      if (qty <= 0) continue;
      if (def.isAir) {
        if (airCanReachCapital(gameState, name, capital, def.movement)) {
          add((Number(def.attack) || 0) * qty, { territory: name, owner: unit.owner, type: unit.type, dist, kind: 'air' });
        }
        continue;
      }
      if (def.isLand && landUnitCanReachCapital(gameState, name, capital, def.movement)) {
        add((Number(def.attack) || 0) * qty, { territory: name, owner: unit.owner, type: unit.type, dist, kind: 'land' });
      }
    }
  }

  for (const sea of seas) {
    const stacks = gameState.units?.[sea] || [];
    for (const unit of stacks) {
      if (!isEnemyOwner(gameState, playerId, unit.owner)) continue;
      const def = unitDefs?.[unit.type];
      if (!def) continue;
      const qty = unitQty(unit);
      if (qty <= 0) continue;
      if (unit.type === 'cruiser' || unit.type === 'battleship') {
        add((Number(def.attack) || 0) * qty, { territory: sea, owner: unit.owner, type: unit.type, dist: 1, kind: 'naval' });
      }
      for (const cargo of unit.cargo || []) {
        const cargoDef = unitDefs?.[cargo?.type];
        if (!cargoDef) continue;
        add((Number(cargoDef.attack) || 0) * unitQty(cargo), {
          territory: sea, owner: cargo.owner || unit.owner, type: cargo.type, dist: 1, kind: 'amphib',
        });
      }
      for (const air of unit.aircraft || []) {
        const airDef = unitDefs?.[air?.type];
        if (!airDef) continue;
        if (airCanReachCapital(gameState, sea, capital, airDef.movement)) {
          add((Number(airDef.attack) || 0) * unitQty(air), {
            territory: sea, owner: air.owner || unit.owner, type: air.type, dist: 1, kind: 'air',
          });
        }
      }
    }
  }

  for (const [from, stacks] of Object.entries(gameState.units || {})) {
    if (landReach.has(from) || seas.includes(from) || from === capital) continue;
    const info = territoryInfo(gameState, from);
    for (const unit of stacks || []) {
      if (!isEnemyOwner(gameState, playerId, unit.owner)) continue;
      const def = unitDefs?.[unit.type];
      if (!def?.isAir) continue;
      const qty = unitQty(unit);
      if (qty <= 0) continue;
      if (airCanReachCapital(gameState, from, capital, def.movement)) {
        add((Number(def.attack) || 0) * qty, {
          territory: from, owner: unit.owner, type: unit.type, dist: info?.isWater ? 1 : 3, kind: 'air',
        });
      }
    }
  }

  const opponents = new Set();
  for (const player of gameState.players || []) {
    if (player?.id && isEnemyOwner(gameState, playerId, player.id)) opponents.add(player.id);
  }
  for (const opponentId of opponents) {
    if (!opponentOwnsLandInReach(gameState, opponentId, landReach)) continue;
    const remaining = remainingPoolAttack(gameState, opponentId, unitDefs);
    add(remaining, { territory: null, owner: opponentId, type: 'unplaced', dist: 1, kind: 'unplaced' });
  }

  return { attackPower, sources };
}

export function capitalDefensePowerFromDefs(gameState, capital, playerId, unitDefs) {
  const units = (gameState?.units?.[capital] || []).filter((unit) => unit.owner === playerId);
  return stackPower(units, unitDefs, false);
}

export function capitalNeedsSetupDefense(gameState, playerId, capital, unitDefs) {
  const threat = firstTurnCapitalThreat(gameState, playerId, capital, unitDefs);
  const defense = capitalDefensePowerFromDefs(gameState, capital, playerId, unitDefs);
  return {
    threat: threat.attackPower,
    defense,
    needed: threat.attackPower > 0 && defense <= threat.attackPower,
  };
}

// Strategy 7. Expensive stacks keep cheap fodder: infantry on land,
// destroyers or submarines at sea. Capital defence still runs first.
export const CHEAP_LAND_FODDER = Object.freeze(['infantry']);
export const EXPENSIVE_LAND_UNITS = Object.freeze([
  'armour', 'artillery', 'mechanizedInfantry', 'fighter', 'bomber', 'tacticalBomber',
]);
export const CHEAP_SEA_ESCORTS = Object.freeze(['destroyer', 'submarine']);
export const EXPENSIVE_SEA_UNITS = Object.freeze([
  'carrier', 'battleship', 'cruiser', 'transport',
]);

function ownedQuantity(gameState, name, playerId, types) {
  const wanted = new Set(types);
  let total = 0;
  for (const unit of gameState?.units?.[name] || []) {
    if (unit?.owner !== playerId || !wanted.has(unit.type)) continue;
    total += unitQty(unit);
  }
  return total;
}

// Non-Combat Move can send a cheap unit only when it still has movement.
// A combat hop sets moved, and moveUnits then refuses that stack.
function unitCanStillMove(unit) {
  if (!unit || unitQty(unit) <= 0) return false;
  if (unit.moved) return false;
  return true;
}

function movableQuantity(gameState, name, playerId, types) {
  const wanted = new Set(types);
  let total = 0;
  for (const unit of gameState?.units?.[name] || []) {
    if (unit?.owner !== playerId || !wanted.has(unit.type)) continue;
    if (!unitCanStillMove(unit)) continue;
    total += unitQty(unit);
  }
  return total;
}

export function landStackNeedsScreen(gameState, name, playerId) {
  return ownedQuantity(gameState, name, playerId, EXPENSIVE_LAND_UNITS) > 0
    && ownedQuantity(gameState, name, playerId, CHEAP_LAND_FODDER) < 1;
}

export function seaStackNeedsEscort(gameState, name, playerId) {
  return ownedQuantity(gameState, name, playerId, EXPENSIVE_SEA_UNITS) > 0
    && ownedQuantity(gameState, name, playerId, CHEAP_SEA_ESCORTS) < 1;
}

function spareInfantry(gameState, name, playerId, capital, capitalThreatened) {
  const infantry = ownedQuantity(gameState, name, playerId, CHEAP_LAND_FODDER);
  const movable = movableQuantity(gameState, name, playerId, CHEAP_LAND_FODDER);
  if (movable < 1) return 0;
  let keep = ownedQuantity(gameState, name, playerId, EXPENSIVE_LAND_UNITS) > 0 ? 1 : 0;
  if (capitalThreatened && name === capital) keep = Math.max(keep, 1);
  return Math.max(0, Math.min(movable, infantry - keep));
}

function spareEscort(gameState, name, playerId) {
  const escort = ownedQuantity(gameState, name, playerId, CHEAP_SEA_ESCORTS);
  const movable = movableQuantity(gameState, name, playerId, CHEAP_SEA_ESCORTS);
  if (movable < 1) return 0;
  const keep = ownedQuantity(gameState, name, playerId, EXPENSIVE_SEA_UNITS) > 0 ? 1 : 0;
  return Math.max(0, Math.min(movable, escort - keep));
}

function moveKey(step) {
  const unit = step?.units?.[0] || {};
  return `${step?.from || ''}|${step?.to || ''}|${unit.type || ''}`;
}

function connectionNames(gameState, name) {
  return gameState?.getConnections?.(name)
    || gameState?.territoryByName?.[name]?.connections
    || [];
}

// Moves that put cheap screens back with expensive stacks. Capital
// infantry stays put while the capital still needs defence.
export function planProtectExpensiveStacks(gameState, playerId, {
  capital = null,
  capitalThreatened = false,
  exclude = null,
} = {}) {
  const moves = [];
  if (!gameState || !playerId) return moves;
  const blocked = exclude instanceof Set ? exclude : new Set(exclude || []);

  for (const territory of gameState.territories || []) {
    if (!territory || territory.isWater) continue;
    if (gameState.getOwner?.(territory.name) !== playerId) continue;
    if (!landStackNeedsScreen(gameState, territory.name, playerId)) continue;

    let screened = false;
    for (const from of connectionNames(gameState, territory.name)) {
      const info = territoryInfo(gameState, from);
      if (!info || info.isWater) continue;
      if (gameState.getOwner?.(from) !== playerId) continue;
      if (spareInfantry(gameState, from, playerId, capital, capitalThreatened) < 1) continue;
      const step = {
        from,
        to: territory.name,
        units: [{ type: 'infantry', quantity: 1 }],
      };
      if (blocked.has(moveKey(step))) continue;
      moves.push(step);
      screened = true;
      break;
    }
    if (screened) continue;

    const airHere = movableQuantity(gameState, territory.name, playerId, ['fighter', 'bomber', 'tacticalBomber']);
    if (airHere < 1) continue;
    for (const dest of gameState.territories || []) {
      if (!dest || dest.isWater || dest.name === territory.name) continue;
      if (gameState.getOwner?.(dest.name) !== playerId) continue;
      if (ownedQuantity(gameState, dest.name, playerId, CHEAP_LAND_FODDER) < 1) continue;
      const flyType = ['fighter', 'bomber', 'tacticalBomber'].find((type) => (
        movableQuantity(gameState, territory.name, playerId, [type]) > 0
      ));
      if (!flyType) break;
      const range = 6;
      const canFly = typeof gameState.canAirUnitReach === 'function'
        ? gameState.canAirUnitReach(territory.name, dest.name, range)
        : connectionNames(gameState, territory.name).includes(dest.name);
      if (!canFly) continue;
      const step = {
        from: territory.name,
        to: dest.name,
        units: [{ type: flyType, quantity: 1 }],
      };
      if (blocked.has(moveKey(step))) continue;
      moves.push(step);
      break;
    }
  }

  for (const territory of gameState.territories || []) {
    if (!territory?.isWater) continue;
    if (!seaStackNeedsEscort(gameState, territory.name, playerId)) continue;
    for (const from of connectionNames(gameState, territory.name)) {
      const info = territoryInfo(gameState, from);
      if (!info?.isWater) continue;
      const escortType = CHEAP_SEA_ESCORTS.find((type) => (
        spareEscort(gameState, from, playerId) > 0
        && movableQuantity(gameState, from, playerId, [type]) > 0
      ));
      if (!escortType) continue;
      const step = {
        from,
        to: territory.name,
        units: [{ type: escortType, quantity: 1 }],
      };
      if (blocked.has(moveKey(step))) continue;
      moves.push(step);
      break;
    }
  }
  return moves;
}

export function protectionMoveKey(step) {
  return moveKey(step);
}

// Drop a combat or non-combat batch that would strip the last cheap screen
// off expensive units left behind.
export function filterMovesThatUnprotect(gameState, playerId, source, unitsToMove) {
  const moving = (unitsToMove || []).map((row) => ({ ...row }));
  if (!moving.length) return moving;
  const info = territoryInfo(gameState, source);
  if (!info) return moving;

  if (!info.isWater) {
    const infantryHere = ownedQuantity(gameState, source, playerId, CHEAP_LAND_FODDER);
    const movingInfantry = moving.filter((row) => row.type === 'infantry')
      .reduce((sum, row) => sum + (Number(row.quantity) || 0), 0);
    const expensiveLeft = EXPENSIVE_LAND_UNITS.reduce((sum, type) => {
      const have = ownedQuantity(gameState, source, playerId, [type]);
      const sent = moving.filter((row) => row.type === type)
        .reduce((n, row) => n + (Number(row.quantity) || 0), 0);
      return sum + Math.max(0, have - sent);
    }, 0);
    if (expensiveLeft > 0 && infantryHere - movingInfantry < 1 && infantryHere > 0) {
      const infantry = moving.find((row) => row.type === 'infantry');
      if (infantry) infantry.quantity = Math.max(0, infantryHere - 1);
      return moving.filter((row) => (Number(row.quantity) || 0) > 0);
    }
    return moving;
  }

  const escortHere = ownedQuantity(gameState, source, playerId, CHEAP_SEA_ESCORTS);
  const movingEscort = moving.filter((row) => CHEAP_SEA_ESCORTS.includes(row.type))
    .reduce((sum, row) => sum + (Number(row.quantity) || 0), 0);
  const expensiveLeft = EXPENSIVE_SEA_UNITS.reduce((sum, type) => {
    const have = ownedQuantity(gameState, source, playerId, [type]);
    const sent = moving.filter((row) => row.type === type)
      .reduce((n, row) => n + (Number(row.quantity) || 0), 0);
    return sum + Math.max(0, have - sent);
  }, 0);
  if (expensiveLeft > 0 && escortHere - movingEscort < 1 && escortHere > 0) {
    let keep = 1;
    return moving.map((row) => {
      if (!CHEAP_SEA_ESCORTS.includes(row.type) || keep <= 0) return row;
      const drop = Math.min(keep, Number(row.quantity) || 0);
      keep -= drop;
      return { ...row, quantity: (Number(row.quantity) || 0) - drop };
    }).filter((row) => (Number(row.quantity) || 0) > 0);
  }
  return moving;
}

export function orderPlacementSpots(gameState, playerId, unitType, spots) {
  const list = [...(spots || [])];
  if (!list.length) return list;
  const expensiveLand = EXPENSIVE_LAND_UNITS.includes(unitType);
  const cheapLand = CHEAP_LAND_FODDER.includes(unitType);
  const expensiveSea = EXPENSIVE_SEA_UNITS.includes(unitType);
  const cheapSea = CHEAP_SEA_ESCORTS.includes(unitType);
  const score = (name) => {
    if (expensiveLand) {
      return ownedQuantity(gameState, name, playerId, CHEAP_LAND_FODDER) > 0 ? 2 : 0;
    }
    if (cheapLand) {
      return landStackNeedsScreen(gameState, name, playerId) ? 2 : 0;
    }
    if (expensiveSea) {
      return ownedQuantity(gameState, name, playerId, CHEAP_SEA_ESCORTS) > 0 ? 2 : 0;
    }
    if (cheapSea) {
      return seaStackNeedsEscort(gameState, name, playerId) ? 2 : 0;
    }
    return 0;
  };
  return list.sort((a, b) => score(b) - score(a));
}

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

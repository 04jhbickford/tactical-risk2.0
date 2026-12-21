// Core In-Game AI Gameplay Strategies. Every difficulty uses these.
// Difficulty still sets attack ratio, attack cap, and garrison habits.

export const CORE_STRATEGY_FOLLOW_LINE = 'Follows Core In-Game AI Gameplay Strategies';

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

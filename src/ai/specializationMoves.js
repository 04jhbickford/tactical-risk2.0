// Admiral and Bombardier combat / non-combat helpers.
// Core capital defense still runs first in aiController.

const CHEAP_NAVAL = Object.freeze(['submarine', 'destroyer']);
const WARSHIP_TYPES = Object.freeze(['submarine', 'destroyer', 'cruiser', 'battleship', 'carrier']);
const AIR_TYPES = Object.freeze(['fighter', 'bomber', 'tacticalBomber']);

function qty(unit) {
  return Number(unit?.quantity) || 0;
}

function stacksAt(gameState, name) {
  return gameState?.units?.[name] || [];
}

function isEnemy(gameState, playerId, owner) {
  return !!(owner && owner !== playerId && !gameState.areAllies?.(playerId, owner));
}

function ownedUnits(gameState, name, playerId, types) {
  const wanted = types ? new Set(types) : null;
  return stacksAt(gameState, name).filter((unit) => (
    unit
    && unit.owner === playerId
    && !unit.moved
    && qty(unit) > 0
    && (!wanted || wanted.has(unit.type))
  ));
}

function seaZones(gameState) {
  return (gameState.territories || []).filter((row) => row?.isWater).map((row) => row.name);
}

function navalPlacementSea(gameState, playerId) {
  const capital = gameState.playerState?.[playerId]?.capitalTerritory;
  const fromCapital = (gameState.territoryByName?.[capital]?.connections || [])
    .find((name) => gameState.territoryByName?.[name]?.isWater);
  if (fromCapital) return fromCapital;
  for (const territory of gameState.territories || []) {
    if (territory.isWater) continue;
    if (gameState.getOwner(territory.name) !== playerId) continue;
    const sea = (territory.connections || []).find((name) => gameState.territoryByName?.[name]?.isWater);
    if (sea) return sea;
  }
  return null;
}

export function admiralSeaZone(gameState, playerId) {
  return navalPlacementSea(gameState, playerId);
}

export function countOwnedType(gameState, playerId, type) {
  let total = 0;
  for (const stacks of Object.values(gameState?.units || {})) {
    for (const unit of stacks || []) {
      if (unit?.owner === playerId && unit.type === type) total += qty(unit);
    }
  }
  return total;
}

export function transportsLackDestroyer(gameState, playerId) {
  return countOwnedType(gameState, playerId, 'transport') > countOwnedType(gameState, playerId, 'destroyer');
}

function enemyFleetZones(gameState, playerId) {
  const zones = [];
  for (const sea of seaZones(gameState)) {
    const hostile = stacksAt(gameState, sea).some((unit) => (
      isEnemy(gameState, playerId, unit.owner) && qty(unit) > 0
    ));
    if (hostile) zones.push(sea);
  }
  return zones;
}

function canReachSea(gameState, from, to, unitType, unitDefs, playerId, combat) {
  const def = unitDefs?.[unitType];
  if (!def) return false;
  if (from === to) return true;
  if (def.isAir) {
    const range = def.movement || 4;
    return !!gameState.canAirUnitReach?.(from, to, range);
  }
  if (def.isSea) {
    const range = def.movement || 1;
    if ((gameState.getConnections?.(from) || []).includes(to)) return true;
    return !!gameState.canSeaUnitReach?.(from, to, range, playerId, combat);
  }
  return false;
}

function collectMovers(gameState, playerId, unitDefs, dest, types, combat) {
  const orders = [];
  for (const [from, stacks] of Object.entries(gameState.units || {})) {
    for (const unit of stacks || []) {
      if (!unit || unit.owner !== playerId || unit.moved || qty(unit) <= 0) continue;
      if (!types.includes(unit.type)) continue;
      if (!canReachSea(gameState, from, dest, unit.type, unitDefs, playerId, combat)) continue;
      orders.push({ from, type: unit.type, quantity: qty(unit) });
    }
  }
  return orders;
}

export function planFleetAttack({
  gameState,
  playerId,
  unitDefs,
  airTypes,
} = {}) {
  const zones = enemyFleetZones(gameState, playerId);
  for (const sea of zones) {
    const cheap = collectMovers(gameState, playerId, unitDefs, sea, CHEAP_NAVAL, true);
    const air = collectMovers(gameState, playerId, unitDefs, sea, airTypes || AIR_TYPES, true);
    if (!cheap.length || !air.length) continue;
    return { sea, cheap, air };
  }
  return null;
}

export function landBridgeBlockZones(gameState, playerId) {
  if (gameState.gameOptions?.landBridgeBlocking !== true) return [];
  const bridges = gameState.activeLandBridges?.() || [];
  const zones = [];
  const seen = new Set();
  for (const pair of bridges) {
    const leftOwner = gameState.getOwner(pair[0]);
    const rightOwner = gameState.getOwner(pair[1]);
    const opponentUses = [leftOwner, rightOwner].some((owner) => isEnemy(gameState, playerId, owner));
    if (!opponentUses) continue;
    for (const zone of gameState.landBridgeSeaZones?.(pair[0], pair[1]) || []) {
      if (seen.has(zone)) continue;
      const already = stacksAt(gameState, zone).some((unit) => (
        unit.owner === playerId && WARSHIP_TYPES.includes(unit.type) && qty(unit) > 0
      ));
      if (already) continue;
      const hostile = stacksAt(gameState, zone).some((unit) => isEnemy(gameState, playerId, unit.owner) && qty(unit) > 0);
      seen.add(zone);
      zones.push({ zone, hostile, pair });
    }
  }
  return zones;
}

export function planLandBridgeBlock({
  gameState,
  playerId,
  unitDefs,
  combat = true,
} = {}) {
  for (const row of landBridgeBlockZones(gameState, playerId)) {
    if (!combat && row.hostile) continue;
    const movers = collectMovers(gameState, playerId, unitDefs, row.zone, WARSHIP_TYPES, combat);
    if (!movers.length) continue;
    return { ...row, movers };
  }
  return null;
}

export function unescortedTransports(gameState, playerId) {
  const rows = [];
  for (const sea of seaZones(gameState)) {
    const transports = stacksAt(gameState, sea).filter((unit) => (
      unit.owner === playerId && unit.type === 'transport' && qty(unit) > 0
    ));
    if (!transports.length) continue;
    const destroyers = stacksAt(gameState, sea).some((unit) => (
      unit.owner === playerId && unit.type === 'destroyer' && qty(unit) > 0
    ));
    if (!destroyers) rows.push(sea);
  }
  return rows;
}

export function planDestroyerEscort({
  gameState,
  playerId,
  unitDefs,
  combat = false,
} = {}) {
  for (const sea of unescortedTransports(gameState, playerId)) {
    const movers = collectMovers(gameState, playerId, unitDefs, sea, ['destroyer'], combat)
      .filter((row) => row.from !== sea);
    if (!movers.length) continue;
    return { sea, movers };
  }
  return null;
}

export function destroyerInSea(gameState, playerId, sea) {
  return stacksAt(gameState, sea).some((unit) => (
    unit.owner === playerId && unit.type === 'destroyer' && qty(unit) > 0
  ));
}

function infantryCount(gameState, name, playerId) {
  return stacksAt(gameState, name)
    .filter((unit) => unit.owner === playerId && unit.type === 'infantry')
    .reduce((sum, unit) => sum + qty(unit), 0);
}

function bomberCount(gameState, name, playerId) {
  return stacksAt(gameState, name)
    .filter((unit) => unit.owner === playerId && unit.type === 'bomber')
    .reduce((sum, unit) => sum + qty(unit), 0);
}

export function territoriesWithBareBombers(gameState, playerId) {
  const names = [];
  for (const territory of gameState.territories || []) {
    if (territory.isWater) continue;
    if (gameState.getOwner(territory.name) !== playerId) continue;
    if (bomberCount(gameState, territory.name, playerId) > 0
      && infantryCount(gameState, territory.name, playerId) < 1) {
      names.push(territory.name);
    }
  }
  return names;
}

export function planBomberGuard({
  gameState,
  playerId,
} = {}) {
  const bare = territoriesWithBareBombers(gameState, playerId);
  for (const dest of bare) {
    for (const territory of gameState.territories || []) {
      if (territory.isWater || territory.name === dest) continue;
      if (gameState.getOwner(territory.name) !== playerId) continue;
      if (!(gameState.getConnections?.(territory.name) || []).includes(dest)
        && !(gameState.getConnections?.(dest) || []).includes(territory.name)) continue;
      const infantry = ownedUnits(gameState, territory.name, playerId, ['infantry']);
      const spare = infantry.reduce((sum, unit) => sum + qty(unit), 0);
      const bombersHere = bomberCount(gameState, territory.name, playerId);
      const keep = bombersHere > 0 ? 1 : 0;
      if (spare - keep < 1) continue;
      return {
        from: territory.name,
        to: dest,
        quantity: 1,
      };
    }
  }
  for (const dest of bare) {
    const bombers = ownedUnits(gameState, dest, playerId, ['bomber']);
    if (!bombers.length) continue;
    for (const territory of gameState.territories || []) {
      if (territory.isWater || territory.name === dest) continue;
      if (gameState.getOwner(territory.name) !== playerId) continue;
      if (infantryCount(gameState, territory.name, playerId) < 1) continue;
      const range = 6;
      if (!gameState.canAirUnitReach?.(dest, territory.name, range)
        && !(gameState.getConnections?.(dest) || []).includes(territory.name)) continue;
      return {
        flyFrom: dest,
        flyTo: territory.name,
        quantity: bombers.reduce((sum, unit) => sum + qty(unit), 0),
      };
    }
  }
  return null;
}

export function filterBomberCommitments(gameState, playerId, source, unitsToMove) {
  const movingBombers = (unitsToMove || []).filter((row) => row.type === 'bomber')
    .reduce((sum, row) => sum + (Number(row.quantity) || 0), 0);
  if (movingBombers <= 0) return unitsToMove;
  const infantryHere = infantryCount(gameState, source, playerId);
  const movingInfantry = (unitsToMove || []).filter((row) => row.type === 'infantry')
    .reduce((sum, row) => sum + (Number(row.quantity) || 0), 0);
  const bombersLeft = bomberCount(gameState, source, playerId) - movingBombers;
  const infantryLeft = infantryHere - movingInfantry;
  if (bombersLeft > 0 && infantryLeft < 1) {
    return (unitsToMove || []).filter((row) => row.type !== 'bomber');
  }
  if (movingBombers > 0 && movingInfantry < 1 && infantryHere < 1) {
    return (unitsToMove || []).filter((row) => row.type !== 'bomber');
  }
  if (movingBombers > 0 && movingInfantry < 1 && infantryHere >= 1) {
    const next = (unitsToMove || []).map((row) => ({ ...row }));
    const infantry = next.find((row) => row.type === 'infantry');
    if (infantry) infantry.quantity = Math.max(infantry.quantity, 1);
    else next.push({ type: 'infantry', quantity: 1 });
    return next;
  }
  return unitsToMove;
}

export function territoryPutsBombersInFactoryRange(gameState, playerId, territoryName, range = 6) {
  const factories = [];
  for (const territory of gameState.territories || []) {
    if (territory.isWater) continue;
    const owner = gameState.getOwner(territory.name);
    if (!isEnemy(gameState, playerId, owner)) continue;
    const factory = stacksAt(gameState, territory.name).some((unit) => unit.type === 'factory' && qty(unit) > 0);
    if (factory) factories.push(territory.name);
  }
  if (!factories.length) return false;
  return factories.some((factory) => gameState.canAirUnitReach?.(territoryName, factory, range));
}

export function bombardierHasInfantryFloor(gameState, playerId, pending = []) {
  const owned = countOwnedType(gameState, playerId, 'infantry');
  const queued = (pending || [])
    .filter((row) => row.owner === playerId && row.type === 'infantry')
    .reduce((sum, row) => sum + (Number(row.quantity) || 0), 0);
  return owned + queued > 0;
}

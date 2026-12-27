// Defensive specialization helpers. The stored id stays infantry_man.
// Home continent is the capital's continent. After that continent is held,
// infantry fill every land, fighters sit on the capital and the borders,
// and one AA gun sits on each border that touches another continent.

function qty(unit) {
  return Number(unit?.quantity) || 0;
}

function stacksAt(gameState, name) {
  return gameState?.units?.[name] || [];
}

function isLand(gameState, name) {
  const territory = gameState?.territoryByName?.[name]
    || gameState?.territories?.find((row) => row.name === name);
  return !!(territory && !territory.isWater);
}

export function continentOf(gameState, territoryName) {
  if (!gameState || !territoryName) return null;
  if (gameState.continentByTerritory?.[territoryName]) {
    return gameState.continentByTerritory[territoryName];
  }
  return (gameState.continents || []).find((row) => (row.territories || []).includes(territoryName)) || null;
}

export function homeContinent(gameState, playerId) {
  const capital = gameState?.playerState?.[playerId]?.capitalTerritory;
  return continentOf(gameState, capital);
}

export function continentLandNames(gameState, continent) {
  return (continent?.territories || []).filter((name) => isLand(gameState, name));
}

export function holdsContinent(gameState, playerId, continent = homeContinent(gameState, playerId)) {
  const lands = continentLandNames(gameState, continent);
  if (!lands.length) return false;
  return lands.every((name) => gameState.getOwner?.(name) === playerId);
}

export function continentBorderLands(gameState, continent = null) {
  const home = continent || null;
  const lands = continentLandNames(gameState, home);
  const set = new Set(lands);
  return lands.filter((name) => {
    const connections = gameState.getConnections?.(name) || gameState.territoryByName?.[name]?.connections || [];
    return connections.some((next) => isLand(gameState, next) && !set.has(next));
  });
}

export function landBridgesAroundContinent(gameState, continent = null) {
  const lands = new Set(continentLandNames(gameState, continent));
  const bridges = gameState?.activeLandBridges?.() || [];
  return bridges.filter((pair) => lands.has(pair[0]) || lands.has(pair[1]));
}

export function seaZonesForBridges(gameState, pairs) {
  const zones = [];
  const seen = new Set();
  for (const pair of pairs || []) {
    for (const zone of gameState.landBridgeSeaZones?.(pair[0], pair[1]) || []) {
      if (!zone || seen.has(zone)) continue;
      seen.add(zone);
      zones.push(zone);
    }
  }
  return zones;
}

export function ownSubInZone(gameState, playerId, zone) {
  return stacksAt(gameState, zone).some((unit) => (
    unit.owner === playerId && unit.type === 'submarine' && qty(unit) > 0
  ));
}

export function unblockedHomeBridges(gameState, playerId) {
  const continent = homeContinent(gameState, playerId);
  const pairs = landBridgesAroundContinent(gameState, continent);
  return pairs.filter((pair) => {
    const zones = gameState.landBridgeSeaZones?.(pair[0], pair[1]) || [];
    return zones.length > 0 && !zones.some((zone) => ownSubInZone(gameState, playerId, zone));
  });
}

export function defensiveSeaPlacement(gameState, playerId) {
  const capital = gameState?.playerState?.[playerId]?.capitalTerritory;
  const fromCapital = (gameState?.territoryByName?.[capital]?.connections || [])
    .find((name) => gameState?.territoryByName?.[name]?.isWater);
  if (fromCapital) return fromCapital;
  const continent = homeContinent(gameState, playerId);
  for (const name of continentLandNames(gameState, continent)) {
    if (gameState.getOwner?.(name) !== playerId) continue;
    const sea = (gameState.territoryByName?.[name]?.connections || [])
      .find((next) => gameState.territoryByName?.[next]?.isWater);
    if (sea) return sea;
  }
  return null;
}

export function planDefensiveSubs({ gameState, playerId, unitDefs, ipcs = 0 } = {}) {
  const open = unblockedHomeBridges(gameState, playerId);
  if (!open.length) return [];
  const sea = defensiveSeaPlacement(gameState, playerId);
  if (!sea) return [];
  const cost = Number(unitDefs?.submarine?.cost) || 6;
  const money = Math.max(0, Math.floor(Number(ipcs) || 0));
  const count = Math.min(open.length, Math.floor(money / cost));
  if (count <= 0) return [];
  return [{ unitType: 'submarine', count, placement: sea }];
}

function collectSubMovers(gameState, playerId, unitDefs, dest, combat) {
  const orders = [];
  for (const from of Object.keys(gameState?.units || {})) {
    if (!gameState.territoryByName?.[from]?.isWater) continue;
    const stack = stacksAt(gameState, from).find((unit) => (
      unit.owner === playerId && unit.type === 'submarine' && !unit.moved && qty(unit) > 0
    ));
    if (!stack) continue;
    if (from === dest) continue;
    const range = Number(unitDefs?.submarine?.movement) || 2;
    const neighbors = gameState.getConnections?.(from) || [];
    const reachable = neighbors.includes(dest)
      || !!gameState.canSeaUnitReach?.(from, dest, range, playerId, combat);
    if (!reachable) continue;
    orders.push({ from, type: 'submarine', quantity: 1 });
  }
  return orders;
}

export function planDefensiveBridgeBlock({
  gameState,
  playerId,
  unitDefs,
  combat = true,
} = {}) {
  const open = unblockedHomeBridges(gameState, playerId);
  for (const pair of open) {
    const zones = gameState.landBridgeSeaZones?.(pair[0], pair[1]) || [];
    for (const zone of zones) {
      if (ownSubInZone(gameState, playerId, zone)) continue;
      const hostile = stacksAt(gameState, zone).some((unit) => (
        unit.owner && unit.owner !== playerId && qty(unit) > 0
        && !gameState.areAllies?.(playerId, unit.owner)
      ));
      if (!combat && hostile) continue;
      const movers = collectSubMovers(gameState, playerId, unitDefs, zone, combat);
      if (!movers.length) continue;
      return { zone, pair, movers: movers.slice(0, 1) };
    }
  }
  return null;
}

function ownedCount(gameState, name, playerId, type) {
  return stacksAt(gameState, name)
    .filter((unit) => unit.owner === playerId && unit.type === type)
    .reduce((sum, unit) => sum + qty(unit), 0);
}

export function planDefensiveHoldMoves({ gameState, playerId } = {}) {
  const continent = homeContinent(gameState, playerId);
  if (!holdsContinent(gameState, playerId, continent)) return [];
  const lands = continentLandNames(gameState, continent)
    .filter((name) => gameState.getOwner?.(name) === playerId);
  const borders = new Set(continentBorderLands(gameState, continent));
  const capital = gameState.playerState?.[playerId]?.capitalTerritory;
  const moves = [];

  const weakest = [...lands].sort((a, b) => (
    ownedCount(gameState, a, playerId, 'infantry') - ownedCount(gameState, b, playerId, 'infantry')
  ));
  for (const dest of weakest) {
    if (ownedCount(gameState, dest, playerId, 'infantry') >= 4) continue;
    const source = lands.find((name) => (
      name !== dest
      && ownedCount(gameState, name, playerId, 'infantry') > 4
      && (gameState.getConnections?.(name) || []).includes(dest)
    ));
    if (!source) continue;
    const available = ownedCount(gameState, source, playerId, 'infantry') - 4;
    if (available <= 0) continue;
    moves.push({
      from: source,
      to: dest,
      units: [{ type: 'infantry', quantity: Math.min(available, 4 - ownedCount(gameState, dest, playerId, 'infantry')) }],
    });
    break;
  }

  const fighterPosts = [capital, ...borders].filter((name, index, all) => name && all.indexOf(name) === index);
  for (const dest of fighterPosts) {
    if (ownedCount(gameState, dest, playerId, 'fighter') > 0) continue;
    const source = lands.find((name) => (
      name !== dest
      && ownedCount(gameState, name, playerId, 'fighter') > (name === capital || borders.has(name) ? 1 : 0)
    ));
    if (!source) continue;
    moves.push({ from: source, to: dest, units: [{ type: 'fighter', quantity: 1 }], air: true });
    break;
  }

  for (const dest of borders) {
    if (ownedCount(gameState, dest, playerId, 'aaGun') > 0) continue;
    const source = lands.find((name) => (
      name !== dest && ownedCount(gameState, name, playerId, 'aaGun') > (borders.has(name) ? 1 : 0)
    ));
    if (!source) continue;
    moves.push({ from: source, to: dest, units: [{ type: 'aaGun', quantity: 1 }] });
    break;
  }

  return moves;
}

export function defensiveAttackFacts(gameState, playerId, targetName) {
  const continent = homeContinent(gameState, playerId);
  const lands = new Set(continentLandNames(gameState, continent));
  const held = holdsContinent(gameState, playerId, continent);
  const borders = new Set(continentBorderLands(gameState, continent));
  return {
    homeContinent: lands.has(targetName),
    holdsContinent: held,
    borderStronghold: [...borders].some((name) => (
      (gameState.getConnections?.(name) || []).includes(targetName)
    )),
  };
}

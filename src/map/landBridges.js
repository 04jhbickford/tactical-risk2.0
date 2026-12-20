// Land-bridge sea-zone overrides and drawn paths. Graph search in
// GameState.landBridgeSeaZones stays the default. These pairs name the
// zones the crossing actually uses, so blockade, income, and hover all
// read the same list.

function pairKey(t1Name, t2Name) {
  return t1Name < t2Name ? `${t1Name}|${t2Name}` : `${t2Name}|${t1Name}`;
}

// Brazil also touches North Brazil Sea Zone, so the shortest-route search
// used to claim that zone. The crossing is South Brazil then West Africa.
// Hawaiian Islands–West US already searches to Hawaii + West US; the
// override keeps Mexico Sea Zone out if the graph ever widens.
export const LAND_BRIDGE_SEA_ZONES = Object.freeze({
  [pairKey('Brazil', 'French West Africa')]: Object.freeze([
    'South Brazil Sea Zone',
    'West Africa Sea Zone',
  ]),
  [pairKey('Hawaiian Islands', 'West US')]: Object.freeze([
    'Hawaii Sea Zone',
    'West US Sea Zone',
  ]),
});

// Drawn yellow dotted paths in map pixels. Other bridges still use the
// closest-edge straight line. Endpoints sit on the land coasts; inner
// points keep the stroke inside the sea zones named above.
export const LAND_BRIDGE_PATHS = Object.freeze({
  [pairKey('Brazil', 'French West Africa')]: Object.freeze([
    Object.freeze([556, 1345]),
    Object.freeze([607, 1490]),
    Object.freeze([640, 1280]),
    Object.freeze([685, 1182]),
  ]),
  [pairKey('Hawaiian Islands', 'West US')]: Object.freeze([
    Object.freeze([3020, 1028]),
    Object.freeze([3094, 801]),
    Object.freeze([3131, 715]),
  ]),
});

export function landBridgeSeaZoneOverride(t1Name, t2Name) {
  const zones = LAND_BRIDGE_SEA_ZONES[pairKey(t1Name, t2Name)];
  return zones ? zones.slice() : null;
}

export function landBridgeDrawnPath(t1Name, t2Name) {
  const path = LAND_BRIDGE_PATHS[pairKey(t1Name, t2Name)];
  return path ? path.map((point) => point.slice()) : null;
}

// Every active land bridge whose sea-zone list contains this zone.
export function landBridgesCrossingSeaZone(gameState, zoneName) {
  if (!gameState || !zoneName) return [];
  const zone = gameState.territoryByName?.[zoneName];
  if (!zone?.isWater) return [];
  const bridges = typeof gameState.activeLandBridges === 'function'
    ? gameState.activeLandBridges()
    : [];
  const hits = [];
  for (const pair of bridges || []) {
    const zones = typeof gameState.landBridgeSeaZones === 'function'
      ? gameState.landBridgeSeaZones(pair[0], pair[1])
      : [];
    if (zones.includes(zoneName)) hits.push([pair[0], pair[1]]);
  }
  return hits;
}

export function formatLandBridgeHoverLine(t1Name, t2Name) {
  return `Land Bridge: ${t1Name} ↔ ${t2Name}`;
}

export function seaZoneLandBridgeHoverLines(gameState, zoneName) {
  return landBridgesCrossingSeaZone(gameState, zoneName)
    .map(([a, b]) => formatLandBridgeHoverLine(a, b));
}

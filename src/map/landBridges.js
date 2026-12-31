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
  [pairKey('East Indies', 'Australia')]: Object.freeze([
    'East Indies Sea Zone',
    'West Australia Sea Zone',
  ]),
  [pairKey('Australia', 'New Zealand')]: Object.freeze([
    'South Australia Sea Zone',
    'New Zealand Sea Zone',
  ]),
});

// Drawn yellow dotted paths in map pixels. Other bridges still use the
// closest-edge straight line. Brazil–French West Africa is one straight
// stroke from Brazil’s South Brazil coast to French West Africa, so the
// line never drops south through a detour.
export const LAND_BRIDGE_PATHS = Object.freeze({
  [pairKey('Brazil', 'French West Africa')]: Object.freeze([
    Object.freeze([548, 1384]),
    Object.freeze([685, 1182]),
  ]),
  [pairKey('Hawaiian Islands', 'West US')]: Object.freeze([
    Object.freeze([3020, 1028]),
    Object.freeze([3094, 801]),
    Object.freeze([3131, 715]),
  ]),
  // South coast of East Indies straight into north-west Australia.
  // The stroke stays in East Indies Sea Zone and West Australia Sea Zone.
  [pairKey('East Indies', 'Australia')]: Object.freeze([
    Object.freeze([2100, 1437]),
    Object.freeze([2108, 1591]),
  ]),
  // South-east coast of Australia to the south tip of New Zealand.
  // The stroke stays in South Australia Sea Zone and New Zealand Sea Zone.
  [pairKey('Australia', 'New Zealand')]: Object.freeze([
    Object.freeze([2499, 1932]),
    Object.freeze([2748, 1932]),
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

export function landBridgePath(t1Name, t2Name, territoryByName) {
  return landBridgeDrawnPath(t1Name, t2Name)
    || closestEdgeStroke(territoryByName?.[t1Name], territoryByName?.[t2Name]);
}

function wrapDelta(dx, mapWidth, wrapX) {
  if (!wrapX || !mapWidth) return dx;
  if (dx > mapWidth / 2) return dx - mapWidth;
  if (dx < -mapWidth / 2) return dx + mapWidth;
  return dx;
}

function distToSegment(px, py, x1, y1, x2, y2, mapWidth, wrapX) {
  const dx = wrapDelta(x2 - x1, mapWidth, wrapX);
  const dy = y2 - y1;
  const len2 = dx * dx + dy * dy;
  if (len2 <= 0) {
    const ex = wrapDelta(px - x1, mapWidth, wrapX);
    return Math.hypot(ex, py - y1);
  }
  let t = ((wrapDelta(px - x1, mapWidth, wrapX)) * dx + (py - y1) * dy) / len2;
  t = Math.max(0, Math.min(1, t));
  const qx = x1 + dx * t;
  const qy = y1 + dy * t;
  return Math.hypot(wrapDelta(px - qx, mapWidth, wrapX), py - qy);
}

export function hitTestLandBridge(worldX, worldY, bridges, territoryByName, {
  threshold = 10,
  mapWidth = 3500,
  wrapX = true,
} = {}) {
  let best = null;
  let bestDist = threshold;
  for (const pair of bridges || []) {
    const path = landBridgePath(pair[0], pair[1], territoryByName);
    if (!path || path.length < 2) continue;
    for (let i = 0; i < path.length - 1; i++) {
      const dist = distToSegment(
        worldX, worldY,
        path[i][0], path[i][1],
        path[i + 1][0], path[i + 1][1],
        mapWidth, wrapX,
      );
      if (dist <= bestDist) {
        bestDist = dist;
        best = { t1: pair[0], t2: pair[1], path };
      }
    }
  }
  return best;
}

export function landBridgeBlockedPlayers(gameState, t1Name, t2Name) {
  const blocked = [];
  for (const player of gameState?.players || []) {
    if (!player?.id) continue;
    if (typeof gameState.landBridgeBlocks === 'function'
      && gameState.landBridgeBlocks(t1Name, t2Name, player.id)) {
      blocked.push(player);
    }
  }
  return blocked;
}

export function landBridgeInfo(gameState, t1Name, t2Name) {
  const seaZones = typeof gameState?.landBridgeSeaZones === 'function'
    ? gameState.landBridgeSeaZones(t1Name, t2Name)
    : [];
  return {
    t1: t1Name,
    t2: t2Name,
    connects: [t1Name, t2Name],
    seaZones: seaZones.slice(),
    blockedPlayers: landBridgeBlockedPlayers(gameState, t1Name, t2Name),
  };
}

function pointInRing(px, py, ring) {
  let inside = false;
  const n = ring?.length || 0;
  for (let i = 0, j = n - 1; i < n; j = i++) {
    const xi = ring[i][0];
    const yi = ring[i][1];
    const xj = ring[j][0];
    const yj = ring[j][1];
    if (((yi > py) !== (yj > py)) && (px < (xj - xi) * (py - yi) / (yj - yi) + xi)) {
      inside = !inside;
    }
  }
  return inside;
}

function territoryContains(territory, x, y) {
  return (territory?.polygons || []).some((ring) => pointInRing(x, y, ring));
}

const waterIndexCache = new WeakMap();

function waterIndex(territoryByName) {
  const cached = waterIndexCache.get(territoryByName);
  if (cached) return cached;
  const rows = [];
  for (const [name, territory] of Object.entries(territoryByName || {})) {
    if (!territory?.isWater) continue;
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const ring of territory.polygons || []) {
      for (const point of ring || []) {
        if (!point) continue;
        if (point[0] < minX) minX = point[0];
        if (point[1] < minY) minY = point[1];
        if (point[0] > maxX) maxX = point[0];
        if (point[1] > maxY) maxY = point[1];
      }
    }
    if (!Number.isFinite(minX)) continue;
    rows.push({ name, territory, minX, minY, maxX, maxY });
  }
  waterIndexCache.set(territoryByName, rows);
  return rows;
}

// Same closest-edge stroke the map draws when a pair has no authored path.
function closestEdgeStroke(t1, t2) {
  const edgePoints = (territory) => {
    const points = [];
    for (const poly of territory?.polygons || []) {
      if (!poly || poly.length < 3) continue;
      const step = Math.max(1, Math.floor(poly.length / 20));
      for (let i = 0; i < poly.length; i += step) points.push(poly[i]);
    }
    return points;
  };
  const points1 = edgePoints(t1);
  const points2 = edgePoints(t2);
  if (!points1.length || !points2.length) return null;
  let minDist = Infinity;
  let closest = null;
  for (const p1 of points1) {
    for (const p2 of points2) {
      const dist = (p2[0] - p1[0]) ** 2 + (p2[1] - p1[1]) ** 2;
      if (dist < minDist) {
        minDist = dist;
        closest = [p1.slice(), p2.slice()];
      }
    }
  }
  return closest;
}

// Sea zones the drawn land-bridge stroke actually crosses, in stroke order.
// Empty when the board has no polygons, so callers can keep the graph list.
export function landBridgeStrokeSeaZones(t1Name, t2Name, territoryByName) {
  const byName = territoryByName || {};
  const path = landBridgePath(t1Name, t2Name, byName);
  if (!path || path.length < 2) return [];
  const hits = [];
  const seen = new Set();
  for (let s = 0; s < path.length - 1; s++) {
    const [x1, y1] = path[s];
    const [x2, y2] = path[s + 1];
    const steps = Math.max(1, Math.ceil(Math.hypot(x2 - x1, y2 - y1)));
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const x = x1 + (x2 - x1) * t;
      const y = y1 + (y2 - y1) * t;
      for (const row of waterIndex(byName)) {
        if (seen.has(row.name)) continue;
        if (x < row.minX || x > row.maxX || y < row.minY || y > row.maxY) continue;
        if (!territoryContains(row.territory, x, y)) continue;
        seen.add(row.name);
        hits.push(row.name);
      }
    }
  }
  return hits;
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

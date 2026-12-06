// Territory hit testing: determines which territory a world-coordinate point is inside.
// Uses bounding-box pre-filter + ray-casting point-in-polygon.

export class TerritoryMap {
  constructor(territories) {
    this.territories = territories;
    // Pre-compute bounding boxes
    this.bounds = [];
    for (const t of territories) {
      const b = this._computeBounds(t);
      this.bounds.push({ territory: t, ...b });
    }
    // Sort so land territories are checked first (higher priority for clicks)
    this.bounds.sort((a, b) => {
      if (a.territory.isWater !== b.territory.isWater) return a.territory.isWater ? 1 : -1;
      return 0;
    });
    // Cache last hit for mousemove perf
    this._lastHit = null;
  }

  setTerritories(territories) {
    this.territories = territories || [];
    this.bounds = [];
    for (const t of this.territories) {
      const b = this._computeBounds(t);
      this.bounds.push({ territory: t, ...b });
    }
    this.bounds.sort((a, b) => {
      if (a.territory.isWater !== b.territory.isWater) return a.territory.isWater ? 1 : -1;
      return 0;
    });
    this._lastHit = null;
  }

  /** Returns the territory at (worldX, worldY), or null. */
  hitTest(worldX, worldY) {
    // Quick re-check last hit — but skip for water territories so that
    // land (islands) overlapping the same area are always tested first.
    if (this._lastHit && !this._lastHit.isWater &&
        this._pointInTerritory(worldX, worldY, this._lastHit)) {
      return this._lastHit;
    }
    for (const entry of this.bounds) {
      // Bbox pre-filter
      if (worldX < entry.minX || worldX > entry.maxX ||
          worldY < entry.minY || worldY > entry.maxY) continue;
      if (this._pointInTerritory(worldX, worldY, entry.territory)) {
        this._lastHit = entry.territory;
        return entry.territory;
      }
    }
    this._lastHit = null;
    return null;
  }

  _pointInTerritory(px, py, territory) {
    for (const poly of territory.polygons) {
      if (this._pointInPolygon(px, py, poly)) return true;
    }
    return false;
  }

  /** Ray-casting algorithm for point-in-polygon */
  _pointInPolygon(px, py, points) {
    let inside = false;
    const n = points.length;
    for (let i = 0, j = n - 1; i < n; j = i++) {
      const xi = points[i][0], yi = points[i][1];
      const xj = points[j][0], yj = points[j][1];
      if (((yi > py) !== (yj > py)) &&
          (px < (xj - xi) * (py - yi) / (yj - yi) + xi)) {
        inside = !inside;
      }
    }
    return inside;
  }

  _computeBounds(territory) {
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (const poly of territory.polygons) {
      for (const [x, y] of poly) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
    return { minX, minY, maxX, maxY };
  }
}

// Solomon Islands and Caroline Islands are clusters of tiny polygons.
// A click in the gap between islets hits the surrounding sea zone
// (Solomon bbox is ~9% land). During Place Capital, a sea hit inside
// an owned island's bounds resolves to that island. Open sea stays sea.
export const OWNED_ISLAND_CAPITAL_PAD = 16;

export function territoryPolygonBounds(territory) {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  let any = false;
  for (const poly of territory?.polygons || []) {
    for (const pt of poly) {
      const x = pt?.[0];
      const y = pt?.[1];
      if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
      any = true;
      if (x < minX) minX = x;
      if (y < minY) minY = y;
      if (x > maxX) maxX = x;
      if (y > maxY) maxY = y;
    }
  }
  return any ? { minX, minY, maxX, maxY } : null;
}

export function resolveOwnedIslandCapitalHit({
  hit = null,
  x = null,
  y = null,
  phase = '',
  playerId = null,
  getOwner = null,
  territories = null,
  pad = OWNED_ISLAND_CAPITAL_PAD,
} = {}) {
  if (phase !== 'capital_placement' || !hit?.isWater) return hit;
  if (!Number.isFinite(Number(x)) || !Number.isFinite(Number(y))) return hit;
  if (!playerId || typeof getOwner !== 'function') return hit;
  const px = Number(x);
  const py = Number(y);
  const byName = new Map();
  for (const territory of territories || []) {
    if (territory?.name) byName.set(territory.name, territory);
  }
  let best = null;
  let bestD = Infinity;
  for (const name of hit.connections || []) {
    const land = byName.get(name);
    if (!land || land.isWater) continue;
    if (getOwner(land.name) !== playerId) continue;
    const bounds = territoryPolygonBounds(land);
    if (!bounds) continue;
    const near = px >= bounds.minX - pad && px <= bounds.maxX + pad
      && py >= bounds.minY - pad && py <= bounds.maxY + pad;
    if (!near) continue;
    const cx = (bounds.minX + bounds.maxX) / 2;
    const cy = (bounds.minY + bounds.maxY) / 2;
    const dist = Math.hypot(px - cx, py - cy);
    if (dist < bestD) {
      best = land;
      bestD = dist;
    }
  }
  return best || hit;
}

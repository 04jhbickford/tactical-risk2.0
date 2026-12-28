// Classic - Beta board tweaks. Classic itself keeps the shared territories.json
// board. Beta splits New Zealand Sea Zone on a vertical line so the west half
// stays New Zealand Sea Zone and the east half is Antarctica Sea Zone.

export const NEW_ZEALAND_SEA_ZONE = 'New Zealand Sea Zone';
export const ANTARCTICA_SEA_ZONE = 'Antarctica Sea Zone';
export const CLASSIC_BETA_NZ_SPLIT_X = 3073;
export const CLASSIC_MAP_WIDTH = 3500;

function cloneJson(value) {
  return JSON.parse(JSON.stringify(value));
}

function clipRing(ring, keepLeft, splitX) {
  const inside = (point) => (keepLeft ? point[0] <= splitX : point[0] >= splitX);
  const intersect = (a, b) => {
    const dx = b[0] - a[0];
    if (dx === 0) return [splitX, a[1]];
    const t = (splitX - a[0]) / dx;
    return [splitX, a[1] + t * (b[1] - a[1])];
  };
  const out = [];
  if (!ring?.length) return out;
  let prev = ring[ring.length - 1];
  for (const curr of ring) {
    const currIn = inside(curr);
    const prevIn = inside(prev);
    if (currIn) {
      if (!prevIn) out.push(intersect(prev, curr));
      out.push([curr[0], curr[1]]);
    } else if (prevIn) {
      out.push(intersect(prev, curr));
    }
    prev = curr;
  }
  return out;
}

function ringBounds(ring) {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const [x, y] of ring || []) {
    if (x < minX) minX = x;
    if (y < minY) minY = y;
    if (x > maxX) maxX = x;
    if (y > maxY) maxY = y;
  }
  return { minX, minY, maxX, maxY };
}

function territoryBounds(territory) {
  const boxes = (territory?.polygons || []).map(ringBounds);
  return boxes.reduce((acc, box) => ({
    minX: Math.min(acc.minX, box.minX),
    minY: Math.min(acc.minY, box.minY),
    maxX: Math.max(acc.maxX, box.maxX),
    maxY: Math.max(acc.maxY, box.maxY),
  }), { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity });
}

function rangesOverlap(a0, a1, b0, b1, pad = 2) {
  return a0 <= b1 + pad && b0 <= a1 + pad;
}

function edgesTouch(a, b, mapWidth) {
  const ab = territoryBounds(a);
  const bb = territoryBounds(b);
  if (![ab.minX, bb.minX].every(Number.isFinite)) return false;
  const yOverlap = rangesOverlap(ab.minY, ab.maxY, bb.minY, bb.maxY);
  const xOverlap = rangesOverlap(ab.minX, ab.maxX, bb.minX, bb.maxX);
  const xTouch = Math.abs(ab.maxX - bb.minX) <= 2 || Math.abs(bb.maxX - ab.minX) <= 2;
  const yTouch = Math.abs(ab.maxY - bb.minY) <= 2 || Math.abs(bb.maxY - ab.minY) <= 2;
  if (yOverlap && xTouch) return true;
  if (xOverlap && yTouch) return true;
  const wrapTouch = Math.abs(ab.maxX - mapWidth) <= 2 && bb.minX <= 2
    || Math.abs(bb.maxX - mapWidth) <= 2 && ab.minX <= 2;
  return !!(wrapTouch && yOverlap);
}

function landTouchesWater(land, water) {
  const lb = territoryBounds(land);
  const wb = territoryBounds(water);
  return rangesOverlap(lb.minX, lb.maxX, wb.minX, wb.maxX, 8)
    && rangesOverlap(lb.minY, lb.maxY, wb.minY, wb.maxY, 8);
}

function sortedUnique(list) {
  return [...new Set(list)].sort((a, b) => a.localeCompare(b));
}

function replaceConnection(territory, fromName, toNames) {
  const next = (territory.connections || []).filter((name) => name !== fromName);
  for (const name of toNames) {
    if (name && name !== territory.name) next.push(name);
  }
  territory.connections = sortedUnique(next);
}

export function applyClassicBetaTerritories(territories, {
  splitX = CLASSIC_BETA_NZ_SPLIT_X,
  mapWidth = CLASSIC_MAP_WIDTH,
} = {}) {
  const board = cloneJson(territories || []);
  const byName = Object.fromEntries(board.map((row) => [row.name, row]));
  const original = byName[NEW_ZEALAND_SEA_ZONE];
  if (!original) return board;
  if (byName[ANTARCTICA_SEA_ZONE]) return board;

  const leftPolys = (original.polygons || [])
    .map((ring) => clipRing(ring, true, splitX))
    .filter((ring) => ring.length >= 3);
  const rightPolys = (original.polygons || [])
    .map((ring) => clipRing(ring, false, splitX))
    .filter((ring) => ring.length >= 3);

  original.polygons = leftPolys;
  const leftBox = territoryBounds(original);
  original.center = [
    Math.round((leftBox.minX + leftBox.maxX) / 2),
    Math.round((leftBox.minY + leftBox.maxY) / 2),
  ];

  const antarctica = {
    name: ANTARCTICA_SEA_ZONE,
    isWater: true,
    connections: [],
    polygons: rightPolys,
    center: [0, 0],
  };
  const rightBox = territoryBounds(antarctica);
  antarctica.center = [
    Math.round((rightBox.minX + rightBox.maxX) / 2),
    Math.round((rightBox.minY + rightBox.maxY) / 2),
  ];
  board.push(antarctica);
  byName[ANTARCTICA_SEA_ZONE] = antarctica;

  const neighbors = new Set(original.connections || []);
  for (const territory of board) {
    if ((territory.connections || []).includes(NEW_ZEALAND_SEA_ZONE)) {
      neighbors.add(territory.name);
    }
  }

  const leftLinks = [ANTARCTICA_SEA_ZONE];
  const rightLinks = [NEW_ZEALAND_SEA_ZONE];
  for (const name of neighbors) {
    if (name === NEW_ZEALAND_SEA_ZONE || name === ANTARCTICA_SEA_ZONE) continue;
    const neighbor = byName[name];
    if (!neighbor) continue;
    const touchesLeft = neighbor.isWater
      ? edgesTouch(original, neighbor, mapWidth)
      : landTouchesWater(neighbor, original);
    const touchesRight = neighbor.isWater
      ? edgesTouch(antarctica, neighbor, mapWidth)
      : landTouchesWater(neighbor, antarctica);
    const keep = [];
    if (touchesLeft) {
      leftLinks.push(name);
      keep.push(NEW_ZEALAND_SEA_ZONE);
    }
    if (touchesRight) {
      rightLinks.push(name);
      keep.push(ANTARCTICA_SEA_ZONE);
    }
    if (!touchesLeft && !touchesRight) {
      // Geometry missed a listed neighbor: keep the original west-half link
      // so New Zealand and the Australian approaches stay reachable.
      leftLinks.push(name);
      keep.push(NEW_ZEALAND_SEA_ZONE);
    }
    replaceConnection(neighbor, NEW_ZEALAND_SEA_ZONE, keep);
  }

  original.connections = sortedUnique(leftLinks);
  antarctica.connections = sortedUnique(rightLinks);
  return board;
}

export function classicBetaBoardFromClassic(classicBoard) {
  if (!classicBoard) return classicBoard;
  return {
    ...classicBoard,
    territories: applyClassicBetaTerritories(classicBoard.territories),
  };
}

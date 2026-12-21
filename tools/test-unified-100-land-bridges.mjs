// V2.81.57-unified.105 — SA–Africa and Hawaii–West US land bridges, plus
// sea-zone hover listing of every land bridge that crosses the zone.
// Run: node tools/test-unified-100-land-bridges.mjs

import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const STAMP = 'V2.81.57-unified.105';

if (typeof globalThis.localStorage === 'undefined') {
  const mem = new Map();
  globalThis.localStorage = {
    getItem(key) { return mem.has(key) ? mem.get(key) : null; },
    setItem(key, value) { mem.set(key, String(value)); },
    removeItem(key) { mem.delete(key); },
  };
}

function makeEl() {
  return {
    id: '',
    className: '',
    innerHTML: '',
    style: {},
    classList: {
      add() {},
      remove() {},
      contains() { return false; },
      toggle() { return false; },
    },
    appendChild(child) { return child; },
    querySelector() { return null; },
    querySelectorAll() { return []; },
    addEventListener() {},
    setAttribute() {},
    getAttribute() { return null; },
    getBoundingClientRect() { return { width: 180, height: 80, left: 0, top: 0 }; },
  };
}

globalThis.document ??= {
  documentElement: { classList: { add() {}, remove() {}, toggle() {}, contains() { return false; } } },
  body: { appendChild() {} },
  createElement() { return makeEl(); },
  getElementById() { return null; },
};
globalThis.window ??= { innerWidth: 1280, innerHeight: 800 };

const { GAME_VERSION, SCHEMA_VERSION } = await import(pathToFileURL(join(root, 'src/version.js')).href);
const { GameState } = await import(pathToFileURL(join(root, 'src/state/gameState.js')).href);
const { registerBoard } = await import(pathToFileURL(join(root, 'src/map/boardCatalog.js')).href);
const { TerritoryTooltip } = await import(pathToFileURL(join(root, 'src/ui/territoryTooltip.js')).href);

let landBridgeDrawnPath = null;
let seaZoneLandBridgeHoverLines = null;
try {
  const helpers = await import(pathToFileURL(join(root, 'src/map/landBridges.js')).href);
  landBridgeDrawnPath = helpers.landBridgeDrawnPath;
  seaZoneLandBridgeHoverLines = helpers.seaZoneLandBridgeHoverLines;
} catch {
  landBridgeDrawnPath = null;
  seaZoneLandBridgeHoverLines = null;
}

const territories = JSON.parse(readFileSync(join(root, 'data/territories.json'), 'utf8'));
const continents = JSON.parse(readFileSync(join(root, 'data/continents.json'), 'utf8'));
const byName = Object.fromEntries(territories.map((row) => [row.name, row]));

let failures = 0;
const check = (label, cond, extra) => {
  if (!cond) {
    failures += 1;
    console.error('FAIL:', label, extra === undefined ? '' : extra);
  } else console.log('ok  :', label);
};

function sameSet(actual, expected) {
  const a = [...(actual || [])].sort();
  const b = [...expected].sort();
  return a.length === b.length && a.every((name, i) => name === b[i]);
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

function territoryAt(x, y, lookup = byName) {
  const hits = [];
  for (const name of Object.keys(lookup)) {
    const territory = lookup[name];
    if ((territory?.polygons || []).some((ring) => pointInRing(x, y, ring))) hits.push(name);
  }
  return hits;
}

function samplePath(path, lookup = byName, steps = 40) {
  const hits = new Set();
  if (!path || path.length < 2) return hits;
  for (let s = 0; s < path.length - 1; s++) {
    const [x1, y1] = path[s];
    const [x2, y2] = path[s + 1];
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const x = x1 + (x2 - x1) * t;
      const y = y1 + (y2 - y1) * t;
      for (const name of territoryAt(x, y, lookup)) hits.add(name);
    }
  }
  return hits;
}

// Same closest-edge stroke TerritoryRenderer used before drawn-path overrides.
function closestEdgePath(t1, t2) {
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
  let minDist = Infinity;
  let closest = null;
  for (const p1 of points1) {
    for (const p2 of points2) {
      const dist = (p2[0] - p1[0]) ** 2 + (p2[1] - p1[1]) ** 2;
      if (dist < minDist) {
        minDist = dist;
        closest = [p1, p2];
      }
    }
  }
  return closest;
}

function drawnPath(t1Name, t2Name) {
  if (typeof landBridgeDrawnPath === 'function') {
    const path = landBridgeDrawnPath(t1Name, t2Name);
    if (path) return path;
  }
  return closestEdgePath(byName[t1Name], byName[t2Name]);
}

function hoverLines(gs, zoneName) {
  if (typeof seaZoneLandBridgeHoverLines === 'function') {
    return seaZoneLandBridgeHoverLines(gs, zoneName);
  }
  return [];
}

function classicState(options = {}) {
  const gs = new GameState({ risk: { factions: [] } }, territories, continents);
  gs.mapId = 'classic';
  gs.gameOptions = {
    landBridges: true,
    extraPacificBridges: true,
    landBridgeBlocking: true,
    techSet: 'classic',
    ...options,
  };
  return gs;
}

console.log('=== stamp ===');
{
  const html = readFileSync(join(root, 'index.html'), 'utf8');
  check('display stamp is V2.81.57-unified.105', GAME_VERSION === STAMP);
  check('schema stays 12', SCHEMA_VERSION === 12);
  check('index.html pins .100', [
    `name="tr-game-version" content="${STAMP}"`,
    `window.__TR_GAME_VERSION = '${STAMP}'`,
    `var LOCKED = '${STAMP}'`,
    `style.css?v=${STAMP}`,
    `src/main.js?v=${STAMP}`,
  ].every((pin) => html.includes(pin)));
  check('no .99 pin remains', !html.includes('unified.99'));
}

console.log('=== (a) SA–Africa land bridge ===');
{
  const gs = classicState();
  const zones = gs.landBridgeSeaZones('Brazil', 'French West Africa');
  check('SA–Africa sea zones are South Brazil and West Africa only',
    sameSet(zones, ['South Brazil Sea Zone', 'West Africa Sea Zone']), zones);
  check('SA–Africa sea zones omit North Brazil Sea Zone',
    !zones.includes('North Brazil Sea Zone'), zones);

  const path = drawnPath('Brazil', 'French West Africa');
  check('SA–Africa has a drawn path', Array.isArray(path) && path.length >= 2, path);
  const hits = samplePath(path || []);
  check('SA–Africa path stays out of North Brazil Sea Zone',
    !hits.has('North Brazil Sea Zone'), [...hits]);
  check('SA–Africa path crosses South Brazil Sea Zone',
    hits.has('South Brazil Sea Zone'), [...hits]);
  check('SA–Africa path crosses West Africa Sea Zone',
    hits.has('West Africa Sea Zone'), [...hits]);
  const waterHits = [...hits].filter((name) => byName[name]?.isWater);
  check('SA–Africa path water hits are only the two named sea zones',
    waterHits.every((name) => name === 'South Brazil Sea Zone' || name === 'West Africa Sea Zone'),
    waterHits);

  check('SA–Africa drawn path has no downward detour',
    Array.isArray(path) && path.length >= 2 && path.every((point, i) => (
      i === 0 || (path[i][1] <= path[i - 1][1] && path[i][0] >= path[i - 1][0])
    )), path);
  const fineHits = samplePath(path || [], byName, Math.max(1, Math.ceil(Math.hypot(
    (path?.[path.length - 1]?.[0] || 0) - (path?.[0]?.[0] || 0),
    (path?.[path.length - 1]?.[1] || 0) - (path?.[0]?.[1] || 0),
  ))));
  const fineWater = [...fineHits].filter((name) => byName[name]?.isWater).sort();
  check('SA–Africa 1px water hits are strictly South Brazil and West Africa',
    sameSet(fineWater, ['South Brazil Sea Zone', 'West Africa Sea Zone']), fineWater);

  gs.units['North Brazil Sea Zone'] = [{ type: 'destroyer', quantity: 1, owner: 'Germans' }];
  gs.players = [{ id: 'Americans', name: 'US' }, { id: 'Germans', name: 'Germany' }];
  gs.areAllies = () => false;
  check('a warship in North Brazil Sea Zone does not block SA–Africa',
    gs.landBridgeBlocks('Brazil', 'French West Africa', 'Americans') === false);
  gs.units['South Brazil Sea Zone'] = [{ type: 'destroyer', quantity: 1, owner: 'Germans' }];
  check('a warship in South Brazil Sea Zone blocks SA–Africa',
    gs.landBridgeBlocks('Brazil', 'French West Africa', 'Americans') === true);
}

console.log('=== (b) Hawaii–West US land bridge ===');
{
  const gs = classicState();
  check('Classic extra Pacific bridges include Hawaiian Islands–West US',
    gs.hasLandBridge('Hawaiian Islands', 'West US') === true);
  check('Classic does not add Hawaiian Islands–Mexico',
    gs.hasLandBridge('Hawaiian Islands', 'Mexico') === false);
  const zones = gs.landBridgeSeaZones('Hawaiian Islands', 'West US');
  check('Hawaii–West US sea zones are Hawaii and West US only',
    sameSet(zones, ['Hawaii Sea Zone', 'West US Sea Zone']), zones);
  check('Hawaii–West US sea zones omit Mexico Sea Zone',
    !zones.includes('Mexico Sea Zone'), zones);

  const path = drawnPath('Hawaiian Islands', 'West US');
  check('Hawaii–West US has a drawn path', Array.isArray(path) && path.length >= 2, path);
  const hits = samplePath(path || []);
  check('Hawaii–West US path stays out of Mexico', !hits.has('Mexico'), [...hits]);
  check('Hawaii–West US path stays out of Mexico Sea Zone',
    !hits.has('Mexico Sea Zone'), [...hits]);
  check('Hawaii–West US path crosses Hawaii Sea Zone', hits.has('Hawaii Sea Zone'), [...hits]);
  check('Hawaii–West US path crosses West US Sea Zone', hits.has('West US Sea Zone'), [...hits]);
  const westUsEnd = path[path.length - 1][0] > path[0][0] ? path[path.length - 1] : path[0];
  const mexicoMinY = byName.Mexico.polygons.flat().reduce((min, p) => Math.min(min, p[1]), Infinity);
  check('Hawaii–West US West US endpoint sits higher than Mexico',
    westUsEnd[1] < mexicoMinY - 40, westUsEnd);

  gs.players = [{ id: 'Americans', name: 'US' }, { id: 'Japanese', name: 'Japan' }];
  gs.areAllies = () => false;
  gs.units['Mexico Sea Zone'] = [{ type: 'destroyer', quantity: 1, owner: 'Japanese' }];
  check('a warship in Mexico Sea Zone does not block Hawaii–West US',
    gs.landBridgeBlocks('Hawaiian Islands', 'West US', 'Americans') === false);
}

console.log('=== (c) sea-zone hover lists land bridges ===');
{
  const gs = classicState();
  const tooltipSrc = readFileSync(join(root, 'src/ui/territoryTooltip.js'), 'utf8');
  check('tooltip lists land-bridge hover lines',
    tooltipSrc.includes('tt-land-bridge') && tooltipSrc.includes('seaZoneLandBridgeHoverLines'));

  const expectLine = (zone, line) => {
    const lines = hoverLines(gs, zone);
    check(`${zone} lists ${line}`, lines.includes(line), lines);
  };
  expectLine('West Africa Sea Zone', 'Land Bridge: Brazil ↔ French West Africa');
  expectLine('South Brazil Sea Zone', 'Land Bridge: Brazil ↔ French West Africa');
  expectLine('Hawaii Sea Zone', 'Land Bridge: West US ↔ Hawaiian Islands');
  expectLine('West US Sea Zone', 'Land Bridge: West US ↔ Hawaiian Islands');

  check('North Brazil Sea Zone does not list SA–Africa',
    !hoverLines(gs, 'North Brazil Sea Zone')
      .some((line) => line.includes('Brazil') && line.includes('French West Africa')),
    hoverLines(gs, 'North Brazil Sea Zone'));
  check('Mexico Sea Zone does not list Hawaii–West US',
    !hoverLines(gs, 'Mexico Sea Zone')
      .some((line) => line.includes('Hawaiian Islands') && line.includes('West US')),
    hoverLines(gs, 'Mexico Sea Zone'));

  for (const [a, b] of gs.activeLandBridges()) {
    for (const zone of gs.landBridgeSeaZones(a, b)) {
      const lines = hoverLines(gs, zone);
      const listed = lines.some((line) => line.includes(a) && line.includes(b));
      check(`${zone} lists ${a} ↔ ${b}`, listed, lines);
    }
  }

  const extrasOff = classicState({ extraPacificBridges: false });
  check('Hawaii Sea Zone omits West US when extra Pacific bridges are off',
    !hoverLines(extrasOff, 'Hawaii Sea Zone').some((line) => line.includes('West US')),
    hoverLines(extrasOff, 'Hawaii Sea Zone'));

  const sphere = classicState({ techSet: 'battleSphere' });
  check('Battle Sphere still lists SA–Africa on West Africa Sea Zone',
    hoverLines(sphere, 'West Africa Sea Zone')
      .includes('Land Bridge: Brazil ↔ French West Africa'));

  const tooltip = new TerritoryTooltip(continents);
  tooltip.setGameState(gs);
  tooltip.show(byName['West Africa Sea Zone'], 40, 40);
  check('hover card HTML lists the SA–Africa land bridge',
    String(tooltip.el.innerHTML).includes('Land Bridge: Brazil ↔ French West Africa'),
    tooltip.el.innerHTML);
  tooltip.show(byName['North Brazil Sea Zone'], 40, 40);
  check('North Brazil hover card does not list SA–Africa',
    !String(tooltip.el.innerHTML).includes('French West Africa'),
    tooltip.el.innerHTML);
  tooltip.show(byName['Hawaii Sea Zone'], 40, 40);
  check('Hawaii hover card lists Hawaiian Islands and West US',
    String(tooltip.el.innerHTML).includes('Hawaiian Islands')
    && String(tooltip.el.innerHTML).includes('West US'),
    tooltip.el.innerHTML);
}

console.log('=== Pacific hover still lists that map\'s bridges ===');
{
  const pacificTerritories = JSON.parse(readFileSync(join(root, 'data/maps/pacific/territories.json'), 'utf8'));
  const pacificContinents = JSON.parse(readFileSync(join(root, 'data/maps/pacific/continents.json'), 'utf8'));
  registerBoard('pacific', {
    territories: pacificTerritories,
    continents: pacificContinents,
    setup: {},
  });
  const gs = new GameState({ risk: { factions: [] } }, pacificTerritories, pacificContinents);
  gs.mapId = 'pacific';
  gs.gameOptions = { landBridges: true };
  const zones = gs.landBridgeSeaZones('Hawaiian Islands', 'Mexico');
  check('Pacific Hawaiian Islands–Mexico still has sea zones', zones.length > 0, zones);
  for (const zone of zones) {
    check(`Pacific ${zone} lists Hawaiian Islands ↔ Mexico`,
      hoverLines(gs, zone).includes('Land Bridge: Hawaiian Islands ↔ Mexico'),
      hoverLines(gs, zone));
  }
}

if (failures) {
  console.error(`\n${failures} failure(s)`);
  process.exit(1);
}
console.log('\nAll unified.100 land-bridge checks passed');

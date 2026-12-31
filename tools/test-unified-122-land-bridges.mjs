// V2.81.57-unified.123 — East Indies–Australia and Australia–New Zealand
// land bridges cross only the two named sea zones on Classic and Classic-Beta.
// Run: node tools/test-unified-122-land-bridges.mjs

import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const STAMP = 'V2.81.57-unified.123';

if (typeof globalThis.localStorage === 'undefined') {
  const mem = new Map();
  globalThis.localStorage = {
    getItem(key) { return mem.has(key) ? mem.get(key) : null; },
    setItem(key, value) { mem.set(key, String(value)); },
    removeItem(key) { mem.delete(key); },
  };
}

const { GAME_VERSION, SCHEMA_VERSION } = await import(pathToFileURL(join(root, 'src/version.js')).href);
const { GameState } = await import(pathToFileURL(join(root, 'src/state/gameState.js')).href);
const { applyClassicBetaTerritories } = await import(pathToFileURL(join(root, 'src/map/classicBetaBoard.js')).href);
const {
  landBridgeDrawnPath,
  landBridgeStrokeSeaZones,
  seaZoneLandBridgeHoverLines,
} = await import(pathToFileURL(join(root, 'src/map/landBridges.js')).href);

const classicTerritories = JSON.parse(readFileSync(join(root, 'data/territories.json'), 'utf8'));
const continents = JSON.parse(readFileSync(join(root, 'data/continents.json'), 'utf8'));
const betaTerritories = applyClassicBetaTerritories(classicTerritories);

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

function sampleWater(path, lookup) {
  const hits = new Set();
  if (!path || path.length < 2) return hits;
  for (let s = 0; s < path.length - 1; s++) {
    const [x1, y1] = path[s];
    const [x2, y2] = path[s + 1];
    const steps = Math.max(1, Math.ceil(Math.hypot(x2 - x1, y2 - y1)));
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const x = x1 + (x2 - x1) * t;
      const y = y1 + (y2 - y1) * t;
      for (const territory of Object.values(lookup)) {
        if (!territory?.isWater) continue;
        if ((territory.polygons || []).some((ring) => pointInRing(x, y, ring))) {
          hits.add(territory.name);
        }
      }
    }
  }
  return hits;
}

function boardState(territories, mapId) {
  const gs = new GameState({ risk: { factions: [] } }, territories, continents);
  gs.mapId = mapId;
  gs.gameOptions = {
    landBridges: true,
    extraPacificBridges: true,
    landBridgeBlocking: true,
    techSet: 'classic',
  };
  return gs;
}

const BRIDGES = [
  {
    t1: 'East Indies',
    t2: 'Australia',
    zones: ['East Indies Sea Zone', 'West Australia Sea Zone'],
    banned: ['North Australia Sea Zone', 'East Compass Sea Zone', 'South Australia Sea Zone'],
    hoverOn: ['East Indies Sea Zone', 'West Australia Sea Zone'],
    hoverOff: ['North Australia Sea Zone'],
    line: 'Land Bridge: East Indies ↔ Australia',
  },
  {
    t1: 'Australia',
    t2: 'New Zealand',
    zones: ['South Australia Sea Zone', 'New Zealand Sea Zone'],
    banned: ['North Australia Sea Zone', 'West Australia Sea Zone'],
    hoverOn: ['South Australia Sea Zone', 'New Zealand Sea Zone'],
    hoverOff: ['North Australia Sea Zone'],
    line: 'Land Bridge: Australia ↔ New Zealand',
  },
];

console.log('=== stamp ===');
{
  const html = readFileSync(join(root, 'index.html'), 'utf8');
  check('display stamp is V2.81.57-unified.123', GAME_VERSION === STAMP);
  check('schema stays 13', SCHEMA_VERSION === 13);
  check('index.html pins .122', [
    `name="tr-game-version" content="${STAMP}"`,
    `window.__TR_GAME_VERSION = '${STAMP}'`,
    `var LOCKED = '${STAMP}'`,
    `style.css?v=${STAMP}`,
    `src/main.js?v=${STAMP}`,
  ].every((pin) => html.includes(pin)));
}

for (const [label, territories, mapId] of [
  ['Classic', classicTerritories, 'classic'],
  ['Classic-Beta', betaTerritories, 'classic-beta'],
]) {
  const byName = Object.fromEntries(territories.map((row) => [row.name, row]));
  const gs = boardState(territories, mapId);
  console.log(`=== ${label} bridges ===`);
  check(`${label} still connects East Indies to Australia`,
    gs.hasLandBridge('East Indies', 'Australia') === true);
  check(`${label} still connects Australia to New Zealand`,
    gs.hasLandBridge('Australia', 'New Zealand') === true);

  for (const bridge of BRIDGES) {
    const zones = gs.landBridgeSeaZones(bridge.t1, bridge.t2);
    check(`${label} ${bridge.t1}–${bridge.t2} sea zones are exactly the two named zones`,
      sameSet(zones, bridge.zones), zones);
    for (const banned of bridge.banned) {
      check(`${label} ${bridge.t1}–${bridge.t2} omits ${banned}`,
        !zones.includes(banned), zones);
    }

    const path = landBridgeDrawnPath(bridge.t1, bridge.t2);
    check(`${label} ${bridge.t1}–${bridge.t2} has a drawn path`,
      Array.isArray(path) && path.length >= 2, path);
    const water = [...sampleWater(path || [], byName)].sort();
    check(`${label} ${bridge.t1}–${bridge.t2} 1px water hits are only the two named sea zones`,
      sameSet(water, bridge.zones), water);
    const stroke = landBridgeStrokeSeaZones(bridge.t1, bridge.t2, byName);
    check(`${label} ${bridge.t1}–${bridge.t2} stroke zones match the named pair`,
      sameSet(stroke, bridge.zones), stroke);

    for (const zone of bridge.hoverOn) {
      const lines = seaZoneLandBridgeHoverLines(gs, zone);
      check(`${label} ${zone} tooltip lists ${bridge.line}`,
        lines.includes(bridge.line), lines);
    }
    for (const zone of bridge.hoverOff) {
      const lines = seaZoneLandBridgeHoverLines(gs, zone);
      check(`${label} ${zone} tooltip does not list ${bridge.line}`,
        !lines.includes(bridge.line), lines);
    }
  }

  check(`${label} Brazil–French West Africa stays South Brazil and West Africa`,
    sameSet(gs.landBridgeSeaZones('Brazil', 'French West Africa'),
      ['South Brazil Sea Zone', 'West Africa Sea Zone']));
}

if (failures) {
  console.error(`\n${failures} failed`);
  process.exit(1);
}
console.log('\nall unified.122 land bridge checks passed');

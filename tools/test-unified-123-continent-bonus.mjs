// V2.81.57-unified.123 — Continent Values for IPC Bonus slider.
// New games pay land-territory count times the slider (default 3).
// An old save with no setting keeps the catalog continent bonuses.
// Run: node tools/test-unified-123-continent-bonus.mjs

import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const STAMP = 'V2.81.57-unified.123';

if (typeof globalThis.document === 'undefined') {
  const mk = () => ({
    style: {},
    classList: { add() {}, remove() {}, contains() { return false; }, toggle() {} },
    appendChild(c) { return c; },
    querySelector() { return null; },
    querySelectorAll() { return []; },
    addEventListener() {},
    setAttribute() {},
    removeAttribute() {},
    innerHTML: '',
  });
  globalThis.document = {
    documentElement: mk(),
    body: mk(),
    createElement: mk,
    getElementById() { return null; },
  };
}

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
const { registerBoard } = await import(pathToFileURL(join(root, 'src/map/boardCatalog.js')).href);
const { applyClassicBetaTerritories } = await import(pathToFileURL(join(root, 'src/map/classicBetaBoard.js')).href);
const {
  DEFAULT_GAME_OPTIONS,
  continentIpcBonusValue,
  continentLandTerritoryCount,
  normalizeGameOptions,
} = await import(pathToFileURL(join(root, 'src/gameOptions.js')).href);
const { renderGameOptionsPanel, readGameOptionsFrom } = await import(pathToFileURL(join(root, 'src/ui/gameOptionsPanel.js')).href);
const { RulesPanel } = await import(pathToFileURL(join(root, 'src/ui/rulesPanel.js')).href);

const classicSetup = JSON.parse(readFileSync(join(root, 'data/setup.json'), 'utf8'));
const classicTerritories = JSON.parse(readFileSync(join(root, 'data/territories.json'), 'utf8'));
const classicContinents = JSON.parse(readFileSync(join(root, 'data/continents.json'), 'utf8'));
const pacificSetup = JSON.parse(readFileSync(join(root, 'data/maps/pacific/setup.json'), 'utf8'));
const pacificTerritories = JSON.parse(readFileSync(join(root, 'data/maps/pacific/territories.json'), 'utf8'));
const pacificContinents = JSON.parse(readFileSync(join(root, 'data/maps/pacific/continents.json'), 'utf8'));
const betaTerritories = applyClassicBetaTerritories(classicTerritories);

registerBoard('classic', { territories: classicTerritories, continents: classicContinents, setup: classicSetup });
registerBoard('classic-beta', { territories: betaTerritories, continents: classicContinents, setup: classicSetup });
registerBoard('pacific', { territories: pacificTerritories, continents: pacificContinents, setup: pacificSetup });

let failures = 0;
const check = (label, cond, extra) => {
  if (!cond) {
    failures += 1;
    console.error('FAIL:', label, extra === undefined ? '' : extra);
  } else console.log('ok  :', label);
};

function quiet(gs) {
  gs._notify = () => {};
  gs.autoSave = () => {};
}

function landLookup(territories) {
  const byName = {};
  for (const row of territories) byName[row.name] = row;
  return byName;
}

function seats(setup, n = 2) {
  return (setup.risk?.factions || setup.classic?.factions || []).slice(0, n).map((faction) => ({
    ...faction,
    name: faction.name || faction.id,
  }));
}

console.log('=== stamp ===');
{
  const html = readFileSync(join(root, 'index.html'), 'utf8');
  check('display stamp is V2.81.57-unified.123', GAME_VERSION === STAMP);
  check('schema stays 13', SCHEMA_VERSION === 13);
  check('index.html pins .123', [
    `name="tr-game-version" content="${STAMP}"`,
    `window.__TR_GAME_VERSION = '${STAMP}'`,
    `var LOCKED = '${STAMP}'`,
    `style.css?v=${STAMP}`,
    `src/main.js?v=${STAMP}`,
  ].every((pin) => html.includes(pin)));
}

console.log('=== options ===');
{
  check('default slider is 3', DEFAULT_GAME_OPTIONS.continentIpcBonus === 3);
  check('normalize omits a missing slider so old saves keep catalog bonuses',
    normalizeGameOptions(null).continentIpcBonus === undefined
    && normalizeGameOptions({}).continentIpcBonus === undefined);
  check('slider clamps to 1–5',
    normalizeGameOptions({ continentIpcBonus: 1 }).continentIpcBonus === 1
    && normalizeGameOptions({ continentIpcBonus: 5 }).continentIpcBonus === 5
    && normalizeGameOptions({ continentIpcBonus: 9 }).continentIpcBonus === 3);
  const html = renderGameOptionsPanel(null, { editable: true });
  check('options panel labels the slider',
    html.includes('Continent Values for IPC Bonus')
    && html.includes('data-go="continentIpcBonus"')
    && html.includes('min="1"')
    && html.includes('max="5"')
    && html.includes('value="3"'));
  check('one slider, not a duplicate toggle',
    (html.match(/data-go="continentIpcBonus"/g) || []).length === 1
    && !html.includes('data-go="continentBonus"'));
  check('options panel shows visible help under the slider',
    html.includes('go-help')
    && html.includes('land territories times this number')
    && html.includes('Default 3')
    && html.includes('original continent bonuses'));
  const rules = new RulesPanel();
  const rulesHtml = rules.el?.innerHTML || '';
  check('How to Play describes the continent slider and default',
    rulesHtml.includes('Continent Values for IPC Bonus')
    && rulesHtml.includes('1–5, default 3')
    && rulesHtml.includes('land-territory count')
    && rulesHtml.includes('original continent bonuses')
    && !rulesHtml.includes('Control all territories in a continent for bonus IPCs.'));
}

console.log('=== per map bonus = territories × N ===');
const maps = [
  { id: 'classic', setup: classicSetup, territories: classicTerritories, continents: classicContinents },
  { id: 'classic-beta', setup: classicSetup, territories: betaTerritories, continents: classicContinents },
  { id: 'pacific', setup: pacificSetup, territories: pacificTerritories, continents: pacificContinents },
];

for (const map of maps) {
  const lookup = landLookup(map.territories);
  for (const n of [1, 3, 5]) {
    const gs = new GameState(map.setup, map.territories, map.continents);
    quiet(gs);
    gs.initGame('risk', seats(map.setup), {
      mapId: map.id,
      gameOptions: { continentIpcBonus: n },
    });
    let ok = gs.gameOptions.continentIpcBonus === n;
    for (const catalog of map.continents) {
      const live = gs.continents.find((row) => row.name === catalog.name);
      const lands = continentLandTerritoryCount(catalog, lookup);
      const expected = lands * n;
      if (!live || live.bonus !== expected) {
        ok = false;
        check(`${map.id} ${catalog.name} × ${n}`, false, { live: live?.bonus, expected, lands });
      }
      if (continentIpcBonusValue(catalog, gs.gameOptions, lookup) !== expected) ok = false;
    }
    check(`${map.id} bonus = land territories × ${n}`, ok);
    const catalogUntouched = map.continents.every((row, i) => row.bonus === JSON.parse(
      readFileSync(join(root, map.id === 'pacific' ? 'data/maps/pacific/continents.json' : 'data/continents.json'), 'utf8'),
    )[i].bonus);
    check(`${map.id} catalog JSON is not mutated at × ${n}`, catalogUntouched);
  }

  const fresh = new GameState(map.setup, map.territories, map.continents);
  quiet(fresh);
  fresh.initGame('risk', seats(map.setup), { mapId: map.id, gameOptions: {} });
  check(`${map.id} new game defaults to 3`, fresh.gameOptions.continentIpcBonus === 3);
  const sample = map.continents[0];
  const liveSample = fresh.continents.find((row) => row.name === sample.name);
  check(`${map.id} default 3 uses territories × 3`,
    liveSample?.bonus === continentLandTerritoryCount(sample, lookup) * 3,
    { live: liveSample?.bonus, lands: continentLandTerritoryCount(sample, lookup) });
}

console.log('=== income uses the stamped bonus ===');
{
  const gs = new GameState(classicSetup, classicTerritories, classicContinents);
  quiet(gs);
  gs.initGame('risk', seats(classicSetup), { gameOptions: { continentIpcBonus: 5 } });
  const playerId = gs.players[0].id;
  const southAmerica = gs.continents.find((row) => row.name === 'South America');
  for (const name of southAmerica.territories) {
    gs.territoryState[name] = { ...(gs.territoryState[name] || {}), owner: playerId };
  }
  const payout = gs.incomePayout(playerId);
  const line = (payout.lines || []).find((row) => row.kind === 'bonus' && row.name === 'South America');
  check('holding South America pays 4 × 5',
    southAmerica.bonus === 20 && line?.ipc === 20, { bonus: southAmerica.bonus, line });
}

console.log('=== old save keeps catalog bonuses ===');
{
  const gs = new GameState(classicSetup, classicTerritories, classicContinents);
  quiet(gs);
  gs.initGame('risk', seats(classicSetup), { gameOptions: { continentIpcBonus: 3 } });
  const saved = gs.toJSON();
  delete saved.gameOptions.continentIpcBonus;
  const peer = new GameState(classicSetup, classicTerritories, classicContinents);
  quiet(peer);
  peer.loadFromJSON(saved);
  const middleEast = peer.continents.find((row) => row.name === 'Middle East');
  const catalog = classicContinents.find((row) => row.name === 'Middle East');
  check('old save has no slider field', peer.gameOptions.continentIpcBonus === undefined);
  check('old save keeps Middle East catalog bonus 18',
    middleEast?.bonus === 18 && catalog.bonus === 18, { live: middleEast?.bonus });
  check('old save keeps every catalog bonus',
    classicContinents.every((row) => peer.continents.find((live) => live.name === row.name)?.bonus === row.bonus));
}

console.log('=== options UI read ===');
{
  const panel = {
    querySelector(sel) {
      if (sel === '[data-game-options]') return this;
      if (sel === '[data-go="continentIpcBonus"]') return { type: 'range', value: '5' };
      return null;
    },
    querySelectorAll() { return []; },
    dataset: {},
  };
  const read = readGameOptionsFrom(panel);
  check('reading the slider stores 5', read.continentIpcBonus === 5, read.continentIpcBonus);
}

if (failures) {
  console.error(`\n${failures} check(s) failed`);
  process.exit(1);
}
console.log('\nAll unified.123 continent-bonus checks passed');

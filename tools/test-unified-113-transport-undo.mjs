// V2.81.57-unified.122 — transport load/move/unload undo is one step at a time,
// and Develop Tech category buttons read Roll Banked <Category> <N>.
// Run: node tools/test-unified-113-transport-undo.mjs

import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const STAMP = 'V2.81.57-unified.122';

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
    textContent: '',
    style: {},
    dataset: {},
    children: [],
    classList: { add() {}, remove() {}, contains() { return false; }, toggle() {} },
    appendChild(child) { this.children.push(child); return child; },
    querySelector() { return null; },
    querySelectorAll() { return []; },
    addEventListener() {},
    setAttribute() {},
    removeAttribute() {},
    contains() { return false; },
  };
}

globalThis.document ??= {
  documentElement: makeEl(),
  body: makeEl(),
  createElement: makeEl,
  getElementById() { return null; },
};

const unitDefs = JSON.parse(readFileSync(join(root, 'data/units.json'), 'utf8'));
const { GAME_VERSION, SCHEMA_VERSION } = await import(pathToFileURL(join(root, 'src/version.js')).href);
const { GameState, GAME_PHASES, TURN_PHASES } = await import(pathToFileURL(join(root, 'src/state/gameState.js')).href);
const { PlayerPanel } = await import(pathToFileURL(join(root, 'src/ui/playerPanel.js')).href);
const { TechUI } = await import(pathToFileURL(join(root, 'src/ui/techUI.js')).href);
const { territoryHasMovableUnits, unitRowMovable } = await import(pathToFileURL(join(root, 'src/state/combatMoveEligibility.js')).href);
const { rollBankedLabel } = await import(pathToFileURL(join(root, 'src/state/battleSphere.js')).href);

let failures = 0;
const check = (label, cond, extra) => {
  if (!cond) {
    failures += 1;
    console.error('FAIL:', label, extra === undefined ? '' : extra);
  } else console.log('ok  :', label);
};

const TERR = [
  { name: 'Japan', isWater: false, connections: ['Japan Sea Zone'] },
  { name: 'Japan Sea Zone', isWater: true, connections: ['Japan', 'Kwangtung Sea Zone', 'Soviet Far East Sea Zone', 'Okinawa Sea Zone'] },
  { name: 'Kwangtung Sea Zone', isWater: true, connections: ['Japan Sea Zone'] },
  { name: 'Soviet Far East Sea Zone', isWater: true, connections: ['Japan Sea Zone', 'Soviet Far East'] },
  { name: 'Soviet Far East', isWater: false, connections: ['Soviet Far East Sea Zone'] },
  { name: 'Okinawa Sea Zone', isWater: true, connections: ['Japan Sea Zone'] },
  { name: 'Manchuria', isWater: false, connections: ['Japan'] },
];

function quiet(gs) {
  gs._notify = () => {};
  gs.autoSave = () => {};
}

function board() {
  const gs = new GameState({ risk: { factions: [] } }, TERR.map((row) => ({ ...row, connections: row.connections.slice() })), []);
  quiet(gs);
  gs.players = [
    { id: 'Japanese', name: 'Japan', isAI: false },
    { id: 'Russians', name: 'Russia', isAI: false },
  ];
  gs.currentPlayerIndex = 0;
  gs.phase = GAME_PHASES.PLAYING;
  gs.turnPhase = TURN_PHASES.COMBAT_MOVE;
  gs.territoryState = {
    Japan: { owner: 'Japanese', isCapital: true },
    'Japan Sea Zone': {},
    'Kwangtung Sea Zone': {},
    'Soviet Far East Sea Zone': {},
    'Soviet Far East': { owner: 'Russians' },
    'Okinawa Sea Zone': {},
    Manchuria: { owner: 'Japanese' },
  };
  gs.playerState = {
    Japanese: { ipcs: 40, capitalTerritory: 'Japan', hasPlacedCapital: true },
    Russians: { ipcs: 20, capitalTerritory: 'Soviet Far East', hasPlacedCapital: true },
  };
  gs.friendlyTerritoriesAtTurnStart = new Set(['Japan', 'Manchuria']);
  gs.units = {
    Japan: [{ type: 'infantry', quantity: 3, owner: 'Japanese' }],
    'Kwangtung Sea Zone': [{ type: 'transport', quantity: 1, owner: 'Japanese' }],
    'Japan Sea Zone': [],
    'Soviet Far East Sea Zone': [],
    'Soviet Far East': [],
    'Okinawa Sea Zone': [],
    Manchuria: [{ type: 'infantry', quantity: 2, owner: 'Japanese' }],
  };
  gs._aaUnitDefs = unitDefs;
  return gs;
}

function transportIn(gs, zone) {
  return (gs.units[zone] || []).find((unit) => unit.type === 'transport' && unit.owner === 'Japanese') || null;
}

function cargoCount(gs, zone) {
  return (transportIn(gs, zone)?.cargo || []).length;
}

function infantryIn(gs, zone) {
  return (gs.units[zone] || [])
    .filter((unit) => unit.type === 'infantry' && unit.owner === 'Japanese')
    .reduce((sum, unit) => sum + (Number(unit.quantity) || 0), 0);
}

function panelFor(gs) {
  const pp = Object.create(PlayerPanel.prototype);
  pp.gameState = gs;
  pp.unitDefs = unitDefs;
  pp.territories = Object.fromEntries(TERR.map((row) => [row.name, row]));
  pp.moveSelectedUnits = {};
  return pp;
}

function selectable(gs, name) {
  const terr = TERR.find((row) => row.name === name);
  const player = gs.currentPlayer;
  if (territoryHasMovableUnits(gs, terr, player, unitDefs)) return true;
  const rows = panelFor(gs)._getMovableUnits(terr, player);
  return rows.length > 0;
}

function anySelectable(gs) {
  return ['Japan', 'Japan Sea Zone', 'Kwangtung Sea Zone', 'Soviet Far East Sea Zone', 'Manchuria']
    .some((name) => selectable(gs, name));
}

function playTesterChain(gs) {
  const sail1 = gs.moveUnits('Kwangtung Sea Zone', 'Japan Sea Zone', [{ type: 'transport', quantity: 1 }], unitDefs);
  const load = gs.moveUnits('Japan', 'Japan Sea Zone', [{ type: 'infantry', quantity: 1 }], unitDefs);
  const hull = transportIn(gs, 'Japan Sea Zone');
  const sail2 = gs.moveUnits('Japan Sea Zone', 'Soviet Far East Sea Zone', [], unitDefs, { shipIds: [hull.id] });
  const live = (gs.units['Soviet Far East Sea Zone'] || []).filter((unit) => unit.type === 'transport' && unit.owner === 'Japanese');
  const idx = live.findIndex((unit) => unit.id === hull.id);
  const unload = gs.unloadTransport('Soviet Far East Sea Zone', idx, 'Soviet Far East');
  return { sail1, load, sail2, unload, hullId: hull.id };
}

console.log('=== stamp ===');
{
  const html = readFileSync(join(root, 'index.html'), 'utf8');
  check('display stamp is V2.81.57-unified.122', GAME_VERSION === STAMP);
  check('schema stays 13', SCHEMA_VERSION === 13);
  check('index.html pins .114', [
    `name="tr-game-version" content="${STAMP}"`,
    `window.__TR_GAME_VERSION = '${STAMP}'`,
    `var LOCKED = '${STAMP}'`,
    `style.css?v=${STAMP}`,
    `src/main.js?v=${STAMP}`,
  ].every((pin) => html.includes(pin)));
}

console.log('=== tester chain undoes one step at a time ===');
{
  const gs = board();
  const played = playTesterChain(gs);
  check('the tester chain succeeds',
    played.sail1.success && played.load.success && played.sail2.success && played.unload.success,
    played);
  check('history holds four separate steps', (gs.moveHistory || []).length === 4, gs.moveHistory);
  check('the infantry is ashore in Soviet Far East',
    infantryIn(gs, 'Soviet Far East') === 1 && gs.getOwner('Soviet Far East') === 'Japanese');

  const undoUnload = gs.undoLastMove();
  check('first undo reverts only the unload',
    undoUnload.success === true && undoUnload.undone === 1 && (gs.moveHistory || []).length === 3,
    undoUnload);
  check('the infantry is back on the transport in Soviet Far East Sea Zone',
    cargoCount(gs, 'Soviet Far East Sea Zone') === 1
    && infantryIn(gs, 'Soviet Far East') === 0
    && gs.getOwner('Soviet Far East') === 'Russians',
    gs.units);
  check('units stay selectable after the unload undo',
    anySelectable(gs) && selectable(gs, 'Japan') && selectable(gs, 'Manchuria')
    && selectable(gs, 'Soviet Far East Sea Zone'));

  const undoSail2 = gs.undoLastMove();
  const backJapanSea = transportIn(gs, 'Japan Sea Zone');
  check('second undo reverts only the sail into Soviet Far East Sea Zone',
    undoSail2.success === true && undoSail2.undone === 1 && (gs.moveHistory || []).length === 2,
    undoSail2);
  check('the loaded transport is back in Japan Sea Zone with one movement spent',
    !!backJapanSea && cargoCount(gs, 'Japan Sea Zone') === 1
    && (Number(backJapanSea.movementUsed) || 0) === 1
    && backJapanSea.moved !== true,
    backJapanSea);

  const saved = gs.toJSON();
  const resumed = board();
  resumed.loadFromJSON(saved);
  quiet(resumed);
  resumed.turnPhase = TURN_PHASES.COMBAT_MOVE;
  resumed._aaUnitDefs = unitDefs;
  check('save and resume mid-phase keeps the loaded transport in Japan Sea Zone',
    cargoCount(resumed, 'Japan Sea Zone') === 1 && (resumed.moveHistory || []).length === 2,
    { cargo: cargoCount(resumed, 'Japan Sea Zone'), hist: resumed.moveHistory?.length });

  const undoLoad = resumed.undoLastMove();
  check('third undo reverts only the load',
    undoLoad.success === true && undoLoad.undone === 1 && (resumed.moveHistory || []).length === 1,
    undoLoad);
  check('the infantry is back in Japan and the transport is empty',
    infantryIn(resumed, 'Japan') === 3 && cargoCount(resumed, 'Japan Sea Zone') === 0,
    resumed.units);
  check('units stay selectable after the load undo',
    selectable(resumed, 'Japan') && selectable(resumed, 'Japan Sea Zone') && selectable(resumed, 'Manchuria'));

  const undoSail1 = resumed.undoLastMove();
  const home = transportIn(resumed, 'Kwangtung Sea Zone');
  check('fourth undo reverts the original Kwangtung sail',
    undoSail1.success === true && undoSail1.undone === 1 && (resumed.moveHistory || []).length === 0,
    undoSail1);
  check('the transport is back in Kwangtung Sea Zone with movement restored',
    !!home && !(Number(home.movementUsed) > 0) && home.moved !== true
    && !transportIn(resumed, 'Japan Sea Zone'),
    { home, japanSea: resumed.units['Japan Sea Zone'] });
  check('Japan infantry and the restored transport stay selectable',
    selectable(resumed, 'Japan') && selectable(resumed, 'Kwangtung Sea Zone') && selectable(resumed, 'Manchuria'));
  check('every Japan infantry row is movable again',
    (resumed.units.Japan || []).every((unit) => unitRowMovable(resumed, unit, TERR[0], resumed.currentPlayer, unitDefs)));

  const again = resumed.moveUnits('Kwangtung Sea Zone', 'Japan Sea Zone', [{ type: 'transport', quantity: 1 }], unitDefs);
  check('a new combat move works after the full undo chain', again.success === true, again);
  const land = resumed.moveUnits('Japan', 'Manchuria', [{ type: 'infantry', quantity: 1 }], unitDefs);
  check('a land combat move still works after the full undo chain', land.success === true, land);
}

console.log('=== multi-hop load and unload ===');
{
  const gs = board();
  gs.turnPhase = TURN_PHASES.NON_COMBAT_MOVE;
  gs.units['Kwangtung Sea Zone'] = [];
  gs.units['Japan Sea Zone'] = [{ type: 'transport', quantity: 1, owner: 'Japanese' }];
  const load = gs.moveUnits('Japan', 'Japan Sea Zone', [{ type: 'infantry', quantity: 1 }], unitDefs);
  const hull = transportIn(gs, 'Japan Sea Zone');
  const sail1 = gs.moveUnits('Japan Sea Zone', 'Okinawa Sea Zone', [], unitDefs, { shipIds: [hull.id] });
  const sail2 = gs.moveUnits('Okinawa Sea Zone', 'Japan Sea Zone', [], unitDefs, { shipIds: [hull.id] });
  const live = (gs.units['Japan Sea Zone'] || []).filter((unit) => unit.type === 'transport' && unit.owner === 'Japanese');
  const idx = live.findIndex((unit) => unit.id === hull.id);
  const unload = gs.unloadTransport('Japan Sea Zone', idx, 'Japan');
  check('multi-hop load, two sails, and unload succeed',
    load.success && sail1.success && sail2.success && unload.success,
    { load, sail1, sail2, unload });
  check('history holds the four hops', (gs.moveHistory || []).length === 4, gs.moveHistory?.length);

  const steps = [];
  for (let i = 0; i < 4; i++) {
    const before = gs.moveHistory.length;
    const undone = gs.undoLastMove();
    steps.push({ undone, before, after: gs.moveHistory.length });
  }
  check('each multi-hop undo removes exactly one step',
    steps.every((step) => step.undone?.success && step.undone.undone === 1 && step.after === step.before - 1),
    steps);
  check('the multi-hop chain restores the transport and infantry',
    !!transportIn(gs, 'Japan Sea Zone')
    && infantryIn(gs, 'Japan') === 3
    && cargoCount(gs, 'Japan Sea Zone') === 0
    && !(Number(transportIn(gs, 'Japan Sea Zone')?.movementUsed) > 0),
    gs.units);
  check('units stay selectable after the multi-hop undo',
    selectable(gs, 'Japan') && selectable(gs, 'Japan Sea Zone'));
}

console.log('=== Roll Banked category labels ===');
{
  check('the label helper writes Roll Banked Air 4', rollBankedLabel('Air', 4) === 'Roll Banked Air 4');
  const gs = board();
  gs.turnPhase = TURN_PHASES.DEVELOP_TECH;
  gs.gameOptions = {
    techSet: 'battleSphere',
    chooseTechnology: false,
    techAcquisition: 'dice',
    multipleTech: false,
    startWithRandomTech: false,
  };
  gs.playerTechs = {
    Japanese: { techTokens: 0, unlockedTechs: [] },
    Russians: { techTokens: 0, unlockedTechs: [] },
  };
  check('four Air dice and one Economy die can be bought',
    gs.purchaseTechDice('Japanese', 4, { groupId: 'air' }) === true
    && gs.purchaseTechDice('Japanese', 1, { groupId: 'economy' }) === true);
  const html = panelFor(gs)._renderInlineTech(gs.players[0]);
  check('side pane buttons read Roll Banked Category N',
    html.includes('Roll Banked Air 4')
    && html.includes('Roll Banked Naval 0')
    && html.includes('Roll Banked Land 0')
    && html.includes('Roll Banked Economy 1'),
    html.match(/pp-tech-groups[\s\S]*?<\/div>/)?.[0]);
  const techUi = new TechUI();
  techUi.gameState = gs;
  techUi._render();
  const techHtml = String(techUi.el?.innerHTML || '');
  check('the Develop Tech overlay uses the same Roll Banked labels',
    techHtml.includes('Roll Banked Air 4')
    && techHtml.includes('Roll Banked Naval 0')
    && techHtml.includes('Roll Banked Land 0')
    && techHtml.includes('Roll Banked Economy 1'),
    techHtml.match(/pp-tech-groups[\s\S]*?<\/div>/)?.[0]);
}

if (failures) {
  console.error(`\n${failures} FAILURES`);
  process.exit(1);
}
console.log('\nAll unified.113 transport undo and tech label checks passed');

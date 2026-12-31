// V2.81.57-unified.121 — Combat Move / Non-Combat Move pending confirm loop.
// Run: node tools/test-unified-118-move-confirm.mjs

import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const STAMP = 'V2.81.57-unified.121';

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
    children: [],
    classList: { add() {}, remove() {}, contains() { return false; }, toggle() { return false; } },
    appendChild(child) { this.children.push(child); return child; },
    querySelector() { return null; },
    querySelectorAll() { return []; },
    addEventListener() {},
    setAttribute() {},
    getAttribute() { return null; },
    contains() { return false; },
  };
}
if (typeof globalThis.document === 'undefined') {
  globalThis.document = {
    documentElement: makeEl(),
    body: makeEl(),
    createElement() { return makeEl(); },
    getElementById() { return makeEl(); },
    querySelector() { return null; },
    querySelectorAll() { return []; },
    addEventListener() {},
  };
}
globalThis.window ??= globalThis;
globalThis.requestAnimationFrame ??= (cb) => setTimeout(cb, 0);

const { GAME_VERSION, SCHEMA_VERSION } = await import(pathToFileURL(join(root, 'src/version.js')).href);
const { GameState, GAME_PHASES, TURN_PHASES } = await import(pathToFileURL(join(root, 'src/state/gameState.js')).href);
const { PlayerPanel, resolvePhoneMoveCta } = await import(pathToFileURL(join(root, 'src/ui/playerPanel.js')).href);
const {
  confirmMoveLabel,
  everySelectedUnitCanReach,
  previewUnitsForPendingMove,
} = await import(pathToFileURL(join(root, 'src/state/pendingMovePreview.js')).href);
const { rightClickStagesMove, tapStagesMove } = await import(pathToFileURL(join(root, 'src/ui/mapPointer.js')).href);
const unitDefs = JSON.parse(readFileSync(join(root, 'data/units.json'), 'utf8'));

let failures = 0;
const check = (label, cond, extra) => {
  if (!cond) {
    failures += 1;
    console.error('FAIL:', label, extra === undefined ? '' : extra);
  } else console.log('ok  :', label);
};

const TERRITORIES = [
  { name: 'Home', isWater: false, connections: ['Mid'] },
  { name: 'Mid', isWater: false, connections: ['Home', 'Far'] },
  { name: 'Far', isWater: false, connections: ['Mid'] },
  { name: 'Sea', isWater: true, connections: ['Home', 'Far'] },
];

function quiet(gs) {
  gs.autoSave = () => {};
  gs._notify = () => {};
}

function board(phase = TURN_PHASES.COMBAT_MOVE) {
  const gs = new GameState({ risk: { factions: [] } }, TERRITORIES.map((row) => ({
    ...row, connections: row.connections.slice(),
  })), []);
  quiet(gs);
  gs.players = [
    { id: 'Germans', name: 'Robert', isAI: false },
    { id: 'British', name: 'British', isAI: false },
  ];
  gs.currentPlayerIndex = 0;
  gs.phase = GAME_PHASES.PLAYING;
  gs.turnPhase = phase;
  gs.playerState = {
    Germans: { ipcs: 20, capitalTerritory: 'Home', hasPlacedCapital: true },
    British: { ipcs: 20, capitalTerritory: 'Far', hasPlacedCapital: true },
  };
  gs.territoryState = {
    Home: { owner: 'Germans', isCapital: true },
    Mid: { owner: 'Germans' },
    Far: { owner: phase === TURN_PHASES.COMBAT_MOVE ? 'British' : 'Germans', isCapital: true },
  };
  gs.friendlyTerritoriesAtTurnStart = new Set(['Home', 'Mid']);
  gs.units = {
    Home: [
      { type: 'infantry', quantity: 3, owner: 'Germans' },
      { type: 'armour', quantity: 1, owner: 'Germans' },
    ],
    Far: [{ type: 'infantry', quantity: 1, owner: phase === TURN_PHASES.COMBAT_MOVE ? 'British' : 'Germans' }],
  };
  gs.unitDefs = unitDefs;
  gs._unitDefs = unitDefs;
  gs._initFriendlyTerritoriesAtTurnStart?.();
  return gs;
}

function panelFor(gs) {
  const panel = new PlayerPanel();
  panel.gameState = gs;
  panel.unitDefs = unitDefs;
  panel.territories = gs.territoryByName;
  panel._scheduleRender = () => {};
  panel.requestMapPaint = () => {};
  return panel;
}

function countAt(gs, name, type) {
  return (gs.units[name] || [])
    .filter((unit) => unit.type === type && unit.owner === 'Germans')
    .reduce((sum, unit) => sum + (Number(unit.quantity) || 0), 0);
}

console.log('=== stamp ===');
{
  const html = readFileSync(join(root, 'index.html'), 'utf8');
  check('display stamp is V2.81.57-unified.121', GAME_VERSION === STAMP);
  check('schema stays 13', SCHEMA_VERSION === 13);
  check('index.html pins .118', [
    `name="tr-game-version" content="${STAMP}"`,
    `window.__TR_GAME_VERSION = '${STAMP}'`,
    `var LOCKED = '${STAMP}'`,
    `style.css?v=${STAMP}`,
    `src/main.js?v=${STAMP}`,
  ].every((pin) => html.includes(pin)));
}

console.log('=== pending dest is not committed until Confirm ===');
{
  const gs = board();
  const panel = panelFor(gs);
  panel.selectedTerritory = gs.territoryByName.Home;
  panel.moveSelectedUnits = { infantry: 2 };
  const staged = panel.stagePendingMoveDest('Mid');
  const preview = panel.pendingMovePreviewUnits();
  check('right-click stages a legal dest', staged === true && panel.movePendingDest === 'Mid');
  check('pending move does not change live unit counts',
    countAt(gs, 'Home', 'infantry') === 3 && countAt(gs, 'Mid', 'infantry') === 0);
  check('preview shows the two infantry at the dest',
    (preview?.Mid || []).some((unit) => unit.type === 'infantry' && unit.quantity === 2)
    && (preview?.Home || []).some((unit) => unit.type === 'infantry' && unit.quantity === 1),
    preview);
  check('confirm label names the dest',
    confirmMoveLabel('Mid') === 'Confirm move Mid?'
    && resolvePhoneMoveCta({ destName: 'Mid', selectedSummary: '2 infantry' })?.label === 'Confirm move Mid?');
  const before = JSON.stringify(gs.units);
  check('staging does not write a move history row', (gs.moveHistory || []).length === 0 && JSON.stringify(gs.units) === before);

  let committed = null;
  panel.onAction = (action, data) => { committed = { action, data }; };
  panel._dispatchAction({ dataset: { action: 'confirm-move' } });
  check('Confirm dispatches execute-move and then clears the loop',
    committed?.action === 'execute-move'
    && committed.data.from === 'Home'
    && committed.data.to === 'Mid'
    && panel.movePendingDest == null
    && panel.selectedTerritory == null
    && Object.keys(panel.moveSelectedUnits || {}).length === 0,
    { committed, dest: panel.movePendingDest, from: panel.selectedTerritory });
}

console.log('=== unreachable dest is a no-op ===');
{
  const gs = board();
  const panel = panelFor(gs);
  panel.selectedTerritory = gs.territoryByName.Home;
  panel.moveSelectedUnits = { infantry: 1 };
  const far = panel.stagePendingMoveDest('Far');
  check('infantry cannot stage a two-step dest',
    far === false && panel.movePendingDest == null
    && countAt(gs, 'Home', 'infantry') === 3
    && countAt(gs, 'Far', 'infantry') === 0);
  check('everySelectedUnitCanReach is false for that dest',
    everySelectedUnitCanReach(gs, 'Home', 'Far', { infantry: 1 }, unitDefs) === false);
  panel.moveSelectedUnits = { infantry: 1, armour: 1 };
  const mixed = everySelectedUnitCanReach(gs, 'Home', 'Mid', { infantry: 1, armour: 1 }, unitDefs);
  check('a dest every selected unit can reach is legal', mixed === true);
}

console.log('=== phone tap on an unreachable dest keeps the selection ===');
{
  const wasMobile = document.documentElement.classList?.contains?.bind(document.documentElement.classList);
  document.documentElement.classList = document.documentElement.classList || {};
  document.documentElement.classList.contains = (name) => name === 'mobile-shell' || (wasMobile ? wasMobile(name) : false);

  function phoneTap(phase, destName, selected) {
    const gs = board(phase);
    const panel = panelFor(gs);
    panel.selectedTerritory = gs.territoryByName.Home;
    panel.moveSelectedUnits = { ...selected };
    panel.moveRefusal = '';
    const handled = panel.handleMapDestinationClick(gs.territoryByName[destName]);
    return { gs, panel, handled };
  }

  const own = phoneTap(TURN_PHASES.NON_COMBAT_MOVE, 'Far', { infantry: 2 });
  check('phone tap on unreachable own land is handled and keeps the selection',
    own.handled === true
    && own.panel.selectedTerritory?.name === 'Home'
    && own.panel.moveSelectedUnits.infantry === 2
    && own.panel.movePendingDest == null
    && !own.panel.moveRefusal,
    { handled: own.handled, from: own.panel.selectedTerritory?.name, selected: own.panel.moveSelectedUnits, dest: own.panel.movePendingDest, refusal: own.panel.moveRefusal });

  const sea = phoneTap(TURN_PHASES.NON_COMBAT_MOVE, 'Sea', { infantry: 2 });
  check('phone tap on an unreachable sea zone is handled and keeps the selection',
    sea.handled === true
    && sea.panel.selectedTerritory?.name === 'Home'
    && sea.panel.moveSelectedUnits.infantry === 2
    && sea.panel.movePendingDest == null
    && !sea.panel.moveRefusal,
    { handled: sea.handled, from: sea.panel.selectedTerritory?.name, selected: sea.panel.moveSelectedUnits, dest: sea.panel.movePendingDest, refusal: sea.panel.moveRefusal });

  const enemy = phoneTap(TURN_PHASES.COMBAT_MOVE, 'Far', { infantry: 1 });
  check('phone tap on unreachable enemy land is handled and keeps the selection',
    enemy.handled === true
    && enemy.panel.selectedTerritory?.name === 'Home'
    && enemy.panel.moveSelectedUnits.infantry === 1
    && enemy.panel.movePendingDest == null
    && !enemy.panel.moveRefusal,
    { handled: enemy.handled, from: enemy.panel.selectedTerritory?.name, selected: enemy.panel.moveSelectedUnits, dest: enemy.panel.movePendingDest });

  const reach = phoneTap(TURN_PHASES.NON_COMBAT_MOVE, 'Mid', { infantry: 1 });
  check('phone tap on a reachable dest still stages the pending move',
    reach.handled === true
    && reach.panel.selectedTerritory?.name === 'Home'
    && reach.panel.moveSelectedUnits.infantry === 1
    && reach.panel.movePendingDest === 'Mid',
    { handled: reach.handled, dest: reach.panel.movePendingDest, from: reach.panel.selectedTerritory?.name });

  if (wasMobile) document.documentElement.classList.contains = wasMobile;
}

console.log('=== Esc / Cancel revert and deselect ===');
{
  const gs = board(TURN_PHASES.NON_COMBAT_MOVE);
  const panel = panelFor(gs);
  panel.selectedTerritory = gs.territoryByName.Home;
  panel.moveSelectedUnits = { infantry: 1 };
  panel.stagePendingMoveDest('Mid');
  panel.cancelMoveLoop();
  check('Cancel clears source, units, dest, and leaves the board unmoved',
    panel.selectedTerritory == null
    && panel.movePendingDest == null
    && Object.values(panel.moveSelectedUnits || {}).every((qty) => !qty)
    && countAt(gs, 'Home', 'infantry') === 3
    && countAt(gs, 'Mid', 'infantry') === 0);
  check('preview is gone after cancel', panel.pendingMovePreviewUnits() == null);

  panel.selectedTerritory = gs.territoryByName.Home;
  panel.moveSelectedUnits = { armour: 1 };
  panel.stagePendingMoveDest('Mid');
  panel._dispatchAction({ dataset: { action: 'cancel-move' } });
  check('cancel-move action deselects everything',
    panel.selectedTerritory == null && panel.movePendingDest == null);
}

console.log('=== gestures ===');
{
  check('right-click stages a legal dest', rightClickStagesMove({
    button: 2, turnPhase: 'combat_move', hasSelection: true, destLegal: true,
  }) === true);
  check('right-click on an unreachable dest does not stage', rightClickStagesMove({
    button: 2, turnPhase: 'combat_move', hasSelection: true, destLegal: false,
  }) === false);
  check('touch tap stages a reachable dest', tapStagesMove({
    turnPhase: 'non_combat_move', hasSelection: true, destLegal: true, touch: true,
  }) === true);
  check('desktop left-click does not stage', tapStagesMove({
    turnPhase: 'combat_move', hasSelection: true, destLegal: true, touch: false,
  }) === false);
  const mainSrc = readFileSync(join(root, 'src/main.js'), 'utf8');
  check('Escape cancels the move loop', mainSrc.includes("e.key === 'Escape'") && mainSrc.includes('cancelMoveLoop'));
  check('contextmenu stages instead of confirm-move',
    mainSrc.includes('stagePendingMoveDest') && mainSrc.includes('contextmenu')
    && !/contextmenu[\s\S]{0,800}confirm-move/.test(mainSrc));
}

console.log('=== NCM aircraft grouping still lists split stacks ===');
{
  const gs = board(TURN_PHASES.NON_COMBAT_MOVE);
  gs.units.Home = [
    { type: 'fighter', quantity: 2, owner: 'Germans', movementUsed: 2 },
    { type: 'fighter', quantity: 1, owner: 'Germans', movementUsed: 1 },
  ];
  const panel = panelFor(gs);
  const movable = panel._getMovableUnits(gs.territoryByName.Home, gs.currentPlayer);
  const fighters = movable.filter((unit) => unit.type === 'fighter');
  check('NCM still groups fighters by movement left',
    fighters.length === 2
    && fighters.some((unit) => unit.quantity === 2)
    && fighters.some((unit) => unit.quantity === 1),
    fighters);
}

if (failures) {
  console.error(`\n${failures} failed`);
  process.exit(1);
}
console.log('\nAll unified.118 move-confirm checks passed');

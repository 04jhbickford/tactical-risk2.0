// V2.81.57-unified.122 — reachable right-click stages a pending move.
// Run: node tools/test-unified-121-right-click.mjs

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
    id: '', className: '', innerHTML: '', textContent: '', style: {}, children: [],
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
globalThis.document ??= {
  documentElement: makeEl(),
  body: makeEl(),
  createElement() { return makeEl(); },
  getElementById() { return makeEl(); },
  querySelector() { return null; },
  querySelectorAll() { return []; },
  addEventListener() {},
};
globalThis.window ??= globalThis;

const { GAME_VERSION } = await import(pathToFileURL(join(root, 'src/version.js')).href);
const { GameState, GAME_PHASES, TURN_PHASES } = await import(pathToFileURL(join(root, 'src/state/gameState.js')).href);
const { PlayerPanel } = await import(pathToFileURL(join(root, 'src/ui/playerPanel.js')).href);
const { rightClickStagesMove } = await import(pathToFileURL(join(root, 'src/ui/mapPointer.js')).href);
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
];

function board(phase) {
  const gs = new GameState({ risk: { factions: [] } }, TERRITORIES.map((row) => ({
    ...row, connections: row.connections.slice(),
  })), []);
  gs.autoSave = () => {};
  gs._notify = () => {};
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
    Mid: { owner: phase === TURN_PHASES.COMBAT_MOVE ? 'British' : 'Germans' },
    Far: { owner: phase === TURN_PHASES.COMBAT_MOVE ? 'British' : 'Germans', isCapital: true },
  };
  gs.friendlyTerritoriesAtTurnStart = new Set(['Home']);
  gs.units = {
    Home: [{ type: 'infantry', quantity: 3, owner: 'Germans' }],
    Mid: phase === TURN_PHASES.COMBAT_MOVE ? [{ type: 'infantry', quantity: 1, owner: 'British' }] : [],
    Far: [{ type: 'infantry', quantity: 1, owner: phase === TURN_PHASES.COMBAT_MOVE ? 'British' : 'Germans' }],
  };
  gs.unitDefs = unitDefs;
  gs._unitDefs = unitDefs;
  return gs;
}

console.log('=== stamp ===');
check('display stamp is .121', GAME_VERSION === STAMP);

console.log('=== reachable right-click stages Confirm move ===');
for (const phase of [TURN_PHASES.COMBAT_MOVE, TURN_PHASES.NON_COMBAT_MOVE]) {
  const gs = board(phase);
  const panel = new PlayerPanel();
  panel.gameState = gs;
  panel.unitDefs = unitDefs;
  panel.territories = gs.territoryByName;
  panel._scheduleRender = () => {};
  panel.requestMapPaint = () => {};
  panel.activeTab = 'territory';
  panel.selectedTerritory = gs.territoryByName.Home;
  panel.moveSelectedUnits = { infantry: 2 };
  check(`${phase} reachable dest is a legal right-click`, rightClickStagesMove({
    button: 2, turnPhase: phase, hasSelection: true, destLegal: true,
  }) === true);
  const staged = panel.stagePendingMoveDest('Mid');
  check(`${phase} right-click stages Confirm move Mid`,
    staged === true && panel.movePendingDest === 'Mid' && panel.activeTab === 'actions',
    { staged, dest: panel.movePendingDest, tab: panel.activeTab });
  const far = panel.stagePendingMoveDest('Far');
  check(`${phase} unreachable dest stays a no-op`,
    far === false && panel.movePendingDest === 'Mid');
}

console.log('=== canvas does not pan on right-click ===');
{
  const mainSrc = readFileSync(join(root, 'src/main.js'), 'utf8');
  check('mousedown ignores non-left buttons so a right-click cannot pan the dest away',
    /canvas\.addEventListener\('mousedown'[\s\S]{0,400}if \(e\.button !== 0\) return;/.test(mainSrc));
  check('contextmenu still stages a pending dest',
    mainSrc.includes('stagePendingMoveDest') && mainSrc.includes('contextmenu'));
}

if (failures) {
  console.error(`\n${failures} check(s) failed`);
  process.exit(1);
}
console.log('\nAll unified.121 right-click checks passed');

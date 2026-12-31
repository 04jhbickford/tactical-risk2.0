// V2.81.57-unified.122 — Core strategy 7: expensive stacks keep cheap screens
// on land and at sea, on every difficulty. Strategies 1–6 stay in force.
// Run: node tools/test-unified-122-ai-stack-protection.mjs

import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const mem = new Map();
globalThis.localStorage = {
  get length() { return mem.size; },
  key(index) { return [...mem.keys()][index] ?? null; },
  getItem(key) { return mem.has(key) ? mem.get(key) : null; },
  setItem(key, value) { mem.set(key, String(value)); },
  removeItem(key) { mem.delete(key); },
};

function makeEl() {
  return {
    id: '',
    className: '',
    innerHTML: '',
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
globalThis.document ??= {
  getElementById() { return makeEl(); },
  createElement() { return makeEl(); },
  documentElement: { classList: { add() {}, remove() {}, toggle() {} } },
  body: makeEl(),
  addEventListener() {},
};
globalThis.Image ??= class Image { set src(_) {} };

const { GAME_VERSION, SCHEMA_VERSION } = await import(pathToFileURL(join(root, 'src/version.js')).href);
const {
  CORE_IN_GAME_AI_STRATEGIES,
  inGameAiRulesModel,
} = await import(pathToFileURL(join(root, 'src/ai/inGameAiRules.js')).href);
const { inGameAiPanelHtml } = await import(pathToFileURL(join(root, 'src/ui/inGameAiPanel.js')).href);
const { AI_LEVEL_ORDER, difficultyKnobs } = await import(pathToFileURL(join(root, 'src/ai/difficulty.js')).href);
const coreStrategies = await import(pathToFileURL(join(root, 'src/ai/coreStrategies.js')).href);
const {
  CORE_STRATEGY_IDS = [],
  landStackNeedsScreen = () => false,
  seaStackNeedsEscort = () => false,
  planProtectExpensiveStacks = () => [],
} = coreStrategies;
const { AIController } = await import(pathToFileURL(join(root, 'src/ai/aiController.js')).href);
const { GameState, GAME_PHASES, TURN_PHASES } =
  await import(pathToFileURL(join(root, 'src/state/gameState.js')).href);
const gameOptions = await import(pathToFileURL(join(root, 'src/gameOptions.js')).href);
const airLanding = await import(pathToFileURL(join(root, 'src/state/airLanding.js')).href);
const preferProtectedAirLandingOption = airLanding.preferProtectedAirLandingOption
  || airLanding.preferAirLandingOption;

const STAMP = 'V2.81.57-unified.122';
const STRATEGY_7 = 'Do not leave more expensive units without the protection of inexpensive units for both ground and naval units. e.g. Base air units along with infantry to defend them.';
const STRATEGY_1 = 'During initial set up, place enough units in the capital to defend it from being taken first turn by opponents with their first turn units in nearby territories.';

let failures = 0;
const check = (label, cond, extra) => {
  if (!cond) {
    failures += 1;
    console.error('FAIL:', label, extra == null ? '' : extra);
  } else {
    console.log('ok  :', label);
  }
};

const html = readFileSync(join(root, 'index.html'), 'utf8');
const unitDefs = JSON.parse(readFileSync(join(root, 'data/units.json'), 'utf8'));

AIController.prototype._delay = async function silent() {};
AIController.prototype._getActionDelay = function noDelay() { return 0; };
AIController.prototype._advancePhase = function stay() {};

function link(pairs, water = []) {
  const map = new Map();
  const add = (a, b) => {
    if (!map.has(a)) map.set(a, new Set());
    map.get(a).add(b);
  };
  for (const [a, b] of pairs) {
    add(a, b);
    add(b, a);
  }
  const waterSet = new Set(water);
  return [...map.entries()].map(([name, links]) => ({
    name,
    isWater: waterSet.has(name) || name.startsWith('Sea'),
    connections: [...links],
  }));
}

function controller(gs) {
  const ai = new AIController();
  ai.skipMode = true;
  ai.unitDefs = unitDefs;
  ai.gameState = gs;
  ai._updateStatus = () => {};
  ai._logAction = () => {};
  ai._notifyAction = () => {};
  return ai;
}

function qty(gs, name, type, owner = 'usa') {
  return (gs.units[name] || [])
    .filter((unit) => unit.owner === owner && unit.type === type)
    .reduce((sum, unit) => sum + (Number(unit.quantity) || 0), 0);
}

function landBoard(difficulty) {
  const territories = link([
    ['Home', 'Guard'],
    ['Guard', 'Nest'],
    ['Home', 'Near'],
    ['Near', 'Far'],
  ]);
  const gs = new GameState({ risk: { factions: [] } }, territories, []);
  gs.mapId = 'classic';
  gs.players = [
    { id: 'usa', name: 'USA', isAI: true, aiDifficulty: difficulty, aiSpecialization: 'general', capital: 'Home' },
    { id: 'ger', name: 'Germany', isAI: false, aiDifficulty: null },
  ];
  gs.currentPlayerIndex = 0;
  gs.phase = GAME_PHASES.PLAYING;
  gs.turnPhase = TURN_PHASES.NON_COMBAT_MOVE;
  gs.territoryState = {
    Home: { owner: 'usa', isCapital: true },
    Guard: { owner: 'usa', isCapital: false },
    Nest: { owner: 'usa', isCapital: false },
    Near: { owner: 'ger', isCapital: false },
    Far: { owner: 'ger', isCapital: true },
  };
  gs.playerState = {
    usa: { ipcs: 10, hasPlacedCapital: true, capitalTerritory: 'Home' },
    ger: { ipcs: 10, hasPlacedCapital: true, capitalTerritory: 'Far' },
  };
  gs.units = {
    Home: [
      { type: 'factory', quantity: 1, owner: 'usa' },
      { type: 'infantry', quantity: 4, owner: 'usa' },
    ],
    Guard: [{ type: 'infantry', quantity: 3, owner: 'usa' }],
    Nest: [
      { type: 'fighter', quantity: 1, owner: 'usa' },
      { type: 'armour', quantity: 1, owner: 'usa' },
    ],
    Near: [{ type: 'infantry', quantity: 1, owner: 'ger' }],
    Far: [{ type: 'infantry', quantity: 1, owner: 'ger' }],
  };
  gs.unitDefs = unitDefs;
  gs.gameOptions = gameOptions.normalizeGameOptions({
    landBridges: true,
    techAcquisition: 'none',
    airUnits: true,
  });
  gs.friendlyTerritoriesAtTurnStart = new Set(['Home', 'Guard', 'Nest']);
  gs.factoriesAtTurnStart = new Set(['Home']);
  return gs;
}

function seaBoard(difficulty) {
  const territories = link([
    ['Home', 'SeaA'],
    ['SeaA', 'SeaB'],
    ['Home', 'Near'],
    ['Near', 'Far'],
  ], ['SeaA', 'SeaB']);
  const gs = new GameState({ risk: { factions: [] } }, territories, []);
  gs.mapId = 'classic';
  gs.players = [
    { id: 'usa', name: 'USA', isAI: true, aiDifficulty: difficulty, aiSpecialization: 'general', capital: 'Home' },
    { id: 'ger', name: 'Germany', isAI: false, aiDifficulty: null },
  ];
  gs.currentPlayerIndex = 0;
  gs.phase = GAME_PHASES.PLAYING;
  gs.turnPhase = TURN_PHASES.NON_COMBAT_MOVE;
  gs.territoryState = {
    Home: { owner: 'usa', isCapital: true },
    SeaA: { owner: null },
    SeaB: { owner: null },
    Near: { owner: 'ger', isCapital: false },
    Far: { owner: 'ger', isCapital: true },
  };
  gs.playerState = {
    usa: { ipcs: 10, hasPlacedCapital: true, capitalTerritory: 'Home' },
    ger: { ipcs: 10, hasPlacedCapital: true, capitalTerritory: 'Far' },
  };
  gs.units = {
    Home: [
      { type: 'factory', quantity: 1, owner: 'usa' },
      { type: 'infantry', quantity: 3, owner: 'usa' },
    ],
    SeaA: [
      { type: 'carrier', quantity: 1, owner: 'usa' },
      { type: 'battleship', quantity: 1, owner: 'usa' },
      { type: 'transport', quantity: 1, owner: 'usa' },
    ],
    SeaB: [{ type: 'destroyer', quantity: 1, owner: 'usa' }],
    Near: [{ type: 'infantry', quantity: 1, owner: 'ger' }],
    Far: [{ type: 'infantry', quantity: 1, owner: 'ger' }],
  };
  gs.unitDefs = unitDefs;
  gs.gameOptions = gameOptions.normalizeGameOptions({
    landBridges: true,
    techAcquisition: 'none',
    navalUnits: true,
  });
  gs.friendlyTerritoriesAtTurnStart = new Set(['Home']);
  gs.factoriesAtTurnStart = new Set(['Home']);
  return gs;
}

function screenedLand(gs) {
  const nestInf = qty(gs, 'Nest', 'infantry');
  const nestExpensive = qty(gs, 'Nest', 'fighter') + qty(gs, 'Nest', 'armour');
  if (nestExpensive === 0) {
    return qty(gs, 'Home', 'fighter') + qty(gs, 'Guard', 'fighter')
      + qty(gs, 'Home', 'armour') + qty(gs, 'Guard', 'armour') > 0
      && (qty(gs, 'Home', 'infantry') > 0 || qty(gs, 'Guard', 'infantry') > 0);
  }
  return nestInf > 0;
}

function escortedSea(gs) {
  const expensive = qty(gs, 'SeaA', 'carrier') + qty(gs, 'SeaA', 'battleship') + qty(gs, 'SeaA', 'transport');
  if (expensive === 0) {
    return qty(gs, 'SeaB', 'carrier') + qty(gs, 'SeaB', 'battleship') + qty(gs, 'SeaB', 'transport') > 0
      && (qty(gs, 'SeaB', 'destroyer') + qty(gs, 'SeaB', 'submarine')) > 0;
  }
  return qty(gs, 'SeaA', 'destroyer') + qty(gs, 'SeaA', 'submarine') > 0;
}

console.log('=== stamp ===');
check('display stamp is V2.81.57-unified.122', GAME_VERSION === STAMP);
check('schema stays 13', SCHEMA_VERSION === 13);
check('index.html pins .122', [
  'name="tr-game-version" content="V2.81.57-unified.122"',
  "window.__TR_GAME_VERSION = 'V2.81.57-unified.122'",
  "var LOCKED = 'V2.81.57-unified.122'",
  'style.css?v=V2.81.57-unified.122',
  'src/main.js?v=V2.81.57-unified.122',
].every((pin) => html.includes(pin)));

console.log('=== strategy 7 copy ===');
const model = inGameAiRulesModel();
const panel = inGameAiPanelHtml(model);
check('seven core strategies, with 7 last',
  CORE_IN_GAME_AI_STRATEGIES.length === 7
  && CORE_IN_GAME_AI_STRATEGIES[0] === STRATEGY_1
  && CORE_IN_GAME_AI_STRATEGIES[6] === STRATEGY_7);
check('panel lists strategy 7', panel.includes(STRATEGY_7));
check('core strategy ids include protectExpensiveUnits',
  CORE_STRATEGY_IDS.join(',') === 'setupCapitalDefense,defendCapital,recaptureCapital,claimContinents,denyContinents,repairFactories,protectExpensiveUnits');
for (const level of AI_LEVEL_ORDER) {
  const knobs = difficultyKnobs(level);
  check(`${level} follows strategy 7 and keeps capital defence`,
    knobs.protectExpensiveUnits === true && knobs.setupCapitalDefense === true && knobs.defendCapital === true);
}

console.log('=== land screen on every difficulty ===');
for (const level of AI_LEVEL_ORDER) {
  const gs = landBoard(level);
  check(`${level} nest starts without infantry`, landStackNeedsScreen(gs, 'Nest', 'usa'));
  const plan = planProtectExpensiveStacks(gs, 'usa', { capital: 'Home', capitalThreatened: false });
  check(`${level} planner screens the nest`,
    plan.some((step) => step.to === 'Nest' && step.units.some((row) => row.type === 'infantry'))
    || plan.some((step) => step.from === 'Nest'),
    JSON.stringify(plan));
  await controller(gs)._handleNonCombatMove({ difficulty: level }, gs.players[0]);
  check(`${level} ends non-combat with cheap fodder on the expensive land stack`,
    screenedLand(gs) && !landStackNeedsScreen(gs, 'Nest', 'usa'),
    JSON.stringify({ nest: gs.units.Nest, guard: gs.units.Guard, home: gs.units.Home }));
  check(`${level} still holds the capital`,
    qty(gs, 'Home', 'infantry') >= 1, gs.units.Home);
}

console.log('=== sea escort on every difficulty ===');
for (const level of AI_LEVEL_ORDER) {
  const gs = seaBoard(level);
  check(`${level} fleet starts without a cheap escort`, seaStackNeedsEscort(gs, 'SeaA', 'usa'));
  await controller(gs)._handleNonCombatMove({ difficulty: level }, gs.players[0]);
  check(`${level} ends non-combat with a cheap escort on the expensive fleet`,
    escortedSea(gs) && !seaStackNeedsEscort(gs, 'SeaA', 'usa'),
    JSON.stringify({ seaA: gs.units.SeaA, seaB: gs.units.SeaB }));
}

console.log('=== air lands with infantry ===');
{
  const pick = preferProtectedAirLandingOption([
    { territory: 'Empty' },
    { territory: 'Screen' },
  ], {
    units: {
      Empty: [],
      Screen: [{ type: 'infantry', quantity: 2, owner: 'usa' }],
    },
  }, 'usa');
  check('protected landing prefers the hex with infantry', pick?.territory === 'Screen', pick);
}

console.log('=== spent neighbour does not block a later screen ===');
{
  const territories = link([
    ['Nest', 'Spent'],
    ['Nest', 'Ready'],
    ['Home', 'Ready'],
    ['Home', 'Near'],
    ['Near', 'Far'],
  ]);
  const gs = new GameState({ risk: { factions: [] } }, territories, []);
  gs.mapId = 'classic';
  gs.players = [
    { id: 'usa', name: 'USA', isAI: true, aiDifficulty: 'medium', aiSpecialization: 'general', capital: 'Home' },
    { id: 'ger', name: 'Germany', isAI: false },
  ];
  gs.currentPlayerIndex = 0;
  gs.phase = GAME_PHASES.PLAYING;
  gs.turnPhase = TURN_PHASES.NON_COMBAT_MOVE;
  gs.territoryState = {
    Home: { owner: 'usa', isCapital: true },
    Nest: { owner: 'usa', isCapital: false },
    Spent: { owner: 'usa', isCapital: false },
    Ready: { owner: 'usa', isCapital: false },
    Near: { owner: 'ger', isCapital: false },
    Far: { owner: 'ger', isCapital: true },
  };
  gs.playerState = {
    usa: { ipcs: 10, hasPlacedCapital: true, capitalTerritory: 'Home' },
    ger: { ipcs: 10, hasPlacedCapital: true, capitalTerritory: 'Far' },
  };
  gs.units = {
    Home: [{ type: 'factory', quantity: 1, owner: 'usa' }, { type: 'infantry', quantity: 2, owner: 'usa' }],
    Nest: [{ type: 'armour', quantity: 1, owner: 'usa' }, { type: 'artillery', quantity: 1, owner: 'usa' }],
    Spent: [{ type: 'infantry', quantity: 6, owner: 'usa', moved: true }],
    Ready: [{ type: 'infantry', quantity: 4, owner: 'usa' }],
    Near: [{ type: 'infantry', quantity: 1, owner: 'ger' }],
    Far: [{ type: 'infantry', quantity: 1, owner: 'ger' }],
  };
  gs.unitDefs = unitDefs;
  gs.gameOptions = gameOptions.normalizeGameOptions({ landBridges: true, techAcquisition: 'none' });
  gs.friendlyTerritoriesAtTurnStart = new Set(['Home', 'Nest', 'Spent', 'Ready']);
  gs.factoriesAtTurnStart = new Set(['Home']);
  const nestLinks = gs.getConnections('Nest');
  check('spent infantry neighbour is listed before the unmoved neighbour',
    nestLinks.indexOf('Spent') >= 0 && nestLinks.indexOf('Spent') < nestLinks.indexOf('Ready'),
    nestLinks);
  await controller(gs)._handleNonCombatMove({ difficulty: 'medium' }, gs.players[0]);
  check('non-combat screens the expensive land stack from infantry that can still move',
    qty(gs, 'Nest', 'infantry') >= 1 && !landStackNeedsScreen(gs, 'Nest', 'usa'),
    JSON.stringify({ nest: gs.units.Nest, spent: gs.units.Spent, ready: gs.units.Ready }));
}

{
  const territories = link([
    ['Home', 'SeaA'],
    ['SeaA', 'SeaSpent'],
    ['SeaA', 'SeaReady'],
    ['Home', 'Near'],
    ['Near', 'Far'],
  ], ['SeaA', 'SeaSpent', 'SeaReady']);
  const gs = new GameState({ risk: { factions: [] } }, territories, []);
  gs.mapId = 'classic';
  gs.players = [
    { id: 'usa', name: 'USA', isAI: true, aiDifficulty: 'hardest', aiSpecialization: 'general', capital: 'Home' },
    { id: 'ger', name: 'Germany', isAI: false },
  ];
  gs.currentPlayerIndex = 0;
  gs.phase = GAME_PHASES.PLAYING;
  gs.turnPhase = TURN_PHASES.NON_COMBAT_MOVE;
  gs.territoryState = {
    Home: { owner: 'usa', isCapital: true },
    SeaA: { owner: null },
    SeaSpent: { owner: null },
    SeaReady: { owner: null },
    Near: { owner: 'ger', isCapital: false },
    Far: { owner: 'ger', isCapital: true },
  };
  gs.playerState = {
    usa: { ipcs: 10, hasPlacedCapital: true, capitalTerritory: 'Home' },
    ger: { ipcs: 10, hasPlacedCapital: true, capitalTerritory: 'Far' },
  };
  gs.units = {
    Home: [{ type: 'factory', quantity: 1, owner: 'usa' }, { type: 'infantry', quantity: 2, owner: 'usa' }],
    SeaA: [{ type: 'carrier', quantity: 1, owner: 'usa' }, { type: 'battleship', quantity: 1, owner: 'usa' }],
    SeaSpent: [{ type: 'destroyer', quantity: 1, owner: 'usa', moved: true }],
    SeaReady: [{ type: 'destroyer', quantity: 1, owner: 'usa' }],
    Near: [{ type: 'infantry', quantity: 1, owner: 'ger' }],
    Far: [{ type: 'infantry', quantity: 1, owner: 'ger' }],
  };
  gs.unitDefs = unitDefs;
  gs.gameOptions = gameOptions.normalizeGameOptions({ landBridges: true, techAcquisition: 'none', navalUnits: true });
  gs.friendlyTerritoriesAtTurnStart = new Set(['Home']);
  gs.factoriesAtTurnStart = new Set(['Home']);
  const seaLinks = gs.getConnections('SeaA');
  check('spent escort neighbour is listed before the unmoved escort',
    seaLinks.indexOf('SeaSpent') >= 0 && seaLinks.indexOf('SeaSpent') < seaLinks.indexOf('SeaReady'),
    seaLinks);
  await controller(gs)._handleNonCombatMove({ difficulty: 'hardest' }, gs.players[0]);
  check('non-combat escorts the expensive fleet from a destroyer that can still move',
    qty(gs, 'SeaA', 'destroyer') + qty(gs, 'SeaA', 'submarine') >= 1 && !seaStackNeedsEscort(gs, 'SeaA', 'usa'),
    JSON.stringify({ seaA: gs.units.SeaA, spent: gs.units.SeaSpent, ready: gs.units.SeaReady }));
}

console.log('=== capital defence still wins setup ===');
{
  const territories = link([['Home', 'Near'], ['Near', 'Far'], ['Home', 'Rear']]);
  const gs = new GameState({ risk: { factions: [] } }, territories, []);
  gs.mapId = 'classic';
  gs.players = [
    { id: 'usa', name: 'USA', isAI: true, aiDifficulty: 'hardest', aiSpecialization: 'general', capital: 'Home' },
    { id: 'ger', name: 'Germany', isAI: false },
  ];
  gs.currentPlayerIndex = 0;
  gs.phase = GAME_PHASES.UNIT_PLACEMENT;
  gs.territoryState = {
    Home: { owner: 'usa', isCapital: true },
    Rear: { owner: 'usa', isCapital: false },
    Near: { owner: 'ger', isCapital: false },
    Far: { owner: 'ger', isCapital: true },
  };
  gs.playerState = {
    usa: { ipcs: 0, hasPlacedCapital: true, capitalTerritory: 'Home' },
    ger: { ipcs: 0, hasPlacedCapital: true, capitalTerritory: 'Far' },
  };
  gs.units = {
    Home: [{ type: 'factory', quantity: 1, owner: 'usa' }, { type: 'infantry', quantity: 1, owner: 'usa' }],
    Rear: [{ type: 'fighter', quantity: 1, owner: 'usa' }],
    Near: [{ type: 'infantry', quantity: 10, owner: 'ger' }],
    Far: [{ type: 'infantry', quantity: 1, owner: 'ger' }],
  };
  gs.unitsToPlace = { usa: [{ type: 'infantry', quantity: 6 }], ger: [] };
  gs.unitsPlacedThisRound = 0;
  gs.unitDefs = unitDefs;
  gs.gameOptions = gameOptions.normalizeGameOptions({ landBridges: true, techAcquisition: 'none' });
  await controller(gs)._handleInitialPlacement({ difficulty: 'hardest' }, gs.players[0]);
  check('setup still fills a threatened capital before screening a rear fighter',
    qty(gs, 'Home', 'infantry') > 1, gs.units.Home);
}

if (failures) {
  console.error(`\n${failures} failed`);
  process.exit(1);
}
console.log('\nall unified.122 AI stack protection checks passed');

// V2.81.57-unified.123 — six Core In-Game AI Gameplay Strategies,
// including capital defence at initial setup, on every difficulty.
// Run: node tools/test-unified-119-ai-core-strategies.mjs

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
  CORE_IN_GAME_AI_STRATEGIES_TITLE,
  inGameAiRulesModel,
} = await import(pathToFileURL(join(root, 'src/ai/inGameAiRules.js')).href);
const { inGameAiPanelHtml } = await import(pathToFileURL(join(root, 'src/ui/inGameAiPanel.js')).href);
const { AI_LEVEL_ORDER, difficultyKnobs } = await import(pathToFileURL(join(root, 'src/ai/difficulty.js')).href);
const coreStrategies = await import(pathToFileURL(join(root, 'src/ai/coreStrategies.js')).href);
const {
  CORE_STRATEGY_IDS = [],
  capitalNeedsSetupDefense = () => ({ threat: 0, defense: 0, needed: false }),
  firstTurnCapitalThreat = () => ({ attackPower: 0, sources: [] }),
} = coreStrategies;
const { AIController } = await import(pathToFileURL(join(root, 'src/ai/aiController.js')).href);
const { GameState, GAME_PHASES, TURN_PHASES } =
  await import(pathToFileURL(join(root, 'src/state/gameState.js')).href);
const gameOptions = await import(pathToFileURL(join(root, 'src/gameOptions.js')).href);

const STAMP = 'V2.81.57-unified.123';
const EXPECTED = [
  'During initial set up, place enough units in the capital to defend it from being taken first turn by opponents with their first turn units in nearby territories.',
  'Defend capital - if an enemy with a large force is one or two territories away from the capital, prioritize purchasing units for the capital for defense and counter attack. If a large enemy force is adjacent to your capital, consider a ‘Strafing Attack’ where you use all forces in the capital to attack, but retreat back to the capital after one round.',
  'If capital is taken, use all forces with in range to attempt to take it back. All other territory attacks are secondary to recapture of the capital.',
  'Attempt to claim full continents whenever possible.',
  'Deny opponents claiming continents by taking at least one territory from a player who owns a continent whenever possible.',
  'Repair factories enough to the level that a combat units can be placed there.',
];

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
const aiSrc = readFileSync(join(root, 'src/ai/aiController.js'), 'utf8');
const coreSrc = readFileSync(join(root, 'src/ai/coreStrategies.js'), 'utf8');

AIController.prototype._delay = async function silent() {};
AIController.prototype._getActionDelay = function noDelay() { return 0; };

console.log('=== stamp ===');
check('display stamp is V2.81.57-unified.123', GAME_VERSION === STAMP);
check('schema stays 13', SCHEMA_VERSION === 13);
check('index.html pins .119', [
  'name="tr-game-version" content="V2.81.57-unified.123"',
  "window.__TR_GAME_VERSION = 'V2.81.57-unified.123'",
  "var LOCKED = 'V2.81.57-unified.123'",
  'style.css?v=V2.81.57-unified.123',
  'src/main.js?v=V2.81.57-unified.123',
].every((pin) => html.includes(pin)));

console.log('=== seven core strategies copy ===');
const model = inGameAiRulesModel();
const panel = inGameAiPanelHtml(model);
check('core title is present', model.coreTitle === CORE_IN_GAME_AI_STRATEGIES_TITLE
  && panel.includes(CORE_IN_GAME_AI_STRATEGIES_TITLE));
check('the original six core strategies stay in the tester order',
  CORE_IN_GAME_AI_STRATEGIES.length === 7
  && EXPECTED.every((line, index) => CORE_IN_GAME_AI_STRATEGIES[index] === line));
check('panel lists the six points in order',
  EXPECTED.every((line) => panel.includes(line))
  && panel.indexOf(EXPECTED[0]) < panel.indexOf(EXPECTED[1])
  && panel.indexOf(EXPECTED[1]) < panel.indexOf(EXPECTED[2])
  && panel.indexOf(EXPECTED[2]) < panel.indexOf(EXPECTED[3])
  && panel.indexOf(EXPECTED[3]) < panel.indexOf(EXPECTED[4])
  && panel.indexOf(EXPECTED[4]) < panel.indexOf(EXPECTED[5]));
check('factory repair is now point 6',
  CORE_IN_GAME_AI_STRATEGIES[5] === EXPECTED[5]
  && CORE_IN_GAME_AI_STRATEGIES[0] === EXPECTED[0]);
check('each difficulty still follows the core strategies',
  ['Easier', 'Medium', 'Harder', 'Hardest'].every((name) => panel.includes(name))
  && (panel.match(/Follows Core In-Game AI Gameplay Strategies/g) || []).length === 4);

console.log('=== every difficulty applies all seven core strategies ===');
check('core strategy ids are the seven gameplay jobs',
  CORE_STRATEGY_IDS.join(',') === 'setupCapitalDefense,defendCapital,recaptureCapital,claimContinents,denyContinents,repairFactories,protectExpensiveUnits');
for (const level of AI_LEVEL_ORDER) {
  const knobs = difficultyKnobs(level);
  check(`${level} knobs include all seven core strategies`,
    CORE_STRATEGY_IDS.every((id) => knobs[id] === true),
    JSON.stringify(knobs));
}
check('setup placement uses the first-turn capital threat',
  aiSrc.includes('capitalNeedsSetupDefense') && aiSrc.includes('_setupPlacementPool'));
check('purchase defends a threatened capital',
  aiSrc.includes('strategy.threatenedCapital && strategy.capitalDefenseNeeded > 0'));
check('combat recaptures a lost capital',
  aiSrc.includes('_recaptureCapital') && aiSrc.includes('knobs.recaptureCapital'));
check('combat claims and denies continents',
  aiSrc.includes('knobs.claimContinents') && aiSrc.includes('knobs.denyContinent'));
check('purchase repairs factories',
  aiSrc.includes('repairIfNothingCanBePlaced') && aiSrc.includes('repairFactories'));
check('first-turn threat helper lives with the core strategies',
  coreSrc.includes('export function firstTurnCapitalThreat'));

function link(pairs) {
  const map = new Map();
  const add = (a, b) => {
    if (!map.has(a)) map.set(a, new Set());
    map.get(a).add(b);
  };
  for (const [a, b] of pairs) {
    add(a, b);
    add(b, a);
  }
  return [...map.entries()].map(([name, links]) => ({
    name,
    isWater: name.startsWith('Sea'),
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

function capitalDefense(gs) {
  return (gs.units.Home || [])
    .filter((unit) => unit.owner === 'usa')
    .reduce((sum, unit) => sum + (unitDefs[unit.type]?.defense || 0) * (unit.quantity || 0), 0);
}

function setupBoard(difficulty) {
  const territories = link([['Home', 'Near'], ['Near', 'Far'], ['Home', 'Rear']]);
  territories.push({ name: 'Other', isWater: false, connections: [] });
  const gs = new GameState({ risk: { factions: [] } }, territories, []);
  gs.mapId = 'classic';
  gs.players = [
    { id: 'usa', name: 'USA', isAI: true, aiDifficulty: difficulty, aiSpecialization: 'general', capital: 'Home' },
    { id: 'ger', name: 'Germany', isAI: false, aiDifficulty: null },
    { id: 'uk', name: 'UK', isAI: false, aiDifficulty: null },
  ];
  gs.currentPlayerIndex = 0;
  gs.phase = GAME_PHASES.UNIT_PLACEMENT;
  gs.territoryState = {
    Home: { owner: 'usa', isCapital: true },
    Rear: { owner: 'usa', isCapital: false },
    Near: { owner: 'ger', isCapital: false },
    Far: { owner: 'ger', isCapital: true },
    Other: { owner: 'uk', isCapital: true },
  };
  gs.playerState = {
    usa: { ipcs: 0, hasPlacedCapital: true, capitalTerritory: 'Home' },
    ger: { ipcs: 0, hasPlacedCapital: true, capitalTerritory: 'Far' },
    uk: { ipcs: 0, hasPlacedCapital: true, capitalTerritory: 'Other' },
  };
  gs.units = {
    Home: [
      { type: 'factory', quantity: 1, owner: 'usa' },
      { type: 'infantry', quantity: 1, owner: 'usa' },
    ],
    Rear: [{ type: 'infantry', quantity: 1, owner: 'usa' }],
    Near: [{ type: 'infantry', quantity: 10, owner: 'ger' }],
    Far: [{ type: 'infantry', quantity: 1, owner: 'ger' }],
    Other: [{ type: 'infantry', quantity: 1, owner: 'uk' }],
  };
  gs.unitsToPlace = {
    usa: [{ type: 'infantry', quantity: 9 }, { type: 'armour', quantity: 3 }],
    ger: [],
    uk: [],
  };
  gs.unitsPlacedThisRound = 0;
  gs.unitDefs = unitDefs;
  gs.gameOptions = gameOptions.normalizeGameOptions({
    landBridges: true,
    techAcquisition: 'none',
  });
  return gs;
}

console.log('=== setup capital defence ===');
for (const level of AI_LEVEL_ORDER) {
  const gs = setupBoard(level);
  const before = capitalNeedsSetupDefense(gs, 'usa', 'Home', unitDefs);
  check(`${level} setup board starts with the capital below the adjacent threat`,
    before.needed && before.threat >= 10 && before.defense < before.threat,
    JSON.stringify(before));
  const ai = controller(gs);
  await ai._handleInitialPlacement({ difficulty: level }, gs.players[0]);
  const after = capitalNeedsSetupDefense(gs, 'usa', 'Home', unitDefs);
  const threat = firstTurnCapitalThreat(gs, 'usa', 'Home', unitDefs);
  check(`${level} setup leaves the capital defended above the first-turn threat`,
    capitalDefense(gs) > threat.attackPower && after.defense > after.threat,
    JSON.stringify({ defense: capitalDefense(gs), threat: threat.attackPower, after, home: gs.units.Home }));
}

function purchaseBoard(difficulty) {
  const territories = link([['Home', 'Near'], ['Near', 'Far']]);
  territories.push({ name: 'Other', isWater: false, connections: [] });
  const gs = new GameState({ risk: { factions: [] } }, territories, []);
  gs.mapId = 'classic';
  gs.round = 1;
  gs.players = [
    { id: 'usa', name: 'USA', isAI: true, aiDifficulty: difficulty, aiSpecialization: 'general', capital: 'Home' },
    { id: 'ger', name: 'Germany', isAI: false, aiDifficulty: null },
    { id: 'uk', name: 'UK', isAI: false, aiDifficulty: null },
  ];
  gs.currentPlayerIndex = 0;
  gs.phase = GAME_PHASES.PLAYING;
  gs.turnPhase = TURN_PHASES.PURCHASE;
  gs.territoryState = {
    Home: { owner: 'usa', isCapital: true },
    Near: { owner: 'ger', isCapital: false },
    Far: { owner: 'ger', isCapital: true },
    Other: { owner: 'uk', isCapital: true },
  };
  gs.playerState = {
    usa: { ipcs: 30, hasPlacedCapital: true, capitalTerritory: 'Home' },
    ger: { ipcs: 20, hasPlacedCapital: true, capitalTerritory: 'Far' },
    uk: { ipcs: 20, hasPlacedCapital: true, capitalTerritory: 'Other' },
  };
  gs.units = {
    Home: [
      { type: 'factory', quantity: 1, owner: 'usa' },
      { type: 'infantry', quantity: 1, owner: 'usa' },
    ],
    Near: [{ type: 'infantry', quantity: 10, owner: 'ger' }],
    Far: [{ type: 'infantry', quantity: 1, owner: 'ger' }],
    Other: [{ type: 'infantry', quantity: 1, owner: 'uk' }],
  };
  gs.unitDefs = unitDefs;
  gs.gameOptions = gameOptions.normalizeGameOptions({
    landBridges: true,
    techAcquisition: 'none',
    navalUnits: false,
  });
  gs.friendlyTerritoriesAtTurnStart = new Set(['Home']);
  gs.factoriesAtTurnStart = new Set(['Home']);
  return gs;
}

console.log('=== opening purchase defends a thin capital ===');
for (const level of AI_LEVEL_ORDER) {
  const gs = purchaseBoard(level);
  const bought = [];
  const orig = gs.addToPendingPurchases.bind(gs);
  gs.addToPendingPurchases = (type, defs, where) => {
    const result = orig(type, defs, where);
    if (result?.success) bought.push({ type, where });
    return result;
  };
  await controller(gs)._handlePurchase({ difficulty: level }, gs.players[0]);
  const infantry = bought.filter((row) => row.type === 'infantry').length;
  check(`${level} opening purchase buys capital defenders against a first-turn stack`,
    infantry >= 4 && bought.every((row) => !row.where || row.where === 'Home'),
    JSON.stringify(bought));
}

function repairBoard(difficulty) {
  const territories = link([['Home', 'Plain']]);
  territories.push({ name: 'Far', isWater: false, connections: [] });
  const gs = new GameState({ risk: { factions: [] } }, territories, []);
  gs.mapId = 'classic';
  gs.players = [
    { id: 'usa', name: 'USA', isAI: true, aiDifficulty: difficulty, aiSpecialization: 'general', capital: 'Home' },
    { id: 'ger', name: 'Germany', isAI: false, aiDifficulty: null },
  ];
  gs.currentPlayerIndex = 0;
  gs.phase = GAME_PHASES.PLAYING;
  gs.turnPhase = TURN_PHASES.PURCHASE;
  gs.territoryState = {
    Home: { owner: 'usa', isCapital: true },
    Plain: { owner: 'usa', isCapital: false },
    Far: { owner: 'ger', isCapital: true },
  };
  gs.playerState = {
    usa: { ipcs: 20, hasPlacedCapital: true, capitalTerritory: 'Home' },
    ger: { ipcs: 20, hasPlacedCapital: true, capitalTerritory: 'Far' },
  };
  gs.units = { Home: [{ type: 'factory', quantity: 1, owner: 'usa' }] };
  gs.factoryDamage = { Home: 20 };
  gs.unitDefs = unitDefs;
  gs.playerTechs = { usa: { techTokens: 0, unlockedTechs: [] }, ger: { techTokens: 0, unlockedTechs: [] } };
  gs.gameOptions = gameOptions.normalizeGameOptions({
    landBridges: true,
    navalUnits: true,
    airUnits: true,
  });
  gs.friendlyTerritoriesAtTurnStart = new Set(['Home', 'Plain']);
  gs.factoriesAtTurnStart = new Set(['Home']);
  return gs;
}

console.log('=== factory repair on every difficulty ===');
for (const level of AI_LEVEL_ORDER) {
  const gs = repairBoard(level);
  await controller(gs)._handlePurchase({ difficulty: level }, gs.players[0]);
  check(`${level} repairs a blocked factory so combat units can be placed`,
    gs.getFactoryDamage('Home') < 20 && gs.getFactoryPlacementLimit('Home', 'usa') > 0,
    `damage ${gs.getFactoryDamage('Home')} placeable ${gs.getFactoryPlacementLimit('Home', 'usa')}`);
}

if (failures) {
  console.error(`\n${failures} failed`);
  process.exit(1);
}
console.log('\nall unified.120 core strategy checks passed');

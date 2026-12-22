// V2.81.57-unified.108 — Bombardier rename, Random specialization,
// Main Menu In-Game AI rules, and Core In-Game AI Gameplay Strategies.
// Run: node tools/test-unified-105-in-game-ai.mjs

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
  normalizeAiSpecialization,
  resolveAiSpecialization,
  specializationSelectChoices,
  lobbySpecializationValue,
} = await import(pathToFileURL(join(root, 'src/ai/specialization.js')).href);
const { difficultyKnobs } = await import(pathToFileURL(join(root, 'src/ai/difficulty.js')).href);
const {
  CORE_IN_GAME_AI_STRATEGIES,
  CORE_IN_GAME_AI_STRATEGIES_TITLE,
  RULES_NOT_WRITTEN,
  inGameAiRulesModel,
} = await import(pathToFileURL(join(root, 'src/ai/inGameAiRules.js')).href);
const { inGameAiPanelHtml } = await import(pathToFileURL(join(root, 'src/ui/inGameAiPanel.js')).href);
const { AIController } = await import(pathToFileURL(join(root, 'src/ai/aiController.js')).href);
const { GameState, GAME_PHASES, TURN_PHASES } =
  await import(pathToFileURL(join(root, 'src/state/gameState.js')).href);
const gameOptions = await import(pathToFileURL(join(root, 'src/gameOptions.js')).href);

const STAMP = 'V2.81.57-unified.108';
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
const lobbySrc = readFileSync(join(root, 'src/ui/lobby.js'), 'utf8');
const mpSrc = readFileSync(join(root, 'src/ui/multiplayerLobby.js'), 'utf8');
const unitDefs = JSON.parse(readFileSync(join(root, 'data/units.json'), 'utf8'));

AIController.prototype._delay = async function silent() {};
AIController.prototype._getActionDelay = function noDelay() { return 0; };

console.log('=== stamp ===');
check('display stamp is V2.81.57-unified.108', GAME_VERSION === STAMP);
check('schema stays 12', SCHEMA_VERSION === 12);
check('index.html pins .106', [
  'name="tr-game-version" content="V2.81.57-unified.108"',
  "window.__TR_GAME_VERSION = 'V2.81.57-unified.108'",
  "var LOCKED = 'V2.81.57-unified.108'",
  'style.css?v=V2.81.57-unified.108',
  'src/main.js?v=V2.81.57-unified.108',
].every((pin) => html.includes(pin)));
check('no .104 pin remains', !html.includes('unified.104'));

console.log('=== Bombardier rename ===');
check('Bombardier is the live id', normalizeAiSpecialization('bombardier') === 'bombardier');
check('Bombadere hydrates to Bombardier',
  normalizeAiSpecialization('bombadere') === 'bombardier'
  && normalizeAiSpecialization('Bombadere') === 'bombardier');

console.log('=== Random specialization ===');
const selectIds = specializationSelectChoices({ nukes: false }).map((row) => row.id);
check('Random is listed and is not a stored brain',
  selectIds.includes('random') && selectIds.includes('bombardier') && !selectIds.includes('rico'));
check('lobby can keep Random selected', lobbySpecializationValue('random') === 'random');
const concrete = new Set(['general', 'admiral', 'infantry_man', 'blitzkrieg', 'logistics_officer', 'bombardier']);
let randomOk = true;
for (let i = 0; i < 40; i++) {
  const picked = resolveAiSpecialization('random', { nukes: false }, () => i / 40);
  if (!concrete.has(picked) || picked === 'random') randomOk = false;
}
check('Random always resolves to a concrete specialization', randomOk);
check('Random never returns random', resolveAiSpecialization('random', {}, () => 0.99) !== 'random');
check('local and online Add AI list Random',
  lobbySrc.includes('specializationSelectChoices') && mpSrc.includes('specializationSelectChoices'));
check('Main Menu has In-Game AI',
  lobbySrc.includes('data-action="in-game-ai"') && lobbySrc.includes('In-Game AI'));

console.log('=== In-Game AI rules text ===');
const model = inGameAiRulesModel();
const panel = inGameAiPanelHtml(model);
check('core title is present', model.coreTitle === CORE_IN_GAME_AI_STRATEGIES_TITLE
  && panel.includes(CORE_IN_GAME_AI_STRATEGIES_TITLE));
check('four core strategies are verbatim',
  CORE_IN_GAME_AI_STRATEGIES.length === 4
  && CORE_IN_GAME_AI_STRATEGIES.every((line) => panel.includes(line)));
check('four difficulties follow the core strategies',
  ['Easier', 'Medium', 'Harder', 'Hardest'].every((name) => panel.includes(name))
  && (panel.match(/Follows Core In-Game AI Gameplay Strategies/g) || []).length === 4);
check('three unwritten specializations still say Rules not written',
  ['General', 'Admiral', 'Infantry Man', 'Blitzkrieg', 'Logistics Officer', 'Bombardier']
    .every((name) => panel.includes(name))
  && (panel.match(/Rules not written/g) || []).length === 3
  && model.specializations.filter((row) => row.rules === RULES_NOT_WRITTEN).map((row) => row.id).join(',')
    === 'general,infantry_man,logistics_officer');
check('Admiral, Blitzkrieg, and Bombardier rules are written',
  model.specializations.find((row) => row.id === 'admiral')?.rules.includes('Primary Priorities')
  && model.specializations.find((row) => row.id === 'blitzkrieg')?.rules.includes('Primary Priorities')
  && model.specializations.find((row) => row.id === 'bombardier')?.rules.includes('Primary Priorities'));

console.log('=== core strategies on every difficulty ===');
for (const level of ['easy', 'medium', 'hard', 'hardest']) {
  const knobs = difficultyKnobs(level);
  check(`${level} claims and denies continents`, knobs.walkContinent === true && knobs.denyContinent === true);
}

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

function board({
  territories, territoryState, units, difficulty = 'medium', ipc = 40, continents = [],
}) {
  const gs = new GameState({ risk: { factions: [] } }, territories, continents);
  gs.mapId = 'classic';
  gs.players = [
    { id: 'usa', name: 'USA', isAI: true, aiDifficulty: difficulty, aiSpecialization: 'general', capital: 'Home' },
    { id: 'ger', name: 'Germany', isAI: false, aiDifficulty: null },
    { id: 'uk', name: 'UK', isAI: false, aiDifficulty: null },
  ];
  gs.currentPlayerIndex = 0;
  gs.phase = GAME_PHASES.PLAYING;
  gs.turnPhase = TURN_PHASES.PURCHASE;
  gs.territoryState = territoryState;
  gs.playerState = {
    usa: { ipcs: ipc, hasPlacedCapital: true, capitalTerritory: 'Home' },
    ger: { ipcs: 20, hasPlacedCapital: true, capitalTerritory: 'Far' },
    uk: { ipcs: 20, hasPlacedCapital: true, capitalTerritory: 'Other' },
  };
  gs.units = units;
  gs.unitDefs = unitDefs;
  gs.gameOptions = gameOptions.normalizeGameOptions({
    landBridges: true,
    techAcquisition: 'dice',
    tacticalBombers: false,
    mechanizedInfantry: false,
  });
  gs.friendlyTerritoriesAtTurnStart = new Set(
    Object.entries(territoryState).filter(([, state]) => state.owner === 'usa').map(([name]) => name),
  );
  gs.factoriesAtTurnStart = new Set(['Home']);
  return gs;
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

async function runPurchase(gs) {
  gs.turnPhase = TURN_PHASES.PURCHASE;
  const bought = [];
  const orig = gs.addToPendingPurchases.bind(gs);
  gs.addToPendingPurchases = (type, defs, where) => {
    const result = orig(type, defs, where);
    if (result?.success) bought.push({ type, where });
    return result;
  };
  await controller(gs)._handlePurchase({ difficulty: gs.players[0].aiDifficulty }, gs.players[0]);
  return bought;
}

function threatBoard(difficulty, enemyAt) {
  const territories = link([['Home', 'Near'], ['Near', 'Far']]);
  territories.push({ name: 'Other', isWater: false, connections: [] });
  const units = {
    Home: [
      { type: 'factory', quantity: 1, owner: 'usa' },
      { type: 'infantry', quantity: 2, owner: 'usa' },
    ],
  };
  units[enemyAt] = [{ type: 'infantry', quantity: 10, owner: 'ger' }];
  return board({
    difficulty,
    ipc: 30,
    territories,
    territoryState: {
      Home: { owner: 'usa', isCapital: true },
      Near: { owner: 'usa', isCapital: false },
      Far: { owner: 'ger', isCapital: true },
      Other: { owner: 'uk', isCapital: true },
    },
    units,
  });
}

for (const level of ['easy', 'medium', 'hard', 'hardest']) {
  const twoAway = await runPurchase(threatBoard(level, 'Far'));
  const infantry = twoAway.filter((row) => row.type === 'infantry').length;
  check(`${level} buys capital defense when a large force is two away`,
    infantry >= 4 && twoAway.every((row) => !row.where || row.where === 'Home'),
    JSON.stringify(twoAway));
}

function strafeBoard(difficulty) {
  const territories = link([['Home', 'Near']]);
  territories.push({ name: 'Far', isWater: false, connections: [] });
  territories.push({ name: 'Other', isWater: false, connections: [] });
  return board({
    difficulty,
    territories,
    territoryState: {
      Home: { owner: 'usa', isCapital: true },
      Near: { owner: 'ger', isCapital: false },
      Far: { owner: 'ger', isCapital: true },
      Other: { owner: 'uk', isCapital: true },
    },
    units: {
      Home: [{ type: 'infantry', quantity: 16, owner: 'usa' }],
      Near: [{ type: 'infantry', quantity: 10, owner: 'ger' }],
    },
  });
}

async function runStrafe(difficulty) {
  const gs = strafeBoard(difficulty);
  gs.turnPhase = TURN_PHASES.COMBAT_MOVE;
  const ai = controller(gs);
  await ai._handleCombatMove({ difficulty }, gs.players[0]);
  const attacked = (gs.units.Near || []).some((unit) => unit.owner === 'usa' && (unit.quantity || 0) > 0)
    || (gs.combatQueue || []).includes('Near');
  gs.turnPhase = TURN_PHASES.COMBAT;
  gs.combatQueue = gs.combatQueue?.length ? gs.combatQueue : ['Near'];
  await ai._handleCombat({ difficulty }, gs.players[0]);
  const home = (gs.units.Home || []).filter((unit) => unit.owner === 'usa')
    .reduce((sum, unit) => sum + (unit.quantity || 0), 0);
  const stillNear = (gs.units.Near || []).filter((unit) => unit.owner === 'usa')
    .reduce((sum, unit) => sum + (unit.quantity || 0), 0);
  return { attacked, home, stillNear, owner: gs.getOwner('Near'), queue: gs.combatQueue };
}

for (const level of ['easy', 'medium', 'hard', 'hardest']) {
  const result = await runStrafe(level);
  check(`${level} strafes then returns survivors to the capital`,
    result.attacked && result.home > 0 && result.stillNear === 0 && result.owner === 'ger',
    JSON.stringify(result));
}

function recaptureBoard(difficulty) {
  const territories = link([['Near', 'Home'], ['Home', 'Far']]);
  territories.push({ name: 'Other', isWater: false, connections: [] });
  territories.push({ name: 'Side', isWater: false, connections: [['Side', 'Near']].flat() });
  territories.find((row) => row.name === 'Near').connections = ['Home', 'Side'];
  territories.find((row) => row.name === 'Side').connections = ['Near'];
  return board({
    difficulty,
    territories,
    territoryState: {
      Home: { owner: 'ger', isCapital: true },
      Near: { owner: 'usa', isCapital: false },
      Side: { owner: 'ger', isCapital: false },
      Far: { owner: 'ger', isCapital: true },
      Other: { owner: 'uk', isCapital: true },
    },
    units: {
      Near: [{ type: 'infantry', quantity: 12, owner: 'usa' }],
      Home: [{ type: 'infantry', quantity: 2, owner: 'ger' }],
      Side: [{ type: 'infantry', quantity: 1, owner: 'ger' }],
    },
  });
}

async function runRecapture(difficulty) {
  const gs = recaptureBoard(difficulty);
  gs.turnPhase = TURN_PHASES.COMBAT_MOVE;
  const moved = [];
  const orig = gs.moveUnits.bind(gs);
  gs.moveUnits = (from, to, units, defs, options) => {
    const result = orig(from, to, units, defs, options);
    moved.push({ from, to, ok: !!(result && result.success !== false) });
    return result;
  };
  await controller(gs)._handleCombatMove({ difficulty }, gs.players[0]);
  return moved.filter((row) => row.ok);
}

for (const level of ['easy', 'medium', 'hard', 'hardest']) {
  const moves = await runRecapture(level);
  check(`${level} recaptures the lost capital before other attacks`,
    moves.some((row) => row.to === 'Home') && moves.every((row) => row.to === 'Home'),
    JSON.stringify(moves));
}

function claimBoard(difficulty) {
  const territories = link([['Rear', 'Front'], ['Front', 'Gap'], ['Home', 'Rear']]);
  territories.push({ name: 'Other', isWater: false, connections: [] });
  return board({
    difficulty,
    continents: [{ name: 'Testland', bonus: 12, territories: ['Rear', 'Front', 'Gap'] }],
    territories,
    territoryState: {
      Home: { owner: 'usa', isCapital: true },
      Rear: { owner: 'usa', isCapital: false },
      Front: { owner: 'usa', isCapital: false },
      Gap: { owner: 'ger', isCapital: false },
      Other: { owner: 'uk', isCapital: true },
    },
    units: {
      Home: [{ type: 'infantry', quantity: 2, owner: 'usa' }],
      Front: [{ type: 'infantry', quantity: 8, owner: 'usa' }],
      Gap: [{ type: 'infantry', quantity: 1, owner: 'ger' }],
    },
  });
}

async function runClaim(difficulty) {
  const gs = claimBoard(difficulty);
  gs.turnPhase = TURN_PHASES.COMBAT_MOVE;
  const moved = [];
  const orig = gs.moveUnits.bind(gs);
  gs.moveUnits = (from, to, units, defs, options) => {
    const result = orig(from, to, units, defs, options);
    moved.push({ from, to, ok: !!(result && result.success !== false) });
    return result;
  };
  await controller(gs)._handleCombatMove({ difficulty }, gs.players[0]);
  return moved.filter((row) => row.ok);
}

for (const level of ['easy', 'medium', 'hard', 'hardest']) {
  const moves = await runClaim(level);
  check(`${level} attacks the last gap of a continent`,
    moves.some((row) => row.to === 'Gap'), JSON.stringify(moves));
}

function denyBoard(difficulty) {
  const territories = link([['Camp', 'Gap'], ['Home', 'Camp']]);
  territories.push({ name: 'X', isWater: false, connections: [] });
  territories.push({ name: 'Y', isWater: false, connections: [] });
  territories.push({ name: 'Other', isWater: false, connections: [] });
  return board({
    difficulty,
    continents: [{ name: 'Deny', bonus: 20, territories: ['X', 'Y', 'Gap'] }],
    territories,
    territoryState: {
      Home: { owner: 'usa', isCapital: true },
      Camp: { owner: 'usa', isCapital: false },
      Gap: { owner: 'ger', isCapital: false },
      X: { owner: 'ger', isCapital: true },
      Y: { owner: 'ger', isCapital: false },
      Other: { owner: 'uk', isCapital: true },
    },
    units: {
      Home: [{ type: 'infantry', quantity: 2, owner: 'usa' }],
      Camp: [{ type: 'infantry', quantity: 10, owner: 'usa' }],
      Gap: [{ type: 'infantry', quantity: 1, owner: 'ger' }],
      X: [{ type: 'infantry', quantity: 4, owner: 'ger' }],
      Y: [{ type: 'infantry', quantity: 4, owner: 'ger' }],
    },
  });
}

async function runDeny(difficulty) {
  const gs = denyBoard(difficulty);
  gs.turnPhase = TURN_PHASES.COMBAT_MOVE;
  const moved = [];
  const orig = gs.moveUnits.bind(gs);
  gs.moveUnits = (from, to, units, defs, options) => {
    const result = orig(from, to, units, defs, options);
    moved.push({ from, to, ok: !!(result && result.success !== false) });
    return result;
  };
  await controller(gs)._handleCombatMove({ difficulty }, gs.players[0]);
  return moved.filter((row) => row.ok);
}

for (const level of ['easy', 'medium', 'hard', 'hardest']) {
  const moves = await runDeny(level);
  check(`${level} takes a territory from a player who owns a continent`,
    moves.some((row) => row.to === 'Gap'), JSON.stringify(moves));
}

console.log('=== save hydrate ===');
{
  const gs = threatBoard('medium', 'Far');
  gs.players[0].aiSpecialization = 'bombadere';
  const saved = JSON.parse(JSON.stringify(gs.toJSON()));
  saved.players[0].aiSpecialization = 'Bombadere';
  const loaded = new GameState({ risk: { factions: [] } }, gs.territories, gs.continents);
  loaded.loadFromJSON(saved);
  check('saved Bombadere loads as Bombardier',
    loaded.players[0].aiSpecialization === 'bombardier',
    loaded.players[0].aiSpecialization);
}

if (failures) {
  console.error(`\n${failures} failed`);
  process.exit(1);
}
console.log('\nall unified.106 in-game AI checks passed');

// V2.81.57-unified.120 — Defensive / Balanced labels, Defensive AI,
// factory repair for five units, and the Classic - Beta map.
// Run: node tools/test-unified-110-defensive-ai-repair-map.mjs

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
  AI_SPECIALIZATIONS,
  aiSpecializationLabel,
  normalizeAiSpecialization,
  preferredTechId,
  tiltPurchasePriorities,
} = await import(pathToFileURL(join(root, 'src/ai/specialization.js')).href);
const {
  CORE_IN_GAME_AI_STRATEGIES,
  DEFENSIVE_RULES,
  RULES_NOT_WRITTEN,
  inGameAiRulesModel,
} = await import(pathToFileURL(join(root, 'src/ai/inGameAiRules.js')).href);
const { inGameAiPanelHtml } = await import(pathToFileURL(join(root, 'src/ui/inGameAiPanel.js')).href);
const { AIController } = await import(pathToFileURL(join(root, 'src/ai/aiController.js')).href);
const { GameState, GAME_PHASES, TURN_PHASES } =
  await import(pathToFileURL(join(root, 'src/state/gameState.js')).href);
const gameOptions = await import(pathToFileURL(join(root, 'src/gameOptions.js')).href);
const { aiRepairChoice } = await import(pathToFileURL(join(root, 'src/state/strategicBombing.js')).href);
const {
  CLASSIC_BETA_MAP_ID,
  getMap,
  listPickerMaps,
  resolveMapId,
} = await import(pathToFileURL(join(root, 'src/map/mapRegistry.js')).href);
const { renderGameOptionsPanel } = await import(pathToFileURL(join(root, 'src/ui/gameOptionsPanel.js')).href);

const STAMP = 'V2.81.57-unified.120';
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
const territories = JSON.parse(readFileSync(join(root, 'data/territories.json'), 'utf8'));
const continents = JSON.parse(readFileSync(join(root, 'data/continents.json'), 'utf8'));
const setup = JSON.parse(readFileSync(join(root, 'data/setup.json'), 'utf8'));

AIController.prototype._delay = async function silent() {};
AIController.prototype._getActionDelay = function noDelay() { return 0; };

console.log('=== stamp ===');
check('display stamp is V2.81.57-unified.120', GAME_VERSION === STAMP);
check('schema stays 13', SCHEMA_VERSION === 13);
check('index.html pins .110', [
  'name="tr-game-version" content="V2.81.57-unified.120"',
  "window.__TR_GAME_VERSION = 'V2.81.57-unified.120'",
  "var LOCKED = 'V2.81.57-unified.120'",
  'style.css?v=V2.81.57-unified.120',
  'src/main.js?v=V2.81.57-unified.120',
].every((pin) => html.includes(pin)));

console.log('=== labels and legacy ids ===');
const model = inGameAiRulesModel();
const panel = inGameAiPanelHtml(model);
const names = AI_SPECIALIZATIONS.map((row) => row.name);
check('lobby labels are Balanced and Defensive',
  names.includes('Balanced') && names.includes('Defensive')
  && !names.includes('General') && !names.includes('Infantry Man'));
check('player-facing rules use the new names',
  panel.includes('Balanced') && panel.includes('Defensive')
  && !panel.includes('Infantry Man')
  && !/>General</.test(panel));
check('legacy infantryMan and Infantry Man load as Defensive',
  normalizeAiSpecialization('infantryMan') === 'infantry_man'
  && normalizeAiSpecialization('Infantry Man') === 'infantry_man'
  && normalizeAiSpecialization('infantry_man') === 'infantry_man'
  && normalizeAiSpecialization('defensive') === 'infantry_man'
  && aiSpecializationLabel('infantryMan') === 'Defensive');
check('legacy General loads as Balanced',
  normalizeAiSpecialization('general') === 'general'
  && normalizeAiSpecialization('General') === 'general'
  && normalizeAiSpecialization('balanced') === 'general'
  && aiSpecializationLabel('general') === 'Balanced'
  && aiSpecializationLabel(null) === 'Balanced');

console.log('=== Defensive rules copy ===');
check('Defensive rules are written verbatim',
  model.specializations.find((row) => row.id === 'infantry_man')?.name === 'Defensive'
  && model.specializations.find((row) => row.id === 'infantry_man')?.rules === DEFENSIVE_RULES
  && DEFENSIVE_RULES.includes('securing a single continent')
  && DEFENSIVE_RULES.includes('purchase fighters secondarily, and tanks third')
  && DEFENSIVE_RULES.includes('Only a single submarine unit is required to block a land bridge.')
  && DEFENSIVE_RULES.includes('-Industrial Technology')
  && DEFENSIVE_RULES.includes('-Jets')
  && DEFENSIVE_RULES.includes('-Radar')
  && DEFENSIVE_RULES.includes('-City State')
  && panel.includes('securing a single continent'));
check('Balanced stays unwritten',
  model.specializations.find((row) => row.id === 'general')?.name === 'Balanced'
  && model.specializations.find((row) => row.id === 'general')?.rules === RULES_NOT_WRITTEN);
check('core strategy 6 is the factory repair line',
  CORE_IN_GAME_AI_STRATEGIES[5] === 'Repair factories enough to the level that a combat units can be placed there.'
  && panel.includes('Repair factories enough to the level that a combat units can be placed there.'));

console.log('=== Defensive purchase and tech ===');
const tilted = tiltPurchasePriorities(
  [{ unitType: 'infantry', maxCount: 4 }, { unitType: 'armour', maxCount: 2 }, { unitType: 'fighter', maxCount: 1 }],
  'infantry_man',
);
check('Defensive purchase order is infantry, fighters, then tanks',
  tilted[0].unitType === 'infantry'
  && tilted[1].unitType === 'fighter'
  && tilted[2].unitType === 'armour');
check('Defensive prefers Industrial Technology, then Jets, then Radar, then City State',
  preferredTechId('infantry_man', ['cityState', 'radar', 'jets', 'industrialTech']) === 'industrialTech'
  && preferredTechId('infantry_man', ['cityState', 'radar', 'jets']) === 'jets'
  && preferredTechId('infantry_man', ['cityState', 'radar']) === 'radar'
  && preferredTechId('infantry_man', ['cityState', 'warBonds']) === 'cityState'
  && preferredTechId('defensive', ['jets', 'industrialTech']) === 'industrialTech');
check('Balanced purchase list stays the caller list',
  tiltPurchasePriorities(
    [{ unitType: 'infantry', maxCount: 4 }, { unitType: 'armour', maxCount: 1 }],
    'general',
  ).map((row) => `${row.unitType}:${row.maxCount}`).join(',') === 'infantry:4,armour:1');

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
  territories: boardTerritories, continents: boardContinents = [], territoryState, units, specialization, ipc = 50, damage = {},
}) {
  const gs = new GameState({ risk: { factions: [] } }, boardTerritories, boardContinents);
  gs.mapId = 'classic';
  gs.players = [
    { id: 'usa', name: 'USA', isAI: true, aiDifficulty: 'medium', aiSpecialization: specialization || 'general', capital: 'Home' },
    { id: 'ger', name: 'Germany', isAI: false, aiDifficulty: null },
  ];
  gs.currentPlayerIndex = 0;
  gs.phase = GAME_PHASES.PLAYING;
  gs.turnPhase = TURN_PHASES.PURCHASE;
  gs.territoryState = territoryState;
  gs.playerState = {
    usa: { ipcs: ipc, hasPlacedCapital: true, capitalTerritory: 'Home' },
    ger: { ipcs: 20, hasPlacedCapital: true, capitalTerritory: 'Far' },
  };
  gs.units = units;
  gs.unitDefs = unitDefs;
  gs.factoryDamage = { ...damage };
  gs.playerTechs = { usa: { techTokens: 0, unlockedTechs: [] }, ger: { techTokens: 0, unlockedTechs: [] } };
  gs.gameOptions = gameOptions.normalizeGameOptions({
    landBridges: true,
    navalUnits: true,
    airUnits: true,
    mechanizedInfantry: false,
  });
  gs.friendlyTerritoriesAtTurnStart = new Set(
    Object.entries(territoryState).filter(([, state]) => state.owner === 'usa').map(([name]) => name),
  );
  gs.factoriesAtTurnStart = new Set(
    Object.entries(units).filter(([, stacks]) => (stacks || []).some((unit) => unit.type === 'factory' && unit.owner === 'usa'))
      .map(([name]) => name),
  );
  return gs;
}

async function runPurchase(gs) {
  gs.turnPhase = TURN_PHASES.PURCHASE;
  const bought = [];
  const orig = gs.addToPendingPurchases.bind(gs);
  gs.addToPendingPurchases = (type, defs, where) => {
    const result = orig(type, defs, where);
    if (result?.success) bought.push(type);
    return result;
  };
  const ai = new AIController();
  ai.skipMode = true;
  ai.unitDefs = unitDefs;
  ai.gameState = gs;
  ai._updateStatus = () => {};
  ai._logAction = () => {};
  ai._notifyAction = () => {};
  await ai._handlePurchase({ difficulty: 'medium' }, gs.players[0]);
  return bought;
}

const landTerritories = link([['Home', 'Plain']]);
landTerritories.push({ name: 'Far', isWater: false, connections: [] });
const defensiveBuys = await runPurchase(board({
  specialization: 'infantry_man',
  ipc: 40,
  territories: landTerritories,
  territoryState: {
    Home: { owner: 'usa', isCapital: true },
    Plain: { owner: 'usa', isCapital: false },
    Far: { owner: 'ger', isCapital: true },
  },
  units: { Home: [{ type: 'factory', quantity: 1, owner: 'usa' }] },
}));
const count = (rows, type) => rows.filter((item) => item === type).length;
check('Defensive buys infantry first and more infantry than tanks',
  count(defensiveBuys, 'infantry') > count(defensiveBuys, 'armour')
  && count(defensiveBuys, 'infantry') >= count(defensiveBuys, 'fighter'),
  defensiveBuys.join(','));

console.log('=== factory repair example ===');
const repairPick = aiRepairChoice([
  { name: 'Home', output: 20, damage: 20, placeable: 0 },
], 20);
check('20 IPCs and a blocked factory repairs 5',
  repairPick && repairPick.territory === 'Home' && repairPick.points === 5 && repairPick.cost === 5);

const repairBoard = board({
  specialization: 'general',
  ipc: 20,
  damage: { Home: 20 },
  territories: landTerritories,
  territoryState: {
    Home: { owner: 'usa', isCapital: true },
    Plain: { owner: 'usa', isCapital: false },
    Far: { owner: 'ger', isCapital: true },
  },
  units: { Home: [{ type: 'factory', quantity: 1, owner: 'usa' }] },
});
const repairBuys = await runPurchase(repairBoard);
check('after repairing 5 the AI buys five infantry with 15 IPCs',
  repairBoard.getFactoryDamage('Home') === 15
  && count(repairBuys, 'infantry') === 5
  && repairBuys.length === 5
  && repairBoard.getIPCs('usa') === 0,
  `damage ${repairBoard.getFactoryDamage('Home')} buys ${repairBuys.join(',')} ipcs ${repairBoard.getIPCs('usa')}`);

console.log('=== Classic - Beta map ===');
const classic = getMap('classic');
const beta = getMap(CLASSIC_BETA_MAP_ID);
check('Classic - Beta is registered and selectable',
  CLASSIC_BETA_MAP_ID === 'classic-beta'
  && beta?.name === 'Classic - Beta'
  && beta?.playable === true
  && beta?.released === true
  && listPickerMaps('').some((map) => map.id === 'classic-beta' && map.name === 'Classic - Beta')
  && resolveMapId('classic-beta').ok === true);
check('Classic - Beta reuses Classic data paths and tiles',
  beta.data.territories === classic.data.territories
  && beta.data.continents === classic.data.continents
  && beta.data.setup === classic.data.setup
  && beta.data.units === classic.data.units
  && beta.tiles.baseDir === classic.tiles.baseDir
  && beta.width === classic.width
  && beta.height === classic.height
  && beta.landBridges === classic.landBridges);
const strip = (map) => {
  const { id, name, ...rest } = map;
  return rest;
};
check('Classic - Beta map data deep-equals Classic apart from id and title',
  beta?.id === 'classic-beta' && classic?.id === 'classic'
  && JSON.stringify(strip(beta)) === JSON.stringify(strip(classic)));
const picker = renderGameOptionsPanel(null, { mapId: 'classic' });
check('setup map picker lists Classic - Beta',
  picker.includes('Classic - Beta') && picker.includes('value="classic-beta"'));

const players = setup.risk.factions.slice(0, 2).map((faction) => ({ ...faction, isAI: true, aiDifficulty: 'easy' }));
const betaGame = new GameState(setup, territories, continents);
betaGame.initGame('risk', players, { mapId: 'classic-beta', gameOptions: { territorySetup: 'random' } });
const saved = betaGame.toJSON();
check('a Classic - Beta game saves mapId classic-beta',
  saved.mapId === 'classic-beta' && betaGame.mapId === 'classic-beta');
const loaded = new GameState(setup, territories, continents);
loaded.loadFromJSON(saved);
check('a Classic - Beta save loads as classic-beta', loaded.mapId === 'classic-beta');

if (failures) {
  console.error(`\n${failures} failed`);
  process.exit(1);
}
console.log('\nall unified.110 Defensive, repair, and Classic - Beta checks passed');

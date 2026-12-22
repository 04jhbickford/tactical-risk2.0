// V2.81.57-unified.108 — Blitzkrieg spelling, In-Game AI rules, and
// Blitzkrieg specialization behavior.
// Run: node tools/test-unified-108-blitzkrieg-ai.mjs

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
  ADMIRAL_RULES,
  BLITZKRIEG_RULES,
  BOMBARDIER_RULES,
  RULES_NOT_WRITTEN,
  inGameAiRulesModel,
} = await import(pathToFileURL(join(root, 'src/ai/inGameAiRules.js')).href);
const { inGameAiPanelHtml } = await import(pathToFileURL(join(root, 'src/ui/inGameAiPanel.js')).href);
const {
  layeredKnobs,
  normalizeAiSpecialization,
  preferredTechId,
  tiltPurchasePriorities,
} = await import(pathToFileURL(join(root, 'src/ai/specialization.js')).href);
const { AIController } = await import(pathToFileURL(join(root, 'src/ai/aiController.js')).href);
const { GameState, GAME_PHASES, TURN_PHASES } =
  await import(pathToFileURL(join(root, 'src/state/gameState.js')).href);
const gameOptions = await import(pathToFileURL(join(root, 'src/gameOptions.js')).href);
const { researchableTechIds } = await import(pathToFileURL(join(root, 'src/state/radioDeception.js')).href);
const { TECHNOLOGIES } = await import(pathToFileURL(join(root, 'src/state/gameState.js')).href);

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
const unitDefs = JSON.parse(readFileSync(join(root, 'data/units.json'), 'utf8'));

AIController.prototype._delay = async function silent() {};
AIController.prototype._getActionDelay = function noDelay() { return 0; };

console.log('=== stamp ===');
check('display stamp is V2.81.57-unified.108', GAME_VERSION === STAMP);
check('schema stays 12', SCHEMA_VERSION === 12);
check('index.html pins .108', [
  'name="tr-game-version" content="V2.81.57-unified.108"',
  "window.__TR_GAME_VERSION = 'V2.81.57-unified.108'",
  "var LOCKED = 'V2.81.57-unified.108'",
  'style.css?v=V2.81.57-unified.108',
  'src/main.js?v=V2.81.57-unified.108',
].every((pin) => html.includes(pin)));
check('no .107 pin remains', !html.includes('unified.107'));

console.log('=== spelling ===');
const misspell = new RegExp(['blitz', 'kreig'].join(''), 'i');
const playerFacing = [
  'index.html',
  'style.css',
  'src/ai/inGameAiRules.js',
  'src/ai/specialization.js',
  'src/ui/inGameAiPanel.js',
  'src/ui/lobby.js',
  'src/ui/multiplayerLobby.js',
];
const spelledHits = [];
for (const rel of playerFacing) {
  const text = readFileSync(join(root, rel), 'utf8');
  const leftover = text.split('\n').filter((line) => (
    misspell.test(line)
    && !/LEGACY_BLITZKREIG_ID/.test(line)
    && !/legacy misspelled Blitzkrieg id/.test(line)
  ));
  if (leftover.length) spelledHits.push(`${rel}: ${leftover.join(' | ')}`);
}
check('player-facing source has zero misspelled Blitzkrieg strings', spelledHits.length === 0, spelledHits.join('; '));
check('legacy blitzkreig normalizes to blitzkrieg',
  normalizeAiSpecialization('blitzkreig') === 'blitzkrieg'
  && normalizeAiSpecialization('Blitzkreig') === 'blitzkrieg');
check('live id stays blitzkrieg', normalizeAiSpecialization('blitzkrieg') === 'blitzkrieg');

console.log('=== In-Game AI rules text ===');
const model = inGameAiRulesModel();
const panel = inGameAiPanelHtml(model);
const blitz = model.specializations.find((row) => row.id === 'blitzkrieg');
check('Blitzkrieg rules are present and non-empty',
  blitz?.rules && blitz.rules !== RULES_NOT_WRITTEN
  && blitz.rules.includes('Primary Priorities')
  && blitz.rules.includes('purchasing tank units')
  && blitz.rules.includes('mechanized infantry (if available)')
  && blitz.rules.includes('fighters and bombers secondarily')
  && blitz.rules.includes('does not prioritize naval unit purchases')
  && blitz.rules.includes('Take as many territories as possible')
  && blitz.rules.includes('Equal trades of units is acceptable')
  && blitz.rules.includes('Mobile Artillery')
  && blitz.rules.includes('Jets')
  && blitz.rules.includes('Increased Production'));
check('Blitzkrieg rules store Rob’s sections',
  BLITZKRIEG_RULES.includes('Secondary Priorities:')
  && BLITZKRIEG_RULES.includes('Technology priorities:')
  && !BLITZKRIEG_RULES.includes('\u2028'));
check('Admiral and Bombardier rules stay written',
  model.specializations.find((row) => row.id === 'admiral')?.rules === ADMIRAL_RULES
  && model.specializations.find((row) => row.id === 'bombardier')?.rules === BOMBARDIER_RULES);
check('General, Infantry Man, and Logistics Officer still say Rules not written',
  ['general', 'infantry_man', 'logistics_officer'].every((id) => (
    model.specializations.find((row) => row.id === id)?.rules === RULES_NOT_WRITTEN
  ))
  && (panel.match(/Rules not written/g) || []).length === 3);
check('panel renders Blitzkrieg headings and never the misspelling',
  panel.includes('Blitzkrieg')
  && panel.includes('Primary Priorities')
  && panel.includes('purchasing tank units')
  && panel.includes('Mobile Artillery')
  && !new RegExp(['blitz', 'kreig'].join(''), 'i').test(panel));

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
  territories, territoryState, units, specialization, difficulty = 'medium', ipc = 50,
  options = {}, techs = [],
}) {
  const gs = new GameState({ risk: { factions: [] } }, territories, []);
  gs.mapId = 'classic';
  gs.players = [
    { id: 'usa', name: 'USA', isAI: true, aiDifficulty: difficulty, aiSpecialization: specialization || 'general', capital: 'Home' },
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
  gs._unitDefs = unitDefs;
  gs.playerTechs = {
    usa: { techTokens: 0, unlockedTechs: techs.slice() },
    ger: { techTokens: 0, unlockedTechs: [] },
    uk: { techTokens: 0, unlockedTechs: [] },
  };
  gs.gameOptions = gameOptions.normalizeGameOptions({
    landBridges: true,
    techAcquisition: 'dice',
    tacticalBombers: false,
    mechanizedInfantry: true,
    navalUnits: true,
    airUnits: true,
    ...options,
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
    if (result?.success) bought.push(type);
    return result;
  };
  await controller(gs)._handlePurchase({ difficulty: gs.players[0].aiDifficulty }, gs.players[0]);
  return bought;
}

async function runCombat(gs) {
  gs.turnPhase = TURN_PHASES.COMBAT_MOVE;
  const moved = [];
  const orig = gs.moveUnits.bind(gs);
  gs.moveUnits = (from, to, units, defs, options) => {
    const result = orig(from, to, units, defs, options);
    moved.push({
      from, to, units, ok: !!(result && result.success !== false), error: result?.error || '',
    });
    return result;
  };
  await controller(gs)._handleCombatMove({ difficulty: gs.players[0].aiDifficulty }, gs.players[0]);
  return moved.filter((row) => row.ok);
}

function landBoard(specialization, extra = {}) {
  const territories = link([['Home', 'Plain']]);
  territories.push({ name: 'Far', isWater: false, connections: [] });
  territories.push({ name: 'Other', isWater: false, connections: [] });
  return board({
    specialization,
    ipc: extra.ipc ?? 60,
    options: extra.options || {},
    techs: extra.techs || [],
    territories,
    territoryState: {
      Home: { owner: 'usa', isCapital: true },
      Plain: { owner: 'usa', isCapital: false },
      Far: { owner: 'ger', isCapital: true },
      Other: { owner: 'uk', isCapital: true },
    },
    units: { Home: [{ type: 'factory', quantity: 1, owner: 'usa' }] },
  });
}

console.log('=== purchase tilt ===');
const mechList = tiltPurchasePriorities(
  [{ unitType: 'infantry', maxCount: 4 }, { unitType: 'armour', maxCount: 2 }],
  'blitzkrieg',
  { mechanized: true },
);
check('tanks lead and mechanized infantry is the main infantry',
  mechList[0].unitType === 'armour'
  && mechList[1].unitType === 'mechanizedInfantry'
  && mechList.some((row) => row.unitType === 'fighter')
  && mechList.some((row) => row.unitType === 'bomber'));
const footList = tiltPurchasePriorities(
  [{ unitType: 'infantry', maxCount: 4 }, { unitType: 'armour', maxCount: 2 }],
  'blitzkrieg',
  { mechanized: false },
);
check('regular infantry is the fallback when mechanized infantry is off',
  footList[0].unitType === 'armour' && footList[1].unitType === 'infantry'
  && !footList.some((row) => row.unitType === 'mechanizedInfantry' && row.maxCount > 1));
const jetList = tiltPurchasePriorities(
  [{ unitType: 'infantry', maxCount: 4 }, { unitType: 'armour', maxCount: 2 }, { unitType: 'fighter', maxCount: 1 }],
  'blitzkrieg',
  { mechanized: true, jets: true },
);
const plainAir = tiltPurchasePriorities(
  [{ unitType: 'infantry', maxCount: 4 }, { unitType: 'armour', maxCount: 2 }, { unitType: 'fighter', maxCount: 1 }],
  'blitzkrieg',
  { mechanized: true, jets: false },
);
check('Jets raises fighter purchases',
  (jetList.find((row) => row.unitType === 'fighter')?.maxCount || 0)
  > (plainAir.find((row) => row.unitType === 'fighter')?.maxCount || 0));
const artyList = tiltPurchasePriorities(
  [{ unitType: 'infantry', maxCount: 4 }, { unitType: 'armour', maxCount: 2 }],
  'blitzkrieg',
  { mechanized: true, mobileArtillery: true },
);
check('Mobile Artillery raises artillery purchases',
  (artyList.find((row) => row.unitType === 'artillery')?.maxCount || 0) >= 4);
const threatened = tiltPurchasePriorities(
  [{ unitType: 'infantry', maxCount: 6 }, { unitType: 'artillery', maxCount: 2 }],
  'blitzkrieg',
  { mechanized: true, threatened: true },
);
check('threatened capital keeps the defense purchase list',
  threatened[0].unitType === 'infantry' && threatened[0].maxCount === 6);

const mechBuys = await runPurchase(landBoard('blitzkrieg', { ipc: 72 }));
const count = (rows, type) => rows.filter((item) => item === type).length;
check('Blitzkrieg buys tanks as the main expensive offensive unit',
  count(mechBuys, 'armour') >= 3 && count(mechBuys, 'armour') >= count(mechBuys, 'fighter'),
  mechBuys.join(','));
check('Blitzkrieg buys mechanized infantry when it is available',
  count(mechBuys, 'mechanizedInfantry') >= 1, mechBuys.join(','));
check('Blitzkrieg buys fighters or bombers secondarily',
  count(mechBuys, 'fighter') + count(mechBuys, 'bomber') >= 1, mechBuys.join(','));
check('Blitzkrieg does not buy naval units from a land capital',
  !mechBuys.some((type) => ['transport', 'submarine', 'destroyer', 'cruiser', 'battleship', 'carrier'].includes(type)),
  mechBuys.join(','));

const noMech = await runPurchase(landBoard('blitzkrieg', {
  ipc: 48,
  options: { mechanizedInfantry: false },
}));
check('Blitzkrieg falls back to regular infantry when mechanized infantry is off',
  count(noMech, 'infantry') >= 1 && count(noMech, 'mechanizedInfantry') === 0,
  noMech.join(','));

const jetBuys = await runPurchase(landBoard('blitzkrieg', { ipc: 80, techs: ['jets'] }));
const baseBuys = await runPurchase(landBoard('blitzkrieg', { ipc: 80 }));
check('Jets makes Blitzkrieg buy at least as many fighters',
  count(jetBuys, 'fighter') >= count(baseBuys, 'fighter') && count(jetBuys, 'fighter') >= 1,
  `jets ${jetBuys.join(',')} base ${baseBuys.join(',')}`);

const artyBuys = await runPurchase(landBoard('blitzkrieg', { ipc: 72, techs: ['mobileArtillery'] }));
check('Mobile Artillery makes Blitzkrieg buy artillery',
  count(artyBuys, 'artillery') >= 1, artyBuys.join(','));

console.log('=== tech order ===');
check('Battle Sphere researches the Blitzkrieg tech ids',
  researchableTechIds(Object.keys(TECHNOLOGIES), { techSet: 'battleSphere' }).includes('mobileArtillery')
  && researchableTechIds(Object.keys(TECHNOLOGIES), { techSet: 'battleSphere' }).includes('jets')
  && researchableTechIds(Object.keys(TECHNOLOGIES), { techSet: 'battleSphere' }).includes('increasedProduction'));
check('Classic and Expanded still research Jets',
  researchableTechIds(Object.keys(TECHNOLOGIES), { techSet: 'classic' }).includes('jets')
  && researchableTechIds(Object.keys(TECHNOLOGIES), { techSet: 'expanded' }).includes('jets'));
check('Blitzkrieg prefers Mobile Artillery, then Jets, then Increased Production',
  preferredTechId('blitzkrieg', ['increasedProduction', 'jets', 'mobileArtillery']) === 'mobileArtillery'
  && preferredTechId('blitzkrieg', ['increasedProduction', 'jets']) === 'jets'
  && preferredTechId('blitzkrieg', ['increasedProduction', 'industrialTech']) === 'increasedProduction'
  && preferredTechId('blitzkrieg', ['jets', 'industrialTech']) === 'jets');

console.log('=== aggressive equal trade and territory capture ===');
check('Blitzkrieg Easy attack ratio accepts an even trade',
  layeredKnobs('easy', 'blitzkrieg').attackRatio === 1
  && layeredKnobs('easy', 'general').attackRatio > 1);

function equalTradeBoard(specialization) {
  const territories = link([['Home', 'Plain'], ['Plain', 'Buffer'], ['Buffer', 'Front']]);
  territories.push({ name: 'Far', isWater: false, connections: [] });
  territories.push({ name: 'Other', isWater: false, connections: [] });
  return board({
    specialization,
    difficulty: 'easy',
    territories,
    territoryState: {
      Home: { owner: 'usa', isCapital: true },
      Plain: { owner: 'usa', isCapital: false },
      Buffer: { owner: 'usa', isCapital: false },
      Front: { owner: 'ger', isCapital: false },
      Far: { owner: 'ger', isCapital: true },
      Other: { owner: 'uk', isCapital: true },
    },
    units: {
      Home: [{ type: 'infantry', quantity: 6, owner: 'usa' }],
      Buffer: [{ type: 'armour', quantity: 5, owner: 'usa' }],
      Front: [{ type: 'armour', quantity: 4, owner: 'ger' }],
    },
  });
}

const generalEqual = await runCombat(equalTradeBoard('general'));
const blitzEqual = await runCombat(equalTradeBoard('blitzkrieg'));
check('General Easy declines an equal tank trade',
  !generalEqual.some((row) => row.to === 'Front'), JSON.stringify(generalEqual));
check('Blitzkrieg Easy attacks an equal tank trade',
  blitzEqual.some((row) => row.to === 'Front'), JSON.stringify(blitzEqual));

function spreadBoard(specialization) {
  const territories = link([['Home', 'Plain'], ['Plain', 'North'], ['Plain', 'South'], ['Plain', 'East']]);
  territories.push({ name: 'Far', isWater: false, connections: [] });
  territories.push({ name: 'Other', isWater: false, connections: [] });
  return board({
    specialization,
    difficulty: 'easy',
    territories,
    territoryState: {
      Home: { owner: 'usa', isCapital: true },
      Plain: { owner: 'usa', isCapital: false },
      North: { owner: 'ger', isCapital: false },
      South: { owner: 'ger', isCapital: false },
      East: { owner: 'ger', isCapital: false },
      Far: { owner: 'ger', isCapital: true },
      Other: { owner: 'uk', isCapital: true },
    },
    units: {
      Home: [{ type: 'infantry', quantity: 2, owner: 'usa' }],
      Plain: [{ type: 'armour', quantity: 6, owner: 'usa' }],
    },
  });
}

const generalSpread = await runCombat(spreadBoard('general'));
const blitzSpread = await runCombat(spreadBoard('blitzkrieg'));
const captured = (rows) => new Set(rows.filter((row) => ['North', 'South', 'East'].includes(row.to)).map((row) => row.to));
check('Blitzkrieg takes more empty territories than Easy General',
  captured(blitzSpread).size > captured(generalSpread).size
  && captured(blitzSpread).size >= 3,
  `blitz ${[...captured(blitzSpread)]} general ${[...captured(generalSpread)]}`);

console.log('=== post-tech pairing ===');
function pairBoard(specialization, techs = []) {
  const territories = link([['Home', 'Plain'], ['Plain', 'Front'], ['Rear', 'Front'], ['Home', 'Rear']]);
  territories.push({ name: 'Far', isWater: false, connections: [] });
  territories.push({ name: 'Other', isWater: false, connections: [] });
  return board({
    specialization,
    difficulty: 'medium',
    techs,
    territories,
    territoryState: {
      Home: { owner: 'usa', isCapital: true },
      Plain: { owner: 'usa', isCapital: false },
      Rear: { owner: 'usa', isCapital: false },
      Front: { owner: 'ger', isCapital: false },
      Far: { owner: 'ger', isCapital: true },
      Other: { owner: 'uk', isCapital: true },
    },
    units: {
      Home: [{ type: 'infantry', quantity: 2, owner: 'usa' }],
      Plain: [
        { type: 'armour', quantity: 3, owner: 'usa' },
        { type: 'mechanizedInfantry', quantity: 2, owner: 'usa' },
      ],
      Rear: [
        { type: 'fighter', quantity: 1, owner: 'usa' },
        { type: 'artillery', quantity: 1, owner: 'usa' },
      ],
      Front: [{ type: 'infantry', quantity: 2, owner: 'ger' }],
    },
  });
}

const paired = await runCombat(pairBoard('blitzkrieg'));
check('Blitzkrieg pairs fighters into a tank and mechanized infantry attack',
  paired.some((row) => row.to === 'Front' && (row.units || []).some((unit) => unit.type === 'fighter')),
  JSON.stringify(paired));

const mobilePair = await runCombat(pairBoard('blitzkrieg', ['mobileArtillery']));
check('Mobile Artillery pairs 2-move artillery into the tank attack',
  mobilePair.some((row) => row.to === 'Front' && (row.units || []).some((unit) => unit.type === 'artillery')),
  JSON.stringify(mobilePair));

const jetsPair = await runCombat(pairBoard('blitzkrieg', ['jets']));
check('Jets still pairs fighters into the tank attack',
  jetsPair.some((row) => row.to === 'Front' && (row.units || []).some((unit) => unit.type === 'fighter')),
  JSON.stringify(jetsPair));

if (failures) {
  console.error(`\n${failures} failed`);
  process.exit(1);
}
console.log('\nall unified.108 Blitzkrieg checks passed');

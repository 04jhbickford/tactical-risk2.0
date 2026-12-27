// V2.81.57-unified.111 — Admiral and Bombardier specialization rules,
// plus Main Menu How to Play / Game Rules text.
// Run: node tools/test-unified-107-ai-specializations-and-menu.mjs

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
  BOMBARDIER_RULES,
  RULES_NOT_WRITTEN,
  inGameAiRulesModel,
} = await import(pathToFileURL(join(root, 'src/ai/inGameAiRules.js')).href);
const { inGameAiPanelHtml } = await import(pathToFileURL(join(root, 'src/ui/inGameAiPanel.js')).href);
const {
  capitalBiasScore,
  preferredTechId,
} = await import(pathToFileURL(join(root, 'src/ai/specialization.js')).href);
const { pickCapitalFromPool } = await import(pathToFileURL(join(root, 'src/ai/capitalSpacing.js')).href);
const { pickAdmiralAssault } = await import(pathToFileURL(join(root, 'src/ai/islandNavy.js')).href);
const { AIController } = await import(pathToFileURL(join(root, 'src/ai/aiController.js')).href);
const { GameState, GAME_PHASES, TURN_PHASES } =
  await import(pathToFileURL(join(root, 'src/state/gameState.js')).href);
const gameOptions = await import(pathToFileURL(join(root, 'src/gameOptions.js')).href);
const { groupIdForTech } = await import(pathToFileURL(join(root, 'src/state/battleSphere.js')).href);

const STAMP = 'V2.81.57-unified.111';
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
const rulesSrc = readFileSync(join(root, 'src/ui/rulesPanel.js'), 'utf8');
const css = readFileSync(join(root, 'style.css'), 'utf8');
const unitDefs = JSON.parse(readFileSync(join(root, 'data/units.json'), 'utf8'));
const classicTerritories = JSON.parse(readFileSync(join(root, 'data/territories.json'), 'utf8'));

AIController.prototype._delay = async function silent() {};
AIController.prototype._getActionDelay = function noDelay() { return 0; };

console.log('=== stamp ===');
check('display stamp is V2.81.57-unified.111', GAME_VERSION === STAMP);
check('schema stays 13', SCHEMA_VERSION === 13);
check('index.html pins .107', [
  'name="tr-game-version" content="V2.81.57-unified.111"',
  "window.__TR_GAME_VERSION = 'V2.81.57-unified.111'",
  "var LOCKED = 'V2.81.57-unified.111'",
  'style.css?v=V2.81.57-unified.111',
  'src/main.js?v=V2.81.57-unified.111',
].every((pin) => html.includes(pin)));
check('no .106 pin remains', !html.includes('unified.106'));

console.log('=== In-Game AI rules text ===');
const model = inGameAiRulesModel();
const panel = inGameAiPanelHtml(model);
const admiral = model.specializations.find((row) => row.id === 'admiral');
const bombardier = model.specializations.find((row) => row.id === 'bombardier');
check('Admiral rules are present and non-empty',
  admiral?.rules && admiral.rules !== RULES_NOT_WRITTEN
  && admiral.rules.includes('Primary Priorities')
  && admiral.rules.includes('prioritize picking a capital adjacent to a sea zone')
  && admiral.rules.includes('prioritize purchasing naval units')
  && admiral.rules.includes('block land bridges')
  && admiral.rules.includes('Always have at least a destroyer with transport')
  && admiral.rules.includes("naval' track of 'Battle sphere'"));
check('Bombardier rules are present and non-empty',
  bombardier?.rules && bombardier.rules !== RULES_NOT_WRITTEN
  && bombardier.rules.includes('Primary Priorities')
  && bombardier.rules.includes('purchasing bomber units')
  && bombardier.rules.includes('strategic bombing raids')
  && bombardier.rules.includes('Never leave bombers lightly defended')
  && bombardier.rules.includes('Heavy Bombers and Long Range Aircraft'));
check('Balanced and Logistics Officer still say Rules not written',
  model.specializations.filter((row) => !['admiral', 'infantry_man', 'blitzkrieg', 'bombardier'].includes(row.id))
    .every((row) => row.rules === RULES_NOT_WRITTEN)
  && (panel.match(/Rules not written/g) || []).length === 2);
check('Blitzkrieg rules are present and non-empty',
  model.specializations.find((row) => row.id === 'blitzkrieg')?.rules.includes('purchasing tank units')
  && model.specializations.find((row) => row.id === 'blitzkrieg')?.rules.includes('Mobile Artillery'));
check('panel keeps Admiral and Bombardier sections readable',
  panel.includes('Primary Priorities')
  && panel.includes('Secondary Priorities')
  && panel.includes('Technology Priorities')
  && panel.includes('Technology priorities')
  && panel.includes(ADMIRAL_RULES.split('\n')[1].replace(/^\d+\.\s+/, ''))
  && panel.includes('in-game-ai-rules'));
check('verbatim Admiral and Bombardier strings are stored',
  ADMIRAL_RULES.includes('Secondary Priorities:')
  && BOMBARDIER_RULES.includes('balanced force'));

console.log('=== Main Menu How to Play and Game Rules ===');
check('How to Play kicker is REFERENCE, not GUEST',
  lobbySrc.includes('lobby-phone-card-kicker">Reference')
  && lobbySrc.includes('menu-card-kicker">Reference')
  && !/how-to-play[\s\S]{0,400}Guest/.test(lobbySrc)
  && !lobbySrc.includes('>Guest<'));
check('How to Play drops no sign-in',
  !/How to Play[\s\S]{0,180}no sign-in/.test(lobbySrc)
  && !lobbySrc.includes('Rules — no sign-in')
  && !lobbySrc.includes('Rules · no sign-in'));
check('Game Rules header drops no sign-in',
  rulesSrc.includes('rules-kicker">How to Play</p>')
  && !/no sign-in/i.test(rulesSrc)
  && !/NO SIGN-IN/.test(rulesSrc));
check('REFERENCE kicker matches In-Game AI color',
  /\.menu-card-content p \{[\s\S]*?color:\s*#94a3b8/.test(css)
  && !/\.lobby-menu-card-rules \.menu-card-kicker/.test(css)
  && /\.lobby-phone-card-kicker \{[\s\S]*?color:\s*#93c5fd/.test(css)
  && lobbySrc.includes('menu-card-kicker">Reference')
  && lobbySrc.includes('data-action="in-game-ai"'));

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
    isWater: name.startsWith('Sea') || name.endsWith('Sea Zone'),
    connections: [...links],
  }));
}

function board({
  territories, territoryState, units, specialization, difficulty = 'medium', ipc = 50,
  options = {},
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
    usa: { ipcs: ipc, hasPlacedCapital: true, capitalTerritory: territoryState.Home ? 'Home' : Object.keys(territoryState)[0] },
    ger: { ipcs: 20, hasPlacedCapital: true, capitalTerritory: 'Far' },
    uk: { ipcs: 20, hasPlacedCapital: true, capitalTerritory: 'Other' },
  };
  gs.units = units;
  gs.unitDefs = unitDefs;
  gs._unitDefs = unitDefs;
  gs.gameOptions = gameOptions.normalizeGameOptions({
    landBridges: true,
    landBridgeBlocking: false,
    techAcquisition: 'dice',
    tacticalBombers: false,
    mechanizedInfantry: false,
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

async function runCombatMove(gs) {
  gs.turnPhase = TURN_PHASES.COMBAT_MOVE;
  const moved = [];
  const orig = gs.moveUnits.bind(gs);
  gs.moveUnits = (from, to, units, defs, options) => {
    const result = orig(from, to, units, defs, options);
    moved.push({ from, to, units, options: options || null, ok: !!(result && result.success !== false), error: result?.error || '' });
    return result;
  };
  const unloaded = [];
  const origUnload = gs.unloadTransport.bind(gs);
  gs.unloadTransport = (sea, index, coast) => {
    const result = origUnload(sea, index, coast);
    unloaded.push({ sea, coast, ok: !!(result && result.success !== false), error: result?.error || '' });
    return result;
  };
  await controller(gs)._handleCombatMove({ difficulty: gs.players[0].aiDifficulty }, gs.players[0]);
  return { moved: moved.filter((row) => row.ok), unloaded, raw: moved };
}

async function runNcm(gs) {
  gs.turnPhase = TURN_PHASES.NON_COMBAT_MOVE;
  await controller(gs)._handleNonCombatMove({ difficulty: gs.players[0].aiDifficulty }, gs.players[0]);
}

console.log('=== Admiral capital, purchase, tech ===');
check('sea-adjacent bias scores coast and skips inland',
  capitalBiasScore('seaAdjacent', { seaNeighborCount: 2, landNeighborCount: 1 }) > 0
  && capitalBiasScore('seaAdjacent', { seaNeighborCount: 0, landNeighborCount: 4 }) === 0);
check('Admiral capital pick prefers the sea-adjacent territory',
  pickCapitalFromPool(['Hub', 'Coast'], 'hard', {
    connectionCount: (name) => (name === 'Hub' ? 6 : 1),
    biasScore: (name) => capitalBiasScore('seaAdjacent', {
      seaNeighborCount: name === 'Coast' ? 2 : 0,
      landNeighborCount: name === 'Hub' ? 4 : 1,
    }),
  }) === 'Coast');

{
  const territories = link([['Hub', 'Plain'], ['Plain', 'Coast'], ['Coast', 'Sea Home'], ['Home', 'Coast']]);
  territories.push({ name: 'Far', isWater: false, connections: [] });
  territories.push({ name: 'Other', isWater: false, connections: [] });
  const gs = board({
    specialization: 'admiral',
    difficulty: 'hard',
    territories,
    territoryState: {
      Hub: { owner: 'usa', isCapital: false },
      Plain: { owner: 'usa', isCapital: false },
      Coast: { owner: 'usa', isCapital: false },
      Home: { owner: 'usa', isCapital: false },
      'Sea Home': { owner: null, isCapital: false },
      Far: { owner: 'ger', isCapital: true },
      Other: { owner: 'uk', isCapital: true },
    },
    units: {},
  });
  gs.phase = GAME_PHASES.CAPITAL || gs.phase;
  gs.playerState.usa.hasPlacedCapital = false;
  gs.playerState.usa.capitalTerritory = null;
  await controller(gs)._handleCapitalPlacement({ difficulty: 'hard' }, gs.players[0]);
  const placed = gs.playerState.usa.capitalTerritory;
  const seaN = (gs.territoryByName[placed]?.connections || [])
    .filter((name) => gs.territoryByName[name]?.isWater).length;
  check('Admiral places a capital adjacent to a sea zone', seaN > 0, placed);
}

function coastBoard(specialization, ipc = 50) {
  const territories = link([['Home', 'Sea Home'], ['Sea Home', 'Far'], ['Plain', 'Coast']]);
  territories.push({ name: 'Other', isWater: false, connections: [] });
  return board({
    specialization,
    ipc,
    territories,
    territoryState: {
      Home: { owner: 'usa', isCapital: true },
      'Sea Home': { owner: null, isCapital: false },
      Far: { owner: 'ger', isCapital: false },
      Plain: { owner: 'usa', isCapital: false },
      Coast: { owner: 'ger', isCapital: false },
      Other: { owner: 'uk', isCapital: true },
    },
    units: { Home: [{ type: 'factory', quantity: 1, owner: 'usa' }] },
  });
}

const admiralBuys = await runPurchase(coastBoard('admiral', 60));
check('Admiral prioritizes naval purchases',
  admiralBuys.includes('transport') && admiralBuys.includes('destroyer'),
  admiralBuys.join(','));
check('Admiral still buys land defense with the navy',
  admiralBuys.includes('infantry'), admiralBuys.join(','));
check('Admiral naval Battle Sphere tech is preferred',
  preferredTechId('admiral', ['jets', 'superSubs', 'industrialTech']) === 'superSubs'
  && groupIdForTech('superSubs') === 'naval'
  && groupIdForTech('expandedCarriers') === 'naval');

console.log('=== Admiral combat and escort ===');
{
  const territories = classicTerritories.filter((row) => [
    'Home', 'Brazil', 'French West Africa', 'South Brazil Sea Zone', 'West Africa Sea Zone',
    'Sea Home', 'Far', 'Other',
  ].includes(row.name) || row.name === 'Home');
  const names = new Set(classicTerritories.map((row) => row.name));
  const subset = classicTerritories.filter((row) => [
    'Brazil', 'French West Africa', 'South Brazil Sea Zone', 'West Africa Sea Zone',
  ].includes(row.name)).map((row) => ({
    ...row,
    connections: (row.connections || []).filter((name) => [
      'Brazil', 'French West Africa', 'South Brazil Sea Zone', 'West Africa Sea Zone', 'Sea Home',
    ].includes(name) || name === 'Sea Home'),
  }));
  subset.push({ name: 'Home', isWater: false, connections: ['Sea Home'] });
  subset.push({ name: 'Sea Home', isWater: true, connections: ['Home', 'South Brazil Sea Zone'] });
  subset.push({ name: 'Far', isWater: false, connections: [] });
  subset.push({ name: 'Other', isWater: false, connections: [] });
  const south = subset.find((row) => row.name === 'South Brazil Sea Zone');
  if (south && !south.connections.includes('Sea Home')) south.connections = [...south.connections, 'Sea Home'];
  const gs = board({
    specialization: 'admiral',
    territories: subset,
    options: { landBridgeBlocking: true },
    territoryState: {
      Home: { owner: 'usa', isCapital: true },
      'Sea Home': { owner: null },
      'South Brazil Sea Zone': { owner: null },
      'West Africa Sea Zone': { owner: null },
      Brazil: { owner: 'ger' },
      'French West Africa': { owner: 'ger' },
      Far: { owner: 'ger', isCapital: true },
      Other: { owner: 'uk', isCapital: true },
    },
    units: {
      Home: [{ type: 'factory', quantity: 1, owner: 'usa' }, { type: 'infantry', quantity: 2, owner: 'usa' }],
      'Sea Home': [{ type: 'destroyer', quantity: 1, owner: 'usa' }],
    },
  });
  const { moved } = await runCombatMove(gs);
  const blocked = (gs.units['South Brazil Sea Zone'] || []).some((unit) => unit.owner === 'usa' && unit.type === 'destroyer')
    || (gs.units['West Africa Sea Zone'] || []).some((unit) => unit.owner === 'usa' && unit.type === 'destroyer');
  check('Admiral moves a warship onto a land-bridge sea zone', blocked, JSON.stringify(moved));
}

{
  const territories = link([
    ['Home', 'Sea Home'],
    ['Sea Home', 'Sea Fight'],
    ['Sea Fight', 'Far'],
  ]);
  territories.push({ name: 'Other', isWater: false, connections: [] });
  const gs = board({
    specialization: 'admiral',
    territories,
    territoryState: {
      Home: { owner: 'usa', isCapital: true },
      'Sea Home': { owner: null },
      'Sea Fight': { owner: null },
      Far: { owner: 'ger', isCapital: true },
      Other: { owner: 'uk', isCapital: true },
    },
    units: {
      Home: [
        { type: 'factory', quantity: 1, owner: 'usa' },
        { type: 'fighter', quantity: 1, owner: 'usa' },
        { type: 'infantry', quantity: 2, owner: 'usa' },
      ],
      'Sea Home': [
        { type: 'destroyer', quantity: 1, owner: 'usa' },
        { type: 'battleship', quantity: 1, owner: 'usa' },
      ],
      'Sea Fight': [{ type: 'cruiser', quantity: 1, owner: 'ger' }],
    },
  });
  const { moved } = await runCombatMove(gs);
  const fight = gs.units['Sea Fight'] || [];
  const cheap = fight.some((unit) => unit.owner === 'usa' && (unit.type === 'destroyer' || unit.type === 'submarine'));
  const air = fight.some((unit) => unit.owner === 'usa' && (unit.type === 'fighter' || unit.type === 'bomber'));
  check('Admiral pairs air with cheap naval units against an enemy fleet',
    cheap && air, JSON.stringify({ moved, fight }));
}

{
  const territories = link([
    ['Home', 'Sea Home'],
    ['Sea Home', 'Sea Far'],
    ['Sea Far', 'Coast'],
  ]);
  territories.push({ name: 'Far', isWater: false, connections: [] });
  territories.push({ name: 'Other', isWater: false, connections: [] });
  const gs = board({
    specialization: 'admiral',
    territories,
    territoryState: {
      Home: { owner: 'usa', isCapital: true },
      'Sea Home': { owner: null },
      'Sea Far': { owner: null },
      Coast: { owner: 'ger' },
      Far: { owner: 'ger', isCapital: true },
      Other: { owner: 'uk', isCapital: true },
    },
    units: {
      Home: [{ type: 'factory', quantity: 1, owner: 'usa' }, { type: 'infantry', quantity: 2, owner: 'usa' }],
      'Sea Home': [{ type: 'transport', quantity: 1, owner: 'usa', cargo: [] }],
      'Sea Far': [{ type: 'destroyer', quantity: 1, owner: 'usa' }],
    },
  });
  await runNcm(gs);
  const escorted = (gs.units['Sea Home'] || []).some((unit) => unit.owner === 'usa' && unit.type === 'destroyer');
  check('Admiral sends a destroyer to escort an unescorted transport', escorted,
    JSON.stringify(gs.units));
}

{
  const assault = pickAdmiralAssault({
    territoryByName: {
      'Sea Home': { isWater: true, connections: ['Coast'] },
      Coast: { isWater: false, connections: ['Sea Home'] },
    },
    units: {
      'Sea Home': [
        { type: 'transport', owner: 'usa', quantity: 1, cargo: [{ type: 'infantry', quantity: 1 }] },
        { type: 'cruiser', owner: 'usa', quantity: 1 },
      ],
      Coast: [{ type: 'infantry', owner: 'ger', quantity: 1 }],
    },
    playerId: 'usa',
    enemyLand: (name) => name === 'Coast',
    unitDefs,
  });
  check('Admiral amphibious assault takes a lightly defended coast with a cruiser',
    assault?.coast === 'Coast', JSON.stringify(assault));

  const suicide = pickAdmiralAssault({
    territoryByName: {
      'Sea Home': { isWater: true, connections: ['Coast', 'Sea Threat'] },
      Coast: { isWater: false, connections: ['Sea Home'] },
      'Sea Threat': { isWater: true, connections: ['Sea Home'] },
    },
    units: {
      'Sea Home': [
        { type: 'transport', owner: 'usa', quantity: 1, cargo: [{ type: 'infantry', quantity: 1 }] },
        { type: 'cruiser', owner: 'usa', quantity: 1 },
      ],
      Coast: [{ type: 'infantry', owner: 'ger', quantity: 1 }],
      'Sea Threat': [{ type: 'battleship', owner: 'ger', quantity: 2 }],
    },
    playerId: 'usa',
    enemyLand: (name) => name === 'Coast',
    unitDefs,
  });
  check('Admiral skips an amphibious assault when a counter-attack would wipe the fleet',
    suicide == null, JSON.stringify(suicide));
}

{
  const territories = link([
    ['Home', 'Sea Home'],
    ['Sea Home', 'Coast'],
  ]);
  territories.push({ name: 'Far', isWater: false, connections: [] });
  territories.push({ name: 'Other', isWater: false, connections: [] });
  const gs = board({
    specialization: 'admiral',
    territories,
    territoryState: {
      Home: { owner: 'usa', isCapital: true },
      'Sea Home': { owner: null },
      Coast: { owner: 'ger' },
      Far: { owner: 'ger', isCapital: true },
      Other: { owner: 'uk', isCapital: true },
    },
    units: {
      Home: [{ type: 'factory', quantity: 1, owner: 'usa' }],
      'Sea Home': [
        { type: 'transport', owner: 'usa', quantity: 1, cargo: [{ type: 'infantry', quantity: 1, owner: 'usa' }] },
        { type: 'cruiser', owner: 'usa', quantity: 1 },
        { type: 'destroyer', owner: 'usa', quantity: 1 },
      ],
      Coast: [{ type: 'infantry', owner: 'ger', quantity: 1 }],
    },
  });
  const { unloaded } = await runCombatMove(gs);
  check('Admiral combat move launches the cruiser-backed amphibious assault',
    unloaded.some((row) => row.ok && row.coast === 'Coast')
    || (gs.units.Coast || []).some((unit) => unit.owner === 'usa'),
    JSON.stringify({ unloaded, coast: gs.units.Coast }));
}

console.log('=== Bombardier purchase, raids, guard, tech ===');
{
  const territories = link([['Home', 'Plain']]);
  territories.push({ name: 'Far', isWater: false, connections: [] });
  territories.push({ name: 'Other', isWater: false, connections: [] });
  const gs = board({
    specialization: 'bombardier',
    ipc: 48,
    territories,
    territoryState: {
      Home: { owner: 'usa', isCapital: true },
      Plain: { owner: 'usa', isCapital: false },
      Far: { owner: 'ger', isCapital: true },
      Other: { owner: 'uk', isCapital: true },
    },
    units: { Home: [{ type: 'factory', quantity: 1, owner: 'usa' }] },
  });
  const bought = await runPurchase(gs);
  const bombers = bought.filter((type) => type === 'bomber').length;
  const infantry = bought.filter((type) => type === 'infantry').length;
  check('Bombardier buys bombers as the expensive offensive unit', bombers >= 1, bought.join(','));
  check('Bombardier keeps an infantry floor and never buys only bombers',
    infantry >= 1 && !(bombers > 0 && infantry === 0 && bought.every((type) => type === 'bomber')),
    bought.join(','));
}

{
  const territories = link([['Home', 'Plant']]);
  territories.push({ name: 'Other', isWater: false, connections: [] });
  const gs = board({
    specialization: 'bombardier',
    territories,
    territoryState: {
      Home: { owner: 'usa', isCapital: true },
      Plant: { owner: 'ger', isCapital: false },
      Other: { owner: 'uk', isCapital: true },
    },
    units: {
      Home: [
        { type: 'bomber', quantity: 1, owner: 'usa' },
        { type: 'infantry', quantity: 4, owner: 'usa' },
      ],
      Plant: [
        { type: 'factory', quantity: 1, owner: 'ger' },
        { type: 'infantry', quantity: 1, owner: 'ger' },
      ],
    },
  });
  const { moved } = await runCombatMove(gs);
  check('Bombardier raids an in-range enemy factory',
    moved.some((row) => row.options?.raid === true), JSON.stringify(moved));
}

{
  const territories = link([
    ['Home', 'Near'],
    ['Near', 'Step'],
    ['Step', 'Plant'],
    ['Home', 'FarSide'],
  ]);
  territories.push({ name: 'Other', isWater: false, connections: [] });
  const gs = board({
    specialization: 'bombardier',
    territories,
    territoryState: {
      Home: { owner: 'usa', isCapital: true },
      Near: { owner: 'ger' },
      Step: { owner: 'ger' },
      FarSide: { owner: 'ger' },
      Plant: { owner: 'ger' },
      Other: { owner: 'uk', isCapital: true },
    },
    units: {
      Home: [
        { type: 'factory', quantity: 1, owner: 'usa' },
        { type: 'infantry', quantity: 8, owner: 'usa' },
        { type: 'bomber', quantity: 1, owner: 'usa' },
      ],
      Near: [{ type: 'infantry', quantity: 1, owner: 'ger' }],
      FarSide: [{ type: 'infantry', quantity: 1, owner: 'ger' }],
      Step: [{ type: 'infantry', quantity: 1, owner: 'ger' }],
      Plant: [{ type: 'factory', quantity: 1, owner: 'ger' }, { type: 'infantry', quantity: 1, owner: 'ger' }],
    },
  });
  const { moved } = await runCombatMove(gs);
  check('Bombardier prefers a capture that puts bombers in factory range',
    moved.some((row) => row.to === 'Near' || row.to === 'Step'),
    JSON.stringify(moved));
}

{
  const territories = link([['Home', 'Nest'], ['Nest', 'Camp']]);
  territories.push({ name: 'Far', isWater: false, connections: [] });
  territories.push({ name: 'Other', isWater: false, connections: [] });
  const gs = board({
    specialization: 'bombardier',
    territories,
    territoryState: {
      Home: { owner: 'usa', isCapital: true },
      Nest: { owner: 'usa' },
      Camp: { owner: 'usa' },
      Far: { owner: 'ger', isCapital: true },
      Other: { owner: 'uk', isCapital: true },
    },
    units: {
      Home: [{ type: 'factory', quantity: 1, owner: 'usa' }, { type: 'infantry', quantity: 2, owner: 'usa' }],
      Nest: [{ type: 'bomber', quantity: 1, owner: 'usa' }],
      Camp: [{ type: 'infantry', quantity: 3, owner: 'usa' }],
    },
  });
  await runNcm(gs);
  const guarded = (gs.units.Nest || []).some((unit) => unit.owner === 'usa' && unit.type === 'infantry')
    || ((gs.units.Camp || []).some((unit) => unit.owner === 'usa' && unit.type === 'bomber')
      && (gs.units.Camp || []).some((unit) => unit.owner === 'usa' && unit.type === 'infantry'))
    || ((gs.units.Home || []).some((unit) => unit.owner === 'usa' && unit.type === 'bomber')
      && (gs.units.Home || []).some((unit) => unit.owner === 'usa' && unit.type === 'infantry'));
  check('Bombardier does not leave a bomber without infantry', guarded, JSON.stringify(gs.units));
}

{
  const territories = link([
    ['Home', 'Sea Home'],
    ['Sea Home', 'Sea Fight'],
    ['Sea Fight', 'Far'],
  ]);
  territories.push({ name: 'Other', isWater: false, connections: [] });
  const gs = board({
    specialization: 'bombardier',
    territories,
    territoryState: {
      Home: { owner: 'usa', isCapital: true },
      'Sea Home': { owner: null },
      'Sea Fight': { owner: null },
      Far: { owner: 'ger', isCapital: true },
      Other: { owner: 'uk', isCapital: true },
    },
    units: {
      Home: [
        { type: 'factory', quantity: 1, owner: 'usa' },
        { type: 'bomber', quantity: 1, owner: 'usa' },
        { type: 'infantry', quantity: 3, owner: 'usa' },
      ],
      'Sea Home': [{ type: 'destroyer', quantity: 1, owner: 'usa' }],
      'Sea Fight': [{ type: 'cruiser', quantity: 1, owner: 'ger' }],
    },
  });
  const { moved } = await runCombatMove(gs);
  const fight = gs.units['Sea Fight'] || [];
  check('Bombardier pairs bombers with cheap naval units against an enemy fleet',
    fight.some((unit) => unit.owner === 'usa' && unit.type === 'destroyer')
    && fight.some((unit) => unit.owner === 'usa' && unit.type === 'bomber'),
    JSON.stringify({ moved, fight }));
}

check('Bombardier tech priority is Heavy Bombers then Long Range Aircraft',
  preferredTechId('bombardier', ['jets', 'heavyBombers', 'industrialTech']) === 'heavyBombers'
  && preferredTechId('bombardier', ['jets', 'longRangeAircraft']) === 'longRangeAircraft');

if (failures) {
  console.error(`\n${failures} failed`);
  process.exit(1);
}
console.log('\nall unified.108 Admiral, Bombardier, and menu checks passed');

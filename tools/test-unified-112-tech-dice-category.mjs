// V2.81.57-unified.118 — Develop Tech rolls only the selected category's dice.
// Run: node tools/test-unified-112-tech-dice-category.mjs

import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const STAMP = 'V2.81.57-unified.118';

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

const overlays = new Map();
globalThis.document ??= {
  documentElement: makeEl(),
  body: makeEl(),
  createElement: makeEl,
  getElementById(id) { return overlays.get(id) || null; },
};
const originalCreate = globalThis.document.createElement.bind(globalThis.document);
globalThis.document.createElement = (tag) => {
  const el = originalCreate(tag);
  el.querySelectorAll = (sel) => {
    if (sel === '.die') {
      const matches = String(el.innerHTML || '').match(/class="die/g);
      return matches ? matches.map(() => makeEl()) : [];
    }
    return [];
  };
  el.querySelector = () => null;
  return el;
};
const originalGet = globalThis.document.getElementById.bind(globalThis.document);
globalThis.document.getElementById = (id) => overlays.get(id) || originalGet(id) || null;
const originalAppend = globalThis.document.body.appendChild.bind(globalThis.document.body);
globalThis.document.body.appendChild = (child) => {
  if (child?.id) overlays.set(child.id, child);
  return originalAppend(child);
};

const { GAME_VERSION, SCHEMA_VERSION } = await import(pathToFileURL(join(root, 'src/version.js')).href);
const {
  GameState,
  GAME_PHASES,
  TURN_PHASES,
} = await import(pathToFileURL(join(root, 'src/state/gameState.js')).href);
const { TechUI } = await import(pathToFileURL(join(root, 'src/ui/techUI.js')).href);
const { PlayerPanel } = await import(pathToFileURL(join(root, 'src/ui/playerPanel.js')).href);

let failures = 0;
const check = (label, cond, extra) => {
  if (!cond) {
    failures += 1;
    console.error('FAIL:', label, extra === undefined ? '' : extra);
  } else console.log('ok  :', label);
};

const TERRITORIES = [
  { name: 'Home', isWater: false, connections: ['Near'] },
  { name: 'Other', isWater: false, connections: ['Near'] },
  { name: 'Enemy', isWater: false, connections: ['Near'] },
  { name: 'Near', isWater: true, connections: ['Home', 'Other', 'Enemy'] },
];

function quiet(gs) {
  gs._notify = () => {};
  gs.autoSave = () => {};
}

function boardGame(options = {}) {
  const gs = new GameState({ risk: { factions: [] } }, TERRITORIES.map((row) => ({ ...row, connections: row.connections.slice() })), []);
  quiet(gs);
  gs.players = [
    { id: 'Germans', name: 'Robert', isAI: false },
    { id: 'British', name: 'British Easy AI', isAI: true },
  ];
  gs.currentPlayerIndex = 0;
  gs.round = 5;
  gs.playerState = {
    Germans: { ipcs: 80, capitalTerritory: 'Home', hasPlacedCapital: true },
    British: { ipcs: 40, capitalTerritory: 'Enemy', hasPlacedCapital: true },
  };
  gs.playerTechs = {
    Germans: { techTokens: 0, unlockedTechs: [] },
    British: { techTokens: 0, unlockedTechs: [] },
  };
  gs.territoryState = {
    Home: { owner: 'Germans', isCapital: true },
    Other: { owner: 'Germans' },
    Enemy: { owner: 'British', isCapital: true },
  };
  gs.units = {
    Home: [{ type: 'infantry', quantity: 2, owner: 'Germans' }],
    Other: [{ type: 'infantry', quantity: 1, owner: 'Germans' }],
    Enemy: [{ type: 'infantry', quantity: 2, owner: 'British' }],
  };
  gs.gameOptions = {
    techSet: 'battleSphere',
    chooseTechnology: false,
    techAcquisition: 'dice',
    multipleTech: false,
    startWithRandomTech: false,
    ...options,
  };
  gs.phase = GAME_PHASES.PLAYING;
  gs.turnPhase = TURN_PHASES.DEVELOP_TECH;
  gs.turnEvents = [];
  gs.techRolledRound = {};
  gs._techRolledRound = {};
  gs.techRolledGroups = {};
  return gs;
}

function panelFor(gs) {
  const pp = Object.create(PlayerPanel.prototype);
  pp.gameState = gs;
  pp.techDiceCount = 0;
  pp.techGroupId = null;
  pp.techBuyGroupId = null;
  return pp;
}

function scriptRolls(gs, faces) {
  let i = 0;
  gs._rollDie = () => faces[i++] ?? 1;
}

function buyAirAndEconomy(gs) {
  check('buying four Economy dice succeeds', gs.purchaseTechDice('Germans', 4, { groupId: 'economy' }) === true);
  check('buying one Air die succeeds', gs.purchaseTechDice('Germans', 1, { groupId: 'air' }) === true);
}

console.log('=== stamp ===');
{
  const html = readFileSync(join(root, 'index.html'), 'utf8');
  check('display stamp is V2.81.57-unified.118', GAME_VERSION === STAMP);
  check('schema stays 13', SCHEMA_VERSION === 13);
  check('index.html pins .112', [
    `name="tr-game-version" content="${STAMP}"`,
    `window.__TR_GAME_VERSION = '${STAMP}'`,
    `var LOCKED = '${STAMP}'`,
    `style.css?v=${STAMP}`,
    `src/main.js?v=${STAMP}`,
  ].every((pin) => html.includes(pin)));
}

console.log('=== Economy 4 + Air 1 rolls only Air ===');
{
  const gs = boardGame();
  check('techDiceForRoll is the category roll count', typeof gs.techDiceForRoll === 'function');
  buyAirAndEconomy(gs);
  check('Air holds 1 and Economy holds 4',
    gs.techTokensFor('Germans', 'air') === 1
    && gs.techTokensFor('Germans', 'economy') === 4
    && gs.techTokensFor('Germans') === 5,
    gs.playerTechs.Germans);
  check('a category roll count is the selected group, not the seat total',
    typeof gs.techDiceForRoll === 'function'
    && gs.techDiceForRoll('Germans', 'air') === 1
    && gs.techDiceForRoll('Germans', 'economy') === 4
    && gs.techDiceForRoll('Germans') === 0,
    {
      air: gs.techDiceForRoll?.('Germans', 'air'),
      economy: gs.techDiceForRoll?.('Germans', 'economy'),
      total: gs.techDiceForRoll?.('Germans'),
    });

  const html = panelFor(gs)._renderInlineTech(gs.players[0]);
  check('the panel shows Air 1 and Economy 4',
    /Air 1/.test(html) && /Economy 4/.test(html),
    html.match(/pp-tech-groups[\s\S]*?<\/div>/)?.[0]);

  scriptRolls(gs, [2]);
  const air = gs.rollTechDice('Germans', { groupId: 'air' });
  check('rolling Air rolls exactly 1 die',
    (air.rolls || []).length === 1,
    air);
  check('Economy still holds 4 unrolled dice',
    gs.techTokensFor('Germans', 'economy') === 4
    && gs.techTokensFor('Germans', 'air') === 0
    && gs.hasRolledTechGroupThisTurn('Germans', 'air') === true
    && gs.hasRolledTechGroupThisTurn('Germans', 'economy') === false
    && gs.mustRollTechDice('Germans') === true,
    gs.playerTechs.Germans);

  scriptRolls(gs, [1, 3, 4, 5]);
  const econ = gs.rollTechDice('Germans', { groupId: 'economy' });
  check('rolling Economy then rolls exactly 4 dice',
    (econ.rolls || []).length === 4
    && gs.techTokensFor('Germans', 'economy') === 0
    && gs.mustRollTechDice('Germans') === false,
    { econ, tokens: gs.playerTechs.Germans });
}

console.log('=== carried Economy dice stay on Economy ===');
{
  const gs = boardGame({ techAcquisition: 'keep' });
  check('four Economy dice can be bought', gs.purchaseTechDice('Germans', 4, { groupId: 'economy' }) === true);
  scriptRolls(gs, [1, 1, 1, 1]);
  gs.rollTechDice('Germans', { groupId: 'economy' });
  check('a miss keeps the four Economy dice',
    gs.techTokensFor('Germans', 'economy') === 4
    && gs.techTokensFor('Germans', 'air') === 0,
    gs.playerTechs.Germans);

  gs.nextTurn();
  gs.turnPhase = TURN_PHASES.DEVELOP_TECH;
  gs.nextTurn();
  gs.turnPhase = TURN_PHASES.DEVELOP_TECH;
  check('the next German Develop Tech still holds Economy 4',
    gs.currentPlayer?.id === 'Germans'
    && gs.techTokensFor('Germans', 'economy') === 4,
    { player: gs.currentPlayer?.id, tokens: gs.playerTechs.Germans, round: gs.round });

  check('one Air die can be bought beside the carried Economy dice',
    gs.purchaseTechDice('Germans', 1, { groupId: 'air' }) === true
    && gs.techTokensFor('Germans', 'air') === 1
    && gs.techTokensFor('Germans', 'economy') === 4,
    gs.playerTechs.Germans);

  scriptRolls(gs, [2]);
  const air = gs.rollTechDice('Germans', { groupId: 'air' });
  check('rolling Air with carried Economy dice still rolls exactly 1 die',
    (air.rolls || []).length === 1
    && gs.techTokensFor('Germans', 'economy') === 4
    && gs.techDiceForRoll('Germans', 'economy') === 4,
    { air, tokens: gs.playerTechs.Germans });
}

console.log('=== roll all, save/resume, and UI roll ===');
{
  const gs = boardGame();
  buyAirAndEconomy(gs);
  scriptRolls(gs, [1, 1, 1, 1, 1]);
  const all = gs.rollAllTechDice('Germans');
  check('Roll All Dice still rolls all 5',
    (all.rolls || []).length === 5
    && gs.mustRollTechDice('Germans') === false,
    all);

  const savedGame = boardGame({ techAcquisition: 'keep' });
  buyAirAndEconomy(savedGame);
  const saved = savedGame.toJSON();
  const loaded = boardGame({ techAcquisition: 'keep' });
  loaded.loadFromJSON(saved);
  loaded.turnPhase = TURN_PHASES.DEVELOP_TECH;
  scriptRolls(loaded, [3]);
  const air = loaded.rollTechDice('Germans', { groupId: 'air' });
  check('save and resume mid-phase still rolls only the Air die',
    (air.rolls || []).length === 1
    && loaded.techTokensFor('Germans', 'economy') === 4,
    { air, tokens: loaded.playerTechs.Germans });

  const uiGame = boardGame();
  buyAirAndEconomy(uiGame);
  scriptRolls(uiGame, [4]);
  const techUi = new TechUI();
  techUi.gameState = uiGame;
  techUi.onComplete = null;
  const realTimeout = globalThis.setTimeout;
  globalThis.setTimeout = (fn) => realTimeout(fn, 0);
  await techUi.performInlineRoll(0, { groupId: 'air' });
  globalThis.setTimeout = realTimeout;
  const overlay = document.getElementById('techDiceOverlay');
  const overlayDice = overlay?.querySelectorAll?.('.die')?.length || 0;
  check('the category roll overlay shows one Air die, not the seat total',
    overlayDice === 1
    && uiGame.techTokensFor('Germans', 'air') === 0
    && uiGame.techTokensFor('Germans', 'economy') === 4,
    { overlayDice, tokens: uiGame.playerTechs.Germans, html: overlay?.innerHTML?.slice(0, 240) });

  const missing = boardGame();
  buyAirAndEconomy(missing);
  scriptRolls(missing, [1, 1, 1, 1, 1]);
  const refused = missing.rollTechDice('Germans');
  check('a Battle Sphere roll with no category does not spend the seat total',
    (refused.rolls || []).length === 0
    && missing.techTokensFor('Germans', 'air') === 1
    && missing.techTokensFor('Germans', 'economy') === 4,
    refused);
}

if (failures) {
  console.error(`\n${failures} FAILURES`);
  process.exit(1);
}
console.log('\nAll unified.112 tech dice category checks passed');

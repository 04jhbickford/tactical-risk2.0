// V2.81.57-unified.106 — keep unused tech 6s, per-category dice UI, Roll All Dice.
// Run: node tools/test-unified-103-tech-dice.mjs

import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const STAMP = 'V2.81.57-unified.106';

if (typeof globalThis.localStorage === 'undefined') {
  const mem = new Map();
  globalThis.localStorage = {
    getItem(key) { return mem.has(key) ? mem.get(key) : null; },
    setItem(key, value) { mem.set(key, String(value)); },
    removeItem(key) { mem.delete(key); },
  };
}

const mk = () => ({
  style: {},
  classList: { add() {}, remove() {}, contains() { return false; }, toggle() {} },
  appendChild(c) { return c; },
  querySelector() { return null; },
  querySelectorAll() { return []; },
  addEventListener() {},
  setAttribute() {},
  removeAttribute() {},
});
globalThis.document ??= {
  documentElement: mk(),
  body: mk(),
  createElement: mk,
  getElementById() { return null; },
};

const { GAME_VERSION, SCHEMA_VERSION } = await import(pathToFileURL(join(root, 'src/version.js')).href);
const {
  GameState,
  GAME_PHASES,
  TURN_PHASES,
} = await import(pathToFileURL(join(root, 'src/state/gameState.js')).href);
const { PlayerPanel } = await import(pathToFileURL(join(root, 'src/ui/playerPanel.js')).href);
const { phaseAdvanceClickBlocked } = await import(pathToFileURL(join(root, 'src/state/combatPhaseGate.js')).href);
const { TechUI } = await import(pathToFileURL(join(root, 'src/ui/techUI.js')).href);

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
    Germans: { ipcs: 30, capitalTerritory: 'Home', hasPlacedCapital: true },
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
    techSet: 'classic',
    chooseTechnology: false,
    techAcquisition: 'keep',
    multipleTech: false,
    startWithRandomTech: false,
    ...options,
  };
  gs.phase = GAME_PHASES.PLAYING;
  gs.turnPhase = TURN_PHASES.DEVELOP_TECH;
  gs.turnEvents = [];
  gs.techRolledRound = {};
  gs._techRolledRound = {};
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

console.log('=== stamp ===');
{
  const html = readFileSync(join(root, 'index.html'), 'utf8');
  check('display stamp is V2.81.57-unified.106', GAME_VERSION === STAMP);
  check('schema stays 12', SCHEMA_VERSION === 12);
  check('index.html pins .103', [
    `name="tr-game-version" content="${STAMP}"`,
    `window.__TR_GAME_VERSION = '${STAMP}'`,
    `var LOCKED = '${STAMP}'`,
    `style.css?v=${STAMP}`,
    `src/main.js?v=${STAMP}`,
  ].every((pin) => html.includes(pin)));
  check('no .102 pin remains', !html.includes('unified.102')
    && !readFileSync(join(root, 'src/version.js'), 'utf8').includes('unified.102'));
}

console.log('=== keep unused 6s ===');
{
  const allSix = boardGame({ techAcquisition: 'keep', multipleTech: false });
  allSix.playerTechs.Germans.techTokens = 3;
  scriptRolls(allSix, [6, 6, 6]);
  const hit = allSix.rollTechDice('Germans');
  check('3 dice all 6s grant 1 tech and keep 2 unused dice',
    hit.picks === 1
    && (allSix.playerTechs.Germans.unlockedTechs || []).length === 1
    && allSix.playerTechs.Germans.techTokens === 2,
    { hit, tokens: allSix.playerTechs.Germans.techTokens, techs: allSix.playerTechs.Germans.unlockedTechs });

  allSix.round = 6;
  allSix.techRolledRound = {};
  allSix._techRolledRound = {};
  allSix.turnPhase = TURN_PHASES.DEVELOP_TECH;
  scriptRolls(allSix, [1, 1]);
  const next = allSix.rollTechDice('Germans');
  check('the 2 kept dice can be rolled next round',
    (next.rolls || []).length === 2 && allSix.playerTechs.Germans.techTokens === 2,
    next);

  const mixed = boardGame({ techAcquisition: 'keep', multipleTech: false });
  mixed.playerTechs.Germans.techTokens = 3;
  scriptRolls(mixed, [6, 6, 1]);
  const two = mixed.rollTechDice('Germans');
  check('2 sixes and 1 miss grant 1 tech and keep 2 dice',
    two.picks === 1
    && (mixed.playerTechs.Germans.unlockedTechs || []).length === 1
    && mixed.playerTechs.Germans.techTokens === 2,
    { two, tokens: mixed.playerTechs.Germans.techTokens });

  const multi = boardGame({ techAcquisition: 'keep', multipleTech: true });
  multi.playerTechs.Germans.techTokens = 3;
  scriptRolls(multi, [6, 6, 1]);
  const many = multi.rollTechDice('Germans');
  check('multiple successes still awards every 6 and keeps the miss',
    many.picks === 2
    && (multi.playerTechs.Germans.unlockedTechs || []).length === 2
    && multi.playerTechs.Germans.techTokens === 1,
    { many, tokens: multi.playerTechs.Germans.techTokens });

  const spent = boardGame({ techAcquisition: 'dice', multipleTech: false });
  spent.playerTechs.Germans.techTokens = 3;
  scriptRolls(spent, [6, 6, 6]);
  spent.rollTechDice('Germans');
  check('keep dice tokens off carries nothing over',
    spent.playerTechs.Germans.techTokens === 0,
    spent.playerTechs.Germans);

  const sphere = boardGame({ techSet: 'battleSphere', techAcquisition: 'keep', multipleTech: false });
  sphere.playerTechs.Germans = {
    techTokens: 3,
    unlockedTechs: [],
    techTokensByGroup: { air: 0, naval: 0, land: 0, economy: 3 },
  };
  scriptRolls(sphere, [6, 6, 6]);
  const econ = sphere.rollTechDice('Germans', { groupId: 'economy' });
  check('Battle Sphere keep unused 6s stay on Economy',
    econ.picks === 1
    && sphere.techTokensFor('Germans', 'economy') === 2
    && sphere.techTokensFor('Germans', 'air') === 0,
    sphere.playerTechs.Germans);
}

console.log('=== per-category tech dice UI ===');
{
  const gs = boardGame({ techSet: 'battleSphere', techAcquisition: 'keep' });
  gs.playerTechs.Germans = {
    techTokens: 1,
    unlockedTechs: [],
    techTokensByGroup: { air: 0, naval: 0, land: 0, economy: 1 },
  };
  const html = panelFor(gs)._renderInlineTech(gs.players[0]);
  check('carried Economy die shows Air 0 Naval 0 Land 0 Economy 1',
    /Air 0/.test(html) && /Naval 0/.test(html) && /Land 0/.test(html) && /Economy 1/.test(html)
    && !/Air 1/.test(html) && !/Naval 1/.test(html) && !/Land 1/.test(html),
    html.match(/pp-tech-groups[\s\S]*?<\/div>/)?.[0] || html.slice(0, 900));
  check('Purchase Additional Dice is on the panel',
    html.includes('Purchase Additional Dice')
    && html.includes('data-action="tech-buy-group"')
    && html.includes('data-action="roll-all-tech"'),
    html.slice(0, 1200));

  const before = gs.getIPCs('Germans');
  check('buying an Economy die succeeds', gs.purchaseTechDice('Germans', 1, { groupId: 'economy' }) === true);
  check('Economy 1 becomes Economy 2 and IPCs drop by 5',
    gs.techTokensFor('Germans', 'economy') === 2
    && gs.getIPCs('Germans') === before - 5,
    { economy: gs.techTokensFor('Germans', 'economy'), ipcs: gs.getIPCs('Germans') });
  const afterBuy = panelFor(gs)._renderInlineTech(gs.players[0]);
  check('the Economy button updates to Economy 2', /Economy 2/.test(afterBuy), afterBuy.match(/Economy[^<]*/)?.[0]);

  gs.playerTechs.Germans.techTokensByGroup = { air: 1, naval: 0, land: 0, economy: 2 };
  gs.playerTechs.Germans.techTokens = 3;
  check('Develop Tech cannot end while unrolled dice remain',
    typeof gs.mustRollTechDice === 'function' && gs.mustRollTechDice('Germans') === true);
  const phaseBefore = gs.turnPhase;
  gs.nextPhase();
  check('End Phase stays in Develop Tech until dice are rolled',
    gs.turnPhase === phaseBefore && gs.turnPhase === TURN_PHASES.DEVELOP_TECH,
    gs.turnPhase);

  scriptRolls(gs, [1]);
  const air = gs.rollTechDice('Germans', { groupId: 'air' });
  check('clicking Air rolls only Air dice',
    (air.rolls || []).length === 1
    && gs.techTokensFor('Germans', 'air') === 1
    && gs.techTokensFor('Germans', 'economy') === 2,
    { air, tokens: gs.playerTechs.Germans });
  check('remaining Economy dice are not locked out after the Air roll',
    gs.mustRollTechDice('Germans') === true
    && gs.techTokensFor('Germans', 'economy') === 2);

  check('Roll All Dice exists', typeof gs.rollAllTechDice === 'function');
  scriptRolls(gs, [1, 1]);
  const all = typeof gs.rollAllTechDice === 'function' ? gs.rollAllTechDice('Germans') : { rolls: [] };
  check('Roll All Dice rolls every remaining category',
    (all.rolls || []).length === 2
    && gs.techTokensFor('Germans', 'economy') === 2
    && gs.mustRollTechDice('Germans') === false,
    { all, tokens: gs.playerTechs.Germans });

  gs.nextPhase();
  check('Develop Tech can end after every die is rolled',
    gs.turnPhase !== TURN_PHASES.DEVELOP_TECH,
    gs.turnPhase);

  const legacy = boardGame({ techSet: 'battleSphere', techAcquisition: 'keep' });
  const saved = legacy.toJSON();
  saved.playerTechs.Germans = { techTokens: 1, unlockedTechs: [] };
  const loaded = boardGame({ techSet: 'battleSphere', techAcquisition: 'keep' });
  loaded.loadFromJSON(saved);
  const legacyHtml = panelFor(loaded)._renderInlineTech(loaded.players[0]);
  const shown = ['Air', 'Naval', 'Land', 'Economy'].map((label) => {
    const match = legacyHtml.match(new RegExp(`${label} (\\d+)`));
    return match ? Number(match[1]) : -1;
  });
  check('a legacy scalar carried count hydrates onto one category',
    shown.filter((n) => n === 1).length === 1 && shown.filter((n) => n === 0).length === 3,
    { shown, tokens: loaded.playerTechs.Germans });
  check('legacy hydration does not paint the same count on every button',
    !(/Air 1/.test(legacyHtml) && /Naval 1/.test(legacyHtml) && /Land 1/.test(legacyHtml) && /Economy 1/.test(legacyHtml)),
    legacyHtml.match(/pp-tech-groups[\s\S]*?<\/div>/)?.[0]);
}

console.log('=== gate mutants and mobile tray ===');
{
  const gs = boardGame({ techSet: 'battleSphere', techAcquisition: 'keep' });
  gs.playerTechs.Germans = {
    techTokens: 2,
    unlockedTechs: [],
    techTokensByGroup: { air: 1, naval: 0, land: 0, economy: 1 },
  };
  check('End Phase click is blocked while Develop Tech dice remain',
    gs.mustRollTechDice('Germans') === true
    && phaseAdvanceClickBlocked(gs, { heal: false }) === true);

  scriptRolls(gs, [1, 1]);
  const both = gs.rollAllTechDice('Germans');
  check('Roll All Dice rolls both Air and Economy in one call',
    (both.rolls || []).length === 2
    && gs.hasRolledTechGroupThisTurn('Germans', 'air') === true
    && gs.hasRolledTechGroupThisTurn('Germans', 'economy') === true
    && gs.mustRollTechDice('Germans') === false,
    both);
  check('End Phase click is free after every Develop Tech die is rolled',
    phaseAdvanceClickBlocked(gs, { heal: false }) === false);

  const peekGame = boardGame({ techSet: 'battleSphere', techAcquisition: 'keep' });
  peekGame.playerTechs.Germans = {
    techTokens: 1,
    unlockedTechs: [],
    techTokensByGroup: { air: 0, naval: 0, land: 0, economy: 1 },
  };
  const peek = panelFor(peekGame);
  peek.trayExpanded = false;
  const peekHtml = peek._renderPhonePeekRow(peekGame.players[0], 'playing', 'develop_tech');
  check('mobile peek shows category dice and does not duplicate Roll All Dice',
    /Economy 1/.test(peekHtml)
    && !/Roll All Dice/.test(peekHtml),
    peekHtml);
  peek.trayExpanded = true;
  const expandedPeek = peek._renderPhonePeekRow(peekGame.players[0], 'playing', 'develop_tech');
  check('expanded mobile tray omits the redundant peek chips',
    expandedPeek === '',
    expandedPeek);
  document.documentElement.classList.add('mobile-shell');
  document.documentElement.classList.contains = (name) => name === 'mobile-shell';
  const mobileInline = panelFor(peekGame)._renderInlineTech(peekGame.players[0]);
  document.documentElement.classList.contains = () => false;
  check('mobile Develop Tech tray does not repeat the bottom Roll All Dice button',
    /Purchase Additional Dice/.test(mobileInline) && !/Roll All Dice/.test(mobileInline),
    mobileInline);
  const panelSrc = readFileSync(join(root, 'src/ui/playerPanel.js'), 'utf8');
  const css = readFileSync(join(root, 'style.css'), 'utf8');
  check('mobile Develop Tech toggles player-panel--tech and gives the expanded sheet room',
    panelSrc.includes("player-panel--tech")
    && panelSrc.includes("turnPhase === TURN_PHASES.DEVELOP_TECH")
    && css.includes('player-panel--expanded.player-panel--tech')
    && css.includes('height: 82dvh'));

  const kept = boardGame({ techSet: 'battleSphere', techAcquisition: 'keep' });
  kept.playerTechs.Germans = {
    techTokens: 3,
    unlockedTechs: [],
    techTokensByGroup: { air: 1, naval: 0, land: 0, economy: 2 },
  };
  scriptRolls(kept, [1]);
  kept.rollTechDice('Germans', { groupId: 'air' });
  const techUi = Object.create(TechUI.prototype);
  techUi.gameState = kept;
  check('Roll All animation counts only unrolled category dice',
    techUi._unrolledTechDiceCount(kept.players[0]) === 2,
    techUi._unrolledTechDiceCount(kept.players[0]));

  const spent = boardGame({ techSet: 'battleSphere', techAcquisition: 'dice' });
  spent.playerTechs.Germans.unlockedTechs = [
    'industrialTech', 'warBonds', 'increasedProduction', 'cityState', 'convoyBlockades', 'industrialEspionage',
  ];
  const buy = panelFor(spent);
  buy.techBuyGroupId = 'economy';
  const buyHtml = buy._techPurchaseHtml(spent.players[0], (value) => String(value ?? ''));
  check('purchase + and Max stay disabled for a category with no techs left',
    /data-action="tech-dice-delta" data-delta="1" disabled/.test(buyHtml)
    && /data-action="tech-dice-max" disabled/.test(buyHtml),
    buyHtml);
}

if (failures) {
  console.error(`\n${failures} FAILURES`);
  process.exit(1);
}
console.log('\nAll unified.103 tech dice checks passed');

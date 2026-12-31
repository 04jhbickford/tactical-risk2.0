// V2.81.57-unified.121 — Battle Sphere tech rules, carried dice, one roll, Game Rules.
// Run: node tools/test-unified-99-battlesphere-tech.mjs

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
  TECHNOLOGIES,
} = await import(pathToFileURL(join(root, 'src/state/gameState.js')).href);
const { researchableTechIds, resolveTechInfo } = await import(pathToFileURL(join(root, 'src/state/radioDeception.js')).href);
const { battleSphereResearchIds } = await import(pathToFileURL(join(root, 'src/state/battleSphere.js')).href);
const { playerHasParatroopers } = await import(pathToFileURL(join(root, 'src/state/paratroopers.js')).href);
const { PlayerPanel } = await import(pathToFileURL(join(root, 'src/ui/playerPanel.js')).href);
const { RulesPanel, BATTLE_SPHERE_TECH_RULES } = await import(pathToFileURL(join(root, 'src/ui/rulesPanel.js')).href);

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
  gs.round = 1;
  gs.playerState = {
    Germans: { ipcs: 40, capitalTerritory: 'Home', hasPlacedCapital: true },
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
  return gs;
}

function panelFor(gs) {
  const pp = Object.create(PlayerPanel.prototype);
  pp.gameState = gs;
  pp.techDiceCount = 0;
  pp.techGroupId = null;
  return pp;
}

console.log('=== stamp ===');
{
  const html = readFileSync(join(root, 'index.html'), 'utf8');
  check('display stamp is V2.81.57-unified.121', GAME_VERSION === STAMP);
  check('schema stays 13', SCHEMA_VERSION === 13);
  check('index.html pins .99', [
    `name="tr-game-version" content="${STAMP}"`,
    `window.__TR_GAME_VERSION = '${STAMP}'`,
    `var LOCKED = '${STAMP}'`,
    `style.css?v=${STAMP}`,
    `src/main.js?v=${STAMP}`,
  ].every((pin) => html.includes(pin)));
}

console.log('=== (a) Start with Random Tech ===');
{
  for (const techSet of ['classic', 'battleSphere']) {
    const gs = boardGame({ techSet, startWithRandomTech: true });
    gs.phase = GAME_PHASES.CAPITAL_PLACEMENT;
    gs._beginPlayFromPlacement();
    gs._grantStartingTechs();
    const pool = researchableTechIds(Object.keys(TECHNOLOGIES), gs.gameOptions);
    const german = gs.playerTechs.Germans.unlockedTechs || [];
    const british = gs.playerTechs.British.unlockedTechs || [];
    check(`${techSet} start grants each player one tech from that tree`,
      gs.startingTechRolled === true
      && german.length === 1 && pool.includes(german[0])
      && british.length === 1 && pool.includes(british[0]),
      { german, british, pool });
    if (techSet === 'battleSphere') {
      check('Battle Sphere starting tech is a live Battle Sphere id',
        battleSphereResearchIds().includes(german[0])
        && battleSphereResearchIds().includes(british[0]));
      const info = resolveTechInfo(german[0], TECHNOLOGIES, gs.gameOptions);
      check('Battle Sphere starting tech resolves to a name', !!info?.name);
      if (german[0] === 'paratroopers') {
        check('starting Paratroopers is active', playerHasParatroopers(gs, 'Germans') === true);
      }
    }
  }
}

console.log('=== (b) Keep Dice Tokens per category ===');
{
  const gs = boardGame({ techAcquisition: 'keep' });
  gs._rollDie = () => 1;
  check('Economy dice can be bought for Economy', gs.purchaseTechDice('Germans', 1, { groupId: 'economy' }) === true);
  const miss = gs.rollTechDice('Germans', { groupId: 'economy' });
  const economyLeft = typeof gs.techTokensFor === 'function'
    ? gs.techTokensFor('Germans', 'economy')
    : (gs.playerTechs.Germans.techTokensByGroup?.economy || 0);
  const airLeft = typeof gs.techTokensFor === 'function'
    ? gs.techTokensFor('Germans', 'air')
    : (gs.playerTechs.Germans.techTokensByGroup?.air || 0);
  check('a miss keeps the Economy die',
    miss.kept === true
    && economyLeft === 1
    && airLeft === 0
    && gs.playerTechs.Germans.techTokens === 1,
    gs.playerTechs.Germans);

  gs.round = 2;
  gs.techRolledRound = {};
  gs._techRolledRound = {};
  gs.turnPhase = TURN_PHASES.DEVELOP_TECH;
  const html = panelFor(gs)._renderInlineTech(gs.players[0]);
  check('turn 2 Economy badge shows 1 without a click',
    html.includes('data-group="economy"')
    && html.includes('data-carried="1"')
    && /Economy 1/.test(html)
    && html.includes('has-carried'),
    html.match(/pp-tech-groups[\s\S]*?<\/div>/)?.[0]);
  check('turn 2 Economy can be rolled at 0 new IPCs',
    html.includes('data-action="roll-tech-group"') && html.includes('Economy 1') && html.includes('Roll All Dice'));

  gs._rollDie = () => 1;
  const air = gs.rollTechDice('Germans', { groupId: 'air' });
  const economyAfterAir = typeof gs.techTokensFor === 'function'
    ? gs.techTokensFor('Germans', 'economy')
    : (gs.playerTechs.Germans.techTokensByGroup?.economy || 0);
  check('Economy dice cannot be rolled as Air',
    (air.rolls || []).length === 0
    && economyAfterAir === 1,
    air);
}

console.log('=== (c) Roll at 0 IPCs with carried dice ===');
{
  const classic = boardGame({ techSet: 'classic', techAcquisition: 'keep' });
  classic.playerTechs.Germans.techTokens = 1;
  const classicHtml = panelFor(classic)._renderInlineTech(classic.players[0]);
  check('classic carried dice show Roll at 0 IPCs',
    classicHtml.includes('data-action="roll-tech"') && classicHtml.includes('Roll 1 carried'));

  const sphere = boardGame({ techAcquisition: 'keep' });
  sphere.playerTechs.Germans = {
    techTokens: 1,
    unlockedTechs: [],
    techTokensByGroup: { air: 0, naval: 0, land: 0, economy: 1 },
  };
  const sphereHtml = panelFor(sphere)._renderInlineTech(sphere.players[0]);
  check('Battle Sphere carried dice show Economy 1 at 0 IPCs',
    sphereHtml.includes('Economy 1') && sphereHtml.includes('Roll All Dice') && /Air 0/.test(sphereHtml),
    sphereHtml.slice(0, 800));
}

console.log('=== (d) one roll per turn and multiple successes ===');
{
  const once = boardGame({ techSet: 'classic', multipleTech: false });
  once.purchaseTechDice('Germans', 1);
  once._rollDie = () => 6;
  const first = once.rollTechDice('Germans');
  const boughtAgain = once.purchaseTechDice('Germans', 1);
  once.playerTechs.Germans.techTokens = 1;
  const second = once.rollTechDice('Germans');
  check('a second research roll in the same turn is refused',
    first.success === true
    && boughtAgain === false
    && second.error === 'already-rolled'
    && (once.playerTechs.Germans.unlockedTechs || []).length === 1,
    { first, boughtAgain, second, techs: once.playerTechs.Germans.unlockedTechs });

  const saved = once.toJSON();
  const peer = boardGame({ techSet: 'classic' });
  peer.loadFromJSON(saved);
  check('a reload still blocks a second roll this turn',
    typeof peer.hasRolledTechThisTurn === 'function'
    && peer.hasRolledTechThisTurn('Germans') === true
    && peer.purchaseTechDice('Germans', 1) === false);

  const multi = boardGame({ techSet: 'classic', multipleTech: true });
  multi.playerTechs.Germans.techTokens = 3;
  let i = 0;
  const faces = [6, 6, 1];
  multi._rollDie = () => faces[i++] ?? 1;
  const many = multi.rollTechDice('Germans');
  check('Multiple Successes awards every 6',
    many.picks === 2 && (many.assigned || []).length === 2,
    many);

  const single = boardGame({ techSet: 'classic', multipleTech: false });
  single.playerTechs.Germans.techTokens = 2;
  single._rollDie = () => 6;
  const one = single.rollTechDice('Germans');
  check('Multiple Successes off awards at most one tech',
    one.picks === 1 && (one.assigned || []).length === 1,
    one);

  const sphereMulti = boardGame({ multipleTech: true });
  sphereMulti.playerTechs.Germans.techTokens = 2;
  sphereMulti._rollDie = () => 6;
  const sphereMany = sphereMulti.rollTechDice('Germans', { groupId: 'air' });
  check('Battle Sphere Multiple Successes awards every 6 in the group',
    sphereMany.picks === 2 && (sphereMany.assigned || []).length === 2,
    sphereMany);
}

console.log('=== (e) Game Rules Battle Sphere listing ===');
{
  const html = RulesPanel.prototype._getContent.call({});
  const ids = battleSphereResearchIds();
  const missing = ids.filter((id) => {
    const row = (BATTLE_SPHERE_TECH_RULES || []).find((tech) => tech.id === id);
    const info = resolveTechInfo(id, TECHNOLOGIES, { techSet: 'battleSphere' });
    return !row || !row.name || !row.text || !html.includes(row.name) || !html.includes(row.text) || !info?.name;
  });
  check('Game Rules lists every live Battle Sphere technology',
    html.includes('id="rules-tech-battle-sphere"')
    && html.includes('Battle Sphere technologies')
    && missing.length === 0
    && (BATTLE_SPHERE_TECH_RULES || []).length === ids.length,
    { missing, listed: (BATTLE_SPHERE_TECH_RULES || []).map((row) => row.id), ids });
}

if (failures) {
  console.error(`\n${failures} FAILURES`);
  process.exit(1);
}
console.log('\nAll unified.99 Battle Sphere tech checks passed');

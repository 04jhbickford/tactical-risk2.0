// V2.81.57-unified.121 — owned tech cannot be researched again; start tech
// grants once at turn-1 Purchase and the effect applies.
// Run: node tools/test-unified-121-tech.mjs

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
const { GameState, GAME_PHASES, TURN_PHASES, TECHNOLOGIES } = await import(pathToFileURL(join(root, 'src/state/gameState.js')).href);
const { researchableTechIds } = await import(pathToFileURL(join(root, 'src/state/radioDeception.js')).href);
const { convoyBlockadeIpc } = await import(pathToFileURL(join(root, 'src/state/economyTechs.js')).href);
const { playerHasParatroopers } = await import(pathToFileURL(join(root, 'src/state/paratroopers.js')).href);

const setup = JSON.parse(readFileSync(join(root, 'data/setup.json'), 'utf8'));
const territories = JSON.parse(readFileSync(join(root, 'data/territories.json'), 'utf8'));
const continents = JSON.parse(readFileSync(join(root, 'data/continents.json'), 'utf8'));
const unitDefs = JSON.parse(readFileSync(join(root, 'data/units.json'), 'utf8'));

let failures = 0;
const check = (label, cond, extra) => {
  if (!cond) {
    failures += 1;
    console.error('FAIL:', label, extra === undefined ? '' : extra);
  } else console.log('ok  :', label);
};

function quiet(gs) {
  gs._notify = () => {};
  gs.autoSave = () => {};
}

function seats() {
  return setup.risk.factions.slice(0, 2).map((faction, index) => ({
    ...faction,
    name: index === 0 ? 'Host' : 'Guest',
    isAI: index === 1,
    aiDifficulty: 'medium',
    oderId: index === 0 ? 'host-uid' : 'guest-uid',
  }));
}

function newGame(gameOptions) {
  const gs = new GameState(setup, territories, continents);
  quiet(gs);
  gs.initGame('risk', seats(), { gameOptions });
  return gs;
}

function finishSetup(gs) {
  let guard = 0;
  while (gs.phase === GAME_PHASES.CAPITAL_PLACEMENT && guard++ < 8) {
    const owned = gs.getPlayerTerritories(gs.currentPlayer.id)
      .filter((name) => !gs.territoryByName[name]?.isWater);
    if (!owned.length || !gs.placeCapital(owned[0])) break;
  }
  guard = 0;
  while (gs.phase === GAME_PHASES.UNIT_PLACEMENT && guard++ < 40) {
    for (const player of gs.players) gs.unitsToPlace[player.id] = [];
    const done = gs.finishPlacementRound(unitDefs, { allowNavalSkip: true });
    if (!done?.ok && gs.phase !== GAME_PHASES.PLAYING) break;
  }
}

function owned(gs, playerId) {
  return gs.playerTechs?.[playerId]?.unlockedTechs || [];
}

console.log('=== stamp ===');
check('display stamp is .121', GAME_VERSION === STAMP);
check('schema stays 13', SCHEMA_VERSION === 13);

console.log('=== grant waits for turn-1 Purchase ===');
{
  const gs = newGame({ techSet: 'classic', startWithRandomTech: true, chooseTechnology: false });
  finishSetup(gs);
  check('play begins with no starting tech',
    gs.phase === GAME_PHASES.PLAYING
    && gs.turnPhase === TURN_PHASES.DEVELOP_TECH
    && gs.players.every((player) => owned(gs, player.id).length === 0)
    && !(gs.turnEvents || []).some((ev) => ev.starting === true),
    { phase: gs.turnPhase, techs: gs.playerTechs });
  const first = gs.currentPlayer;
  gs.nextPhase();
  const lines = (gs.turnEvents || []).filter((ev) => ev.starting === true);
  check('the current player receives exactly one tech at Purchase',
    gs.turnPhase === TURN_PHASES.PURCHASE
    && owned(gs, first.id).length === 1
    && gs.players.filter((player) => player.id !== first.id).every((player) => owned(gs, player.id).length === 0)
    && lines.length === 1
    && lines[0].playerId === first.id
    && String(lines[0].message).includes('starts with'),
    { first: first.id, techs: gs.playerTechs, lines });
  gs._maybeGrantStartingTech();
  check('a second Purchase grant does not add another tech',
    owned(gs, first.id).length === 1
    && (gs.turnEvents || []).filter((ev) => ev.starting === true && ev.playerId === first.id).length === 1);
}

console.log('=== owned tech cannot be researched again ===');
{
  const gs = newGame({ techSet: 'classic', startWithRandomTech: false, chooseTechnology: false });
  finishSetup(gs);
  const player = gs.currentPlayer;
  gs._ensurePlayerTechs(player.id);
  gs.playerTechs[player.id].unlockedTechs = ['radar'];
  gs.playerTechs[player.id].techTokens = 3;
  gs._rollDie = () => 6;
  const pool = gs.getAvailableTechs(player.id);
  check('research pool excludes Radar once it is owned',
    !pool.includes('radar') && pool.length === researchableTechIds(Object.keys(TECHNOLOGIES), gs.gameOptions).length - 1,
    pool);
  const result = gs.rollTechDice(player.id);
  const assigned = result.assigned || [];
  check('a breakthrough never returns an owned tech',
    !assigned.includes('radar')
    && gs.playerTechs[player.id].unlockedTechs.filter((id) => id === 'radar').length === 1,
    { assigned, unlocked: gs.playerTechs[player.id].unlockedTechs, result });
  check('unlockTech refuses a tech the player already owns',
    gs.unlockTech(player.id, 'radar') === false
    && gs.playerTechs[player.id].unlockedTechs.filter((id) => id === 'radar').length === 1);
}

console.log('=== starting tech effects apply ===');
{
  const gs = newGame({
    techSet: 'battleSphere',
    startWithRandomTech: true,
    chooseTechnology: false,
    landBridges: true,
  });
  finishSetup(gs);
  const player = gs.currentPlayer;
  gs.nextPhase();
  check('Purchase grant is owned', owned(gs, player.id).length === 1, owned(gs, player.id));

  gs.playerTechs[player.id].unlockedTechs = ['convoyBlockades'];
  const convoy = convoyBlockadeIpc(gs, player.id);
  check('Convoy Blockades is active once owned',
    gs.hasTech(player.id, 'convoyBlockades') && convoy >= 0,
    { convoy });

  gs.playerTechs[player.id].unlockedTechs = ['paratroopers'];
  check('Paratroopers is active once owned',
    playerHasParatroopers(gs, player.id) === true);

  const before = gs.getIPCs(player.id);
  gs.lastIncomeRound = { ...(gs.lastIncomeRound || {}), [player.id]: 1 };
  gs.playerTechs[player.id].unlockedTechs = [];
  gs.startingTechGranted = {};
  gs.startingTechRolled = false;
  gs.turnEvents = (gs.turnEvents || []).filter((ev) => ev.starting !== true);
  gs._uniformIndexFromDice = () => {
    const pool = researchableTechIds(Object.keys(TECHNOLOGIES), gs.gameOptions);
    return Math.max(0, pool.indexOf('convoyBlockades'));
  };
  gs._grantStartingTechFor(player);
  check('a Convoy Blockades grant at Purchase can still change this turn',
    gs.hasTech(player.id, 'convoyBlockades')
    && gs.getIPCs(player.id) >= before,
    { before, after: gs.getIPCs(player.id), techs: owned(gs, player.id) });
}

if (failures) {
  console.error(`\n${failures} check(s) failed`);
  process.exit(1);
}
console.log('\nAll unified.121 tech checks passed');

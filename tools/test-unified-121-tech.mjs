// V2.81.57-unified.122 — owned tech cannot be researched again; start tech
// grants once at turn-1 Purchase and the effect applies.
// Run: node tools/test-unified-121-tech.mjs

import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const STAMP = 'V2.81.57-unified.122';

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
  if (typeof gs._maybeGrantStartingTech === 'function') gs._maybeGrantStartingTech();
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
  if (typeof gs._grantStartingTechFor === 'function') gs._grantStartingTechFor(player);
  check('a Convoy Blockades grant at Purchase can still change this turn',
    gs.hasTech(player.id, 'convoyBlockades')
    && gs.getIPCs(player.id) >= before,
    { before, after: gs.getIPCs(player.id), techs: owned(gs, player.id) });
}

console.log('=== human Develop Tech roll never returns an owned tech ===');
{
  const gs = newGame({ techSet: 'classic', startWithRandomTech: false, chooseTechnology: false });
  finishSetup(gs);
  const humanIndex = gs.players.findIndex((seat) => seat && !seat.isAI);
  if (humanIndex >= 0) gs.currentPlayerIndex = humanIndex;
  gs.turnPhase = TURN_PHASES.DEVELOP_TECH;
  const player = gs.currentPlayer;
  check('turn 1 opens on Develop Tech for the human roll',
    gs.turnPhase === TURN_PHASES.DEVELOP_TECH && player && !player.isAI,
    { phase: gs.turnPhase, player });
  gs._ensurePlayerTechs(player.id);
  gs.playerTechs[player.id].unlockedTechs = ['radar'];
  gs.playerTechs[player.id].techTokens = 1;
  gs._rollDie = () => 6;
  const result = gs.rollTechDice(player.id);
  const assigned = result.assigned || [];
  check('a single human breakthrough does not return or unlock the owned tech',
    result.success === true
    && assigned.length === 1
    && !assigned.includes('radar')
    && gs.playerTechs[player.id].unlockedTechs.filter((id) => id === 'radar').length === 1
    && gs.hasTech(player.id, assigned[0]),
    { assigned, unlocked: gs.playerTechs[player.id].unlockedTechs, result });
}

console.log('=== Convoy Blockades starting grant pays and logs the owner ===');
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
  gs.unitDefs = unitDefs;
  gs._unitDefs = unitDefs;
  gs.units['Mozambique Sea Zone'] = [{ type: 'destroyer', quantity: 1, owner: player.id }];
  gs.playerTechs[player.id].unlockedTechs = [];
  gs.startingTechGranted = {};
  gs.startingTechRolled = false;
  gs.turnEvents = (gs.turnEvents || []).filter((ev) => ev.starting !== true && ev.kind !== 'convoyBlockades');
  gs.lastIncomeRound = { ...(gs.lastIncomeRound || {}), [player.id]: 1 };
  gs._uniformIndexFromDice = () => {
    const pool = researchableTechIds(Object.keys(TECHNOLOGIES), gs.gameOptions);
    return Math.max(0, pool.indexOf('convoyBlockades'));
  };
  const logged = [];
  gs.onEconomyLog = (message, actor) => logged.push({ message, actorId: actor?.id || '' });
  const before = gs.getIPCs(player.id);
  if (typeof gs._grantStartingTechFor === 'function') gs._grantStartingTechFor(player);
  const convoy = convoyBlockadeIpc(gs, player.id);
  const income = logged.find((row) => String(row.message).includes('Convoy Blockades IPC Gained'));
  check('a qualifying bridge pays the convoy amount at the Purchase grant',
    gs.hasTech(player.id, 'convoyBlockades')
    && convoy > 0
    && gs.getIPCs(player.id) === before + convoy,
    { before, after: gs.getIPCs(player.id), convoy, logged });
  check('the Convoy Blockades income row is logged for the owning seat',
    !!income
    && income.actorId === player.id
    && income.message.startsWith(`${player.name || player.id} `)
    && income.message === `${player.name || player.id} Convoy Blockades IPC Gained ${convoy}`,
    { income, player: player.id, convoy, logged });
}

console.log('=== starting-grant economy rows carry the owning actor ===');
{
  let sawWarBonds = false;
  let sawConvoy = false;
  let bad = null;
  for (let seed = 1; seed <= 80 && !(sawWarBonds && sawConvoy); seed += 1) {
    const gs = newGame({
      techSet: 'battleSphere',
      startWithRandomTech: true,
      chooseTechnology: false,
      landBridges: true,
    });
    finishSetup(gs);
    const player = gs.currentPlayer;
    gs.nextPhase();
    gs.unitDefs = unitDefs;
    gs._unitDefs = unitDefs;
    gs.units['Mozambique Sea Zone'] = [{ type: 'destroyer', quantity: 1, owner: player.id }];
    gs.playerTechs[player.id].unlockedTechs = [];
    gs.startingTechGranted = {};
    gs.startingTechRolled = false;
    gs.turnEvents = [];
    gs.lastIncomeRound = { ...(gs.lastIncomeRound || {}), [player.id]: 1 };
    let face = seed;
    gs._rollDie = () => {
      face = (face % 6) + 1;
      return face;
    };
    const pool = researchableTechIds(Object.keys(TECHNOLOGIES), gs.gameOptions);
    const want = seed % 2 === 0 ? 'warBonds' : 'convoyBlockades';
    gs._uniformIndexFromDice = () => Math.max(0, pool.indexOf(want));
    const logged = [];
    gs.onEconomyLog = (message, actor) => logged.push({ message, actorId: actor?.id || '' });
    gs.playerState[player.id].ipcs = 30;
    if (typeof gs._grantStartingTechFor === 'function') gs._grantStartingTechFor(player);
    else logged.push({ message: 'missing grant', actorId: '' });
    if (want === 'warBonds' && gs.hasTech(player.id, 'warBonds')) {
      sawWarBonds = true;
      if (gs.getIPCs(player.id) <= 30) bad = { seed, ipcs: gs.getIPCs(player.id), logged };
    }
    if (want === 'convoyBlockades' && gs.hasTech(player.id, 'convoyBlockades')) sawConvoy = true;
    const unowned = logged.filter((row) => row.actorId !== player.id || !String(row.message).startsWith(`${player.name || player.id} `));
    if (unowned.length) bad = { seed, unowned, logged };
    if (!logged.some((row) => String(row.message).includes('starts with') && row.actorId === player.id)) {
      bad = { seed, logged, reason: 'missing starting line' };
    }
  }
  check('seeded starting grants hit War Bonds and Convoy Blockades',
    sawWarBonds && sawConvoy, { sawWarBonds, sawConvoy });
  check('every starting-grant economy row carries the owning actorId',
    bad == null, bad);
}

if (failures) {
  console.error(`\n${failures} check(s) failed`);
  process.exit(1);
}
console.log('\nAll unified.121 tech checks passed');

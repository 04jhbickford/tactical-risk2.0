// V2.81.57-unified.122 — Start with Random Tech grants at game start,
// including Battle Sphere, after the opening turn-order roll.
// Run: node tools/test-unified-120-random-tech.mjs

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
const { researchableTechIds, resolveTechInfo } = await import(pathToFileURL(join(root, 'src/state/radioDeception.js')).href);
const { playerHasParatroopers } = await import(pathToFileURL(join(root, 'src/state/paratroopers.js')).href);
const { createMultiplayerGuard } = await import(pathToFileURL(join(root, 'src/multiplayer/multiplayerGuard.js')).href);
const { PlayerPanel } = await import(pathToFileURL(join(root, 'src/ui/playerPanel.js')).href);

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

function seats({ ai = false } = {}) {
  return setup.risk.factions.slice(0, 2).map((faction, index) => ({
    ...faction,
    name: index === 0 ? 'Host' : 'Guest',
    isAI: ai && index === 1,
    oderId: index === 0 ? 'host-uid' : 'guest-uid',
  }));
}

function newGame(gameOptions, { multiplayer = false, ai = false } = {}) {
  const gs = new GameState(setup, territories, continents);
  quiet(gs);
  gs.isMultiplayer = multiplayer;
  gs.initGame('risk', seats({ ai }), { gameOptions, isMultiplayer: multiplayer });
  return gs;
}

function placeCapitals(gs, asSeat = null) {
  let guard = 0;
  while (gs.phase === GAME_PHASES.CAPITAL_PLACEMENT && guard < 8) {
    guard += 1;
    if (asSeat) asSeat(gs);
    const owned = gs.getPlayerTerritories(gs.currentPlayer.id)
      .filter((name) => !gs.territoryByName[name]?.isWater);
    if (!owned.length || !gs.placeCapital(owned[0])) break;
  }
}

function finishSetup(gs, asSeat = null) {
  placeCapitals(gs, asSeat);
  let guard = 0;
  while (gs.phase === GAME_PHASES.UNIT_PLACEMENT && guard < 40) {
    guard += 1;
    if (asSeat) asSeat(gs);
    for (const player of gs.players) gs.unitsToPlace[player.id] = [];
    const done = gs.finishPlacementRound(unitDefs, { allowNavalSkip: true });
    if (!done?.ok && gs.phase !== GAME_PHASES.PLAYING) break;
  }
}

function owned(gs, playerId) {
  return gs.playerTechs?.[playerId]?.unlockedTechs || [];
}

function panelHtml(gs, player) {
  const pp = Object.create(PlayerPanel.prototype);
  pp.gameState = gs;
  pp.techDiceCount = 0;
  pp.techGroupId = null;
  return pp._renderInlineTech(player);
}

function effectActive(gs, playerId, techId) {
  if (!gs.hasTech(playerId, techId)) return false;
  if (techId === 'paratroopers') return playerHasParatroopers(gs, playerId) === true;
  if (techId === 'industrialTech') {
    const before = gs.maxBuyable('infantry', unitDefs, playerId);
    return before >= 0 && gs.hasTech(playerId, 'industrialTech');
  }
  return true;
}

console.log('=== stamp ===');
{
  const html = readFileSync(join(root, 'index.html'), 'utf8');
  check('display stamp is V2.81.57-unified.122', GAME_VERSION === STAMP);
  check('schema stays 13', SCHEMA_VERSION === 13);
  check('index.html pins .120', [
    `name="tr-game-version" content="${STAMP}"`,
    `window.__TR_GAME_VERSION = '${STAMP}'`,
    `var LOCKED = '${STAMP}'`,
    `style.css?v=${STAMP}`,
    `src/main.js?v=${STAMP}`,
  ].every((pin) => html.includes(pin)));
}

console.log('=== real start, option off ===');
{
  const gs = newGame({ techSet: 'battleSphere', startWithRandomTech: false, chooseTechnology: false });
  finishSetup(gs);
  check('option off starts play with no free technology',
    gs.phase === GAME_PHASES.PLAYING
    && gs.turnPhase === TURN_PHASES.DEVELOP_TECH
    && gs.gameOptions.startWithRandomTech === false
    && owned(gs, gs.players[0].id).length === 0
    && owned(gs, gs.players[1].id).length === 0
    && gs.startingTechRolled !== true,
    { phase: gs.phase, techs: gs.playerTechs, rolled: gs.startingTechRolled });
}

console.log('=== real start, Battle Sphere on ===');
{
  const gs = newGame({ techSet: 'battleSphere', startWithRandomTech: true, chooseTechnology: false });
  finishSetup(gs);
  const pool = researchableTechIds(Object.keys(TECHNOLOGIES), gs.gameOptions);
  check('Battle Sphere setup does not grant a tech before Purchase',
    gs.phase === GAME_PHASES.PLAYING
    && gs.turnPhase === TURN_PHASES.DEVELOP_TECH
    && gs.players.every((player) => owned(gs, player.id).length === 0)
    && !(gs.turnEvents || []).some((ev) => ev.starting === true),
    { phase: gs.turnPhase, techs: gs.playerTechs });
  gs.nextPhase();
  const first = gs.currentPlayer;
  check('turn-1 Purchase grants the current player one tech',
    gs.turnPhase === TURN_PHASES.PURCHASE
    && owned(gs, first.id).length === 1
    && pool.includes(owned(gs, first.id)[0])
    && gs.players.filter((player) => player.id !== first.id).every((player) => owned(gs, player.id).length === 0),
    { current: first?.id, techs: gs.playerTechs });
  gs._grantStartingTechs();
  const lines = (gs.turnEvents || []).filter((ev) => ev.starting === true);
  check('Battle Sphere start grants each player one tech from that tree',
    gs.phase === GAME_PHASES.PLAYING
    && gs.gameOptions.startWithRandomTech === true
    && gs.gameOptions.techSet === 'battleSphere'
    && gs.startingTechRolled === true
    && gs.players.every((player) => {
      const techs = owned(gs, player.id);
      return techs.length === 1 && pool.includes(techs[0]) && gs.hasTech(player.id, techs[0]);
    })
    && lines.length === gs.players.length
    && lines.every((ev) => String(ev.message).includes('starts with')),
    {
      pool,
      techs: Object.fromEntries(gs.players.map((player) => [player.id, owned(gs, player.id)])),
      lines,
    });

  gs.turnPhase = TURN_PHASES.DEVELOP_TECH;
  for (const player of gs.players) {
    const techId = owned(gs, player.id)[0];
    const info = resolveTechInfo(techId, TECHNOLOGIES, gs.gameOptions);
    const html = panelHtml(gs, player);
    check(`${player.name} tech UI marks ${info?.name || techId} owned`,
      !!info?.name
      && html.includes(`✓ ${info.name}`)
      && html.includes('starts with'),
      { techId, html: html.slice(0, 400) });
    check(`${player.name} starting tech is active from turn 1`,
      effectActive(gs, player.id, techId),
      { techId });
  }

  const saved = gs.toJSON();
  const peer = new GameState(setup, territories, continents);
  quiet(peer);
  peer.loadFromJSON(saved);
  check('save/load keeps the same starting techs and does not roll again',
    peer.startingTechRolled === true
    && gs.players.every((player) => (
      JSON.stringify(owned(peer, player.id)) === JSON.stringify(owned(gs, player.id))
    )),
    {
      before: Object.fromEntries(gs.players.map((player) => [player.id, owned(gs, player.id)])),
      after: Object.fromEntries(gs.players.map((player) => [player.id, owned(peer, player.id)])),
    });
}

console.log('=== other tech trees ===');
{
  for (const techSet of ['classic', 'expanded']) {
    const gs = newGame({ techSet, startWithRandomTech: true, chooseTechnology: false });
    finishSetup(gs);
    gs._grantStartingTechs();
    const pool = researchableTechIds(Object.keys(TECHNOLOGIES), gs.gameOptions);
    check(`${techSet} start grants each player one tech from that tree`,
      gs.startingTechRolled === true
      && gs.players.every((player) => {
        const techs = owned(gs, player.id);
        return techs.length === 1 && pool.includes(techs[0]);
      }),
      Object.fromEntries(gs.players.map((player) => [player.id, owned(gs, player.id)])));
  }
}

console.log('=== online grant after turn-order roll ===');
{
  const gs = newGame(
    { techSet: 'battleSphere', startWithRandomTech: true, chooseTechnology: false },
    { multiplayer: true },
  );
  const syncManager = {
    userId: 'host-uid',
    hasAIAuthority: () => true,
  };
  createMultiplayerGuard(syncManager).wrapGameState(gs);
  const asSeat = (state) => {
    syncManager.userId = state.currentPlayer?.oderId || 'host-uid';
  };
  gs._shuffleArray = (arr) => {
    arr.sort((a, b) => (a.oderId === 'guest-uid' ? -1 : 1));
  };
  finishSetup(gs, asSeat);
  const pool = researchableTechIds(Object.keys(TECHNOLOGIES), gs.gameOptions);
  check('online setup does not grant before the current seat reaches Purchase',
    gs.phase === GAME_PHASES.PLAYING
    && gs.currentPlayer?.oderId === 'guest-uid'
    && gs.players.every((player) => owned(gs, player.id).length === 0),
    { current: gs.currentPlayer, techs: gs.playerTechs });
  asSeat(gs);
  gs.nextPhase();
  const guestSeat = gs.players.find((player) => player.oderId === 'guest-uid');
  check('online turn-1 Purchase grants the current guest through the shared unlock body',
    gs.turnPhase === TURN_PHASES.PURCHASE
    && owned(gs, guestSeat.id).length === 1
    && pool.includes(owned(gs, guestSeat.id)[0]),
    { techs: gs.playerTechs, phase: gs.turnPhase });
  gs._grantStartingTechs();
  check('online Battle Sphere start still grants every player after the host is no longer current',
    gs.phase === GAME_PHASES.PLAYING
    && gs.currentPlayer?.oderId === 'guest-uid'
    && gs.startingTechRolled === true
    && gs.players.every((player) => {
      const techs = owned(gs, player.id);
      return techs.length === 1 && pool.includes(techs[0]);
    }),
    {
      current: gs.currentPlayer,
      techs: Object.fromEntries(gs.players.map((player) => [player.id, owned(gs, player.id)])),
    });

  const guest = gs.players.find((player) => player.oderId === 'guest-uid');
  const leftover = pool.find((id) => !owned(gs, guest.id).includes(id));
  syncManager.userId = 'host-uid';
  const blocked = gs.unlockTech(guest.id, leftover);
  check('a later research unlock is still refused when it is not the host turn',
    blocked && blocked.success === false && !gs.hasTech(guest.id, leftover),
    blocked);

  const saved = gs.toJSON();
  const peer = new GameState(setup, territories, continents);
  quiet(peer);
  peer.isMultiplayer = true;
  peer.loadFromJSON(saved);
  check('online save/load keeps the granted techs',
    gs.players.every((player) => (
      JSON.stringify(owned(peer, player.id)) === JSON.stringify(owned(gs, player.id))
    )));
}

if (failures) {
  console.error(`\n${failures} check(s) failed`);
  process.exit(1);
}
console.log('\nAll unified.120 random-tech checks passed');

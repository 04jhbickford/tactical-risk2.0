// V2.81.57-unified.87 — garrison grant, Choose Technology, Battle Sphere groups.
// Run: node tools/test-unified-87-garrison-tech.mjs

import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { stampAtLeast, htmlStampAtLeast } from './stamp-at-least.mjs';

const root = dirname(dirname(fileURLToPath(import.meta.url)));

if (typeof globalThis.localStorage === 'undefined') {
  const mem = new Map();
  globalThis.localStorage = {
    getItem(key) { return mem.has(key) ? mem.get(key) : null; },
    setItem(key, value) { mem.set(key, String(value)); },
    removeItem(key) { mem.delete(key); },
  };
}

const { GAME_VERSION, SCHEMA_VERSION } = await import(pathToFileURL(join(root, 'src/version.js')));
const { GameState, GAME_PHASES, TURN_PHASES, TECHNOLOGIES } = await import(pathToFileURL(join(root, 'src/state/gameState.js')));
const { GARRISON, respawnOriginalGarrison, grantPurchaseGarrison } = await import(pathToFileURL(join(root, 'src/state/garrison.js')));
const {
  choosesTechnology,
  normalizeGameOptions,
  describe,
} = await import(pathToFileURL(join(root, 'src/gameOptions.js')));
const { renderGameOptionsPanel } = await import(pathToFileURL(join(root, 'src/ui/gameOptionsPanel.js')));
const { escapeTechText } = await import(pathToFileURL(join(root, 'src/ui/techUI.js')));
const {
  BATTLE_SPHERE_GROUPS,
  battleSphereGroupRows,
  battleSphereResearchIds,
} = await import(pathToFileURL(join(root, 'src/state/battleSphere.js')));
const { AIController } = await import(pathToFileURL(join(root, 'src/ai/aiController.js')));

let failures = 0;
const check = (label, cond, extra) => {
  if (!cond) {
    failures += 1;
    console.error('FAIL:', label, extra === undefined ? '' : extra);
  } else console.log('ok  :', label);
};

function readJson(rel) {
  return JSON.parse(readFileSync(join(root, rel), 'utf8'));
}

function countType(gs, type, territory = null) {
  let total = 0;
  const bags = territory ? { [territory]: gs.units[territory] || [] } : gs.units;
  for (const stack of Object.values(bags || {})) {
    for (const unit of stack || []) {
      if (unit?.type === type) total += Number(unit.quantity) || 0;
    }
  }
  return total;
}

function quiet(gs) {
  gs._notify = () => {};
  gs.autoSave = () => {};
}

function fresh(on = true) {
  const setup = readJson('data/setup.json');
  const gs = new GameState(setup, readJson('data/territories.json'), readJson('data/continents.json'));
  const players = setup.risk.factions.slice(0, 2).map((faction) => ({
    ...faction,
    isAI: true,
    aiDifficulty: 'easy',
  }));
  gs.initGame('risk', players, { gameOptions: { garrisons: on } });
  quiet(gs);
  return gs;
}

function firstLand(gs) {
  return gs.getPlayerTerritories(gs.currentPlayer.id)
    .find((name) => !gs.territoryByName[name]?.isWater);
}

function placeBoth(gs) {
  const placed = [];
  let guard = 0;
  while (gs.phase === GAME_PHASES.CAPITAL_PLACEMENT && guard < 6) {
    const who = gs.currentPlayer.id;
    const terr = firstLand(gs);
    if (!gs.placeCapital(terr)) break;
    placed.push({ who, terr });
    guard += 1;
  }
  for (const player of gs.players) gs.unitsToPlace[player.id] = [];
  gs.finishPlacementRound({});
  return placed;
}

function garrisonOn(gs, id) {
  const terr = gs.playerState[id]?.capitalTerritory;
  return countType(gs, GARRISON, terr);
}

function purchasesFor(gs, id, limit) {
  const seen = [];
  let guard = 0;
  while (seen.length < limit && guard < 80) {
    guard += 1;
    if (gs.phase === GAME_PHASES.PLAYING && gs.turnPhase === TURN_PHASES.PURCHASE && gs.currentPlayer?.id === id) {
      seen.push({ round: gs.round, count: garrisonOn(gs, id) });
    }
    const before = `${gs.round}|${gs.currentPlayerIndex}|${gs.turnPhase}|${gs.phase}`;
    gs.nextPhase();
    const after = `${gs.round}|${gs.currentPlayerIndex}|${gs.turnPhase}|${gs.phase}`;
    if (before === after) break;
  }
  return seen;
}

function mulberry32(seed) {
  let a = seed >>> 0;
  return function random() {
    a |= 0;
    a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function techBoard(options) {
  const gs = new GameState({ risk: { factions: [] } }, [
    { name: 'Home', isWater: false, production: 8, connections: [] },
  ], []);
  gs.players = [{ id: 'British', name: 'Bastion <i>', isAI: false }];
  gs.currentPlayerIndex = 0;
  gs.phase = GAME_PHASES.PLAYING;
  gs.turnPhase = TURN_PHASES.DEVELOP_TECH;
  gs.round = 2;
  gs.playerState = { British: { ipcs: 40, hasPlacedCapital: true, capitalTerritory: 'Home' } };
  gs.territoryState = { Home: { owner: 'British', isCapital: true } };
  gs.playerTechs = { British: { techTokens: 1, unlockedTechs: [] } };
  gs.gameOptions = { ...(options || {}) };
  quiet(gs);
  return gs;
}

console.log('=== stamp ===');
{
  const html = readFileSync(join(root, 'index.html'), 'utf8');
  check('display stamp is this release or later than .87', stampAtLeast(GAME_VERSION, 'V2.81.57-unified.87'));
  check('schema stays 12', SCHEMA_VERSION === 12);
  check('index.html pins match the display stamp', [
    `name="tr-game-version" content="${GAME_VERSION}"`,
    `window.__TR_GAME_VERSION = '${GAME_VERSION}'`,
    `var LOCKED = '${GAME_VERSION}'`,
    `style.css?v=${GAME_VERSION}`,
    `src/main.js?v=${GAME_VERSION}`,
  ].every((pin) => html.includes(pin)) && htmlStampAtLeast(html, 'V2.81.57-unified.87'));
  check('no .86 pin remains in index or version',
    !html.includes('unified.86') && !readFileSync(join(root, 'src/version.js'), 'utf8').includes('unified.86'));
}

console.log('=== garrison grant ===');
{
  const gs = fresh(true);
  check('a new game is marked for the grant schedule', gs.gameOptions.garrisonGrant === true);
  check('a new game defaults Choose Technology off', gs.gameOptions.chooseTechnology === false);
  const owner = gs.currentPlayer.id;
  const land = firstLand(gs);
  check('capital places', gs.placeCapital(land) === true);
  check('one garrison at capital selection', countType(gs, GARRISON, land) === 1);

  const both = fresh(true);
  const placed = placeBoth(both);
  const tracked = placed[0];
  check('both capitals placed and play has started',
    placed.length === 2 && both.phase === GAME_PHASES.PLAYING && garrisonOn(both, tracked.who) === 1);

  both.units[tracked.terr] = (both.units[tracked.terr] || []).filter((unit) => unit.type !== GARRISON);
  check('a dead garrison is not replaced by the old respawn',
    respawnOriginalGarrison(both, tracked.who) === false && garrisonOn(both, tracked.who) === 0);
  both.currentPlayerIndex = both.players.findIndex((player) => player.id === tracked.who);
  both.turnPhase = TURN_PHASES.COLLECT_INCOME;
  both.nextTurn();
  check('end of turn does not respawn the garrison', garrisonOn(both, tracked.who) === 0);

  const schedule = fresh(true);
  const seats = placeBoth(schedule);
  const seat = seats[0].who;
  const buys = purchasesFor(schedule, seat, 3);
  check('round 1 purchase does not add a garrison', buys[0]?.round === 1 && buys[0]?.count === 1, buys);
  check('round 2 purchase adds one', buys[1]?.round === 2 && buys[1]?.count === 2, buys);
  check('round 3 purchase adds one more', buys[2]?.round === 3 && buys[2]?.count === 3, buys);

  const held = fresh(true);
  const heldSeats = placeBoth(held);
  const holder = heldSeats[0];
  const enemy = heldSeats[1].who;
  let guard = 0;
  while (!(held.round >= 2 && held.turnPhase === TURN_PHASES.DEVELOP_TECH && held.currentPlayer?.id === holder.who) && guard < 40) {
    held.nextPhase();
    guard += 1;
  }
  const before = garrisonOn(held, holder.who);
  held.territoryState[holder.terr].owner = enemy;
  held.nextPhase();
  check('no grant while the capital is enemy-held',
    held.turnPhase === TURN_PHASES.PURCHASE && garrisonOn(held, holder.who) === before && before === 1);

  const legacy = fresh(true);
  placeBoth(legacy);
  const saved = legacy.toJSON();
  delete saved.gameOptions.garrisonGrant;
  delete saved.gameOptions.chooseTechnology;
  const loaded = new GameState(readJson('data/setup.json'), readJson('data/territories.json'), readJson('data/continents.json'));
  quiet(loaded);
  loaded.loadFromJSON(saved);
  check('an old save keeps the missing marker', loaded.gameOptions.garrisonGrant === undefined);
  check('an old save still picks technology', choosesTechnology(loaded.gameOptions) === true);
  const legacyId = loaded.players.find((player) => loaded.playerState[player.id]?.capitalTerritory)?.id;
  const legacyTerr = loaded.playerState[legacyId].capitalTerritory;
  loaded.units[legacyTerr] = (loaded.units[legacyTerr] || []).filter((unit) => unit.type !== GARRISON);
  loaded.phase = GAME_PHASES.PLAYING;
  loaded.turnPhase = TURN_PHASES.COLLECT_INCOME;
  loaded.currentPlayerIndex = loaded.players.findIndex((player) => player.id === legacyId);
  loaded.territoryState[legacyTerr].owner = legacyId;
  loaded.nextTurn();
  check('an old save still respawns a missing garrison', countType(loaded, GARRISON, legacyTerr) === 1);
  check('an old save does not use the purchase grant', grantPurchaseGarrison(loaded, legacyId) === false);
}

console.log('=== choose technology ===');
{
  const pick = techBoard({});
  pick._rollDie = () => 6;
  const picked = pick.rollTechDice('British');
  check('a missing flag still asks for a pick',
    picked.success === true
    && picked.picks === 1
    && !picked.assigned
    && pick.pendingTechPick?.picks === 1
    && pick.mustPickTech('British') === true
    && (pick.playerTechs.British.unlockedTechs || []).length === 0);

  const random = techBoard({ chooseTechnology: false });
  const faces = [6, 2, 3, 4, 5, 1];
  let n = 0;
  random._rollDie = () => faces[n++] ?? 1;
  const drawn = random.rollTechDice('British');
  check('Choose Technology off grants a tech and does not ask',
    drawn.assigned?.length === 1
    && random.pendingTechPick == null
    && random.mustPickTech('British') === false
    && random.hasTech('British', drawn.assigned[0]) === true);
  check('the result is announced as researched',
    random.lastTechNotice?.[0] === `Bastion <i> researched ${TECHNOLOGIES[drawn.assigned[0]].name}`
    && random.turnEvents.some((event) => event.message === random.lastTechNotice[0]));
  check('the announcement is escaped before HTML',
    escapeTechText(random.lastTechNotice[0]).includes('Bastion &lt;i&gt;')
    && !escapeTechText(random.lastTechNotice[0]).includes('<i>'));

  function peer(seed) {
    const gs = techBoard({ chooseTechnology: false, multipleTech: true });
    gs.playerTechs.British.techTokens = 4;
    const rng = mulberry32(seed);
    gs._rollDie = () => 1 + Math.floor(rng() * 6);
    return gs.rollTechDice('British');
  }
  let seed = 0;
  let sample = null;
  for (let i = 1; i < 300 && !sample?.assigned?.length; i += 1) {
    sample = peer(i);
    if (sample.assigned?.length) seed = i;
  }
  const again = peer(seed);
  check('the same seed draws the same tech on two peers',
    seed > 0
    && sample.assigned[0] === again.assigned[0]
    && JSON.stringify(sample.rolls) === JSON.stringify(again.rolls)
    && JSON.stringify(sample.assigned) === JSON.stringify(again.assigned),
    { seed, a: sample.assigned, b: again.assigned });

  const multi = techBoard({ chooseTechnology: false, multipleTech: true });
  multi.playerTechs.British.techTokens = 2;
  let face = 0;
  const script = [6, 6, 1, 2, 3, 4, 5];
  multi._rollDie = () => script[face++] ?? 1;
  const many = multi.rollTechDice('British');
  check('each success draws a different technology',
    many.assigned?.length === 2 && new Set(many.assigned).size === 2);

  const panel = renderGameOptionsPanel(null);
  check('the lobby shows Choose Technology off and Battle Sphere',
    panel.includes('>Choose Technology<')
    && panel.includes('data-go="chooseTechnology"')
    && panel.includes('aria-checked="false"')
    && panel.includes('value="battleSphere"')
    && panel.includes('>Battle Sphere<'));
  const custom = describe({ chooseTechnology: true, techSet: 'battleSphere' });
  check('the host summary names both when they are on',
    custom.includes('choose technology') && custom.includes('Battle Sphere'));
  check('the new default stays standard rules text', describe(null) === 'Standard rules');
  check('normalize does not invent the flag',
    !Object.prototype.hasOwnProperty.call(normalizeGameOptions(null), 'chooseTechnology'));
}

console.log('=== battle sphere ===');
{
  const byId = Object.fromEntries(BATTLE_SPHERE_GROUPS.map((group) => [group.id, group.techIds.slice()]));
  check('Air is the existing air techs plus Paratroopers',
    JSON.stringify(byId.air) === JSON.stringify(['longRangeAircraft', 'jets', 'heavyBombers', 'radar', 'paratroopers']));
  check('Naval is Super Submarines, Advanced Naval Range, Expanded Carriers, and Large Transports',
    JSON.stringify(byId.naval) === JSON.stringify(['superSubs', 'advancedNavalRange', 'cruiserTransports', 'expandedCarriers', 'largeTransports']));
  check('Land is Advanced Artillery, Mobile Artillery, and Partisans',
    JSON.stringify(byId.land) === JSON.stringify(['advancedArtillery', 'mobileArtillery', 'partisans']));
  check('Economy is Industrial Technology, War Bonds, Increased Production, City State, Convoy Blockades, and Industrial Espionage',
    JSON.stringify(byId.economy) === JSON.stringify([
      'industrialTech', 'warBonds', 'increasedProduction', 'cityState', 'convoyBlockades', 'industrialEspionage',
    ]));
  const live = battleSphereResearchIds();
  check('researchable techs are the live Battle Sphere groups',
    JSON.stringify(live) === JSON.stringify([
      'longRangeAircraft', 'jets', 'heavyBombers', 'radar', 'paratroopers',
      'superSubs', 'advancedNavalRange', 'cruiserTransports', 'expandedCarriers', 'largeTransports',
      'advancedArtillery', 'mobileArtillery', 'partisans',
      'industrialTech', 'warBonds', 'increasedProduction', 'cityState', 'convoyBlockades', 'industrialEspionage',
    ]));
  const source = readFileSync(join(root, 'src/state/battleSphere.js'), 'utf8');
  const later = [
    'Paratroopers', 'Advanced Naval Range', 'Cruiser Transports', 'Expanded Carriers',
    'Large Transports', 'Advanced Artillery', 'Mobile Artillery', 'Partisans',
    'War Bonds', 'Increased Production', 'City State', 'Convoy Blockades', 'Industrial Espionage',
  ];
  check('the thirteen later techs are commented and not live',
    later.every((name) => source.includes(name)) && later.every((name) => !live.includes(name)));
  const rows = battleSphereGroupRows(live);
  const land = rows.find((row) => row.id === 'land');
  check('Land can be chosen once it has techs', land.selectable === true && land.reason === '');

  const sphere = techBoard({ chooseTechnology: false, techSet: 'battleSphere' });
  sphere.playerTechs.British.techTokens = 1;
  sphere.playerTechs.British.techTokensByGroup = { air: 0, naval: 1, land: 0, economy: 0 };
  let i = 0;
  const script = [6, 1, 2, 3, 4, 5];
  sphere._rollDie = () => script[i++] ?? 1;
  const refused = sphere.rollTechDice('British', { groupId: 'absent' });
  check('rolling a group that cannot be chosen does not spend the dice or throw',
    refused.error === 'empty-group' && sphere.playerTechs.British.techTokens === 1 && (sphere.playerTechs.British.unlockedTechs || []).length === 0);
  i = 0;
  const naval = sphere.rollTechDice('British', { groupId: 'naval' });
  check('a naval success is Super Submarines',
    naval.assigned?.[0] === 'superSubs' && sphere.hasTech('British', 'superSubs') === true);

  const choosing = techBoard({ chooseTechnology: true, techSet: 'battleSphere' });
  choosing._rollDie = () => 6;
  const ask = choosing.rollTechDice('British', { groupId: 'air' });
  check('Choose Technology on still asks, and only from that group',
    ask.assigned == null
    && choosing.mustPickTech('British') === true
    && JSON.stringify(choosing.getAvailableTechs('British')) === JSON.stringify(['longRangeAircraft', 'jets', 'heavyBombers', 'radar', 'paratroopers']));

  const aiGame = techBoard({
    chooseTechnology: false,
    techSet: 'battleSphere',
    techAcquisition: 'dice',
  });
  aiGame.players[0].isAI = true;
  aiGame.players[0].aiDifficulty = 'hard';
  aiGame.playerTechs.British.techTokens = 0;
  aiGame.playerState.British.ipcs = 40;
  aiGame._rollDie = () => 6;
  const ai = new AIController();
  ai.gameState = aiGame;
  ai.skipMode = true;
  ai._delay = async () => {};
  let crashed = null;
  try {
    await ai._handleTechResearch(null, aiGame.players[0]);
  } catch (err) {
    crashed = err;
  }
  check('AI under Battle Sphere finishes the tech turn',
    !crashed
    && aiGame.turnPhase === TURN_PHASES.PURCHASE
    && (aiGame.playerTechs.British.unlockedTechs || []).length === 1
    && aiGame.pendingTechPick == null,
    crashed?.message);

  const emptyAi = techBoard({ chooseTechnology: false, techSet: 'battleSphere' });
  emptyAi.players[0].isAI = true;
  emptyAi.players[0].aiDifficulty = 'hard';
  emptyAi.playerTechs.British.unlockedTechs = battleSphereResearchIds();
  emptyAi.playerState.British.ipcs = 40;
  const empty = new AIController();
  empty.gameState = emptyAi;
  empty.skipMode = true;
  empty._delay = async () => {};
  let emptyCrash = null;
  try {
    await empty._handleTechResearch(null, emptyAi.players[0]);
  } catch (err) {
    emptyCrash = err;
  }
  check('AI does not crash when every group is empty',
    !emptyCrash
    && emptyAi.turnPhase === TURN_PHASES.PURCHASE
    && (emptyAi.playerTechs.British.techTokens || 0) === 0,
    emptyCrash?.message || emptyAi.turnPhase);
}

if (failures) {
  console.error(`\n${failures} failed`);
  process.exit(1);
}
console.log('\nAll unified.87 garrison and tech checks passed');

// V2.81.57-unified.91 — Battle Sphere Large Transports and City State.
// Run: node tools/test-unified-91-battle-sphere-transports-city-state.mjs

import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = dirname(dirname(fileURLToPath(import.meta.url)));

if (typeof globalThis.localStorage === 'undefined') {
  const mem = new Map();
  globalThis.localStorage = {
    getItem(key) { return mem.has(key) ? mem.get(key) : null; },
    setItem(key, value) { mem.set(key, String(value)); },
    removeItem(key) { mem.delete(key); },
  };
}
if (typeof globalThis.document === 'undefined') {
  const el = () => ({
    classList: { add() {}, remove() {}, toggle() {}, contains() { return false; } },
    style: {},
    appendChild() {},
    setAttribute() {},
    addEventListener() {},
    removeEventListener() {},
    querySelector() { return null; },
    querySelectorAll() { return []; },
    innerHTML: '',
    textContent: '',
  });
  globalThis.document = {
    createElement: el,
    getElementById() { return null; },
    querySelector() { return null; },
    querySelectorAll() { return []; },
    addEventListener() {},
    removeEventListener() {},
    body: el(),
    documentElement: el(),
  };
}

const { GAME_VERSION, SCHEMA_VERSION } = await import(pathToFileURL(join(root, 'src/version.js')));
const { GameState, GAME_PHASES, TURN_PHASES, TECHNOLOGIES } = await import(pathToFileURL(join(root, 'src/state/gameState.js')));
const { BATTLE_SPHERE_GROUPS, battleSphereResearchIds } = await import(pathToFileURL(join(root, 'src/state/battleSphere.js')));
const { researchableTechIds, resolveTechInfo } = await import(pathToFileURL(join(root, 'src/state/radioDeception.js')));
const { factoryOutput } = await import(pathToFileURL(join(root, 'src/state/strategicBombing.js')));
const { applyTerritoryCapture } = await import(pathToFileURL(join(root, 'src/state/combatFinalize.js')));
const { sharedMoveDestinations } = await import(pathToFileURL(join(root, 'src/state/combatMoveEligibility.js')));
const { cargoSelectionFits, largeTransportRefusal, transportCargoLimits } = await import(pathToFileURL(join(root, 'src/state/techStats.js')));
const { promptCityState } = await import(pathToFileURL(join(root, 'src/ui/cityStatePrompt.js')));
const { AIController } = await import(pathToFileURL(join(root, 'src/ai/aiController.js')));

const unitDefs = JSON.parse(readFileSync(join(root, 'data/units.json'), 'utf8'));
const STAMP = 'V2.81.57-unified.100';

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

function permutations(list) {
  if (list.length <= 1) return [list.slice()];
  const out = [];
  for (let i = 0; i < list.length; i += 1) {
    const rest = permutations(list.slice(0, i).concat(list.slice(i + 1)));
    for (const tail of rest) out.push([list[i], ...tail]);
  }
  return out;
}

function loadAll(gs, owner, types) {
  let cargo = [];
  for (const type of types) {
    if (!gs._canLoadOnTransport(cargo, type, owner)) return false;
    cargo = cargo.concat([{ type, owner }]);
  }
  return true;
}

const LAND = [
  { name: 'Home', isWater: false, connections: ['Sea'], production: 8 },
  { name: 'Coast', isWater: false, connections: ['Sea'], production: 3 },
  { name: 'Poor', isWater: false, connections: ['Sea'], production: 1 },
  { name: 'Sea', isWater: true, connections: ['Home', 'Coast', 'Poor', 'EnemyLand'], production: 0 },
  { name: 'EnemyLand', isWater: false, connections: ['Sea'], production: 2 },
];

function board({ techs = [], techSet = 'battleSphere', ai = false } = {}) {
  const gs = new GameState({ risk: { factions: [] } }, LAND, []);
  quiet(gs);
  gs.players = [
    { id: 'usa', name: 'Bastion <i>', isAI: ai, color: '#2244aa' },
    { id: 'ger', name: 'Germany <b>', isAI: false, color: '#882222' },
  ];
  gs.currentPlayerIndex = 0;
  gs.phase = GAME_PHASES.PLAYING;
  gs.turnPhase = TURN_PHASES.NON_COMBAT_MOVE;
  gs.round = 2;
  gs.gameOptions = { techSet, chooseTechnology: false, landBridges: false };
  gs.playerState = {
    usa: { ipcs: 40, hasPlacedCapital: true, capitalTerritory: 'Home' },
    ger: { ipcs: 20, hasPlacedCapital: true, capitalTerritory: 'EnemyLand' },
  };
  gs.playerTechs = {
    usa: { techTokens: 0, unlockedTechs: techs.slice() },
    ger: { techTokens: 0, unlockedTechs: [] },
  };
  gs.territoryState = {};
  gs.units = {};
  for (const row of LAND) {
    const owner = row.name === 'EnemyLand' ? 'ger' : (row.isWater ? null : 'usa');
    gs.territoryState[row.name] = { owner, isCapital: row.name === 'Home' || row.name === 'EnemyLand' };
    gs.units[row.name] = [];
  }
  gs.unitDefs = unitDefs;
  gs._unitDefs = unitDefs;
  gs.turnEvents = [];
  gs.factoriesAtTurnStart = new Set(['Home']);
  gs.friendlyTerritoriesAtTurnStart = new Set(['Home', 'Coast', 'Poor']);
  gs.units.Home.push({ type: 'factory', quantity: 1, owner: 'usa' });
  return gs;
}

console.log('=== stamp and groups ===');
{
  const html = readFileSync(join(root, 'index.html'), 'utf8');
  const versionFile = readFileSync(join(root, 'src/version.js'), 'utf8');
  const source = readFileSync(join(root, 'src/state/battleSphere.js'), 'utf8');
  check('display stamp is V2.81.57-unified.100', GAME_VERSION === STAMP);
  check('schema stays 12', SCHEMA_VERSION === 12);
  check('index.html pins .97', [
    `name="tr-game-version" content="${STAMP}"`,
    `window.__TR_GAME_VERSION = '${STAMP}'`,
    `var LOCKED = '${STAMP}'`,
    `style.css?v=${STAMP}`,
    `src/main.js?v=${STAMP}`,
  ].every((pin) => html.includes(pin)));
  check('no .90 pin remains', !html.includes('unified.90') && !versionFile.includes("GAME_VERSION = 'V2.81.57-unified.90'"));
  check('no .91 pin remains', !html.includes('unified.91') && !versionFile.includes('unified.91'));
  const byId = Object.fromEntries(BATTLE_SPHERE_GROUPS.map((group) => [group.id, group.techIds.slice()]));
  check('Air lists Paratroopers',
    JSON.stringify(byId.air) === JSON.stringify(['longRangeAircraft', 'jets', 'heavyBombers', 'radar', 'paratroopers']));
  check('Land lists Partisans', JSON.stringify(byId.land) === JSON.stringify(['advancedArtillery', 'mobileArtillery', 'partisans']));
  check('Naval is Super Subs, Advanced Naval Range, Expanded Carriers, Large Transports',
    JSON.stringify(byId.naval) === JSON.stringify(['superSubs', 'advancedNavalRange', 'cruiserTransports', 'expandedCarriers', 'largeTransports']));
  check('Cruiser Transports is live',
    /'cruiserTransports'/.test(source) && !/\/\/ 'cruiserTransports'/.test(source) && byId.naval.includes('cruiserTransports'));
  check('Economy is the .90 list plus City State',
    JSON.stringify(byId.economy) === JSON.stringify([
      'industrialTech', 'warBonds', 'increasedProduction', 'cityState', 'convoyBlockades', 'industrialEspionage',
    ]));
  check('Paratroopers, Partisans, and Cruiser Transports are live',
    /'paratroopers'/.test(source) && !/\/\/ 'paratroopers'/.test(source)
    && /'partisans'/.test(source) && !/\/\/ 'partisans'/.test(source)
    && /'cruiserTransports'/.test(source) && !/\/\/ 'cruiserTransports'/.test(source));
  const live = battleSphereResearchIds();
  check('live research matches the groups', live.includes('largeTransports') && live.includes('cityState')
    && live.includes('paratroopers') && live.includes('partisans')
    && live.includes('cruiserTransports'));
  const sphere = researchableTechIds(Object.keys(TECHNOLOGIES), { techSet: 'battleSphere' });
  const classic = researchableTechIds(Object.keys(TECHNOLOGIES), { techSet: 'classic' });
  const expanded = researchableTechIds(Object.keys(TECHNOLOGIES), { techSet: 'expanded' });
  check('Battle Sphere can research both new techs', sphere.includes('largeTransports') && sphere.includes('cityState'));
  check('Classic and Expanded cannot', !classic.includes('largeTransports') && !classic.includes('cityState')
    && !expanded.includes('largeTransports') && !expanded.includes('cityState'));
  check('each new tech has a one-line description', ['largeTransports', 'cityState'].every((id) => {
    const info = resolveTechInfo(id, TECHNOLOGIES, { techSet: 'battleSphere' });
    return info?.name && info.description && !info.description.includes('\n') && !/[<>]/.test(info.description);
  }));
  check('unit costs are unchanged', unitDefs.transport.cost === 7 && unitDefs.infantry.cost === 3 && unitDefs.armour.cost === 6);
}

console.log('=== large transports cargo ===');
{
  const allowed = [
    ['infantry', 'infantry', 'infantry'],
    ['infantry', 'armour', 'artillery'],
    ['infantry', 'infantry', 'armour'],
    ['infantry', 'aaGun', 'armour'],
  ];
  const refused = [
    ['armour', 'armour', 'armour'],
    ['artillery', 'artillery', 'artillery'],
    ['aaGun', 'aaGun', 'aaGun'],
    ['armour', 'armour', 'artillery'],
  ];
  const gs = board({ techs: ['largeTransports'] });
  for (const types of allowed) {
    const orders = permutations(types);
    check(`${types.join('+')} loads in every order`, orders.every((order) => loadAll(gs, 'usa', order)));
  }
  for (const types of refused) {
    const orders = permutations(types);
    check(`${types.join('+')} is refused in every order`, orders.every((order) => !loadAll(gs, 'usa', order)));
  }
  check('three infantry load', loadAll(gs, 'usa', ['infantry', 'infantry', 'infantry']));
  let cargo = [
    { type: 'infantry', owner: 'usa' },
    { type: 'infantry', owner: 'usa' },
    { type: 'infantry', owner: 'usa' },
  ];
  check('a fourth unit is refused', gs._canLoadOnTransport(cargo, 'infantry', 'usa') === false);
  check('two non-infantry still load', loadAll(gs, 'usa', ['armour', 'artillery']));
  const plain = board({ techs: [] });
  check('without the tech a third infantry is refused', !loadAll(plain, 'usa', ['infantry', 'infantry', 'infantry']));
  check('without the tech two tanks are refused', !loadAll(plain, 'usa', ['armour', 'armour']));
  check('without the tech infantry plus a tank still loads', loadAll(plain, 'usa', ['infantry', 'armour']));
  const classic = board({ techSet: 'classic' });
  check('Classic cannot unlock Large Transports', classic.unlockTech('usa', 'largeTransports') === false);
  check('Classic cargo stays at 2', !loadAll(classic, 'usa', ['infantry', 'infantry', 'infantry']));
  const expanded = board({ techSet: 'expanded' });
  check('Expanded cannot unlock City State', expanded.unlockTech('usa', 'cityState') === false);
  const other = board({ techs: [] });
  other.playerTechs.ger.unlockedTechs = ['largeTransports'];
  check('another player\'s tech does not raise your transport', !loadAll(other, 'usa', ['infantry', 'infantry', 'infantry']));
  check('the owner\'s tech does raise that owner', loadAll(other, 'ger', ['infantry', 'infantry', 'infantry']));
}

console.log('=== placement, movement, split, unload ===');
{
  const gs = board({ techs: ['largeTransports'] });
  gs.phase = GAME_PHASES.UNIT_PLACEMENT;
  gs.unitsPlacedThisRound = 0;
  gs.unitsToPlace = {
    usa: [
      { type: 'infantry', quantity: 4 },
      { type: 'armour', quantity: 1 },
    ],
  };
  gs.units.Sea.push({ type: 'transport', quantity: 1, owner: 'usa', id: 't1', cargo: [] });
  const a = gs.placeInitialUnit('Sea', 'infantry', unitDefs);
  const b = gs.placeInitialUnit('Sea', 'armour', unitDefs);
  const c = gs.placeInitialUnit('Sea', 'infantry', unitDefs);
  const ship = gs.units.Sea.find((unit) => unit.id === 't1');
  check('setup placement puts three units on the transport', a.success && b.success && c.success && ship.cargo.length === 3, { a, b, c, cargo: ship?.cargo });
  const fourth = gs.placeInitialUnit('Sea', 'infantry', unitDefs);
  check('setup placement refuses a fourth unit', fourth.success === false, fourth.error);

  const mob = board({ techs: ['largeTransports'] });
  mob.turnPhase = TURN_PHASES.MOBILIZE;
  mob.pendingPurchases = [{ type: 'infantry', quantity: 1, owner: 'usa', cost: 3 }];
  mob.units.Sea.push({ type: 'transport', quantity: 1, owner: 'usa', id: 't1', cargo: [] });
  const refusedMob = mob.mobilizeUnit('infantry', 'Sea', unitDefs);
  check('mobilize does not place land units onto a transport', refusedMob.success === false, refusedMob.error);

  function sail(phase, types) {
    const move = board({ techs: ['largeTransports'] });
    move.turnPhase = phase;
    move.units.Home.push({ type: 'infantry', quantity: 4, owner: 'usa' });
    move.units.Home.push({ type: 'armour', quantity: 3, owner: 'usa' });
    move.units.Home.push({ type: 'artillery', quantity: 3, owner: 'usa' });
    move.units.Home.push({ type: 'aaGun', quantity: 3, owner: 'usa' });
    move.units.Sea.push({ type: 'transport', quantity: 1, owner: 'usa', id: 'hull', cargo: [] });
    const units = types.map((type) => ({ type, quantity: 1 }));
    const result = move.moveUnits('Home', 'Sea', units, unitDefs);
    const hull = (move.units.Sea || []).find((unit) => unit.type === 'transport' && unit.owner === 'usa');
    return { result, cargo: hull?.cargo || [] };
  }
  const combat = sail(TURN_PHASES.COMBAT_MOVE, ['infantry', 'armour', 'artillery']);
  check('combat move loads infantry, tank, and artillery', combat.result.success === true && combat.cargo.length === 3, combat.result.error);
  const refused = sail(TURN_PHASES.NON_COMBAT_MOVE, ['armour', 'armour', 'artillery']);
  check('non-combat refuses tank, tank, artillery', refused.result.success === false && refused.cargo.length === 0, refused.result.error);
  const ncm = sail(TURN_PHASES.NON_COMBAT_MOVE, ['infantry', 'infantry', 'infantry']);
  check('non-combat loads three infantry', ncm.result.success === true && ncm.cargo.length === 3, ncm.result.error);

  const split = board({ techs: ['largeTransports'] });
  split.units.Sea.push({
    type: 'transport',
    quantity: 2,
    owner: 'usa',
    cargo: [
      { type: 'infantry', owner: 'usa' },
      { type: 'infantry', owner: 'usa' },
      { type: 'infantry', owner: 'usa' },
    ],
  });
  const hull = split._individualizeShip('Sea', 'transport', 'usa');
  check('individualising a grouped stack gives one hull 3 infantry', hull?.cargo?.length === 3, hull?.cargo?.length);

  const drop = board({ techs: ['largeTransports'] });
  drop.turnPhase = TURN_PHASES.COMBAT_MOVE;
  drop.units.Sea.push({
    type: 'transport',
    quantity: 1,
    owner: 'usa',
    id: 'drop',
    cargo: [],
  });
  const transport = drop.units.Sea[0];
  const loaded = ['infantry', 'armour', 'artillery'].every((type) => {
    if (!drop._canLoadOnTransport(transport.cargo, type, 'usa')) return false;
    transport.cargo.push({ type, owner: 'usa' });
    return true;
  });
  const unloaded = drop.unloadTransport('Sea', 0, 'EnemyLand');
  const ashore = (drop.units.EnemyLand || []).reduce((sum, unit) => sum + (Number(unit.quantity) || 0), 0);
  check('amphibious unload lands all 3', loaded && unloaded.success === true && ashore === 3, { loaded, unloaded, ashore });
}

console.log('=== destination list matches the cargo set ===');
{
  function namesFor(techs, picked) {
    const gs = board({ techs });
    gs.turnPhase = TURN_PHASES.NON_COMBAT_MOVE;
    gs.units.Home.push({ type: 'armour', quantity: 2, owner: 'usa' });
    gs.units.Home.push({ type: 'artillery', quantity: 1, owner: 'usa' });
    gs.units.Home.push({ type: 'infantry', quantity: 1, owner: 'usa' });
    gs.units.Sea.push({ type: 'transport', quantity: 1, owner: 'usa', id: 'hull', cargo: [] });
    return sharedMoveDestinations(gs, 'Home', picked, unitDefs).map((row) => row.name);
  }
  const illegal = namesFor(['largeTransports'], { armour: 2, artillery: 1 });
  const legal = namesFor(['largeTransports'], { infantry: 1, armour: 1, artillery: 1 });
  check('two tanks and artillery are not offered a transport sea', !illegal.includes('Sea'), illegal);
  check('infantry, tank, and artillery are offered the transport sea', legal.includes('Sea'), legal);
  const plainIllegal = namesFor([], { armour: 1, artillery: 1 });
  const plainLegal = namesFor([], { infantry: 1, armour: 1 });
  check('without the tech a tank and artillery are not offered', !plainIllegal.includes('Sea'), plainIllegal);
  check('without the tech infantry and a tank are offered', plainLegal.includes('Sea'), plainLegal);
  const shown = board({ techs: ['largeTransports'] });
  shown.units.Sea.push({ type: 'transport', quantity: 1, owner: 'usa', cargo: [] });
  check('the refusal line names the three-unit rule',
    largeTransportRefusal(shown, 'Home', { armour: 2, artillery: 1 }, unitDefs, 'Sea')
      === 'Transports carry 3 units, and one must be infantry');

  const fleet = board({ techs: ['largeTransports'] });
  const twoHulls = [
    { type: 'transport', owner: 'usa', quantity: 1, id: 'a', cargo: [] },
    { type: 'transport', owner: 'usa', quantity: 1, id: 'b', cargo: [] },
  ];
  const six = ['infantry', 'infantry', 'infantry', 'armour', 'armour', 'armour'];
  check('three infantry and three tanks fit two large transports',
    cargoSelectionFits(twoHulls, six, () => transportCargoLimits(fleet, 'usa')));

  const group = board({ techs: ['largeTransports'] });
  group.turnPhase = TURN_PHASES.NON_COMBAT_MOVE;
  group.territoryByName.Next = { name: 'Next', isWater: true, connections: ['Sea'], production: 0 };
  group.territoryByName.Sea.connections = [...(group.territoryByName.Sea.connections || []), 'Next'];
  group.units.Sea.push({
    type: 'transport',
    quantity: 2,
    owner: 'usa',
    cargo: Array.from({ length: 6 }, () => ({ type: 'infantry', owner: 'usa' })),
  });
  const moved = group.moveUnits('Sea', 'Next', [{ type: 'transport', quantity: 1 }], unitDefs);
  const arrived = (group.units.Next || []).find((unit) => unit.type === 'transport');
  check('moving one hull of a loaded group carries 3', moved.success === true && arrived?.cargo?.length === 3, {
    error: moved.error,
    cargo: arrived?.cargo?.length,
  });
}

console.log('=== AI ferry loads 3 ===');
{
  const gs = board({ techs: ['largeTransports'], ai: true });
  gs.turnPhase = TURN_PHASES.COMBAT_MOVE;
  gs.units.Home.push({ type: 'infantry', quantity: 4, owner: 'usa' });
  gs.units.Sea.push({ type: 'transport', quantity: 1, owner: 'usa', id: 'ferry', cargo: [], moved: false });
  const ai = new AIController();
  ai.gameState = gs;
  ai.unitDefs = unitDefs;
  ai.skipMode = true;
  ai._delay = async () => {};
  ai._logMove = () => {};
  await ai._projectIslandNavy(gs.currentPlayer, 'combat');
  const hull = (gs.units.Sea || []).find((unit) => unit.type === 'transport' && unit.owner === 'usa');
  check('the AI load plan puts 3 infantry on the transport', (hull?.cargo || []).length === 3, hull?.cargo);
}

console.log('=== city state ===');
{
  const gs = board();
  gs.turnPhase = TURN_PHASES.DEVELOP_TECH;
  gs.playerTechs.usa.unlockedTechs = [];
  const granted = gs.unlockTech('usa', 'cityState', { territory: 'Coast' });
  check('the human grant writes the territory in the same unlock', granted === true);
  check('cityStateTerritory names Coast', gs.playerState.usa.cityStateTerritory === 'Coast');
  const units = gs.units.Coast;
  check('Coast gained one factory and one AA gun',
    units.some((unit) => unit.type === 'factory' && unit.owner === 'usa')
    && units.some((unit) => unit.type === 'aaGun' && unit.owner === 'usa' && unit.quantity === 1));
  check('the log line names the territory',
    (gs.turnEvents || []).some((ev) => ev.message === 'City State: Coast (factory + AA gun)'));
  check('IPC is half the capital value', gs.getEffectiveIpc('Coast') === 5 && gs.incomePayout('usa').lines.some((row) => row.name === 'Coast' && row.ipc === 5));
  check('factory capacity is half the capital output',
    gs.getFactoryCapacity('Coast') === 10 && factoryOutput(gs, 'Coast', 'usa') === 10);
  gs.playerTechs.usa.unlockedTechs.push('increasedProduction');
  check('Increased Production makes the city state 15',
    gs.getFactoryCapacity('Coast') === 15 && factoryOutput(gs, 'Coast', 'usa') === 15);
  gs.turnPhase = TURN_PHASES.MOBILIZE;
  gs.pendingPurchases = [{ type: 'infantry', quantity: 1, owner: 'usa', cost: 3 }];
  const sameTurn = gs.mobilizeUnit('infantry', 'Coast', unitDefs);
  check('the new factory cannot place on the turn it was gained', sameTurn.success === false);
  gs.factoriesAtTurnStart = new Set(['Home', 'Coast']);
  const nextTurn = gs.mobilizeUnit('infantry', 'Coast', unitDefs);
  check('the factory can place on a later turn', nextTurn.success === true);

  applyTerritoryCapture(gs, 'Coast', { playerId: 'ger', previousOwner: 'usa' });
  check('a captor keeps the city state IPC',
    gs.getEffectiveIpc('Coast') === 5
    && gs.incomePayout('ger').lines.some((row) => row.name === 'Coast' && row.ipc === 5));
  check('a captor gets normal factory capacity', gs.getFactoryCapacity('Coast') === 5 && factoryOutput(gs, 'Coast', 'ger') === 5);
  applyTerritoryCapture(gs, 'Coast', { playerId: 'usa', previousOwner: 'ger' });
  check('recapture restores the city state', gs.getEffectiveIpc('Coast') === 5 && gs.getFactoryCapacity('Coast') === 15);

  const again = gs.confirmCityState('usa', 'Poor');
  const aa = gs.units.Coast.filter((unit) => unit.type === 'aaGun' && unit.owner === 'usa')
    .reduce((sum, unit) => sum + (Number(unit.quantity) || 0), 0);
  check('a second confirm does not grant another AA gun', again.already === true && aa === 1);

  const empty = board();
  empty.territoryState.Coast.owner = 'ger';
  empty.territoryState.Poor.owner = 'ger';
  empty.playerTechs.usa.unlockedTechs = [];
  empty.unlockTech('usa', 'cityState');
  check('no eligible territory still owns the tech and says so',
    empty.hasTech('usa', 'cityState')
    && !empty.playerState.usa.cityStateTerritory
    && (empty.turnEvents || []).some((ev) => ev.message === 'City State: no eligible territory'));

  const existing = board();
  existing.units.Coast.push({ type: 'factory', quantity: 1, owner: 'usa' });
  existing.playerTechs.usa.unlockedTechs = [];
  existing.unlockTech('usa', 'cityState', { territory: 'Coast' });
  const factories = existing.units.Coast.filter((unit) => unit.type === 'factory');
  check('an existing factory is not duplicated', factories.length === 1 && factories[0].quantity === 1);
  check('the AA gun is still granted', existing.units.Coast.some((unit) => unit.type === 'aaGun'));

  const saved = board();
  saved.playerTechs.usa.unlockedTechs = ['cityState'];
  const raw = saved.toJSON();
  delete raw.playerState.usa.cityStateTerritory;
  const loaded = new GameState({ risk: { factions: [] } }, LAND, []);
  quiet(loaded);
  loaded.loadFromJSON(raw);
  check('an old save without the field loads', loaded.playerState.usa.cityStateTerritory == null);
  check('Coast keeps its map IPC when the field is missing', loaded.getEffectiveIpc('Coast') === 3);
}

console.log('=== AI ===');
{
  const gs = board({ ai: true });
  gs.turnPhase = TURN_PHASES.DEVELOP_TECH;
  gs.playerTechs.usa.unlockedTechs = [];
  gs.unlockTech('usa', 'cityState');
  check('the AI auto-picks the highest map IPC', gs.playerState.usa.cityStateTerritory === 'Coast');
  check('the AI grant logged the territory',
    (gs.turnEvents || []).some((ev) => ev.message === 'City State: Coast (factory + AA gun)'));
  gs.turnPhase = TURN_PHASES.PURCHASE;
  gs.playerState.usa.ipcs = 30;
  const ai = new AIController();
  ai.gameState = gs;
  ai.unitDefs = unitDefs;
  ai.skipMode = true;
  ai._delay = async () => {};
  const illegal = [];
  const orig = gs.mobilizeUnit.bind(gs);
  gs.mobilizeUnit = (...args) => {
    const result = orig(...args);
    if (result?.success) {
      const where = args[1];
      const limit = gs.getFactoryPlacementLimit(where, 'usa');
      if (limit != null && where === 'Coast' && !gs.factoriesAtTurnStart.has('Coast')) {
        illegal.push('placed at the new city state');
      }
    }
    return result;
  };
  let crashed = null;
  let steps = 0;
  const start = gs.currentPlayer.id;
  try {
    while (gs.currentPlayer?.id === start && gs.phase === GAME_PHASES.PLAYING && steps < 8) {
      await ai._processAITurn(null, gs.currentPlayer);
      steps += 1;
    }
  } catch (err) {
    crashed = err;
  }
  check('the AI finishes a turn without throwing', !crashed && gs.currentPlayer?.id !== start, crashed?.stack || `${gs.phase} ${gs.turnPhase} steps=${steps}`);
  check('the AI does not place at the new factory', illegal.length === 0, illegal);
}

console.log('=== city state picker ===');
{
  const gs = board();
  const made = [];
  function el(tag) {
    const node = {
      tag,
      className: '',
      textContent: '',
      disabled: false,
      children: [],
      attrs: {},
      listeners: {},
      style: {},
      classList: { add() {}, remove() {}, contains() { return false; } },
      setAttribute(key, value) { this.attrs[key] = value; },
      appendChild(child) { this.children.push(child); return child; },
      addEventListener(type, fn) { this.listeners[type] = fn; },
      removeEventListener() {},
      focus() {},
      remove() { this.removed = true; },
    };
    made.push(node);
    return node;
  }
  const previous = globalThis.document;
  const doc = {
    body: el('body'),
    documentElement: {
      classList: {
        _on: new Set(),
        add(name) { this._on.add(name); },
        remove(name) { this._on.delete(name); },
        contains(name) { return this._on.has(name); },
      },
    },
    activeElement: null,
    createElement: el,
    addEventListener(type, fn) { this.listeners[type] = fn; },
    removeEventListener() {},
    listeners: {},
  };
  doc.body.appendChild = (child) => { doc.body.children.push(child); return child; };
  globalThis.document = doc;
  doc.documentElement.classList.add('mobile-shell');
  const phone = promptCityState(gs);
  const phoneRoot = made.find((node) => String(node.className).includes('tr-city-state'));
  check('a phone opens a bottom sheet', String(phoneRoot?.className).includes('tr-confirm--sheet'));
  const button = made.find((node) => node.attrs?.['data-city-state-territory'] === 'Coast');
  check('the territory name is text', button?.textContent === 'Coast · 3 IPC' && button.innerHTML == null, button?.textContent);
  check('the choice is a 44px control', String(button?.className).includes('tr-confirm-btn'));
  button.listeners.click();
  check('picking a territory resolves its name', await phone === 'Coast');
  doc.documentElement.classList.remove('mobile-shell');
  made.length = 0;
  const desk = promptCityState(gs);
  const deskRoot = made.find((node) => String(node.className).includes('tr-city-state'));
  check('desktop opens a dialog', String(deskRoot?.className).includes('tr-confirm--dialog'));
  const backdrop = made.find((node) => node.className === 'tr-confirm-backdrop');
  backdrop.listeners.click();
  check('closing the picker does not choose', await desk === null);
  globalThis.document = previous;
}

if (failures) {
  console.error(`\n${failures} failed`);
  process.exit(1);
}
console.log('\nAll unified.91 Large Transports and City State checks passed');

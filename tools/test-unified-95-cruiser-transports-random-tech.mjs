// V2.81.57-unified.95 — Cruiser Transports and Start with Random Tech.
// Run: node tools/test-unified-95-cruiser-transports-random-tech.mjs

import { readFileSync } from 'fs';
import { dirname, join } from 'path';
import { fileURLToPath, pathToFileURL } from 'url';

globalThis.localStorage ??= { getItem() { return null; }, setItem() {}, removeItem() {} };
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

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const { GAME_VERSION, SCHEMA_VERSION } = await import(pathToFileURL(join(root, 'src/version.js')).href);
const {
  GameState,
  GAME_PHASES,
  TURN_PHASES,
  TECHNOLOGIES,
} = await import(pathToFileURL(join(root, 'src/state/gameState.js')).href);
const { researchableTechIds, resolveTechInfo } = await import(pathToFileURL(join(root, 'src/state/radioDeception.js')).href);
const { battleSphereResearchIds } = await import(pathToFileURL(join(root, 'src/state/battleSphere.js')).href);
const { renderGameOptionsPanel } = await import(pathToFileURL(join(root, 'src/ui/gameOptionsPanel.js')).href);
const { PlayerPanel } = await import(pathToFileURL(join(root, 'src/ui/playerPanel.js')).href);
const { AIController } = await import(pathToFileURL(join(root, 'src/ai/aiController.js')).href);
const unitDefs = JSON.parse(readFileSync(join(root, 'data/units.json'), 'utf8'));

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
  { name: 'Near', isWater: true, connections: ['Home', 'Other', 'Enemy', 'Hostile'] },
  { name: 'Hostile', isWater: true, connections: ['Near', 'Far'] },
  { name: 'Far', isWater: true, connections: ['Hostile', 'FarLand'] },
  { name: 'FarLand', isWater: false, connections: ['Far'] },
];

function board() {
  return TERRITORIES.map((row) => ({ ...row, connections: row.connections.slice() }));
}

function quiet(gs) {
  gs._notify = () => {};
  gs.autoSave = () => {};
}

function makeGs({ tech = true, large = false, mech = false } = {}) {
  const gs = new GameState({ risk: { factions: [] } }, board(), []);
  quiet(gs);
  gs.players = [
    { id: 'Germans', name: 'Robert', isAI: false },
    { id: 'British', name: 'British Easy AI', isAI: true },
  ];
  gs.currentPlayerIndex = 0;
  gs.phase = GAME_PHASES.PLAYING;
  gs.turnPhase = TURN_PHASES.NON_COMBAT_MOVE;
  gs.round = 1;
  gs.gameOptions = {
    techSet: 'battleSphere',
    mechanizedInfantry: mech,
    startWithRandomTech: false,
  };
  gs.playerState = {
    Germans: { ipcs: 40, capitalTerritory: 'Home', hasPlacedCapital: true },
    British: { ipcs: 40, capitalTerritory: 'Enemy', hasPlacedCapital: true },
  };
  gs.playerTechs = {
    Germans: { techTokens: 0, unlockedTechs: tech ? ['cruiserTransports'] : [] },
    British: { techTokens: 0, unlockedTechs: [] },
  };
  if (large) gs.playerTechs.Germans.unlockedTechs.push('largeTransports');
  gs.territoryState = {
    Home: { owner: 'Germans', isCapital: true },
    Other: { owner: 'Germans' },
    Enemy: { owner: 'British', isCapital: true },
    FarLand: { owner: 'British' },
  };
  gs.friendlyTerritoriesAtTurnStart = new Set(['Home', 'Other']);
  gs.factoriesAtTurnStart = new Set(['Home']);
  gs.units = {
    Home: [{ type: 'infantry', quantity: 4, owner: 'Germans' }],
    Near: [{ type: 'cruiser', quantity: 1, owner: 'Germans' }],
    Enemy: [{ type: 'infantry', quantity: 1, owner: 'British' }],
  };
  gs.turnEvents = [];
  gs.unitDefs = unitDefs;
  gs._unitDefs = unitDefs;
  return gs;
}

function cargoOf(gs, type = 'cruiser') {
  return (gs.units.Near || []).find((unit) => unit.type === type && unit.owner === 'Germans');
}

function loadOne(gs, unitType) {
  gs.units.Home = [{ type: unitType, quantity: 2, owner: 'Germans' }];
  return gs.moveUnits('Home', 'Near', [{ type: unitType, quantity: 1 }], unitDefs);
}

console.log('=== stamp ===');
{
  const html = readFileSync(join(root, 'index.html'), 'utf8');
  const versionFile = readFileSync(join(root, 'src/version.js'), 'utf8');
  check('display stamp is V2.81.57-unified.95', GAME_VERSION === 'V2.81.57-unified.95');
  check('schema stays 12', SCHEMA_VERSION === 12);
  check('index.html pins .95', [
    'name="tr-game-version" content="V2.81.57-unified.95"',
    "window.__TR_GAME_VERSION = 'V2.81.57-unified.95'",
    "var LOCKED = 'V2.81.57-unified.95'",
    'style.css?v=V2.81.57-unified.95',
    'src/main.js?v=V2.81.57-unified.95',
  ].every((pin) => html.includes(pin)));
  check('no .94 pin remains', !html.includes('unified.94') && !versionFile.includes('unified.94'));
  const live = battleSphereResearchIds();
  check('Cruiser Transports is researchable in Battle Sphere only',
    live.includes('cruiserTransports')
    && researchableTechIds(Object.keys(TECHNOLOGIES), { techSet: 'battleSphere' }).includes('cruiserTransports')
    && !researchableTechIds(Object.keys(TECHNOLOGIES), { techSet: 'classic' }).includes('cruiserTransports')
    && !researchableTechIds(Object.keys(TECHNOLOGIES), { techSet: 'expanded' }).includes('cruiserTransports'));
  const info = resolveTechInfo('cruiserTransports', TECHNOLOGIES, { techSet: 'battleSphere' });
  check('one-line tech description',
    info?.name === 'Cruiser Transports'
    && info.description === 'Each cruiser carries 1 ground unit'
    && !info.description.includes('\n')
    && !/[<>]/.test(info.description));
  check('unit costs and cruiser stats are unchanged',
    unitDefs.cruiser.cost === 12 && unitDefs.cruiser.attack === 3 && unitDefs.cruiser.defense === 3
    && unitDefs.transport.cost === 7 && unitDefs.infantry.cost === 3 && unitDefs.armour.cost === 6);
}

console.log('=== load one ground unit ===');
{
  const types = ['infantry', 'mechanizedInfantry', 'armour', 'artillery', 'aaGun'];
  for (const unitType of types) {
    const gs = makeGs({ mech: unitType === 'mechanizedInfantry' });
    const loaded = loadOne(gs, unitType);
    const hull = cargoOf(gs);
    check(`${unitType} loads onto the owner's cruiser`,
      loaded.success === true && hull?.cargo?.length === 1 && hull.cargo[0].type === unitType,
      loaded);
    const second = gs.moveUnits('Home', 'Near', [{ type: unitType, quantity: 1 }], unitDefs);
    check(`a second ${unitType} is refused`,
      second.success === false && hull.cargo.length === 1, second);
  }
  const plain = makeGs({ tech: false });
  const refused = loadOne(plain, 'infantry');
  check('a cruiser without the technology refuses cargo',
    refused.success === false && !(cargoOf(plain)?.cargo || []).length, refused);
  const both = makeGs({ large: true });
  loadOne(both, 'armour');
  const extra = both.moveUnits('Home', 'Near', [{ type: 'infantry', quantity: 1 }], unitDefs);
  check('Large Transports does not raise cruiser capacity',
    extra.success === false && cargoOf(both).cargo.length === 1, extra);
  both.units.Near.push({ type: 'transport', quantity: 1, owner: 'Germans' });
  both.units.Home = [
    { type: 'infantry', quantity: 2, owner: 'Germans' },
    { type: 'armour', quantity: 1, owner: 'Germans' },
  ];
  const onTransport = both.moveUnits('Home', 'Near', [
    { type: 'infantry', quantity: 2 },
    { type: 'armour', quantity: 1 },
  ], unitDefs);
  const ship = both.units.Near.find((unit) => unit.type === 'transport');
  check('Large Transports still lets that transport carry 3 while the cruiser stays at 1',
    onTransport.success === true && (ship?.cargo || []).length === 3 && cargoOf(both).cargo.length === 1,
    onTransport);
}

console.log('=== unload ===');
{
  const ncm = makeGs();
  loadOne(ncm, 'armour');
  const hull = cargoOf(ncm);
  const idx = ncm.units.Near.filter((unit) => unit.owner === 'Germans' && (unit.type === 'transport' || unit.type === 'cruiser')).indexOf(hull);
  const friendly = ncm.unloadSingleUnit('Near', idx, 'armour', 'Other');
  const landed = (ncm.units.Other || []).some((unit) => unit.type === 'armour' && unit.owner === 'Germans');
  check('non-combat unloads into a friendly territory',
    friendly.success === true && landed && !(cargoOf(ncm)?.cargo || []).length, friendly);

  const assault = makeGs();
  assault.turnPhase = TURN_PHASES.COMBAT_MOVE;
  loadOne(assault, 'armour');
  const cruiser = cargoOf(assault);
  const assaultIdx = assault.units.Near.filter((unit) => (
    unit.owner === 'Germans' && (unit.type === 'transport' || unit.type === 'cruiser')
  )).indexOf(cruiser);
  const landedAssault = assault.unloadSingleUnit('Near', assaultIdx, 'armour', 'Enemy');
  check('combat move unloads into an enemy territory as an amphibious assault',
    landedAssault.success === true
    && assault.amphibiousTerritories?.has('Enemy')
    && assault.amphibiousAssaultDetails?.Enemy?.seaZone === 'Near',
    landedAssault);

  const blocked = makeGs();
  loadOne(blocked, 'infantry');
  blocked.units.Hostile = [{ type: 'destroyer', quantity: 1, owner: 'British' }];
  const through = blocked.moveUnits('Near', 'Far', [{ type: 'cruiser', quantity: 1 }], unitDefs);
  const transport = makeGs({ tech: false });
  transport.units.Near = [{ type: 'transport', quantity: 1, owner: 'Germans', cargo: [{ type: 'infantry', owner: 'Germans' }] }];
  transport.units.Hostile = [{ type: 'destroyer', quantity: 1, owner: 'British' }];
  const transportThrough = transport.moveUnits('Near', 'Far', [{ type: 'transport', quantity: 1 }], unitDefs);
  check('a loaded cruiser cannot move through a hostile sea, same as a transport',
    through.success === false && transportThrough.success === false
    && cargoOf(blocked)?.cargo?.length === 1,
    { through, transportThrough });
  const farUnload = blocked.unloadSingleUnit('Near', 0, 'infantry', 'FarLand');
  check('that cruiser cannot unload beyond the hostile sea', farUnload.success === false, farUnload);

  const oneCoast = makeGs();
  loadOne(oneCoast, 'infantry');
  const firstCoast = oneCoast.unloadSingleUnit('Near', 0, 'infantry', 'Home');
  const secondCoast = oneCoast.unloadSingleUnit('Near', 0, 'infantry', 'Other');
  check('the one cruiser unit unloads to one territory',
    firstCoast.success === true && secondCoast.success === false
    && (oneCoast.units.Home || []).some((unit) => unit.type === 'infantry' && unit.owner === 'Germans' && unit.moved)
    && !(oneCoast.units.Other || []).some((unit) => unit.type === 'infantry' && unit.owner === 'Germans'),
    { firstCoast, secondCoast });
}

console.log('=== cruiser still fights ===');
{
  const gs = makeGs();
  const attackers = [{
    type: 'cruiser', quantity: 1, owner: 'Germans', id: 'cruiser_1',
    cargo: [{ type: 'armour', owner: 'Germans' }],
  }];
  const defenders = [{ type: 'submarine', quantity: 1, owner: 'British' }];
  gs._scrapUndefendedTransports(attackers, defenders, unitDefs);
  check('a loaded cruiser is not scrapped as a defenceless transport', attackers[0].quantity === 1);
  const seen = [];
  gs._rollDie = (meta) => {
    seen.push(meta);
    return 6;
  };
  gs._rollCombatWithRolls(attackers, 'attack', unitDefs);
  check('the cruiser still attacks at 3',
    seen.some((meta) => meta && meta.unit === 'cruiser' && meta.need === 3), seen);
  gs._rollDie = () => 1;
  gs._applyCasualtiesWithDamage(attackers, 1, unitDefs, true, {});
  const carried = (gs._pendingCarriedLosses || []).some((row) => row.type === 'armour' && row.owner === 'Germans');
  check('sinking the cruiser destroys its cargo',
    attackers[0].quantity === 0 && (!(attackers[0].cargo || []).length) && carried,
    { cargo: attackers[0].cargo, carried: gs._pendingCarriedLosses });

  const bomb = makeGs();
  loadOne(bomb, 'armour');
  bomb.turnPhase = TURN_PHASES.COMBAT_MOVE;
  bomb._rollDie = () => 1;
  const shot = bomb._calculateShoreBombardment('Enemy', 'Germans', unitDefs);
  check('a loaded cruiser can still shore bombard',
    shot.hits >= 1 && shot.rolls.some((row) => row.unit === 'cruiser' && row.hit), shot);
}

console.log('=== placement ===');
{
  const mobilize = makeGs();
  mobilize.turnPhase = TURN_PHASES.MOBILIZE;
  mobilize.pendingPurchases = [{ type: 'infantry', quantity: 1, owner: 'Germans', cost: 3 }];
  mobilize.units.Near = [{ type: 'cruiser', quantity: 1, owner: 'Germans', cargo: [], id: 'cruiser_new' }];
  const onCruiser = mobilize.mobilizeUnit('infantry', 'Near', unitDefs);
  const transportGame = makeGs({ tech: false });
  transportGame.turnPhase = TURN_PHASES.MOBILIZE;
  transportGame.pendingPurchases = [{ type: 'infantry', quantity: 1, owner: 'Germans', cost: 3 }];
  transportGame.units.Near = [{ type: 'transport', quantity: 1, owner: 'Germans', cargo: [] }];
  const onTransport = transportGame.mobilizeUnit('infantry', 'Near', unitDefs);
  check('Mobilize does not load onto a new cruiser, same as a new transport',
    onCruiser.success === false && onTransport.success === false, { onCruiser, onTransport });

  const setup = makeGs();
  setup.unitsToPlace = { Germans: [{ type: 'infantry', quantity: 2 }] };
  setup.units.Near = [{ type: 'cruiser', quantity: 1, owner: 'Germans' }];
  const placed = setup.placeInitialUnit('Near', 'infantry', unitDefs);
  const again = setup.placeInitialUnit('Near', 'infantry', unitDefs);
  const hull = cargoOf(setup);
  check('setup placement loads one infantry onto a cruiser and refuses a second',
    placed.success === true && again.success === false && hull?.cargo?.length === 1,
    { placed, again, cargo: hull?.cargo });
}

console.log('=== reload and AI ===');
{
  const gs = makeGs();
  loadOne(gs, 'armour');
  const raw = gs.toJSON();
  const peer = new GameState({ risk: { factions: [] } }, board(), []);
  quiet(peer);
  peer.loadFromJSON(raw);
  const hull = (peer.units.Near || []).find((unit) => unit.type === 'cruiser');
  check('a reload and a second peer keep the cruiser cargo',
    hull?.cargo?.length === 1 && hull.cargo[0].type === 'armour');

  const aiGame = makeGs();
  aiGame.players[0].isAI = true;
  aiGame.players[0].aiDifficulty = 'easy';
  aiGame.turnPhase = TURN_PHASES.DEVELOP_TECH;
  loadOne(aiGame, 'armour');
  const ai = new AIController();
  ai.gameState = aiGame;
  ai.unitDefs = unitDefs;
  ai.skipMode = true;
  ai._delay = async () => {};
  let crashed = null;
  let steps = 0;
  try {
    while (aiGame.currentPlayer?.id === 'Germans' && aiGame.phase === GAME_PHASES.PLAYING && steps < 8) {
      await ai._processAITurn(null, aiGame.currentPlayer);
      steps += 1;
    }
  } catch (err) {
    crashed = err;
  }
  const negative = Object.values(aiGame.units).some((stacks) => (
    (stacks || []).some((unit) => (Number(unit?.quantity) || 0) < 0)
  ));
  check('AI with Cruiser Transports finishes a turn',
    !crashed && aiGame.currentPlayer?.id !== 'Germans' && !negative,
    crashed?.stack || `${aiGame.phase} ${aiGame.turnPhase} steps=${steps}`);
}

console.log('=== Start with Random Tech ===');
{
  const offPanel = renderGameOptionsPanel(null);
  const onPanel = renderGameOptionsPanel({ startWithRandomTech: true, techSet: 'battleSphere' });
  check('the setup toggle is titled Start with Random Tech and defaults off',
    offPanel.includes('>Start with Random Tech<')
    && offPanel.includes('data-go="startWithRandomTech"')
    && offPanel.includes('aria-checked="false"'));
  check('the toggle can be on for Battle Sphere',
    onPanel.includes('aria-checked="true"') && onPanel.includes('>Start with Random Tech<'));

  function seated(techSet, on, name = 'Robert') {
    const gs = new GameState({ risk: { factions: [] } }, board(), []);
    quiet(gs);
    gs.players = [
      { id: 'Germans', name, isAI: false },
      { id: 'British', name: 'British Easy AI', isAI: true },
    ];
    gs.playerState = {
      Germans: { ipcs: 20, capitalTerritory: 'Home', hasPlacedCapital: true },
      British: { ipcs: 20, capitalTerritory: 'Enemy', hasPlacedCapital: true },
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
    gs.gameOptions = { techSet, startWithRandomTech: on, chooseTechnology: false };
    gs.phase = GAME_PHASES.CAPITAL_PLACEMENT;
    gs.turnEvents = [];
    let face = 0;
    const script = [1, 2, 3, 4, 5, 6];
    gs._rollDie = () => script[face++] ?? 1;
    return gs;
  }

  const quietStart = seated('battleSphere', false);
  quietStart._beginPlayFromPlacement();
  check('toggle off leaves turn 1 with no starting technology',
    quietStart.phase === GAME_PHASES.PLAYING
    && quietStart.playerTechs.Germans.unlockedTechs.length === 0
    && quietStart.playerTechs.British.unlockedTechs.length === 0
    && !quietStart.startingTechRolled
    && !(quietStart.turnEvents || []).some((ev) => ev.starting === true));

  for (const techSet of ['classic', 'expanded', 'battleSphere']) {
    const gs = seated(techSet, true, techSet === 'classic' ? '<img src=x onerror=alert(1)>' : 'Robert');
    gs._beginPlayFromPlacement();
    const pool = researchableTechIds(Object.keys(TECHNOLOGIES), gs.gameOptions);
    const german = gs.playerTechs.Germans.unlockedTechs;
    const british = gs.playerTechs.British.unlockedTechs;
    const lines = (gs.turnEvents || []).filter((ev) => ev.starting === true);
    check(`${techSet} gives each player one technology from that set`,
      gs.startingTechRolled === true
      && german.length === 1 && pool.includes(german[0])
      && british.length === 1 && pool.includes(british[0])
      && lines.length === 2
      && lines.every((ev) => String(ev.message).includes('starts with')),
      { german, british, lines });
    const raw = gs.toJSON();
    const peer = new GameState({ risk: { factions: [] } }, board(), []);
    quiet(peer);
    peer._rollDie = () => 6;
    peer.loadFromJSON(raw);
    peer._grantStartingTechs();
    check(`${techSet} reload does not re-roll`,
      JSON.stringify(peer.playerTechs.Germans.unlockedTechs) === JSON.stringify(german)
      && JSON.stringify(peer.playerTechs.British.unlockedTechs) === JSON.stringify(british));
    if (techSet === 'classic') {
      const pp = Object.create(PlayerPanel.prototype);
      pp.gameState = gs;
      pp.techDiceCount = 0;
      pp._techAcquisition = () => 'dice';
      pp._carriedTechTokens = () => 0;
      pp._techGroupBlocksRoll = () => false;
      const html = pp._renderInlineTech(gs.players[0]);
      check('the starting tech line renders as text',
        html.includes('starts with')
        && html.includes('&lt;img')
        && !html.includes('<img src=x'));
    }
  }

  const fresh = seated('classic', true);
  fresh._beginPlayFromPlacement();
  const saved = fresh.toJSON();
  delete saved.gameOptions.startWithRandomTech;
  delete saved.startingTechRolled;
  saved.playerTechs.Germans.unlockedTechs = [];
  saved.playerTechs.British.unlockedTechs = [];
  saved.turnEvents = [];
  const old = new GameState({ risk: { factions: [] } }, board(), []);
  quiet(old);
  old.loadFromJSON(saved);
  old._grantStartingTechs();
  check('an old save loads with the option off and does not roll',
    old.gameOptions.startWithRandomTech === false
    && old.playerTechs.Germans.unlockedTechs.length === 0
    && old.playerTechs.British.unlockedTechs.length === 0
    && old.startingTechRolled !== true);
}

if (failures) {
  console.error(`\n${failures} failed`);
  process.exit(1);
}
console.log('\nAll unified.95 cruiser-transport and random-tech checks passed');

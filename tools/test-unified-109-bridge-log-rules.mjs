// V2.81.57-unified.122 — Wake Island–Midway land-bridge blocking, starting-tech
// log lines, tech display names, and Game Rules copy.
// Run: node tools/test-unified-109-bridge-log-rules.mjs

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

function makeEl() {
  return {
    id: '',
    className: '',
    innerHTML: '',
    style: {},
    classList: { add() {}, remove() {}, contains() { return false; }, toggle() { return false; } },
    appendChild(child) { return child; },
    querySelector() { return null; },
    querySelectorAll() { return []; },
    addEventListener() {},
    setAttribute() {},
    getAttribute() { return null; },
  };
}

globalThis.document ??= {
  documentElement: { classList: { add() {}, remove() {}, toggle() {}, contains() { return false; } } },
  body: { appendChild() {} },
  createElement() { return makeEl(); },
  getElementById() { return null; },
};
globalThis.window ??= { innerWidth: 1280, innerHeight: 800 };

const { GAME_VERSION, SCHEMA_VERSION } = await import(pathToFileURL(join(root, 'src/version.js')).href);
const { GameState, GAME_PHASES, TURN_PHASES, TECHNOLOGIES } =
  await import(pathToFileURL(join(root, 'src/state/gameState.js')).href);
const { sharedMoveDestinations } = await import(pathToFileURL(join(root, 'src/state/combatMoveEligibility.js')).href);
const { mergeLogEntries } = await import(pathToFileURL(join(root, 'src/state/phaseLog.js')).href);
const { ActionLog, buildLogDisclosure } = await import(pathToFileURL(join(root, 'src/ui/actionLog.js')).href);
const { PlayerPanel } = await import(pathToFileURL(join(root, 'src/ui/playerPanel.js')).href);
const { RulesPanel } = await import(pathToFileURL(join(root, 'src/ui/rulesPanel.js')).href);
const {
  formatTechLogText,
  researchableTechIds,
  techDisplayName,
} = await import(pathToFileURL(join(root, 'src/state/radioDeception.js')).href);
const { battleSphereResearchIds } = await import(pathToFileURL(join(root, 'src/state/battleSphere.js')).href);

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
  gs._emitLedger = () => {};
}

function classicBridgeState() {
  const gs = new GameState({ risk: { factions: [] } }, territories, continents);
  gs.mapId = 'classic';
  gs.gameOptions = {
    landBridges: true,
    extraPacificBridges: true,
    landBridgeBlocking: true,
    techSet: 'classic',
  };
  gs.players = [
    { id: 'Americans', name: 'Americans' },
    { id: 'Germans', name: 'Germans' },
    { id: 'Japanese', name: 'Japanese' },
  ];
  gs.areAllies = () => false;
  gs._unitDefs = unitDefs;
  gs.unitDefs = unitDefs;
  gs.currentPlayerIndex = 0;
  gs.phase = GAME_PHASES.PLAYING;
  gs.round = 1;
  quiet(gs);
  return gs;
}

function sectionHtml(html, id) {
  const start = html.indexOf(`id="${id}"`);
  if (start < 0) return '';
  const next = html.indexOf('<section', start + 1);
  return html.slice(start, next < 0 ? html.length : next);
}

console.log('=== stamp ===');
{
  const html = readFileSync(join(root, 'index.html'), 'utf8');
  check('display stamp is V2.81.57-unified.122', GAME_VERSION === STAMP);
  check('schema stays 13', SCHEMA_VERSION === 13);
  check('index.html pins .109', [
    `name="tr-game-version" content="${STAMP}"`,
    `window.__TR_GAME_VERSION = '${STAMP}'`,
    `var LOCKED = '${STAMP}'`,
    `style.css?v=${STAMP}`,
    `src/main.js?v=${STAMP}`,
  ].every((pin) => html.includes(pin)));
  check('no .108 pin remains', !html.includes('unified.108'));
}

console.log('=== (1) Wake Island -> Midway with a sub in Hawaii Sea Zone ===');
{
  const gs = classicBridgeState();
  const zones = gs.landBridgeSeaZones('Wake Island', 'Midway');
  check('Wake Island–Midway crosses Wake, North Pacific, and Midway sea zones',
    zones.includes('Wake Island Sea Zone')
    && zones.includes('North Pacific Sea Zone')
    && zones.includes('Midway Sea Zone'),
    zones);
  check('Wake Island–Midway does not use Hawaii Sea Zone',
    !zones.includes('Hawaii Sea Zone'), zones);
  check('Wake Island–Hawaiian Islands still uses Hawaii Sea Zone',
    gs.landBridgeSeaZones('Wake Island', 'Hawaiian Islands').includes('Hawaii Sea Zone'));
  check('East Indies–Australia lists East Indies and West Australia sea zones only',
    gs.landBridgeSeaZones('East Indies', 'Australia').includes('East Indies Sea Zone')
    && gs.landBridgeSeaZones('East Indies', 'Australia').includes('West Australia Sea Zone')
    && !gs.landBridgeSeaZones('East Indies', 'Australia').includes('North Australia Sea Zone'));
  check('Suez land pair still lists East Mediterranean and Red Sea',
    gs.landBridgeSeaZones('Syria Jordan', 'Anglo Sudan Egypt').includes('East Mediteranean Sea Zone')
    && gs.landBridgeSeaZones('Syria Jordan', 'Anglo Sudan Egypt').includes('Red Sea Zone'));

  gs.territoryState['Wake Island'] = { owner: 'Americans' };
  gs.territoryState.Midway = { owner: 'Japanese' };
  gs.territoryState['Hawaiian Islands'] = { owner: 'Japanese' };
  gs.territoryState.Okinawa = { owner: 'Japanese' };
  gs.territoryState['Caroline Islands'] = { owner: 'Japanese' };
  gs.units['Wake Island'] = [
    { type: 'infantry', quantity: 9, owner: 'Americans' },
    { type: 'armour', quantity: 1, owner: 'Americans' },
  ];
  gs.units['Hawaii Sea Zone'] = [{ type: 'submarine', quantity: 1, owner: 'Germans' }];
  gs.units['Wake Island Sea Zone'] = [];
  gs.units['North Pacific Sea Zone'] = [];
  gs.units['Midway Sea Zone'] = [];

  gs.turnPhase = TURN_PHASES.COMBAT_MOVE;
  check('Hawaii sub does not block Wake Island–Midway',
    gs.landBridgeBlocks('Wake Island', 'Midway', 'Americans') === false);
  check('Hawaii sub still blocks Wake Island–Hawaiian Islands',
    gs.landBridgeBlocks('Wake Island', 'Hawaiian Islands', 'Americans') === true);
  check('combat move can reach Midway from Wake Island',
    gs.canLandUnitReach('Wake Island', 'Midway', 1, 'Americans', true) === true);
  check('combat move cannot reach Hawaiian Islands from Wake Island',
    gs.canLandUnitReach('Wake Island', 'Hawaiian Islands', 1, 'Americans', true) === false);
  const combatDests = sharedMoveDestinations(gs, 'Wake Island', { infantry: 9, armour: 1 }, unitDefs)
    .map((row) => row.name);
  check('MOVE TO lists Midway and omits Hawaiian Islands',
    combatDests.includes('Midway') && !combatDests.includes('Hawaiian Islands'),
    combatDests);
  const combatStep = gs.moveUnits('Wake Island', 'Midway', [{ type: 'infantry', quantity: 1 }], unitDefs);
  check('combat move Wake Island to Midway succeeds', combatStep.success === true, combatStep);

  const ncm = classicBridgeState();
  ncm.territoryState['Wake Island'] = { owner: 'Americans' };
  ncm.territoryState.Midway = { owner: 'Americans' };
  ncm.territoryState['Hawaiian Islands'] = { owner: 'Americans' };
  ncm.units['Wake Island'] = [{ type: 'infantry', quantity: 2, owner: 'Americans' }];
  ncm.units['Hawaii Sea Zone'] = [{ type: 'submarine', quantity: 1, owner: 'Germans' }];
  ncm.turnPhase = TURN_PHASES.NON_COMBAT_MOVE;
  check('non-combat move can reach Midway from Wake Island',
    ncm.canLandUnitReach('Wake Island', 'Midway', 1, 'Americans', false) === true);
  check('non-combat move cannot reach Hawaiian Islands from Wake Island',
    ncm.canLandUnitReach('Wake Island', 'Hawaiian Islands', 1, 'Americans', false) === false);
  const ncmDests = sharedMoveDestinations(ncm, 'Wake Island', { infantry: 2 }, unitDefs).map((row) => row.name);
  check('non-combat MOVE TO lists Midway and omits Hawaiian Islands',
    ncmDests.includes('Midway') && !ncmDests.includes('Hawaiian Islands'),
    ncmDests);
  const ncmStep = ncm.moveUnits('Wake Island', 'Midway', [{ type: 'infantry', quantity: 1 }], unitDefs);
  check('non-combat move Wake Island to Midway succeeds', ncmStep.success === true, ncmStep);

  const north = classicBridgeState();
  north.units['North Pacific Sea Zone'] = [{ type: 'submarine', quantity: 1, owner: 'Germans' }];
  check('a sub in North Pacific Sea Zone still blocks Wake Island–Midway',
    north.landBridgeBlocks('Wake Island', 'Midway', 'Americans') === true);
}

console.log('=== (2) starting random tech logs once per player ===');
{
  const gs = new GameState({ risk: { factions: [] } }, territories, continents);
  quiet(gs);
  gs.mapId = 'classic';
  gs.gameOptions = { startWithRandomTech: true, techSet: 'battleSphere', chooseTechnology: true };
  gs.players = [
    { id: 'Russians', name: 'Russians' },
    { id: 'Germans', name: 'Germans' },
    { id: 'Japanese', name: 'Japanese' },
  ];
  gs.playerState = {
    Russians: { ipcs: 40, capitalTerritory: 'Russia', hasPlacedCapital: true },
    Germans: { ipcs: 40, capitalTerritory: 'Germany', hasPlacedCapital: true },
    Japanese: { ipcs: 40, capitalTerritory: 'Japan', hasPlacedCapital: true },
  };
  gs.playerTechs = {
    Russians: { techTokens: 0, unlockedTechs: [] },
    Germans: { techTokens: 0, unlockedTechs: [] },
    Japanese: { techTokens: 0, unlockedTechs: [] },
  };
  gs.phase = GAME_PHASES.CAPITAL_PLACEMENT;
  gs.currentPlayerIndex = 0;
  gs.round = 1;
  gs.turnEvents = [];
  const logged = [];
  gs.onEconomyLog = (message, actor) => logged.push({ message, actorId: actor?.id || '' });
  // Pin the grant so this fixture never draws War Bonds or Convoy Blockades.
  // Those payouts add an extra economy line; the checks below stay unchanged.
  gs._uniformIndexFromDice = () => {
    const pool = researchableTechIds(Object.keys(TECHNOLOGIES), gs.gameOptions);
    const idx = pool.indexOf('jets');
    return idx >= 0 ? idx : 0;
  };
  gs._beginPlayFromPlacement();
  gs._grantStartingTechs();

  const starts = (gs.turnEvents || []).filter((ev) => ev.starting === true);
  check('each player gets one starting-tech event', starts.length === 3, starts);
  check('each starting event is filed under that player',
    starts.every((ev) => ev.turnOwnerId === ev.playerId && String(ev.message).includes('starts with')),
    starts);
  check('economy log attributes each starting line to its own player',
    logged.length === 3 && logged.every((row) => row.actorId && row.message.startsWith(row.actorId) === false
      ? gs.players.find((p) => p.id === row.actorId)?.name && row.message.startsWith(gs.players.find((p) => p.id === row.actorId).name)
      : row.message.startsWith(gs.players.find((p) => p.id === row.actorId)?.name || row.actorId)),
    logged);
  check('starting tech grant still records each player once',
    Array.isArray(gs.lastTechNotice)
    && gs.lastTechNotice.length === 3
    && gs.lastTechNotice.every((line) => String(line).includes('starts with')),
    gs.lastTechNotice);
  for (const player of gs.players) {
    const pp = Object.create(PlayerPanel.prototype);
    pp.gameState = gs;
    pp.techDiceCount = 0;
    pp._techAcquisition = () => 'dice';
    pp._carriedTechTokens = () => 0;
    pp._techGroupBlocksRoll = () => false;
    pp._ensureTechGroupSelection = () => {};
    pp._techRolledThisTurn = () => false;
    const html = pp._renderInlineTech(player);
    const others = gs.players.filter((other) => other.id !== player.id);
    check(`${player.name} tech panel shows only that player's starting tech`,
      html.includes(`${player.name} starts with`)
      && others.every((other) => !html.includes(`${other.name} starts with`)),
      html.slice(0, 280));
  }

  const log = new ActionLog();
  log.gameState = gs;
  for (const row of logged) {
    const actor = gs.players.find((player) => player.id === row.actorId);
    log.log('tech', { message: row.message }, actor);
  }
  const tree = buildLogDisclosure(mergeLogEntries(log.entries, gs));
  const linesFor = (name) => {
    const turn = tree[0]?.turns?.find((item) => item.title === `${name} Turn 1`);
    const phase = turn?.phases?.find((item) => item.title === 'Purchase Units' || item.title === 'Develop Tech');
    return (phase?.entries || []).map((entry) => String(entry?.data?.message || ''));
  };
  for (const player of gs.players) {
    const lines = linesFor(player.name);
    const own = lines.filter((line) => line.includes('starts with'));
    check(`${player.name} Turn 1 Purchase shows only that player's starting tech`,
      own.length === 1 && own[0].startsWith(`${player.name} starts with`),
      lines);
    check(`${player.name} Turn 1 does not repeat the other starting techs`,
      gs.players.filter((other) => other.id !== player.id)
        .every((other) => !lines.some((line) => line.startsWith(`${other.name} starts with`))),
      lines);
  }
}

console.log('=== (2b) a War Bonds starting grant logs that seat\'s income ===');
{
  const gs = new GameState({ risk: { factions: [] } }, territories, continents);
  quiet(gs);
  gs.mapId = 'classic';
  gs.gameOptions = { startWithRandomTech: true, techSet: 'battleSphere', chooseTechnology: true };
  gs.players = [
    { id: 'Russians', name: 'Russians' },
    { id: 'Germans', name: 'Germans' },
    { id: 'Japanese', name: 'Japanese' },
  ];
  gs.playerState = {
    Russians: { ipcs: 40, capitalTerritory: 'Russia', hasPlacedCapital: true },
    Germans: { ipcs: 40, capitalTerritory: 'Germany', hasPlacedCapital: true },
    Japanese: { ipcs: 40, capitalTerritory: 'Japan', hasPlacedCapital: true },
  };
  gs.playerTechs = {
    Russians: { techTokens: 0, unlockedTechs: [] },
    Germans: { techTokens: 0, unlockedTechs: [] },
    Japanese: { techTokens: 0, unlockedTechs: [] },
  };
  gs.phase = GAME_PHASES.CAPITAL_PLACEMENT;
  gs.currentPlayerIndex = 0;
  gs.round = 1;
  gs.turnEvents = [];
  gs.playTurnOrderRolled = true;
  const pool = researchableTechIds(Object.keys(TECHNOLOGIES), gs.gameOptions);
  const wants = ['jets', 'warBonds', 'jets'];
  let grant = 0;
  gs._uniformIndexFromDice = () => Math.max(0, pool.indexOf(wants[grant++] || 'jets'));
  gs._rollDie = () => 4;
  const logged = [];
  gs.onEconomyLog = (message, actor) => logged.push({ message, actorId: actor?.id || '' });
  gs._beginPlayFromPlacement();
  gs._grantStartingTechs();

  const income = logged.find((row) => String(row.message).includes('War Bonds IPC Gained'));
  const starts = logged.filter((row) => String(row.message).includes('starts with'));
  check('Germans starts with War Bonds',
    gs.hasTech('Germans', 'warBonds')
    && starts.some((row) => row.actorId === 'Germans' && row.message === 'Germans starts with War Bonds'),
    { techs: gs.playerTechs, logged });
  check('the War Bonds income row exists, names Germans, and carries that actorId',
    !!income
    && income.actorId === 'Germans'
    && income.message.startsWith('Germans ')
    && income.message === 'Germans War Bonds IPC Gained 8',
    { income, logged });
  check('the other starting lines stay attributed to their own player',
    starts.length === 3
    && starts.every((row) => row.actorId && row.message.startsWith(`${gs.players.find((p) => p.id === row.actorId)?.name || row.actorId} starts with`)),
    starts);
}

console.log('=== (3) tech keys render as display names ===');
{
  const ids = [...new Set([
    ...Object.keys(TECHNOLOGIES),
    ...researchableTechIds(Object.keys(TECHNOLOGIES), { techSet: 'expanded' }),
    ...battleSphereResearchIds(),
  ])];
  const raw = [];
  for (const id of ids) {
    const name = techDisplayName(id, { techSet: 'battleSphere' });
    const line = formatTechLogText(`Russians unlocked ${id}`, { techSet: 'classic' });
    if (!name || name === id || line.includes(id) || !line.includes(name)) raw.push({ id, name, line });
  }
  check('every live tech id has a display name and a formatted log line', raw.length === 0, raw);
  check('heavyBombers formats to Heavy Bombers',
    formatTechLogText('Russians unlocked heavyBombers', { techSet: 'classic' }) === 'Russians unlocked Heavy Bombers');

  const ai = readFileSync(join(root, 'src/ai/aiController.js'), 'utf8');
  check('AI unlock, research, and buy logs use display names',
    ai.includes('techDisplayName')
    && !ai.includes('unlocked ${pick}')
    && !ai.includes('researched ${pick}')
    && !ai.includes('bought ${pick}'));

  const gs = classicBridgeState();
  gs.gameOptions = { ...gs.gameOptions, techSet: 'classic' };
  const log = new ActionLog();
  log.gameState = gs;
  log.log('tech', { message: 'Russians unlocked heavyBombers', tech: 'heavyBombers' }, { id: 'Russians', name: 'Russians' });
  const shown = log.entries[0]?.data?.message || '';
  check('action log stores Heavy Bombers, not heavyBombers',
    shown === 'Russians unlocked Heavy Bombers' && !shown.includes('heavyBombers'),
    shown);
}

console.log('=== (4-6) Game Rules copy ===');
{
  const html = RulesPanel.prototype._getContent.call({});
  const movement = sectionHtml(html, 'rules-movement');
  const territory = sectionHtml(html, 'rules-territory');
  const sphere = sectionHtml(html, 'rules-tech-battle-sphere');
  const city = 'You cannot place units in the City State factory on the first turn it becomes a City State.';
  check('City State rules copy ends with the first-turn placement sentence',
    sphere.includes(city) && sphere.includes('City State'),
    sphere.slice(0, 400));
  const techInfo = readFileSync(join(root, 'src/state/economyTechs.js'), 'utf8');
  check('City State technology description includes the first-turn sentence', techInfo.includes(city));
  check('Movement Rules omit Paratroopers and Partisans',
    !movement.includes('Paratroopers') && !movement.includes('Partisans'),
    movement);
  check('Battle Sphere technologies still describe Paratroopers and Partisans',
    sphere.includes('Paratroopers') && sphere.includes('Partisans'));
  check('Territory Control uses the new Capital Bonus copy',
    territory.includes('Capital Bonus:</strong> Capitals make the territories they are in provide additional IPCs, and give the factory in this territory a higher production value.')
    && !territory.includes('Capitals provide 10 IPCs per turn.'),
    territory);
}

if (failures) {
  console.error(`\n${failures} failure(s)`);
  process.exit(1);
}
console.log('\nAll unified.109 bridge, log, and rules checks passed');

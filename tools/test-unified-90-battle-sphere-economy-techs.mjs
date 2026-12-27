// V2.81.57-unified.90 — Battle Sphere economy techs.
// Run: node tools/test-unified-90-battle-sphere-economy-techs.mjs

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
const { stampAtLeast, htmlStampAtLeast } = await import(pathToFileURL(join(root, 'tools/stamp-at-least.mjs')));
const { GameState, GAME_PHASES, TURN_PHASES, TECHNOLOGIES } = await import(pathToFileURL(join(root, 'src/state/gameState.js')));
const {
  BATTLE_SPHERE_GROUPS,
  battleSphereResearchIds,
} = await import(pathToFileURL(join(root, 'src/state/battleSphere.js')));
const { researchableTechIds, resolveTechInfo } = await import(pathToFileURL(join(root, 'src/state/radioDeception.js')));
const { factoryOutput } = await import(pathToFileURL(join(root, 'src/state/strategicBombing.js')));
const { factoryProductionUsed } = await import(pathToFileURL(join(root, 'src/state/mobilizeSource.js')));
const { renderIncomeCalculator } = await import(pathToFileURL(join(root, 'src/ui/incomeCalculator.js')));
const { promptEspionage } = await import(pathToFileURL(join(root, 'src/ui/espionagePrompt.js')));
const { formatTurnPingSummary } = await import(pathToFileURL(join(root, 'src/multiplayer/discordTurnPing.js')));
const { AIController } = await import(pathToFileURL(join(root, 'src/ai/aiController.js')));

const unitDefs = JSON.parse(readFileSync(join(root, 'data/units.json'), 'utf8'));
const FOUR = ['warBonds', 'increasedProduction', 'convoyBlockades', 'industrialEspionage'];
const ECONOMY = ['industrialTech', ...FOUR];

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

function quiet(gs) {
  gs._notify = () => {};
  gs.autoSave = () => {};
}

function board(territories, { techs = [], players, phase = TURN_PHASES.NON_COMBAT_MOVE } = {}) {
  const gs = new GameState({ risk: { factions: [] } }, territories, []);
  gs.players = players || [
    { id: 'usa', name: 'Bastion <i>', isAI: false },
    { id: 'ger', name: 'Germany', isAI: false },
  ];
  gs.currentPlayerIndex = 0;
  gs.phase = GAME_PHASES.PLAYING;
  gs.turnPhase = phase;
  gs.round = 2;
  gs.playerState = {};
  gs.playerTechs = {};
  for (const player of gs.players) {
    gs.playerState[player.id] = { ipcs: 20, hasPlacedCapital: true, capitalTerritory: null };
    gs.playerTechs[player.id] = {
      techTokens: 0,
      unlockedTechs: player.id === 'usa' ? techs.slice() : [],
    };
  }
  gs.gameOptions = { techSet: 'battleSphere', chooseTechnology: false, landBridgeBlocking: false };
  gs.territoryState = {};
  gs.units = {};
  for (const row of territories) {
    gs.territoryState[row.name] = { owner: row.owner || null, isCapital: false };
    gs.units[row.name] = [];
  }
  gs.unitDefs = unitDefs;
  gs._unitDefs = unitDefs;
  gs.turnEvents = [];
  gs.lastIncomeRound = {};
  quiet(gs);
  return gs;
}

function economyLines(gs, kind) {
  return (gs.turnEvents || []).filter((ev) => ev?.type === 'economy' && (!kind || ev.kind === kind));
}

console.log('=== stamp and groups ===');
{
  const html = readFileSync(join(root, 'index.html'), 'utf8');
  const versionFile = readFileSync(join(root, 'src/version.js'), 'utf8');
  check('display stamp is this release or later than .90', stampAtLeast(GAME_VERSION, 'V2.81.57-unified.90'));
  check('schema stays 13', SCHEMA_VERSION === 13);
  check('index.html pins match the display stamp', [
    `name="tr-game-version" content="${GAME_VERSION}"`,
    `window.__TR_GAME_VERSION = '${GAME_VERSION}'`,
    `var LOCKED = '${GAME_VERSION}'`,
    `style.css?v=${GAME_VERSION}`,
    `src/main.js?v=${GAME_VERSION}`,
  ].every((pin) => html.includes(pin)) && htmlStampAtLeast(html, 'V2.81.57-unified.90'));
  check('no .89 pin remains',
    !html.includes('unified.89') && !versionFile.includes("GAME_VERSION = 'V2.81.57-unified.89'"));
  const byId = Object.fromEntries(BATTLE_SPHERE_GROUPS.map((group) => [group.id, group.techIds.slice()]));
  check('Air lists Paratroopers',
    JSON.stringify(byId.air) === JSON.stringify(['longRangeAircraft', 'jets', 'heavyBombers', 'radar', 'paratroopers']));
  check('Naval is Super Subs, Advanced Naval Range, Expanded Carriers, and Large Transports',
    JSON.stringify(byId.naval) === JSON.stringify(['superSubs', 'advancedNavalRange', 'cruiserTransports', 'expandedCarriers', 'largeTransports']));
  check('Land is Advanced Artillery, Mobile Artillery, and Partisans',
    JSON.stringify(byId.land) === JSON.stringify(['advancedArtillery', 'mobileArtillery', 'partisans']));
  check('Economy is Industrial Technology, the four economy techs, and City State',
    JSON.stringify(byId.economy) === JSON.stringify([
      'industrialTech', 'warBonds', 'increasedProduction', 'cityState', 'convoyBlockades', 'industrialEspionage',
    ]));
  const source = readFileSync(join(root, 'src/state/battleSphere.js'), 'utf8');
  const live = battleSphereResearchIds();
  check('Paratroopers, Partisans, and Cruiser Transports are live',
    /'paratroopers'/.test(source)
    && !/\/\/ 'paratroopers'/.test(source)
    && /'cruiserTransports'/.test(source)
    && !/\/\/ 'cruiserTransports'/.test(source)
    && /'partisans'/.test(source)
    && !/\/\/ 'partisans'/.test(source)
    && live.includes('paratroopers')
    && live.includes('partisans')
    && live.includes('cruiserTransports'));
  const sphere = researchableTechIds(Object.keys(TECHNOLOGIES), { techSet: 'battleSphere' });
  check('Battle Sphere research offers the four economy techs',
    FOUR.every((id) => sphere.includes(id)) && sphere.length === live.length);
  const classic = researchableTechIds(Object.keys(TECHNOLOGIES), { techSet: 'classic' });
  const expanded = researchableTechIds(Object.keys(TECHNOLOGIES), { techSet: 'expanded' });
  check('Classic and Expanded do not offer the four',
    FOUR.every((id) => !classic.includes(id) && !expanded.includes(id))
    && classic.includes('industrialTech')
    && expanded.includes('wasserfall'));
  check('each economy tech has a one-line description', FOUR.every((id) => {
    const info = resolveTechInfo(id, TECHNOLOGIES, { techSet: 'battleSphere' });
    return info?.name && info.description && !info.description.includes('\n') && !/[<>]/.test(info.description);
  }));
  check('Classic does not resolve War Bonds',
    resolveTechInfo('warBonds', TECHNOLOGIES, { techSet: 'classic' }) == null);
  check('unit costs and the classic tech table are unchanged',
    unitDefs.infantry.cost === 3
    && unitDefs.armour.cost === 6
    && unitDefs.infantry.attack === 1
    && TECHNOLOGIES.industrialTech.description === 'Units cost -1 IPC (min 1)'
    && Object.keys(TECHNOLOGIES).join() === 'jets,radar,superSubs,longRangeAircraft,heavyBombers,industrialTech');
}

console.log('=== war bonds ===');
{
  const territories = [{ name: 'Home', isWater: false, connections: [], production: 4, owner: 'usa' }];
  function collect(techs, faces) {
    const gs = board(territories, { techs });
    gs.territoryState.Home.isCapital = true;
    gs.playerState.usa.capitalTerritory = 'Home';
    gs.playerState.usa.ipcs = 5;
    let i = 0;
    let calls = 0;
    gs._rollDie = () => {
      calls += 1;
      return faces[i++] ?? 1;
    };
    gs._collectIncome();
    return { gs, calls };
  }
  const paid = collect(['warBonds'], [3, 4]);
  check('War Bonds adds exactly the 2d6 total at Collect Income',
    paid.gs.playerState.usa.ipcs === 5 + 10 + 7 && paid.calls === 2,
    paid.gs.playerState.usa.ipcs);
  const line = economyLines(paid.gs, 'warBonds')[0];
  check('the log says War Bonds IPC Gained [X]',
    line?.message === 'War Bonds IPC Gained 7', line?.message);
  check('the match log carries that line',
    (paid.gs.matchLog || []).some((section) => (section.lines || []).includes('War Bonds IPC Gained 7')));
  let again = 0;
  paid.gs._rollDie = () => { again += 1; return 6; };
  paid.gs._collectIncome();
  check('a second collect in the same round does not roll again',
    again === 0 && paid.gs.playerState.usa.ipcs === 22);
  const saved = paid.gs.toJSON();
  const loaded = new GameState({ risk: { factions: [] } }, territories, []);
  quiet(loaded);
  loaded.loadFromJSON(saved);
  let reloaded = 0;
  loaded._rollDie = () => { reloaded += 1; return 6; };
  loaded._collectIncome();
  check('a reload does not re-roll War Bonds',
    reloaded === 0 && loaded.playerState.usa.ipcs === 22);
  const plain = collect([], [6, 6]);
  check('without the tech Collect Income adds nothing from dice',
    plain.calls === 0
    && plain.gs.playerState.usa.ipcs === 15
    && economyLines(plain.gs, 'warBonds').length === 0);
  const forecast = board(territories, { techs: ['warBonds'] });
  forecast.territoryState.Home.isCapital = true;
  forecast.playerState.usa.capitalTerritory = 'Home';
  const html = renderIncomeCalculator(forecast, 'usa');
  check('the income readout notes +2d6 and does not invent the roll',
    html.includes('War Bonds +2d6')
    && html.includes('data-end="10"')
    && !html.includes('War Bonds +7')
    && !/>17</.test(html));
}

console.log('=== increased production ===');
{
  const territories = [
    { name: 'Home', isWater: false, connections: ['Sea'], owner: 'usa' },
    { name: 'Minor', isWater: false, connections: ['Sea'], owner: 'usa' },
    { name: 'Sea', isWater: true, connections: ['Home', 'Minor'] },
  ];
  function factories(techs) {
    const gs = board(territories, { techs, phase: TURN_PHASES.MOBILIZE });
    gs.territoryState.Home.isCapital = true;
    gs.playerState.usa.capitalTerritory = 'Home';
    gs.units.Home = [{ type: 'factory', quantity: 1, owner: 'usa' }];
    gs.units.Minor = [{ type: 'factory', quantity: 1, owner: 'usa' }];
    gs.factoriesAtTurnStart = new Set(['Home', 'Minor']);
    gs.pendingPurchases = [{ type: 'infantry', quantity: 40, owner: 'usa', cost: 3 }];
    return gs;
  }
  const boosted = factories(['increasedProduction']);
  check('capital capacity is base + 5 in both functions',
    boosted.getFactoryCapacity('Home') === 25 && factoryOutput(boosted, 'Home', 'usa') === 25);
  check('a minor factory is base + 5 in both functions',
    boosted.getFactoryCapacity('Minor') === 10 && factoryOutput(boosted, 'Minor', 'usa') === 10);
  let placed = 0;
  while (boosted.mobilizeUnit('infantry', 'Home', unitDefs).success) placed += 1;
  check('the capital places exactly 25', placed === 25, placed);
  placed = 0;
  while (boosted.mobilizeUnit('infantry', 'Minor', unitDefs).success) placed += 1;
  check('the minor factory places exactly 10', placed === 10, placed);
  const plain = factories([]);
  check('without the tech the capital stays 20 and the minor stays 5',
    plain.getFactoryCapacity('Home') === 20
    && factoryOutput(plain, 'Home', 'usa') === 20
    && plain.getFactoryCapacity('Minor') === 5
    && factoryOutput(plain, 'Minor', 'usa') === 5);
  placed = 0;
  while (plain.mobilizeUnit('infantry', 'Home', unitDefs).success) placed += 1;
  check('without the tech mobilization stops at 20', placed === 20, placed);
  const damaged = factories(['increasedProduction']);
  damaged.factoryDamage = { Home: 4 };
  check('damage still subtracts from the raised capacity',
    damaged.getFactoryPlacementLimit('Home', 'usa') === 21);
  placed = 0;
  while (damaged.mobilizeUnit('infantry', 'Home', unitDefs).success) placed += 1;
  check('a damaged capital places exactly output minus damage', placed === 21, placed);
  const classic = factories([]);
  classic.gameOptions = { techSet: 'classic' };
  check('a Classic game without the tech keeps 20 and 5',
    classic.getFactoryCapacity('Home') === 20 && classic.getFactoryCapacity('Minor') === 5);
}

console.log('=== convoy blockades ===');
{
  const classic = readJson('data/territories.json');
  function sea(techs, stacks, options = {}) {
    const gs = board(classic, { techs });
    gs.gameOptions = {
      techSet: 'battleSphere',
      landBridgeBlocking: false,
      landBridges: true,
      ...options,
    };
    gs.playerState.usa.capitalTerritory = 'East US';
    gs.territoryState['East US'] = { owner: 'usa', isCapital: true };
    for (const [zone, units] of Object.entries(stacks)) gs.units[zone] = units;
    gs.playerState.usa.ipcs = 0;
    let calls = 0;
    gs._rollDie = () => { calls += 1; return 1; };
    gs._collectIncome();
    return { gs, calls, ipcs: gs.playerState.usa.ipcs };
  }
  const ship = (type, owner) => [{ type, quantity: 1, owner }];
  const one = sea(['convoyBlockades'], { 'Mozambique Sea Zone': ship('destroyer', 'usa') });
  check('one qualifying bridge pays 2', one.ipcs === 10 + 2, one.ipcs);
  check('the log says Convoy Blockades IPC Gained [X]',
    economyLines(one.gs, 'convoyBlockades')[0]?.message === 'Convoy Blockades IPC Gained 2');
  const two = sea(['convoyBlockades'], {
    'Mozambique Sea Zone': ship('destroyer', 'usa'),
    'Japan Sea Zone': ship('submarine', 'usa'),
  });
  check('two qualifying bridges pay 4, and a submarine counts',
    two.ipcs === 14
    && economyLines(two.gs, 'convoyBlockades')[0]?.message === 'Convoy Blockades IPC Gained 4',
    two.ipcs);
  const transport = sea(['convoyBlockades'], { 'Mozambique Sea Zone': ship('transport', 'usa') });
  check('a transport alone pays 0',
    transport.ipcs === 10 && economyLines(transport.gs, 'convoyBlockades').length === 0, transport.ipcs);
  const enemy = sea(['convoyBlockades'], {
    'West Mediteranean Sea Zone': ship('destroyer', 'usa'),
    'West Spain Sea Zone': ship('cruiser', 'ger'),
  });
  check('an enemy combat ship in any zone of the bridge pays 0',
    enemy.ipcs === 10, enemy.ipcs);
  const blocked = sea(['convoyBlockades'], {
    'Mozambique Sea Zone': ship('destroyer', 'usa').concat(ship('battleship', 'ger')),
  });
  check('an enemy combat ship in the same zone pays 0', blocked.ipcs === 10, blocked.ipcs);
  const allyOnly = sea(['convoyBlockades'], { 'Mozambique Sea Zone': ship('destroyer', 'uk') });
  allyOnly.gs.players.push({ id: 'uk', name: 'UK', isAI: false, alliance: 'west' });
  // The board helper already has no uk player. Rebuild with alliances.
  const allied = board(classic, {
    techs: ['convoyBlockades'],
    players: [
      { id: 'usa', name: 'Bastion <i>', isAI: false, alliance: 'west' },
      { id: 'uk', name: 'UK', isAI: false, alliance: 'west' },
      { id: 'ger', name: 'Germany', isAI: false, alliance: 'axis' },
    ],
  });
  allied.alliancesEnabled = true;
  allied.playerState.usa.capitalTerritory = 'East US';
  allied.territoryState['East US'] = { owner: 'usa', isCapital: true };
  allied.playerState.usa.ipcs = 0;
  allied.units['Mozambique Sea Zone'] = ship('destroyer', 'uk');
  allied._collectIncome();
  check('an allied ship does not qualify for the owner', allied.playerState.usa.ipcs === 10, allied.playerState.usa.ipcs);
  allied.units['Mozambique Sea Zone'] = ship('destroyer', 'usa').concat(ship('carrier', 'uk'));
  allied.lastIncomeRound = {};
  allied.turnEvents = [];
  allied.playerState.usa.ipcs = 0;
  allied._collectIncome();
  check('an allied ship does not count as an enemy',
    allied.playerState.usa.ipcs === 12, allied.playerState.usa.ipcs);
  const blockingOn = sea(['convoyBlockades'], {
    'Mozambique Sea Zone': ship('destroyer', 'usa'),
  }, { landBridgeBlocking: true });
  check('the bonus does not depend on land-bridge blocking', blockingOn.ipcs === 12, blockingOn.ipcs);
  const none = sea([], { 'Mozambique Sea Zone': ship('destroyer', 'usa') });
  check('without the tech a warship pays no convoy bonus', none.ipcs === 10 && none.calls === 0, none.ipcs);
}

console.log('=== industrial espionage ===');
{
  const territories = [
    { name: 'Home', isWater: false, connections: [], owner: 'usa' },
    { name: 'Berlin', isWater: false, connections: [], owner: 'ger' },
    { name: 'London', isWater: false, connections: [], owner: 'uk' },
    { name: 'Moscow', isWater: false, connections: [], owner: 'rus' },
  ];
  const players = [
    { id: 'usa', name: 'Bastion <i>', isAI: false },
    { id: 'tieB', name: 'Tie B', isAI: false },
    { id: 'low', name: 'Low', isAI: false },
    { id: 'tieA', name: 'Tie A', isAI: false },
    { id: 'uk', name: 'UK', isAI: false, alliance: 'west' },
    { id: 'out', name: 'Gone', isAI: false },
  ];
  const gs = board(territories, { techs: ['industrialEspionage'], players, phase: TURN_PHASES.NON_COMBAT_MOVE });
  gs.alliancesEnabled = true;
  gs.players[0].alliance = 'west';
  gs.players[4].alliance = 'west';
  gs.playerState.usa.ipcs = 30;
  gs.playerState.tieB.ipcs = 9;
  gs.playerState.low.ipcs = 1;
  gs.playerState.tieA.ipcs = 9;
  gs.playerState.uk.ipcs = 40;
  gs.playerState.out.ipcs = 15;
  gs.territoryState.Home.owner = 'usa';
  gs.territoryState.Berlin = { owner: 'tieB', isCapital: false };
  gs.territoryState.London.owner = 'low';
  gs.territoryState.Moscow = { owner: 'tieA', isCapital: false };
  delete gs.territoryState.out;
  const ids = gs.espionageTargetRows().map((row) => row.id);
  check('allies and eliminated players are not offered',
    ids.includes('tieB') && ids.includes('low') && ids.includes('tieA')
    && !ids.includes('uk') && !ids.includes('out') && !ids.includes('usa'),
    ids);
  let calls = 0;
  gs._rollDie = () => { calls += 1; return 6; };
  const before = gs.currentPlayerIndex;
  gs.nextPhase();
  check('closing the choice does not end the turn and does not roll',
    gs.currentPlayerIndex === before && calls === 0 && gs.needsEspionageChoice() === true);
  check('a target that is not offered is refused', gs.armEspionageChoice('uk') === false);
  gs.playerState.low.ipcs = 3;
  check('the human can choose a poorer opponent', gs.armEspionageChoice('low') === true);
  gs.nextPhase();
  check('choosing a target queues the roll and does not subtract IPCs yet',
    gs.playerState.low.ipcs === 3
    && calls === 0
    && (gs.pendingEspionage || []).some((row) => row.targetId === 'low'),
    { ipcs: gs.playerState.low.ipcs, calls, pending: gs.pendingEspionage });
  check('the turn ended after the choice', gs.currentPlayer.id !== 'usa');

  const saved = gs.toJSON();
  const loaded = new GameState({ risk: { factions: [] } }, territories, []);
  quiet(loaded);
  loaded.loadFromJSON(saved);
  check('a reload keeps the queued target and does not roll yet',
    loaded.playerState.low.ipcs === 3
    && (loaded.pendingEspionage || []).some((row) => row.targetId === 'low'));
  loaded._rollDie = () => { calls += 1; return 6; };
  let advance = 0;
  while (loaded.currentPlayer?.id !== 'low' && loaded.phase === GAME_PHASES.PLAYING && advance < 8) {
    loaded.nextTurn();
    advance += 1;
  }
  const sabotage = economyLines(loaded, 'espionage-hit')[0];
  check('the loss is floored at 0 and X is the IPCs actually lost',
    loaded.currentPlayer?.id === 'low'
    && loaded.playerState.low.ipcs === 0
    && sabotage?.message === 'IPC Sabotage from Bastion <i> does 3 IPCs loss'
    && calls === 2,
    { ipcs: loaded.playerState.low.ipcs, message: sabotage?.message, calls, seat: loaded.currentPlayer?.id });
  const again = loaded.toJSON();
  const reloaded = new GameState({ risk: { factions: [] } }, territories, []);
  quiet(reloaded);
  reloaded.loadFromJSON(again);
  let replay = 0;
  reloaded._rollDie = () => { replay += 1; throw new Error('re-roll'); };
  reloaded._resolvePendingEspionageFor(reloaded.players.find((player) => player.id === 'low'));
  check('a reload does not re-roll Industrial Espionage',
    replay === 0 && reloaded.playerState.low.ipcs === 0);

  const ai = board(territories, {
    techs: ['industrialEspionage'],
    players: [
      { id: 'usa', name: 'Robot', isAI: true },
      { id: 'tieB', name: 'Tie B', isAI: false },
      { id: 'low', name: 'Low', isAI: false },
      { id: 'tieA', name: 'Tie A', isAI: false },
    ],
    phase: TURN_PHASES.NON_COMBAT_MOVE,
  });
  ai.playerState.tieB.ipcs = 9;
  ai.playerState.low.ipcs = 4;
  ai.playerState.tieA.ipcs = 9;
  ai.territoryState.Berlin = { owner: 'tieB', isCapital: false };
  ai.territoryState.London = { owner: 'low', isCapital: false };
  ai.territoryState.Moscow = { owner: 'tieA', isCapital: false };
  let aiRolls = 0;
  ai._rollDie = () => { aiRolls += 1; return 2; };
  check('the AI is not offered a picker', ai.needsEspionageChoice() === false);
  ai.nextPhase();
  check('the AI queues the tied opponent who is next in turn order',
    ((ai.pendingEspionage || []).some((row) => row.targetId === 'tieB')
      || (ai.turnEvents || []).some((ev) => ev?.kind === 'espionage' && ev.targetId === 'tieB'))
    && ai.currentPlayer.id !== 'usa',
    { pending: ai.pendingEspionage, seat: ai.currentPlayer?.id });
  if (ai.currentPlayer?.id === 'tieB') {
    const aiLine = economyLines(ai, 'espionage-hit')[0];
    check('the AI pick resolves at the start of that opponent\'s turn',
      aiLine?.targetId === 'tieB'
      && ai.playerState.tieB.ipcs <= 5
      && aiRolls === 2,
      { line: aiLine, ipcs: ai.playerState.tieB.ipcs, aiRolls });
  } else {
    check('the AI pick resolves at the start of that opponent\'s turn', false, ai.currentPlayer?.id);
  }
  check('the AI turn advanced without a pending choice', ai.currentPlayer.id !== 'usa');
}

console.log('=== espionage picker ===');
{
  const gs = board([{ name: 'Home', isWater: false, connections: [], owner: 'usa' }], {
    techs: ['industrialEspionage'],
    players: [
      { id: 'usa', name: 'Bastion <i>', isAI: false },
      { id: 'ger', name: 'Germany <b>', isAI: false },
    ],
  });
  gs.playerState.ger.ipcs = 12;
  gs.territoryState.Berlin = { owner: 'ger', isCapital: false };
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
      focus() { made.focus = node; },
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
  const phone = promptEspionage(gs);
  const phoneRoot = made.find((node) => String(node.className).includes('tr-espionage'));
  check('a phone opens a bottom sheet', String(phoneRoot?.className).includes('tr-confirm--sheet'));
  const button = made.find((node) => node.attrs?.['data-espionage-target'] === 'ger');
  check('the opponent name is text, not HTML',
    button?.textContent === 'Germany <b> · 12 IPCs' && button.innerHTML == null,
    button?.textContent);
  check('the target is at least a 44px control',
    String(button?.className).includes('tr-confirm-btn'));
  button.listeners.click();
  check('picking an opponent resolves that id', await phone === 'ger');
  doc.documentElement.classList.remove('mobile-shell');
  made.length = 0;
  const desk = promptEspionage(gs);
  const deskRoot = made.find((node) => String(node.className).includes('tr-espionage'));
  check('desktop opens a dialog', String(deskRoot?.className).includes('tr-confirm--dialog'));
  const backdrop = made.find((node) => node.className === 'tr-confirm-backdrop');
  backdrop.listeners.click();
  check('closing the picker does not choose', await desk === null);
  globalThis.document = previous;
}

console.log('=== discord stays a loss summary ===');
{
  const summary = formatTurnPingSummary([
    { type: 'economy', playerId: 'usa', message: 'War Bonds IPC Gained 7', undone: false },
  ], { actorId: 'usa', players: [{ id: 'usa', name: 'Bastion' }] });
  check('an economy line is not a turn ping', !summary.includes('War Bonds') && summary.includes('No units lost'));
}

console.log('=== AI turn ===');
{
  const setup = readJson('data/setup.json');
  const gs = new GameState(setup, readJson('data/territories.json'), readJson('data/continents.json'));
  const players = setup.risk.factions.slice(0, 2).map((faction) => ({
    ...faction,
    isAI: true,
    aiDifficulty: 'easy',
  }));
  gs.initGame('risk', players, {
    gameOptions: { techSet: 'battleSphere', chooseTechnology: false, garrisons: false },
  });
  quiet(gs);
  gs.unitDefs = unitDefs;
  gs._unitDefs = unitDefs;
  let guard = 0;
  while (gs.phase === GAME_PHASES.CAPITAL_PLACEMENT && guard < 6) {
    const land = gs.getPlayerTerritories(gs.currentPlayer.id)
      .find((name) => !gs.territoryByName[name]?.isWater);
    if (!gs.placeCapital(land)) break;
    guard += 1;
  }
  for (const player of gs.players) gs.unitsToPlace[player.id] = [];
  gs.finishPlacementRound({});
  for (const player of gs.players) {
    gs.playerTechs[player.id] = { techTokens: 0, unlockedTechs: FOUR.slice() };
    if (gs.playerState[player.id]) gs.playerState[player.id].ipcs = 40;
  }
  gs._rollDie = () => 1;
  const ai = new AIController();
  ai.gameState = gs;
  ai.unitDefs = unitDefs;
  ai.skipMode = true;
  ai._delay = async () => {};
  const start = gs.currentPlayer.id;
  const illegal = [];
  const origMove = gs.moveUnits.bind(gs);
  gs.moveUnits = (...args) => {
    const result = origMove(...args);
    if (result && result.success === false && result.needsRaidChoice !== true) {
      illegal.push(`${args[0]} -> ${args[1]}: ${result.error || 'refused'}`);
    }
    return result;
  };
  const origMob = gs.mobilizeUnit.bind(gs);
  gs.mobilizeUnit = (...args) => {
    const result = origMob(...args);
    if (result?.success) {
      const factory = result.sourceFactory || args[1];
      const owner = gs.currentPlayer?.id;
      const used = factoryProductionUsed(gs.mobilizationHistory, factory, owner);
      const limit = gs.getFactoryPlacementLimit(factory, owner);
      if (used > limit) illegal.push(`${factory} placed ${used} over ${limit}`);
    }
    return result;
  };
  let crashed = null;
  let steps = 0;
  try {
    while (gs.currentPlayer?.id === start && gs.phase === GAME_PHASES.PLAYING && steps < 8) {
      await ai._processAITurn(null, gs.currentPlayer);
      steps += 1;
    }
  } catch (err) {
    crashed = err;
  }
  check('AI with all four economy techs finishes the turn without throwing',
    !crashed && gs.currentPlayer?.id !== start, crashed?.stack || `${gs.phase} ${gs.turnPhase} steps=${steps}`);
  check('AI makes no illegal move and no over-capacity placement', illegal.length === 0, illegal.slice(0, 8));
  check('AI espionage auto-picked and logged',
    (gs.turnEvents || []).some((ev) => ev?.type === 'economy' && ev.kind === 'espionage' && ev.playerId === start));
}

if (failures) {
  console.error(`\n${failures} failed`);
  process.exit(1);
}
console.log('\nAll unified.90 Battle Sphere economy tech checks passed');

// V2.81.57-unified.83 — land-bridge retreat, Red Sea bridge block, Suez canal,
// Canals rules text, Match bar removed, collapsible log.
// Run: node tools/test-unified-83-reports.mjs

import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const mem = new Map();
globalThis.localStorage = {
  get length() { return mem.size; },
  key(index) { return [...mem.keys()][index] ?? null; },
  getItem(key) { return mem.has(key) ? mem.get(key) : null; },
  setItem(key, value) { mem.set(key, String(value)); },
  removeItem(key) { mem.delete(key); },
};

function makeEl() {
  return {
    id: '',
    className: '',
    innerHTML: '',
    style: {},
    children: [],
    classList: { add() {}, remove() {}, contains() { return false; }, toggle() { return false; } },
    appendChild(child) { this.children.push(child); return child; },
    querySelector() { return null; },
    querySelectorAll() { return []; },
    addEventListener() {},
    setAttribute() {},
    getAttribute() { return null; },
    contains() { return false; },
  };
}
globalThis.document ??= {
  getElementById() { return makeEl(); },
  createElement() { return makeEl(); },
  documentElement: { classList: { add() {}, remove() {} } },
  body: makeEl(),
};

const { GAME_VERSION, SCHEMA_VERSION } = await import(pathToFileURL(join(root, 'src/version.js')));
const { GameState, GAME_PHASES, TURN_PHASES } = await import(pathToFileURL(join(root, 'src/state/gameState.js')));
const { legalMoveForDestination } = await import(pathToFileURL(join(root, 'src/state/combatMoveEligibility.js')));
const { normalizeGameOptions } = await import(pathToFileURL(join(root, 'src/gameOptions.js')));
const {
  ActionLog,
  buildLogDisclosure,
  lossSectionsForLog,
} = await import(pathToFileURL(join(root, 'src/ui/actionLog.js')));
const { CANALS_RULES_TEXT, CANALS_RULES_TITLE, RulesPanel } = await import(pathToFileURL(join(root, 'src/ui/rulesPanel.js')));
const { PlayerPanel } = await import(pathToFileURL(join(root, 'src/ui/playerPanel.js')));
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
  gs.unitDefs = unitDefs;
  gs._unitDefs = unitDefs;
}

function board(territories, players, index = 0) {
  const gs = new GameState({ risk: { factions: [] } }, territories, []);
  gs.players = players;
  gs.currentPlayerIndex = index;
  gs.phase = GAME_PHASES.PLAYING;
  gs.turnPhase = TURN_PHASES.NON_COMBAT_MOVE;
  gs.playerState = {};
  gs.territoryState = {};
  gs.units = {};
  for (const player of players) {
    gs.playerState[player.id] = { ipcs: 30, capitalTerritory: null, hasPlacedCapital: true };
  }
  for (const territory of territories) {
    gs.territoryState[territory.name] = { owner: territory.isWater ? null : players[0].id };
    gs.units[territory.name] = [];
  }
  quiet(gs);
  return gs;
}

const UK = { id: 'british', name: 'UK', teamId: 'allies' };
const US = { id: 'americans', name: 'US', teamId: 'allies' };
const DE = { id: 'germans', name: 'Germany', teamId: 'axis' };
const RED = 'Red Sea Zone';
const EAST = 'East Mediteranean Sea Zone';
const IEA = 'Italian East Africa';
const SAUDI = 'Saudi Arabia';
const SYRIA = 'Syria Jordan';
const EGYPT = 'Anglo Sudan Egypt';

console.log('=== stamp ===');
{
  const html = readFileSync(join(root, 'index.html'), 'utf8');
  const version = readFileSync(join(root, 'src/version.js'), 'utf8');
  const stamp = 'V2.81.57-unified.83';
  check('display stamp is V2.81.57-unified.83', GAME_VERSION === stamp);
  check('schema stays 12', SCHEMA_VERSION === 12);
  check('index.html pins the stamp five times', [
    `name="tr-game-version" content="${stamp}"`,
    `window.__TR_GAME_VERSION = '${stamp}'`,
    `var LOCKED = '${stamp}'`,
    `style.css?v=${stamp}`,
    `src/main.js?v=${stamp}`,
  ].every((pin) => html.includes(pin)));
  check('no unified.82 pin remains', !html.includes('unified.82') && !version.includes('unified.82'));
}

console.log('=== map facts ===');
{
  const classic = JSON.parse(readFileSync(join(root, 'data/territories.json'), 'utf8'));
  const pacific = JSON.parse(readFileSync(join(root, 'data/maps/pacific/territories.json'), 'utf8'));
  const by = Object.fromEntries(classic.map((row) => [row.name, row]));
  const pacificNames = new Set(pacific.map((row) => row.name));
  check('Syria Jordan and Anglo Sudan Egypt are adjacent on the classic map',
    by[SYRIA].connections.includes(EGYPT) && by[EGYPT].connections.includes(SYRIA));
  check('Red Sea and East Mediteranean are already adjacent on the classic map',
    by[RED].connections.includes(EAST) && by[EAST].connections.includes(RED));
  check('Italian East Africa and Saudi Arabia are not a map border',
    !by[IEA].connections.includes(SAUDI) && !by[SAUDI].connections.includes(IEA));
  check('Panama sea zones are already adjacent',
    by['Carribean Sea Zone'].connections.includes('West Panama Sea Zone')
    && by['West Panama Sea Zone'].connections.includes('Carribean Sea Zone'));
  check('Pacific has none of these canal territories',
    ![RED, EAST, IEA, SAUDI, SYRIA, EGYPT, 'Panama'].some((name) => pacificNames.has(name)));
}

console.log('=== A. land retreat across an open land bridge ===');
{
  const territories = [
    { name: 'Alaska', isWater: false, connections: ['Bering Sea Zone'] },
    { name: 'Soviet Far East', isWater: false, connections: ['Bering Sea Zone'] },
    { name: 'Bering Sea Zone', isWater: true, connections: ['Alaska', 'Soviet Far East'] },
    { name: 'Home', isWater: false, connections: ['Soviet Far East'] },
  ];
  const gs = board(territories, [UK, DE]);
  gs.turnPhase = TURN_PHASES.COMBAT_MOVE;
  gs.territoryState.Alaska.owner = 'british';
  gs.territoryState['Soviet Far East'].owner = 'germans';
  gs.territoryState.Home.owner = 'british';
  gs.units.Alaska = [{ type: 'infantry', quantity: 1, owner: 'british' }];
  gs.units['Soviet Far East'] = [{ type: 'infantry', quantity: 1, owner: 'germans' }];
  gs.gameOptions = normalizeGameOptions({ landBridges: true, landBridgeBlocking: false });
  gs.units['Bering Sea Zone'] = [{ type: 'destroyer', quantity: 1, owner: 'germans' }];
  const crossed = gs.moveUnits('Alaska', 'Soviet Far East', [{ type: 'infantry', quantity: 1 }], unitDefs);
  check('an unblocked land bridge is a legal attack step', crossed.success === true, crossed.error);
  const open = gs.getRetreatDestinations('Soviet Far East');
  check('retreat offers the land bridge the attack used', open.includes('Alaska') && !open.includes('Bering Sea Zone'), open);
  gs.gameOptions = normalizeGameOptions({ landBridges: true, landBridgeBlocking: true });
  check('the same enemy destroyer blocks that retreat', !gs.getRetreatDestinations('Soviet Far East').includes('Alaska'));
  check('retreat refuses the blocked bridge', gs.retreatToTerritory('Soviet Far East', 'Alaska').success === false);
  gs.units['Bering Sea Zone'] = [{ type: 'transport', quantity: 2, owner: 'germans' }];
  check('enemy transports do not block that retreat', gs.getRetreatDestinations('Soviet Far East').includes('Alaska'));
  gs.territoryState.Alaska.owner = 'germans';
  check('an enemy-held origin is still not a retreat', !gs.getRetreatDestinations('Soviet Far East').includes('Alaska'));
  gs.territoryState.Alaska.owner = 'british';
  const back = gs.retreatToTerritory('Soviet Far East', 'Alaska');
  check('the open bridge takes the infantry back',
    back.success === true
    && (gs.units.Alaska || []).some((unit) => unit.owner === 'british' && unit.type === 'infantry' && unit.quantity >= 1),
    back.error);
}

console.log('=== B. Red Sea land bridge ===');
{
  const territories = [
    { name: IEA, isWater: false, connections: [RED] },
    { name: SAUDI, isWater: false, connections: [RED] },
    { name: SYRIA, isWater: false, connections: [RED, EAST, EGYPT] },
    { name: EGYPT, isWater: false, connections: [RED, EAST, SYRIA] },
    { name: RED, isWater: true, connections: [IEA, SAUDI, SYRIA, EGYPT, EAST] },
    { name: EAST, isWater: true, connections: [RED, SYRIA, EGYPT] },
  ];
  const gs = board(territories, [UK, US, DE]);
  gs.turnPhase = TURN_PHASES.COMBAT_MOVE;
  gs.gameOptions = normalizeGameOptions({ landBridges: true, landBridgeBlocking: false });
  gs.territoryState[IEA].owner = 'british';
  gs.territoryState[SAUDI].owner = 'germans';
  gs.units[IEA] = [{ type: 'infantry', quantity: 2, owner: 'british' }];
  gs.units[SAUDI] = [{ type: 'infantry', quantity: 1, owner: 'germans' }];
  gs.units[RED] = [{ type: 'destroyer', quantity: 1, owner: 'germans' }];
  const blocked = gs.moveUnits(IEA, SAUDI, [{ type: 'infantry', quantity: 1 }], unitDefs);
  check('enemy destroyer blocks Italian East Africa–Saudi Arabia with the option off',
    blocked.success === false && gs.landBridgeBlocks(IEA, SAUDI, 'british') === true, blocked.error);
  gs.units[RED] = [{ type: 'submarine', quantity: 1, owner: 'germans', submerged: true }, { type: 'destroyer', quantity: 1, owner: 'british' }];
  check('a Red Sea submarine still blocks beside the mover\'s destroyer',
    gs.landBridgeBlocks(IEA, SAUDI, 'british') === true);
  gs.units[RED] = [{ type: 'transport', quantity: 3, owner: 'germans' }];
  check('Red Sea transports alone do not block that bridge', gs.landBridgeBlocks(IEA, SAUDI, 'british') === false);
  const walked = gs.moveUnits(IEA, SAUDI, [{ type: 'infantry', quantity: 1 }], unitDefs);
  check('infantry cross when only transports are in the Red Sea', walked.success === true, walked.error);
  check('that attack can retreat back across the open bridge', gs.getRetreatDestinations(SAUDI).includes(IEA));
  gs.units[RED] = [{ type: 'battleship', quantity: 1, owner: 'germans' }];
  check('the battleship removes that retreat', !gs.getRetreatDestinations(SAUDI).includes(IEA));
  gs.units[RED] = [{ type: 'cruiser', quantity: 1, owner: 'british' }];
  check('a friendly cruiser does not block the bridge', gs.landBridgeBlocks(IEA, SAUDI, 'british') === false);
  gs.teamsEnabled = true;
  gs.units[RED] = [{ type: 'cruiser', quantity: 1, owner: 'americans' }];
  check('a teammate cruiser does not block the bridge', gs.landBridgeBlocks(IEA, SAUDI, 'british') === false);
  gs.units[RED] = [{ type: 'fighter', quantity: 2, owner: 'germans' }];
  check('aircraft in the Red Sea do not block the bridge', gs.landBridgeBlocks(IEA, SAUDI, 'british') === false);
  gs.teamsEnabled = false;
  gs.gameOptions = normalizeGameOptions({ landBridges: true, landBridgeBlocking: true });
  gs.turnPhase = TURN_PHASES.NON_COMBAT_MOVE;
  gs.territoryState[SYRIA].owner = 'british';
  gs.territoryState[EGYPT].owner = 'british';
  gs.units[SYRIA] = [{ type: 'infantry', quantity: 1, owner: 'british' }];
  gs.units[RED] = [{ type: 'battleship', quantity: 1, owner: 'germans' }];
  gs.units[EAST] = [{ type: 'carrier', quantity: 1, owner: 'germans' }];
  const suezLand = gs.moveUnits(SYRIA, EGYPT, [{ type: 'infantry', quantity: 1 }], unitDefs);
  check('Red Sea and East Med ships do not block Syria Jordan–Anglo Sudan Egypt',
    suezLand.success === true && gs.landBridgeBlocks(SYRIA, EGYPT, 'british') === false, suezLand.error);

  const onlyBridge = board([
    { name: SYRIA, isWater: false, connections: [RED] },
    { name: EGYPT, isWater: false, connections: [RED] },
    { name: RED, isWater: true, connections: [SYRIA, EGYPT] },
  ], [UK, DE]);
  onlyBridge.gameOptions = normalizeGameOptions({ landBridges: true, landBridgeBlocking: true });
  onlyBridge.territoryState[SYRIA].owner = 'british';
  onlyBridge.territoryState[EGYPT].owner = 'british';
  onlyBridge.units[SYRIA] = [{ type: 'infantry', quantity: 1, owner: 'british' }];
  onlyBridge.units[RED] = [{ type: 'battleship', quantity: 1, owner: 'germans' }];
  const still = onlyBridge.moveUnits(SYRIA, EGYPT, [{ type: 'infantry', quantity: 1 }], unitDefs);
  check('Red Sea ships still do not block that pair when it is only a land bridge',
    still.success === true && onlyBridge.landBridgeBlocks(SYRIA, EGYPT, 'british') === false, still.error);
}

console.log('=== C. Suez naval passage ===');
{
  const territories = [
    { name: RED, isWater: true, connections: [EAST, 'Indian Ocean Sea Zone', EGYPT, SYRIA] },
    { name: EAST, isWater: true, connections: [RED, 'Central Mediteranean Sea Zone', EGYPT, SYRIA] },
    { name: 'Central Mediteranean Sea Zone', isWater: true, connections: [EAST] },
    { name: 'Indian Ocean Sea Zone', isWater: true, connections: [RED] },
    { name: EGYPT, isWater: false, connections: [RED, EAST, SYRIA] },
    { name: SYRIA, isWater: false, connections: [RED, EAST, EGYPT] },
  ];
  const gs = board(territories, [UK, US, DE]);
  gs.turnPhase = TURN_PHASES.NON_COMBAT_MOVE;
  gs.territoryState[EGYPT].owner = 'germans';
  gs.territoryState[SYRIA].owner = 'germans';
  gs.units[RED] = [{ type: 'destroyer', quantity: 1, owner: 'british' }];
  const denied = gs.moveUnits(RED, EAST, [{ type: 'destroyer', quantity: 1 }], unitDefs);
  check('Suez refuses the step when the mover holds neither side', denied.success === false, denied.error);
  check('the destroyer stayed in the Red Sea',
    (gs.units[RED] || []).some((unit) => unit.type === 'destroyer' && unit.owner === 'british')
    && !(gs.units[EAST] || []).some((unit) => unit.owner === 'british'));
  const offered = legalMoveForDestination(gs, RED, EAST, { destroyer: 1 }, unitDefs);
  check('the canal step is not offered', offered.units.length === 0, offered);
  check('a longer route through the canal is not reachable',
    gs.canSeaUnitReach('Indian Ocean Sea Zone', EAST, 2, 'british', false) === false);
  gs.units['Indian Ocean Sea Zone'] = [{ type: 'cruiser', quantity: 1, owner: 'british' }];
  const longDenied = gs.moveUnits('Indian Ocean Sea Zone', EAST, [{ type: 'cruiser', quantity: 1 }], unitDefs);
  check('a longer move through the closed canal is rejected', longDenied.success === false, longDenied.error);

  gs.territoryState[EGYPT].owner = 'british';
  gs.territoryState[SYRIA].owner = 'british';
  const passed = gs.moveUnits(RED, EAST, [{ type: 'destroyer', quantity: 1 }], unitDefs);
  check('the owner of both sides passes Red Sea to East Mediteranean', passed.success === true, passed.error);
  gs.currentPlayerIndex = 0;
  gs.units[EAST] = [{ type: 'destroyer', quantity: 1, owner: 'british', movementUsed: 0, moved: false }];
  const back = gs.moveUnits(EAST, RED, [{ type: 'destroyer', quantity: 1 }], unitDefs);
  check('the owner also passes East Mediteranean to the Red Sea', back.success === true, back.error);

  gs.teamsEnabled = true;
  gs.currentPlayerIndex = 1;
  gs.units[RED] = [{ type: 'destroyer', quantity: 1, owner: 'americans' }];
  const team = gs.moveUnits(RED, EAST, [{ type: 'destroyer', quantity: 1 }], unitDefs);
  check('a teammate passes when the team holds both sides', team.success === true, team.error);
  gs.territoryState[SYRIA].owner = 'americans';
  gs.units[RED] = [{ type: 'cruiser', quantity: 1, owner: 'americans' }];
  const split = gs.moveUnits(RED, EAST, [{ type: 'cruiser', quantity: 1 }], unitDefs);
  check('split control inside the team still passes', split.success === true, split.error);
  gs.currentPlayerIndex = 2;
  gs.units[RED] = [{ type: 'destroyer', quantity: 1, owner: 'germans' }];
  const axis = gs.moveUnits(RED, EAST, [{ type: 'destroyer', quantity: 1 }], unitDefs);
  check('the other team is refused', axis.success === false, axis.error);

  gs.currentPlayerIndex = 0;
  gs.teamsEnabled = false;
  gs.territoryState[EGYPT].owner = 'british';
  gs.territoryState[SYRIA].owner = null;
  check('one unowned side closes the canal', gs.canalTransitAllowed(RED, EAST, 'british') === false);
  gs.territoryState[SYRIA].owner = 'british';
  gs.units[EAST] = [];
  gs.units[RED] = [];
  gs.units['Indian Ocean Sea Zone'] = [{ type: 'cruiser', quantity: 1, owner: 'british', movementUsed: 0, moved: false }];
  check('the open canal is one step of a longer reach',
    gs.canSeaUnitReach('Indian Ocean Sea Zone', EAST, 2, 'british', false) === true);

  gs.turnPhase = TURN_PHASES.COMBAT;
  gs.currentPlayerIndex = 2;
  gs.territoryState[EGYPT].owner = 'british';
  gs.territoryState[SYRIA].owner = 'british';
  gs.moveHistory = [
    { from: RED, to: EAST, player: 'germans', units: [{ type: 'destroyer', quantity: 1 }] },
    { from: 'Central Mediteranean Sea Zone', to: EAST, player: 'germans', units: [{ type: 'cruiser', quantity: 1 }] },
  ];
  const retreat = gs.getRetreatDestinations(EAST);
  check('a naval retreat cannot use the closed canal', !retreat.includes(RED), retreat);
  check('a normal sea origin is still a retreat', retreat.includes('Central Mediteranean Sea Zone'), retreat);
  gs.teamsEnabled = true;
  gs.territoryState[EGYPT].owner = 'germans';
  gs.territoryState[SYRIA].owner = 'germans';
  check('the canal retreat is offered once the mover\'s team holds both sides',
    gs.getRetreatDestinations(EAST).includes(RED));
}

console.log('=== D. canals text and Panama team ===');
{
  const html = RulesPanel.prototype._getContent.call({});
  check('the Canals section title and text are in the rules',
    html.includes(`<h3>${CANALS_RULES_TITLE}</h3>`)
    && html.includes(CANALS_RULES_TEXT)
    && html.includes('value="canals"')
    && html.includes('id="rules-canals"'));
  check('the Canals paragraph is text', !html.includes(`<p>${CANALS_RULES_TEXT}<script`));

  const territories = [
    { name: 'Carribean Sea Zone', isWater: true, connections: ['West Panama Sea Zone', 'Panama'] },
    { name: 'West Panama Sea Zone', isWater: true, connections: ['Carribean Sea Zone', 'Panama'] },
    { name: 'Panama', isWater: false, connections: ['Carribean Sea Zone', 'West Panama Sea Zone'] },
  ];
  const gs = board(territories, [US, UK, DE], 1);
  gs.teamsEnabled = true;
  gs.territoryState.Panama.owner = 'americans';
  gs.units['Carribean Sea Zone'] = [{ type: 'destroyer', quantity: 1, owner: 'british' }];
  const ally = gs.moveUnits('Carribean Sea Zone', 'West Panama Sea Zone', [{ type: 'destroyer', quantity: 1 }], unitDefs);
  check('a teammate transits Panama when the team holds Panama', ally.success === true, ally.error);
  gs.currentPlayerIndex = 2;
  gs.units['West Panama Sea Zone'] = [{ type: 'cruiser', quantity: 1, owner: 'germans' }];
  const other = gs.moveUnits('West Panama Sea Zone', 'Carribean Sea Zone', [{ type: 'cruiser', quantity: 1 }], unitDefs);
  check('a player outside that team cannot transit Panama', other.success === false, other.error);
}

console.log('=== E. Match bar stays off the map ===');
{
  const css = readFileSync(join(root, 'style.css'), 'utf8');
  const panel = readFileSync(join(root, 'src/ui/matchLogPanel.js'), 'utf8');
  const discord = readFileSync(join(root, 'src/multiplayer/discordTurnPing.js'), 'utf8');
  check('the match panel is not displayed', /\.match-log-panel,\s*\n\.match-log-panel\.open \{\s*\n {2}display: none;/.test(css));
  check('no desktop rule paints the match bar', !/\.match-log-panel\s*\{[^}]*display:\s*block/.test(css));
  check('show does not uncover the bar', !panel.includes("classList.remove('hidden')"));
  check('turn ping formatter is still the shared summary', discord.includes('export function formatTurnPingSummary'));
}

console.log('=== F. collapsible log ===');
{
  const gs = new GameState({ risk: { factions: [] } }, [], []);
  gs.players = [DE, UK];
  gs.currentPlayerIndex = 0;
  gs.phase = GAME_PHASES.PLAYING;
  gs.round = 2;
  quiet(gs);
  const log = new ActionLog();
  log.setGameState(gs);
  log.logTurnStart(DE, 2);
  log.logPhaseChange('Combat Movement', DE);
  log.logAttack('Alaska', 'Soviet Far East', DE, UK, [{ type: 'infantry', quantity: 2 }]);
  log.logPhaseChange('Conduct Combat', DE);
  log.log('combat', { message: 'Battle at Soviet Far East', territory: 'Soviet Far East', color: '#446' });
  const tree = buildLogDisclosure(log.entries);
  check('one turn row, titled, with phases still holding the move lines',
    tree.length === 1
    && tree[0].title === 'Round 2 — Germany'
    && tree[0].phases.map((phase) => phase.title).join('|') === 'Combat Movement|Conduct Combat'
    && tree[0].phases[0].entries.length === 1
    && String(tree[0].phases[0].entries[0].data.message).includes('Germany moved 2 infantry from Alaska to Soviet Far East'),
    tree);
  const hostileName = '<img src=x onerror=alert(1)>';
  log.entries[0].player.name = hostileName;
  const escaped = buildLogDisclosure(log.entries);
  check('the turn title keeps the name as text', escaped[0].title === `Round 2 — ${hostileName}`);
  const panel = new PlayerPanel();
  panel.gameState = gs;
  panel.actionLog = log;
  const nasty = panel._renderLogTab();
  check('a hostile name is escaped in the log html', nasty.includes('&lt;img') && !nasty.includes('<img src=x'));
  log.entries[0].player.name = 'Germany';

  gs.matchLog = [{
    key: '2:germans',
    round: 2,
    playerId: 'germans',
    playerName: 'Germany',
    lines: ['-1x Infantry lost Alaska - UK', '-No units lost'],
  }];
  const withLoss = buildLogDisclosure(log.entries, lossSectionsForLog(log.entries, gs));
  const lossPhase = withLoss[0].phases.find((phase) => phase.title === 'Losses');
  check('synced loss lines join that turn and quiet lines stay out',
    lossPhase && lossPhase.entries.length === 1 && lossPhase.entries[0].data.message === '-1x Infantry lost Alaska - UK',
    withLoss[0].phases.map((phase) => phase.title));

  const closed = panel._renderLogTab();
  check('turns and phases start collapsed',
    closed.includes('Round 2 — Germany')
    && closed.includes('aria-expanded="false"')
    && !closed.includes('aria-expanded="true"')
    && closed.includes('type="button"')
    && closed.includes('Germany moved 2 infantry from Alaska to Soviet Far East'));
  panel._logOpenTurns.add(tree[0].key);
  panel._logOpenPhases.add(tree[0].phases[0].key);
  log.logPhaseChange('Non-Combat Movement', DE);
  log.log('ncm', {
    message: 'Germany moved 1 infantry from Home to Alaska',
    from: 'Home',
    to: 'Alaska',
    units: [{ type: 'infantry', quantity: 1 }],
  });
  const opened = panel._renderLogTab();
  check('a new phase does not close the turn or the phase already open',
    opened.includes(`data-log-key="${tree[0].key}" aria-expanded="true"`)
    && opened.includes(`data-log-key="${tree[0].phases[0].key}" aria-expanded="true"`)
    && opened.includes('Non-Combat Movement')
    && opened.includes('aria-expanded="false"'));
  const button = {
    attrs: { 'data-log-key': tree[0].phases[1].key, 'data-log-toggle': 'phase', 'aria-expanded': 'false' },
    getAttribute(name) { return this.attrs[name]; },
    setAttribute(name, value) { this.attrs[name] = value; },
    nextElementSibling: { hidden: true },
  };
  panel._toggleLogDisclosure(button);
  check('opening a phase sets aria-expanded and reveals the panel',
    button.attrs['aria-expanded'] === 'true' && button.nextElementSibling.hidden === false);

  const css = readFileSync(join(root, 'style.css'), 'utf8');
  check('disclosure rows are at least 44px', /\.pp-log-disclosure \{[\s\S]*?min-height:\s*44px/.test(css));
  check('the log scroller still pans', /\.pp-log-entries \{[\s\S]*?touch-action:\s*pan-y/.test(css));
  const archive = readFileSync(join(root, 'src/ui/gameLogArchive.js'), 'utf8');
  check('Game Logs uses its own flat list, not the log-tab disclosure',
    archive.includes('function renderGameLogDetail')
    && archive.includes('game-log-lines')
    && !archive.includes('buildLogDisclosure'));
}

console.log(failures === 0 ? '\nall unified.83 checks passed' : `\n${failures} FAILURES`);
process.exit(failures === 0 ? 0 : 1);

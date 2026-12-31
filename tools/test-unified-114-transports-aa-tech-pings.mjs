// V2.81.57-unified.121 — one transport can leave a multi-transport sea zone,
// captured AA guns wait a turn, No Technology skips Develop Tech, and turn
// pings start with the game code and list naval losses with the sea zone.
// Run: node tools/test-unified-114-transports-aa-tech-pings.mjs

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

function makeEl() {
  return {
    id: '',
    className: '',
    innerHTML: '',
    textContent: '',
    style: {},
    dataset: {},
    children: [],
    classList: { add() {}, remove() {}, contains() { return false; }, toggle() {} },
    appendChild(child) { this.children.push(child); return child; },
    querySelector() { return null; },
    querySelectorAll() { return []; },
    addEventListener() {},
    setAttribute() {},
    removeAttribute() {},
    contains() { return false; },
  };
}

globalThis.document ??= {
  documentElement: makeEl(),
  body: makeEl(),
  createElement: makeEl,
  getElementById() { return makeEl(); },
};

const unitDefs = JSON.parse(readFileSync(join(root, 'data/units.json'), 'utf8'));
const { GAME_VERSION, SCHEMA_VERSION } = await import(pathToFileURL(join(root, 'src/version.js')).href);
const { GameState, GAME_PHASES, TURN_PHASES } = await import(pathToFileURL(join(root, 'src/state/gameState.js')).href);
const { PlayerPanel } = await import(pathToFileURL(join(root, 'src/ui/playerPanel.js')).href);
const { applyTerritoryCapture } = await import(pathToFileURL(join(root, 'src/state/combatFinalize.js')).href);
const { normalizeGameOptions, techAcquisitionLabel } = await import(pathToFileURL(join(root, 'src/gameOptions.js')).href);
const {
  bindDiscordTurnPing,
  buildDiscordTurnContent,
  formatRecipientLossSummary,
} = await import(pathToFileURL(join(root, 'src/multiplayer/discordTurnPing.js')).href);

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

function seaBoard() {
  const TERR = [
    { name: 'South Africa', isWater: false, connections: ['South Africa Sea Zone'] },
    { name: 'South Africa Sea Zone', isWater: true, connections: ['South Africa', 'Congo Sea Zone'] },
    { name: 'Congo Sea Zone', isWater: true, connections: ['South Africa Sea Zone', 'Congo'] },
    { name: 'Congo', isWater: false, connections: ['Congo Sea Zone'] },
  ];
  const gs = new GameState({ risk: { factions: [] } }, TERR.map((row) => ({ ...row, connections: row.connections.slice() })), []);
  quiet(gs);
  gs.players = [{ id: 'British', name: 'UK' }, { id: 'Germans', name: 'GE' }];
  gs.currentPlayerIndex = 0;
  gs.phase = GAME_PHASES.PLAYING;
  gs.turnPhase = TURN_PHASES.NON_COMBAT_MOVE;
  gs.territoryState = { 'South Africa': { owner: 'British' }, Congo: { owner: 'Germans' } };
  gs.playerState = { British: { ipcs: 20 }, Germans: { ipcs: 20 } };
  gs._unitDefs = unitDefs;
  return gs;
}

function transportCount(gs, zone, owner = 'British') {
  return (gs.units[zone] || [])
    .filter((unit) => unit.type === 'transport' && unit.owner === owner)
    .reduce((sum, unit) => sum + (Number(unit.quantity) || 0), 0);
}

console.log('=== stamp ===');
{
  const html = readFileSync(join(root, 'index.html'), 'utf8');
  check('display stamp is V2.81.57-unified.121', GAME_VERSION === STAMP);
  check('schema stays 13', SCHEMA_VERSION === 13);
  check('index.html pins .114', [
    `name="tr-game-version" content="${STAMP}"`,
    `window.__TR_GAME_VERSION = '${STAMP}'`,
    `var LOCKED = '${STAMP}'`,
    `style.css?v=${STAMP}`,
    `src/main.js?v=${STAMP}`,
  ].every((pin) => html.includes(pin)));
}

console.log('=== two transports, move one ===');
{
  const gs = seaBoard();
  gs.units = {
    'South Africa Sea Zone': [
      { type: 'transport', quantity: 1, owner: 'British', id: 'transport_1', cargo: [{ type: 'infantry', owner: 'British' }] },
      { type: 'transport', quantity: 1, owner: 'British', id: 'transport_2', cargo: [{ type: 'armour', owner: 'British' }] },
    ],
  };
  const panel = new PlayerPanel();
  panel.gameState = gs;
  panel.unitDefs = unitDefs;
  panel.territories = gs.territoryByName;
  const movable = panel._getMovableUnits(gs.territoryByName['South Africa Sea Zone'], gs.players[0]);
  const hulls = movable.filter((unit) => unit.type === 'transport');
  const shown = hulls.reduce((sum, unit) => sum + (Number(unit.quantity) || 0), 0);
  check('sea-zone panel shows both transports', shown === 2 && hulls.length === 2, hulls);

  const moved = gs.moveUnits('South Africa Sea Zone', 'Congo Sea Zone', [], unitDefs, { shipIds: ['transport_1'] });
  check('moving one transport succeeds', moved.success === true, moved);
  check('one transport stays in South Africa Sea Zone', transportCount(gs, 'South Africa Sea Zone') === 1, gs.units['South Africa Sea Zone']);
  check('one transport arrives in Congo Sea Zone', transportCount(gs, 'Congo Sea Zone') === 1, gs.units['Congo Sea Zone']);
  const stayed = (gs.units['South Africa Sea Zone'] || []).find((unit) => unit.type === 'transport');
  const arrived = (gs.units['Congo Sea Zone'] || []).find((unit) => unit.type === 'transport');
  check('the staying transport keeps its own cargo', (stayed?.cargo || []).some((item) => item.type === 'armour'), stayed);
  check('the moved transport keeps only its own cargo', (arrived?.cargo || []).length === 1 && arrived.cargo[0].type === 'infantry', arrived);
}

{
  const gs = seaBoard();
  gs.units = {
    'South Africa Sea Zone': [
      { type: 'transport', quantity: 2, owner: 'British', id: 'transport_9', cargo: [
        { type: 'infantry', owner: 'British' },
      ] },
    ],
  };
  const panel = new PlayerPanel();
  panel.gameState = gs;
  panel.unitDefs = unitDefs;
  panel.territories = gs.territoryByName;
  const movable = panel._getMovableUnits(gs.territoryByName['South Africa Sea Zone'], gs.players[0]);
  const hulls = movable.filter((unit) => unit.type === 'transport');
  const shown = hulls.reduce((sum, unit) => sum + (Number(unit.quantity) || 0), 0);
  check('a hybrid stack of two shows both transports', shown === 2 && hulls.length === 2, hulls);
  const loaded = (gs.units['South Africa Sea Zone'] || []).find((unit) => (unit.cargo || []).length > 0);
  const empty = (gs.units['South Africa Sea Zone'] || []).find((unit) => unit.id && !(unit.cargo || []).length);
  const moved = empty?.id
    ? gs.moveUnits('South Africa Sea Zone', 'Congo Sea Zone', [], unitDefs, { shipIds: [empty.id] })
    : { success: false };
  check('moving one split hull leaves the other behind', moved.success && transportCount(gs, 'South Africa Sea Zone') === 1
    && transportCount(gs, 'Congo Sea Zone') === 1, { src: gs.units['South Africa Sea Zone'], dst: gs.units['Congo Sea Zone'] });
  const stayed = (gs.units['South Africa Sea Zone'] || []).find((unit) => unit.type === 'transport');
  const arrived = (gs.units['Congo Sea Zone'] || []).find((unit) => unit.type === 'transport');
  check('the loaded hull stays with its cargo', stayed?.id === loaded.id && (stayed.cargo || []).some((item) => item.type === 'infantry'), stayed);
  check('the moved empty hull carries no cargo', (arrived?.cargo || []).length === 0, arrived);

  const saved = gs.toJSON();
  const resumed = seaBoard();
  resumed.loadFromJSON(saved);
  check('save and resume keeps one transport in each sea zone',
    transportCount(resumed, 'South Africa Sea Zone') === 1 && transportCount(resumed, 'Congo Sea Zone') === 1,
    { src: resumed.units['South Africa Sea Zone'], dst: resumed.units['Congo Sea Zone'] });
}

{
  const gs = seaBoard();
  gs.turnPhase = TURN_PHASES.COMBAT_MOVE;
  gs.units = {
    'South Africa Sea Zone': [
      { type: 'transport', quantity: 2, owner: 'British', cargo: [] },
    ],
  };
  const moved = gs.moveUnits('South Africa Sea Zone', 'Congo Sea Zone', [{ type: 'transport', quantity: 1 }], unitDefs);
  check('combat move can take one of two grouped transports', moved.success && transportCount(gs, 'South Africa Sea Zone') === 1
    && transportCount(gs, 'Congo Sea Zone') === 1, { moved, src: gs.units['South Africa Sea Zone'], dst: gs.units['Congo Sea Zone'] });
}

console.log('=== captured AA gun ===');
{
  const TERR = [
    { name: 'Germany', isWater: false, connections: ['France'] },
    { name: 'France', isWater: false, connections: ['Germany'] },
  ];
  const gs = new GameState({ risk: { factions: [] } }, TERR.map((row) => ({ ...row, connections: row.connections.slice() })), []);
  quiet(gs);
  gs.players = [{ id: 'British', name: 'UK' }, { id: 'Germans', name: 'GE' }];
  gs.currentPlayerIndex = 0;
  gs.phase = GAME_PHASES.PLAYING;
  gs.turnPhase = TURN_PHASES.NON_COMBAT_MOVE;
  gs.territoryState = { Germany: { owner: 'Germans', isCapital: true }, France: { owner: 'British' } };
  gs.playerState = {
    British: { ipcs: 10, capitalTerritory: 'France' },
    Germans: { ipcs: 10, capitalTerritory: 'Germany' },
  };
  gs.units = {
    Germany: [
      { type: 'aaGun', quantity: 1, owner: 'Germans' },
      { type: 'infantry', quantity: 1, owner: 'British' },
    ],
    France: [{ type: 'infantry', quantity: 1, owner: 'British' }],
  };
  const cap = applyTerritoryCapture(gs, 'Germany', { playerId: 'British', unitDefs });
  const gun = (gs.units.Germany || []).find((unit) => unit.type === 'aaGun');
  check('captured AA gun changes owner', cap.captured && gun?.owner === 'British', gun);
  const blocked = gs.moveUnits('Germany', 'France', [{ type: 'aaGun', quantity: 1 }], unitDefs);
  check('captured AA gun cannot move in the same Non-Combat Move', blocked.success === false, blocked);
  check('captured AA gun stays in the captured capital', (gs.units.Germany || []).some((unit) => unit.type === 'aaGun' && unit.owner === 'British'));

  gs.currentPlayerIndex = 1;
  gs.nextTurn();
  gs.currentPlayerIndex = 0;
  gs.turnPhase = TURN_PHASES.NON_COMBAT_MOVE;
  gs._clearMovedFlags();
  const later = gs.moveUnits('Germany', 'France', [{ type: 'aaGun', quantity: 1 }], unitDefs);
  check('captured AA gun can move on a later turn', later.success === true, later);

  gs.units.Germany = [
    { type: 'aaGun', quantity: 1, owner: 'British', capturedThisTurn: true },
    { type: 'aaGun', quantity: 1, owner: 'British' },
    { type: 'infantry', quantity: 1, owner: 'British' },
  ];
  gs.turnPhase = TURN_PHASES.NON_COMBAT_MOVE;
  const ownGun = gs.moveUnits('Germany', 'France', [{ type: 'aaGun', quantity: 1 }], unitDefs);
  check('an uncaptured AA gun can still move beside a captured gun', ownGun.success === true, ownGun);
  const leftover = (gs.units.Germany || []).find((unit) => unit.type === 'aaGun');
  check('the captured AA gun stays behind', leftover?.capturedThisTurn === true, leftover);

  gs.units.France = [
    { type: 'aaGun', quantity: 1, owner: 'British', capturedThisTurn: false },
    { type: 'infantry', quantity: 1, owner: 'Germans' },
  ];
  gs.currentPlayerIndex = 1;
  gs.turnPhase = TURN_PHASES.NON_COMBAT_MOVE;
  const recapture = applyTerritoryCapture(gs, 'France', { playerId: 'Germans', unitDefs });
  const recaptured = (gs.units.France || []).find((unit) => unit.type === 'aaGun');
  check('recapture flips AA ownership again', recapture.captured && recaptured?.owner === 'Germans', recaptured);
}

console.log('=== No Technology ===');
{
  check('No Technology is a tech-acquisition choice', techAcquisitionLabel('none') === 'No Technology');
  check('old saves keep dice tech', normalizeGameOptions({}).techAcquisition === 'dice');
  check('none is kept when selected', normalizeGameOptions({ techAcquisition: 'none' }).techAcquisition === 'none');

  const gs = seaBoard();
  gs.gameOptions = normalizeGameOptions({ techAcquisition: 'none' });
  gs.turnPhase = TURN_PHASES.DEVELOP_TECH;
  gs.round = 1;
  gs.skipDevelopTechIfOff();
  check('No Technology skips Develop Tech', gs.turnPhase === TURN_PHASES.PURCHASE, gs.turnPhase);
  check('dice cannot be bought', gs.purchaseTechDice('British', 1) === false);
  check('dice cannot be rolled', gs.rollTechDice('British').success === false);
  check('a technology cannot be bought', gs.buyTech('British', 'jets') === false);
  const logged = (gs.turnEvents || []).some((ev) => ev.type === 'tech' && ev.message === 'Technology is not available this game.');
  check('log uses the exact No Technology copy', logged, gs.turnEvents);
  const pane = (gs.phaseLog || []).some((row) => row?.type === 'tech' && row?.data?.message === 'Technology is not available this game.');
  check('side-pane log uses the exact No Technology copy', pane, gs.phaseLog);

  gs.currentPlayerIndex = 1;
  gs.nextTurn();
  check('the next player also skips Develop Tech', gs.turnPhase === TURN_PHASES.PURCHASE, gs.turnPhase);
  const both = (gs.turnEvents || []).filter((ev) => ev.message === 'Technology is not available this game.');
  check('each player gets the Develop Technology line', both.length >= 2, both);
}

console.log('=== turn pings ===');
{
  const content = buildDiscordTurnContent({
    discordUserId: '123456789012345678',
    faction: 'British',
    phase: 'Purchase',
    gameCode: 'HENV42',
    summary: '-No units lost\n-No territories lost',
    deepLink: 'https://tactical-risk20.vercel.app/?code=HENV42',
  });
  check('ping first line is the game code', content.split('\n')[0] === 'HENV42', content);

  const gs = seaBoard();
  gs.currentPlayerIndex = 1;
  gs.turnPhase = TURN_PHASES.COMBAT;
  gs.units = {
    'South Africa Sea Zone': [
      { type: 'destroyer', quantity: 1, owner: 'Germans' },
      { type: 'battleship', quantity: 2, owner: 'British' },
    ],
  };
  gs.combatQueue = ['South Africa Sea Zone'];
  Math.random = () => 0.01;
  let result;
  let guard = 0;
  do {
    result = gs.resolveCombat('South Africa Sea Zone', unitDefs);
  } while (result && !result.resolved && ++guard < 20);
  const german = formatRecipientLossSummary(gs.turnEvents, { recipientId: 'Germans', players: gs.players });
  check('ping lists a lost destroyer with its sea zone', german.includes('-1x Destroyer lost South Africa Sea Zone'), german);

  const scrap = seaBoard();
  scrap.currentPlayerIndex = 1;
  scrap.turnPhase = TURN_PHASES.COMBAT;
  scrap.units = {
    'South Africa Sea Zone': [
      { type: 'destroyer', quantity: 1, owner: 'Germans' },
      { type: 'transport', quantity: 1, owner: 'British', cargo: [{ type: 'infantry', owner: 'British' }] },
    ],
  };
  scrap.combatQueue = ['South Africa Sea Zone'];
  Math.random = () => 0.01;
  guard = 0;
  do {
    result = scrap.resolveCombat('South Africa Sea Zone', unitDefs);
  } while (result && !result.resolved && ++guard < 20);
  const brit = formatRecipientLossSummary(scrap.turnEvents, { recipientId: 'British', players: scrap.players });
  check('ping lists a lost transport and cargo with the sea zone',
    brit.includes('Transport') && brit.includes('South Africa Sea Zone') && brit.includes('Infantry'), brit);
  check('quiet line stays when nothing was lost',
    formatRecipientLossSummary([], { recipientId: 'British', players: scrap.players }).includes('-No units lost'));
}

{
  const gs = seaBoard();
  gs.localPlay = false;
  gs.players = [
    { id: 'British', name: 'Bastion' },
    { id: 'Germans', name: 'Robert007' },
  ];
  gs.currentPlayerIndex = 0;
  gs.turnPhase = TURN_PHASES.DEVELOP_TECH;
  const posts = [];
  bindDiscordTurnPing(gs, {
    getGameId: () => 'HENV42',
    post: (_url, content) => { posts.push(content); return { ok: true }; },
    storage: { getItem() { return null; }, setItem() {} },
  });
  gs.currentPlayerIndex = 1;
  gs._notify = GameState.prototype._notify.bind(gs);
  gs._notify();
  await new Promise((resolve) => setTimeout(resolve, 20));
  check('live ping first line is the game code', (posts[0] || '').split('\n')[0] === 'HENV42', posts[0]);
}

if (failures) {
  console.error(`\n${failures} failed`);
  process.exit(1);
}
console.log('\nunified-114 checks passed');

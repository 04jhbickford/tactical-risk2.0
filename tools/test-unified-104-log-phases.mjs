// V2.81.57-unified.107 — right-pane Log keeps every phase across save, sync, and reload.
// Run: node tools/test-unified-104-log-phases.mjs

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
  documentElement: { classList: { add() {}, remove() {}, toggle() {} } },
  body: makeEl(),
  addEventListener() {},
};
globalThis.Image ??= class Image { set src(_) {} };

const { GAME_VERSION, SCHEMA_VERSION } = await import(pathToFileURL(join(root, 'src/version.js')).href);
const { GameState, GAME_PHASES, TURN_PHASES } = await import(pathToFileURL(join(root, 'src/state/gameState.js')).href);
const { ActionLog, buildLogDisclosure, lossSectionsForLog, panelLogView } = await import(pathToFileURL(join(root, 'src/ui/actionLog.js')).href);
const { PlayerPanel } = await import(pathToFileURL(join(root, 'src/ui/playerPanel.js')).href);

const STAMP = 'V2.81.57-unified.107';
let failures = 0;
const check = (label, cond, extra) => {
  if (!cond) {
    failures += 1;
    console.error('FAIL:', label, extra === undefined ? '' : extra);
  } else console.log('ok  :', label);
};

function quiet(gs) {
  gs.autoSave = () => {};
  gs._emitLedger = () => {};
}

function board() {
  const lands = [
    { name: 'Germany', isWater: false, connections: ['Poland'], production: 10 },
    { name: 'Poland', isWater: false, connections: ['Germany'], production: 3 },
  ];
  const gs = new GameState({ risk: { factions: [] } }, lands, []);
  gs.players = [
    { id: 'germans', name: 'Germany', color: '#555', isAI: false },
    { id: 'british', name: 'Medium Bot', color: '#246', isAI: true },
  ];
  gs.currentPlayerIndex = 0;
  gs.phase = GAME_PHASES.PLAYING;
  gs.turnPhase = TURN_PHASES.PURCHASE;
  gs.round = 5;
  gs.playerState = {
    germans: { ipcs: 40, capitalTerritory: 'Germany', hasPlacedCapital: true },
    british: { ipcs: 30, capitalTerritory: 'Poland', hasPlacedCapital: true },
  };
  gs.territoryState = {
    Germany: { owner: 'germans', isCapital: true },
    Poland: { owner: 'british', isCapital: true },
  };
  gs.units = {
    Germany: [{ type: 'infantry', quantity: 4, owner: 'germans' }],
    Poland: [{ type: 'infantry', quantity: 2, owner: 'british' }],
  };
  quiet(gs);
  return gs;
}

function phaseTitles(tree, turnTitle) {
  const turn = tree.flatMap((round) => round.turns || []).find((item) => item.title === turnTitle)
    || tree[0]?.turns?.[0];
  return (turn?.phases || []).map((phase) => phase.title);
}

function namedFive(titles) {
  const want = ['Purchases', 'Combat Moves', 'Conduct Combat', 'Non-Combat Moves', 'Mobilize'];
  const got = titles.filter((title) => want.includes(title));
  return got.join('|') === want.join('|');
}

function logFullTurn(log, player, { ai = false } = {}) {
  const write = ai
    ? (type, data) => log.logLocal(type, { ...data, ai: true }, player)
    : (type, data) => log.log(type, data, player);
  log.logTurnStart(player, 5);
  write('phase', { message: `${player.name}: Purchase Units`, phase: 'Purchase Units' });
  write('purchase', { message: `${player.name} purchased 2 Infantry`, units: [{ type: 'infantry', quantity: 2 }] });
  write('phase', { message: `${player.name}: Combat Movement`, phase: 'Combat Movement' });
  write('attack', {
    message: `${player.name} moved 2 infantry from Germany to Poland`,
    from: 'Germany',
    to: 'Poland',
    units: [{ type: 'infantry', quantity: 2 }],
  });
  write('phase', { message: `${player.name}: Conduct Combat`, phase: 'Conduct Combat' });
  write('combat', { message: `Battle at Poland`, territory: 'Poland' });
  write('phase', { message: `${player.name}: Non-Combat Movement`, phase: 'Non-Combat Movement' });
  write('ncm', {
    message: `${player.name} moved 1 infantry from Poland to Germany`,
    from: 'Poland',
    to: 'Germany',
    units: [{ type: 'infantry', quantity: 1 }],
  });
  write('phase', { message: `${player.name}: Mobilize Units`, phase: 'Mobilize Units' });
  write('mobilize', {
    message: '1 Infantry → Germany',
    territory: 'Germany',
    units: [{ type: 'infantry', quantity: 1 }],
  });
}

function addCombatEvent(gs, player) {
  gs.turnEvents = [{
    type: 'combat',
    playerId: player.id,
    round: 5,
    turnOwnerId: player.id,
    territory: 'Poland',
    attacker: player.name,
    defender: 'UK',
    attackerId: player.id,
    defenderId: 'british',
    attackerLosses: { infantry: 1 },
    defenderLosses: { infantry: 1 },
    outcome: 'attacker',
  }];
  gs._rebuildMatchLog();
}

function observerTree(saved) {
  const observerMem = new Map();
  const previous = globalThis.localStorage;
  globalThis.localStorage = {
    get length() { return observerMem.size; },
    key(index) { return [...observerMem.keys()][index] ?? null; },
    getItem(key) { return observerMem.has(key) ? observerMem.get(key) : null; },
    setItem(key, value) { observerMem.set(key, String(value)); },
    removeItem(key) { observerMem.delete(key); },
  };
  const gs = board();
  gs.loadFromJSON(saved);
  const log = new ActionLog();
  log.setGameState(gs);
  const view = panelLogView(log.entries, gs);
  const tree = buildLogDisclosure(view.local, lossSectionsForLog(view.local, gs));
  globalThis.localStorage = previous;
  return { gs, log, tree };
}

console.log('=== stamp ===');
{
  const html = readFileSync(join(root, 'index.html'), 'utf8');
  check('display stamp is V2.81.57-unified.107', GAME_VERSION === STAMP);
  check('schema stays 12', SCHEMA_VERSION === 12);
  check('index.html pins .104', [
    'name="tr-game-version" content="V2.81.57-unified.107"',
    "window.__TR_GAME_VERSION = 'V2.81.57-unified.107'",
    "var LOCKED = 'V2.81.57-unified.107'",
    'style.css?v=V2.81.57-unified.107',
    'src/main.js?v=V2.81.57-unified.107',
  ].every((pin) => html.includes(pin)));
  check('no .104 pin remains', !html.includes('unified.103'));
}

console.log('=== human turn survives save and an empty observer log ===');
{
  const gs = board();
  const log = new ActionLog();
  log.setGameState(gs);
  const player = gs.players[0];
  logFullTurn(log, player);
  addCombatEvent(gs, player);
  const saved = gs.toJSON();
  check('save keeps schema 12', saved.version === 12);
  check('save carries compact phaseLog rows', Array.isArray(saved.phaseLog) && saved.phaseLog.length >= 5, saved.phaseLog);
  check('phaseLog does not copy combat volley lines',
    !(saved.phaseLog || []).some((row) => /lost Poland/i.test(String(row?.data?.message || ''))),
    saved.phaseLog);

  const { tree, log: observer } = observerTree(saved);
  const titles = phaseTitles(tree, 'Germany Turn 5');
  check('observer with no local log still sees every phase', namedFive(titles), titles);
  check('observer log has no generic Moves section', !titles.includes('Moves'), titles);
  check('observer hydrated purchase, combat move, ncm, and mobilize',
    observer.entries.some((entry) => entry.type === 'purchase')
    && observer.entries.some((entry) => entry.type === 'attack')
    && observer.entries.some((entry) => entry.type === 'ncm')
    && observer.entries.some((entry) => entry.type === 'mobilize'),
    observer.entries.map((entry) => entry.type));
}

console.log('=== AI logLocal turn also syncs every phase ===');
{
  const gs = board();
  gs.currentPlayerIndex = 1;
  const log = new ActionLog();
  log.setGameState(gs);
  const bot = gs.players[1];
  logFullTurn(log, bot, { ai: true });
  addCombatEvent(gs, bot);
  const { tree } = observerTree(gs.toJSON());
  const titles = phaseTitles(tree, 'Medium Bot Turn 5');
  check('AI observer sees Purchases through Mobilize', namedFive(titles), titles);
}

console.log('=== old save without phaseLog still hydrates ===');
{
  const gs = board();
  const saved = gs.toJSON();
  delete saved.phaseLog;
  saved.turnEvents = [{
    type: 'combat',
    playerId: 'germans',
    round: 5,
    turnOwnerId: 'germans',
    territory: 'Poland',
    attacker: 'Germany',
    defender: 'UK',
    attackerId: 'germans',
    defenderId: 'british',
    attackerLosses: { infantry: 1 },
    defenderLosses: { infantry: 1 },
  }, {
    type: 'tech',
    playerId: 'germans',
    round: 5,
    turnOwnerId: 'germans',
    message: 'Germany researched Jets',
    techId: 'jets',
  }];
  const loaded = board();
  loaded.loadFromJSON(saved);
  check('old save loads without throwing and keeps schema 12', loaded.toJSON().version === 12);
  const log = new ActionLog();
  log.setGameState(loaded);
  const view = panelLogView(log.entries, loaded);
  const tree = buildLogDisclosure(view.local, lossSectionsForLog(view.local, loaded));
  const titles = phaseTitles(tree, 'Germany Turn 5');
  check('old save still shows Conduct Combat from turnEvents', titles.includes('Conduct Combat'), titles);
  check('old save can still show a synced tech line',
    view.local.some((entry) => String(entry.data?.message || '').includes('Germany researched Jets')),
    view.local.map((entry) => entry.data?.message));
}

console.log('=== a second battle at the same territory still files Conduct Combat ===');
{
  const gs = board();
  gs.turnEvents = [
    {
      type: 'combat', playerId: 'british', round: 5, turnOwnerId: 'british',
      territory: 'Poland', attacker: 'Medium Bot', defender: 'Germany',
      attackerId: 'british', defenderId: 'germans',
      attackerLosses: { infantry: 1 }, defenderLosses: { infantry: 1 },
      casualtyOrder: [{ kind: 'volley', n: 1, attackerLosses: { infantry: 1 }, defenderLosses: { infantry: 1 } }],
    },
    {
      type: 'combat', playerId: 'germans', round: 5, turnOwnerId: 'germans',
      territory: 'Poland', attacker: 'Germany', defender: 'Medium Bot',
      attackerId: 'germans', defenderId: 'british',
      attackerLosses: { infantry: 1 }, defenderLosses: { infantry: 1 },
      casualtyOrder: [{ kind: 'volley', n: 1, attackerLosses: { infantry: 1 }, defenderLosses: { infantry: 1 } }],
    },
  ];
  const sections = lossSectionsForLog([], gs);
  const german = sections.find((section) => section.playerId === 'germans' && section.phase === 'Conduct Combat');
  const bot = sections.find((section) => section.playerId === 'british' && section.phase === 'Conduct Combat');
  check('the first fight keeps Conduct Combat', !!bot && bot.lines.length > 0, sections);
  check('the later fight at the same territory also keeps Conduct Combat', !!german && german.lines.length > 0, sections);
}

console.log('=== right-pane render lists the hydrated phases ===');
{
  const gs = board();
  const log = new ActionLog();
  log.setGameState(gs);
  logFullTurn(log, gs.players[0]);
  addCombatEvent(gs, gs.players[0]);
  const { gs: remote } = observerTree(gs.toJSON());
  const panel = new PlayerPanel();
  panel.gameState = remote;
  const remoteLog = new ActionLog();
  remoteLog.entries = [];
  remoteLog.gameState = remote;
  panel.setActionLog(remoteLog);
  const html = panel._renderLogTab();
  check('rendered log names Purchases', html.includes('Purchases'), html.slice(0, 500));
  check('rendered log names Combat Moves', html.includes('Combat Moves'));
  check('rendered log names Conduct Combat', html.includes('Conduct Combat'));
  check('rendered log names Non-Combat Moves', html.includes('Non-Combat Moves'));
  check('rendered log names Mobilize', html.includes('Mobilize'));
  check('rendered log has no generic Moves section', !/>Moves</.test(html) && !html.includes('>Moves<'));
}

if (failures) {
  console.error(`\n${failures} failed`);
  process.exit(1);
}
console.log('\nAll unified.106 log phase checks passed');

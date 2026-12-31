// V2.81.57-unified.122 — grey undo and undone lines in the Log.
// Run: node tools/test-unified-96-undo-log-style.mjs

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

const { GAME_VERSION, SCHEMA_VERSION } = await import(pathToFileURL(join(root, 'src/version.js')).href);
const { GameState, GAME_PHASES, TURN_PHASES } = await import(pathToFileURL(join(root, 'src/state/gameState.js')).href);
const actionMod = await import(pathToFileURL(join(root, 'src/ui/actionLog.js')).href);
const { PlayerPanel } = await import(pathToFileURL(join(root, 'src/ui/playerPanel.js')).href);
const archiveMod = await import(pathToFileURL(join(root, 'src/ui/gameLogArchive.js')).href);
const {
  ActionLog,
  LOG_UNDO_MARK,
  logLineUndoRole,
  moveLineKey,
  undoneMoveIds,
} = actionMod;

const unitDefs = JSON.parse(readFileSync(join(root, 'data/units.json'), 'utf8'));

function linkKey(entry) {
  return typeof moveLineKey === 'function' ? moveLineKey(entry) : entry?.data?.moveId;
}
let failures = 0;
const check = (label, cond, extra) => {
  if (!cond) {
    failures += 1;
    console.error('FAIL:', label, extra === undefined ? '' : extra);
  } else console.log('ok  :', label);
};

function lin(channel) {
  const c = channel / 255;
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}
function luminance(rgb) {
  return 0.2126 * lin(rgb[0]) + 0.7152 * lin(rgb[1]) + 0.0722 * lin(rgb[2]);
}
function contrast(fg, bg) {
  const a = luminance(fg);
  const b = luminance(bg);
  const hi = Math.max(a, b);
  const lo = Math.min(a, b);
  return (hi + 0.05) / (lo + 0.05);
}

function quiet(gs) {
  gs._notify = () => {};
  gs.autoSave = () => {};
  gs._emitLedger = () => {};
}

function playing(turnPhase, matchId) {
  const territories = [
    { name: 'Germany', isWater: false, connections: ['Poland'] },
    { name: 'Poland', isWater: false, connections: ['Germany'] },
  ];
  const gs = new GameState({ risk: { factions: [] } }, territories, []);
  gs.players = [
    { id: 'germans', name: 'Germany', color: '#445' },
    { id: 'russians', name: 'Russia', color: '#844' },
  ];
  gs.currentPlayerIndex = 0;
  gs.phase = GAME_PHASES.PLAYING;
  gs.turnPhase = turnPhase;
  gs.round = 1;
  gs.localMatchId = matchId;
  gs.playerState = {
    germans: { ipcs: 40, capitalTerritory: 'Germany', hasPlacedCapital: true },
    russians: { ipcs: 30, capitalTerritory: 'Poland', hasPlacedCapital: true },
  };
  gs.territoryState = {
    Germany: { owner: 'germans' },
    Poland: { owner: 'germans' },
  };
  gs.units = {
    Germany: [
      { type: 'factory', quantity: 1, owner: 'germans' },
      { type: 'infantry', quantity: 6, owner: 'germans' },
    ],
    Poland: [],
  };
  gs.friendlyTerritoriesAtTurnStart = new Set(['Germany', 'Poland']);
  quiet(gs);
  return gs;
}

function classAround(html, snippet) {
  const at = html.indexOf(snippet);
  if (at < 0) return '';
  const divStart = html.lastIndexOf('<div class="pp-log-entry', at);
  const btnStart = html.lastIndexOf('<button type="button" class="pp-log-entry', at);
  const start = Math.max(divStart, btnStart);
  const end = html.indexOf('>', start);
  return start < 0 ? '' : html.slice(start, end);
}

function countToken(html, token) {
  return html.split(token).length - 1;
}

console.log('=== stamp and contrast ===');
{
  const html = readFileSync(join(root, 'index.html'), 'utf8');
  const css = readFileSync(join(root, 'style.css'), 'utf8');
  check('display stamp is V2.81.57-unified.122', GAME_VERSION === 'V2.81.57-unified.122');
  check('schema stays 13', SCHEMA_VERSION === 13);
  check('index.html pins .97', [
    'name="tr-game-version" content="V2.81.57-unified.122"',
    "window.__TR_GAME_VERSION = 'V2.81.57-unified.122'",
    "var LOCKED = 'V2.81.57-unified.122'",
    'style.css?v=V2.81.57-unified.122',
    'src/main.js?v=V2.81.57-unified.122',
  ].every((pin) => html.includes(pin)));
  check('no .95 pin remains', !html.includes('unified.95') && !readFileSync(join(root, 'src/version.js'), 'utf8').includes("GAME_VERSION = 'V2.81.57-unified.95'"));
  const undoAt = css.indexOf('Undo rows reuse');
  check('grey and gold already exist above the undo rules',
    undoAt > 0 && css.indexOf('#888') >= 0 && css.indexOf('#888') < undoAt
    && css.indexOf('#ffd700') >= 0 && css.indexOf('#ffd700') < undoAt);
  const undoneRule = css.match(/\.pp-log-entry\.pp-log-undone \.pp-log-msg \{[^}]*\}/);
  check('the panel undone rule strikes the line',
    !!undoneRule && /text-decoration:\s*line-through/.test(undoneRule[0]) && /#888/.test(undoneRule[0]));
  // Measured log-panel pixels from the 1280 Log (mode rgb(22, 29, 48)),
  // which already includes the panel and the row's white tint.
  const measured = [22, 29, 48];
  const grey = contrast([136, 136, 136], measured);
  const dimmerFail = contrast([119, 119, 119], measured);
  check('grey #888 is the dimmest existing grey that stays WCAG AA',
    grey >= 4.5 && dimmerFail < 4.5 && grey < contrast([170, 170, 170], measured),
    { grey, dimmerFail });
  check('log scroller still pans on touch', css.includes('.pp-log-entries') && css.includes('touch-action: pan-y'));
}

console.log('=== one undo links the move and the renderer marks both ===');
{
  check('undo role helper is exported', typeof logLineUndoRole === 'function' && typeof undoneMoveIds === 'function');
  const gs = playing(TURN_PHASES.NON_COMBAT_MOVE, 'undo-one');
  const log = new ActionLog();
  log.setGameState(gs);
  log.logTurnStart(gs.currentPlayer, 1);
  log.logPhaseChange('Non-Combat Movement', gs.currentPlayer);
  const first = gs.moveUnits('Germany', 'Poland', [{ type: 'infantry', quantity: 2 }], unitDefs);
  log.logNonCombatMove('Germany', 'Poland', [{ type: 'infantry', quantity: 2 }], gs.currentPlayer);
  const second = gs.moveUnits('Germany', 'Poland', [{ type: 'infantry', quantity: 1 }], unitDefs);
  log.logNonCombatMove('Germany', 'Poland', [{ type: 'infantry', quantity: 1 }], gs.currentPlayer);
  log.logLocal('note', { message: 'still standing' });
  const undone = gs.undoLastMove();
  const moves = log.entries.filter((entry) => entry.type === 'ncm');
  const undos = log.entries.filter((entry) => entry.type === 'undo-move');
  check('the last move undo carries undoOf for that move only',
    first.success === true
    && second.success === true
    && undone.success === true
    && moves.length === 2
    && undos.length === 1
    && moves[0].data.moveId
    && moves[1].data.moveId
    && moves[0].data.moveId !== moves[1].data.moveId
    && undos[0].data.undoOf === linkKey(moves[1])
    && undos[0].data.undoOf !== linkKey(moves[0])
    && !Object.prototype.hasOwnProperty.call(moves[0].data, 'undone')
    && !Object.prototype.hasOwnProperty.call(moves[1].data, 'undone'),
    { moves: moves.map((entry) => entry.data.moveId), undoOf: undos[0]?.data?.undoOf });
  const synced = JSON.stringify(gs.toJSON());
  check('the synced game doc keeps the undo link on phaseLog and no CSS mark',
    synced.includes('undoOf') && !synced.includes('pp-log-undo'));

  const panel = new PlayerPanel();
  panel.gameState = gs;
  panel.actionLog = log;
  const html = panel._renderLogTab();
  const kept = classAround(html, 'moved 2 infantry');
  const struck = classAround(html, 'moved 1 infantry');
  const undoLine = classAround(html, 'Undo: 1 Infantry');
  check('the undone line is grey and struck, the other move is not',
    kept.includes('pp-log-entry') && !kept.includes('pp-log-undone') && !kept.includes('pp-log-undo')
    && struck.includes('pp-log-undone')
    && undoLine.includes('pp-log-undo'),
    { kept, struck, undoLine });
  check('the undo line begins with the accent mark',
    undoLine.includes('pp-log-undo')
    && html.includes(`pp-log-undo-mark" aria-hidden="true">${LOG_UNDO_MARK}`)
    && LOG_UNDO_MARK === '\u21B6'
    && countToken(html, LOG_UNDO_MARK) === 1);
  const plain = classAround(html, 'still standing');
  check('a line that was not undone is unchanged',
    (plain.startsWith('<div class="pp-log-entry"') || plain.startsWith('<button type="button" class="pp-log-entry'))
    && !plain.includes('pp-log-undo'));

  const roles = typeof logLineUndoRole === 'function'
    ? log.entries.map((entry) => logLineUndoRole(entry, undoneMoveIds(log.entries)))
    : [];
  check('the role helper matches the rendered classes',
    roles.filter((role) => role === 'undone').length === 1
    && roles.filter((role) => role === 'undo').length === 1
    && roles.filter((role) => role === '').length === log.entries.length - 2);

  undos[0].data.message = 'Undo: <img src=x onerror=alert(1)>';
  const hostile = panel._renderLogTab();
  check('undo text with HTML characters renders as text',
    hostile.includes('pp-log-undo')
    && hostile.includes('&lt;img src=x onerror=alert(1)&gt;')
    && !hostile.includes('<img src=x'));

  log.flush();
  const peer = new ActionLog();
  peer.setGameState(gs);
  const peerPanel = new PlayerPanel();
  peerPanel.gameState = gs;
  peerPanel.actionLog = peer;
  const peerHtml = peerPanel._renderLogTab();
  check('a reload shows the same marks',
    peer.entries.some((entry) => entry?.data?.undoOf === linkKey(moves[1]))
    && peerHtml.includes('pp-log-undone')
    && peerHtml.includes('pp-log-undo')
    && peerHtml.includes(LOG_UNDO_MARK)
    && peerHtml.includes('&lt;img src=x onerror=alert(1)&gt;')
    && !peerHtml.includes('<img src=x'));

  const snap = archiveMod.snapshotActionLog(log, gs);
  const page = archiveMod.renderGameLogsPage({ logs: snap ? [snap] : [], openId: snap?.id || '' });
  check('Game Logs uses the same marks from the stored link',
    Array.isArray(snap?.undoLinks)
    && snap.lines.every((line) => typeof line === 'string')
    && page.includes('game-log-undone')
    && page.includes('game-log-undo')
    && page.includes(LOG_UNDO_MARK)
    && page.includes('&lt;img'));
}

console.log('=== undo-all marks every undone line ===');
{
  const gs = playing(TURN_PHASES.NON_COMBAT_MOVE, 'undo-all');
  const log = new ActionLog();
  log.setGameState(gs);
  log.logPhaseChange('Non-Combat Movement', gs.currentPlayer);
  for (let i = 0; i < 3; i += 1) {
    const moved = gs.moveUnits('Germany', 'Poland', [{ type: 'infantry', quantity: 1 }], unitDefs);
    check(`move ${i + 1} lands`, moved.success === true, moved.error);
    log.logNonCombatMove('Germany', 'Poland', [{ type: 'infantry', quantity: 1 }], gs.currentPlayer);
  }
  log.logLocal('note', { message: 'not part of the undo' });
  const cleared = gs.undoAllMoves();
  const moves = log.entries.filter((entry) => entry.type === 'ncm');
  const undos = log.entries.filter((entry) => entry.type === 'undo-move');
  const ids = new Set(undos.map((entry) => entry?.data?.undoOf));
  check('undo-all links each undo to the move it undid',
    cleared.success === true
    && cleared.undone === 3
    && moves.length === 3
    && undos.length === 3
    && moves.every((entry) => ids.has(linkKey(entry))));
  const many = typeof undoneMoveIds === 'function'
    ? undoneMoveIds([
      ...moves,
      { type: 'undo-move', round: 1, player: { id: 'germans' }, data: { undoOf: moves.map((entry) => entry.data.moveId) } },
    ])
    : new Set();
  check('one undoOf list marks every move it names',
    moves.every((entry) => logLineUndoRole?.(entry, many) === 'undone')
    && logLineUndoRole?.({ type: 'ncm', data: { moveId: 'mv-other' } }, many) === '');
  const panel = new PlayerPanel();
  panel.gameState = gs;
  panel.actionLog = log;
  const html = panel._renderLogTab();
  check('every undone move is struck and every undo line has the mark',
    countToken(html, 'pp-log-undone') === 3
    && countToken(html, 'pp-log-undo"') === 3
    && countToken(html, LOG_UNDO_MARK) === 3);
  const plain = classAround(html, 'not part of the undo');
  check('the line undo-all did not touch stays plain',
    (plain.startsWith('<div class="pp-log-entry"') || plain.startsWith('<button type="button" class="pp-log-entry'))
    && !plain.includes('undone'));
}

console.log('=== old saves and purchase undo stay as they were ===');
{
  const gs = playing(TURN_PHASES.NON_COMBAT_MOVE, 'undo-old');
  const old = [
    {
      type: 'ncm',
      round: 1,
      timestamp: new Date(),
      player: { id: 'germans', name: 'Germany' },
      data: {
        message: 'Germany moved 1 infantry from Germany to Poland',
        from: 'Germany',
        to: 'Poland',
        units: [{ type: 'infantry', quantity: 1 }],
      },
    },
    {
      type: 'undo-move',
      round: 1,
      timestamp: new Date(),
      player: { id: 'germans', name: 'Germany' },
      data: {
        message: 'Undo: 1 Infantry Germany → Poland',
        from: 'Germany',
        to: 'Poland',
        units: [{ type: 'infantry', quantity: 1 }],
      },
    },
  ];
  const panel = new PlayerPanel();
  panel.gameState = gs;
  panel.actionLog = { entries: old };
  const html = panel._renderLogTab();
  check('an old log without the link renders as on main',
    html.includes('Undo: 1 Infantry Germany → Poland')
    && !html.includes('pp-log-undone')
    && !html.includes('pp-log-undo')
    && !html.includes(LOG_UNDO_MARK || '\u21B6'));
  const oldPage = archiveMod.renderGameLogsPage({
    logs: [{
      id: 'old-save',
      savedAt: 1,
      round: 1,
      players: ['Germany'],
      lines: [
        'Germany moved 1 infantry from Germany to Poland',
        'Undo: 1 Infantry Germany → Poland',
      ],
    }],
    openId: 'old-save',
  });
  check('an old Game Logs list without the link stays plain text',
    oldPage.includes('Undo: 1 Infantry Germany → Poland')
    && !oldPage.includes('game-log-undone')
    && !oldPage.includes('game-log-undo')
    && !oldPage.includes('\u21B6'));

  const purchase = playing(TURN_PHASES.PURCHASE, 'undo-purchase');
  const purchaseLog = new ActionLog();
  purchaseLog.setGameState(purchase);
  const bought = purchase.addToPendingPurchases('infantry', unitDefs);
  const refunded = purchase.undoLastPurchase(unitDefs);
  check('purchase undo does not add an undo line',
    bought.success === true
    && refunded.success === true
    && !purchaseLog.entries.some((entry) => entry.type === 'undo-move'));
}

console.log('=== a recycled move id does not strike another turn ===');
{
  const gs = playing(TURN_PHASES.NON_COMBAT_MOVE, 'collide-96');
  const log = new ActionLog();
  log.setGameState(gs);
  log.logPhaseChange('Non-Combat Movement', gs.currentPlayer);
  const keptMove = gs.moveUnits('Germany', 'Poland', [{ type: 'infantry', quantity: 1 }], unitDefs);
  log.logNonCombatMove('Germany', 'Poland', [{ type: 'infantry', quantity: 1 }], gs.currentPlayer);
  log.flush();
  const saved = JSON.parse(JSON.stringify(gs.toJSON()));
  const board = [
    { name: 'Germany', isWater: false, connections: ['Poland'] },
    { name: 'Poland', isWater: false, connections: ['Germany'] },
  ];
  const gs2 = new GameState({ risk: { factions: [] } }, board.map((row) => ({ ...row, connections: row.connections.slice() })), []);
  gs2.loadFromJSON(saved);
  gs2.territories = board.map((row) => ({ ...row, connections: row.connections.slice() }));
  quiet(gs2);
  gs2.localMatchId = 'collide-96';
  gs2.phase = GAME_PHASES.PLAYING;
  gs2.turnPhase = TURN_PHASES.NON_COMBAT_MOVE;
  gs2.round = 2;
  gs2.currentPlayerIndex = gs2.players.findIndex((player) => player.id === 'russians');
  gs2.moveHistory = [];
  gs2._moveSerial = 0;
  gs2.undoLockMoveCount = 0;
  gs2.territoryState = {
    Germany: { owner: 'russians' },
    Poland: { owner: 'russians' },
  };
  gs2.units = {
    Germany: [],
    Poland: [{ type: 'infantry', quantity: 2, owner: 'russians' }],
  };
  gs2.friendlyTerritoriesAtTurnStart = new Set(['Germany', 'Poland']);
  const reloaded = new ActionLog();
  reloaded.setGameState(gs2);
  const moved = gs2.moveUnits('Poland', 'Germany', [{ type: 'infantry', quantity: 1 }], unitDefs);
  reloaded.logNonCombatMove('Poland', 'Germany', [{ type: 'infantry', quantity: 1 }], gs2.currentPlayer);
  const undone = gs2.undoLastMove();
  const panel = new PlayerPanel();
  panel.gameState = gs2;
  panel.actionLog = reloaded;
  const html = panel._renderLogTab();
  const oldLine = classAround(html, 'from Germany to Poland');
  const newLine = classAround(html, 'from Poland to Germany');
  check('a reloaded move id does not strike the earlier player',
    keptMove.success === true
    && moved.success === true
    && undone.success === true
    && oldLine.includes('pp-log-entry')
    && !oldLine.includes('pp-log-undone'),
    { oldLine, newLine, undoOf: reloaded.entries.filter((entry) => entry.type === 'undo-move').map((entry) => entry.data?.undoOf) });
  const marked = newLine.includes('pp-log-undone') && html.includes('pp-log-undo"');
  const plain = !newLine.includes('pp-log-undone') && !html.includes('pp-log-undo');
  check('the new undo is marked, or both lines stay plain', marked || plain, { newLine });
}

console.log('=== archive round-trip and stale links ===');
{
  const gs = playing(TURN_PHASES.NON_COMBAT_MOVE, 'archive-96');
  const log = new ActionLog();
  log.setGameState(gs);
  log.logNonCombatMove('Germany', 'Poland', [{ type: 'infantry', quantity: 1 }], gs.currentPlayer);
  gs.moveUnits('Germany', 'Poland', [{ type: 'infantry', quantity: 1 }], unitDefs);
  log.flush();
  // The line above was logged before the move, so it may lack a link.
  // Build the archive from a real undo that did link.
  const linked = new ActionLog();
  const linkedGs = playing(TURN_PHASES.NON_COMBAT_MOVE, 'archive-linked');
  linked.setGameState(linkedGs);
  const walked = linkedGs.moveUnits('Germany', 'Poland', [{ type: 'infantry', quantity: 1 }], unitDefs);
  linked.logNonCombatMove('Germany', 'Poland', [{ type: 'infantry', quantity: 1 }], linkedGs.currentPlayer);
  const back = linkedGs.undoLastMove();
  const snap = archiveMod.snapshotActionLog(linked, linkedGs);
  const store = {
    d: new Map(),
    get length() { return this.d.size; },
    key(index) { return [...this.d.keys()][index] ?? null; },
    getItem(key) { return this.d.has(key) ? this.d.get(key) : null; },
    setItem(key, value) { this.d.set(key, String(value)); },
    removeItem(key) { this.d.delete(key); },
  };
  archiveMod.rememberGameLog(store, snap);
  const loaded = archiveMod.loadGameLogs(store);
  const page = archiveMod.renderGameLogsPage({ logs: loaded, openId: loaded[0]?.id || '' });
  check('a saved Game Logs row keeps its undo marks',
    walked.success === true
    && back.success === true
    && Array.isArray(loaded[0]?.undoLinks)
    && page.includes('game-log-undone')
    && page.includes('game-log-undo')
    && page.includes('\u21B6'));

  const stale = {
    d: new Map(),
    get length() { return this.d.size; },
    key(index) { return [...this.d.keys()][index] ?? null; },
    getItem(key) { return this.d.has(key) ? this.d.get(key) : null; },
    setItem(key, value) { this.d.set(key, String(value)); },
    removeItem(key) { this.d.delete(key); },
  };
  archiveMod.rememberGameLog(stale, {
    id: 'stale-log',
    savedAt: 1,
    round: 1,
    players: ['Germany'],
    lines: ['Kept move', 'Other move'],
  });
  archiveMod.rememberGameLog(stale, {
    id: 'stale-log',
    savedAt: 2,
    round: 1,
    players: ['Germany'],
    lines: ['Other move', 'Kept move'],
    undoLinks: [null, [0]],
  });
  const merged = archiveMod.loadGameLogs(stale);
  const mergedPage = archiveMod.renderGameLogsPage({ logs: merged, openId: 'stale-log' });
  check('a merge that reorders lines drops stale undo links',
    merged[0]?.lines?.join('|') === 'Kept move|Other move'
    && !mergedPage.includes('game-log-undo')
    && !mergedPage.includes('game-log-undone'));
}

console.log('=== undoOf is ignored unless it is an undo of a real line ===');
{
  const stray = [
    {
      type: 'ncm',
      round: 1,
      player: { id: 'germans' },
      data: { moveId: 'mv1', from: 'Germany', to: 'Poland', units: [{ type: 'infantry', quantity: 1 }], message: 'kept line' },
    },
    { type: 'note', round: 1, player: { id: 'germans' }, data: { undoOf: 'mv1', message: 'not an undo' } },
  ];
  const strayIds = undoneMoveIds(stray);
  check('undoOf on a non-undo line does not mark',
    logLineUndoRole(stray[0], strayIds) === ''
    && logLineUndoRole(stray[1], strayIds) === '');

  const lonelyGs = playing(TURN_PHASES.NON_COMBAT_MOVE, 'lonely-96');
  const lonely = new ActionLog();
  lonely.setGameState(lonelyGs);
  lonely.logMoveUndo({ id: 'mv-missing', from: 'Germany', to: 'Poland', units: [{ type: 'infantry', quantity: 1 }] });
  check('an undo with no logged line does not store a link',
    lonely.entries.some((entry) => entry.type === 'undo-move')
    && lonely.entries.every((entry) => !Object.prototype.hasOwnProperty.call(entry.data || {}, 'undoOf')));
}

if (failures) {
  console.error(`\n${failures} failed`);
  process.exit(1);
}
console.log('\nAll unified.96 undo-log checks passed');

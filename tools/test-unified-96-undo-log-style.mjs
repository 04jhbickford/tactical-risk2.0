// V2.81.57-unified.96 — grey undo and undone lines in the Log.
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
  undoneMoveIds,
} = actionMod;

const unitDefs = JSON.parse(readFileSync(join(root, 'data/units.json'), 'utf8'));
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
  const start = html.lastIndexOf('<div class="pp-log-entry', at);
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
  check('display stamp is V2.81.57-unified.96', GAME_VERSION === 'V2.81.57-unified.96');
  check('schema stays 12', SCHEMA_VERSION === 12);
  check('index.html pins .96', [
    'name="tr-game-version" content="V2.81.57-unified.96"',
    "window.__TR_GAME_VERSION = 'V2.81.57-unified.96'",
    "var LOCKED = 'V2.81.57-unified.96'",
    'style.css?v=V2.81.57-unified.96',
    'src/main.js?v=V2.81.57-unified.96',
  ].every((pin) => html.includes(pin)));
  check('no .95 pin remains', !html.includes('unified.95') && !readFileSync(join(root, 'src/version.js'), 'utf8').includes("GAME_VERSION = 'V2.81.57-unified.95'"));
  const undoAt = css.indexOf('Undo rows reuse');
  check('grey and gold already exist above the undo rules',
    undoAt > 0 && css.indexOf('#999') >= 0 && css.indexOf('#999') < undoAt
    && css.indexOf('#ffd700') >= 0 && css.indexOf('#ffd700') < undoAt);
  const grey = contrast([153, 153, 153], [20, 20, 40]);
  const archive = contrast([153, 153, 153], [26, 26, 46]);
  const worst = contrast([153, 153, 153], [36, 36, 55]);
  check('grey #999 stays WCAG AA on the log background',
    grey >= 4.5 && archive >= 4.5 && worst >= 4.5,
    { grey, archive, worst });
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
    && undos[0].data.undoOf === moves[1].data.moveId
    && !Object.prototype.hasOwnProperty.call(moves[0].data, 'undone')
    && !Object.prototype.hasOwnProperty.call(moves[1].data, 'undone'),
    { moves: moves.map((entry) => entry.data.moveId), undoOf: undos[0]?.data?.undoOf });
  const synced = JSON.stringify(gs.toJSON());
  check('the synced game doc gains no undo link', !synced.includes('undoOf') && !synced.includes('pp-log-undo'));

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
    plain.startsWith('<div class="pp-log-entry"') && !plain.includes('pp-log-undo'));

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
    peer.entries.some((entry) => entry?.data?.undoOf === moves[1].data.moveId)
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
    && moves.every((entry) => ids.has(entry.data.moveId)));
  const many = typeof undoneMoveIds === 'function'
    ? undoneMoveIds([{ type: 'undo-move', data: { undoOf: moves.map((entry) => entry.data.moveId) } }])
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
    plain.startsWith('<div class="pp-log-entry"') && !plain.includes('undone'));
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

if (failures) {
  console.error(`\n${failures} failed`);
  process.exit(1);
}
console.log('\nAll unified.96 undo-log checks passed');

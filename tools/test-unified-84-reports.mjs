// V2.81.57-unified.84 — oldest-first round log, Mobilize phase, move undo
// lines, tank cost 6.
// Run: node tools/test-unified-84-reports.mjs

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

const { GAME_VERSION, SCHEMA_VERSION } = await import(pathToFileURL(join(root, 'src/version.js')));
const { GameState, GAME_PHASES, TURN_PHASES } = await import(pathToFileURL(join(root, 'src/state/gameState.js')));
const { listMaps } = await import(pathToFileURL(join(root, 'src/map/mapRegistry.js')));
const { AIController } = await import(pathToFileURL(join(root, 'src/ai/aiController.js')));
const { UNIT_STATS, MediumAI } = await import(pathToFileURL(join(root, 'src/ai/strategyAI.js')));
const {
  ActionLog,
  buildLogDisclosure,
} = await import(pathToFileURL(join(root, 'src/ui/actionLog.js')));
const { PlayerPanel } = await import(pathToFileURL(join(root, 'src/ui/playerPanel.js')));

let failures = 0;
const check = (label, cond, extra) => {
  if (!cond) {
    failures += 1;
    console.error('FAIL:', label, extra === undefined ? '' : extra);
  } else console.log('ok  :', label);
};

function mobilizeMessages(entries) {
  const tree = buildLogDisclosure(entries);
  const lines = [];
  for (const round of tree) {
    for (const turn of round.turns || []) {
      for (const phase of turn.phases || []) {
        if (phase.title !== 'Mobilize') continue;
        for (const entry of phase.entries || []) lines.push(String(entry?.data?.message || ''));
      }
    }
  }
  return lines;
}

function phaseTitles(entries, roundTitle, turnTitle) {
  const tree = buildLogDisclosure(entries);
  const round = tree.find((item) => item.title === roundTitle);
  const turn = round?.turns?.find((item) => item.title === turnTitle);
  return (turn?.phases || []).map((phase) => phase.title);
}

function quiet(gs) {
  gs._notify = () => {};
  gs.autoSave = () => {};
  gs._emitLedger = () => {};
}

function playing(turnPhase, round = 1) {
  const territories = [
    { name: 'Germany', isWater: false, connections: ['Poland'] },
    { name: 'Poland', isWater: false, connections: ['Germany'] },
  ];
  const gs = new GameState({ risk: { factions: [] } }, territories, []);
  const germany = { id: 'germans', name: 'Germany', color: '#445' };
  const russia = { id: 'russians', name: 'Russia', color: '#844' };
  gs.players = [germany, russia];
  gs.currentPlayerIndex = 0;
  gs.phase = GAME_PHASES.PLAYING;
  gs.turnPhase = turnPhase;
  gs.round = round;
  gs.playerState = {
    germans: { ipcs: 40, capitalTerritory: 'Germany', hasPlacedCapital: true },
    russians: { ipcs: 30, capitalTerritory: 'Poland', hasPlacedCapital: true },
  };
  gs.territoryState = {
    Germany: { owner: 'germans' },
    Poland: { owner: 'germans' },
  };
  gs.units = {
    Germany: [{ type: 'factory', quantity: 1, owner: 'germans' }, { type: 'infantry', quantity: 4, owner: 'germans' }],
    Poland: [],
  };
  gs.friendlyTerritoriesAtTurnStart = new Set(['Germany', 'Poland']);
  quiet(gs);
  return gs;
}

console.log('=== A. oldest-first rounds, Mobilize after Non-Combat ===');
{
  const gs = playing(TURN_PHASES.COMBAT_MOVE, 1);
  const uk = { id: 'british', name: 'UK', color: '#246' };
  gs.players = [gs.players[0], uk];
  gs.playerState.british = { ipcs: 30, capitalTerritory: 'Poland', hasPlacedCapital: true };
  const log = new ActionLog();
  log.setGameState(gs);

  const seat = (player, round) => {
    gs.round = round;
    gs.currentPlayerIndex = gs.players.indexOf(player);
    log.logTurnStart(player, round);
    log.logPhaseChange('Combat Movement', player);
    log.logPhaseChange('Conduct Combat', player);
    log.logPhaseChange('Non-Combat Movement', player);
    log.logNonCombatMove('Germany', 'Poland', [{ type: 'infantry', quantity: 1 }], player);
    log.logPhaseChange('Mobilize Units', player);
    log.logMobilize(player, [{ type: 'infantry', quantity: 2 }], 'Germany');
    log.logMobilize(player, [{ type: 'battleship', quantity: 1 }], 'Baltic Sea');
    log.logPhaseChange('Collect Income', player);
  };
  seat(gs.players[0], 1);
  seat(uk, 1);
  seat(gs.players[0], 2);
  seat(uk, 2);

  const tree = buildLogDisclosure(log.entries);
  check('Turn 1 is above Turn 2',
    tree.map((round) => round.title).join('|') === 'Turn 1|Turn 2',
    tree.map((round) => round.title));
  check('each round lists the players in turn order',
    tree[0]?.turns?.map((turn) => turn.title).join('|') === 'Germany Turn 1|UK Turn 1'
    && tree[1]?.turns?.map((turn) => turn.title).join('|') === 'Germany Turn 2|UK Turn 2',
    tree.map((round) => round.turns?.map((turn) => turn.title)));
  const phases = tree[0]?.turns?.[0]?.phases?.map((phase) => phase.title) || [];
  const ncm = phases.indexOf('Non-Combat Movement');
  const mobilize = phases.indexOf('Mobilize');
  check('Mobilize follows Non-Combat and is not the old phase name',
    ncm >= 0 && mobilize === ncm + 1 && !phases.includes('Mobilize Units'),
    phases);
  const lines = (tree[0]?.turns?.[0]?.phases?.find((phase) => phase.title === 'Mobilize')?.entries || [])
    .map((entry) => entry.data.message);
  check('mobilize lines name the unit and the place',
    lines.join('|') === '2 Infantry → Germany|1 Battleship → Baltic Sea',
    lines);

  const hostilePlace = '<img src=x onerror=alert(1)>';
  log.logMobilize(gs.players[0], [{ type: 'infantry', quantity: 1 }], hostilePlace);
  const panel = new PlayerPanel();
  panel.gameState = gs;
  panel.actionLog = log;
  const html = panel._renderLogTab();
  check('a hostile place name is text',
    html.includes('&lt;img') && !html.includes('<img src=x'));
  check('the rendered Mobilize line names the unit and the place',
    html.includes('2 Infantry → Germany') && html.includes('1 Battleship → Baltic Sea'));
  check('round rows start collapsed and are buttons',
    html.includes('data-log-toggle="round"')
    && html.includes('aria-expanded="false"')
    && !html.includes('aria-expanded="true"'));

  const germany = tree[0]?.turns?.[0];
  if (panel._logOpenRounds && germany?.phases?.[0]) {
    panel._logOpenRounds.add(tree[0].key);
    panel._logOpenTurns.add(germany.key);
    panel._logOpenPhases.add(germany.phases[0].key);
  }
  log.logPhaseChange('Collect Income', uk);
  const opened = panel._renderLogTab();
  check('a later line leaves Turn 1 and its open phase open',
    !!germany?.phases?.[0]
    && opened.includes(`data-log-key="${tree[0].key}" aria-expanded="true"`)
    && opened.includes(`data-log-key="${germany.key}" aria-expanded="true"`)
    && opened.includes(`data-log-key="${germany.phases[0].key}" aria-expanded="true"`));

  const scroller = { scrollTop: 240, scrollHeight: 800, clientHeight: 200 };
  panel.contentEl = {
    querySelector(sel) { return sel === '.pp-log-entries' ? scroller : null; },
    querySelectorAll() { return []; },
  };
  if (typeof panel._readLogScroll === 'function') panel._readLogScroll();
  scroller.scrollTop = 0;
  if (typeof panel._restoreLogScroll === 'function') panel._restoreLogScroll();
  check('reading an older turn does not jump when the log is drawn again',
    typeof panel._restoreLogScroll === 'function' && scroller.scrollTop === 240);

  const old = new ActionLog();
  const oldState = playing(TURN_PHASES.NON_COMBAT_MOVE, 1);
  old.setGameState(oldState);
  old.logTurnStart(oldState.currentPlayer, 1);
  old.logPhaseChange('Non-Combat Movement', oldState.currentPlayer);
  old.logNonCombatMove('Germany', 'Poland', [{ type: 'infantry', quantity: 1 }], oldState.currentPlayer);
  const oldTree = buildLogDisclosure(old.entries);
  const oldPhases = oldTree[0]?.turns?.[0]?.phases?.map((phase) => phase.title) || [];
  check('a turn with no placement data has no Mobilize row', !oldPhases.includes('Mobilize'), oldPhases);

  const archive = readFileSync(join(root, 'src/ui/gameLogArchive.js'), 'utf8');
  check('Game Logs keeps its own flat list',
    archive.includes('function renderGameLogDetail') && !archive.includes('buildLogDisclosure'));
}

console.log('=== A1. undone mobilize placements leave the list ===');
{
  const unitDefs = JSON.parse(readFileSync(join(root, 'data/units.json'), 'utf8'));
  const gs = playing(TURN_PHASES.MOBILIZE, 1);
  gs.factoriesAtTurnStart = new Set(['Germany', 'Poland']);
  gs.pendingPurchases = [
    { type: 'infantry', quantity: 2, owner: 'germans', cost: 3 },
  ];
  const log = new ActionLog();
  log.setGameState(gs);
  log.logTurnStart(gs.currentPlayer, 1);
  log.logPhaseChange('Non-Combat Movement', gs.currentPlayer);
  log.logNonCombatMove('Germany', 'Poland', [{ type: 'infantry', quantity: 1 }], gs.currentPlayer);
  log.logPhaseChange('Mobilize Units', gs.currentPlayer);
  const placed = gs.mobilizeUnit('infantry', 'Germany', unitDefs);
  log.logMobilize(gs.currentPlayer, [{ type: 'infantry', quantity: 1 }], 'Germany');
  check('the infantry is placed', placed.success === true, placed.error);
  const undone = gs.undoMobilization(unitDefs);
  const afterUndo = mobilizeMessages(log.entries);
  const stillThere = (gs.units.Germany || []).some((unit) => unit.type === 'infantry' && unit.owner === 'germans' && unit.quantity > 4);
  check('after place then Undo the Mobilize list drops the undone placement',
    undone.success === true
    && !stillThere
    && !afterUndo.some((line) => line.includes('Infantry') && line.includes('Germany'))
    && !JSON.stringify(buildLogDisclosure(log.entries)).includes('Undo:'),
    { undone, afterUndo, germany: gs.units.Germany });
  const again = gs.mobilizeUnit('infantry', 'Poland', unitDefs);
  log.logMobilize(gs.currentPlayer, [{ type: 'infantry', quantity: 1 }], 'Poland');
  const finalLines = mobilizeMessages(log.entries);
  check('place, undo, then place elsewhere lists only the final place',
    again.success === true
    && finalLines.length === 1
    && finalLines[0] === '1 Infantry → Poland',
    finalLines);

  const together = playing(TURN_PHASES.MOBILIZE, 1);
  const togetherLog = new ActionLog();
  togetherLog.setGameState(together);
  togetherLog.logTurnStart(together.currentPlayer, 1);
  togetherLog.logPhaseChange('Non-Combat Movement', together.currentPlayer);
  togetherLog.logNonCombatMove('Germany', 'Poland', [{ type: 'infantry', quantity: 1 }], together.currentPlayer);
  togetherLog.logMobilize(together.currentPlayer, [
    { type: 'infantry', quantity: 2 },
    { type: 'battleship', quantity: 1 },
  ], 'Germany');
  const split = mobilizeMessages(togetherLog.entries);
  const togetherPanel = new PlayerPanel();
  togetherPanel.gameState = together;
  togetherPanel.actionLog = togetherLog;
  const rendered = mobilizeMessages(togetherPanel._collapseLogEntries(togetherLog.entries));
  check('one placement of two types is two Mobilize lines',
    split.length === 2
    && split[0] === '2 Infantry → Germany'
    && split[1] === '1 Battleship → Germany'
    && rendered.length === 2
    && rendered[0] === '2 Infantry → Germany'
    && rendered[1] === '1 Battleship → Germany',
    { split, rendered });

  const late = playing(TURN_PHASES.NON_COMBAT_MOVE, 1);
  const lateLog = new ActionLog();
  lateLog.setGameState(late);
  lateLog.logTurnStart(late.currentPlayer, 1);
  lateLog.logPhaseChange('Non-Combat Movement', late.currentPlayer);
  lateLog.logMobilize(late.currentPlayer, [{ type: 'infantry', quantity: 1 }], 'Germany');
  lateLog.logNonCombatMove('Germany', 'Poland', [{ type: 'infantry', quantity: 1 }], late.currentPlayer);
  lateLog.logPhaseChange('Collect Income', late.currentPlayer);
  lateLog.log('income', { message: 'Germany collected 10 IPCs', amount: 10 });
  const titles = phaseTitles(lateLog.entries, 'Turn 1', 'Germany Turn 1');
  const ncmAt = titles.indexOf('Non-Combat Movement');
  check('Mobilize stays immediately after Non-Combat when the placement was logged early',
    ncmAt >= 0
    && titles[ncmAt + 1] === 'Mobilize'
    && titles.includes('Collect Income')
    && titles.indexOf('Mobilize') < titles.indexOf('Collect Income'),
    titles);
}

console.log('=== B. undo lines in Combat Move and Non-Combat Move ===');
{
  const unitDefs = JSON.parse(readFileSync(join(root, 'data/units.json'), 'utf8'));
  const combat = playing(TURN_PHASES.COMBAT_MOVE, 1);
  combat.territoryState.Poland.owner = 'russians';
  combat.friendlyTerritoriesAtTurnStart = new Set(['Germany']);
  combat.units.Poland = [{ type: 'infantry', quantity: 1, owner: 'russians' }];
  combat.units.Germany.push({ type: 'infantry', quantity: 2, owner: 'germans' });
  const combatLog = new ActionLog();
  combatLog.setGameState(combat);
  combatLog.logTurnStart(combat.currentPlayer, 1);
  combatLog.logPhaseChange('Combat Movement', combat.currentPlayer);
  const moved = combat.moveUnits('Germany', 'Poland', [{ type: 'infantry', quantity: 2 }], unitDefs);
  check('the combat move is a real move', moved.success === true, moved.error);
  combatLog.logAttack('Germany', 'Poland', combat.currentPlayer, null, [{ type: 'infantry', quantity: 2 }]);
  const undone = combat.undoLastMove();
  check('combat-move undo succeeds', undone.success === true, undone);
  const combatTree = buildLogDisclosure(combatLog.entries);
  const combatLines = (combatTree[0]?.turns?.[0]?.phases || [])
    .find((phase) => phase.title === 'Combat Movement')?.entries
    ?.map((entry) => entry.data.message) || [];
  check('the combat undo line follows the move',
    combatLines.some((line) => line.includes('from Germany to Poland'))
    && combatLines.filter((line) => String(line).startsWith('Undo:')).length === 1
    && combatLines.some((line, index) => (
      line.includes('from Germany to Poland')
      && String(combatLines[index + 1] || '').startsWith('Undo: 2 Infantry Germany → Poland')
    )),
    combatLines);

  const both = playing(TURN_PHASES.NON_COMBAT_MOVE, 1);
  both.units.Germany = [{ type: 'infantry', quantity: 3, owner: 'germans' }];
  const bothLog = new ActionLog();
  bothLog.setGameState(both);
  bothLog.logTurnStart(both.currentPlayer, 1);
  bothLog.logPhaseChange('Non-Combat Movement', both.currentPlayer);
  const firstWalk = both.moveUnits('Germany', 'Poland', [{ type: 'infantry', quantity: 1 }], unitDefs);
  bothLog.logNonCombatMove('Germany', 'Poland', [{ type: 'infantry', quantity: 1 }], both.currentPlayer);
  const secondWalk = both.moveUnits('Germany', 'Poland', [{ type: 'infantry', quantity: 1 }], unitDefs);
  bothLog.logNonCombatMove('Germany', 'Poland', [{ type: 'infantry', quantity: 1 }], both.currentPlayer);
  const cleared = both.undoAllMoves();
  const bothText = JSON.stringify(buildLogDisclosure(bothLog.entries));
  const undoCount = (bothText.match(/Undo:/g) || []).length;
  check('undo-all writes one line per undone move',
    firstWalk.success === true
    && secondWalk.success === true
    && cleared.success === true
    && cleared.undone === 2
    && undoCount === 2,
    { cleared, undoCount, bothText });

  const ncm = playing(TURN_PHASES.NON_COMBAT_MOVE, 1);
  const ncmLog = new ActionLog();
  ncmLog.setGameState(ncm);
  ncmLog.logTurnStart(ncm.currentPlayer, 1);
  ncmLog.logPhaseChange('Non-Combat Movement', ncm.currentPlayer);
  const walked = ncm.moveUnits('Germany', 'Poland', [{ type: 'infantry', quantity: 2 }], unitDefs);
  check('the non-combat move is a real move', walked.success === true, walked.error);
  ncmLog.logNonCombatMove('Germany', 'Poland', [{ type: 'infantry', quantity: 2 }], ncm.currentPlayer);
  const ncmUndo = ncm.undoLastMove();
  check('non-combat undo succeeds', ncmUndo.success === true, ncmUndo);
  const ncmTree = buildLogDisclosure(ncmLog.entries);
  const ncmLines = (ncmTree[0]?.turns?.[0]?.phases || [])
    .find((phase) => phase.title === 'Non-Combat Movement')?.entries
    ?.map((entry) => entry.data.message) || [];
  check('the non-combat undo line follows the move',
    ncmLines.some((line, index) => (
      line.includes('from Germany to Poland')
      && String(ncmLines[index + 1] || '') === 'Undo: 2 Infantry Germany → Poland'
    )),
    ncmLines);

  const purchase = playing(TURN_PHASES.PURCHASE, 1);
  const purchaseLog = new ActionLog();
  purchaseLog.setGameState(purchase);
  purchaseLog.logPhaseChange('Purchase Units', purchase.currentPlayer);
  const bought = purchase.addToPendingPurchases('infantry', unitDefs);
  const refunded = purchase.undoLastPurchase(unitDefs);
  const blocked = purchase.undoLastMove();
  const purchaseText = JSON.stringify(buildLogDisclosure(purchaseLog.entries));
  check('undo outside movement does not add an undo line',
    bought.success === true
    && refunded.success === true
    && blocked.success === false
    && !purchaseText.includes('Undo:'),
    { bought, refunded, blocked });
}

console.log('=== C. tank cost is 6 on every map ===');
{
  const maps = listMaps().filter((map) => map.playable && map.data?.units);
  check('at least classic and pacific are in the registry', maps.length >= 2, maps.map((map) => map.id));
  const seen = new Set();
  for (const map of maps) {
    const defs = JSON.parse(readFileSync(join(root, map.data.units), 'utf8'));
    seen.add(map.data.units);
    check(`${map.id} armour costs 6`, defs.armour?.cost === 6, defs.armour?.cost);
    check(`${map.id} armour attack and defense stay 3`,
      defs.armour?.attack === 3 && defs.armour?.defense === 3 && defs.armour?.movement === 2);
    check(`${map.id} infantry stays 3 and AA gun stays 5`,
      defs.infantry?.cost === 3 && defs.aaGun?.cost === 5);
    const gs = playing(TURN_PHASES.PURCHASE, 1);
    gs._unitDefs = defs;
    gs.unitDefs = defs;
    const room = gs.maxBuyable('armour', defs);
    const bought = gs.addToPendingPurchases('armour', defs);
    check(`${map.id} purchase deducts 6 IPCs`,
      room === 6
      && bought.success === true
      && gs.getIPCs('germans') === 34
      && gs.pendingPurchases?.[0]?.cost === 6
      && gs.pendingPurchases?.[0]?.type === 'armour',
      { room, bought, ipcs: gs.getIPCs('germans'), pending: gs.pendingPurchases });
    const ai = new AIController();
    ai.unitDefs = defs;
    ai.gameState = gs;
    gs.playerState.germans.ipcs = 40;
    gs.pendingPurchases = [];
    const queued = ai._queuePurchase('armour', 'Germany');
    check(`${map.id} AI purchase deducts 6 IPCs`,
      queued === true && gs.getIPCs('germans') === 34 && gs.pendingPurchases?.[0]?.cost === 6,
      { queued, ipcs: gs.getIPCs('germans'), pending: gs.pendingPurchases });
    const panel = new PlayerPanel();
    panel.gameState = gs;
    panel.unitDefs = defs;
    let purchaseHtml = '';
    try {
      purchaseHtml = panel._renderInlinePurchase(gs.currentPlayer);
    } catch (err) {
      purchaseHtml = String(err && err.stack || err);
    }
    check(`${map.id} purchase row shows Tank at 6`,
      /pp-buy-name">Tank<\/span>\s*<span class="pp-buy-cost">\$6<\/span>/.test(purchaseHtml),
      purchaseHtml.slice(0, 500));
  }
  check('the maps do not invent a second armour price', seen.size >= 1);

  check('strategy table armour costs 6', UNIT_STATS.armour?.cost === 6, UNIT_STATS.armour);
  const buyer = new MediumAI('germans', () => 0.5, UNIT_STATS);
  const plan = buyer.decidePurchases({
    players: [{ id: 'germans', ipc: 40 }],
    territories: [],
    continents: [],
  });
  const tanks = (plan || []).filter((row) => row.unitType === 'armour' || row.unitType === 'tank');
  const spent = tanks.reduce((sum, row) => sum + (row.quantity || 0) * 6, 0);
  check('strategy purchase spends 6 per tank',
    tanks.length > 0 && tanks.every((row) => row.unitType === 'armour') && spent > 0 && spent % 6 === 0,
    plan);

  const rules = readFileSync(join(root, 'src/ui/rulesPanel.js'), 'utf8');
  check('rules text prices a tank at 6', rules.includes('<td>Armour (Tank)</td><td>6</td>'));
  const spec = readFileSync(join(root, 'SPEC.md'), 'utf8');
  check('the spec prices a tank at 6', spec.includes('| Armour (Tank) | 6 |'));
}

console.log('=== stamp ===');
{
  const html = readFileSync(join(root, 'index.html'), 'utf8');
  const version = readFileSync(join(root, 'src/version.js'), 'utf8');
  check('display stamp matches the source file', html.includes(GAME_VERSION) && version.includes(`GAME_VERSION = '${GAME_VERSION}'`));
  check('schema stays 12', SCHEMA_VERSION === 12);
  check('index.html pins the current stamp and not .84',
    html.includes(`content="${GAME_VERSION}"`)
    && html.includes(`window.__TR_GAME_VERSION = '${GAME_VERSION}'`)
    && html.includes(`var LOCKED = '${GAME_VERSION}'`)
    && !html.includes('unified.84'));
  check('version.js matches the current stamp', version.includes(`GAME_VERSION = '${GAME_VERSION}'`) && !version.includes('unified.84'));
  const css = readFileSync(join(root, 'style.css'), 'utf8');
  check('the log scroller still pans', /\.pp-log-entries \{[\s\S]*?touch-action:\s*pan-y/.test(css));
  check('the log scroller is not touch-action none', !/\.pp-log-entries \{[^}]*touch-action:\s*none/.test(css));
}

console.log(failures === 0 ? '\nall unified.84 checks passed' : `\n${failures} FAILURES`);
process.exit(failures === 0 ? 0 : 1);

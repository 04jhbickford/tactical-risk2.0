// V2.81.57-unified.82 — whole-game log, combat-move lines, naval and AI
// turn-ping losses, desktop save phase, Radar instead of Rockets.
// Run: node tools/test-unified-82-reports.mjs

import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { stampAtLeast } from './stamp-at-least.mjs';

const mem = new Map();
globalThis.localStorage = {
  get length() { return mem.size; },
  key(index) { return [...mem.keys()][index] ?? null; },
  getItem(key) { return mem.has(key) ? mem.get(key) : null; },
  setItem(key, value) { mem.set(key, String(value)); },
  removeItem(key) { mem.delete(key); },
};

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const { GAME_VERSION, SCHEMA_VERSION } = await import(pathToFileURL(join(root, 'src/version.js')));
const {
  GameState,
  GAME_PHASES,
  TURN_PHASES,
  TECHNOLOGIES,
  stripRetiredTechIds,
} = await import(pathToFileURL(join(root, 'src/state/gameState.js')));
const {
  ACTION_LOG_BYTE_BUDGET,
  ActionLog,
  actionLogStorageKey,
  entriesForLogTab,
  formatCombatMoveMessage,
  onlineActionLogMatchId,
  panelLogView,
  summarizeLogEntry,
} = await import(pathToFileURL(join(root, 'src/ui/actionLog.js')));
const { archiveMatchLog, linesFromActionLog, loadGameLogs, rememberGameLog, snapshotActionLog } = await import(pathToFileURL(join(root, 'src/ui/gameLogArchive.js')));
const { onlineSyncState } = await import(pathToFileURL(join(root, 'src/state/persistState.js')));
const {
  bindDiscordTurnPing,
  formatRecipientLossSummary,
  shouldPingHumanSeat,
} = await import(pathToFileURL(join(root, 'src/multiplayer/discordTurnPing.js')));
const { shouldApplyRemoteGameState } = await import(pathToFileURL(join(root, 'src/state/placementPass.js')));
const { aaGunDefendValue } = await import(pathToFileURL(join(root, 'src/state/radioDeception.js')));
const { countAaHits } = await import(pathToFileURL(join(root, 'src/state/strategicBombing.js')));

let failures = 0;
const check = (label, cond, extra) => {
  if (!cond) {
    failures += 1;
    console.error('FAIL:', label, extra === undefined ? '' : extra);
  } else console.log('ok  :', label);
};

const territories = [
  { name: 'Home', isWater: false, connections: ['Sea'] },
  { name: 'Sea', isWater: true, connections: ['Home', 'Far'] },
  { name: 'Far', isWater: false, connections: ['Sea'] },
];

function board() {
  const gs = new GameState({ risk: { factions: [] } }, territories, []);
  gs.players = [
    { id: 'usa', name: 'Robert', isAI: false },
    { id: 'uk', name: 'UK', isAI: true, aiDifficulty: 'easy' },
  ];
  gs.currentPlayerIndex = 0;
  gs.phase = GAME_PHASES.PLAYING;
  gs.turnPhase = TURN_PHASES.NON_COMBAT_MOVE;
  gs.round = 2;
  gs.playerState = {
    usa: { ipcs: 20, capitalTerritory: 'Home', hasPlacedCapital: true },
    uk: { ipcs: 20, capitalTerritory: 'Far', hasPlacedCapital: true },
  };
  gs.playerTechs = {
    usa: { techTokens: 0, unlockedTechs: [] },
    uk: { techTokens: 0, unlockedTechs: [] },
  };
  gs.territoryState = {
    Home: { owner: 'usa' },
    Sea: { owner: null },
    Far: { owner: 'uk' },
  };
  gs.units = { Home: [], Sea: [], Far: [] };
  gs.lastIncomeRound = { usa: 2, uk: 2 };
  return gs;
}

console.log('=== stamp ===');
{
  const html = readFileSync(join(root, 'index.html'), 'utf8');
  check('display stamp is this release or later than .82', stampAtLeast(GAME_VERSION, 'V2.81.57-unified.82'));
  check('schema stays 12', SCHEMA_VERSION === 12);
  check('index.html pins the current stamp five times', [
    `name="tr-game-version" content="${GAME_VERSION}"`,
    `window.__TR_GAME_VERSION = '${GAME_VERSION}'`,
    `var LOCKED = '${GAME_VERSION}'`,
    `style.css?v=${GAME_VERSION}`,
    `src/main.js?v=${GAME_VERSION}`,
  ].every((pin) => html.includes(pin)));
  check('no unified.81 pin remains in index.html', !html.includes('unified.81'));
}

console.log('=== A. whole-game log ===');
{
  const gs = board();
  const log = new ActionLog();
  log.setGameState(gs);
  for (let i = 0; i < 250; i += 1) {
    log.log('phase', { message: `line ${i}` });
  }
  check('the action log keeps more than 200 lines', log.entries.length === 250, log.entries.length);
  check('the right-panel log keeps more than 50 lines',
    typeof entriesForLogTab === 'function' && entriesForLogTab(log.entries).length === 250);
  const lines = linesFromActionLog(log);
  check('Game Logs keeps every line of a finished game', lines.length === 250 && lines[0] === 'line 0' && lines[249] === 'line 249', lines.length);
  const storage = {
    d: {},
    getItem(k) { return this.d[k] ?? null; },
    setItem(k, v) { this.d[k] = String(v); },
  };
  const snap = snapshotActionLog(log, gs);
  const remembered = rememberGameLog(storage, snap);
  check('the menu copy is the full log', remembered[0]?.lines?.length === 250, remembered[0]?.lines?.length);
}

console.log('=== B. individual combat moves ===');
{
  const gs = board();
  const log = new ActionLog();
  log.setGameState(gs);
  const ground = [{ type: 'infantry', quantity: 3 }, { type: 'armour', quantity: 1 }];
  const naval = [{ type: 'destroyer', quantity: 1 }, { type: 'transport', quantity: 2 }];
  const air = [{ type: 'fighter', quantity: 2 }];
  log.logMove('Home', 'Far', ground, gs.players[0]);
  log.logAttack('Sea', 'Far', gs.players[0], null, naval);
  log.logMove('Home', 'Sea', air, gs.players[0]);
  const lines = log.entries.map((entry) => summarizeLogEntry({ ...entry, player: gs.players[0] }));
  check('ground combat move names the player, counts, from, and to',
    lines[0] === 'Robert moved 3 infantry, 1 armour from Home to Far', lines[0]);
  check('naval combat move is its own line',
    lines[1] === 'Robert moved 1 destroyer, 2 transport from Sea to Far', lines[1]);
  check('air combat move is its own line',
    lines[2] === 'Robert moved 2 fighter from Home to Sea', lines[2]);
  check('the formatter does not hide the origin',
    formatCombatMoveMessage('Robert', ground, 'Home', 'Far').includes('from Home to Far'));
  const panel = readFileSync(join(root, 'src/ui/playerPanel.js'), 'utf8');
  check('the log tab does not keep only the last 50', !panel.includes('slice(-50)') && panel.includes('panelLogView'));
}

console.log('=== C. turn ping naval and AI losses, no single-player ping ===');
{
  const players = [
    { id: 'Americans', name: 'Robert', isAI: false, discordUserId: '600101834727620620' },
    { id: 'British', name: 'Easy Bot', isAI: true, aiDifficulty: 'easy' },
    { id: 'Japanese', name: 'Easy Bot', isAI: true, aiDifficulty: 'easy' },
  ];
  const summary = formatRecipientLossSummary([
    {
      type: 'combat',
      territory: 'France',
      attackerId: 'British',
      defenderId: 'Japanese',
      attackerLosses: { infantry: 2 },
      defenderLosses: { infantry: 1 },
    },
    {
      type: 'territory_captured',
      territory: 'France',
      fromPlayer: 'Japanese',
      toPlayer: 'British',
      playerId: 'British',
    },
    {
      type: 'combat',
      territory: 'Baltic Sea',
      attackerId: 'British',
      defenderId: 'Japanese',
      attackerLosses: { destroyer: 1 },
      defenderLosses: { submarine: 1 },
    },
  ], { recipientId: 'Americans', players });
  check('a human ping omits AI losses from fights that human was not in',
    summary === '-No units lost\n-No territories lost', summary);
  const british = formatRecipientLossSummary([
    {
      type: 'combat',
      territory: 'France',
      attackerId: 'British',
      defenderId: 'Japanese',
      attackerLosses: { infantry: 2 },
      defenderLosses: { infantry: 1 },
    },
    {
      type: 'territory_captured',
      territory: 'France',
      fromPlayer: 'Japanese',
      toPlayer: 'British',
      playerId: 'British',
    },
    {
      type: 'combat',
      territory: 'Baltic Sea',
      attackerId: 'British',
      defenderId: 'Japanese',
      attackerLosses: { destroyer: 1 },
      defenderLosses: { submarine: 1 },
    },
  ], { recipientId: 'British', players });
  check('the fighter\'s owner is not named on their own ping line',
    british.includes('-1x Destroyer lost Baltic Sea') && !british.includes('Japanese Easy AI'), british);
  check('only British-owned units are listed, and France was not theirs to lose',
    british.includes('-2x Infantry lost France')
    && !british.includes('Submarine')
    && !british.includes('France lost'), british);
  check('AI seat start is still not a ping', shouldPingHumanSeat({
    player: players[1], gameId: 'DAEWJH', turnIndex: 1, seatId: 'uk',
  }).reason === 'skip-ai');

  const posts = [];
  const local = board();
  local.localPlay = true;
  bindDiscordTurnPing(local, {
    getGameId: () => 'DAEWJH',
    post: () => { posts.push('local'); return { ok: true }; },
  });
  local.currentPlayerIndex = 1;
  local._notify();
  check('a single-player game still sends no turn ping', posts.length === 0, posts);
}

console.log('=== D. desktop reload after the turn ===');
{
  mem.clear();
  const gs = board();
  gs.autoSave();
  const before = JSON.parse(localStorage.getItem('tacticalRisk_autoSave'));
  check('the open turn is Robert non-combat',
    before.turnPhase === TURN_PHASES.NON_COMBAT_MOVE && before.currentPlayerIndex === 0);
  gs.nextPhase();
  const saved = JSON.parse(localStorage.getItem('tacticalRisk_autoSave'));
  check('finishing the turn saves the next player and Develop Tech',
    gs.currentPlayer?.id === 'uk'
    && gs.turnPhase === TURN_PHASES.DEVELOP_TECH
    && saved.currentPlayerIndex === 1
    && saved.turnPhase === TURN_PHASES.DEVELOP_TECH, saved.turnPhase);
  gs.currentPlayerIndex = 0;
  gs.turnPhase = TURN_PHASES.NON_COMBAT_MOVE;
  const wrote = gs.autoSave();
  const reloaded = JSON.parse(localStorage.getItem('tacticalRisk_autoSave'));
  check('a stale non-combat write does not replace the finished turn',
    wrote === false
    && reloaded.currentPlayerIndex === 1
    && reloaded.turnPhase === TURN_PHASES.DEVELOP_TECH, reloaded.turnPhase);
  const loaded = new GameState({ risk: { factions: [] } }, territories, []);
  loaded.loadFromJSON(reloaded);
  check('reload is UK Develop Tech, not Robert non-combat',
    loaded.currentPlayer?.id === 'uk' && loaded.turnPhase === TURN_PHASES.DEVELOP_TECH);

  check('an older snapshot of the previous seat is not applied',
    shouldApplyRemoteGameState({
      remoteVersion: 4,
      localVersion: 5,
      remoteCurrentPlayerId: 'robert',
      localCurrentPlayerId: 'uk',
      remoteActionSeq: 3,
      localActionSeq: 8,
    }) === false);
}

console.log('=== E. Radar replaces Rockets ===');
{
  check('the main group offers Radar', TECHNOLOGIES.radar?.name === 'Radar');
  check('the main group does not offer Rockets', !TECHNOLOGIES.rockets);
  const plain = { playerTechs: { uk: { unlockedTechs: [] } }, gameOptions: {} };
  const radar = { playerTechs: { uk: { unlockedTechs: ['radar'] } }, gameOptions: {} };
  check('without Radar, AA hits only on 1', aaGunDefendValue(plain, 'uk') === 1 && countAaHits([1, 2, 6]) === 1);
  check('Radar makes AA hit on 1 and 2', aaGunDefendValue(radar, 'uk') === 2 && countAaHits([1, 2, 6], 2) === 2);
  const rules = readFileSync(join(root, 'src/ui/rulesPanel.js'), 'utf8');
  check('the rules list Radar and not Rockets', rules.includes("name: 'Radar'") && !rules.includes("name: 'Rockets'"));
  const retired = stripRetiredTechIds({
    usa: { techTokens: 0, unlockedTechs: ['rockets', 'jets'] },
  });
  check('a saved rockets id loads without becoming Radar or keeping rockets',
    retired.usa.unlockedTechs.includes('jets')
    && !retired.usa.unlockedTechs.includes('rockets')
    && !retired.usa.unlockedTechs.includes('radar'));
  const gs = board();
  gs.playerTechs.usa.unlockedTechs = ['rockets'];
  const saved = gs.toJSON();
  saved.playerTechs.usa.unlockedTechs = ['rockets', 'jets'];
  const loaded = new GameState({ risk: { factions: [] } }, territories, []);
  loaded.loadFromJSON(saved);
  check('loading a rockets save does not throw and drops the id',
    loaded.playerTechs.usa.unlockedTechs.join(',') === 'jets');
  gs.turnPhase = TURN_PHASES.COMBAT_MOVE;
  gs.playerTechs.usa.unlockedTechs = ['rockets'];
  const fired = gs.launchRocket('Home', 'Far');
  check('rockets no longer bombard', fired.success === false);

  const defs = { bomber: { isAir: true, cost: 12 }, factory: { isBuilding: true } };
  const raidOf = (withRadar) => {
    const seat = board();
    seat.turnPhase = TURN_PHASES.COMBAT;
    if (withRadar) seat.playerTechs.uk.unlockedTechs = ['radar'];
    seat.units.Far = [
      { type: 'factory', quantity: 1, owner: 'uk' },
      { type: 'bomber', quantity: 1, owner: 'usa', raid: true },
    ];
    return seat.resolveStrategicRaid('Far', defs, { rolls: [2, 4] });
  };
  const missed = raidOf(false);
  const hit = raidOf(true);
  check('a strategic-bombing 2 misses without Radar', missed.hits === 0 && missed.survivors === 1, missed);
  check('a strategic-bombing 2 hits when the factory owner has Radar', hit.hits === 1 && hit.survivors === 0, hit);
}

console.log('=== A. the log survives a reload and still archives ===');
{
  mem.clear();
  const gs = board();
  const log = new ActionLog();
  log.setGameState(gs);
  log.logMove('Home', 'Far', [{ type: 'infantry', quantity: 3 }], gs.players[0]);
  log.logMove('Sea', 'Far', [{ type: 'destroyer', quantity: 1 }], gs.players[0]);
  log.flush();
  const saved = gs.toJSON();
  const resumed = new GameState({ risk: { factions: [] } }, territories, []);
  resumed.loadFromJSON(saved);
  const restored = new ActionLog();
  restored.setGameState(resumed);
  const messages = restored.entries.map((entry) => entry.data.message);
  check('a desktop resume reloads every earlier log line',
    messages.length === 2
    && messages[0].includes('3 infantry from Home to Far')
    && messages[1].includes('1 destroyer from Sea to Far'), messages);
  resumed.gameOver = true;
  const snap = snapshotActionLog(restored, resumed);
  const archived = rememberGameLog(localStorage, snap);
  check('a game that ends after the reload archives the full log',
    archived[0]?.lines?.length === 2
    && archived[0].lines[0].includes('Home to Far')
    && loadGameLogs(localStorage)[0].lines.length === 2);
}

console.log('=== A. online lines come from the synced log ===');
{
  const gs = board();
  gs.isMultiplayer = true;
  gs.logCombat({
    territory: 'Far',
    attacker: 'Robert',
    defender: 'UK',
    attackerId: 'usa',
    defenderId: 'uk',
    winner: 'attacker',
    attackerLosses: { infantry: 1 },
    defenderLosses: { infantry: 2 },
  });
  gs.logTerritoryCapture('Far', 'uk', 'usa');
  const remote = new ActionLog();
  remote.setGameState(gs);
  remote.entries = [];
  const view = panelLogView(remote.entries, gs);
  check('another player sees the battle from matchLog',
    view.synced.some((line) => line.includes('Infantry') && line.includes('Far'))
    && view.synced.some((line) => line.includes('Far Lost')), view.synced);
  const archived = linesFromActionLog(remote);
  check('the archived online log includes those synced lines',
    archived.some((line) => line.includes('Far Lost')));
}

console.log('=== localMatchId stays off the online payload ===');
{
  const gs = board();
  gs.localMatchId = 'm-desktop-only';
  const local = gs.toJSON();
  const online = onlineSyncState(local);
  check('the desktop save keeps the match id', local.localMatchId === 'm-desktop-only');
  check('the online payload omits localMatchId', !Object.prototype.hasOwnProperty.call(online, 'localMatchId'));
  const syncSrc = readFileSync(join(root, 'src/multiplayer/syncManager.js'), 'utf8');
  const pushes = syncSrc.match(/onlineSyncState\(omitUndefinedDeep\(this\.gameState\.toJSON\(\)\)\)/g) || [];
  check('both online writes strip localMatchId', pushes.length === 2, pushes.length);
}

console.log('=== action log storage stays out of the autosave\'s way ===');
{
  mem.clear();
  const gs = board();
  localStorage.setItem('tacticalRisk_actionLog_staleMatch', '["old"]');
  const log = new ActionLog();
  log.setGameState(gs);
  check('a new game drops stale action-log keys', localStorage.getItem('tacticalRisk_actionLog_staleMatch') == null);

  let logWrites = 0;
  const originalSet = localStorage.setItem.bind(localStorage);
  localStorage.setItem = (key, value) => {
    if (String(key).startsWith('tacticalRisk_actionLog_')) logWrites += 1;
    originalSet(key, value);
  };
  log.log('phase', { message: 'one' });
  log.log('phase', { message: 'two' });
  log.log('phase', { message: 'three' });
  check('appends do not rewrite the log immediately', logWrites === 0, logWrites);
  log.flush();
  check('one flush writes the batched log', logWrites === 1, logWrites);
  localStorage.setItem = originalSet;

  log.logTurnStart(gs.currentPlayer, gs.round);
  log.log('phase', { message: 'moved after the turn line' });
  log.flush();
  const saved = gs.toJSON();
  const resumed = new GameState({ risk: { factions: [] } }, territories, []);
  resumed.loadFromJSON(saved);
  const restored = new ActionLog();
  restored.setGameState(resumed);
  const turnsBefore = restored.entries.filter((entry) => String(entry.data?.message || '').includes('turn begins')).length;
  restored.logTurnStart(resumed.currentPlayer, resumed.round);
  check('resume does not repeat the turn-begins line',
    turnsBefore === 1
    && restored.entries.filter((entry) => String(entry.data?.message || '').includes('turn begins')).length === 1
    && restored.entries.some((entry) => String(entry.data?.message || '').includes('moved after the turn line')));

  const archived = archiveMatchLog(localStorage, restored, resumed);
  check('archiving removes the live action-log key',
    localStorage.getItem(actionLogStorageKey(resumed.localMatchId)) == null
    && archived.some((row) => row.lines.some((line) => line.includes('one'))));

  const heavy = new ActionLog();
  const heavyGame = board();
  heavy.setGameState(heavyGame);
  for (let i = 0; i < 20; i += 1) heavy.log('phase', { message: 'm'.repeat(50000), n: i });
  heavy.flush();
  const raw = localStorage.getItem(actionLogStorageKey(heavyGame.localMatchId)) || '';
  const kept = raw ? JSON.parse(raw) : [];
  check('the live log stays inside the byte budget', raw.length <= ACTION_LOG_BYTE_BUDGET && raw.length > 0, raw.length);
  check('the bound keeps the newest lines', kept.length < 20 && kept[kept.length - 1]?.data?.n === 19, kept.length);
  check('flush drops the trimmed lines from memory', heavy.entries.length === kept.length && heavy.entries[0]?.data?.n === kept[0]?.data?.n);

  const tight = board();
  const tightLog = new ActionLog();
  tightLog.setGameState(tight);
  const sentinelKey = actionLogStorageKey(tight.localMatchId);
  localStorage.setItem(sentinelKey, '{"stale":1}');
  const warned = [];
  const previousWarn = console.warn;
  console.warn = (...args) => { warned.push(args.map(String).join(' ')); };
  const allow = localStorage.setItem.bind(localStorage);
  localStorage.setItem = (key, value) => {
    if (String(key).startsWith('tacticalRisk_actionLog_')) {
      const err = new Error('quota');
      err.name = 'QuotaExceededError';
      throw err;
    }
    allow(key, value);
  };
  tightLog.log('phase', { message: 'will not fit' });
  tightLog.flush();
  const savedGame = tight.autoSave();
  console.warn = previousWarn;
  localStorage.setItem = allow;
  const autosave = JSON.parse(localStorage.getItem('tacticalRisk_autoSave') || 'null');
  check('a full log does not block the autosave',
    savedGame === true
    && autosave?.localMatchId === tight.localMatchId
    && localStorage.getItem(sentinelKey) == null
    && warned.some((line) => line.includes('Action log could not be saved')), { savedGame, warned });
}

console.log('=== Save & Exit keeps the log; resign archives every line ===');
{
  mem.clear();
  const gs = board();
  const log = new ActionLog();
  log.setGameState(gs);
  log.logMove('Home', 'Far', [{ type: 'infantry', quantity: 1 }], gs.players[0]);
  log.logMove('Home', 'Far', [{ type: 'tank', quantity: 2 }], gs.players[0]);
  log.logMove('Sea', 'Far', [{ type: 'destroyer', quantity: 1 }], gs.players[0]);
  log.flush();
  const liveKey = actionLogStorageKey(gs.localMatchId);
  check('Save & Exit keeps the live log', localStorage.getItem(liveKey) != null);
  check('an unfinished game stays out of Game Logs', loadGameLogs(localStorage).length === 0);
  const saved = gs.toJSON();
  const resumed = new GameState({ risk: { factions: [] } }, territories, []);
  resumed.loadFromJSON(saved);
  const restored = new ActionLog();
  restored.setGameState(resumed);
  restored.logTurnStart(resumed.currentPlayer, resumed.round);
  const shown = panelLogView(restored.entries, resumed).local.map((entry) => String(entry.data?.message || ''));
  check('resume after Save & Exit shows all 3 moves',
    shown.some((line) => line.includes('1 infantry') && line.includes('Home to Far'))
    && shown.some((line) => line.includes('2 tank') && line.includes('Home to Far'))
    && shown.some((line) => line.includes('1 destroyer') && line.includes('Sea to Far')), shown);
  resumed.gameOver = true;
  const archived = archiveMatchLog(localStorage, restored, resumed);
  const lines = archived[0]?.lines || [];
  check('resign archives every line and removes the live key',
    localStorage.getItem(liveKey) == null
    && lines.some((line) => line.includes('1 infantry'))
    && lines.some((line) => line.includes('2 tank'))
    && lines.some((line) => line.includes('1 destroyer')));
  rememberGameLog(localStorage, {
    id: archived[0].id,
    savedAt: Date.now(),
    round: 2,
    players: ['Robert'],
    lines: ['Round 2 - Robert\'s turn begins'],
  });
  const merged = loadGameLogs(localStorage)[0];
  const higher = rememberGameLog(localStorage, {
    id: archived[0].id,
    savedAt: Date.now(),
    round: 9,
    players: ['Robert'],
    lines: ['Round 2 - Robert\'s turn begins'],
  });
  const lower = rememberGameLog(localStorage, {
    id: archived[0].id,
    savedAt: Date.now(),
    round: 1,
    players: ['Robert'],
    lines: ['Round 2 - Robert\'s turn begins', 'kept the longer round'],
  });
  check('a shorter archive does not replace the longer log',
    merged.lines.length >= 3
    && merged.lines.some((line) => line.includes('1 destroyer'))
    && higher[0].round === 9
    && lower[0].round === 9
    && lower[0].lines.some((line) => line.includes('kept the longer round')));

  mem.clear();
  const orphan = board();
  rememberGameLog(localStorage, {
    id: orphan.localMatchId,
    savedAt: 1,
    round: 2,
    players: ['Robert'],
    lines: [
      'Round 2 - Robert\'s turn begins',
      'Robert moved 1 infantry from Home to Far',
    ],
  });
  const fromArchive = new ActionLog();
  fromArchive.setGameState(orphan);
  fromArchive.logTurnStart(orphan.currentPlayer, orphan.round);
  const restoredLines = fromArchive.entries.map((entry) => String(entry.data?.message || ''));
  check('a missing live key restores the archived match',
    restoredLines.filter((line) => line.includes('turn begins')).length === 1
    && restoredLines.some((line) => line.includes('1 infantry')));
}

console.log('=== resumable logs survive a sweep; online logs use the game id ===');
{
  mem.clear();
  localStorage.setItem('tacticalRisk_autoSave', JSON.stringify({
    localMatchId: 'hotseat',
    isMultiplayer: false,
    phase: 'playing',
  }));
  localStorage.setItem(actionLogStorageKey('hotseat'), JSON.stringify([
    { type: 'phase', data: { message: 'hotseat move' }, playerName: 'Robert', round: 1 },
  ]));
  localStorage.setItem(actionLogStorageKey('not-resumable'), '["gone"]');
  const online = board();
  online.isMultiplayer = true;
  online.localMatchId = 'brand-new';
  online.syncManager = { gameId: 'live-online' };
  const onlineLog = new ActionLog();
  onlineLog.setGameState(online);
  onlineLog.logMove('Home', 'Far', [{ type: 'infantry', quantity: 4 }], online.players[0]);
  onlineLog.flush();
  check('opening an online game keeps the hotseat log',
    localStorage.getItem(actionLogStorageKey('hotseat')) != null
    && localStorage.getItem(actionLogStorageKey('not-resumable')) == null);
  const reloaded = board();
  reloaded.isMultiplayer = true;
  reloaded.localMatchId = 'another-random';
  reloaded.syncManager = { gameId: 'live-online' };
  const reloadedLog = new ActionLog();
  reloadedLog.setGameState(reloaded);
  const onlineKey = actionLogStorageKey(onlineActionLogMatchId('live-online'));
  check('an online reload uses the game id, not a new localMatchId',
    onlineLog.matchId === onlineActionLogMatchId('live-online')
    && reloadedLog.matchId === onlineLog.matchId
    && localStorage.getItem(onlineKey) != null
    && localStorage.getItem(actionLogStorageKey(reloaded.localMatchId)) == null
    && reloadedLog.entries.some((entry) => String(entry.data?.message || '').includes('4 infantry')));
  const payload = onlineSyncState(reloaded.toJSON());
  check('the online log key stays off the synced doc',
    !Object.prototype.hasOwnProperty.call(payload, 'localMatchId')
    && !JSON.stringify(payload).includes('live-online'));

  const replaced = board();
  replaced.localMatchId = 'new-local';
  replaced.phase = GAME_PHASES.PLAYING;
  replaced.turnPhase = TURN_PHASES.PURCHASE;
  localStorage.setItem('tacticalRisk_lastMatch', JSON.stringify({ gameId: 'live-online' }));
  const wrote = replaced.autoSave();
  check('a new local game drops only the autosave it replaced',
    wrote === true
    && localStorage.getItem(actionLogStorageKey('hotseat')) == null
    && localStorage.getItem(onlineKey) != null);

  mem.clear();
  localStorage.setItem('tacticalRisk_lastMatch', JSON.stringify({ gameId: 'remembered-online' }));
  const rememberedKey = actionLogStorageKey(onlineActionLogMatchId('remembered-online'));
  localStorage.setItem(rememberedKey, '["stay"]');
  localStorage.setItem(actionLogStorageKey('dead-local'), '["no"]');
  const rememberedSweep = new ActionLog();
  rememberedSweep.setGameState(board());
  check('the sweep keeps a remembered online game',
    localStorage.getItem(rememberedKey) != null
    && localStorage.getItem(actionLogStorageKey('dead-local')) == null);

  mem.clear();
  const listed = board();
  listed.isMultiplayer = true;
  listed.syncManager = { gameId: 'still-listed' };
  const listedLog = new ActionLog();
  listedLog.setGameState(listed);
  listedLog.log('phase', { message: 'online local line' });
  listedLog.flush();
  localStorage.removeItem('tacticalRisk_lastMatch');
  const finishedKey = actionLogStorageKey(onlineActionLogMatchId('finished-online'));
  localStorage.setItem(finishedKey, '["done"]');
  const cache = JSON.parse(localStorage.getItem('tacticalRisk_resumableGames') || '[]');
  cache.push({ id: 'finished-online', status: 'finished' });
  localStorage.setItem('tacticalRisk_resumableGames', JSON.stringify(cache));
  const afterExit = new ActionLog();
  afterExit.setGameState(board());
  check('Save & Exit keeps an online log My Games can still resume',
    (localStorage.getItem(actionLogStorageKey(onlineActionLogMatchId('still-listed'))) || '').includes('online local line')
    && localStorage.getItem(finishedKey) == null);
}

console.log('=== unload flush, archive wiring, quota retry, panel dedupe ===');
{
  mem.clear();
  const events = new Map();
  const previousListen = globalThis.addEventListener;
  globalThis.addEventListener = (type, fn) => {
    const list = events.get(type) || [];
    list.push(fn);
    events.set(type, list);
  };
  const hiddenGame = board();
  const hidden = new ActionLog();
  hidden.setGameState(hiddenGame);
  hidden.log('phase', { message: 'flush on pagehide' });
  (events.get('pagehide') || []).at(-1)?.();
  check('pagehide writes the pending log',
    (localStorage.getItem(actionLogStorageKey(hiddenGame.localMatchId)) || '').includes('flush on pagehide'));
  const unloadGame = board();
  const unload = new ActionLog();
  unload.setGameState(unloadGame);
  unload.log('phase', { message: 'flush on beforeunload' });
  (events.get('beforeunload') || []).at(-1)?.();
  check('beforeunload writes the pending log',
    (localStorage.getItem(actionLogStorageKey(unloadGame.localMatchId)) || '').includes('flush on beforeunload'));
  const resignedGame = board();
  const resigned = new ActionLog();
  resigned.setGameState(resignedGame);
  const pending = [];
  const previousTimeout = globalThis.setTimeout;
  globalThis.setTimeout = (fn) => { pending.push(fn); return pending.length; };
  resigned.log('phase', { message: 'before resign' });
  globalThis.setTimeout = previousTimeout;
  const resignKey = actionLogStorageKey(resignedGame.localMatchId);
  archiveMatchLog(localStorage, resigned, resignedGame);
  resigned.flush();
  pending.at(-1)?.();
  (events.get('pagehide') || []).at(-1)?.();
  check('resign then pagehide does not restore the live key',
    localStorage.getItem(resignKey) == null
    && loadGameLogs(localStorage).some((row) => row.lines.some((line) => line.includes('before resign'))));
  globalThis.addEventListener = previousListen;

  const mainSrc = readFileSync(join(root, 'src/main.js'), 'utf8');
  const leaveStart = mainSrc.indexOf('const leaveToLobby = () => {');
  const leaveEnd = mainSrc.indexOf('hud.setOnExitToLobby');
  const leaveBody = leaveStart >= 0 && leaveEnd > leaveStart ? mainSrc.slice(leaveStart, leaveEnd) : '';
  const resignStart = mainSrc.indexOf('hud.setOnResign');
  const resignEnd = mainSrc.indexOf('// Bug tracker');
  const resignBody = resignStart >= 0 && resignEnd > resignStart ? mainSrc.slice(resignStart, resignEnd) : '';
  check('Save & Exit flushes and does not archive',
    leaveBody.includes('actionLog.flush')
    && !leaveBody.includes('archiveMatchLog')
    && !leaveBody.includes('archiveCurrentLog')
    && !leaveBody.includes('forgetActionLog'));
  const resignCalls = resignBody.match(/archiveCurrentLog\(gameState\)/g) || [];
  check('game over and resign archive through archiveMatchLog',
    /archiveMatchLog\(localStorage,\s*actionLog,\s*gs\)/.test(mainSrc)
    && /archiveCurrentLog\(gs\)/.test(mainSrc)
    && resignCalls.length === 3);

  mem.clear();
  const crowded = board();
  const currentKey = actionLogStorageKey(crowded.localMatchId);
  const olderKey = actionLogStorageKey(onlineActionLogMatchId('older-game'));
  const newerKey = actionLogStorageKey(onlineActionLogMatchId('newer-game'));
  const staleKey = actionLogStorageKey('stale-log');
  localStorage.setItem('tacticalRisk_resumableGames', JSON.stringify([
    { id: 'older-game', status: 'active' },
    { id: 'newer-game', status: 'active' },
  ]));
  localStorage.setItem(olderKey, 'older');
  localStorage.setItem(newerKey, 'newer');
  localStorage.setItem(staleKey, 'stale');
  localStorage.setItem(currentKey, 'current');
  const removed = [];
  const origRemove = localStorage.removeItem.bind(localStorage);
  localStorage.removeItem = (key) => {
    if (String(key).startsWith('tacticalRisk_actionLog_')) removed.push(key);
    origRemove(key);
  };
  let saveAttempts = 0;
  const allowSave = localStorage.setItem.bind(localStorage);
  localStorage.setItem = (key, value) => {
    if (key === 'tacticalRisk_autoSave' && localStorage.getItem(currentKey) != null) {
      saveAttempts += 1;
      const err = new Error('quota');
      err.name = 'QuotaExceededError';
      throw err;
    }
    allowSave(key, value);
  };
  const previousWarn = console.warn;
  const quotaWarnings = [];
  console.warn = (...args) => { quotaWarnings.push(args.map(String).join(' ')); };
  const savedAnyway = crowded.autoSave();
  console.warn = previousWarn;
  localStorage.setItem = allowSave;
  localStorage.removeItem = origRemove;
  const savedDoc = JSON.parse(localStorage.getItem('tacticalRisk_autoSave') || 'null');
  check('a quota error drops stale logs, then older resumable logs, then the current log',
    savedAnyway === true
    && savedDoc?.localMatchId === crowded.localMatchId
    && removed[0] === staleKey
    && removed[1] === olderKey
    && removed[2] === newerKey
    && removed[3] === currentKey
    && saveAttempts === 4
    && quotaWarnings.some((line) => line.includes('Dropping the action log')), { removed, saveAttempts });

  const failed = board();
  const failedKey = actionLogStorageKey(failed.localMatchId);
  localStorage.setItem(failedKey, '{"stale":1}');
  const failedLog = new ActionLog();
  failedLog.setGameState(failed);
  const allowFailed = localStorage.setItem.bind(localStorage);
  localStorage.setItem = (key, value) => {
    if (String(key).startsWith('tacticalRisk_actionLog_')) {
      const err = new Error('quota');
      err.name = 'QuotaExceededError';
      throw err;
    }
    allowFailed(key, value);
  };
  failedLog.entries = [{
    type: 'phase',
    data: { message: 'm'.repeat(ACTION_LOG_BYTE_BUDGET) },
    timestamp: new Date(),
    round: 1,
    player: null,
  }];
  const quietWarn = console.warn;
  console.warn = () => {};
  failedLog.flush();
  console.warn = quietWarn;
  localStorage.setItem = allowFailed;
  check('a failed log write does not leave its key behind', localStorage.getItem(failedKey) == null);

  const dedupeGame = board();
  dedupeGame.matchLog = [{
    lines: ['1x Infantry lost Far - Robert', 'Far Lost - Robert'],
  }];
  const view = panelLogView([
    { type: 'combat', data: { message: '1x Infantry lost Far - Robert' } },
  ], dedupeGame);
  check('the panel does not repeat a line the local log already has',
    view.local.length === 1
    && view.synced.length === 1
    && view.synced[0] === 'Far Lost - Robert');
}

if (failures) {
  console.error(`\n${failures} check(s) failed`);
  process.exit(1);
}
console.log('\nall unified.82 checks passed');

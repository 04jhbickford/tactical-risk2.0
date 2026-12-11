// V2.81.57-unified.82 — whole-game log, combat-move lines, naval and AI
// turn-ping losses, desktop save phase, Radar instead of Rockets.
// Run: node tools/test-unified-82-reports.mjs

import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const mem = new Map();
globalThis.localStorage = {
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
const { ActionLog, entriesForLogTab, formatCombatMoveMessage, summarizeLogEntry } = await import(pathToFileURL(join(root, 'src/ui/actionLog.js')));
const { linesFromActionLog, rememberGameLog, snapshotActionLog } = await import(pathToFileURL(join(root, 'src/ui/gameLogArchive.js')));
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
  const stamp = 'V2.81.57-unified.82';
  check('display stamp is V2.81.57-unified.82', GAME_VERSION === stamp);
  check('schema stays 12', SCHEMA_VERSION === 12);
  check('index.html pins the stamp five times', [
    `name="tr-game-version" content="${stamp}"`,
    `window.__TR_GAME_VERSION = '${stamp}'`,
    `var LOCKED = '${stamp}'`,
    `style.css?v=${stamp}`,
    `src/main.js?v=${stamp}`,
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
  check('the log tab does not keep only the last 50', !panel.includes('slice(-50)') && panel.includes('entriesForLogTab'));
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
      type: 'combat',
      territory: 'Baltic Sea',
      attackerId: 'British',
      defenderId: 'Japanese',
      attackerLosses: { destroyer: 1 },
      defenderLosses: { submarine: 1 },
    },
  ], { recipientId: 'Americans', players });
  check('an AI destroyer loss names the sea zone',
    summary.includes('-1x Destroyer lost Baltic Sea - Japanese Easy AI'), summary);
  check('an AI submarine loss names the sea zone',
    summary.includes('-1x Submarine lost Baltic Sea - British Easy AI'), summary);
  check('a land fight the recipient was not in stays off the ping', !summary.includes('France'), summary);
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
}

if (failures) {
  console.error(`\n${failures} check(s) failed`);
  process.exit(1);
}
console.log('\nall unified.82 checks passed');

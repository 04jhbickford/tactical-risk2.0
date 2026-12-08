// V2.81.57-unified.79 — sea retreat, AI actions in the local log,
// Game Logs on the main menu, turn-ping losses since the last turn started.
// Run: node tools/test-unified-79-reports.mjs

import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { readFileSync } from 'node:fs';

const root = dirname(fileURLToPath(import.meta.url));
const { GameState, GAME_PHASES, TURN_PHASES } = await import(pathToFileURL(join(root, '../src/state/gameState.js')).href);
const { AIController } = await import(pathToFileURL(join(root, '../src/ai/aiController.js')).href);
const { ActionLog } = await import(pathToFileURL(join(root, '../src/ui/actionLog.js')).href);
const {
  loadGameLogs,
  rememberGameLog,
  renderGameLogsPage,
  GAME_LOG_LIMIT,
} = await import(pathToFileURL(join(root, '../src/ui/gameLogArchive.js')).href);
const {
  bindDiscordTurnPing,
  buildDiscordTurnContent,
} = await import(pathToFileURL(join(root, '../src/multiplayer/discordTurnPing.js')).href);
const { GAME_VERSION, SCHEMA_VERSION } = await import(pathToFileURL(join(root, '../src/version.js')).href);

let failures = 0;
const check = (label, cond, extra) => {
  if (!cond) {
    failures += 1;
    console.error('FAIL:', label, extra === undefined ? '' : extra);
  } else {
    console.log('ok  :', label);
  }
};

const unitDefs = {
  infantry: { cost: 3, attack: 1, defense: 2, movement: 1, isLand: true },
  fighter: { cost: 10, attack: 3, defense: 4, movement: 4, isAir: true },
  destroyer: { cost: 8, attack: 2, defense: 2, movement: 2, isSea: true },
  cruiser: { cost: 12, attack: 3, defense: 3, movement: 2, isSea: true },
  carrier: { cost: 16, attack: 1, defense: 2, movement: 2, isSea: true, aircraftCapacity: 2 },
  transport: { cost: 7, attack: 0, defense: 0, movement: 2, isSea: true },
};

function quiet(gs) {
  gs._notify = () => {};
  gs.autoSave = () => {};
}

console.log('=== 1 sea retreat ===');
{
  const territories = [
    { name: 'Battle', isWater: true, connections: ['Home', 'Deep', 'Hostile', 'Contested', 'Resolved', 'Coast'] },
    { name: 'Home', isWater: true, connections: ['Battle'] },
    { name: 'Deep', isWater: true, connections: ['Battle', 'Far'] },
    { name: 'Far', isWater: true, connections: ['Deep'] },
    { name: 'Hostile', isWater: true, connections: ['Battle'] },
    { name: 'Contested', isWater: true, connections: ['Battle'] },
    { name: 'Resolved', isWater: true, connections: ['Battle'] },
    { name: 'Coast', isWater: false, connections: ['Battle'] },
  ];
  const gs = new GameState({ risk: { factions: [] } }, territories, []);
  gs.players = [
    { id: 'usa', name: 'Rob', isAI: true, color: '#336699' },
    { id: 'japan', name: 'Japan', isAI: true },
    { id: 'uk', name: 'UK', isAI: false },
  ];
  gs.currentPlayerIndex = 0;
  gs.phase = GAME_PHASES.PLAYING;
  gs.turnPhase = TURN_PHASES.COMBAT;
  gs.playerState = { usa: { ipcs: 20 }, japan: { ipcs: 20 }, uk: { ipcs: 20 } };
  gs.alliancesEnabled = true;
  gs.players[0].alliance = 'allies';
  gs.players[2].alliance = 'allies';
  gs.territoryState = Object.fromEntries(territories.map((t) => [t.name, { owner: null }]));
  gs.units = {
    Battle: [
      { type: 'destroyer', quantity: 1, owner: 'usa' },
      { type: 'carrier', id: 'cv', quantity: 1, owner: 'usa', aircraft: [{ type: 'fighter', owner: 'usa' }] },
      { type: 'transport', id: 'tr', quantity: 1, owner: 'usa', cargo: [{ type: 'infantry', owner: 'usa' }] },
      { type: 'fighter', quantity: 1, owner: 'usa' },
      { type: 'cruiser', quantity: 1, owner: 'japan' },
    ],
    Home: [],
    Deep: [],
    Far: [],
    Hostile: [{ type: 'cruiser', quantity: 1, owner: 'japan' }],
    Contested: [],
    Resolved: [],
    Coast: [],
  };
  gs.moveHistory = [
    { from: 'Home', to: 'Battle', player: 'usa', units: [{ type: 'carrier', quantity: 1 }] },
    { from: 'Deep', to: 'Battle', player: 'usa', units: [{ type: 'destroyer', quantity: 1 }, { type: 'transport', quantity: 1 }] },
    { from: 'Far', to: 'Battle', player: 'usa', units: [{ type: 'cruiser', quantity: 1 }] },
    { from: 'Hostile', to: 'Battle', player: 'usa', units: [{ type: 'destroyer', quantity: 1 }] },
    { from: 'Contested', to: 'Battle', player: 'usa', units: [{ type: 'destroyer', quantity: 1 }] },
    { from: 'Resolved', to: 'Battle', player: 'usa', units: [{ type: 'destroyer', quantity: 1 }] },
    { from: 'Coast', to: 'Battle', player: 'usa', units: [{ type: 'infantry', quantity: 1 }] },
  ];
  gs.combatQueue = ['Battle', 'Contested'];
  gs._resolvedSeaCombats = new Set(['Resolved']);
  gs._unitDefs = unitDefs;
  gs.unitDefs = unitDefs;
  quiet(gs);
  const options = gs.getRetreatDestinations('Battle');
  check('sea retreat offers only adjacent empty origins',
    options.includes('Home') && options.includes('Deep')
      && !options.includes('Far') && !options.includes('Hostile')
      && !options.includes('Contested') && !options.includes('Resolved')
      && !options.includes('Coast'),
    options);
  check('a hostile sea zone is refused', gs.retreatToTerritory('Battle', 'Hostile').success === false);
  const ai = new AIController();
  const logged = [];
  ai.actionLog = { logLocal(type, data) { logged.push({ type, data }); } };
  ai.unitDefs = unitDefs;
  ai.gameState = gs;
  const refused = ai.retreatSeaBattle(gs.players[0], 'Battle', 'Hostile');
  check('AI retreat refuses a hostile zone', refused.success === false && logged.length === 0, refused);
  const result = ai.retreatSeaBattle(gs.players[0], 'Battle', 'Home');
  const carrier = (gs.units.Home || []).find((unit) => unit.id === 'cv');
  const transport = (gs.units.Home || []).find((unit) => unit.id === 'tr');
  check('the fleet retreats together, cargo included, aircraft stay',
    result.success === true
      && (gs.units.Home || []).some((unit) => unit.type === 'destroyer' && unit.owner === 'usa')
      && carrier?.aircraft?.length === 1
      && transport?.cargo?.length === 1
      && (gs.units.Battle || []).some((unit) => unit.type === 'fighter' && unit.owner === 'usa')
      && (gs.units.Battle || []).some((unit) => unit.type === 'cruiser' && unit.owner === 'japan')
      && !(gs.units.Deep || []).some((unit) => unit.owner === 'usa'),
    { home: gs.units.Home, battle: gs.units.Battle });
  check('AI retreat is in the local log',
    logged.some((row) => row.type === 'retreat' && String(row.data?.message || '').includes('Home')));
  gs.units.Home = [{ type: 'cruiser', quantity: 1, owner: 'japan' }];
  gs.units.Deep = [{ type: 'cruiser', quantity: 1, owner: 'japan' }];
  check('no legal sea zone means no retreat', gs.getRetreatDestinations('Battle').length === 0);
}

console.log('=== 2 AI actions stay in the local log ===');
{
  const entries = [];
  const ai = new AIController();
  ai.skipMode = true;
  ai.setUnitDefs({ infantry: { isLand: true, attack: 1, defense: 2 } });
  ai.setActionLog({
    logLocal(type, data) { entries.push({ type, data, cloud: false }); },
    log(type, data) { entries.push({ type, data, cloud: true }); },
  });
  const player = { id: 'usa', name: 'Easy Bot', isAI: true, color: '#336699' };
  ai.setGameState({
    territories: [{ name: 'Berlin', isWater: false }],
    getOwner: () => 'usa',
    getUnitsToPlace: () => [{ type: 'infantry', quantity: 1 }],
    getTotalUnitsToPlace: () => 1,
    getUnitsPerRoundLimit: () => 6,
    placeInitialUnit: () => ({ success: true }),
    finishPlacementRound: () => ({ ok: true }),
    players: [player],
    currentPlayer: player,
    round: 1,
    phase: 'lobby',
    subscribe() { return () => {}; },
  });
  ai._pickPlacementTerritory = () => 'Berlin';
  await ai._handleInitialPlacement({}, player);
  check('an AI placement is recorded',
    entries.some((row) => row.type === 'placement' && String(row.data?.message || '').includes('infantry') && row.data?.ai === true));
  check('that record is not fanned out to the synced log',
    entries.every((row) => row.cloud === false));

  const gs = new GameState({ risk: { factions: [] } }, [
    { name: 'Berlin', isWater: false, connections: [] },
  ], []);
  gs.players = [player];
  gs.currentPlayerIndex = 0;
  gs.phase = GAME_PHASES.PLAYING;
  quiet(gs);
  const actionLog = new ActionLog();
  actionLog.setGameState(gs);
  actionLog.logLocal('placement', { message: 'Easy Bot placed infantry in Berlin', ai: true });
  const saved = JSON.stringify(gs.toJSON());
  check('the synced doc does not store the AI action text', !saved.includes('placed infantry'));
  check('matchLog does not gain an AI action section', (gs.matchLog || []).length === 0);
  check('schema stays 12', SCHEMA_VERSION === 12 && gs.toJSON().version === 12);
}

console.log('=== 3 Game Logs keeps five, newest first ===');
{
  const mem = {
    d: {},
    getItem(k) { return Object.prototype.hasOwnProperty.call(this.d, k) ? this.d[k] : null; },
    setItem(k, v) { this.d[k] = String(v); },
  };
  for (let i = 0; i < 6; i += 1) {
    rememberGameLog(mem, {
      id: `g${i}`,
      savedAt: i,
      round: i + 1,
      players: [`Seat ${i}`],
      lines: [`line ${i}`],
    });
  }
  const logs = loadGameLogs(mem);
  check('five logs, newest first',
    logs.length === GAME_LOG_LIMIT && logs[0].id === 'g5' && logs[4].id === 'g1'
      && logs[0].round === 6);
  const page = renderGameLogsPage({
    logs: [{ id: 'gx', savedAt: 1, round: 2, players: ['<b>Ann</b>'], lines: ['<script>alert(1)</script>'] }],
  });
  const open = renderGameLogsPage({
    logs: [{ id: 'gx', savedAt: 1, round: 2, players: ['<b>Ann</b>'], lines: ['<script>alert(1)</script>'] }],
    openId: 'gx',
  });
  check('log text is escaped',
    page.includes('&lt;b&gt;Ann') && !page.includes('<b>Ann')
      && open.includes('&lt;script&gt;') && !open.includes('<script>'));
  check('empty state is plain', renderGameLogsPage({ logs: [] }).includes('No game logs yet'));
  const lobby = readFileSync(join(root, '../src/ui/lobby.js'), 'utf8');
  check('the main menu has Game Logs', lobby.includes('Game Logs') && lobby.includes('data-action="game-logs"'));
}

console.log('=== 4 turn ping lists losses since the last turn started ===');
{
  const players = [
    { id: 'Germans', name: 'Rob@everyone <script>', isAI: false, discordUserId: '600101834727620620' },
    { id: 'British', name: 'Easy Bot', isAI: true, aiDifficulty: 'easy' },
  ];
  const listeners = [];
  const gs = {
    players,
    currentPlayer: players[0],
    currentPlayerIndex: 0,
    round: 2,
    phase: 'playing',
    turnPhase: 'develop_tech',
    turnEvents: [],
    getTurnPhaseName() { return 'Develop Tech'; },
    getTurnEventsSince(i) { return this.turnEvents.slice(i); },
    getTurnEventsLastIndex() { return this.turnEvents.length; },
    subscribe(fn) { listeners.push(fn); return () => {}; },
  };
  const posts = [];
  bindDiscordTurnPing(gs, {
    getGameId: () => 'HENV42',
    getOrigin: () => 'https://tactical-risk20.vercel.app/',
    isApplyingRemote: () => false,
    storage: { getItem() { return null; }, setItem() {} },
    post: (_url, content) => {
      posts.push(content);
      return { ok: true };
    },
  });
  gs.turnEvents.push({
    type: 'combat',
    territory: 'Poland',
    playerId: 'Germans',
    attackerId: 'Germans',
    defenderId: 'British',
    attacker: 'Rob',
    defender: 'Easy Bot',
    attackerLosses: { infantry: 2 },
    defenderLosses: { infantry: 1 },
  });
  gs.currentPlayer = players[1];
  gs.currentPlayerIndex = 1;
  listeners[0]();
  check('the AI seat is not pinged', posts.length === 0);
  gs.turnEvents.push({
    type: 'territory_captured',
    territory: 'France',
    fromPlayer: 'Germans',
    toPlayer: 'British',
    playerId: 'British',
  });
  gs.currentPlayer = players[0];
  gs.currentPlayerIndex = 0;
  listeners[0]();
  const ping = posts[0] || '';
  check('own-turn unit losses and later territory losses are both listed',
    ping.includes('-2x Infantry lost Poland')
      && ping.includes('-France Lost')
      && ping.includes('-1x Infantry lost Poland'),
    ping);
  check('player-entered text is escaped and the link remains',
    !ping.includes('@everyone') && !ping.includes('<script') && !ping.includes('<b')
      && ping.includes('https://tactical-risk20.vercel.app/?code=HENV42'));
  const built = buildDiscordTurnContent({
    displayName: 'Rob@everyone <script>',
    faction: 'Germans',
    phase: 'Purchase',
    summary: '-1x Infantry lost France - British Easy AI\n-France Lost - British Easy AI',
    deepLink: 'https://tactical-risk20.vercel.app/?code=HENV42',
  });
  check('a built notice keeps the territory name and drops the mention token',
    built.includes('France') && built.includes('Infantry') && !built.includes('@everyone') && !built.includes('<'));
}

check('stamp is V2.81.57-unified.79', GAME_VERSION === 'V2.81.57-unified.79');

if (failures) {
  console.error(`\n${failures} failed`);
  process.exit(1);
}
console.log('\nall checks passed');

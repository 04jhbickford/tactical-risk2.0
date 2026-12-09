// V2.81.57-unified.79 — sea retreat, AI actions in the local log,
// Game Logs on the main menu, turn-ping losses since the last turn started.
// Run: node tools/test-unified-79-reports.mjs

globalThis.localStorage ??= { getItem() { return null; }, setItem() {}, removeItem() {} };
function makeEl() {
  const classSet = new Set();
  const el = {
    id: '', className: '', innerHTML: '', style: {}, children: [], dataset: {},
    classList: {
      add(...names) { names.forEach((n) => classSet.add(n)); el.className = [...classSet].join(' '); },
      remove(...names) { names.forEach((n) => classSet.delete(n)); el.className = [...classSet].join(' '); },
      contains(name) { return classSet.has(name); },
      toggle() {},
    },
    appendChild(child) { this.children.push(child); return child; },
    querySelector() { return null; },
    querySelectorAll() { return []; },
    addEventListener() {},
    setAttribute() {},
    getAttribute() { return null; },
  };
  return el;
}
if (!globalThis.document) {
  globalThis.document = {
    documentElement: makeEl(),
    body: makeEl(),
    createElement() { return makeEl(); },
    getElementById() { return null; },
    querySelector() { return null; },
    querySelectorAll() { return []; },
  };
}
globalThis.window ??= globalThis;

import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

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
  discordPingPayload,
  formatRecipientLossSummary,
} = await import(pathToFileURL(join(root, '../src/multiplayer/discordTurnPing.js')).href);
const { GAME_VERSION, SCHEMA_VERSION } = await import(pathToFileURL(join(root, '../src/version.js')).href);
const { stampAtLeast } = await import(pathToFileURL(join(root, 'stamp-at-least.mjs')).href);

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
  check('the archive keeps five, not six',
    GAME_LOG_LIMIT === 5
    && logs.length === 5
    && logs.length === GAME_LOG_LIMIT
    && logs[0].id === 'g5'
    && logs[4].id === 'g1'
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
  const marked = buildDiscordTurnContent({
    displayName: '**[Rob](http://evil.test)** ||spoiler|| `name`',
    faction: 'Germans',
    phase: 'Purchase',
    summary: '-No units lost\n-No territories lost',
    deepLink: 'https://tactical-risk20.vercel.app/?code=HENV42',
  });
  check('a player name cannot become Discord markdown or a link',
    !marked.includes('**') && !marked.includes('||') && !marked.includes('`')
      && !marked.includes('[') && !marked.includes(']')
      && !marked.includes('(') && !marked.includes(')')
      && marked.includes('Rob') && marked.includes('spoiler') && marked.includes('name'));
}

console.log('=== 5 two-zone sea entry, resolved battles, retreat log ===');
{
  const territories = [
    { name: 'Far', isWater: true, connections: ['Mid'] },
    { name: 'Mid', isWater: true, connections: ['Far', 'Battle'] },
    { name: 'Home', isWater: true, connections: ['Battle'] },
    { name: 'Battle', isWater: true, connections: ['Mid', 'Home'] },
    { name: 'Coast', isWater: false, connections: ['Home'] },
  ];
  const sailDefs = {
    destroyer: { cost: 8, attack: 2, defense: 2, movement: 2, isSea: true },
    cruiser: { cost: 12, attack: 3, defense: 3, movement: 2, isSea: true },
  };
  const gs = new GameState({ risk: { factions: [] } }, territories, []);
  gs.players = [
    { id: 'usa', name: 'Rob', isAI: false, color: '#336699' },
    { id: 'japan', name: 'Japan', isAI: true },
  ];
  gs.currentPlayerIndex = 0;
  gs.phase = GAME_PHASES.PLAYING;
  gs.turnPhase = TURN_PHASES.COMBAT_MOVE;
  gs.playerState = { usa: { ipcs: 20 }, japan: { ipcs: 20 } };
  gs.territoryState = {
    Far: { owner: null }, Mid: { owner: null }, Home: { owner: null }, Battle: { owner: null }, Coast: { owner: 'japan' },
  };
  gs.units = {
    Far: [{ type: 'destroyer', quantity: 1, owner: 'usa' }],
    Mid: [],
    Home: [{ type: 'cruiser', quantity: 1, owner: 'usa' }],
    Battle: [{ type: 'cruiser', quantity: 1, owner: 'japan' }],
    Coast: [],
  };
  gs._unitDefs = sailDefs;
  gs.unitDefs = sailDefs;
  quiet(gs);
  const two = gs.moveUnits('Far', 'Battle', [{ type: 'destroyer', quantity: 1 }], sailDefs);
  const one = gs.moveUnits('Home', 'Battle', [{ type: 'cruiser', quantity: 1 }], sailDefs);
  const options = gs.getRetreatDestinations('Battle');
  check('a one-zone sail retreats to that sea zone', two.success !== false && one.success === true && options.includes('Home'), { two, one, options });
  check('a two-zone sail retreats to the zone it entered from, not the start',
    options.includes('Mid') && !options.includes('Far') && gs.moveHistory.some((row) => row.enteredFrom === 'Mid'),
    options);
  const ai = new AIController();
  ai.gameState = gs;
  ai.unitDefs = sailDefs;
  const aiRetreat = ai.retreatSeaBattle(gs.players[0], 'Battle', 'Mid');
  check('AI retreats a two-zone sail to the entry zone',
    aiRetreat.success === true && (gs.units.Mid || []).some((unit) => unit.owner === 'usa') && !(gs.units.Far || []).some((unit) => unit.owner === 'usa'),
    aiRetreat);

  const resolved = new GameState({ risk: { factions: [] } }, territories, []);
  resolved.players = gs.players;
  resolved.currentPlayerIndex = 0;
  resolved.phase = GAME_PHASES.PLAYING;
  resolved.turnPhase = TURN_PHASES.COMBAT;
  resolved.playerState = gs.playerState;
  resolved.territoryState = { Far: { owner: null }, Mid: { owner: null }, Home: { owner: null }, Battle: { owner: null }, Coast: { owner: 'japan' } };
  resolved.units = {
    Far: [],
    Mid: [],
    Home: [],
    Battle: [{ type: 'destroyer', quantity: 1, owner: 'usa' }, { type: 'cruiser', quantity: 1, owner: 'japan' }],
    Coast: [],
  };
  resolved.moveHistory = [{ from: 'Mid', to: 'Battle', player: 'usa', units: [{ type: 'destroyer', quantity: 1 }] }];
  resolved._unitDefs = sailDefs;
  resolved.unitDefs = sailDefs;
  quiet(resolved);
  resolved._endBattle('Mid');
  check('playing out a sea battle records the zone', (resolved._resolvedSeaCombats || new Set()).has('Mid'));
  check('that resolved zone is not a retreat', !resolved.getRetreatDestinations('Battle').includes('Mid'));
  const saved = resolved.toJSON();
  check('resolved sea zones are stored without a schema bump',
    saved.version === 12 && (saved.resolvedSeaCombats || []).includes('Mid'));
  const loaded = new GameState({ risk: { factions: [] } }, territories, []);
  loaded.loadFromJSON(saved);
  quiet(loaded);
  loaded.currentPlayerIndex = 0;
  check('a reload still refuses the resolved sea zone', !loaded.getRetreatDestinations('Battle').includes('Mid'));
}

console.log('=== 6 retreat losses, air crashes, and AI lines ===');
{
  const { CombatUI } = await import(pathToFileURL(join(root, '../src/ui/combatUI.js')).href);
  const { PlayerPanel } = await import(pathToFileURL(join(root, '../src/ui/playerPanel.js')).href);
  const territories = [
    { name: 'Home', isWater: true, connections: ['Battle'] },
    { name: 'Battle', isWater: true, connections: ['Home'] },
    { name: 'France', isWater: false, connections: [] },
  ];
  const defs = {
    destroyer: { cost: 8, attack: 2, defense: 2, movement: 2, isSea: true },
    cruiser: { cost: 12, attack: 3, defense: 3, movement: 2, isSea: true },
    fighter: { cost: 10, attack: 3, defense: 4, movement: 4, isAir: true },
    infantry: { cost: 3, attack: 1, defense: 2, movement: 1, isLand: true },
  };
  const gs = new GameState({ risk: { factions: [] } }, territories, []);
  gs.players = [
    { id: 'usa', name: 'Rob', isAI: false, color: '#336699' },
    { id: 'japan', name: '**[Japan](http://evil.test)**', isAI: true },
  ];
  gs.currentPlayerIndex = 0;
  gs.phase = GAME_PHASES.PLAYING;
  gs.turnPhase = TURN_PHASES.COMBAT;
  gs.playerState = { usa: { ipcs: 20 }, japan: { ipcs: 20 } };
  gs.territoryState = { Home: { owner: null }, Battle: { owner: null }, France: { owner: 'japan' } };
  gs.units = {
    Home: [],
    Battle: [
      { type: 'destroyer', quantity: 1, owner: 'usa' },
      { type: 'cruiser', quantity: 1, owner: 'japan' },
    ],
    France: [],
  };
  gs.moveHistory = [{ from: 'Home', to: 'Battle', player: 'usa', units: [{ type: 'destroyer', quantity: 1 }] }];
  gs._unitDefs = defs;
  gs.unitDefs = defs;
  quiet(gs);
  const ui = new CombatUI();
  const retreatLog = [];
  ui.setGameState(gs);
  ui.setUnitDefs(defs);
  ui.setActionLog({ log(type, data) { retreatLog.push({ type, data }); } });
  ui.currentTerritory = 'Battle';
  ui.combatState = {
    phase: 'selectRetreat',
    isRetreating: false,
    attackers: [{ type: 'destroyer', quantity: 1, owner: 'usa' }],
    defenders: [{ type: 'cruiser', quantity: 1, owner: 'japan' }],
    totalAttackerLosses: { destroyer: 1 },
    totalDefenderLosses: { cruiser: 1 },
    extraDefenderLosses: {},
  };
  ui._executeRetreat('Home');
  check('a human sea retreat is in the action log',
    retreatLog.some((row) => row.type === 'retreat' && String(row.data?.message || '').includes('Home')));
  check('a human retreat records the units already lost',
    (gs.turnEvents || []).some((ev) => ev.type === 'combat' && ev.attackerLosses?.destroyer === 1 && ev.defenderLosses?.cruiser === 1));
  ui.currentTerritory = 'Battle';
  check('the phone sea-retreat footer names a sea zone',
    ui._renderPhoneCombatCta('selectRetreat').includes('Tap a sea zone above'));

  const fought = new GameState({ risk: { factions: [] } }, territories, []);
  fought.players = gs.players.map((p) => ({ ...p, name: p.id === 'japan' ? 'Japan' : p.name }));
  fought.currentPlayerIndex = 0;
  fought.phase = GAME_PHASES.PLAYING;
  fought.turnPhase = TURN_PHASES.COMBAT;
  fought.playerState = gs.playerState;
  fought.territoryState = { Home: { owner: null }, Battle: { owner: null }, France: { owner: 'japan' } };
  fought.units = {
    Home: [],
    Battle: [
      { type: 'destroyer', quantity: 2, owner: 'usa' },
      { type: 'cruiser', quantity: 1, owner: 'japan' },
    ],
    France: [],
  };
  fought.moveHistory = [{ from: 'Home', to: 'Battle', player: 'usa', units: [{ type: 'destroyer', quantity: 2 }] }];
  fought._unitDefs = defs;
  fought.unitDefs = defs;
  quiet(fought);
  let rolls = 0;
  fought._rollDie = () => {
    rolls += 1;
    return rolls === 1 ? 1 : 6;
  };
  fought.units.Battle = [
    { type: 'destroyer', quantity: 2, owner: 'usa' },
    { type: 'cruiser', quantity: 2, owner: 'japan' },
  ];
  const round = fought.resolveCombat('Battle', defs);
  check('the sea round is still open', round && round.resolved === false, round);
  const before = (fought.turnEvents || []).filter((ev) => ev.type === 'combat').length;
  const left = fought.retreatToTerritory('Battle', 'Home');
  const combatEvents = (fought.turnEvents || []).filter((ev) => ev.type === 'combat');
  check('retreating the fleet writes the loss record',
    left.success === true && combatEvents.length > before && combatEvents.some((ev) => (ev.defenderLosses?.cruiser || 0) > 0 || (ev.attackerLosses?.destroyer || 0) > 0),
    combatEvents);

  const crash = new GameState({ risk: { factions: [] } }, territories, []);
  crash.players = [{ id: 'usa', name: 'Rob', isAI: false }];
  crash.currentPlayerIndex = 0;
  crash.phase = GAME_PHASES.PLAYING;
  crash.turnPhase = TURN_PHASES.NON_COMBAT_MOVE;
  crash.round = 2;
  crash.playerState = { usa: { ipcs: 10 } };
  crash.territoryState = { Home: { owner: null }, Battle: { owner: null }, France: { owner: 'japan' } };
  crash.units = { Home: [], Battle: [], France: [{ type: 'fighter', quantity: 2, owner: 'usa' }] };
  crash.friendlyTerritoriesAtTurnStart = new Set();
  crash._unitDefs = defs;
  crash.unitDefs = defs;
  quiet(crash);
  crash._destroyNcmAirWithoutLanding(defs);
  const airSummary = formatRecipientLossSummary(crash.turnEvents, { recipientId: 'usa', players: crash.players });
  check('crashed aircraft are a unit loss, not a quiet turn',
    airSummary.includes('Fighter') && airSummary.includes('France') && !airSummary.startsWith('-No units lost'),
    airSummary);

  const panelLine = PlayerPanel.prototype._getLogSummary.call({}, {
    type: 'ncm',
    data: { ai: true, message: 'Rob sailed 1 transport from Home to Battle', to: 'Battle' },
  });
  check('the side panel shows the AI sentence', panelLine === 'Rob sailed 1 transport from Home to Battle');

  const mover = new AIController();
  const lines = [];
  mover.actionLog = {
    log(type, data) { lines.push({ via: 'log', type, message: data?.message }); },
    logLocal(type, data) { lines.push({ via: 'local', type, message: data?.message }); },
  };
  mover.unitDefs = defs;
  const player = { id: 'usa', name: 'Rob', isAI: true, color: '#336699', aiSpecialization: 'admiral' };
  mover._logAction('draft', { message: 'Rob drafted Berlin' }, player);
  mover._logAction('capital', { message: 'Rob placed capital at Berlin' }, player);
  mover._logAction('purchase', { message: 'Rob purchased 1 destroyer' }, player);
  mover._logAction('attack', { message: 'Rob attacks Battle' }, player);
  mover._logAction('placement', { message: 'Rob placed infantry in Berlin' }, player);
  check('draft, capital, purchase, and attack still fan out',
    ['draft', 'capital', 'purchase', 'attack'].every((type) => lines.some((row) => row.via === 'log' && row.type === type))
      && lines.some((row) => row.via === 'local' && row.type === 'placement'));

  const board = new GameState({ risk: { factions: [] } }, [
    { name: 'Isle', isWater: false, connections: ['Near', 'Depot'] },
    { name: 'Depot', isWater: false, connections: ['Isle'] },
    { name: 'Near', isWater: true, connections: ['Isle', 'FarSea'] },
    { name: 'FarSea', isWater: true, connections: ['Near', 'EnemyCoast'] },
    { name: 'EnemyCoast', isWater: false, connections: ['FarSea'] },
  ], []);
  board.players = [player, { id: 'japan', name: 'Japan', isAI: true }];
  board.currentPlayerIndex = 0;
  board.phase = GAME_PHASES.PLAYING;
  board.turnPhase = TURN_PHASES.NON_COMBAT_MOVE;
  board.playerState = { usa: { ipcs: 40, capitalTerritory: 'Isle' }, japan: { ipcs: 20, capitalTerritory: 'EnemyCoast' } };
  board.territoryState = {
    Isle: { owner: 'usa' }, Near: { owner: null }, FarSea: { owner: null }, EnemyCoast: { owner: 'japan' }, Depot: { owner: 'usa' },
  };
  board.units = {
    Isle: [{ type: 'infantry', quantity: 3, owner: 'usa' }, { type: 'bomber', quantity: 1, owner: 'usa' }],
    Near: [
      { type: 'transport', quantity: 1, owner: 'usa', cargo: [] },
      { type: 'transport', quantity: 1, owner: 'usa', cargo: [{ type: 'infantry', owner: 'usa' }] },
    ],
    FarSea: [],
    EnemyCoast: [{ type: 'factory', quantity: 1, owner: 'japan' }],
    Depot: [{ type: 'infantry', quantity: 3, owner: 'usa' }],
  };
  board._unitDefs = {
    ...defs,
    bomber: { cost: 12, attack: 4, defense: 1, movement: 6, isAir: true },
    factory: { cost: 15, attack: 0, defense: 0, movement: 0 },
    transport: { cost: 7, attack: 0, defense: 0, movement: 2, isSea: true, capacity: 2, canCarry: ['infantry'] },
  };
  board.unitDefs = board._unitDefs;
  quiet(board);
  mover.gameState = board;
  mover.unitDefs = board.unitDefs;
  mover._seatKnobs = () => ({ raidFactories: true, preferBoats: true, attackCap: 1 });
  await mover._reinforceCapital('usa', 'Isle', { capitalDefenseNeeded: 4 });
  board.turnPhase = TURN_PHASES.COMBAT_MOVE;
  await mover._projectIslandNavy(player, 'combat');
  await mover._raidFactories(player);
  const messages = lines.map((row) => row.message || '').join('\n');
  check('AI move, load, sail, and raid lines are recorded',
    /moved/.test(messages) && /loaded/.test(messages) && /sailed/.test(messages) && /raids/.test(messages),
    messages);

  const aiBattle = new AIController();
  const battleLog = [];
  aiBattle.skipMode = true;
  aiBattle.unitDefs = defs;
  aiBattle.actionLog = {
    log(type, data) { battleLog.push({ type, message: data?.message }); },
    logLocal(type, data) { battleLog.push({ type, message: data?.message }); },
  };
  const losing = new GameState({ risk: { factions: [] } }, [
    { name: 'Home', isWater: true, connections: ['Battle'] },
    { name: 'Battle', isWater: true, connections: ['Home'] },
  ], []);
  losing.players = [{ id: 'usa', name: 'Rob', isAI: true, color: '#336699' }, { id: 'japan', name: 'Japan', isAI: true }];
  losing.currentPlayerIndex = 0;
  losing.phase = GAME_PHASES.PLAYING;
  losing.turnPhase = TURN_PHASES.COMBAT;
  losing.playerState = { usa: { ipcs: 10 }, japan: { ipcs: 10 } };
  losing.territoryState = { Home: { owner: null }, Battle: { owner: null } };
  losing.units = {
    Home: [],
    Battle: [
      { type: 'destroyer', quantity: 1, owner: 'usa' },
      { type: 'cruiser', quantity: 2, owner: 'japan' },
    ],
  };
  losing.combatQueue = ['Battle'];
  losing.moveHistory = [{ from: 'Home', to: 'Battle', player: 'usa', units: [{ type: 'destroyer', quantity: 1 }] }];
  losing._unitDefs = defs;
  losing.unitDefs = defs;
  losing._rollDie = () => 6;
  losing.nextPhase = () => {};
  losing.getTurnPhaseName = () => 'Combat';
  quiet(losing);
  aiBattle.gameState = losing;
  await aiBattle._handleCombat(null, losing.players[0]);
  check('the AI retreats a losing fleet',
    (losing.units.Home || []).some((unit) => unit.type === 'destroyer' && unit.owner === 'usa')
      && !(losing.units.Battle || []).some((unit) => unit.owner === 'usa'));
  check('the AI battle result is in the log',
    battleLog.some((row) => row.type === 'combat' && String(row.message || '').includes('Battle')));

  const mainSrc = readFileSync(join(root, '../src/main.js'), 'utf8');
  const css = readFileSync(join(root, '../style.css'), 'utf8');
  const archiveStart = mainSrc.indexOf('const archiveCurrentLog');
  const archiveEnd = mainSrc.indexOf('victoryScreen.setOnGameOver');
  const archiveBody = archiveStart >= 0 && archiveEnd > archiveStart
    ? mainSrc.slice(archiveStart, archiveEnd)
    : '';
  check('a finished or abandoned game archives its log',
    /snapshotActionLog\(actionLog,\s*gs\)/.test(archiveBody)
      && /rememberGameLog\(localStorage,\s*snap\)/.test(archiveBody)
      && /archiveCurrentLog\(gs\)/.test(mainSrc)
      && /archiveCurrentLog\(gameState\)/.test(mainSrc));
  check('the pressed back button is only the Game Logs one',
    css.includes('.lobby-game-logs .back-btn:active')
      && !/(^|\n)\.back-btn:active\b/.test(css));
}

console.log('=== 7 server ping, human sea reload, mutant gates ===');
{
  const { createRequire } = await import('node:module');
  const require = createRequire(import.meta.url);
  const prevWebhook = process.env.DISCORD_TURN_WEBHOOK_URL;
  process.env.DISCORD_TURN_WEBHOOK_URL = 'https://example.test/discord-hook-79';
  const handler = require('../api/discord-turn-ping.js');
  let postedBody = '';
  const prevFetch = globalThis.fetch;
  globalThis.fetch = async (_url, init) => {
    postedBody = String(init?.body || '');
    return { ok: true };
  };
  const apiRes = {
    statusCode: 0,
    headers: {},
    body: '',
    setHeader(k, v) { this.headers[k] = v; },
    end(b) { this.body = b == null ? '' : String(b); },
  };
  const rawName = '**[Rob_fox](http://evil.test)** ||hide|| `code` ~strike~ #1';
  await handler({
    method: 'POST',
    body: {
      gameId: 'HENV79',
      seatId: 'Germans',
      turnIndex: 7901,
      displayName: rawName,
      actorName: rawName,
      faction: 'Germans',
      phase: 'Purchase',
      discordUserId: '600101834727620620',
      summary: `-1x Infantry lost France - ${rawName}\n-France Lost - ${rawName}`,
      deepLink: 'https://tactical-risk20.vercel.app/?code=HENV79',
    },
  }, apiRes);
  const posted = JSON.parse(postedBody || '{}').content || '';
  check('the posted turn ping strips Discord markdown from the name',
    apiRes.body.includes('"ok":true')
      && posted.includes('Robfox')
      && posted.includes('France')
      && posted.includes('<@600101834727620620>')
      && !posted.includes('**')
      && !posted.includes('||')
      && !posted.includes('`')
      && !posted.includes('[')
      && !posted.includes(']')
      && !posted.includes('(')
      && !posted.includes(')')
      && !posted.includes('_')
      && !posted.includes('~')
      && !posted.includes('#'),
    posted);
  if (prevWebhook === undefined) delete process.env.DISCORD_TURN_WEBHOOK_URL;
  else process.env.DISCORD_TURN_WEBHOOK_URL = prevWebhook;
  globalThis.fetch = prevFetch;

  const payload = discordPingPayload({
    player: { id: 'Germans', name: rawName, isAI: false },
    gameId: 'HENV79',
    summary: `-1x Infantry lost France - ${rawName}`,
    actorName: rawName,
  });
  check('the client payload does not send raw name markdown',
    !payload.displayName.includes('*')
      && !payload.displayName.includes('_')
      && !payload.actorName.includes('~')
      && !payload.summary.includes('**')
      && payload.displayName.includes('Robfox'));

  const territories = [
    { name: 'Far', isWater: true, connections: ['Mid'] },
    { name: 'Mid', isWater: true, connections: ['Far', 'Battle'] },
    { name: 'Battle', isWater: true, connections: ['Mid', 'Home'] },
    { name: 'Home', isWater: true, connections: ['Battle'] },
  ];
  const defs = {
    destroyer: { cost: 8, attack: 2, defense: 2, movement: 2, isSea: true },
    cruiser: { cost: 12, attack: 3, defense: 3, movement: 2, isSea: true },
  };
  const human = new GameState({ risk: { factions: [] } }, territories, []);
  human.players = [
    { id: 'usa', name: 'Rob', isAI: false },
    { id: 'japan', name: 'Japan', isAI: true },
  ];
  human.currentPlayerIndex = 0;
  human.phase = GAME_PHASES.PLAYING;
  human.turnPhase = TURN_PHASES.COMBAT;
  human.playerState = { usa: { ipcs: 10 }, japan: { ipcs: 10 } };
  human.territoryState = {
    Far: { owner: null }, Mid: { owner: null }, Battle: { owner: null }, Home: { owner: null },
  };
  human.units = {
    Far: [], Mid: [], Home: [],
    Battle: [{ type: 'destroyer', quantity: 1, owner: 'usa' }],
  };
  human.moveHistory = [{ from: 'Mid', to: 'Battle', player: 'usa', units: [{ type: 'destroyer', quantity: 1 }] }];
  human._unitDefs = defs;
  human.unitDefs = defs;
  quiet(human);
  human.markSeaZoneCleared('Mid');
  const humanSave = human.toJSON();
  check('a human sea battle saves the cleared zone',
    humanSave.version === 12 && (humanSave.clearedSeaZones || []).includes('Mid') && !humanSave.resolvedSeaCombats);
  const humanLoaded = new GameState({ risk: { factions: [] } }, territories, []);
  humanLoaded.loadFromJSON(humanSave);
  quiet(humanLoaded);
  humanLoaded.currentPlayerIndex = 0;
  check('reload does not offer a human-resolved sea zone',
    !humanLoaded.getRetreatDestinations('Battle').includes('Mid'));

  const oldRow = new GameState({ risk: { factions: [] } }, territories, []);
  oldRow.players = human.players;
  oldRow.currentPlayerIndex = 0;
  oldRow.phase = GAME_PHASES.PLAYING;
  oldRow.turnPhase = TURN_PHASES.COMBAT;
  oldRow.playerState = human.playerState;
  oldRow.territoryState = { ...human.territoryState };
  oldRow.units = {
    Far: [], Mid: [], Home: [],
    Battle: [
      { type: 'destroyer', quantity: 1, owner: 'usa' },
      { type: 'cruiser', quantity: 1, owner: 'japan' },
    ],
  };
  oldRow.moveHistory = [{ from: 'Far', to: 'Battle', player: 'usa', units: [{ type: 'destroyer', quantity: 1 }] }];
  oldRow._unitDefs = defs;
  oldRow.unitDefs = defs;
  quiet(oldRow);
  const recovered = oldRow.getRetreatDestinations('Battle');
  check('an old move row recovers the zone entered from',
    recovered.includes('Mid') && !recovered.includes('Far'), recovered);
  check('entered-from stays inside movement range',
    oldRow._seaEntryZone('Far', 'Battle', 'usa', true, 1) === null
      && oldRow._seaEntryZone('Far', 'Battle', 'usa', true, 2) === 'Mid');
  oldRow.moveHistory = [{
    from: 'Far',
    to: 'Battle',
    enteredFrom: 'Far',
    player: 'usa',
    units: [{ type: 'destroyer', quantity: 1 }],
  }];
  const rejected = oldRow.getRetreatDestinations('Battle');
  check('a stored entered-from zone must still be adjacent',
    rejected.includes('Mid') && !rejected.includes('Far'), rejected);

  const gate = new AIController();
  let retreatCalled = false;
  gate.gameState = {
    getRetreatDestinations: () => ['Home'],
    retreatToTerritory: () => { retreatCalled = true; return { success: true }; },
  };
  const skipped = gate.retreatSeaBattle({ id: 'usa', name: 'Rob', color: '#336699' }, 'Battle', 'Far');
  check('AI retreat refuses a destination that is not legal',
    skipped.success === false && retreatCalled === false, skipped);

  const both = formatRecipientLossSummary([
    {
      type: 'air_destroyed',
      playerId: 'usa',
      turnOwnerId: 'usa',
      units: [{ territory: 'France', type: 'fighter', quantity: 2 }],
    },
    {
      type: 'air_destroyed',
      playerId: 'japan',
      turnOwnerId: 'japan',
      units: [{ territory: 'Egypt', type: 'bomber', quantity: 1 }],
    },
  ], {
    recipientId: 'usa',
    players: [
      { id: 'usa', name: 'Rob', isAI: false },
      { id: 'japan', name: 'Japan', isAI: true },
    ],
  });
  check('crashed aircraft are only the recipient\'s',
    both.includes('Fighter') && both.includes('France') && !both.includes('Bomber') && !both.includes('Egypt'),
    both);
}

check('stamp is this release or later than .79', stampAtLeast(GAME_VERSION, 'V2.81.57-unified.79'));

if (failures) {
  console.error(`\n${failures} failed`);
  process.exit(1);
}
console.log('\nall checks passed');

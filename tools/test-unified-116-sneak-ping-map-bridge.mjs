// V2.81.57-unified.121 — defending-sub sneak shot, turn-ping mention,
// Classic-Beta Antarctica split, and land-bridge inspect.
// Run: node tools/test-unified-116-sneak-ping-map-bridge.mjs

import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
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
  const classSet = new Set();
  return {
    id: '',
    className: '',
    innerHTML: '',
    textContent: '',
    style: {},
    children: [],
    classList: {
      add(...names) { names.forEach((n) => classSet.add(n)); },
      remove(...names) { names.forEach((n) => classSet.delete(n)); },
      contains(name) { return classSet.has(name); },
      toggle() { return false; },
    },
    appendChild(child) { this.children.push(child); return child; },
    querySelector() { return null; },
    querySelectorAll() { return []; },
    addEventListener() {},
    setAttribute() {},
    getAttribute() { return null; },
    contains() { return false; },
  };
}
if (typeof globalThis.document === 'undefined') {
  globalThis.document = {
    documentElement: makeEl(),
    body: makeEl(),
    createElement() { return makeEl(); },
    getElementById() { return null; },
    querySelector() { return null; },
    querySelectorAll() { return []; },
    addEventListener() {},
  };
}
globalThis.window ??= globalThis;
globalThis.requestAnimationFrame ??= (cb) => setTimeout(cb, 0);

const { GAME_VERSION, SCHEMA_VERSION } = await import(pathToFileURL(join(root, 'src/version.js')).href);
const { GameState, GAME_PHASES, TURN_PHASES } = await import(pathToFileURL(join(root, 'src/state/gameState.js')).href);
const { CombatUI } = await import(pathToFileURL(join(root, 'src/ui/combatUI.js')).href);
const { registerBoard } = await import(pathToFileURL(join(root, 'src/map/boardCatalog.js')).href);
const { applyClassicBetaTerritories, ANTARCTICA_SEA_ZONE } = await import(pathToFileURL(join(root, 'src/map/classicBetaBoard.js')).href);
const { bindDiscordTurnPing, buildDiscordTurnContent, seatKeyOf, discordPingPayload } = await import(pathToFileURL(join(root, 'src/multiplayer/discordTurnPing.js')).href);
const { landBridgeInfo, hitTestLandBridge, landBridgePath } = await import(pathToFileURL(join(root, 'src/map/landBridges.js')).href);
const unitDefs = JSON.parse(readFileSync(join(root, 'data/units.json'), 'utf8'));
const territories = JSON.parse(readFileSync(join(root, 'data/territories.json'), 'utf8'));
const continents = JSON.parse(readFileSync(join(root, 'data/continents.json'), 'utf8'));
const setup = JSON.parse(readFileSync(join(root, 'data/setup.json'), 'utf8'));
const { buildHumanLobbySeat } = await import(pathToFileURL(join(root, 'src/multiplayer/discordSeat.js')).href);
const { omitUndefinedDeep, onlineSyncState } = await import(pathToFileURL(join(root, 'src/state/persistState.js')).href);
const { clampSyncedGameState } = await import(pathToFileURL(join(root, 'src/gameOptions.js')).href);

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
  gs._notify = () => {};
}

function seaBoard() {
  const gs = new GameState({ risk: { factions: [] } }, [
    { name: 'Caspian Sea Zone', isWater: true, connections: [] },
  ], []);
  gs.players = [
    { id: 'Germans', name: 'Germany', isAI: false, color: '#888' },
    { id: 'Russians', name: 'Russia', isAI: false, color: '#822' },
  ];
  gs.currentPlayerIndex = 0;
  gs.phase = GAME_PHASES.PLAYING;
  gs.turnPhase = TURN_PHASES.COMBAT;
  gs.playerState = { Germans: { ipcs: 0 }, Russians: { ipcs: 0 } };
  gs.units = { 'Caspian Sea Zone': [] };
  gs.combatQueue = ['Caspian Sea Zone'];
  quiet(gs);
  return gs;
}

function openCombat(attackers, defenders) {
  const gs = seaBoard();
  gs.units['Caspian Sea Zone'] = [...attackers, ...defenders].map((u) => ({ ...u }));
  const ui = new CombatUI();
  ui.setGameState(gs);
  ui.setUnitDefs(unitDefs);
  ui.actionLog = { log() {}, entries: [] };
  ui.showNextCombat();
  return { gs, ui };
}

console.log('=== stamp ===');
{
  const html = readFileSync(join(root, 'index.html'), 'utf8');
  check('display stamp is V2.81.57-unified.121', GAME_VERSION === STAMP);
  check('schema stays 13', SCHEMA_VERSION === 13);
  check('index.html pins .116', [
    `name="tr-game-version" content="${STAMP}"`,
    `window.__TR_GAME_VERSION = '${STAMP}'`,
    `var LOCKED = '${STAMP}'`,
    `style.css?v=${STAMP}`,
    `src/main.js?v=${STAMP}`,
  ].every((pin) => html.includes(pin)));
}

console.log('=== A. sneak shot ===');
{
  const { ui } = openCombat(
    [{ type: 'cruiser', quantity: 1, owner: 'Germans' }],
    [{ type: 'submarine', quantity: 1, owner: 'Russians' }],
  );
  check('defending subs sneak-shot when the attacker has no destroyer',
    ui.combatState.defenderSubsHaveFirstStrike === true
    && ui.el.innerHTML.includes('Sneak Shot Available'),
    { phase: ui.combatState.phase, html: ui.el.innerHTML.slice(0, 300) });
}

{
  const { ui } = openCombat(
    [
      { type: 'submarine', quantity: 1, owner: 'Germans' },
      { type: 'cruiser', quantity: 1, owner: 'Germans' },
    ],
    [
      { type: 'submarine', quantity: 1, owner: 'Russians' },
      { type: 'cruiser', quantity: 1, owner: 'Russians' },
    ],
  );
  check('both sides qualify when neither has a destroyer',
    ui.combatState.attackerSubsHaveFirstStrike === true
    && ui.combatState.defenderSubsHaveFirstStrike === true
    && ui.el.innerHTML.includes('Sneak Shot Available'));
  const sides = [];
  ui._rollD6 = (meta) => {
    sides.push(meta?.side);
    return 1;
  };
  ui._rollSubmarineFirstStrike();
  check('attacking and defending subs fire together in the sneak-shot step',
    sides.includes('attacker') && sides.includes('defender'), sides);
  check('sneak-shot casualties are removed before regular combat',
    (ui.combatState.attackers || []).every((u) => u.type !== 'cruiser' || (u.quantity || 0) === 0)
    && (ui.combatState.defenders || []).every((u) => u.type !== 'cruiser' || (u.quantity || 0) === 0),
    { attackers: ui.combatState.attackers, defenders: ui.combatState.defenders, phase: ui.combatState.phase });
}

{
  const gs = seaBoard();
  gs.units['Caspian Sea Zone'] = [
    { type: 'submarine', quantity: 1, owner: 'Germans' },
    { type: 'cruiser', quantity: 2, owner: 'Germans' },
    { type: 'submarine', quantity: 1, owner: 'Russians' },
    { type: 'cruiser', quantity: 2, owner: 'Russians' },
  ];
  const seen = [];
  gs._rollDie = (ctx) => {
    seen.push(ctx);
    return 6;
  };
  gs.resolveCombat('Caspian Sea Zone', unitDefs);
  const attackerSubCombat = seen.filter((ctx) => ctx?.unit === 'submarine' && ctx?.side === 'attacker' && ctx?.context === 'combat');
  const defenderSubCombat = seen.filter((ctx) => ctx?.unit === 'submarine' && ctx?.side === 'defender' && ctx?.context === 'combat');
  const attackerSubStrike = seen.filter((ctx) => ctx?.side === 'attacker' && ctx?.context === 'sub');
  const defenderSubStrike = seen.filter((ctx) => ctx?.side === 'defender' && ctx?.context === 'sub');
  check('a sub that sneak-shot does not fire again that round',
    attackerSubStrike.length === 1 && defenderSubStrike.length === 1
    && attackerSubCombat.length === 0 && defenderSubCombat.length === 0,
    seen);
}

{
  const gs = seaBoard();
  gs.units['Caspian Sea Zone'] = [
    { type: 'submarine', quantity: 1, owner: 'Germans' },
    { type: 'destroyer', quantity: 1, owner: 'Russians' },
  ];
  const seen = [];
  gs._rollDie = (ctx) => {
    seen.push(ctx);
    return 6;
  };
  gs.resolveCombat('Caspian Sea Zone', unitDefs);
  check('destroyer present: attacking subs fire in regular combat',
    seen.some((ctx) => ctx?.side === 'attacker' && ctx?.unit === 'submarine' && ctx?.context === 'combat')
    && !seen.some((ctx) => ctx?.context === 'sub'),
    seen);
}

{
  const rules = readFileSync(join(root, 'src/ui/rulesPanel.js'), 'utf8');
  check('rules copy has no attacking-only sneak-shot bullet',
    !rules.includes('Sneak shot is only available to attacking submarines (not defending).')
    && !rules.includes('Attacking subs sneak-shot when no enemy destroyer is present'));
}

console.log('=== B. turn ping ===');
{
  const content = buildDiscordTurnContent({
    discordUserId: '600101834727620620',
    displayName: 'Robfox007',
    faction: 'Germans',
    phase: 'Purchase',
    gameCode: 'HENV42',
    summary: '-No units lost\n-No territories lost',
    deepLink: 'https://tactical-risk20.vercel.app/?code=HENV42',
  });
  check('turn ping payload contains <@discordId> for the current player',
    content.includes('<@600101834727620620>') && content.includes('HENV42'), content);
  const bare = buildDiscordTurnContent({
    displayName: 'Zed99',
    faction: 'Germans',
    phase: 'Purchase',
    gameCode: 'HENV42',
    summary: '-No units lost\n-No territories lost',
    deepLink: 'https://tactical-risk20.vercel.app/?code=HENV42',
  });
  check('unknown Discord id still sends the ping without a mention',
    !bare.includes('<@') && bare.includes('HENV42'), bare);

  const gs = seaBoard();
  gs.localPlay = true;
  const posts = [];
  bindDiscordTurnPing(gs, {
    getGameId: () => 'LOCAL1',
    post: (_url, text) => { posts.push(text); return { ok: true }; },
    storage: { getItem() { return null; }, setItem() {} },
  });
  gs.currentPlayerIndex = 1;
  gs._notify = GameState.prototype._notify.bind(gs);
  gs._notify();
  await new Promise((resolve) => setTimeout(resolve, 20));
  check('single-player still sends no ping', posts.length === 0, posts);
}

async function onlineHandoff(players, { localSeatId, remembered, gameId }) {
  const gs = seaBoard();
  gs.localPlay = false;
  gs.isMultiplayer = true;
  gs.localSeatId = localSeatId;
  gs.players = players;
  gs.currentPlayerIndex = 0;
  gs.phase = GAME_PHASES.PLAYING;
  gs.turnPhase = TURN_PHASES.PURCHASE;
  const posts = [];
  const storage = {
    getItem(key) {
      if (key === 'tacticalRisk_discordSeat' && remembered) return JSON.stringify(remembered);
      return null;
    },
    setItem() {},
  };
  const unbind = bindDiscordTurnPing(gs, {
    getGameId: () => gameId,
    deferUntilPushConfirmed: true,
    isApplyingRemote: () => false,
    storage,
    post: (_url, text) => { posts.push(text); return { ok: true }; },
  });
  gs.currentPlayerIndex = 1;
  gs._notify = GameState.prototype._notify.bind(gs);
  gs._notify();
  const sent = unbind.confirmPushedSeat(seatKeyOf(gs));
  await new Promise((resolve) => setTimeout(resolve, 20));
  unbind();
  return { posts, sent, next: gs.players[1] };
}

{
  const byId = await onlineHandoff([
    { id: 'Germans', name: 'Bastion', isAI: false, discordUserId: '261711980526567428' },
    { id: 'Russians', name: 'Rob', isAI: false, discordUserId: '600101834727620620' },
  ], {
    localSeatId: 'Germans',
    remembered: { discordUserId: '261711980526567428', discordName: '' },
    gameId: 'HAND1',
  });
  check('online handoff mentions the next player from that seat discordUserId',
    byId.posts.length === 1
    && byId.posts[0].includes('<@600101834727620620>')
    && !byId.posts[0].includes('<@261711980526567428>')
    && byId.posts[0].includes('HAND1'),
    byId.posts[0]);

  const byDiscordName = await onlineHandoff([
    { id: 'Germans', name: 'Bastion', isAI: false, discordUserId: '261711980526567428' },
    { id: 'Russians', name: 'Rob', displayName: 'Rob', isAI: false, discordName: 'robfox007' },
  ], {
    localSeatId: 'Germans',
    remembered: { discordUserId: '261711980526567428', discordName: 'crusader_bastion' },
    gameId: 'HAND2',
  });
  check('online handoff mentions the next player from that seat discordName',
    byDiscordName.posts.length === 1
    && byDiscordName.posts[0].includes('<@600101834727620620>')
    && !byDiscordName.posts[0].includes('<@261711980526567428>'),
    byDiscordName.posts[0]);

  const byAlias = await onlineHandoff([
    { id: 'Germans', name: 'crusader_bastion', isAI: false },
    { id: 'Russians', name: 'robfox007', isAI: false },
  ], {
    localSeatId: 'Germans',
    remembered: { discordUserId: '261711980526567428', discordName: '' },
    gameId: 'HAND3',
  });
  check('online handoff mentions the next player from an alias on that seat name',
    byAlias.posts.length === 1
    && byAlias.posts[0].includes('<@600101834727620620>')
    && !byAlias.posts[0].includes('<@261711980526567428>'),
    byAlias.posts[0]);

  const unknown = await onlineHandoff([
    { id: 'Germans', name: 'Germans', isAI: false, discordUserId: '261711980526567428' },
    { id: 'Russians', name: 'Russians', isAI: false },
  ], {
    localSeatId: 'Germans',
    remembered: { discordUserId: '261711980526567428', discordName: 'crusader_bastion' },
    gameId: 'HAND4',
  });
  check('online handoff does not mention the player who ended the turn',
    unknown.posts.length === 1
    && !unknown.posts[0].includes('<@')
    && unknown.posts[0].includes('HAND4'),
    unknown.posts[0]);

  const payload = discordPingPayload({
    player: byDiscordName.next,
    gameId: 'HAND2',
    turnIndex: 1,
    seatId: 'Russians',
    phase: 'Purchase',
  });
  check('next-player payload carries the resolved discord id',
    payload.discordUserId === '600101834727620620' && payload.seatId === 'Russians',
    payload);
}

function hostStartPlayers(lobbyPlayers) {
  return lobbyPlayers.map((p) => {
    const factionId = p.factionId || p.id;
    const factionDef = setup.risk.factions.find((f) => f.id === factionId) || {};
    return {
      ...factionDef,
      id: factionId,
      name: p.displayName || p.name,
      displayName: p.displayName || p.name || '',
      color: p.color || factionDef?.color,
      isAI: !!p.isAI,
      oderId: p.oderId,
      discordUserId: p.discordUserId || '',
      discordName: p.discordName || '',
    };
  });
}

async function lobbyPing(lobbyPlayers, { enderOderId, gameId }) {
  registerBoard('classic', { territories, continents, setup });
  const host = new GameState(setup, territories, continents);
  host.isMultiplayer = true;
  host.initGame('risk', hostStartPlayers(lobbyPlayers), {
    mapId: 'classic',
    isMultiplayer: true,
    startingIPCs: 40,
  });
  const pushed = clampSyncedGameState(onlineSyncState(omitUndefinedDeep(host.toJSON())));
  const remote = new GameState(setup, territories, continents);
  remote.isMultiplayer = true;
  remote.localPlay = false;
  remote.loadFromJSON(pushed);
  const enderIndex = remote.players.findIndex((p) => p.oderId === enderOderId);
  remote.localSeatId = remote.players[enderIndex]?.id || null;
  remote.currentPlayerIndex = enderIndex;
  remote.phase = GAME_PHASES.PLAYING;
  remote.turnPhase = TURN_PHASES.PURCHASE;
  const posts = [];
  const prevFetch = globalThis.fetch;
  globalThis.fetch = async (_url, init) => {
    posts.push(JSON.parse(init.body));
    return { ok: true, json: async () => ({ ok: true, reason: 'sent' }) };
  };
  const unbind = bindDiscordTurnPing(remote, {
    getGameId: () => gameId,
    deferUntilPushConfirmed: true,
    isApplyingRemote: () => false,
    storage: { getItem() { return null; }, setItem() {} },
  });
  remote.nextTurn();
  const sent = unbind.confirmPushedSeat(seatKeyOf(remote));
  if (sent && typeof sent.then === 'function') await sent;
  await new Promise((resolve) => setTimeout(resolve, 20));
  unbind();
  const payload = posts[0] || null;
  let hook = null;
  if (payload) {
    const require = createRequire(import.meta.url);
    const prevWebhook = process.env.DISCORD_TURN_WEBHOOK_URL;
    process.env.DISCORD_TURN_WEBHOOK_URL = 'https://example.test/discord-hook';
    const handler = require(join(root, 'api/discord-turn-ping.js'));
    const hooks = [];
    globalThis.fetch = async (_url, init) => {
      hooks.push(JSON.parse(init.body));
      return { ok: true };
    };
    const res = { statusCode: 0, body: '', setHeader() {}, end(b) { this.body = b == null ? '' : String(b); } };
    await handler({ method: 'POST', body: payload }, res);
    hook = hooks[0] || null;
    if (prevWebhook == null) delete process.env.DISCORD_TURN_WEBHOOK_URL;
    else process.env.DISCORD_TURN_WEBHOOK_URL = prevWebhook;
  }
  globalThis.fetch = prevFetch;
  return { payload, hook, next: remote.currentPlayer };
}

function lobbySeat(id, displayName, factionId, remembered) {
  const seat = buildHumanLobbySeat({
    user: { id, displayName },
    remembered: remembered || null,
  });
  seat.factionId = factionId;
  return seat;
}

{
  const known = await lobbyPing([
    lobbySeat('host-1', 'Bastion', 'Germans', { discordUserId: '261711980526567428', discordName: '' }),
    lobbySeat('guest-1', 'Rob', 'Russians', { discordUserId: '', discordName: 'robfox007' }),
  ], { enderOderId: 'host-1', gameId: 'LOBBY1' });
  check('lobby seat Discord name survives start and sync, and the next-player ping mentions that seat',
    known.payload?.seatId === known.next?.id
    && known.payload?.discordUserId === '600101834727620620'
    && known.payload?.discordName === 'robfox007'
    && String(known.hook?.content || '').includes('LOBBY1')
    && String(known.hook?.content || '').includes('<@600101834727620620>')
    && !String(known.hook?.content || '').includes('<@261711980526567428>')
    && known.hook?.allowed_mentions?.users?.[0] === '600101834727620620',
    { payload: known.payload, content: known.hook?.content, allowed: known.hook?.allowed_mentions });

  const typed = await lobbyPing([
    lobbySeat('host-1', 'Bastion', 'Germans', { discordUserId: '261711980526567428', discordName: '' }),
    Object.assign(lobbySeat('guest-2', 'Rob', 'Russians', null), { discordUserId: '600101834727620620' }),
  ], { enderOderId: 'host-1', gameId: 'LOBBY2' });
  check('lobby seat Discord id survives start and sync, and the next-player ping mentions that seat',
    typed.payload?.discordUserId === '600101834727620620'
    && String(typed.hook?.content || '').includes('<@600101834727620620>')
    && typed.hook?.allowed_mentions?.users?.[0] === '600101834727620620',
    { payload: typed.payload, content: typed.hook?.content });

  const unknown = await lobbyPing([
    lobbySeat('host-1', 'Bastion', 'Germans', null),
    lobbySeat('guest-4', 'Rob', 'Russians', null),
  ], { enderOderId: 'host-1', gameId: 'LOBBY4' });
  check('lobby seat with no known Discord id still pings with the game code and no mention',
    unknown.payload?.discordUserId === ''
    && String(unknown.hook?.content || '').includes('LOBBY4')
    && !String(unknown.hook?.content || '').includes('<@')
    && Array.isArray(unknown.hook?.allowed_mentions?.parse)
    && unknown.hook.allowed_mentions.parse.length === 0
    && !unknown.hook?.allowed_mentions?.users,
    { payload: unknown.payload, content: unknown.hook?.content, allowed: unknown.hook?.allowed_mentions });
}

console.log('=== C. Classic - Beta sea split ===');
{
  const classicNames = territories.map((row) => row.name);
  check('Classic board has no Antarctica Sea Zone', !classicNames.includes(ANTARCTICA_SEA_ZONE));
  const beta = applyClassicBetaTerritories(territories);
  const byName = Object.fromEntries(beta.map((row) => [row.name, row]));
  const nz = byName['New Zealand Sea Zone'];
  const aq = byName[ANTARCTICA_SEA_ZONE];
  check('Classic - Beta has both sea zones', !!nz && !!aq && nz.isWater && aq.isWater);
  check('the two zones are adjacent to each other',
    (nz.connections || []).includes(ANTARCTICA_SEA_ZONE)
    && (aq.connections || []).includes('New Zealand Sea Zone'));
  const symmetric = beta.every((row) => (row.connections || []).every((name) => {
    const other = byName[name];
    return other && (other.connections || []).includes(row.name);
  }));
  check('Classic - Beta adjacency is symmetric', symmetric);
  check('New Zealand stays on the west half',
    (byName.NewZealand?.connections || byName['New Zealand']?.connections || []).includes('New Zealand Sea Zone')
    && !(byName['New Zealand'].connections || []).includes(ANTARCTICA_SEA_ZONE));
  check('east-half neighbours moved to Antarctica Sea Zone',
    (aq.connections || []).includes('East Pacific Sea Zone')
    && (aq.connections || []).includes('Peru Sea Zone')
    && (aq.connections || []).includes('South Argentina Sea Zone'),
    aq.connections);

  registerBoard('classic', { territories, continents, setup: { risk: { factions: [] } } });
  registerBoard('classic-beta', { territories: beta, continents, setup: { risk: { factions: [] } } });
  const gs = new GameState({ risk: { factions: [] } }, territories, continents);
  gs.loadFromJSON({
    version: 13,
    mapId: 'classic-beta',
    gameMode: 'risk',
    players: [
      { id: 'British', name: 'UK', isAI: false },
      { id: 'Japanese', name: 'Japan', isAI: false },
    ],
    currentPlayerIndex: 0,
    round: 2,
    phase: GAME_PHASES.PLAYING,
    turnPhase: TURN_PHASES.NON_COMBAT_MOVE,
    territoryState: {},
    units: {
      'New Zealand Sea Zone': [{ type: 'destroyer', quantity: 1, owner: 'British' }],
    },
    playerState: { British: { ipcs: 10 }, Japanese: { ipcs: 10 } },
  });
  check('an old Classic - Beta save loads units into New Zealand Sea Zone',
    gs.mapId === 'classic-beta'
    && !!gs.territoryByName[ANTARCTICA_SEA_ZONE]
    && (gs.units['New Zealand Sea Zone'] || []).some((u) => u.type === 'destroyer' && u.owner === 'British')
    && (gs.units[ANTARCTICA_SEA_ZONE] || []).length === 0,
    { mapId: gs.mapId, nz: gs.units['New Zealand Sea Zone'], aq: gs.units[ANTARCTICA_SEA_ZONE] });

  gs.turnPhase = TURN_PHASES.NON_COMBAT_MOVE;
  gs.units['New Zealand Sea Zone'] = [{
    id: 'dd-beta',
    type: 'destroyer',
    quantity: 1,
    owner: 'British',
    moved: false,
  }];
  gs.currentPlayerIndex = 0;
  const moved = gs.moveUnits(
    'New Zealand Sea Zone',
    ANTARCTICA_SEA_ZONE,
    [],
    unitDefs,
    { shipIds: ['dd-beta'] },
  );
  check('a ship can move from New Zealand Sea Zone into Antarctica Sea Zone',
    moved.success === true
    && (gs.units[ANTARCTICA_SEA_ZONE] || []).some((u) => u.type === 'destroyer'),
    moved);
}

console.log('=== D. land bridge info ===');
{
  const gs = new GameState({ risk: { factions: [] } }, territories, continents);
  gs.players = [
    { id: 'British', name: 'Bastion<script>', isAI: false },
    { id: 'Germans', name: 'Rob', isAI: false },
  ];
  gs.gameOptions = { ...(gs.gameOptions || {}), landBridges: true, landBridgeBlocking: true };
  gs.units = {};
  for (const t of territories) gs.units[t.name] = [];
  const info = landBridgeInfo(gs, 'Brazil', 'French West Africa');
  check('land bridge info lists the two territories it connects',
    info.connects.includes('Brazil') && info.connects.includes('French West Africa'), info);
  check('land bridge info lists blocking sea zones',
    info.seaZones.includes('South Brazil Sea Zone') && info.seaZones.includes('West Africa Sea Zone'),
    info.seaZones);

  const zone = info.seaZones[0];
  gs.units[zone] = [{ type: 'destroyer', quantity: 1, owner: 'Germans' }];
  const blocked = landBridgeInfo(gs, 'Brazil', 'French West Africa');
  check('land bridge info lists players currently blocked from using it',
    blocked.blockedPlayers.some((p) => p.id === 'British')
    && !blocked.blockedPlayers.some((p) => p.id === 'Germans'),
    blocked.blockedPlayers);

  const byName = Object.fromEntries(territories.map((row) => [row.name, row]));
  const path = landBridgePath('Brazil', 'French West Africa', byName);
  const mid = path && path.length >= 2
    ? [(path[0][0] + path[path.length - 1][0]) / 2, (path[0][1] + path[path.length - 1][1]) / 2]
    : null;
  const hit = mid && hitTestLandBridge(mid[0], mid[1], [['Brazil', 'French West Africa']], byName, { threshold: 12 });
  check('a point on the drawn bridge hits that land bridge',
    !!hit && hit.t1 === 'Brazil' && hit.t2 === 'French West Africa', hit);
}

if (failures) {
  console.error(`\n${failures} failed`);
  process.exit(1);
}
console.log('\nunified-116 checks passed');

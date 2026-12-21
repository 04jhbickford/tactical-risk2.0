// unified.72 — owned capital on any land, opening-seat ping, carried tech
// dice, resign after victory, income copy.
// Run: node tools/test-unified-72-reports.mjs

import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { stampAtLeast } from './stamp-at-least.mjs';

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const { GAME_VERSION, SCHEMA_VERSION } = await import(pathToFileURL(join(root, 'src/version.js')));
const { GameState, GAME_PHASES, TURN_PHASES } = await import(pathToFileURL(join(root, 'src/state/gameState.js')));
const {
  resolvePhoneCapitalCta,
  resolvePhoneCapitalCommitLand,
} = await import(pathToFileURL(join(root, 'src/ui/playerPanel.js')));
const {
  resolvePhoneCapitalPeekAction,
  PHONE_CAPITAL_PEEK_CONFIRM,
  PHONE_CAPITAL_PEEK_INSPECT,
  applyCapitalPlacementPeek,
} = await import(pathToFileURL(join(root, 'src/ui/territoryTooltip.js')));
const { TerritoryMap, resolveOwnedIslandCapitalHit } = await import(pathToFileURL(join(root, 'src/map/territoryMap.js')));
const {
  bindDiscordTurnPing,
  turnIndexOf,
  pingDedupeKey,
} = await import(pathToFileURL(join(root, 'src/multiplayer/discordTurnPing.js')));
const { shouldLeaveLobbyAfterResign } = await import(pathToFileURL(join(root, 'src/multiplayer/surrenderCore.js')));
const { hideVictoryOverlay } = await import(pathToFileURL(join(root, 'src/ui/victoryScreen.js')));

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
  gs._emitLedger = () => {};
}

const SEAT = 'British';
const LANDS = [
  'Germany',
  'Wake Island',
  'Solomon Islands',
  'Caroline Islands',
  'Manchuria',
  'French Indo China',
];

function capitalState(land) {
  const gs = new GameState({ risk: { factions: [] } }, [
    { name: land, isWater: false, connections: [], production: 1 },
    { name: 'Open Sea', isWater: true, connections: [land] },
  ], []);
  gs.players = [
    { id: SEAT, name: 'UK', isAI: false },
    { id: 'Germans', name: 'Germany', isAI: false },
  ];
  gs.currentPlayerIndex = 0;
  gs.phase = GAME_PHASES.CAPITAL_PLACEMENT;
  gs.playerState = {
    [SEAT]: { ipcs: 24, hasPlacedCapital: false, capitalTerritory: null },
    Germans: { ipcs: 24, hasPlacedCapital: false, capitalTerritory: null },
  };
  gs.territoryState = {
    [land]: { owner: SEAT, isCapital: false },
    'Open Sea': { owner: null },
  };
  gs.unitsToPlace = { [SEAT]: [], Germans: [] };
  quiet(gs);
  return gs;
}

console.log('=== stamp ===');
{
  const html = readFileSync(join(root, 'index.html'), 'utf8');
  check('display stamp is this release or later than .72', stampAtLeast(GAME_VERSION, 'V2.81.57-unified.72'));
  check('schema stays 12', SCHEMA_VERSION === 12);
  check('stamp is at least .72', stampAtLeast(GAME_VERSION, 'V2.81.57-unified.72'));
  const stampRe = new RegExp(GAME_VERSION.replace(/\./g, '\\.'), 'g');
  check('index.html carries the stamp in meta, css, script, lock',
    (html.match(stampRe) || []).length >= 5
    && html.includes(`name="tr-game-version" content="${GAME_VERSION}"`)
    && html.includes(`window.__TR_GAME_VERSION = '${GAME_VERSION}'`)
    && html.includes(`var LOCKED = '${GAME_VERSION}'`)
    && html.includes(`style.css?v=${GAME_VERSION}`)
    && html.includes(`src/main.js?v=${GAME_VERSION}`));
  check('toJSON schema stays 12', new GameState({ risk: { factions: [] } }, [], []).toJSON().version === 12);
}

console.log('=== A owned capital, including former inspect lands ===');
{
  check('island snap helper is exported', typeof resolveOwnedIslandCapitalHit === 'function');
  for (const land of LANDS) {
    const gs = capitalState(land);
    const cta = resolvePhoneCapitalCta({
      phase: GAME_PHASES.CAPITAL_PLACEMENT,
      landName: land,
      isOwnedLand: true,
      currentPlayerId: SEAT,
    });
    const commit = resolvePhoneCapitalCommitLand({
      dataTerritory: land,
      peekedLandName: land,
      selectedName: land,
      currentPlayerId: SEAT,
      getOwner: (name) => (name === land ? SEAT : null),
    });
    const peek = resolvePhoneCapitalPeekAction({
      phase: GAME_PHASES.CAPITAL_PLACEMENT,
      tappedIsOwnedLand: true,
      tappedIsLand: true,
      hasHit: true,
      landName: land,
      currentPlayerId: SEAT,
    });
    const placed = gs.placeCapital(land);
    check(`${land}: owned Confirm, commit, and placeCapital`,
      cta?.label === `Confirm: Capital in ${land}`
      && cta?.action === 'place-capital'
      && commit === land
      && peek === PHONE_CAPITAL_PEEK_CONFIRM
      && placed === true
      && gs.playerState[SEAT].capitalTerritory === land
      && gs.territoryState[land].isCapital === true,
      { cta, commit, peek, placed });
  }

  const enemy = resolvePhoneCapitalCta({
    phase: GAME_PHASES.CAPITAL_PLACEMENT,
    landName: 'Germany',
    isOwnedLand: false,
    currentPlayerId: SEAT,
  });
  const enemyCommit = resolvePhoneCapitalCommitLand({
    dataTerritory: 'Germany',
    peekedLandName: 'Germany',
    currentPlayerId: SEAT,
    getOwner: () => 'Germans',
  });
  const enemyPeek = applyCapitalPlacementPeek({
    phase: GAME_PHASES.CAPITAL_PLACEMENT,
    hit: { name: 'Germany', isWater: false },
    currentPlayerId: SEAT,
    getOwner: () => 'Germans',
  });
  const unowned = capitalState('Germany');
  unowned.territoryState.Germany.owner = null;
  const sea = capitalState('Germany');
  check('enemy, unowned, and sea stay refused',
    enemy === null
    && enemyCommit === null
    && enemyPeek.peek === PHONE_CAPITAL_PEEK_INSPECT
    && enemyPeek.capitalLandName === null
    && unowned.placeCapital('Germany') === false
    && sea.placeCapital('Open Sea') === false
    && resolvePhoneCapitalCta({
      phase: GAME_PHASES.CAPITAL_PLACEMENT,
      territory: { name: 'Open Sea', isWater: true },
      isOwnedLand: false,
      currentPlayerId: SEAT,
    }) === null
    && resolvePhoneCapitalCommitLand({
      dataTerritory: 'Open Sea',
      currentPlayerId: SEAT,
      getOwner: () => null,
    }) === null);

  if (typeof resolveOwnedIslandCapitalHit === 'function') {
    const island = {
      name: 'Solomon Islands',
      isWater: false,
      connections: ['Solomon Islands Sea Zone'],
      polygons: [
        [[0, 0], [10, 0], [10, 10], [0, 10]],
        [[40, 0], [50, 0], [50, 10], [40, 10]],
      ],
    };
    const caroline = {
      name: 'Caroline Islands',
      isWater: false,
      connections: ['Caroline Islands Sea Zone'],
      polygons: [
        [[0, 0], [8, 0], [8, 8], [0, 8]],
        [[30, 0], [38, 0], [38, 8], [30, 8]],
      ],
    };
    const solomonSea = {
      name: 'Solomon Islands Sea Zone',
      isWater: true,
      connections: ['Solomon Islands'],
      polygons: [[[-30, -30], [90, -30], [90, 50], [-30, 50]]],
    };
    const carolineSea = {
      name: 'Caroline Islands Sea Zone',
      isWater: true,
      connections: ['Caroline Islands'],
      polygons: [[[-30, -30], [80, -30], [80, 40], [-30, 40]]],
    };
    const solomonMap = new TerritoryMap([island, solomonSea]);
    const carolineMap = new TerritoryMap([caroline, carolineSea]);
    const solomonGap = solomonMap.hitTest(25, 5);
    const carolineGap = carolineMap.hitTest(18, 4);
    const owned = (name) => (name === 'Solomon Islands' || name === 'Caroline Islands' ? SEAT : null);
    const solomonHit = resolveOwnedIslandCapitalHit({
      hit: solomonGap,
      x: 25,
      y: 5,
      phase: GAME_PHASES.CAPITAL_PLACEMENT,
      playerId: SEAT,
      getOwner: owned,
      territories: [island, solomonSea],
    });
    const carolineHit = resolveOwnedIslandCapitalHit({
      hit: carolineGap,
      x: 18,
      y: 4,
      phase: GAME_PHASES.CAPITAL_PLACEMENT,
      playerId: SEAT,
      getOwner: owned,
      territories: [caroline, carolineSea],
    });
    const far = solomonMap.hitTest(80, 40);
    const farHit = resolveOwnedIslandCapitalHit({
      hit: far,
      x: 80,
      y: 40,
      phase: GAME_PHASES.CAPITAL_PLACEMENT,
      playerId: SEAT,
      getOwner: owned,
      territories: [island, solomonSea],
    });
    const enemyIsland = resolveOwnedIslandCapitalHit({
      hit: solomonGap,
      x: 25,
      y: 5,
      phase: GAME_PHASES.CAPITAL_PLACEMENT,
      playerId: SEAT,
      getOwner: () => 'Germans',
      territories: [island, solomonSea],
    });
    const notPlacement = resolveOwnedIslandCapitalHit({
      hit: solomonGap,
      x: 25,
      y: 5,
      phase: GAME_PHASES.PLAYING,
      playerId: SEAT,
      getOwner: owned,
      territories: [island, solomonSea],
    });
    check('Solomon and Caroline gap clicks resolve to the owned island during Place Capital',
      solomonGap?.isWater === true
      && carolineGap?.isWater === true
      && solomonHit?.name === 'Solomon Islands'
      && carolineHit?.name === 'Caroline Islands'
      && far?.isWater === true
      && farHit?.name === 'Solomon Islands Sea Zone'
      && enemyIsland?.name === 'Solomon Islands Sea Zone'
      && notPlacement?.name === 'Solomon Islands Sea Zone',
      { solomonGap: solomonGap?.name, carolineGap: carolineGap?.name, solomonHit: solomonHit?.name, carolineHit: carolineHit?.name, far: far?.name, farHit: farHit?.name });
  }
}

console.log('=== B opening capital ping ===');
{
  function memoryStore() {
    const mem = new Map();
    return {
      getItem(k) { return mem.has(k) ? mem.get(k) : null; },
      setItem(k, v) { mem.set(k, String(v)); },
    };
  }
  function openingState({ ai = false, phase = 'capital_placement', events = 0, capital = false } = {}) {
    const listeners = [];
    const player = { id: 'British', name: 'Bastion', isAI: ai, discordUserId: '261711980526567428' };
    const gs = {
      currentPlayer: player,
      players: [player, { id: 'Germans', name: 'Rob', isAI: true }],
      currentPlayerIndex: 0,
      round: 1,
      phase,
      placementRound: 0,
      turnEvents: Array.from({ length: events }, () => ({ type: 'note' })),
      playerState: {
        British: { hasPlacedCapital: capital, capitalTerritory: capital ? 'Germany' : null },
      },
      territoryState: capital ? { Germany: { owner: 'British', isCapital: true } } : {},
      getTurnEventsLastIndex() { return this.turnEvents.length; },
      getTurnEventsSince(i) { return this.turnEvents.slice(i); },
      subscribe(fn) { listeners.push(fn); return () => {}; },
    };
    return { gs, listeners };
  }
  const store = memoryStore();
  const posts = [];
  const { gs } = openingState();
  bindDiscordTurnPing(gs, {
    getGameId: () => 'HENV42',
    getOrigin: () => 'https://tactical-risk20.vercel.app/',
    isApplyingRemote: () => false,
    storage: store,
    post: (_url, content) => { posts.push(content); return { ok: true }; },
  });
  const expectedIndex = turnIndexOf({
    round: 1,
    currentPlayerIndex: 0,
    phase: 'capital_placement',
    placementRound: 0,
  });
  check('new game pings seat 0 once',
    posts.length === 1
    && posts[0].includes('<@261711980526567428>')
    && posts[0].includes('Place Capital'),
    posts);
  check('opening dedupe key uses the capital_placement turn index',
    pingDedupeKey({ gameId: 'HENV42', turnIndex: expectedIndex, seatId: 'British' }).includes(String(expectedIndex)));
  bindDiscordTurnPing(gs, {
    getGameId: () => 'HENV42',
    isApplyingRemote: () => false,
    storage: store,
    post: () => { posts.push('rebind'); return { ok: true }; },
  });
  check('rebind/reload does not post again', posts.length === 1 && !posts.includes('rebind'));

  const aiPosts = [];
  const ai = openingState({ ai: true });
  bindDiscordTurnPing(ai.gs, {
    getGameId: () => 'HENV42',
    isApplyingRemote: () => false,
    storage: memoryStore(),
    post: () => { aiPosts.push('ai'); return { ok: true }; },
  });
  check('AI first seat is not pinged', aiPosts.length === 0);

  const midPosts = [];
  const mid = openingState({ phase: 'playing', events: 4, capital: true });
  bindDiscordTurnPing(mid.gs, {
    getGameId: () => 'HENV42',
    isApplyingRemote: () => false,
    storage: memoryStore(),
    post: () => { midPosts.push('mid'); return { ok: true }; },
  });
  check('mid-game bind does not ping the current seat', midPosts.length === 0);

  const remotePosts = [];
  const remote = openingState();
  bindDiscordTurnPing(remote.gs, {
    getGameId: () => 'HENV42',
    isApplyingRemote: () => true,
    storage: memoryStore(),
    post: () => { remotePosts.push('remote'); return { ok: true }; },
  });
  check('applying a remote snapshot does not ping', remotePosts.length === 0);
}

console.log('=== C carried tech dice ===');
{
  function techState(mode) {
    const gs = new GameState({ risk: { factions: [] } }, [
      { name: 'United Kingdom', isWater: false, connections: [], production: 8 },
    ], []);
    gs.players = [{ id: 'British', name: 'UK', isAI: false }];
    gs.currentPlayerIndex = 0;
    gs.phase = GAME_PHASES.PLAYING;
    gs.turnPhase = TURN_PHASES.DEVELOP_TECH;
    gs.round = 3;
    gs.playerState = { British: { ipcs: 30, hasPlacedCapital: true, capitalTerritory: 'United Kingdom' } };
    gs.territoryState = { 'United Kingdom': { owner: 'British', isCapital: true } };
    gs.playerTechs = { British: { techTokens: 3, unlockedTechs: [] } };
    gs.gameOptions = { ...gs.gameOptions, techAcquisition: mode };
    quiet(gs);
    let rolls = 0;
    gs._rollDie = () => { rolls += 1; return 1; };
    return { gs, rolls: () => rolls };
  }
  const keep = techState('keep');
  keep.gs.nextPhase();
  check('keep + 3 carried cannot leave Develop Tech before the roll',
    keep.rolls() === 0
    && keep.gs.playerTechs.British.techTokens === 3
    && keep.gs.turnPhase === TURN_PHASES.DEVELOP_TECH,
    { rolls: keep.rolls(), tokens: keep.gs.playerTechs.British.techTokens, phase: keep.gs.turnPhase });
  keep.gs.rollTechDice('British');
  keep.gs.nextPhase();
  check('a roll already made this turn is not repeated',
    keep.rolls() === 3 && keep.gs.turnPhase === TURN_PHASES.PURCHASE);

  const bought = techState('keep');
  bought.gs.rollTechDice('British');
  const afterManual = bought.rolls();
  bought.gs.nextPhase();
  check('manual roll then End Phase does not roll again',
    afterManual === 3 && bought.rolls() === 3);

  const buy = techState('buy');
  buy.gs.nextPhase();
  check('buy mode does not auto-roll', buy.rolls() === 0 && buy.gs.playerTechs.British.techTokens === 3);

  const dice = techState('dice');
  dice.gs.nextPhase();
  check('non-keep dice mode does not auto-roll and cannot leave with unrolled dice',
    dice.rolls() === 0
    && dice.gs.playerTechs.British.techTokens === 3
    && dice.gs.turnPhase === TURN_PHASES.DEVELOP_TECH);

  const ai = techState('keep');
  ai.gs.players[0].isAI = true;
  ai.gs.nextPhase();
  check('AI leave of Develop Tech does not auto-roll leftover dice',
    ai.rolls() === 0 && ai.gs.turnPhase === TURN_PHASES.DEVELOP_TECH);
  ai.gs.rollTechDice('British');
  ai.gs.nextPhase();
  check('AI leave of Develop Tech proceeds after the carried tokens are rolled',
    ai.rolls() === 3 && ai.gs.turnPhase === TURN_PHASES.PURCHASE);
}

console.log('=== D resign after victory ===');
{
  check('leave helper is exported', typeof shouldLeaveLobbyAfterResign === 'function');
  if (typeof shouldLeaveLobbyAfterResign === 'function') {
    check('game over with humans still seated leaves to the lobby',
      shouldLeaveLobbyAfterResign({
        gameOver: true,
        winner: 'Bastion',
        humansRemain: true,
        surrenderEndedGame: false,
      }) === true);
    check('winner set leaves even if surrender did not newly end the game',
      shouldLeaveLobbyAfterResign({
        gameOver: false,
        winner: 'Bastion',
        humansRemain: true,
        surrenderEndedGame: false,
      }) === true);
    check('mid-game resign with humans remaining leaves to the menu',
      shouldLeaveLobbyAfterResign({
        gameOver: false,
        winner: null,
        humansRemain: true,
        surrenderEndedGame: false,
      }) === true);
    check('no humans left leaves',
      shouldLeaveLobbyAfterResign({
        gameOver: false,
        winner: null,
        humansRemain: false,
        surrenderEndedGame: false,
      }) === true);
  }
  check('overlay hide helper is exported', typeof hideVictoryOverlay === 'function');
  if (typeof hideVictoryOverlay === 'function') {
    const classes = new Set(['visible']);
    const el = {
      classList: {
        add: (name) => classes.add(name),
        remove: (name) => classes.delete(name),
        contains: (name) => classes.has(name),
      },
    };
    const hid = hideVictoryOverlay({
      getElementById(id) { return id === 'victoryOverlay' ? el : null; },
    });
    check('leave hides the victory overlay',
      hid === true && classes.has('hidden') && !classes.has('visible'));
  }
  const mainSrc = readFileSync(join(root, 'src/main.js'), 'utf8');
  const leave = mainSrc.slice(mainSrc.indexOf('const leaveToLobby'), mainSrc.indexOf('hud.setOnExitToLobby'));
  const resign = mainSrc.slice(mainSrc.indexOf('hud.setOnResign'), mainSrc.indexOf('bugTracker.setGameState'));
  check('leaveToLobby hides the victory overlay and resign uses the game-over decision',
    /victoryScreen\.hide\(/.test(leave)
    && /shouldLeaveLobbyAfterResign/.test(resign));
}

console.log('=== F income copy ===');
{
  const panel = readFileSync(join(root, 'src/ui/playerPanel.js'), 'utf8');
  check('collect-income hint matches start-of-turn income',
    panel.includes('Income is collected at the start of your turn')
    && !panel.includes('Income will be collected automatically'));
}

if (failures) {
  console.error(`\n${failures} failed`);
  process.exit(1);
}
console.log('\nall unified.72 checks passed');

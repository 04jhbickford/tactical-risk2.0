// V2.81.57-unified.118 — NCM air groups by movement left, Panama-style
// canal hops, turn ping losses since the last turn started.
// Run: node tools/test-unified-117-ncm-canal-ping.mjs

import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const STAMP = 'V2.81.57-unified.118';

if (typeof globalThis.localStorage === 'undefined') {
  const mem = new Map();
  globalThis.localStorage = {
    getItem(key) { return mem.has(key) ? mem.get(key) : null; },
    setItem(key, value) { mem.set(key, String(value)); },
    removeItem(key) { mem.delete(key); },
  };
}

function makeEl() {
  return {
    id: '',
    className: '',
    innerHTML: '',
    textContent: '',
    style: {},
    children: [],
    classList: {
      add() {},
      remove() {},
      contains() { return false; },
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
    getElementById() { return makeEl(); },
    querySelector() { return null; },
    querySelectorAll() { return []; },
    addEventListener() {},
  };
}
globalThis.window ??= globalThis;
globalThis.requestAnimationFrame ??= (cb) => setTimeout(cb, 0);

const { GAME_VERSION, SCHEMA_VERSION } = await import(pathToFileURL(join(root, 'src/version.js')).href);
const { GameState, GAME_PHASES, TURN_PHASES } = await import(pathToFileURL(join(root, 'src/state/gameState.js')).href);
const { PlayerPanel } = await import(pathToFileURL(join(root, 'src/ui/playerPanel.js')).href);
const { sharedMoveDestinations } = await import(pathToFileURL(join(root, 'src/state/combatMoveEligibility.js')).href);
const { getMap } = await import(pathToFileURL(join(root, 'src/map/mapRegistry.js')).href);
const { canalForStep } = await import(pathToFileURL(join(root, 'src/state/canals.js')).href);
const { bindDiscordTurnPing } = await import(pathToFileURL(join(root, 'src/multiplayer/discordTurnPing.js')).href);
const unitDefs = JSON.parse(readFileSync(join(root, 'data/units.json'), 'utf8'));
const territories = JSON.parse(readFileSync(join(root, 'data/territories.json'), 'utf8'));
const continents = JSON.parse(readFileSync(join(root, 'data/continents.json'), 'utf8'));

let failures = 0;
const check = (label, cond, extra) => {
  if (!cond) {
    failures += 1;
    console.error('FAIL:', label, extra === undefined ? '' : extra);
  } else console.log('ok  :', label);
};

function quiet(gs) {
  gs.autoSave = () => {};
  gs._notify = () => {};
}

function classicGame() {
  const gs = new GameState({ risk: { factions: [] } }, territories, continents);
  gs.players = [
    { id: 'usa', name: 'Green', isAI: false },
    { id: 'ger', name: 'Germany', isAI: false },
  ];
  gs.currentPlayerIndex = 0;
  gs.phase = GAME_PHASES.PLAYING;
  gs.turnPhase = TURN_PHASES.COMBAT_MOVE;
  gs.playerState = { usa: { ipcs: 20 }, ger: { ipcs: 20 } };
  gs.territoryState = {};
  for (const t of territories) {
    gs.territoryState[t.name] = { owner: t.isWater ? null : 'usa' };
  }
  quiet(gs);
  gs._initFriendlyTerritoriesAtTurnStart();
  return gs;
}

console.log('=== stamp ===');
{
  const html = readFileSync(join(root, 'index.html'), 'utf8');
  check('display stamp is V2.81.57-unified.118', GAME_VERSION === STAMP);
  check('schema stays 13', SCHEMA_VERSION === 13);
  check('index.html pins .117', [
    `name="tr-game-version" content="${STAMP}"`,
    `window.__TR_GAME_VERSION = '${STAMP}'`,
    `var LOCKED = '${STAMP}'`,
    `style.css?v=${STAMP}`,
    `src/main.js?v=${STAMP}`,
  ].every((pin) => html.includes(pin)));
}

console.log('=== A NCM grouping by movement left ===');
{
  const gs = classicGame();
  gs.territoryState.Germany = { owner: 'ger' };
  gs.territoryState['West Europe'] = { owner: 'ger' };
  gs._initFriendlyTerritoriesAtTurnStart();
  gs.units = {
    'United Kingdom': [
      { type: 'fighter', owner: 'usa', quantity: 2 },
      { type: 'bomber', owner: 'usa', quantity: 2 },
    ],
    'West Europe': [{ type: 'fighter', owner: 'usa', quantity: 4 }],
    Germany: [{ type: 'infantry', owner: 'ger', quantity: 1 }],
  };
  const first = gs.moveUnits('United Kingdom', 'Germany', [
    { type: 'fighter', quantity: 2 },
    { type: 'bomber', quantity: 2 },
  ], unitDefs);
  const second = gs.moveUnits('West Europe', 'Germany', [
    { type: 'fighter', quantity: 4 },
  ], unitDefs);
  check('both combat flights arrive', first.success && second.success, { first, second });
  gs.turnPhase = TURN_PHASES.NON_COMBAT_MOVE;
  gs._releaseAirForNonCombatLanding(unitDefs);
  const panel = new PlayerPanel();
  panel.gameState = gs;
  panel.unitDefs = unitDefs;
  panel.territories = gs.territoryByName;
  const movable = panel._getMovableUnits(gs.territoryByName.Germany, gs.currentPlayer);
  const fighters = movable.filter((unit) => unit.type === 'fighter');
  const bombers = movable.filter((unit) => unit.type === 'bomber');
  check('two fighter groups stay split by movement left',
    fighters.length === 2
      && fighters.some((unit) => unit.quantity === 2 && unit.remaining === 2)
      && fighters.some((unit) => unit.quantity === 4 && unit.remaining === 3),
    fighters);
  check('bombers are their own group',
    bombers.length === 1 && bombers[0].quantity === 2 && bombers[0].remaining === 4,
    bombers);
  const shortReach = sharedMoveDestinations(gs, 'Germany', { 'fighter@2': 2 }, unitDefs);
  const longReach = sharedMoveDestinations(gs, 'Germany', { 'fighter@3': 4 }, unitDefs);
  check('the shorter fighter group has fewer landing spots than the longer one',
    shortReach.length > 0 && longReach.length > shortReach.length,
    { short: shortReach.length, long: longReach.length });
  const landed = gs.moveUnits('Germany', 'United Kingdom', [
    { type: 'fighter', quantity: 2, remaining: 2 },
  ], unitDefs);
  const left = (gs.units.Germany || []).filter((unit) => unit.type === 'fighter');
  check('landing the 2-left fighters leaves the 3-left stack in Germany',
    landed.success === true
      && left.length === 1
      && left[0].quantity === 4
      && (Number(left[0].movementUsed) || 0) === 1,
    { landed, left });
}

console.log('=== B Panama-style canal ===');
{
  const classic = getMap('classic');
  const panama = (classic?.canals || []).find((canal) => canal.id === 'panama');
  check('classic map data names the Panama canal',
    panama?.style === 'panama'
      && panama.lands?.includes('Panama')
      && panama.seas?.includes('West Panama Sea Zone')
      && panama.seas?.includes('Carribean Sea Zone'),
    panama);
  check('Mexico is not a canal hop',
    canalForStep(classic.canals, 'West Panama Sea Zone', 'Mexico Sea Zone') == null);
  check('Caribbean spelling still names the canal hop',
    canalForStep(classic.canals, 'West Panama Sea Zone', 'Caribbean Sea Zone')?.id === 'panama');

  const gs = classicGame();
  gs.territoryState.Panama = { owner: 'ger' };
  gs.units = {
    'West Panama Sea Zone': [
      { type: 'destroyer', id: 'dd1', owner: 'usa', quantity: 1 },
    ],
    'Carribean Sea Zone': [
      { type: 'cruiser', id: 'ca1', owner: 'usa', quantity: 1 },
    ],
    Panama: [{ type: 'infantry', owner: 'ger', quantity: 4 }],
  };
  gs.turnPhase = TURN_PHASES.NON_COMBAT_MOVE;
  check('enemy Panama closes only the canal hop',
    gs.canalTransitAllowed('West Panama Sea Zone', 'Carribean Sea Zone', 'usa') === false
      && gs.canalTransitAllowed('West Panama Sea Zone', 'Mexico Sea Zone', 'usa') === true
      && gs.canalTransitAllowed('West Panama Sea Zone', 'Peru Sea Zone', 'usa') === true);
  const westReach = gs.getReachableTerritoriesForSea('West Panama Sea Zone', 2, 'usa', false);
  check('West Panama ships still reach Mexico and Peru',
    westReach.has('Mexico Sea Zone') && westReach.has('Peru Sea Zone')
      && !westReach.has('Carribean Sea Zone'),
    [...westReach.keys()]);
  const mex = gs.moveUnits('West Panama Sea Zone', 'Mexico Sea Zone', [], unitDefs, { shipIds: ['dd1'] });
  check('a destroyer leaves West Panama for Mexico while Panama is enemy-held',
    mex.success === true
      && (gs.units['Mexico Sea Zone'] || []).some((unit) => unit.id === 'dd1'),
    mex);

  const east = classicGame();
  east.territoryState.Panama = { owner: 'ger' };
  east.units = {
    'Carribean Sea Zone': [{ type: 'cruiser', id: 'ca1', owner: 'usa', quantity: 1 }],
    Panama: [{ type: 'infantry', owner: 'ger', quantity: 4 }],
  };
  east.turnPhase = TURN_PHASES.NON_COMBAT_MOVE;
  const eastReach = east.getReachableTerritoriesForSea('Carribean Sea Zone', 2, 'usa', false);
  const eastOthers = (east.getConnections('Carribean Sea Zone') || [])
    .filter((name) => east.territoryByName[name]?.isWater && name !== 'West Panama Sea Zone');
  check('Caribbean ships still reach their other neighbouring sea zones',
    eastOthers.length > 0 && eastOthers.every((name) => eastReach.has(name))
      && !eastReach.has('West Panama Sea Zone'),
    { eastOthers, reach: [...eastReach.keys()] });
  const gulf = east.moveUnits('Carribean Sea Zone', 'Gulf of Mexico Sea Zone', [], unitDefs, { shipIds: ['ca1'] });
  check('a cruiser leaves the Caribbean for the Gulf while Panama is enemy-held',
    gulf.success === true
      && (east.units['Gulf of Mexico Sea Zone'] || []).some((unit) => unit.id === 'ca1'),
    gulf);

  const open = classicGame();
  open.territoryState.Panama = { owner: 'usa' };
  open.units = {
    'West Panama Sea Zone': [{ type: 'destroyer', id: 'dd2', owner: 'usa', quantity: 1 }],
  };
  open.turnPhase = TURN_PHASES.NON_COMBAT_MOVE;
  const through = open.moveUnits('West Panama Sea Zone', 'Carribean Sea Zone', [], unitDefs, { shipIds: ['dd2'] });
  check('friendly Panama opens the canal hop',
    through.success === true
      && (open.units['Carribean Sea Zone'] || []).some((unit) => unit.id === 'dd2'),
    through);

  const ally = classicGame();
  ally.players.push({ id: 'uk', name: 'UK', isAI: false });
  ally.teamsEnabled = true;
  ally.playerState.uk = { ipcs: 10 };
  ally.areAllies = (a, b) => (a === 'usa' && b === 'uk') || (a === 'uk' && b === 'usa');
  ally.territoryState.Panama = { owner: 'uk' };
  check('an ally holding Panama still opens the canal',
    ally.canalTransitAllowed('West Panama Sea Zone', 'Carribean Sea Zone', 'usa') === true);
}

console.log('=== C ping lists every opponent since last turn start ===');
{
  const players = [
    { id: 'A', name: 'Ann', isAI: false, discordUserId: '111111111111111111' },
    { id: 'B', name: 'Bob', isAI: false },
    { id: 'C', name: 'Cid', isAI: false },
  ];
  const listeners = [];
  const gs = {
    players,
    currentPlayer: players[0],
    currentPlayerIndex: 0,
    round: 1,
    phase: 'playing',
    turnPhase: 'purchase',
    turnEvents: [],
    turnPingWindowStart: {},
    localPlay: false,
    getTurnPhaseName() { return 'Purchase'; },
    getTurnEventsSince(i) { return this.turnEvents.slice(i); },
    getTurnEventsLastIndex() { return this.turnEvents.length; },
    subscribe(fn) { listeners.push(fn); return () => {}; },
  };
  const posts = [];
  const bind = () => bindDiscordTurnPing(gs, {
    getGameId: () => 'HENV42',
    getOrigin: () => 'https://tactical-risk20.vercel.app/',
    isApplyingRemote: () => false,
    storage: { getItem() { return null; }, setItem() {} },
    post: (_url, content) => {
      posts.push(content);
      return { ok: true };
    },
  });
  let unbind = bind();
  const go = (index, round = gs.round) => {
    gs.currentPlayer = players[index];
    gs.currentPlayerIndex = index;
    gs.round = round;
    listeners[listeners.length - 1]();
  };
  gs.turnEvents.push({
    type: 'combat',
    territory: 'HomeA',
    playerId: 'A',
    attackerId: 'A',
    defenderId: 'B',
    attackerLosses: {},
    defenderLosses: {},
  });
  go(1);
  gs.turnEvents.push({
    type: 'territory_captured',
    territory: 'Poland',
    fromPlayer: 'A',
    toPlayer: 'B',
    playerId: 'B',
  });
  gs.turnEvents.push({
    type: 'combat',
    territory: 'Poland',
    playerId: 'B',
    attackerId: 'B',
    defenderId: 'A',
    attackerLosses: {},
    defenderLosses: { infantry: 2 },
  });
  go(2);
  gs.turnEvents.push({
    type: 'territory_captured',
    territory: 'France',
    fromPlayer: 'A',
    toPlayer: 'C',
    playerId: 'C',
  });
  gs.turnEvents.push({
    type: 'combat',
    territory: 'France',
    playerId: 'C',
    attackerId: 'C',
    defenderId: 'A',
    attackerLosses: {},
    defenderLosses: { tank: 1 },
  });
  go(0, 2);
  const ping = posts[posts.length - 1] || '';
  check('the ping lists losses from both later opponents',
    ping.includes('-2x Infantry lost Poland')
      && ping.includes('-1x Tank lost France')
      && ping.includes('Poland')
      && ping.includes('France'),
    ping);

  // Rebuild the same stretch, then rebind on C's turn (as after a reload)
  // before A's next turn starts. The saved window must still reach back
  // to the start of A's previous turn.
  const gs2 = {
    players,
    currentPlayer: players[0],
    currentPlayerIndex: 0,
    round: 1,
    phase: 'playing',
    turnPhase: 'purchase',
    turnEvents: [],
    turnPingWindowStart: {},
    localPlay: false,
    getTurnPhaseName() { return 'Purchase'; },
    getTurnEventsSince(i) { return this.turnEvents.slice(i); },
    getTurnEventsLastIndex() { return this.turnEvents.length; },
    subscribe(fn) { listeners.push(fn); return () => {}; },
  };
  listeners.length = 0;
  posts.length = 0;
  const bind2 = () => bindDiscordTurnPing(gs2, {
    getGameId: () => 'HENV42',
    getOrigin: () => 'https://tactical-risk20.vercel.app/',
    isApplyingRemote: () => false,
    storage: { getItem() { return null; }, setItem() {} },
    post: (_url, content) => {
      posts.push(content);
      return { ok: true };
    },
  });
  let unbind2 = bind2();
  const go2 = (index, round = gs2.round) => {
    gs2.currentPlayer = players[index];
    gs2.currentPlayerIndex = index;
    gs2.round = round;
    listeners[listeners.length - 1]();
  };
  go2(1);
  gs2.turnEvents.push({
    type: 'combat',
    territory: 'Poland',
    playerId: 'B',
    attackerId: 'B',
    defenderId: 'A',
    defenderLosses: { infantry: 2 },
  });
  go2(2);
  gs2.turnEvents.push({
    type: 'combat',
    territory: 'France',
    playerId: 'C',
    attackerId: 'C',
    defenderId: 'A',
    defenderLosses: { tank: 1 },
  });
  unbind2();
  listeners.length = 0;
  posts.length = 0;
  unbind2 = bind2();
  go2(0, 2);
  const rebound = posts[posts.length - 1] || '';
  check('a rebind still lists both opponents from the saved turn-start window',
    rebound.includes('-2x Infantry lost Poland')
      && rebound.includes('-1x Tank lost France'),
    rebound);
}

console.log('=== FIX-1 undo, plot, drag, save ===');
{
  const { createPlotSession, applyPlotStep } = await import(pathToFileURL(join(root, 'src/ui/plotCourse.js')).href);
  const { selectionIncludesHitUnit } = await import(pathToFileURL(join(root, 'src/ui/mapPointer.js')).href);
  const { classifyDragSelection, dragMovementRoute } = await import(pathToFileURL(join(root, 'src/map/dragPath.js')).href);
  const fighterQty = (gs, name) => (gs.units[name] || [])
    .filter((unit) => unit.type === 'fighter' && unit.owner === 'ger')
    .reduce((sum, unit) => sum + (Number(unit.quantity) || 0), 0);
  function flightBoard() {
    const gs = classicGame();
    gs.players = [
      { id: 'ger', name: 'Germans', isAI: false },
      { id: 'rus', name: 'Russians', isAI: false },
    ];
    gs.currentPlayerIndex = 0;
    gs.playerState = { ger: { ipcs: 20 }, rus: { ipcs: 20 } };
    for (const t of territories) gs.territoryState[t.name] = { owner: t.isWater ? null : 'ger' };
    gs.territoryState.Russia = { owner: 'rus' };
    gs.units = {
      Germany: [{ type: 'fighter', owner: 'ger', quantity: 2 }],
      'Karelia S.S.R.': [{ type: 'fighter', owner: 'ger', quantity: 4 }],
      Russia: [{ type: 'infantry', owner: 'rus', quantity: 1 }],
    };
    gs._initFriendlyTerritoriesAtTurnStart();
    return gs;
  }
  {
    const gs = flightBoard();
    gs.moveUnits('Germany', 'Russia', [{ type: 'fighter', quantity: 2 }], unitDefs);
    gs.moveUnits('Karelia S.S.R.', 'Russia', [{ type: 'fighter', quantity: 4 }], unitDefs);
    gs.undoLastMove();
    check('undo returns all 4 Karelia fighters and leaves the Germany pair in Russia',
      fighterQty(gs, 'Karelia S.S.R.') === 4 && fighterQty(gs, 'Germany') === 0 && fighterQty(gs, 'Russia') === 2,
      { karelia: fighterQty(gs, 'Karelia S.S.R.'), russia: gs.units.Russia });
  }
  {
    const gs = flightBoard();
    gs.moveUnits('Karelia S.S.R.', 'Russia', [{ type: 'fighter', quantity: 4 }], unitDefs);
    gs.moveUnits('Germany', 'Russia', [{ type: 'fighter', quantity: 2 }], unitDefs);
    gs.undoLastMove();
    const russiaLeft = (gs.units.Russia || []).filter((unit) => unit.type === 'fighter' && unit.owner === 'ger');
    check('undo in the other order returns the Germany pair and leaves the Karelia stack',
      fighterQty(gs, 'Germany') === 2
        && fighterQty(gs, 'Karelia S.S.R.') === 0
        && russiaLeft.length === 1
        && russiaLeft[0].quantity === 4
        && Number(russiaLeft[0].flightDistance) === 1,
      { germany: fighterQty(gs, 'Germany'), russia: russiaLeft });
  }
  {
    const gs = flightBoard();
    gs.moveUnits('Germany', 'Russia', [{ type: 'fighter', quantity: 2 }], unitDefs);
    gs.moveUnits('Karelia S.S.R.', 'Russia', [{ type: 'fighter', quantity: 4 }], unitDefs);
    const saved = gs.toJSON();
    const loaded = classicGame();
    loaded.loadFromJSON(saved);
    quiet(loaded);
    loaded.undoLastMove();
    check('undo after save/reload still returns the Karelia stack',
      fighterQty(loaded, 'Karelia S.S.R.') === 4 && fighterQty(loaded, 'Russia') === 2,
      { karelia: fighterQty(loaded, 'Karelia S.S.R.'), russia: loaded.units.Russia });
    check('save keeps flightDistance on the remaining combat stack',
      (saved.units.Russia || []).some((unit) => unit.type === 'fighter' && Number(unit.flightDistance) > 0),
      saved.units.Russia);
  }

  function ncmSplit() {
    const gs = classicGame();
    gs.players = [{ id: 'ger', name: 'Germans', isAI: false }];
    gs.playerState = { ger: { ipcs: 20 } };
    gs.turnPhase = TURN_PHASES.NON_COMBAT_MOVE;
    for (const t of territories) gs.territoryState[t.name] = { owner: t.isWater ? null : 'ger' };
    gs.units = {
      Russia: [
        { type: 'bomber', owner: 'ger', quantity: 2, movementUsed: 3 },
        { type: 'fighter', owner: 'ger', quantity: 2, movementUsed: 3 },
        { type: 'fighter', owner: 'ger', quantity: 4, movementUsed: 1 },
      ],
    };
    gs._initFriendlyTerritoriesAtTurnStart();
    return gs;
  }
  {
    const gs = ncmSplit();
    const session = createPlotSession({
      from: 'Russia', selection: { 'fighter@1': 2 }, unitDefs, gameState: gs,
    });
    check('plot baseline for the 1-left fighters is their own spend',
      session.baseline['fighter@1'] === 3, session.baseline);
    const step = await applyPlotStep(gs, session, 'Karelia S.S.R.', unitDefs);
    const left = (gs.units.Russia || []).filter((unit) => unit.type === 'fighter');
    const arrived = (gs.units['Karelia S.S.R.'] || []).filter((unit) => unit.type === 'fighter');
    check('plot moves only the 1-left fighters',
      step.success === true
        && left.length === 1 && left[0].quantity === 4 && (Number(left[0].movementUsed) || 0) === 1
        && arrived.length === 1 && arrived[0].quantity === 2,
      { step, left, arrived });
    gs.undoLastMove();
    const back = (gs.units.Russia || []).filter((unit) => unit.type === 'fighter');
    check('undo of the plot step restores the 1-left group',
      back.some((unit) => unit.quantity === 2 && (Number(unit.movementUsed) || 0) === 3)
        && back.some((unit) => unit.quantity === 4 && (Number(unit.movementUsed) || 0) === 1),
      back);
  }
  {
    const gs = ncmSplit();
    const session = createPlotSession({
      from: 'Russia', selection: { 'fighter@3': 4 }, unitDefs, gameState: gs,
    });
    const step = await applyPlotStep(gs, session, 'Karelia S.S.R.', unitDefs);
    const left = (gs.units.Russia || []).filter((unit) => unit.type === 'fighter');
    check('plot of the 3-left fighters leaves the 1-left pair in Russia',
      step.success === true && left.length === 1 && left[0].quantity === 2 && (Number(left[0].movementUsed) || 0) === 3,
      { step, left });
  }
  {
    const gs = ncmSplit();
    const session = createPlotSession({
      from: 'Russia',
      selection: { 'fighter@1': 2, 'fighter@3': 4 },
      unitDefs,
      gameState: gs,
    });
    const step = await applyPlotStep(gs, session, 'Karelia S.S.R.', unitDefs);
    const arrived = (gs.units['Karelia S.S.R.'] || []).filter((unit) => unit.type === 'fighter');
    check('plot of both fighter groups keeps the two spends separate',
      step.success === true
        && arrived.some((unit) => unit.quantity === 2 && (Number(unit.movementUsed) || 0) === 4)
        && arrived.some((unit) => unit.quantity === 4 && (Number(unit.movementUsed) || 0) === 2),
      { step, arrived });
  }
  {
    const gs = ncmSplit();
    const sel = { 'fighter@1': 2 };
    check('a split fighter selection starts a drag',
      selectionIncludesHitUnit(sel, { unitType: 'fighter' }) === true);
    const grouped = classifyDragSelection(sel, unitDefs);
    check('drag classifies the split key as fighters with 1 left',
      grouped.air.length === 1 && grouped.air[0].quantity === 2 && grouped.air[0].remaining === 1,
      grouped.air);
    const route = dragMovementRoute(gs, {
      from: 'Russia', to: 'Karelia S.S.R.', playerId: 'ger', isCombatMove: false, selection: sel, unitDefs,
    });
    check('drag path for the 1-left group reaches Karelia',
      route?.names?.[0] === 'Russia' && route?.names?.includes('Karelia S.S.R.'),
      route);
  }
  {
    const gs = classicGame();
    gs.turnPingWindowStart = { usa: 4, ger: 1 };
    const saved = gs.toJSON();
    check('turn ping windows serialize',
      saved.turnPingWindowStart?.usa === 4 && saved.turnPingWindowStart?.ger === 1,
      saved.turnPingWindowStart);
    const loaded = classicGame();
    loaded.loadFromJSON(saved);
    check('turn ping windows reload',
      loaded.turnPingWindowStart?.usa === 4 && loaded.turnPingWindowStart?.ger === 1,
      loaded.turnPingWindowStart);
  }
}

if (failures) {
  console.error(`\n${failures} failed`);
  process.exit(1);
}
console.log('\nall unified.117 ncm/canal/ping checks passed');

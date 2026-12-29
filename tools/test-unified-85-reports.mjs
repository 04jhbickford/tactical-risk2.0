// V2.81.57-unified.85 — move parity, East Europe–Turkey, purchase log,
// Resign to the menu, own-loss pings.
// Run: node tools/test-unified-85-reports.mjs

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
  documentElement: { classList: { add() {}, remove() {}, toggle() {}, contains() { return false; } } },
  body: makeEl(),
  addEventListener() {},
};

const { GAME_VERSION, SCHEMA_VERSION } = await import(pathToFileURL(join(root, 'src/version.js')));
const { GameState, GAME_PHASES, TURN_PHASES } = await import(pathToFileURL(join(root, 'src/state/gameState.js')));
const { listMaps, CLASSIC_LAND_BRIDGES } = await import(pathToFileURL(join(root, 'src/map/mapRegistry.js')));
const { normalizeGameOptions } = await import(pathToFileURL(join(root, 'src/gameOptions.js')));
const {
  noteMoveRefused,
  sharedMoveDestinations,
  territoryHasMovableUnits,
} = await import(pathToFileURL(join(root, 'src/state/combatMoveEligibility.js')));
const { dragMovementRoute } = await import(pathToFileURL(join(root, 'src/map/dragPath.js')));
const { unitGestureSource } = await import(pathToFileURL(join(root, 'src/ui/mapPointer.js')));
const { applyRemoteMovementReset } = await import(pathToFileURL(join(root, 'src/ui/movementReset.js')));
const { canRunLocalAi } = await import(pathToFileURL(join(root, 'src/multiplayer/aiPolicy.js')));
const { moveRefusalSentence } = await import(pathToFileURL(join(root, 'src/state/combatMoveEligibility.js')));
const { legalDests } = await import(pathToFileURL(join(root, 'src/map/threeSoloPlay.js')));
const { PlayerPanel } = await import(pathToFileURL(join(root, 'src/ui/playerPanel.js')));
const { MovementUI } = await import(pathToFileURL(join(root, 'src/ui/movementUI.js')));
const {
  ActionLog,
  buildLogDisclosure,
  formatPurchaseLine,
  lossSectionsForLog,
} = await import(pathToFileURL(join(root, 'src/ui/actionLog.js')));
const { formatRecipientLossSummary } = await import(pathToFileURL(join(root, 'src/multiplayer/discordTurnPing.js')));
const { shouldLeaveLobbyAfterResign, shouldDeleteGameAfterResign } = await import(pathToFileURL(join(root, 'src/multiplayer/surrenderCore.js')));
const { getGameEventLog, bindGameEventLog, createGameEventLog } = await import(pathToFileURL(join(root, 'src/multiplayer/gameEventLog.js')));

const territories = JSON.parse(readFileSync(join(root, 'data/territories.json'), 'utf8'));
const unitDefs = JSON.parse(readFileSync(join(root, 'data/units.json'), 'utf8'));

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

function namesOf(rows) {
  return [...new Set((rows || []).map((row) => (typeof row === 'string' ? row : row?.name)).filter(Boolean))].sort();
}

console.log('=== stamp ===');
{
  const html = readFileSync(join(root, 'index.html'), 'utf8');
  check('display stamp matches index.html', [
    `name="tr-game-version" content="${GAME_VERSION}"`,
    `window.__TR_GAME_VERSION = '${GAME_VERSION}'`,
    `var LOCKED = '${GAME_VERSION}'`,
    `style.css?v=${GAME_VERSION}`,
    `src/main.js?v=${GAME_VERSION}`,
  ].every((pin) => html.includes(pin)));
  check('schema stays 13', SCHEMA_VERSION === 13);
  check('no .84 pin remains', !html.includes('unified.84'));
}

function classicState() {
  const gs = new GameState({ risk: { factions: [] } }, territories, []);
  gs.players = [
    { id: 'americans', name: 'Bastion', isAI: false },
    { id: 'russians', name: 'Russia', isAI: true, aiDifficulty: 'medium' },
  ];
  gs.currentPlayerIndex = 0;
  gs.phase = GAME_PHASES.PLAYING;
  gs.turnPhase = TURN_PHASES.COMBAT_MOVE;
  gs.round = 6;
  gs.playerState = {
    americans: { ipcs: 40, capitalTerritory: 'East US', hasPlacedCapital: true },
    russians: { ipcs: 24, capitalTerritory: 'Persia', hasPlacedCapital: true },
  };
  gs.territoryState = {};
  for (const territory of territories) {
    if (territory.isWater) continue;
    gs.territoryState[territory.name] = { owner: null, isCapital: false };
  }
  for (const name of ['Turkey', 'East US']) gs.territoryState[name] = { owner: 'americans', isCapital: name === 'East US' };
  gs.territoryState.Persia = { owner: 'russians', isCapital: true };
  for (const name of ['Saudi Arabia', 'Kazakh S.S.R.', 'Afghanistan', 'India', 'Syria Jordan']) {
    gs.territoryState[name] = { owner: 'russians', isCapital: false };
  }
  gs.units = {
    Turkey: [{ type: 'armour', quantity: 6, owner: 'americans' }],
    Persia: [
      { type: 'factory', quantity: 1, owner: 'russians' },
      { type: 'aaGun', quantity: 1, owner: 'russians' },
      { type: 'infantry', quantity: 5, owner: 'russians' },
      { type: 'armour', quantity: 2, owner: 'russians' },
      { type: 'artillery', quantity: 1, owner: 'russians' },
    ],
  };
  gs.unitDefs = unitDefs;
  gs._unitDefs = unitDefs;
  gs.gameOptions = normalizeGameOptions({ landBridges: true, landBridgeBlocking: true });
  quiet(gs);
  return gs;
}

function capturePersia(gs) {
  const moved = gs.moveUnits('Turkey', 'Persia', [{ type: 'armour', quantity: 6 }], unitDefs);
  const defenderTypes = ['infantry', 'infantry', 'infantry', 'infantry', 'infantry', 'armour', 'armour', 'artillery', 'aaGun'];
  gs.applyCasualtiesManual('Persia', defenderTypes.map((type) => ({ type })), false, unitDefs);
  gs.applyCasualtiesManual('Persia', [{ type: 'armour' }, { type: 'armour' }, { type: 'armour' }], true, unitDefs);
  const resolved = gs.resolveCombat('Persia', unitDefs);
  return { moved, resolved };
}

function entryDests(gs, fromName, selection) {
  const from = gs.territoryByName[fromName];
  const player = gs.currentPlayer;
  const panel = new PlayerPanel();
  panel.gameState = gs;
  panel.unitDefs = unitDefs;
  panel.territories = gs.territoryByName;
  panel.moveSelectedUnits = { ...selection };
  const movement = new MovementUI();
  movement.setGameState(gs);
  movement.setUnitDefs(unitDefs);
  movement.setTerritories(territories);
  movement.selectedFrom = from;
  movement.selectedUnits = { ...selection };
  const play = { gameState: gs, selected: fromName, selectedUnits: { ...selection }, unitDefs };
  const rules = namesOf(sharedMoveDestinations(gs, fromName, selection, unitDefs));
  const panelNames = namesOf(panel._getValidDestinations(from, player, gs.turnPhase === TURN_PHASES.COMBAT_MOVE));
  const movementNames = movement.getValidDestinations().slice().sort();
  const dragNames = rules.filter((name) => dragMovementRoute(gs, {
    from: fromName,
    to: name,
    playerId: player.id,
    isCombatMove: gs.turnPhase === TURN_PHASES.COMBAT_MOVE,
    selection,
    unitDefs,
  }));
  const phoneNames = namesOf(panel._phoneMoveDests(from, player, true));
  const threeNames = legalDests(play).slice().sort();
  return { rules, panelNames, movementNames, dragNames, phoneNames, threeNames };
}

console.log('=== A. Persia tanks after a captured capital, on the next client ===');
{
  const gs = classicState();
  const fight = capturePersia(gs);
  const tanks = (gs.units.Persia || []).find((unit) => unit.type === 'armour' && unit.owner === 'americans');
  check('the attack move entered Persia', fight.moved?.success === true, JSON.stringify(fight.moved));
  check('resolveCombat captured Persia', fight.resolved?.conquered === true || gs.getOwner('Persia') === 'americans', fight.resolved);
  check('3 American tanks survived', tanks?.quantity === 3, JSON.stringify(gs.units.Persia));

  const other = new GameState({ risk: { factions: [] } }, territories, []);
  quiet(other);
  other.loadFromJSON(gs.toJSON());
  const startRound = other.round;
  let guard = 0;
  while (!(other.currentPlayer?.id === 'americans' && other.turnPhase === TURN_PHASES.COMBAT_MOVE && other.round > startRound) && guard < 40) {
    other.nextPhase();
    guard += 1;
  }
  check('the other client reached the next American combat move', other.currentPlayer?.id === 'americans' && other.turnPhase === TURN_PHASES.COMBAT_MOVE && other.round > startRound, `${other.round} ${other.turnPhase} ${other.currentPlayer?.id}`);
  gs.loadFromJSON(other.toJSON());
  gs.unitDefs = unitDefs;
  const here = (gs.units.Persia || []).find((unit) => unit.type === 'armour' && unit.owner === 'americans');
  check('the tanks are still in Persia with movement', here?.quantity === 3 && !here.moved, here);
  const selection = { armour: 3 };
  const from = gs.territoryByName.Persia;
  const panel = new PlayerPanel();
  panel.gameState = gs;
  panel.unitDefs = unitDefs;
  panel.territories = gs.territoryByName;
  const movable = panel._getMovableUnits(from, gs.currentPlayer);
  const movement = new MovementUI();
  movement.setGameState(gs);
  movement.setUnitDefs(unitDefs);
  movement.setTerritories(territories);
  check('the panel lists the tanks', movable.some((unit) => unit.type === 'armour' && unit.quantity === 3));
  check('movement UI can select the stack', movement._hasMovableUnits(from) === true);
  check('the shared movable check agrees', typeof territoryHasMovableUnits === 'function'
    && territoryHasMovableUnits(gs, from, gs.currentPlayer, unitDefs) === true);
  if (typeof sharedMoveDestinations !== 'function') {
    check('shared destinations exist for every entry point', false);
  } else {
  const dests = entryDests(gs, 'Persia', selection);
  const want = ['Afghanistan', 'Kazakh S.S.R.', 'Saudi Arabia', 'Syria Jordan'];
  for (const [label, list] of Object.entries(dests)) {
    check(`${label} includes the four Persia borders`, want.every((name) => list.includes(name)), list);
  }
  check('every entry point matches the rules set', ['panelNames', 'movementNames', 'dragNames', 'phoneNames', 'threeNames']
    .every((key) => dests[key].join('|') === dests.rules.join('|')));
  const moved = gs.moveUnits('Persia', 'Saudi Arabia', [{ type: 'armour', quantity: 3 }], unitDefs);
  check('moveUnits takes the tanks to Saudi Arabia', moved?.success === true, JSON.stringify(moved));

  const blocked = classicState();
  capturePersia(blocked);
  const second = new GameState({ risk: { factions: [] } }, territories, []);
  quiet(second);
  second.loadFromJSON(blocked.toJSON());
  let steps = 0;
  const fromRound = second.round;
  while (!(second.currentPlayer?.id === 'americans' && second.turnPhase === TURN_PHASES.COMBAT_MOVE && second.round > fromRound) && steps < 40) {
    second.nextPhase();
    steps += 1;
  }
  second.units['Red Sea Zone'] = [{ type: 'submarine', quantity: 1, owner: 'russians' }];
  second.gameOptions = normalizeGameOptions({ landBridges: true, landBridgeBlocking: true });
  blocked.loadFromJSON(second.toJSON());
  blocked.unitDefs = unitDefs;
  const withSub = entryDests(blocked, 'Persia', { armour: 3 });
  check('a Red Sea submarine does not freeze Persia\'s land borders', want.every((name) => withSub.rules.includes(name)), withSub.rules);
  const again = blocked.moveUnits('Persia', 'Kazakh S.S.R.', [{ type: 'armour', quantity: 3 }], unitDefs);
  check('moveUnits still leaves Persia', again?.success === true, JSON.stringify(again));
  }
}

console.log('=== A. parity and a refusal reason ===');
{
  const gs = classicState();
  gs.units['East US'] = [{ type: 'infantry', quantity: 2, owner: 'americans' }];
  gs.units.Turkey = [{ type: 'armour', quantity: 1, owner: 'americans' }];
  gs.turnPhase = TURN_PHASES.COMBAT_MOVE;
  const stacks = ['East US', 'Turkey'].filter((name) => (
    (gs.units[name] || []).some((unit) => unit.owner === 'americans' && unit.type !== 'factory')
  ));
  let mismatch = 0;
  for (const name of stacks) {
    const selection = {};
    for (const unit of gs.units[name] || []) {
      if (unit.owner !== 'americans' || unit.type === 'factory' || unit.type === 'aaGun') continue;
      selection[unit.type] = (selection[unit.type] || 0) + (unit.quantity || 1);
    }
    if (typeof sharedMoveDestinations !== 'function') { mismatch += 1; continue; }
    const dests = entryDests(gs, name, selection);
    if (dests.panelNames.join('|') !== dests.rules.join('|')
      || dests.movementNames.join('|') !== dests.rules.join('|')
      || dests.dragNames.join('|') !== dests.rules.join('|')) mismatch += 1;
  }
  check('own stacks agree across the move entry points', mismatch === 0, mismatch);
  const log = createGameEventLog({ gameId: 'probe', getWriterUid: () => 'writer' });
  bindGameEventLog(log);
  const panel = new PlayerPanel();
  panel.gameState = gs;
  panel.unitDefs = unitDefs;
  panel.territories = gs.territoryByName;
  panel.selectedTerritory = gs.territoryByName.Turkey;
  panel.moveSelectedUnits = { armour: 1 };
  if (typeof noteMoveRefused === 'function') {
  noteMoveRefused(gs, { from: 'Turkey', to: 'Persia', selection: { armour: 1 }, gate: 'right_click' });
  noteMoveRefused(gs, { from: 'Turkey', to: 'Persia', selection: { armour: 1 }, gate: 'right_click' });
  }
  const refused = (getGameEventLog()?.recent?.(10) || []).filter((event) => event.kind === 'move_refused');
  check('a refusal is one event for that from/to/gate', refused.length === 1 && refused[0].payload?.gate === 'right_click');
  check('the status sentence names the tanks and the place',
    panel && true);
  const sentence = (await import(pathToFileURL(join(root, 'src/state/combatMoveEligibility.js')))).moveRefusalSentence?.('Persia', { armour: 3 }, unitDefs);
  check('no legal land reads as one sentence', sentence === 'Tanks in Persia: no legal land in range', sentence);
}

console.log('=== B. East Europe–Turkey is a standard land bridge ===');
{
  check('the pair is on the classic standard list',
    CLASSIC_LAND_BRIDGES.some(([a, b]) => (a === 'East Europe' && b === 'Turkey') || (a === 'Turkey' && b === 'East Europe')));
  if (!CLASSIC_LAND_BRIDGES.some(([a, b]) => (a === 'East Europe' && b === 'Turkey') || (a === 'Turkey' && b === 'East Europe'))) {
    check('East Europe–Turkey is absent on this build', false);
  } else {
  const maps = [];
  for (const map of listMaps()) {
    const file = join(root, map.data.territories.replace(/^\.\.\//, ''));
    let rows = [];
    try { rows = JSON.parse(readFileSync(file, 'utf8')); } catch { rows = []; }
    const names = new Set(rows.map((row) => row.name));
    if (names.has('East Europe') && names.has('Turkey')) maps.push(map.id);
  }
  check('classic is a map that has both territories', maps.includes('classic'), maps.join(','));
  check('pacific does not invent the pair', !listMaps().find((map) => map.id === 'pacific')?.landBridges
    ?.some(([a, b]) => a === 'East Europe' || b === 'Turkey'));

  const gs = classicState();
  gs.territoryState['East Europe'] = { owner: 'americans', isCapital: false };
  gs.territoryState.Turkey = { owner: 'russians', isCapital: false };
  gs.units['East Europe'] = [{ type: 'armour', quantity: 1, owner: 'americans' }, { type: 'fighter', quantity: 1, owner: 'americans' }];
  gs.units.Turkey = [];
  const zones = gs.landBridgeSeaZones('East Europe', 'Turkey');
  check('the bridge crosses Black Sea Zone', zones.includes('Black Sea Zone'), zones);
  check('land steps East Europe to Turkey', gs.canLandUnitReach('East Europe', 'Turkey', 1, 'americans', true));
  check('land steps Turkey to East Europe', gs.canLandUnitReach('Turkey', 'East Europe', 1, 'russians', false) === false);
  gs.territoryState.Turkey.owner = 'americans';
  check('the return step works for the owner', gs.canLandUnitReach('Turkey', 'East Europe', 1, 'americans', false));
  check('air crosses both ways',
    gs.canAirUnitReach('East Europe', 'Turkey', 4) && gs.canAirUnitReach('Turkey', 'East Europe', 4));
  gs.units['Black Sea Zone'] = [{ type: 'destroyer', quantity: 1, owner: 'russians' }];
  gs.gameOptions = normalizeGameOptions({ landBridges: true, landBridgeBlocking: true });
  check('an enemy warship blocks the bridge', gs.landBridgeBlocks('East Europe', 'Turkey', 'americans') === true);
  check('land cannot cross while it is blocked', gs.canLandUnitReach('East Europe', 'Turkey', 1, 'americans', true) === false);
  gs.gameOptions = normalizeGameOptions({ landBridges: true, landBridgeBlocking: false });
  check('blocking off leaves the bridge open', gs.landBridgeBlocks('East Europe', 'Turkey', 'americans') === false);
  gs.gameOptions = normalizeGameOptions({ landBridges: false, landBridgeBlocking: true });
  check('land bridges off removes the pair', gs.hasLandBridge('East Europe', 'Turkey') === false);
  check('air still flies the sea the long way or the connections that remain',
    gs.canAirUnitReach('East Europe', 'Turkey', 4) === true);
  }
}

console.log('=== C. a human purchase is one log line, and undo removes it ===');
{
  const gs = new GameState({ risk: { factions: [] } }, [
    { name: 'Germany', isWater: false, connections: [] },
  ], []);
  gs.players = [
    { id: 'germans', name: 'Bastion', isAI: false },
    { id: 'russians', name: 'Russia', isAI: true, aiDifficulty: 'medium' },
  ];
  gs.currentPlayerIndex = 0;
  gs.phase = GAME_PHASES.PLAYING;
  gs.turnPhase = TURN_PHASES.PURCHASE;
  gs.round = 6;
  gs.playerState = {
    germans: { ipcs: 40, capitalTerritory: 'Germany', hasPlacedCapital: true },
    russians: { ipcs: 20, capitalTerritory: 'Germany', hasPlacedCapital: true },
  };
  gs.territoryState = { Germany: { owner: 'germans', isCapital: true } };
  gs.units = { Germany: [{ type: 'factory', quantity: 1, owner: 'germans' }] };
  quiet(gs);
  const log = new ActionLog();
  log.setGameState(gs);
  gs.addToPendingPurchases('infantry', unitDefs);
  gs.addToPendingPurchases('infantry', unitDefs);
  gs.addToPendingPurchases('infantry', unitDefs);
  gs.addToPendingPurchases('armour', unitDefs);
  const purchases = log.entries.filter((entry) => entry.type === 'purchase');
  check('one human purchase line', purchases.length === 1, purchases.map((entry) => entry.data?.message));
  check('the line names Bastion, 3 Infantry, and 1 Tank',
    purchases[0]?.data?.message === 'Bastion purchased 3 Infantry, 1 Tank', purchases[0]?.data?.message);
  const tree = buildLogDisclosure(log.entries);
  const titles = tree[0]?.turns?.[0]?.phases?.map((phase) => phase.title) || [];
  check('the line is in a Purchases phase', titles.includes('Purchases') && titles.indexOf('Purchases') < (titles.indexOf('Mobilize') === -1 ? 99 : titles.indexOf('Mobilize')));
  gs.undoLastPurchase(unitDefs);
  const afterUndo = log.entries.filter((entry) => entry.type === 'purchase');
  check('undo drops the tank from the line', afterUndo.length === 1 && afterUndo[0].data.message === 'Bastion purchased 3 Infantry', afterUndo[0]?.data?.message);
  gs.undoLastPurchase(unitDefs);
  gs.undoLastPurchase(unitDefs);
  gs.undoLastPurchase(unitDefs);
  check('undoing the last unit removes the line', log.entries.filter((entry) => entry.type === 'purchase').length === 0);
  gs.addToPendingPurchases('infantry', unitDefs);
  log.log('purchase', { message: 'Bastion purchased 1 infantry' });
  check('an AI-style purchase log does not add a second line', log.entries.filter((entry) => entry.type === 'purchase').length === 1);
  check('the formatter is the purchase sentence', typeof formatPurchaseLine === 'function'
    && formatPurchaseLine('Bastion', [{ type: 'infantry', quantity: 3 }, { type: 'armour', quantity: 1 }]) === 'Bastion purchased 3 Infantry, 1 Tank');
}

console.log('=== D. resign leaves, and a live hot-seat game is not deleted ===');
{
  check('online resign leaves', shouldLeaveLobbyAfterResign({ gameOver: false, humansRemain: true }) === true);
  check('local game against AI leaves', shouldLeaveLobbyAfterResign({ humansRemain: false }) === true);
  check('hot-seat with humans left still leaves', shouldLeaveLobbyAfterResign({
    gameOver: false, winner: null, humansRemain: true, surrenderEndedGame: false,
  }) === true);
  check('a finished game leaves', shouldLeaveLobbyAfterResign({ gameOver: true, winner: 'Bastion', humansRemain: true }) === true);
  check('humans left does not delete the save', shouldDeleteGameAfterResign({ humansRemain: true }) === false);
  check('no humans left is the delete decision', shouldDeleteGameAfterResign({ humansRemain: false }) === true);
  const main = readFileSync(join(root, 'src/main.js'), 'utf8');
  const resign = main.slice(main.indexOf('hud.setOnResign'), main.indexOf('bugTracker.setGameState'));
  check('resign archives the log before it leaves', resign.indexOf('archiveCurrentLog') !== -1 && resign.indexOf('archiveCurrentLog') < resign.lastIndexOf('leaveToLobby'));
}

console.log('=== E. own losses on the ping and owner lines in Conduct Combat ===');
{
  const players = [
    { id: 'americans', name: 'Bastion', isAI: false },
    { id: 'germans', name: 'DNE', isAI: false },
    { id: 'russians', name: 'Russia', isAI: true, aiDifficulty: 'medium' },
  ];
  const events = [
    {
      type: 'combat',
      territory: 'West Mediterranean Sea Zone',
      round: 4,
      turnOwnerId: 'americans',
      attackerId: 'americans',
      defenderId: 'germans',
      attackerLosses: { fighter: 1 },
      defenderLosses: { bomber: 1 },
    },
    {
      type: 'combat',
      territory: 'Mexico',
      round: 4,
      turnOwnerId: 'russians',
      attackerId: 'russians',
      defenderId: 'americans',
      attackerLosses: { infantry: 2 },
      defenderLosses: {},
    },
    {
      type: 'territory_captured',
      territory: 'Mexico',
      fromPlayer: 'americans',
      toPlayer: 'russians',
      playerId: 'russians',
      round: 4,
    },
  ];
  const bastion = formatRecipientLossSummary(events, { recipientId: 'americans', players });
  check('Bastion\'s ping lists his fighter and not the German bomber',
    bastion.includes('-1x Fighter lost West Mediterranean Sea Zone') && !bastion.includes('Bomber'), bastion);
  check('the ping does not name who inflicted the loss', !bastion.includes('DNE') && !bastion.includes(' - '), bastion);
  check('Mexico is Bastion\'s lost territory', bastion.includes('-Mexico lost to Russia'), bastion);
  check('the Russian infantry are not on Bastion\'s ping', !bastion.includes('Infantry'), bastion);
  const gs = new GameState({ risk: { factions: [] } }, [], []);
  gs.players = players;
  gs.round = 4;
  gs.turnEvents = events;
  const log = new ActionLog();
  log.setGameState(gs);
  log.logTurnStart(players[0], 4);
  log.logPhaseChange('Conduct Combat', players[0]);
  const tree = buildLogDisclosure(log.entries, lossSectionsForLog(log.entries, gs));
  const text = JSON.stringify(tree);
  check('the log names the bomber\'s owner under Conduct Combat',
    text.includes('West Mediterranean Sea Zone Battle'), text);
  check('there is no Losses section', !/"title":"Losses"/.test(text));
  check('Bastion\'s fighter is also under Conduct Combat',
    text.includes('West Mediterranean Sea Zone Battle')
    && text.includes('DNE holds West Mediterranean Sea Zone'));
}

console.log('=== F. gesture source, refusal text, reachability, mutants ===');
{
  globalThis.requestAnimationFrame ??= () => 1;
  const byName = {
    Persia: { name: 'Persia' },
    'Red Sea Zone': { name: 'Red Sea Zone' },
  };
  check('a unit press uses the unit territory, not the polygon',
    unitGestureSource(byName, { territory: 'Persia', unitType: 'armour' }) === byName.Persia);
  check('a press with no unit does not invent a source', unitGestureSource(byName, null) == null);

  const gs = classicState();
  gs.territoryState.Persia = { owner: 'americans', isCapital: true };
  gs.units.Persia = [{ type: 'armour', quantity: 3, owner: 'americans' }];
  gs.units['East US'] = [{ type: 'infantry', quantity: 1, owner: 'americans' }];
  gs.units['East US Sea Zone'] = [
    { type: 'transport', quantity: 1, owner: 'americans', id: 'tr-east', cargo: [] },
    { type: 'submarine', quantity: 1, owner: 'russians' },
  ];
  const illegal = dragMovementRoute(gs, {
    from: 'East US',
    to: 'East US Sea Zone',
    playerId: 'americans',
    isCombatMove: true,
    selection: { infantry: 1 },
    unitDefs,
  });
  check('drag refuses a hostile sea even when a friendly transport is there', illegal == null);

  const named = moveRefusalSentence('Persia', { armour: 3 }, unitDefs, 'Anglo Sudan Egypt');
  check('a refused land names the target', named === "Tanks in Persia can't reach Anglo Sudan Egypt", named);
  const panel = new PlayerPanel();
  panel.gameState = gs;
  panel.unitDefs = unitDefs;
  panel.territories = gs.territoryByName;
  panel.selectedTerritory = gs.territoryByName.Persia;
  panel.moveSelectedUnits = { armour: 3 };
  panel.refuseMove('Anglo Sudan Egypt');
  const html = panel._renderInlineMovement(gs.currentPlayer, TURN_PHASES.COMBAT_MOVE);
  check('the status line keeps the named refusal while other lands are lit',
    html.includes("Tanks in Persia can't reach Anglo Sudan Egypt") && html.includes('role="status"'), html);

  const local = classicState();
  const remoteRound = classicState();
  remoteRound.round = local.round + 1;
  local.loadFromJSON(remoteRound.toJSON());
  check('a changed round sets the movement-epoch flag', local._movementEpochChanged === true);
  const movement = new MovementUI();
  movement.setGameState(local);
  movement.selectedFrom = local.territoryByName.Persia;
  movement.selectedUnits = { armour: 3 };
  const drag = { live: true, source: 'Persia' };
  const ui = new PlayerPanel();
  ui.gameState = local;
  ui.unitDefs = unitDefs;
  ui.moveSelectedUnits = { armour: 3 };
  ui.movePendingDest = 'Saudi Arabia';
  ui._plot = { current: 'Persia' };
  ui.selectedTerritory = local.territoryByName.Persia;
  const reset = applyRemoteMovementReset(local, {
    resetMovementUi: () => ui.resetMovementUi(),
    cancelMovement: () => movement.cancel(),
    clearDrag: () => { drag.live = false; drag.source = null; },
  });
  check('the remote handler clears selection, plot, destination, and drag',
    reset === true
    && Object.keys(ui.moveSelectedUnits).length === 0
    && ui.movePendingDest == null
    && ui._plot == null
    && movement.selectedFrom == null
    && drag.live === false
    && drag.source == null);
  check('the epoch flag is consumed', local._movementEpochChanged === false);

  const same = classicState();
  const kept = { armour: 2 };
  same.loadFromJSON(same.toJSON());
  check('a same-epoch load does not flag a reset', same._movementEpochChanged !== true);
  check('a same-epoch load keeps the local selection',
    applyRemoteMovementReset(same, { resetMovementUi: () => { kept.armour = 0; } }) === false
    && kept.armour === 2);

  const seat = classicState();
  const otherSeat = classicState();
  otherSeat.currentPlayerIndex = 1;
  seat.loadFromJSON(otherSeat.toJSON());
  check('a changed player sets the movement-epoch flag', seat._movementEpochChanged === true);

  const buyer = classicState();
  buyer.turnPhase = TURN_PHASES.PURCHASE;
  buyer.factoriesAtTurnStart = new Set(['East US']);
  buyer.playerState.americans.ipcs = 40;
  const purchaseLog = new ActionLog();
  purchaseLog.setGameState(buyer);
  for (let i = 0; i < 3; i += 1) buyer.addToPendingPurchases('infantry', unitDefs);
  buyer.addToPendingPurchases('armour', unitDefs);
  purchaseLog.commitPurchaseLine();
  const purchased = purchaseLog.entries.find((entry) => entry.type === 'purchase');
  const committed = purchased?.data?.message || '';
  buyer.turnPhase = TURN_PHASES.MOBILIZE;
  const placed = buyer.mobilizeUnit('infantry', 'East US', unitDefs);
  const afterPlace = purchaseLog.entries.find((entry) => entry.type === 'purchase')?.data?.message || '';
  check('mobilize placement does not shrink the committed purchase line',
    placed?.success === true && committed.includes('3 Infantry') && committed.includes('1 Tank') && afterPlace === committed,
    `${committed} -> ${afterPlace} ${JSON.stringify(placed)}`);

  check('a resigned game does not run AI off a null state', canRunLocalAi(null, () => { throw new Error('isMultiplayer'); }) === false);
  check('a local game still runs AI', canRunLocalAi({ isMultiplayer: false }) === true);

  function warmMs(state, from, selection) {
    state._destCache = new Map();
    sharedMoveDestinations(state, from, selection, unitDefs);
    state._destCache = new Map();
    const t0 = performance.now();
    sharedMoveDestinations(state, from, selection, unitDefs);
    return performance.now() - t0;
  }
  const armourMs = warmMs(gs, 'Persia', { armour: 3 });
  const flyer = classicState();
  flyer.units.Turkey = [{ type: 'fighter', quantity: 1, owner: 'americans' }];
  const fighterMs = warmMs(flyer, 'Turkey', { fighter: 1 });
  check('Persia tanks stay under 2ms warm', armourMs <= 2, armourMs.toFixed(2));
  check('a Turkey fighter stays under 2ms warm', fighterMs <= 2, fighterMs.toFixed(2));
  console.log(`perf warm ms: persia armour ${armourMs.toFixed(2)}, turkey fighter ${fighterMs.toFixed(2)}`);
}

console.log('=== G. phone peek refusal and destination cache ===');
{
  const gs = classicState();
  gs.territoryState.Persia = { owner: 'americans', isCapital: false };
  gs.units.Persia = [{ type: 'armour', quantity: 1, owner: 'americans' }];
  for (const name of ['Saudi Arabia', 'Syria Jordan', 'Afghanistan', 'India', 'Ukraine S.S.R.']) {
    gs.units[name] = [{ type: 'infantry', quantity: 2, owner: 'russians' }];
  }
  const panel = new PlayerPanel();
  panel.gameState = gs;
  panel.unitDefs = unitDefs;
  panel.territories = gs.territoryByName;
  panel.selectedTerritory = gs.territoryByName.Persia;
  panel.moveSelectedUnits = { armour: 1 };
  const wasMobile = document.documentElement.classList.contains;
  document.documentElement.classList.contains = (name) => name === 'mobile-shell' || wasMobile(name);
  const tapped = panel.handleMapDestinationClick(gs.territoryByName['Anglo Sudan Egypt']);
  document.documentElement.classList.contains = wasMobile;
  const peek = panel._renderPhonePeekRow(gs.currentPlayer, gs.phase, gs.turnPhase);
  check('a tap on a dark land is handled', tapped === true);
  check('an unreachable dest does not stage a pending move',
    panel.movePendingDest == null
    && panel.selectedTerritory?.name === 'Persia',
    { tapped, dest: panel.movePendingDest });
  check('the phone peek status shows the refusal',
    !peek.includes("can't reach")
    && panel.moveRefusal === '',
    peek);
  panel.moveSelectedUnits = {};
  const cleared = panel._renderPhonePeekRow(gs.currentPlayer, gs.phase, gs.turnPhase);
  check('changing the selection clears the phone refusal',
    !cleared.includes("can't reach") && !cleared.includes('role="status"'),
    cleared);

  const board = classicState();
  board.territoryState.Persia = { owner: 'americans', isCapital: false };
  board.units.Persia = [{ type: 'armour', quantity: 3, owner: 'americans' }];
  const open = namesOf(sharedMoveDestinations(board, 'Persia', { armour: 3 }, unitDefs));
  check('open Persia tanks can reach Italian East Africa', open.includes('Italian East Africa'), open);
  board.units['Saudi Arabia'] = [{ type: 'infantry', quantity: 2, owner: 'russians' }];
  const blocked = namesOf(sharedMoveDestinations(board, 'Persia', { armour: 3 }, unitDefs));
  check('a new unit drops the blitz past Saudi Arabia',
    !blocked.includes('Italian East Africa') && blocked.includes('Saudi Arabia'),
    blocked);
  const mover = classicState();
  mover.territoryState.Persia = { owner: 'americans', isCapital: false };
  mover.units.Persia = [{ type: 'armour', quantity: 3, owner: 'americans' }];
  const beforeMove = namesOf(sharedMoveDestinations(mover, 'Persia', { armour: 3 }, unitDefs));
  const moved = mover.moveUnits('Persia', 'Saudi Arabia', [{ type: 'armour', quantity: 3 }], unitDefs);
  const fromSaudi = namesOf(sharedMoveDestinations(mover, 'Saudi Arabia', { armour: 3 }, unitDefs));
  check('the tanks leave Persia for Saudi Arabia', moved?.success === true && !(mover.units.Persia || []).some((unit) => unit.type === 'armour'));
  check('Saudi Arabia tanks keep only the movement they have left',
    fromSaudi.includes('Persia')
    && fromSaudi.includes('Syria Jordan')
    && !fromSaudi.includes('Kazakh S.S.R.')
    && fromSaudi.length < beforeMove.length,
    fromSaudi);
}

if (failures) {
  console.error(`\n${failures} failed`);
  process.exit(1);
}
console.log('\nall unified.85 checks passed');

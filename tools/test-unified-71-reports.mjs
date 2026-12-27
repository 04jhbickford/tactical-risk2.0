// unified.71 — Rob/Benson: undo amphibious fleets, naval pings, match log,
// desktop refresh, Borneo–East Indies, Panama canal, sub land-bridge blocks,
// turn-start income.
// Run: node tools/test-unified-71-reports.mjs

import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { stampAtLeast } from './stamp-at-least.mjs';

const root = dirname(dirname(fileURLToPath(import.meta.url)));
if (typeof globalThis.localStorage === 'undefined') {
  const mem = new Map();
  globalThis.localStorage = {
    getItem(k) { return mem.has(k) ? mem.get(k) : null; },
    setItem(k, v) { mem.set(k, String(v)); },
    removeItem(k) { mem.delete(k); },
  };
}
const { GAME_VERSION, SCHEMA_VERSION } = await import(pathToFileURL(join(root, 'src/version.js')));
const { GameState, GAME_PHASES, TURN_PHASES } = await import(pathToFileURL(join(root, 'src/state/gameState.js')));
const { normalizeGameOptions } = await import(pathToFileURL(join(root, 'src/gameOptions.js')));
const { CLASSIC_EXTRA_PACIFIC_BRIDGES } = await import(pathToFileURL(join(root, 'src/map/mapRegistry.js')));
const { formatRecipientLossSummary } = await import(pathToFileURL(join(root, 'src/multiplayer/discordTurnPing.js')));
const { shouldResumeLocalDesktopSave } = await import(pathToFileURL(join(root, 'src/state/localDesktopResume.js')));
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

console.log('=== stamp ===');
{
  const html = readFileSync(join(root, 'index.html'), 'utf8');
  check('display stamp is this release or later than .71', stampAtLeast(GAME_VERSION, 'V2.81.57-unified.71'));
  check('schema is 13', SCHEMA_VERSION === 13);
  check('index.html carries the current stamp', (html.match(new RegExp(GAME_VERSION.replace(/\./g, '\\.'), 'g')) || []).length >= 5);
  check('index.html has no leftover .70 stamp', !/V2\.81\.57-unified\.70/.test(html));
  check('stamp is at least .71', stampAtLeast(GAME_VERSION, 'V2.81.57-unified.71'));
  check('toJSON writes schema 13', new GameState({ risk: { factions: [] } }, [], []).toJSON().version === 13);
}

console.log('=== Borneo Celebes – East Indies ===');
{
  check('pair is in CLASSIC_EXTRA_PACIFIC_BRIDGES',
    CLASSIC_EXTRA_PACIFIC_BRIDGES.some(([a, b]) => (
      (a === 'Borneo Celebes' && b === 'East Indies')
      || (a === 'East Indies' && b === 'Borneo Celebes')
    )));
  const territories = [
    { name: 'Borneo Celebes', isWater: false, connections: ['Borneo Sea Zone'], production: 1 },
    { name: 'East Indies', isWater: false, connections: ['East Indies Sea Zone'], production: 1 },
    { name: 'Borneo Sea Zone', isWater: true, connections: ['Borneo Celebes', 'East Indies Sea Zone'] },
    { name: 'East Indies Sea Zone', isWater: true, connections: ['East Indies', 'Borneo Sea Zone'] },
  ];
  const gs = new GameState({ risk: { factions: [] } }, territories, []);
  gs.mapId = 'classic';
  gs.players = [{ id: 'japanese', name: 'Japan' }];
  gs.currentPlayerIndex = 0;
  gs.phase = GAME_PHASES.PLAYING;
  gs.turnPhase = TURN_PHASES.NON_COMBAT_MOVE;
  gs.territoryState = {
    'Borneo Celebes': { owner: 'japanese' },
    'East Indies': { owner: 'japanese' },
  };
  gs.units['Borneo Celebes'] = [{ type: 'infantry', quantity: 1, owner: 'japanese' }];
  quiet(gs);
  gs.gameOptions = normalizeGameOptions({ extraPacificBridges: false, landBridges: true });
  check('option off: no Borneo–East Indies bridge', gs.hasLandBridge('Borneo Celebes', 'East Indies') === false);
  const off = gs.moveUnits('Borneo Celebes', 'East Indies', [{ type: 'infantry', quantity: 1 }], unitDefs);
  check('option off: the step is refused', off.success === false);
  gs.gameOptions = normalizeGameOptions({ extraPacificBridges: true, landBridges: true });
  check('option on: bridge is active', gs.hasLandBridge('Borneo Celebes', 'East Indies') === true);
  const on = gs.moveUnits('Borneo Celebes', 'East Indies', [{ type: 'infantry', quantity: 1 }], unitDefs);
  check('option on: infantry steps across', on.success === true, on.error);
}

console.log('=== Panama canal ===');
{
  const territories = [
    { name: 'Carribean Sea Zone', isWater: true, connections: ['West Panama Sea Zone', 'Panama'] },
    { name: 'West Panama Sea Zone', isWater: true, connections: ['Carribean Sea Zone', 'Panama'] },
    { name: 'Panama', isWater: false, connections: ['Carribean Sea Zone', 'West Panama Sea Zone'], production: 1 },
  ];
  const gs = new GameState({ risk: { factions: [] } }, territories, []);
  gs.players = [
    { id: 'americans', name: 'USA' },
    { id: 'germans', name: 'Germany' },
  ];
  gs.currentPlayerIndex = 0;
  gs.phase = GAME_PHASES.PLAYING;
  gs.turnPhase = TURN_PHASES.NON_COMBAT_MOVE;
  gs.territoryState = {
    Panama: { owner: 'germans', isCapital: false },
    'Carribean Sea Zone': { owner: null },
    'West Panama Sea Zone': { owner: null },
  };
  gs.units['Carribean Sea Zone'] = [{ id: 'dd1', type: 'destroyer', quantity: 1, owner: 'americans' }];
  quiet(gs);
  check('zones stay separate and adjacent',
    gs.territoryByName['Carribean Sea Zone'].name !== gs.territoryByName['West Panama Sea Zone'].name
    && gs.territoryByName['Carribean Sea Zone'].connections.includes('West Panama Sea Zone')
    && gs.territoryByName['West Panama Sea Zone'].connections.includes('Carribean Sea Zone'));
  const refused = gs.moveUnits('Carribean Sea Zone', 'West Panama Sea Zone', [], unitDefs, { shipIds: ['dd1'] });
  check('uncontrolled transit is refused', refused.success === false, refused.error);
  check('the destroyer stayed in the Caribbean spelling',
    (gs.units['Carribean Sea Zone'] || []).some((u) => u.id === 'dd1')
    && !(gs.units['West Panama Sea Zone'] || []).some((u) => u.id === 'dd1'));
  gs.territoryState.Panama.owner = 'americans';
  const passed = gs.moveUnits('Carribean Sea Zone', 'West Panama Sea Zone', [], unitDefs, { shipIds: ['dd1'] });
  const hull = (gs.units['West Panama Sea Zone'] || []).find((u) => u.id === 'dd1');
  check('controller transits in 1 step into West Panama',
    passed.success === true && hull && (hull.movementUsed || 0) === 1, { passed, hull });
}

console.log('=== subs block land bridges ===');
{
  const territories = [
    { name: 'Alaska', isWater: false, connections: ['Bering Sea Zone'] },
    { name: 'Soviet Far East', isWater: false, connections: ['Bering Sea Zone'] },
    { name: 'Bering Sea Zone', isWater: true, connections: ['Alaska', 'Soviet Far East'] },
  ];
  const gs = new GameState({ risk: { factions: [] } }, territories, [
    { name: 'Bridge', territories: ['Alaska', 'Soviet Far East'], bonus: 1 },
  ]);
  gs.players = [
    { id: 'british', name: 'UK' },
    { id: 'germans', name: 'Germany' },
  ];
  gs.currentPlayerIndex = 0;
  gs.phase = GAME_PHASES.PLAYING;
  gs.turnPhase = TURN_PHASES.COMBAT_MOVE;
  gs.gameOptions = normalizeGameOptions({ landBridgeBlocking: true, landBridges: true });
  gs.territoryState = {
    Alaska: { owner: 'british' },
    'Soviet Far East': { owner: 'british' },
    'Bering Sea Zone': { owner: null },
  };
  gs.areAllies = (a, b) => a === b;
  quiet(gs);
  // Classic already has Alaska–Soviet Far East. Use that bridge.
  gs.units['Bering Sea Zone'] = [{ type: 'submarine', quantity: 1, owner: 'germans', submerged: true }];
  check('enemy sub blocks', gs.landBridgeBlocks('Alaska', 'Soviet Far East', 'british') === true);
  gs.units['Bering Sea Zone'].push({ type: 'cruiser', quantity: 1, owner: 'british' });
  check('sub still blocks when mover navy other than a destroyer is present',
    gs.landBridgeBlocks('Alaska', 'Soviet Far East', 'british') === true);
  gs.units['Bering Sea Zone'].push({ type: 'destroyer', quantity: 1, owner: 'british' });
  check('mover destroyer clears the sub block',
    gs.landBridgeBlocks('Alaska', 'Soviet Far East', 'british') === false);
  gs.units['Bering Sea Zone'].push({ type: 'battleship', quantity: 1, owner: 'germans' });
  check('other enemy warships still block with the mover destroyer present',
    gs.landBridgeBlocks('Alaska', 'Soviet Far East', 'british') === true);
  gs.units['Bering Sea Zone'] = [{ type: 'transport', quantity: 2, owner: 'germans' }];
  check('enemy transport never blocks', gs.landBridgeBlocks('Alaska', 'Soviet Far East', 'british') === false);
}

console.log('=== undo transport + amphibious ===');
{
  const territories = [
    { name: 'Origin Sea', isWater: true, connections: ['Caroline Islands Sea Zone'] },
    { name: 'Caroline Islands Sea Zone', isWater: true, connections: ['Origin Sea', 'Caroline Islands'] },
    { name: 'Caroline Islands', isWater: false, connections: ['Caroline Islands Sea Zone'], production: 1 },
  ];
  const gs = new GameState({ risk: { factions: [] } }, territories, []);
  gs.players = [{ id: 'japanese', name: 'Japan' }, { id: 'americans', name: 'USA' }];
  gs.currentPlayerIndex = 0;
  gs.phase = GAME_PHASES.PLAYING;
  gs.turnPhase = TURN_PHASES.COMBAT_MOVE;
  gs.territoryState = {
    'Origin Sea': { owner: null },
    'Caroline Islands Sea Zone': { owner: null },
    'Caroline Islands': { owner: 'americans' },
  };
  gs.playerState = {
    japanese: { ipcs: 20, capitalTerritory: 'Japan', hasPlacedCapital: true },
    americans: { ipcs: 20, capitalTerritory: 'East US', hasPlacedCapital: true },
  };
  gs.units['Origin Sea'] = [
    {
      id: 'tr1',
      type: 'transport',
      quantity: 1,
      owner: 'japanese',
      cargo: [{ type: 'infantry', owner: 'japanese' }],
    },
    {
      id: 'cv1',
      type: 'carrier',
      quantity: 1,
      owner: 'japanese',
      aircraft: [{ type: 'fighter', owner: 'japanese' }, { type: 'fighter', owner: 'japanese' }],
    },
  ];
  quiet(gs);
  const flagsOf = (units) => {
    const out = {};
    for (const [zone, stacks] of Object.entries(units || {})) {
      const rows = (stacks || []).filter((unit) => (Number(unit.quantity) || 1) > 0);
      if (!rows.length) continue;
      out[zone] = rows.map((unit) => ({
        id: unit.id || null,
        type: unit.type,
        owner: unit.owner,
        quantity: unit.quantity || 1,
        moved: !!unit.moved,
        movementUsed: unit.movementUsed || 0,
        cargo: (unit.cargo || []).map((item) => ({
          type: item.type,
          owner: item.owner,
          quantity: item.quantity || 1,
          moved: !!item.moved,
          movementUsed: item.movementUsed || 0,
        })),
        aircraft: (unit.aircraft || []).map((item) => ({
          type: item.type,
          owner: item.owner,
          moved: !!item.moved,
          movementUsed: item.movementUsed || 0,
        })),
      }));
    }
    return out;
  };
  const before = flagsOf(gs.units);
  const moved = gs.moveUnits('Origin Sea', 'Caroline Islands Sea Zone', [], unitDefs, { shipIds: ['tr1', 'cv1'] });
  check('fleet enters Caroline Islands sea zone', moved.success === true, moved.error);
  const unloaded = gs.unloadTransport('Caroline Islands Sea Zone', 0, 'Caroline Islands');
  check('amphibious unload lands the cargo', unloaded.success === true, unloaded.error);
  const undoneUnload = gs.undoLastMove();
  check('one undo puts the cargo back aboard', undoneUnload.success === true && undoneUnload.undone === 1, undoneUnload);
  check('the fleet is still in Caroline Islands sea zone after the unload undo',
    (gs.units['Caroline Islands Sea Zone'] || []).some((u) => u.id === 'tr1')
    && ((gs.units['Caroline Islands Sea Zone'] || []).find((u) => u.id === 'tr1')?.cargo || []).length === 1);
  check('Caroline Islands land was not left holding the cargo',
    !(gs.units['Caroline Islands'] || []).some((u) => u.owner === 'japanese'));
  const undoneSail = gs.undoLastMove();
  check('the next undo returns the fleet', undoneSail.success === true && undoneSail.undone === 1, undoneSail);
  const same = JSON.stringify(flagsOf(gs.units)) === JSON.stringify(before);
  check('flags equal the pre-move snapshot', same, { units: flagsOf(gs.units), before });
  check('no leftover stacks in Caroline Islands sea zone',
    !(gs.units['Caroline Islands Sea Zone'] || []).length);
}

console.log('=== turn ping naval losses, both fleets ===');
{
  const players = [
    { id: 'british', name: 'Bastion', displayName: 'Bastion' },
    { id: 'germans', name: 'Robfox', displayName: 'Robfox' },
  ];
  const events = [{
    type: 'combat',
    territory: 'North Atlantic Sea Zone',
    attackerId: 'british',
    defenderId: 'germans',
    attacker: 'Bastion',
    defender: 'Robfox',
    attackerLosses: { destroyer: 1, cruiser: 1 },
    defenderLosses: { battleship: 1, submarine: 1 },
  }];
  const uk = formatRecipientLossSummary(events, { recipientId: 'british', players });
  const ger = formatRecipientLossSummary(events, { recipientId: 'germans', players });
  check('UK ping lists only the British destroyer and cruiser',
    uk.includes('1x Destroyer') && uk.includes('1x Cruiser') && !uk.includes('Battleship') && !uk.includes('Submarine'), uk);
  check('German ping lists only the German battleship and submarine',
    ger.includes('1x Battleship') && ger.includes('1x Submarine') && !ger.includes('Destroyer') && !ger.includes('Cruiser'), ger);
}

console.log('=== match log persists ===');
{
  const gs = new GameState({ risk: { factions: [] } }, [
    { name: 'France', isWater: false, connections: [], production: 4 },
  ], []);
  gs.players = [
    { id: 'germans', name: 'Germany' },
    { id: 'british', name: 'UK' },
  ];
  gs.currentPlayerIndex = 0;
  gs.phase = GAME_PHASES.PLAYING;
  gs.round = 2;
  quiet(gs);
  gs.logCombat({
    territory: 'France',
    attacker: 'Germany',
    defender: 'UK',
    attackerId: 'germans',
    defenderId: 'british',
    winner: 'attacker',
    attackerLosses: { infantry: 2 },
    defenderLosses: { infantry: 3 },
  });
  gs.logTerritoryCapture('France', 'british', 'germans');
  const saved = gs.toJSON();
  check('match log is on the save', Array.isArray(saved.matchLog) && saved.matchLog.length === 1);
  check('match log lines follow the turn ping',
    saved.matchLog[0].lines.some((line) => line.includes('Infantry') && line.includes('France'))
    && saved.matchLog[0].lines.some((line) => line.includes('France Lost')));
  const loaded = new GameState({ risk: { factions: [] } }, [
    { name: 'France', isWater: false, connections: [], production: 4 },
  ], []);
  loaded.loadFromJSON(saved);
  check('match log survives load',
    JSON.stringify(loaded.matchLog) === JSON.stringify(saved.matchLog));
}

console.log('=== income at turn start ===');
{
  const continents = [{ name: 'Nile', bonus: 5, territories: ['Britain', 'Egypt', 'France'] }];
  const territories = [
    { name: 'Britain', isWater: false, connections: [], production: 6 },
    { name: 'Egypt', isWater: false, connections: [], production: 2 },
    { name: 'France', isWater: false, connections: [], production: 4 },
  ];
  const gs = new GameState({ risk: { factions: [] } }, territories, continents);
  gs.players = [{ id: 'british', name: 'UK' }];
  gs.currentPlayerIndex = 0;
  gs.phase = GAME_PHASES.PLAYING;
  gs.turnPhase = TURN_PHASES.DEVELOP_TECH;
  gs.round = 3;
  gs.playerState = { british: { ipcs: 10, capitalTerritory: 'Britain', hasPlacedCapital: true } };
  gs.territoryState = {
    Britain: { owner: 'british', isCapital: true },
    Egypt: { owner: 'british' },
    France: { owner: 'germans' },
  };
  quiet(gs);
  gs.incomeHoldingsSnapshot = {
    playerId: 'british',
    round: 3,
    owners: { Britain: 'british', Egypt: 'british', France: 'germans' },
  };
  const partial = gs.incomePayout('british', { owners: gs.incomeHoldingsSnapshot.owners });
  check('continent bonus is absent when one territory is missing at the snapshot',
    !partial.lines.some((line) => line.kind === 'bonus') && partial.amount === 12, partial);
  gs.territoryState.France.owner = 'british';
  const still = gs.incomePayout('british', { owners: gs.incomeHoldingsSnapshot.owners });
  check('a capture after the snapshot does not add the bonus', still.amount === 12, still);
  const fullOwners = { Britain: 'british', Egypt: 'british', France: 'british' };
  const full = gs.incomePayout('british', { owners: fullOwners });
  check('holding every territory at the snapshot includes the bonus',
    full.lines.some((line) => line.kind === 'bonus' && line.ipc === 5) && full.amount === 21, full);
  gs.territoryState.France.owner = 'germans';
  gs.lastIncomeRound = {};
  const before = gs.getIPCs('british');
  gs.beginTurnIncome();
  check('collectIncome mutates the bank at turn start', gs.getIPCs('british') === before + 12, gs.getIPCs('british'));
  gs.beginTurnIncome();
  check('lastIncomeRound blocks a second payout this round', gs.getIPCs('british') === before + 12);
}

console.log('=== refresh mid-move and mid-combat ===');
{
  const territories = [
    { name: 'A', isWater: false, connections: ['B'], production: 1 },
    { name: 'B', isWater: false, connections: ['A'], production: 1 },
  ];
  const gs = new GameState({ risk: { factions: [] } }, territories, []);
  gs.players = [{ id: 'germans', name: 'Germany' }];
  gs.currentPlayerIndex = 0;
  gs.phase = GAME_PHASES.PLAYING;
  gs.turnPhase = TURN_PHASES.COMBAT_MOVE;
  gs.round = 4;
  gs.territoryState = { A: { owner: 'germans' }, B: { owner: 'germans' } };
  gs.playerState = { germans: { ipcs: 8, capitalTerritory: 'A', hasPlacedCapital: true } };
  gs.units.A = [{ type: 'infantry', quantity: 2, owner: 'germans' }];
  quiet(gs);
  const moved = gs.moveUnits('A', 'B', [{ type: 'infantry', quantity: 1 }], unitDefs);
  check('mid-move is legal', moved.success === true, moved.error);
  const saved = gs.toJSON();
  const loaded = new GameState({ risk: { factions: [] } }, territories, []);
  loaded.loadFromJSON(saved);
  check('refresh keeps the phase, move history, and board',
    loaded.turnPhase === TURN_PHASES.COMBAT_MOVE
    && loaded.moveHistory.length === saved.moveHistory.length
    && JSON.stringify(loaded.units) === JSON.stringify(saved.units));
  check('desktop refresh reloads that playing save',
    shouldResumeLocalDesktopSave({ width: 1280, save: saved, onlineMatch: false }) === true);
  check('a phone width does not take the desktop resume',
    shouldResumeLocalDesktopSave({ width: 390, save: saved }) === false);

  gs.turnPhase = TURN_PHASES.COMBAT;
  gs.combatQueue = ['B'];
  gs.units.B = [
    { type: 'infantry', quantity: 1, owner: 'germans' },
    { type: 'infantry', quantity: 1, owner: 'british' },
  ];
  gs.setActiveCombatSession({
    territory: 'B',
    combatRound: 2,
    phase: 'ready',
    pendingAttackerCasualties: 1,
    pendingDefenderCasualties: 0,
  });
  const combatSave = gs.toJSON();
  const combatLoad = new GameState({ risk: { factions: [] } }, territories, []);
  combatLoad.loadFromJSON(combatSave);
  check('refresh keeps the last combat round',
    combatLoad.turnPhase === TURN_PHASES.COMBAT
    && combatLoad.activeCombatSession?.territory === 'B'
    && combatLoad.activeCombatSession?.combatRound === 2
    && combatLoad.activeCombatSession?.phase === 'ready');
}

if (failures) {
  console.error(`\n${failures} check(s) failed`);
  process.exit(1);
}
console.log('\nall unified.71 checks passed');

// V2.81.57-unified.100 — combat overkill, active-combat lock, fighter sea zones.
// Run: node tools/test-unified-98-combat-and-fighters.mjs

import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const STAMP = 'V2.81.57-unified.100';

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
  const el = {
    id: '',
    className: '',
    innerHTML: '',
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
  return el;
}
if (typeof globalThis.document === 'undefined') {
  globalThis.document = {
    documentElement: makeEl(),
    body: makeEl(),
    createElement() { return makeEl(); },
    getElementById() { return null; },
    addEventListener() {},
  };
}

const { GAME_VERSION, SCHEMA_VERSION } = await import(pathToFileURL(join(root, 'src/version.js')).href);
const { GameState, GAME_PHASES, TURN_PHASES } = await import(pathToFileURL(join(root, 'src/state/gameState.js')).href);
const { CombatUI } = await import(pathToFileURL(join(root, 'src/ui/combatUI.js')).href);
const combatUnitsMod = await import(pathToFileURL(join(root, 'src/state/combatUnits.js')).href);
const combatSessionLocked = typeof combatUnitsMod.combatSessionLocked === 'function'
  ? combatUnitsMod.combatSessionLocked
  : () => false;
const { renderCombatBattleList } = await import(pathToFileURL(join(root, 'src/ui/battleOrder.js')).href);
const { sharedMoveDestinations } = await import(pathToFileURL(join(root, 'src/state/combatMoveEligibility.js')).href);
const { carrierCapacity } = await import(pathToFileURL(join(root, 'src/state/carrierPlacement.js')).href);
const { ADVANCED_NAVAL_RANGE, EXPANDED_CARRIERS } = await import(pathToFileURL(join(root, 'src/state/techStats.js')).href);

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
  const versionFile = readFileSync(join(root, 'src/version.js'), 'utf8');
  check('display stamp is V2.81.57-unified.100', GAME_VERSION === STAMP);
  check('schema stays 12', SCHEMA_VERSION === 12);
  check('index.html pins .98', [
    `name="tr-game-version" content="${STAMP}"`,
    `window.__TR_GAME_VERSION = '${STAMP}'`,
    `var LOCKED = '${STAMP}'`,
    `style.css?v=${STAMP}`,
    `src/main.js?v=${STAMP}`,
  ].every((pin) => html.includes(pin)));
  check('no .97 pin remains', !html.includes('unified.97') && !versionFile.includes("GAME_VERSION = 'V2.81.57-unified.97'"));
}

function combatBoard() {
  const territories = [
    { name: 'South Brazil Sea Zone', isWater: true, connections: ['Brazil'] },
    { name: 'Brazil', isWater: false, connections: ['South Brazil Sea Zone', 'Land B'] },
    { name: 'Land B', isWater: false, connections: ['Brazil'] },
  ];
  const gs = new GameState({ risk: { factions: [] } }, territories, []);
  gs.players = [
    { id: 'Americans', name: 'Robert007 <b>x</b>', isAI: false, color: '#88f' },
    { id: 'Germans', name: 'DNE', isAI: false, color: '#888' },
  ];
  gs.currentPlayerIndex = 0;
  gs.phase = GAME_PHASES.PLAYING;
  gs.turnPhase = TURN_PHASES.COMBAT;
  gs.playerTechs = {
    Americans: { techTokens: 0, unlockedTechs: [] },
    Germans: { techTokens: 0, unlockedTechs: [] },
  };
  gs.territoryState = {
    Brazil: { owner: 'Americans' },
    'Land B': { owner: 'Germans' },
  };
  gs.units = {
    'South Brazil Sea Zone': [
      { type: 'fighter', quantity: 2, owner: 'Americans' },
      { type: 'submarine', quantity: 1, owner: 'Americans' },
      { type: 'destroyer', quantity: 1, owner: 'Germans' },
    ],
    Brazil: [{ type: 'infantry', quantity: 1, owner: 'Americans' }],
    'Land B': [
      { type: 'infantry', quantity: 1, owner: 'Americans' },
      { type: 'infantry', quantity: 1, owner: 'Germans' },
    ],
  };
  gs.combatQueue = ['South Brazil Sea Zone', 'Land B'];
  quiet(gs);
  return gs;
}

function openCombat(gs) {
  const ui = new CombatUI();
  ui.setGameState(gs);
  ui.setUnitDefs(unitDefs);
  ui.showNextCombat();
  return ui;
}

function forceHits(ui, pendingDefender, profile) {
  ui.combatState.phase = 'selectCasualties';
  ui.combatState.pendingDefenderCasualties = pendingDefender;
  ui.combatState.pendingAttackerCasualties = 0;
  ui.combatState.attackerSubHits = profile.subHits || 0;
  ui.combatState.attackerAirHits = profile.airHits || 0;
  ui.combatState.attackerHasDestroyer = !!profile.attackerHasDestroyer;
  ui.combatState.defenderHasDestroyer = !!profile.defenderHasDestroyer;
  ui._autoSelectCasualties();
}

console.log('=== overkill casualty assignment ===');
{
  const gs = combatBoard();
  const ui = openCombat(gs);
  forceHits(ui, 3, { subHits: 1, airHits: 2, attackerHasDestroyer: false, defenderHasDestroyer: true });
  const effective = ui._effectiveCasualtyCount('defender');
  const selected = ui._getTotalSelectedCasualties(ui.combatState.selectedDefenderCasualties);
  const max = ui._getMaxAbsorbableCasualties(ui.combatState.defenders);
  check('2 fighters + 1 sub scoring 3 vs 1 destroyer require 1 hit',
    effective === 1 && max === 1, { effective, max });
  check('overkill is total hits minus assignable hits', 3 - effective === 2);
  check('auto-select assigns the destroyer and Confirm can proceed',
    selected === 1 && selected >= effective && ui.combatState.selectedDefenderCasualties.destroyer === 1,
    ui.combatState.selectedDefenderCasualties);
  ui._applyCasualties();
  check('combat completes after the one legal casualty',
    ui.combatState.phase === 'resolved' || ui.combatState.winner === 'attacker',
    { phase: ui.combatState.phase, winner: ui.combatState.winner });
}

{
  const gs = combatBoard();
  gs.units['South Brazil Sea Zone'] = [
    { type: 'fighter', quantity: 2, owner: 'Americans' },
    { type: 'destroyer', quantity: 1, owner: 'Americans' },
    { type: 'battleship', quantity: 1, owner: 'Germans', damagedCount: 0 },
    { type: 'destroyer', quantity: 1, owner: 'Germans' },
  ];
  const ui = openCombat(gs);
  forceHits(ui, 5, { subHits: 0, airHits: 2, attackerHasDestroyer: true, defenderHasDestroyer: true });
  const effective = ui._effectiveCasualtyCount('defender');
  check('2-hit battleship + destroyer absorb 3 of 5 hits',
    effective === 3 && ui._getMaxAbsorbableCasualties(ui.combatState.defenders) === 3,
    { effective, max: ui._getMaxAbsorbableCasualties(ui.combatState.defenders) });
}

{
  const gs = combatBoard();
  gs.units['South Brazil Sea Zone'] = [
    { type: 'fighter', quantity: 2, owner: 'Americans' },
    { type: 'submarine', quantity: 1, owner: 'Germans' },
    { type: 'destroyer', quantity: 1, owner: 'Germans' },
  ];
  const ui = openCombat(gs);
  forceHits(ui, 2, { subHits: 0, airHits: 2, attackerHasDestroyer: false, defenderHasDestroyer: true });
  const effective = ui._effectiveCasualtyCount('defender');
  check('air-only hits vs sub+destroyer without attacker destroyer assign only the destroyer',
    effective === 1, { effective });
}

{
  const gs = combatBoard();
  gs.units['South Brazil Sea Zone'] = [
    { type: 'destroyer', quantity: 1, owner: 'Americans' },
    { type: 'fighter', quantity: 2, owner: 'Germans' },
    { type: 'submarine', quantity: 1, owner: 'Germans' },
  ];
  const ui = openCombat(gs);
  ui.combatState.phase = 'selectCasualties';
  ui.combatState.pendingAttackerCasualties = 3;
  ui.combatState.pendingDefenderCasualties = 0;
  ui.combatState.defenderSubHits = 1;
  ui.combatState.defenderAirHits = 2;
  ui.combatState.defenderHasDestroyer = false;
  ui.combatState.attackerHasDestroyer = true;
  ui._autoSelectCasualties();
  const effective = ui._effectiveCasualtyCount('attacker');
  check('defender overkill uses the same assignable cap on the attacker',
    effective === 1, { effective, max: ui._getMaxAbsorbableCasualties(ui.combatState.attackers) });
}

console.log('=== active combat lock ===');
{
  const gs = combatBoard();
  const ui = openCombat(gs);
  check('opening a ready battle does not lock the queue',
    combatSessionLocked(gs.activeCombatSession) === false, gs.activeCombatSession);
  const before = gs.moveCombatToFront('Land B');
  check('a battle that has not rolled can still be reordered',
    before.success === true && gs.combatQueue[0] === 'Land B', gs.combatQueue);

  gs.combatQueue = ['South Brazil Sea Zone', 'Land B'];
  ui.showNextCombat();
  ui.combatState.phase = 'rolling';
  ui._persistCombatSession();
  check('first roll locks the battle', combatSessionLocked(gs.activeCombatSession) === true);
  const blocked = gs.moveCombatToFront('Land B');
  check('cannot switch past an in-progress battle',
    blocked.success === false && gs.combatQueue[0] === 'South Brazil Sea Zone', blocked);

  ui.combatState.phase = 'selectCasualties';
  ui.combatState.pendingDefenderCasualties = 3;
  ui.combatState.combatRound = 1;
  ui._persistCombatSession();
  ui.hide();
  check('minimize/hide keeps the locked session',
    gs.activeCombatSession?.territory === 'South Brazil Sea Zone'
    && gs.activeCombatSession?.phase === 'selectCasualties',
    gs.activeCombatSession);
  ui.showNextCombat();
  check('returning reopens the same round and casualty step',
    ui.currentTerritory === 'South Brazil Sea Zone'
    && ui.combatState.phase === 'selectCasualties'
    && ui.combatState.pendingDefenderCasualties === 3,
    { territory: ui.currentTerritory, phase: ui.combatState.phase, pending: ui.combatState.pendingDefenderCasualties });

  const html = renderCombatBattleList(gs);
  check('battle list disables the other fight while this one is locked',
    html.includes('Land B') && html.includes('disabled') && html.includes('battle in progress'));
  check('player names in the combat list stay escaped text',
    !html.includes('<b>x</b>'));

  const saved = gs.toJSON();
  const loaded = new GameState({ risk: { factions: [] } }, [
    { name: 'South Brazil Sea Zone', isWater: true, connections: ['Brazil'] },
    { name: 'Brazil', isWater: false, connections: ['South Brazil Sea Zone', 'Land B'] },
    { name: 'Land B', isWater: false, connections: ['Brazil'] },
  ], []);
  loaded.loadFromJSON(saved);
  check('reload keeps the locked combat session',
    loaded.activeCombatSession?.territory === 'South Brazil Sea Zone'
    && loaded.activeCombatSession?.phase === 'selectCasualties'
    && combatSessionLocked(loaded.activeCombatSession) === true,
    loaded.activeCombatSession);
}

console.log('=== fighter sea zones and carriers ===');
function airBoard({ techs = [], phase = TURN_PHASES.NON_COMBAT_MOVE, nation = 'Americans' } = {}) {
  const territories = [
    { name: 'East US', isWater: false, connections: ['East US Sea Zone'] },
    { name: 'East US Sea Zone', isWater: true, connections: ['East US', 'West Spain Sea Zone', 'Empty Sea Zone'] },
    { name: 'West Spain Sea Zone', isWater: true, connections: ['East US Sea Zone'] },
    { name: 'Empty Sea Zone', isWater: true, connections: ['East US Sea Zone'] },
  ];
  const gs = new GameState({ risk: { factions: [] } }, territories, []);
  gs.players = [
    { id: nation, name: nation === 'Americans' ? 'America' : nation, isAI: false },
    { id: 'Germans', name: 'Germany', isAI: true },
  ];
  gs.currentPlayerIndex = 0;
  gs.phase = GAME_PHASES.PLAYING;
  gs.turnPhase = phase;
  gs.gameOptions = { techSet: 'battleSphere' };
  gs.playerTechs = {
    [nation]: { techTokens: 0, unlockedTechs: techs.slice() },
    Germans: { techTokens: 0, unlockedTechs: [] },
  };
  gs.territoryState = { 'East US': { owner: nation } };
  gs.friendlyTerritoriesAtTurnStart = new Set(['East US']);
  gs.units = {
    'East US': [{ type: 'fighter', quantity: 3, owner: nation }],
    'East US Sea Zone': [{ type: 'carrier', quantity: 1, owner: nation, aircraft: [] }],
    'West Spain Sea Zone': [{ type: 'destroyer', quantity: 1, owner: 'Germans' }],
  };
  quiet(gs);
  return gs;
}

for (const nation of ['Americans', 'British']) {
  for (const techs of [[], [ADVANCED_NAVAL_RANGE, EXPANDED_CARRIERS]]) {
    const upgraded = techs.includes(EXPANDED_CARRIERS);
    const ncm = airBoard({ techs, phase: TURN_PHASES.NON_COMBAT_MOVE, nation });
    const dests = sharedMoveDestinations(ncm, 'East US', { fighter: upgraded ? 3 : 2 }, unitDefs).map((row) => row.name);
    check(`${nation} NCM fighters can enter a sea zone with a carrier (${upgraded ? 'upgraded' : 'base'})`,
      dests.includes('East US Sea Zone'), dests);
    check(`${nation} NCM dests omit a sea zone the move would refuse (${upgraded ? 'upgraded' : 'base'})`,
      !dests.includes('Empty Sea Zone'), dests);
    const loadCount = upgraded ? 3 : 2;
    const moved = ncm.moveUnits('East US', 'East US Sea Zone', [{ type: 'fighter', quantity: loadCount }], unitDefs);
    const hull = (ncm.units['East US Sea Zone'] || []).find((unit) => unit.type === 'carrier');
    check(`${nation} NCM loads ${loadCount} fighters (capacity ${carrierCapacity(unitDefs, ncm, nation)})`,
      moved.success === true && (hull?.aircraft?.length || 0) === loadCount,
      { error: moved.error, aboard: hull?.aircraft?.length, cap: carrierCapacity(unitDefs, ncm, nation) });

    const cm = airBoard({ techs, phase: TURN_PHASES.COMBAT_MOVE, nation });
    const cmDests = sharedMoveDestinations(cm, 'East US', { fighter: 1 }, unitDefs).map((row) => row.name);
    check(`${nation} CM fighters can enter an enemy sea zone (${upgraded ? 'upgraded' : 'base'})`,
      cmDests.includes('West Spain Sea Zone'), cmDests);
    const attack = cm.moveUnits('East US', 'West Spain Sea Zone', [{ type: 'fighter', quantity: 1 }], unitDefs);
    check(`${nation} CM fighter attack into the sea zone succeeds`,
      attack.success === true, attack.error);
  }
}

{
  const gs = airBoard({ techs: [EXPANDED_CARRIERS], phase: TURN_PHASES.NON_COMBAT_MOVE });
  gs.units['East US'] = [{ type: 'fighter', quantity: 1, owner: 'Americans' }];
  gs.units['East US Sea Zone'] = [{
    type: 'carrier', quantity: 1, owner: 'Americans', id: 'cv3',
    aircraft: [
      { type: 'fighter', owner: 'Americans' },
      { type: 'fighter', owner: 'Americans' },
    ],
  }];
  const third = gs.moveUnits('East US', 'East US Sea Zone', [{ type: 'fighter', quantity: 1 }], unitDefs);
  check('Expanded Carriers accepts a 3rd fighter',
    third.success === true && gs.units['East US Sea Zone'][0].aircraft.length === 3, third.error);

  const base = airBoard({ techs: [], phase: TURN_PHASES.NON_COMBAT_MOVE });
  base.units['East US'] = [{ type: 'fighter', quantity: 1, owner: 'Americans' }];
  base.units['East US Sea Zone'] = [{
    type: 'carrier', quantity: 1, owner: 'Americans', id: 'cv2',
    aircraft: [
      { type: 'fighter', owner: 'Americans' },
      { type: 'fighter', owner: 'Americans' },
    ],
  }];
  const refused = base.moveUnits('East US', 'East US Sea Zone', [{ type: 'fighter', quantity: 1 }], unitDefs);
  check('without the tech a 3rd fighter is refused', refused.success === false);
}

{
  const gs = airBoard({ techs: [EXPANDED_CARRIERS], phase: TURN_PHASES.NON_COMBAT_MOVE });
  gs.units['East US'] = [];
  gs.units['East US Sea Zone'] = [
    { type: 'carrier', quantity: 1, owner: 'Americans', id: 'cvBoard', aircraft: [] },
    { type: 'fighter', quantity: 1, owner: 'Americans' },
  ];
  const dests = sharedMoveDestinations(gs, 'East US Sea Zone', { fighter: 1 }, unitDefs).map((row) => row.name);
  check('NCM offers the same sea zone so a loose fighter can board',
    dests.includes('East US Sea Zone'), dests);
  const boarded = gs.moveUnits('East US Sea Zone', 'East US Sea Zone', [{ type: 'fighter', quantity: 1 }], unitDefs);
  const hull = gs.units['East US Sea Zone'].find((unit) => unit.type === 'carrier');
  check('same-zone boarding puts the fighter on the carrier',
    boarded.success === true && (hull?.aircraft?.length || 0) === 1, boarded.error);
}

{
  const gs = airBoard({ techs: [], phase: TURN_PHASES.NON_COMBAT_MOVE });
  gs.playerTechs.Americans = { techTokens: 0 };
  let threw = false;
  try { gs.hasTech('Americans', EXPANDED_CARRIERS); } catch { threw = true; }
  check('hasTech does not throw when unlockedTechs is missing', threw === false);
  let moved = { success: false, error: 'threw' };
  try {
    moved = gs.moveUnits('East US', 'East US Sea Zone', [{ type: 'fighter', quantity: 1 }], unitDefs);
  } catch (err) {
    moved = { success: false, error: err?.message || 'threw' };
  }
  check('a fighter can still load when the tech list is missing', moved.success === true, moved.error);
}

{
  const gs = airBoard({ techs: [], phase: TURN_PHASES.NON_COMBAT_MOVE });
  gs.units['East US'] = [{ type: 'fighter', quantity: 4, owner: 'Americans' }];
  gs.units['East US Sea Zone'] = [{ type: 'carrier', quantity: 2, owner: 'Americans', aircraft: [] }];
  const dests = sharedMoveDestinations(gs, 'East US', { fighter: 4 }, unitDefs).map((row) => row.name);
  check('NCM dests include a sea zone with two grouped carriers', dests.includes('East US Sea Zone'), dests);
  const moved = gs.moveUnits('East US', 'East US Sea Zone', [{ type: 'fighter', quantity: 4 }], unitDefs);
  const aboard = (gs.units['East US Sea Zone'] || [])
    .filter((unit) => unit.type === 'carrier')
    .reduce((sum, unit) => sum + ((unit.aircraft || []).length), 0);
  check('two grouped carriers load 4 fighters', moved.success === true && aboard === 4, { error: moved.error, aboard });
}

{
  const gs = airBoard({ techs: [EXPANDED_CARRIERS], phase: TURN_PHASES.NON_COMBAT_MOVE });
  gs.units['East US'] = [{ type: 'fighter', quantity: 6, owner: 'Americans' }];
  gs.units['East US Sea Zone'] = [{ type: 'carrier', quantity: 2, owner: 'Americans', aircraft: [] }];
  const moved = gs.moveUnits('East US', 'East US Sea Zone', [{ type: 'fighter', quantity: 6 }], unitDefs);
  const aboard = (gs.units['East US Sea Zone'] || [])
    .filter((unit) => unit.type === 'carrier')
    .reduce((sum, unit) => sum + ((unit.aircraft || []).length), 0);
  check('Expanded Carriers loads 6 fighters onto two grouped carriers',
    moved.success === true && aboard === 6, { error: moved.error, aboard });
}

{
  const gs = airBoard({ techs: [], phase: TURN_PHASES.NON_COMBAT_MOVE });
  gs.units['East US'] = [{ type: 'fighter', quantity: 3, owner: 'Americans' }];
  gs.units['East US Sea Zone'] = [{
    type: 'carrier', quantity: 1, owner: 'Americans', id: 'short',
    aircraft: [{ type: 'fighter', owner: 'Americans' }],
  }];
  const dests = sharedMoveDestinations(gs, 'East US', { fighter: 3 }, unitDefs).map((row) => row.name);
  check('NCM dests omit a carrier sea zone that cannot hold the selected fighters',
    !dests.includes('East US Sea Zone'), dests);
}

if (failures) {
  console.error(`\n${failures} check(s) failed`);
  process.exit(1);
}
console.log('\nAll unified.99 combat and fighter checks passed');

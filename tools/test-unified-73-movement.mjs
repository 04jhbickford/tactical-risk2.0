// V2.81.57-unified.73 — two-hop tank blitz, fighter NCM undo, canal path,
// Classic retreat leaves aircraft for non-combat.
// Run: node tools/test-unified-73-movement.mjs

import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { stampAtLeast } from './stamp-at-least.mjs';

globalThis.localStorage ??= { getItem() { return null; }, setItem() {}, removeItem() {} };

function makeEl() {
  const classSet = new Set();
  const el = {
    id: '', className: '', innerHTML: '', style: {}, children: [],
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
globalThis.document ??= {
  documentElement: makeEl(),
  body: makeEl(),
  createElement() { return makeEl(); },
  getElementById() { return null; },
  querySelector() { return null; },
  querySelectorAll() { return []; },
};
globalThis.window ??= globalThis;

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const unitDefs = JSON.parse(readFileSync(join(root, 'data/units.json'), 'utf8'));
const { GAME_VERSION, SCHEMA_VERSION } = await import(pathToFileURL(join(root, 'src/version.js')));
const { GameState, GAME_PHASES, TURN_PHASES } = await import(pathToFileURL(join(root, 'src/state/gameState.js')));
const { canUndoMoveAt } = await import(pathToFileURL(join(root, 'src/state/undoPolicy.js')));
const { moveContinues } = await import(pathToFileURL(join(root, 'src/state/moveUndo.js')));
const { CombatUI } = await import(pathToFileURL(join(root, 'src/ui/combatUI.js')));

let failures = 0;
const check = (label, cond, extra) => {
  if (!cond) {
    failures += 1;
    console.error('FAIL:', label, extra === undefined ? '' : extra);
  } else console.log('ok  :', label);
};

function qty(gs, territory, type, owner = 'usa') {
  return (gs.units[territory] || [])
    .filter((unit) => unit.type === type && unit.owner === owner && !unit.id)
    .reduce((sum, unit) => sum + (Number(unit.quantity) || 0), 0);
}

function tankStack(gs, territory) {
  return (gs.units[territory] || []).find((unit) => unit.type === 'armour' && unit.owner === 'usa' && !unit.id) || null;
}

console.log('=== stamp ===');
{
  const html = readFileSync(join(root, 'index.html'), 'utf8');
  check('display stamp is this release or later than .73', stampAtLeast(GAME_VERSION, 'V2.81.57-unified.73'));
  check('schema stays 12', SCHEMA_VERSION === 12);
  check('stamp is at least .73', stampAtLeast(GAME_VERSION, 'V2.81.57-unified.73'));
  const stampRe = new RegExp(GAME_VERSION.replace(/\./g, '\\.'), 'g');
  check('index.html carries the stamp in meta, css, script, lock',
    (html.match(stampRe) || []).length >= 5
    && html.includes(`name="tr-game-version" content="${GAME_VERSION}"`)
    && html.includes(`window.__TR_GAME_VERSION = '${GAME_VERSION}'`)
    && html.includes(`var LOCKED = '${GAME_VERSION}'`)
    && html.includes(`style.css?v=${GAME_VERSION}`)
    && html.includes(`src/main.js?v=${GAME_VERSION}`));
}

const BLITZ = [
  { name: 'Home', isWater: false, connections: ['Gap', 'Held'] },
  { name: 'Gap', isWater: false, connections: ['Home', 'Front', 'Bend'] },
  { name: 'Front', isWater: false, connections: ['Gap', 'Far'] },
  { name: 'Bend', isWater: false, connections: ['Gap'] },
  { name: 'Far', isWater: false, connections: ['Front'] },
  { name: 'Held', isWater: false, connections: ['Home', 'Past'] },
  { name: 'Past', isWater: false, connections: ['Held'] },
];

function blitzState() {
  const gs = new GameState({ risk: { factions: [] } }, BLITZ, []);
  gs.players = [
    { id: 'usa', name: 'Bastion', isAI: false },
    { id: 'ger', name: 'Germany', isAI: true },
  ];
  gs.currentPlayerIndex = 0;
  gs.phase = GAME_PHASES.PLAYING;
  gs.turnPhase = TURN_PHASES.COMBAT_MOVE;
  gs.playerState = {
    usa: { ipcs: 20, capitalTerritory: 'Home', hasPlacedCapital: true },
    ger: { ipcs: 20, capitalTerritory: 'Front', hasPlacedCapital: true },
  };
  gs.territoryState = {
    Home: { owner: 'usa' },
    Gap: { owner: 'ger' },
    Front: { owner: 'ger' },
    Bend: { owner: 'ger' },
    Far: { owner: 'ger' },
    Held: { owner: 'ger' },
    Past: { owner: 'ger' },
  };
  gs.units = {
    Home: [{ type: 'armour', quantity: 1, owner: 'usa' }],
    Gap: [],
    Front: [],
    Bend: [],
    Far: [],
    Held: [{ type: 'infantry', quantity: 1, owner: 'ger' }],
    Past: [],
  };
  gs.friendlyTerritoriesAtTurnStart = new Set(['Home']);
  gs._notify = () => {};
  gs.autoSave = () => {};
  return gs;
}

console.log('=== G two-hop tank blitz, not only a straight move ===');
{
  const gs = blitzState();
  const first = gs.moveUnits('Home', 'Gap', [{ type: 'armour', quantity: 1 }], unitDefs);
  const stack = tankStack(gs, 'Gap');
  check('the first empty enemy territory is captured',
    first.success === true && gs.getOwner('Gap') === 'usa' && qty(gs, 'Gap', 'armour') === 1,
    first);
  check('the tank still has one movement',
    !!stack && stack.moved !== true && (stack.movementUsed || 0) === 1,
    stack);
  const bent = gs.moveUnits('Gap', 'Bend', [{ type: 'armour', quantity: 1 }], unitDefs);
  check('the second hop captures a territory off the straight line',
    bent.success === true && gs.getOwner('Bend') === 'usa' && qty(gs, 'Bend', 'armour') === 1 && qty(gs, 'Gap', 'armour') === 0,
    bent);
  check('that hop spent the remaining movement',
    (tankStack(gs, 'Bend')?.movementUsed || 0) === 2 && tankStack(gs, 'Bend')?.moved === true);
  const tooFar = blitzState();
  tooFar.moveUnits('Home', 'Gap', [{ type: 'armour', quantity: 1 }], unitDefs);
  const over = tooFar.moveUnits('Gap', 'Far', [{ type: 'armour', quantity: 1 }], unitDefs);
  check('one movement cannot reach two territories further on',
    over.success === false && qty(tooFar, 'Gap', 'armour') === 1 && tooFar.getOwner('Far') === 'ger',
    over);
  const undone = gs.undoLastMove();
  const mid = tankStack(gs, 'Gap');
  check('undo restores the second hop and the movement it spent',
    undone.success === true
    && gs.getOwner('Bend') === 'ger'
    && gs.getOwner('Gap') === 'usa'
    && (mid?.movementUsed || 0) === 1
    && mid?.moved !== true,
    { undone, mid, owner: gs.getOwner('Bend') });
  const undoneFirst = gs.undoLastMove();
  const home = tankStack(gs, 'Home');
  check('undo restores the first hop',
    undoneFirst.success === true
    && gs.getOwner('Gap') === 'ger'
    && qty(gs, 'Home', 'armour') === 1
    && !home?.movementUsed
    && home?.moved !== true,
    { undoneFirst, home });
}

console.log('=== G a defended territory locks the tank ===');
{
  const gs = blitzState();
  const into = gs.moveUnits('Home', 'Held', [{ type: 'armour', quantity: 1 }], unitDefs);
  const stack = tankStack(gs, 'Held');
  check('the tank can enter the defended territory', into.success === true && qty(gs, 'Held', 'armour') === 1, into);
  check('that stack is locked', !!stack && stack.moved === true && (stack.movementUsed || 0) >= 2, stack);
  const next = gs.moveUnits('Held', 'Past', [{ type: 'armour', quantity: 1 }], unitDefs);
  check('it cannot blitz onward', next.success === false && qty(gs, 'Held', 'armour') === 1 && gs.getOwner('Past') === 'ger', next);
  const back = gs.undoLastMove();
  check('undo of the attack restores the unused tank',
    back.success === true && qty(gs, 'Home', 'armour') === 1 && !(tankStack(gs, 'Home')?.movementUsed),
    back);
}

console.log('=== G unpaired mechanized infantry stops on the enemy territory ===');
{
  const gs = blitzState();
  gs.gameOptions = { ...(gs.gameOptions || {}), mechanizedInfantry: true };
  gs.units.Home = [{ type: 'mechanizedInfantry', quantity: 1, owner: 'usa' }];
  const entered = gs.moveUnits('Home', 'Gap', [{ type: 'mechanizedInfantry', quantity: 1 }], unitDefs);
  check('it can capture the empty territory', entered.success === true && gs.getOwner('Gap') === 'usa', entered);
  const onward = gs.moveUnits('Gap', 'Bend', [{ type: 'mechanizedInfantry', quantity: 1 }], unitDefs);
  check('without a tank it cannot take the second hop',
    onward.success === false && qty(gs, 'Gap', 'mechanizedInfantry') === 1 && gs.getOwner('Bend') === 'ger',
    onward);
}

console.log('=== H fighter non-combat undo after combat ===');
{
  const territories = [
    { name: 'Home', isWater: false, connections: ['Battle', 'Base'] },
    { name: 'Battle', isWater: false, connections: ['Home', 'Base'] },
    { name: 'Base', isWater: false, connections: ['Home', 'Battle'] },
  ];
  const gs = new GameState({ risk: { factions: [] } }, territories, []);
  gs.mapId = 'classic';
  gs.players = [
    { id: 'usa', name: 'Bastion', isAI: false },
    { id: 'ger', name: 'Germany', isAI: true },
  ];
  gs.currentPlayerIndex = 0;
  gs.phase = GAME_PHASES.PLAYING;
  gs.turnPhase = TURN_PHASES.COMBAT_MOVE;
  gs.playerState = {
    usa: { ipcs: 20, capitalTerritory: 'Home' },
    ger: { ipcs: 20, capitalTerritory: 'Battle' },
  };
  gs.territoryState = {
    Home: { owner: 'usa' },
    Battle: { owner: 'ger' },
    Base: { owner: 'usa' },
  };
  gs.friendlyTerritoriesAtTurnStart = new Set(['Home', 'Base']);
  gs.units = {
    Home: [{ type: 'fighter', quantity: 1, owner: 'usa' }],
    Battle: [{ type: 'infantry', quantity: 1, owner: 'ger' }],
    Base: [{ type: 'fighter', quantity: 2, owner: 'usa' }],
  };
  gs._unitDefs = unitDefs;
  gs.unitDefs = unitDefs;
  gs._notify = () => {};
  gs.autoSave = () => {};
  const combat = gs.moveUnits('Home', 'Battle', [{ type: 'fighter', quantity: 1 }], unitDefs);
  check('the fighter reaches the battle', combat.success === true, combat);
  gs.nextPhase();
  gs.combatQueue = [];
  gs.raidQueue = [];
  gs.units.Battle = (gs.units.Battle || []).filter((unit) => unit.owner === 'usa');
  gs.nextPhase();
  check('non-combat has started and the combat move is locked',
    gs.turnPhase === TURN_PHASES.NON_COMBAT_MOVE && gs.undoLockMoveCount === 1);
  const ncm = gs.moveUnits('Battle', 'Base', [{ type: 'fighter', quantity: 1 }], unitDefs);
  check('the fighter can fly home in non-combat', ncm.success === true && qty(gs, 'Base', 'fighter') === 3, ncm);
  const combatRow = gs.moveHistory[0];
  const ncmRow = gs.moveHistory[1];
  check('the non-combat row continues the locked combat row',
    moveContinues(ncmRow, combatRow) === true);
  check('only the non-combat row is undoable',
    canUndoMoveAt({
      index: 1,
      turnPhase: gs.turnPhase,
      moveHistoryLength: gs.moveHistory.length,
      undoLockMoveCount: gs.undoLockMoveCount,
    }) === true
    && canUndoMoveAt({
      index: 0,
      turnPhase: gs.turnPhase,
      moveHistoryLength: gs.moveHistory.length,
      undoLockMoveCount: gs.undoLockMoveCount,
    }) === false);
  const undone = gs.undoMoveAt(1);
  check('undo puts that fighter back and leaves the garrison',
    undone.success === true
    && undone.undone === 1
    && qty(gs, 'Battle', 'fighter') === 1
    && qty(gs, 'Base', 'fighter') === 2
    && gs.moveHistory.length === 1
    && gs.moveHistory[0] === combatRow
    && gs.undoLockMoveCount === 1,
    { undone, battle: qty(gs, 'Battle', 'fighter'), base: qty(gs, 'Base', 'fighter'), stacks: gs.units.Base });
}

console.log('=== I retreat does not ask for a landing on either map ===');
{
  const territories = [
    { name: 'Home', isWater: false, connections: ['Battle'] },
    { name: 'Battle', isWater: false, connections: ['Home'] },
  ];
  function landingState(mapId) {
    const gs = new GameState({ risk: { factions: [] } }, territories, []);
    gs.mapId = mapId;
    gs.players = [{ id: 'usa', name: 'Robert007', isAI: false }];
    gs.currentPlayerIndex = 0;
    gs.phase = GAME_PHASES.PLAYING;
    gs.turnPhase = TURN_PHASES.COMBAT;
    gs.playerState = { usa: { ipcs: 20, capitalTerritory: 'Home' } };
    gs.friendlyTerritoriesAtTurnStart = new Set(['Home']);
    gs.territoryState = { Home: { owner: 'usa' }, Battle: { owner: 'usa' } };
    gs.units = {
      Home: [],
      Battle: [{ type: 'fighter', quantity: 2, owner: 'usa', moved: true }],
    };
    gs.airUnitOrigins = { Battle: { fighter: { origin: 'Home', distance: 1, movement: 4 } } };
    gs._notify = () => {};
    return gs;
  }
  function ask(mapId) {
    const gs = landingState(mapId);
    const ui = new CombatUI();
    ui.setGameState(gs);
    ui.setUnitDefs(unitDefs);
    let prompts = 0;
    ui.setOnAirLandingRequired(() => { prompts += 1; });
    ui.currentTerritory = 'Battle';
    ui.combatState = {
      attackers: [{ type: 'fighter', quantity: 2, owner: 'usa' }],
      phase: 'selectCasualties',
      isRetreating: true,
    };
    ui._checkAirLanding();
    return { prompts, phase: ui.combatState.phase, fighters: qty(gs, 'Battle', 'fighter') };
  }
  const classic = ask('classic');
  check('Classic retreat does not open the landing sheet',
    classic.prompts === 0 && classic.phase === 'resolved' && classic.fighters === 2,
    classic);
  const pacific = ask('pacific');
  check('Pacific retreat does not open the landing sheet',
    pacific.prompts === 0 && pacific.phase === 'resolved' && pacific.fighters === 2,
    pacific);
}

console.log('=== J canal path, not only the single step ===');
{
  const zones = [
    { name: 'Carribean Sea Zone', isWater: true, connections: ['West Panama Sea Zone', 'Gulf'] },
    { name: 'West Panama Sea Zone', isWater: true, connections: ['Carribean Sea Zone', 'Peru Sea'] },
    { name: 'Peru Sea', isWater: true, connections: ['West Panama Sea Zone'] },
    { name: 'Gulf', isWater: true, connections: ['Carribean Sea Zone'] },
    { name: 'Panama', isWater: false, connections: [] },
  ];
  function canalState(owner) {
    const gs = new GameState({ risk: { factions: [] } }, zones, []);
    gs.players = [
      { id: 'usa', name: 'Bastion', isAI: false },
      { id: 'ger', name: 'Germany', isAI: true },
    ];
    gs.currentPlayerIndex = 0;
    gs.phase = GAME_PHASES.PLAYING;
    gs.turnPhase = TURN_PHASES.COMBAT_MOVE;
    gs.playerState = { usa: { ipcs: 20, capitalTerritory: 'Panama' }, ger: { ipcs: 20 } };
    gs.territoryState = { Panama: { owner } };
    gs.units = {
      'Carribean Sea Zone': [{ type: 'destroyer', id: 'dd1', owner: 'usa', quantity: 1 }],
      'West Panama Sea Zone': [],
      'Peru Sea': [],
      Gulf: [],
      Panama: [],
    };
    gs._notify = () => {};
    gs.autoSave = () => {};
    return gs;
  }
  const blocked = canalState('ger');
  const slipped = blocked.moveUnits('Carribean Sea Zone', 'Peru Sea', [], unitDefs, { shipIds: ['dd1'] });
  check('an enemy-owned canal blocks Carribean to Peru Sea',
    slipped.success === false
    && (blocked.units['Carribean Sea Zone'] || []).some((unit) => unit.id === 'dd1')
    && !(blocked.units['Peru Sea'] || []).some((unit) => unit.id === 'dd1'),
    slipped);
  const open = canalState('usa');
  const passed = open.moveUnits('Carribean Sea Zone', 'Peru Sea', [], unitDefs, { shipIds: ['dd1'] });
  check('controlling Panama allows that path',
    passed.success === true && (open.units['Peru Sea'] || []).some((unit) => unit.id === 'dd1'),
    passed);
  const around = canalState('ger');
  const gulf = around.moveUnits('Carribean Sea Zone', 'Gulf', [], unitDefs, { shipIds: ['dd1'] });
  check('a path that does not use the canal still moves',
    gulf.success === true && (around.units.Gulf || []).some((unit) => unit.id === 'dd1'),
    gulf);
  const grouped = canalState('ger');
  grouped.units['Carribean Sea Zone'] = [{ type: 'destroyer', quantity: 1, owner: 'usa' }];
  const groupMove = grouped.moveUnits(
    'Carribean Sea Zone', 'Peru Sea', [{ type: 'destroyer', quantity: 1 }], unitDefs,
  );
  check('a grouped ship is refused the same canal path',
    groupMove.success === false && qty(grouped, 'Carribean Sea Zone', 'destroyer') === 1,
    groupMove);
}

if (failures) {
  console.error(`\n${failures} failed`);
  process.exit(1);
}
console.log('\nall unified.73 movement checks passed');

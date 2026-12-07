// V2.81.57-unified.77 — undo paths that should match main, apart from the
// load-flag, cargo-flag, and garrison fixes.
// Run: node tools/test-undo-main-paths.mjs

import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { stampAtLeast } from './stamp-at-least.mjs';

globalThis.localStorage ??= { getItem() { return null; }, setItem() {}, removeItem() {} };

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const unitDefs = JSON.parse(readFileSync(join(root, 'data/units.json'), 'utf8'));
const { GAME_VERSION, SCHEMA_VERSION } = await import(pathToFileURL(join(root, 'src/version.js')));
const { GameState, GAME_PHASES, TURN_PHASES } = await import(pathToFileURL(join(root, 'src/state/gameState.js')));

let failures = 0;
const check = (label, cond, extra) => {
  if (!cond) {
    failures += 1;
    console.error('FAIL:', label, extra === undefined ? '' : extra);
  } else console.log('ok  :', label);
};

function stable(value) {
  if (Array.isArray(value)) return value.map(stable);
  if (value && typeof value === 'object') {
    const out = {};
    for (const key of Object.keys(value).sort()) out[key] = stable(value[key]);
    return out;
  }
  return value;
}

function same(a, b) {
  return JSON.stringify(stable(a)) === JSON.stringify(stable(b));
}

function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

function bodyTally(gs) {
  const tally = {};
  const add = (type, owner, n) => {
    if (!type || n <= 0) return;
    const key = `${owner}:${type}`;
    tally[key] = (tally[key] || 0) + n;
  };
  for (const stacks of Object.values(gs.units || {})) {
    for (const unit of stacks || []) {
      add(unit.type, unit.owner, Number(unit.quantity) || 0);
      for (const item of unit.cargo || []) add(item.type, item.owner, Number(item.quantity) || 1);
      for (const item of unit.aircraft || []) add(item.type, item.owner, Number(item.quantity) || 1);
    }
  }
  return Object.fromEntries(Object.entries(tally).sort(([a], [b]) => a.localeCompare(b)));
}

function purchaseSnap(gs) {
  return (gs.pendingPurchases || []).map((row) => ({
    type: row.type,
    quantity: row.quantity,
    owner: row.owner,
    cost: row.cost,
    territory: row.territory ?? null,
  }));
}

// Movement rules only. A move stamps ledgerId / alsoIds; those are bookkeeping.
function ruleSnap(units) {
  return (units || []).map((unit) => {
    const row = { type: unit.type, owner: unit.owner, quantity: unit.quantity };
    if (Object.prototype.hasOwnProperty.call(unit, 'moved')) row.moved = unit.moved;
    if (Object.prototype.hasOwnProperty.call(unit, 'movementUsed')) row.movementUsed = unit.movementUsed;
    if (unit.id) row.id = unit.id;
    if (Array.isArray(unit.cargo)) {
      row.cargo = unit.cargo.map((item) => {
        const cargo = { type: item?.type, owner: item?.owner };
        if (item && Object.prototype.hasOwnProperty.call(item, 'moved')) cargo.moved = item.moved;
        if (item && Object.prototype.hasOwnProperty.call(item, 'movementUsed')) {
          cargo.movementUsed = item.movementUsed;
        }
        return cargo;
      });
    }
    if (Array.isArray(unit.aircraft)) {
      row.aircraft = unit.aircraft.map((item) => {
        const craft = { type: item?.type, owner: item?.owner };
        if (item && Object.prototype.hasOwnProperty.call(item, 'moved')) craft.moved = item.moved;
        if (item && Object.prototype.hasOwnProperty.call(item, 'movementUsed')) {
          craft.movementUsed = item.movementUsed;
        }
        return craft;
      });
    }
    return row;
  });
}

const LAND = [
  { name: 'Home', isWater: false, connections: ['Field'] },
  { name: 'Field', isWater: false, connections: ['Home'] },
];

function landBoard(turnPhase = TURN_PHASES.NON_COMBAT_MOVE) {
  const gs = new GameState({ risk: { factions: [] } }, LAND, []);
  gs.players = [
    { id: 'uk', name: 'UK', isAI: false },
    { id: 'ger', name: 'Germany', isAI: false },
  ];
  gs.currentPlayerIndex = 0;
  gs.phase = GAME_PHASES.PLAYING;
  gs.turnPhase = turnPhase;
  gs.territoryState = {
    Home: { owner: 'uk' },
    Field: { owner: 'uk' },
  };
  gs.playerState = {
    uk: { ipcs: 40, capitalTerritory: 'Home', hasPlacedCapital: true },
    ger: { ipcs: 20, capitalTerritory: 'Field', hasPlacedCapital: true },
  };
  gs.friendlyTerritoriesAtTurnStart = new Set(['Home', 'Field']);
  gs._notify = () => {};
  gs.autoSave = () => {};
  gs.units = { Home: [], Field: [] };
  return gs;
}

const COAST = [
  { name: 'Coast', isWater: false, connections: ['SeaA'] },
  { name: 'SeaA', isWater: true, connections: ['Coast', 'SeaB'] },
  { name: 'SeaB', isWater: true, connections: ['SeaA', 'Far'] },
  { name: 'Far', isWater: false, connections: ['SeaB'] },
];

function coastBoard(turnPhase = TURN_PHASES.COMBAT_MOVE) {
  const gs = new GameState({ risk: { factions: [] } }, COAST, []);
  gs.players = [
    { id: 'uk', name: 'UK', isAI: false },
    { id: 'ger', name: 'Germany', isAI: false },
  ];
  gs.currentPlayerIndex = 0;
  gs.phase = GAME_PHASES.PLAYING;
  gs.turnPhase = turnPhase;
  gs.territoryState = {
    Coast: { owner: 'uk' },
    Far: { owner: 'ger' },
    SeaA: {},
    SeaB: {},
  };
  gs.playerState = {
    uk: { ipcs: 40, capitalTerritory: 'Coast', hasPlacedCapital: true },
    ger: { ipcs: 20, capitalTerritory: 'Far', hasPlacedCapital: true },
  };
  gs.friendlyTerritoriesAtTurnStart = new Set(['Coast']);
  gs.gameOptions = { ...gs.gameOptions, garrisons: true };
  gs._notify = () => {};
  gs.autoSave = () => {};
  gs.units = { Coast: [], SeaA: [], SeaB: [], Far: [] };
  return gs;
}

console.log('=== stamp ===');
{
  const html = readFileSync(join(root, 'index.html'), 'utf8');
  check('display stamp is this release or later than .77', stampAtLeast(GAME_VERSION, 'V2.81.57-unified.77'));
  check('schema stays 12', SCHEMA_VERSION === 12);
  const stampRe = new RegExp(GAME_VERSION.replace(/\./g, '\\.'), 'g');
  check('index.html carries the stamp in meta, css, script, lock',
    (html.match(stampRe) || []).length >= 5
    && html.includes(`name="tr-game-version" content="${GAME_VERSION}"`)
    && html.includes(`window.__TR_GAME_VERSION = '${GAME_VERSION}'`)
    && html.includes(`var LOCKED = '${GAME_VERSION}'`)
    && html.includes(`style.css?v=${GAME_VERSION}`)
    && html.includes(`src/main.js?v=${GAME_VERSION}`));
}

console.log('=== undo a normal land move ===');
{
  const gs = landBoard();
  gs.units.Home = [
    { type: 'infantry', quantity: 4, owner: 'uk' },
    { type: 'artillery', quantity: 1, owner: 'uk', moved: false, movementUsed: 0 },
  ];
  gs.units.Field = [
    { type: 'infantry', quantity: 2, owner: 'uk' },
  ];
  const beforeHome = ruleSnap(gs.units.Home);
  const beforeField = ruleSnap(gs.units.Field);
  const bodies = bodyTally(gs);
  const ipcs = gs.playerState.uk.ipcs;
  const moved = gs.moveUnits('Home', 'Field', [{ type: 'infantry', quantity: 3 }], unitDefs);
  check('three infantry walk into the friendly territory', moved.success === true, moved);
  const fieldInf = (gs.units.Field || []).filter((unit) => unit.type === 'infantry' && unit.owner === 'uk');
  check('the move lands a separate moved stack beside the units already there',
    fieldInf.some((unit) => unit.moved === true && unit.quantity === 3)
    && fieldInf.some((unit) => !unit.moved && unit.quantity === 2),
    fieldInf);
  const undone = gs.undoLastMove();
  check('land move undo succeeds', undone.success === true, undone);
  check('the home stacks match the pre-move snapshot, including the artillery flags',
    same(beforeHome, ruleSnap(gs.units.Home)), { before: beforeHome, after: ruleSnap(gs.units.Home) });
  check('the units that were already in the destination stay there',
    same(beforeField, ruleSnap(gs.units.Field)), { before: beforeField, after: ruleSnap(gs.units.Field) });
  check('a friendly land move does not change the owner or the treasury',
    gs.getOwner('Home') === 'uk' && gs.getOwner('Field') === 'uk' && gs.playerState.uk.ipcs === ipcs);
  check('land move undo does not duplicate or drop a unit', same(bodies, bodyTally(gs)), {
    before: bodies,
    after: bodyTally(gs),
  });
  check('the undone land move is gone from the history', (gs.moveHistory || []).length === 0);
}

{
  const gs = landBoard();
  gs.units.Home = [
    { type: 'armour', quantity: 2, owner: 'uk', moved: false, movementUsed: 0 },
  ];
  gs.units.Field = [];
  const beforeHome = ruleSnap(gs.units.Home);
  const beforeField = ruleSnap(gs.units.Field);
  const bodies = bodyTally(gs);
  const moved = gs.moveUnits('Home', 'Field', [{ type: 'armour', quantity: 1 }], unitDefs);
  check('one tank spends a movement point', moved.success === true, moved);
  const saved = gs.toJSON();
  const loaded = landBoard();
  loaded.loadFromJSON(saved);
  const undone = loaded.undoLastMove();
  check('undo of the reloaded tank move succeeds', undone.success === true, undone);
  check('the tank stack is back home with its false and zero flags',
    same(beforeHome, ruleSnap(loaded.units.Home)), { before: beforeHome, after: ruleSnap(loaded.units.Home) });
  check('the destination is empty again', same(beforeField, ruleSnap(loaded.units.Field)), ruleSnap(loaded.units.Field));
  check('tank move undo does not duplicate or drop a unit', same(bodies, bodyTally(loaded)), {
    before: bodies,
    after: bodyTally(loaded),
  });
}

console.log('=== undo a purchase ===');
{
  const gs = landBoard(TURN_PHASES.PURCHASE);
  const unitsBefore = clone(gs.units);
  const first = gs.addToPendingPurchases('infantry', unitDefs);
  const second = gs.addToPendingPurchases('artillery', unitDefs);
  const third = gs.addToPendingPurchases('infantry', unitDefs);
  check('infantry, artillery, then another infantry are bought',
    first.success === true && second.success === true && third.success === true,
    { first, second, third, pending: purchaseSnap(gs), ipcs: gs.playerState.uk.ipcs });
  check('the second infantry joins the first entry, so artillery is last',
    same(purchaseSnap(gs), [
      { type: 'infantry', quantity: 2, owner: 'uk', cost: 3, territory: null },
      { type: 'artillery', quantity: 1, owner: 'uk', cost: 4, territory: null },
    ]) && gs.playerState.uk.ipcs === 30,
    { pending: purchaseSnap(gs), ipcs: gs.playerState.uk.ipcs });
  const undoneArtillery = gs.undoLastPurchase(unitDefs);
  check('undo removes the last pending entry and refunds its cost',
    undoneArtillery.success === true
    && gs.playerState.uk.ipcs === 34
    && same(purchaseSnap(gs), [
      { type: 'infantry', quantity: 2, owner: 'uk', cost: 3, territory: null },
    ]),
    { result: undoneArtillery, pending: purchaseSnap(gs), ipcs: gs.playerState.uk.ipcs });
  const undoneOne = gs.undoLastPurchase(unitDefs);
  check('the next undo takes one infantry and refunds 3',
    undoneOne.success === true
    && gs.playerState.uk.ipcs === 37
    && same(purchaseSnap(gs), [
      { type: 'infantry', quantity: 1, owner: 'uk', cost: 3, territory: null },
    ]),
    { result: undoneOne, pending: purchaseSnap(gs), ipcs: gs.playerState.uk.ipcs });
  const undoneLast = gs.undoLastPurchase(unitDefs);
  check('the last infantry refunds the treasury to 40',
    undoneLast.success === true && gs.playerState.uk.ipcs === 40 && purchaseSnap(gs).length === 0,
    { result: undoneLast, pending: purchaseSnap(gs), ipcs: gs.playerState.uk.ipcs });
  const empty = gs.undoLastPurchase(unitDefs);
  check('there is nothing left to undo', empty.success === false, empty);
  const again = gs.addToPendingPurchases('armour', unitDefs);
  gs.turnPhase = TURN_PHASES.COMBAT_MOVE;
  const blocked = gs.undoLastPurchase(unitDefs);
  check('a purchase cannot be undone after the phase has moved on',
    again.success === true
    && blocked.success === false
    && gs.playerState.uk.ipcs === 35
    && same(purchaseSnap(gs), [
      { type: 'armour', quantity: 1, owner: 'uk', cost: 5, territory: null },
    ]),
    { again, blocked, pending: purchaseSnap(gs), ipcs: gs.playerState.uk.ipcs });
  check('purchase undo does not place or remove a unit on the map', same(unitsBefore, gs.units), gs.units);
}

console.log('=== undo an amphibious unload against a defending garrison ===');
{
  const gs = coastBoard();
  gs.units.Far = [
    { type: 'garrison', quantity: 1, owner: 'ger' },
    { type: 'infantry', quantity: 2, owner: 'ger', moved: false, movementUsed: 0 },
  ];
  gs.units.SeaB = [{
    id: 'tr-def',
    type: 'transport',
    quantity: 1,
    owner: 'uk',
    moved: false,
    movementUsed: 0,
    cargo: [
      { type: 'infantry', owner: 'uk', moved: false, movementUsed: 0 },
      { type: 'artillery', owner: 'uk' },
    ],
  }];
  const beforeLand = ruleSnap(gs.units.Far);
  const beforeShip = ruleSnap(gs.units.SeaB);
  const bodies = bodyTally(gs);
  const unloaded = gs.unloadTransport('SeaB', 0, 'Far');
  check('the cargo lands against the garrison', unloaded.success === true, unloaded);
  const landed = (gs.units.Far || []).filter((unit) => unit.owner === 'uk');
  check('the defenders stay and the territory is not taken',
    gs.getOwner('Far') === 'ger'
    && (gs.units.Far || []).some((unit) => unit.type === 'garrison' && unit.owner === 'ger' && unit.quantity === 1)
    && (gs.units.Far || []).some((unit) => (
      unit.type === 'infantry' && unit.owner === 'ger' && unit.quantity === 2
      && unit.moved === false && unit.movementUsed === 0
    ))
    && landed.length === 2
    && landed.every((unit) => unit.moved === true),
    { owner: gs.getOwner('Far'), land: gs.units.Far });
  const undone = gs.undoLastMove();
  check('assault undo succeeds', undone.success === true, undone);
  check('the garrison and the other defenders match the pre-unload snapshot',
    gs.getOwner('Far') === 'ger' && same(beforeLand, ruleSnap(gs.units.Far)),
    { owner: gs.getOwner('Far'), before: beforeLand, after: ruleSnap(gs.units.Far) });
  check('the cargo is back aboard with the same flags',
    same(beforeShip, ruleSnap(gs.units.SeaB)),
    { before: beforeShip, after: ruleSnap(gs.units.SeaB) });
  check('the transport is still in the sea zone it unloaded from',
    (gs.units.SeaB || []).some((unit) => unit.id === 'tr-def')
    && !(gs.units.SeaA || []).some((unit) => unit.id === 'tr-def'));
  check('assault undo does not duplicate or drop a unit', same(bodies, bodyTally(gs)), {
    before: bodies,
    after: bodyTally(gs),
  });
  check('the coast is no longer marked as an amphibious landing',
    !(gs.amphibiousTerritories instanceof Set) || !gs.amphibiousTerritories.has('Far'));
}

console.log(failures === 0 ? '\nALL UNDO MAIN-PATH CHECKS PASS' : `\n${failures} FAILURES`);
process.exit(failures === 0 ? 0 : 1);

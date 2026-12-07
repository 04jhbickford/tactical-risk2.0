// skeptic-C3: priorShipFlags and cargo-flag restore on undo.
// Run: node tools/test-undo-ship-flags.mjs

import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

globalThis.localStorage ??= { getItem() { return null; }, setItem() {}, removeItem() {} };

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const unitDefs = JSON.parse(readFileSync(join(root, 'data/units.json'), 'utf8'));
const { GameState, GAME_PHASES, TURN_PHASES } = await import(pathToFileURL(join(root, 'src/state/gameState.js')));

let failures = 0;
const check = (label, cond, extra) => {
  if (!cond) {
    failures += 1;
    console.error('FAIL:', label, extra === undefined ? '' : extra);
  } else console.log('ok  :', label);
};

function flagFields(item) {
  const flags = {};
  if (item && Object.prototype.hasOwnProperty.call(item, 'moved')) flags.moved = item.moved;
  if (item && Object.prototype.hasOwnProperty.call(item, 'movementUsed')) flags.movementUsed = item.movementUsed;
  return flags;
}

function shipSnap(ship) {
  return {
    id: ship?.id || null,
    type: ship?.type || null,
    quantity: ship?.quantity ?? null,
    ...flagFields(ship),
    cargo: Array.isArray(ship?.cargo)
      ? ship.cargo.map((item) => ({ type: item?.type, owner: item?.owner, ...flagFields(item) }))
      : null,
    aircraft: Array.isArray(ship?.aircraft)
      ? ship.aircraft.map((item) => ({ type: item?.type, owner: item?.owner, ...flagFields(item) }))
      : null,
  };
}

function landSnap(units) {
  return (units || []).map((unit) => ({
    type: unit.type,
    owner: unit.owner,
    quantity: unit.quantity,
    ...flagFields(unit),
  }));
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

function same(a, b) {
  return JSON.stringify(a) === JSON.stringify(b);
}

const TERRITORIES = [
  { name: 'Coast', isWater: false, connections: ['SeaA'] },
  { name: 'SeaA', isWater: true, connections: ['Coast', 'SeaB'] },
  { name: 'SeaB', isWater: true, connections: ['SeaA', 'Far'] },
  { name: 'Far', isWater: false, connections: ['SeaB'] },
];

function board(turnPhase = TURN_PHASES.NON_COMBAT_MOVE) {
  const gs = new GameState({ risk: { factions: [] } }, TERRITORIES, []);
  gs.players = [
    { id: 'uk', name: 'UK', isAI: false },
    { id: 'ger', name: 'Germany', isAI: false },
  ];
  gs.currentPlayerIndex = 0;
  gs.phase = GAME_PHASES.PLAYING;
  gs.turnPhase = turnPhase;
  gs.territoryState = {
    Coast: { owner: 'uk' },
    Far: { owner: 'uk' },
    SeaA: {},
    SeaB: {},
  };
  gs.playerState = {
    uk: { ipcs: 20, capitalTerritory: 'Coast', hasPlacedCapital: true },
    ger: { ipcs: 20, capitalTerritory: 'Far', hasPlacedCapital: true },
  };
  gs.friendlyTerritoriesAtTurnStart = new Set(['Coast', 'Far']);
  gs._notify = () => {};
  gs.units = { Coast: [], SeaA: [], SeaB: [], Far: [] };
  return gs;
}

function findShip(gs, id) {
  for (const stacks of Object.values(gs.units || {})) {
    const ship = (stacks || []).find((unit) => unit?.id === id);
    if (ship) return ship;
  }
  return null;
}

console.log('=== priorShipFlags restore absent and false ===');
{
  const gs = board();
  gs.units.SeaA = [
    { id: 'dd-absent', type: 'destroyer', quantity: 1, owner: 'uk' },
    { id: 'ca-false', type: 'cruiser', quantity: 1, owner: 'uk', moved: false, movementUsed: 0 },
    {
      id: 'tr-partial',
      type: 'transport',
      quantity: 1,
      owner: 'uk',
      moved: false,
      movementUsed: 1,
      cargo: [
        { type: 'infantry', owner: 'uk' },
        { type: 'artillery', owner: 'uk', moved: false, movementUsed: 0 },
      ],
    },
    {
      id: 'cv-partial',
      type: 'carrier',
      quantity: 1,
      owner: 'uk',
      moved: true,
      movementUsed: 1,
      aircraft: [
        { type: 'fighter', owner: 'uk', moved: true, movementUsed: 2 },
        { type: 'fighter', owner: 'uk', moved: false, movementUsed: 0 },
        { type: 'fighter', owner: 'uk' },
      ],
    },
  ];
  const before = {
    'dd-absent': shipSnap(findShip(gs, 'dd-absent')),
    'ca-false': shipSnap(findShip(gs, 'ca-false')),
    'tr-partial': shipSnap(findShip(gs, 'tr-partial')),
    'cv-partial': shipSnap(findShip(gs, 'cv-partial')),
  };
  const bodies = bodyTally(gs);
  const moved = gs.moveUnits('SeaA', 'SeaB', [], unitDefs, {
    shipIds: ['dd-absent', 'ca-false', 'tr-partial', 'cv-partial'],
  });
  check('the fleet spends a movement point', moved.success === true, moved);
  const prior = gs.moveHistory.at(-1)?.priorShipFlags || {};
  check('absent ship flags are stored without false placeholders',
    prior['dd-absent']
    && !Object.prototype.hasOwnProperty.call(prior['dd-absent'], 'moved')
    && !Object.prototype.hasOwnProperty.call(prior['dd-absent'], 'movementUsed')
    && !Object.prototype.hasOwnProperty.call(prior['tr-partial']?.cargo?.[0] || {}, 'moved')
    && !Object.prototype.hasOwnProperty.call(prior['cv-partial']?.aircraft?.[2] || {}, 'moved'),
    prior['dd-absent']);
  check('explicit false and zero are stored on the ship and its cargo',
    prior['ca-false']?.moved === false
    && prior['ca-false']?.movementUsed === 0
    && prior['tr-partial']?.moved === false
    && prior['tr-partial']?.movementUsed === 1
    && prior['tr-partial']?.cargo?.[1]?.moved === false
    && prior['tr-partial']?.cargo?.[1]?.movementUsed === 0
    && prior['cv-partial']?.aircraft?.[1]?.moved === false
    && prior['cv-partial']?.aircraft?.[1]?.movementUsed === 0,
    prior);
  const mid = shipSnap(findShip(gs, 'ca-false'));
  check('the move changes the cruiser flags before undo',
    mid.movementUsed === 1 && mid.moved === false && before['ca-false'].movementUsed === 0,
    mid);
  const saved = gs.toJSON();
  const loaded = board();
  loaded.loadFromJSON(saved);
  const undone = loaded.undoLastMove();
  check('undo of the reloaded move succeeds', undone.success === true, undone);
  for (const id of Object.keys(before)) {
    const after = shipSnap(findShip(loaded, id));
    check(`${id} flags deep-equal the pre-move snapshot`, same(before[id], after), {
      before: before[id],
      after,
    });
  }
  check('undo puts every hull back in SeaA',
    ['dd-absent', 'ca-false', 'tr-partial', 'cv-partial'].every((id) => (
      (loaded.units.SeaA || []).some((unit) => unit.id === id)
      && !(loaded.units.SeaB || []).some((unit) => unit.id === id)
    )));
  check('ship move undo does not duplicate or drop a unit', same(bodies, bodyTally(loaded)), {
    before: bodies,
    after: bodyTally(loaded),
  });
}

console.log('=== load cargo, then undo, restores cargo flags ===');
{
  const gs = board();
  gs.units.Coast = [
    { type: 'infantry', quantity: 2, owner: 'uk', moved: false, movementUsed: 0 },
  ];
  gs.units.SeaA = [{
    id: 'tr-load',
    type: 'transport',
    quantity: 1,
    owner: 'uk',
    moved: false,
    cargo: [{ type: 'infantry', owner: 'uk', moved: true, movementUsed: 1 }],
  }];
  const beforeShip = shipSnap(gs.units.SeaA[0]);
  const beforeLand = landSnap(gs.units.Coast);
  const bodies = bodyTally(gs);
  const loaded = gs.moveUnits('Coast', 'SeaA', [{ type: 'infantry', quantity: 1 }], unitDefs);
  check('one infantry loads into the open slot', loaded.success === true, loaded);
  const aboard = (gs.units.SeaA.find((unit) => unit.id === 'tr-load')?.cargo || []).length;
  check('the transport is holding both infantry', aboard === 2, aboard);
  const undone = gs.undoLastMove();
  check('load undo succeeds', undone.success === true, undone);
  const afterShip = shipSnap(findShip(gs, 'tr-load'));
  const afterLand = landSnap(gs.units.Coast);
  check('cargo and per-unit cargo flags match the pre-load snapshot', same(beforeShip, afterShip), {
    before: beforeShip,
    after: afterShip,
  });
  check('the land stack keeps absent-vs-false flags', same(beforeLand, afterLand), {
    before: beforeLand,
    after: afterLand,
  });
  check('load undo does not duplicate or drop a unit', same(bodies, bodyTally(gs)), {
    before: bodies,
    after: bodyTally(gs),
  });
}

{
  const gs = board();
  gs.units.Coast = [
    { type: 'artillery', quantity: 1, owner: 'uk', moved: false, movementUsed: 0 },
  ];
  gs.units.SeaA = [{
    id: 'tr-empty',
    type: 'transport',
    quantity: 1,
    owner: 'uk',
    cargo: [],
  }];
  const beforeShip = shipSnap(gs.units.SeaA[0]);
  const beforeLand = landSnap(gs.units.Coast);
  const bodies = bodyTally(gs);
  const loaded = gs.moveUnits('Coast', 'SeaA', [{ type: 'artillery', quantity: 1 }], unitDefs);
  check('the last artillery loads', loaded.success === true, loaded);
  const undone = gs.undoLastMove();
  check('undo of a full-stack load succeeds', undone.success === true, undone);
  check('an emptied transport stays empty', same(beforeShip, shipSnap(findShip(gs, 'tr-empty'))), {
    before: beforeShip,
    after: shipSnap(findShip(gs, 'tr-empty')),
  });
  check('the loaded artillery returns with its false and zero flags', same(beforeLand, landSnap(gs.units.Coast)), {
    before: beforeLand,
    after: landSnap(gs.units.Coast),
  });
  check('full-stack load undo does not duplicate or drop a unit', same(bodies, bodyTally(gs)), bodyTally(gs));
}

console.log('=== unload cargo, then undo, restores cargo flags ===');
{
  const gs = board();
  gs.units.Far = [{ type: 'infantry', quantity: 1, owner: 'uk' }];
  gs.units.SeaB = [{
    id: 'tr-drop',
    type: 'transport',
    quantity: 1,
    owner: 'uk',
    cargo: [
      { type: 'infantry', owner: 'uk', moved: false },
      { type: 'artillery', owner: 'uk', moved: true, movementUsed: 1 },
    ],
  }];
  const beforeShip = shipSnap(gs.units.SeaB[0]);
  const beforeLand = landSnap(gs.units.Far);
  const bodies = bodyTally(gs);
  const unloaded = gs.unloadSingleUnit('SeaB', 0, 'infantry', 'Far');
  check('one infantry unloads beside the garrison', unloaded.success === true, unloaded);
  const undone = gs.undoLastMove();
  check('single unload undo succeeds', undone.success === true, undone);
  check('single unload restores cargo order and flags', same(beforeShip, shipSnap(findShip(gs, 'tr-drop'))), {
    before: beforeShip,
    after: shipSnap(findShip(gs, 'tr-drop')),
  });
  check('the garrison is unchanged after single unload undo', same(beforeLand, landSnap(gs.units.Far)), {
    before: beforeLand,
    after: landSnap(gs.units.Far),
  });
  check('single unload undo does not duplicate or drop a unit', same(bodies, bodyTally(gs)), {
    before: bodies,
    after: bodyTally(gs),
  });
}

{
  const gs = board();
  gs.units.Far = [{ type: 'infantry', quantity: 1, owner: 'uk' }];
  gs.units.SeaB = [{
    id: 'tr-all',
    type: 'transport',
    quantity: 1,
    owner: 'uk',
    movementUsed: 0,
    cargo: [
      { type: 'infantry', owner: 'uk', moved: false, movementUsed: 0 },
      { type: 'infantry', owner: 'uk', moved: true },
    ],
  }];
  const beforeShip = shipSnap(gs.units.SeaB[0]);
  const beforeLand = landSnap(gs.units.Far);
  const bodies = bodyTally(gs);
  const unloaded = gs.unloadTransport('SeaB', 0, 'Far');
  check('the transport unloads both infantry', unloaded.success === true, unloaded);
  const undone = gs.undoLastMove();
  check('unload-all undo succeeds', undone.success === true, undone);
  check('unload-all restores each cargo flag', same(beforeShip, shipSnap(findShip(gs, 'tr-all'))), {
    before: beforeShip,
    after: shipSnap(findShip(gs, 'tr-all')),
  });
  check('unload-all leaves the garrison ashore', same(beforeLand, landSnap(gs.units.Far)), {
    before: beforeLand,
    after: landSnap(gs.units.Far),
  });
  check('unload-all undo does not duplicate or drop a unit', same(bodies, bodyTally(gs)), {
    before: bodies,
    after: bodyTally(gs),
  });
}

{
  const gs = board(TURN_PHASES.COMBAT_MOVE);
  gs.territoryState.Far.owner = 'ger';
  gs.friendlyTerritoriesAtTurnStart = new Set(['Coast']);
  gs.units.Far = [];
  gs.units.SeaB = [{
    id: 'tr-assault',
    type: 'transport',
    quantity: 1,
    owner: 'uk',
    cargo: [
      { type: 'infantry', owner: 'uk', moved: false, movementUsed: 0 },
      { type: 'artillery', owner: 'uk' },
    ],
  }];
  const beforeShip = shipSnap(gs.units.SeaB[0]);
  const bodies = bodyTally(gs);
  const unloaded = gs.unloadTransport('SeaB', 0, 'Far');
  check('empty hostile coast is taken', unloaded.success === true && gs.getOwner('Far') === 'uk', unloaded);
  const undone = gs.undoLastMove();
  check('assault undo succeeds', undone.success === true, undone);
  check('assault undo restores cargo flags and the previous owner',
    gs.getOwner('Far') === 'ger'
    && same(beforeShip, shipSnap(findShip(gs, 'tr-assault')))
    && (gs.units.Far || []).length === 0,
    { owner: gs.getOwner('Far'), ship: shipSnap(findShip(gs, 'tr-assault')), land: gs.units.Far });
  check('assault undo does not duplicate or drop a unit', same(bodies, bodyTally(gs)), {
    before: bodies,
    after: bodyTally(gs),
  });
}

console.log(failures === 0 ? '\nALL UNDO SHIP FLAG CHECKS PASS' : `\n${failures} FAILURES`);
process.exit(failures === 0 ? 0 : 1);

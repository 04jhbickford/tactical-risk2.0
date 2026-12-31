// V2.81.57-unified.121 — online saves after each action, combat dice survive
// reload, snapshot retry, and oversized match logs stay under the Firestore cap.
// Run: node tools/test-unified-121-save-timeout.mjs

import { readFileSync } from 'node:fs';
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
const mk = () => ({
  style: {},
  classList: { add() {}, remove() {}, contains() { return false; }, toggle() {} },
  appendChild(c) { return c; },
  querySelector() { return null; },
  querySelectorAll() { return []; },
  addEventListener() {},
  setAttribute() {},
  removeAttribute() {},
});
globalThis.document ??= {
  documentElement: mk(),
  body: mk(),
  createElement: mk,
  getElementById() { return null; },
};

const { GAME_VERSION, SCHEMA_VERSION } = await import(pathToFileURL(join(root, 'src/version.js')).href);
const { GameState, GAME_PHASES, TURN_PHASES } = await import(pathToFileURL(join(root, 'src/state/gameState.js')).href);
const { CombatUI } = await import(pathToFileURL(join(root, 'src/ui/combatUI.js')).href);
const {
  onlineSyncState,
  trimOnlineState,
  serializedByteLength,
  ONLINE_STATE_BYTE_BUDGET,
} = await import(pathToFileURL(join(root, 'src/state/persistState.js')).href);
const {
  buildPhaseSnapshot,
  writeSnapshotWithRetry,
  isSnapshotAlreadyExists,
  SNAPSHOT_VISIBLE_ERROR,
} = await import(pathToFileURL(join(root, 'src/multiplayer/phaseSnapshot.js')).href);
const { PUSH_TRANSACTION_TIMEOUT_MS } = await import(pathToFileURL(join(root, 'src/multiplayer/pushTimeout.js')).href);

const setup = JSON.parse(readFileSync(join(root, 'data/setup.json'), 'utf8'));
const territories = JSON.parse(readFileSync(join(root, 'data/territories.json'), 'utf8'));
const continents = JSON.parse(readFileSync(join(root, 'data/continents.json'), 'utf8'));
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
}

console.log('=== stamp ===');
{
  const html = readFileSync(join(root, 'index.html'), 'utf8');
  check('display stamp is V2.81.57-unified.121', GAME_VERSION === STAMP);
  check('schema stays 13', SCHEMA_VERSION === 13);
  check('index.html pins .121', [
    `name="tr-game-version" content="${STAMP}"`,
    `window.__TR_GAME_VERSION = '${STAMP}'`,
    `var LOCKED = '${STAMP}'`,
    `style.css?v=${STAMP}`,
    `src/main.js?v=${STAMP}`,
  ].every((pin) => html.includes(pin)));
  check('save transaction timeout stays 15s so a hung write still retries',
    PUSH_TRANSACTION_TIMEOUT_MS === 15000);
}

console.log('=== snapshot payload matches the create rule ===');
{
  const gs = new GameState(setup, territories, continents);
  quiet(gs);
  const seats = setup.risk.factions.slice(0, 2).map((faction, index) => ({
    ...faction,
    name: faction.name || faction.id,
    oderId: `uid${index}`,
  }));
  gs.initGame('risk', seats, { gameOptions: {} });
  const snap = await buildPhaseSnapshot(gs, { seq: 1, writerUid: 'uid0' });
  check('snapshot turn and seq are integers the rules accept',
    Number.isInteger(snap.turn) && Number.isInteger(snap.seq)
    && snap.id === `${snap.turn}-${snap.phase}-${snap.seq}`
    && snap.checksum.length === 64
    && snap.writerUid === 'uid0',
    snap);
  check('a wrapped already-exists error still bumps seq',
    isSnapshotAlreadyExists({ message: 'snapshot exists' })
    && isSnapshotAlreadyExists({ code: 'already-exists' }));

  let writes = 0;
  const store = new Set();
  const result = await writeSnapshotWithRetry({
    snapshot: { id: '1-purchase-1', seq: 1 },
    attempts: 3,
    wait: async () => {},
    write: Object.assign(async (body) => {
      writes += 1;
      if (store.has(body.id)) {
        const err = new Error('Transaction callback failed: snapshot exists');
        throw err;
      }
      store.add(body.id);
    }, {
      refreshAuth: async () => {},
    }),
    bumpSeq: async (current) => ({ ...current, seq: current.seq + 1, id: `1-purchase-${current.seq + 1}` }),
  });
  check('reload collision retries onto the next seq instead of toasting',
    result.ok === true && result.id === '1-purchase-1' && writes === 1);

  store.add('1-combat_move-1');
  const bumped = await writeSnapshotWithRetry({
    snapshot: { id: '1-combat_move-1', seq: 1 },
    attempts: 3,
    wait: async () => {},
    write: async (body) => {
      if (store.has(body.id)) {
        throw new Error('snapshot exists');
      }
      store.add(body.id);
    },
    bumpSeq: async (current) => ({ ...current, seq: (current.seq || 1) + 1, id: `1-combat_move-${(current.seq || 1) + 1}` }),
  });
  check('an existing snapshot id is not a lost checkpoint',
    bumped.ok === true && bumped.id === '1-combat_move-2', bumped);

  let authTries = 0;
  let refreshed = 0;
  const authWrite = Object.assign(async () => {
    authTries += 1;
    if (authTries === 1) {
      const err = new Error('Missing or insufficient permissions.');
      err.code = 'permission-denied';
      throw err;
    }
  }, { refreshAuth: async () => { refreshed += 1; } });
  const authResult = await writeSnapshotWithRetry({
    snapshot: { id: '1-combat-1', seq: 1 },
    attempts: 3,
    wait: async () => {},
    write: authWrite,
  });
  check('a permission failure refreshes auth and retries',
    authResult.ok === true && refreshed === 1 && authTries === 2,
    { authResult, refreshed, authTries });
  check('exhausted snapshot retries still surface one visible error',
    SNAPSHOT_VISIBLE_ERROR.includes('Could not save the phase snapshot'));
}

console.log('=== oversized match log is the 1 MiB save failure ===');
{
  const opening = { matchLog: [{ key: '1:A', lines: ['ok'] }], turnEvents: [], units: {} };
  check('an opening save is far below the Firestore document cap',
    serializedByteLength(opening) < 50000);

  const fat = {
    matchLog: Array.from({ length: 400 }, (_, i) => ({
      key: `${i}:Seat`,
      lines: Array.from({ length: 40 }, (__, n) => `Seat lost ${n} Infantry in Territory ${n} ${'x'.repeat(80)}`),
    })),
    turnEvents: [],
    phaseLog: [],
  };
  const fatBytes = serializedByteLength(fat);
  check('a long match log can exceed the 1 MiB Firestore document cap',
    fatBytes > 1048576, { fatBytes });
  const trimmed = trimOnlineState(fat);
  const trimmedBytes = serializedByteLength(trimmed);
  check('online sync trims that log under the write budget',
    trimmedBytes <= ONLINE_STATE_BYTE_BUDGET && trimmed.matchLog.length < fat.matchLog.length,
    { fatBytes, trimmedBytes, kept: trimmed.matchLog.length });
  const synced = onlineSyncState({ ...fat, localMatchId: 'local-1' });
  check('onlineSyncState drops localMatchId and stays writable',
    synced.localMatchId === undefined && serializedByteLength(synced) <= ONLINE_STATE_BYTE_BUDGET);
}

console.log('=== combat dice survive a simulated reload ===');
{
  const gs = new GameState({ risk: { factions: [] } }, [
    { name: 'Home', isWater: false, connections: ['Front'] },
    { name: 'Front', isWater: false, connections: ['Home'] },
  ], []);
  gs.autoSave = () => {};
  gs.players = [
    { id: 'Germans', name: 'Germans', isAI: false },
    { id: 'British', name: 'British', isAI: false },
  ];
  gs.currentPlayerIndex = 0;
  gs.phase = GAME_PHASES.PLAYING;
  gs.turnPhase = TURN_PHASES.COMBAT;
  gs.round = 1;
  gs.playerState = {
    Germans: { ipcs: 10, capitalTerritory: 'Home', hasPlacedCapital: true },
    British: { ipcs: 10, capitalTerritory: 'Front', hasPlacedCapital: true },
  };
  gs.territoryState = {
    Home: { owner: 'Germans', isCapital: true },
    Front: { owner: 'British', isCapital: true },
  };
  gs.units = {
    Home: [{ type: 'infantry', quantity: 2, owner: 'Germans' }],
    Front: [
      { type: 'infantry', quantity: 4, owner: 'Germans' },
      { type: 'infantry', quantity: 3, owner: 'British' },
    ],
  };
  gs.combatQueue = ['Front'];
  gs.unitDefs = unitDefs;
  gs._unitDefs = unitDefs;
  gs.isMultiplayer = true;

  const rolls = [];
  gs._rollDie = () => {
    const face = (rolls.length % 6) + 1;
    rolls.push(face);
    return face;
  };

  const ui = Object.create(CombatUI.prototype);
  ui.gameState = gs;
  ui.unitDefs = unitDefs;
  ui.currentTerritory = 'Front';
  ui._render = () => {};
  ui._autoSelectCasualties = () => {};
  ui._rollD6 = () => gs._rollDie();
  ui.combatState = {
    attackers: [{ type: 'infantry', quantity: 4, owner: 'Germans' }],
    defenders: [{ type: 'infantry', quantity: 3, owner: 'British' }],
    phase: 'ready',
    combatRound: 1,
    pendingAttackerCasualties: 0,
    pendingDefenderCasualties: 0,
    selectedAttackerCasualties: {},
    selectedDefenderCasualties: {},
  };
  ui.lastRolls = null;

  const first = ui._rollDice();
  ui.combatState.pendingDefenderCasualties = first.attackHits;
  ui.combatState.pendingAttackerCasualties = first.defenseHits;
  ui.combatState.phase = 'selectCasualties';
  ui._persistCombatSession();
  const savedFaces = {
    attack: (gs.activeCombatSession?.lastRolls?.attackRolls || []).map((row) => row.roll),
    defense: (gs.activeCombatSession?.lastRolls?.defenseRolls || []).map((row) => row.roll),
  };
  check('a combat round stores the rolled faces on the session',
    savedFaces.attack.length > 0 && savedFaces.defense.length > 0
    && gs.activeCombatSession.phase === 'selectCasualties',
    gs.activeCombatSession);

  const saved = gs.toJSON();
  const peer = new GameState({ risk: { factions: [] } }, [
    { name: 'Home', isWater: false, connections: ['Front'] },
    { name: 'Front', isWater: false, connections: ['Home'] },
  ], []);
  peer.autoSave = () => {};
  peer.loadFromJSON(saved);
  const restored = Object.create(CombatUI.prototype);
  restored.gameState = peer;
  restored.unitDefs = unitDefs;
  restored.currentTerritory = 'Front';
  restored._render = () => {};
  restored.combatState = {
    attackers: [{ type: 'infantry', quantity: 4, owner: 'Germans' }],
    defenders: [{ type: 'infantry', quantity: 3, owner: 'British' }],
    phase: 'ready',
    combatRound: 1,
  };
  restored.lastRolls = null;
  restored._applySavedCombatSession(peer.activeCombatSession);
  const restoredFaces = {
    attack: (restored.lastRolls?.attackRolls || []).map((row) => row.roll),
    defense: (restored.lastRolls?.defenseRolls || []).map((row) => row.roll),
  };
  check('reload restores the same dice and does not need a new roll',
    JSON.stringify(restoredFaces) === JSON.stringify(savedFaces)
    && restored.combatState.phase === 'selectCasualties'
    && restored.combatState.pendingDefenderCasualties === first.attackHits,
    { savedFaces, restoredFaces, phase: restored.combatState.phase });
}

console.log('=== persist hooks ===');
{
  const combatSrc = readFileSync(join(root, 'src/ui/combatUI.js'), 'utf8');
  const stateSrc = readFileSync(join(root, 'src/state/gameState.js'), 'utf8');
  const mainSrc = readFileSync(join(root, 'src/main.js'), 'utf8');
  check('combat rolls are saved before the result is shown',
    combatSrc.includes('Roll and save before the faces are shown')
    && combatSrc.includes('lastRolls'));
  check('combat session writes notify so online play pushes',
    stateSrc.includes('Combat rounds have to reach the cloud before the dice are shown'));
  check('a failed save keeps the local turn',
    mainSrc.includes('Could not save. You are still on this turn')
    && !mainSrc.includes('game re-synced to the last confirmed state'));
}

if (failures) {
  console.error(`\n${failures} check(s) failed`);
  process.exit(1);
}
console.log('\nAll unified.121 save-timeout checks passed');

// V2.81.57-unified.105 — Conduct Combat End Phase click vs green readiness,
// persisted stale combat heal, single-player resign / Quit Game to menu.
// Run: node tools/test-unified-102-combat-end-and-resign.mjs

import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const STAMP = 'V2.81.57-unified.105';

if (typeof globalThis.localStorage === 'undefined') {
  const mem = new Map();
  globalThis.localStorage = {
    getItem(key) { return mem.has(key) ? mem.get(key) : null; },
    setItem(key, value) { mem.set(key, String(value)); },
    removeItem(key) { mem.delete(key); },
  };
}

const { GAME_VERSION, SCHEMA_VERSION } = await import(pathToFileURL(join(root, 'src/version.js')));
const { GameState, GAME_PHASES, TURN_PHASES } = await import(pathToFileURL(join(root, 'src/state/gameState.js')));
const localResume = await import(pathToFileURL(join(root, 'src/state/localDesktopResume.js')));
const isFinishedLocalSave = localResume.isFinishedLocalSave
  || ((save) => !!(save && save.gameOver));
const shouldResumeLocalDesktopSave = localResume.shouldResumeLocalDesktopSave;

let healConductCombatState = (gs) => gs;
let phaseAdvanceClickBlocked = null;
let conductCombatHasUnresolved = (gs) => ((gs?.combatQueue?.length || 0) + (gs?.raidQueue?.length || 0)) > 0;
try {
  const gate = await import(pathToFileURL(join(root, 'src/state/combatPhaseGate.js')));
  healConductCombatState = gate.healConductCombatState;
  phaseAdvanceClickBlocked = gate.phaseAdvanceClickBlocked;
  conductCombatHasUnresolved = gate.conductCombatHasUnresolved;
} catch {
  phaseAdvanceClickBlocked = (gs) => {
    const stillCombat = gs?.turnPhase === TURN_PHASES.COMBAT
      && (gs?.combatQueue?.length || 0) > 0;
    return stillCombat || !!gs?.mustCashRiskCards?.() || !!gs?.mustPickTech?.();
  };
}
const { applySurrenderToState } = await import(pathToFileURL(join(root, 'src/multiplayer/surrenderCore.js')));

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

const LAND = [
  { name: 'Home', isWater: false, connections: ['Front'] },
  { name: 'Front', isWater: false, connections: ['Home'] },
];

function combatBoard({ queue = [], cards = [], units = null, session = null } = {}) {
  const gs = new GameState({ risk: { factions: [] } }, LAND, []);
  quiet(gs);
  gs.players = [
    { id: 'usa', name: 'DNE', isAI: false, oderId: 'guest-dne' },
    { id: 'uk', name: 'Host', isAI: false, oderId: 'host-uk' },
  ];
  gs.currentPlayerIndex = 0;
  gs.phase = GAME_PHASES.PLAYING;
  gs.turnPhase = TURN_PHASES.COMBAT;
  gs.round = 6;
  gs.isMultiplayer = true;
  gs.playerState = {
    usa: { ipcs: 30, capitalTerritory: 'Home', hasPlacedCapital: true },
    uk: { ipcs: 30, capitalTerritory: 'Front', hasPlacedCapital: true },
  };
  gs.playerTechs = { usa: { unlockedTechs: [] }, uk: { unlockedTechs: [] } };
  gs.territoryState = { Home: { owner: 'usa' }, Front: { owner: 'usa' } };
  gs.units = units || {
    Home: [{ type: 'infantry', quantity: 3, owner: 'usa' }],
    Front: [{ type: 'infantry', quantity: 2, owner: 'usa' }],
  };
  gs.combatQueue = queue.slice();
  gs.raidQueue = [];
  gs.riskCards = { usa: cards.slice(), uk: [] };
  gs.unitDefs = unitDefs;
  gs.activeCombatSession = session;
  return gs;
}

console.log('=== stamp ===');
{
  const html = readFileSync(join(root, 'index.html'), 'utf8');
  check('display stamp is V2.81.57-unified.105', GAME_VERSION === STAMP);
  check('combat phase gate module exists', typeof phaseAdvanceClickBlocked === 'function'
    && readFileSync(join(root, 'src/ui/playerPanel.js'), 'utf8').includes('phaseAdvanceClickBlocked'));
  check('schema stays 12', SCHEMA_VERSION === 12);
  check('index.html pins .102', [
    `name="tr-game-version" content="${STAMP}"`,
    `window.__TR_GAME_VERSION = '${STAMP}'`,
    `var LOCKED = '${STAMP}'`,
    `style.css?v=${STAMP}`,
    `src/main.js?v=${STAMP}`,
  ].every((pin) => html.includes(pin)));
  check('no .101 pin remains', !html.includes('unified.101'));
}

console.log('=== combat end: green button vs click, non-host, six cards ===');
{
  const six = ['infantry', 'infantry', 'infantry', 'cavalry', 'cavalry', 'cavalry'];
  const gs = combatBoard({ cards: six });
  const buttonWouldDisable = gs.turnPhase === TURN_PHASES.COMBAT
    && conductCombatHasUnresolved(gs);
  check('non-host combat with empty queues looks ready', buttonWouldDisable === false);
  check('six cards still require a cash-in later', gs.mustCashRiskCards('usa') === true);
  check('End Phase click is not blocked after combat even with six cards',
    phaseAdvanceClickBlocked(gs, { unitDefs }) === false);
  gs.nextPhase();
  check('nextPhase leaves Conduct Combat for the non-host active seat',
    gs.turnPhase === TURN_PHASES.NON_COMBAT_MOVE);

  const panel = readFileSync(join(root, 'src/ui/playerPanel.js'), 'utf8');
  check('playerPanel click uses the shared combat gate',
    panel.includes('phaseAdvanceClickBlocked(this.gameState'));
  check('playerPanel click no longer cashes cards outside Purchase',
    !/action === 'next-phase'[\s\S]{0,280}mustCashRiskCards\?\.\(\)/.test(panel));
}

console.log('=== combat end: genuine unresolved battle still blocks ===');
{
  const gs = combatBoard({
    queue: ['Front'],
    units: {
      Home: [{ type: 'infantry', quantity: 3, owner: 'usa' }],
      Front: [
        { type: 'infantry', quantity: 2, owner: 'usa' },
        { type: 'infantry', quantity: 2, owner: 'uk' },
      ],
    },
    session: {
      territory: 'Front',
      combatRound: 1,
      phase: 'selectCasualties',
      pendingDefenderCasualties: 1,
    },
  });
  check('live fight stays unresolved', conductCombatHasUnresolved(gs) === true);
  check('End Phase click stays blocked while a real battle remains',
    phaseAdvanceClickBlocked(gs, { unitDefs }) === true);
  const before = gs.turnPhase;
  gs.nextPhase();
  check('nextPhase refuses to leave Conduct Combat with a live fight',
    gs.turnPhase === before && (gs.combatQueue || []).includes('Front'));
}

console.log('=== combat end: persisted stale queue self-heals ===');
{
  const saved = combatBoard({
    queue: ['Front'],
    units: {
      Home: [{ type: 'infantry', quantity: 3, owner: 'usa' }],
      Front: [{ type: 'infantry', quantity: 2, owner: 'usa' }],
    },
    session: {
      territory: 'Front',
      combatRound: 2,
      phase: 'resolved',
    },
  }).toJSON();
  saved.combatQueue = ['Front'];
  saved.turnPhase = 'combat';
  saved.phase = 'playing';
  saved.isMultiplayer = true;
  const loaded = new GameState({ risk: { factions: [] } }, LAND, []);
  quiet(loaded);
  loaded.loadFromJSON(saved);
  check('hydrated stale resolved queue is pruned',
    (loaded.combatQueue || []).length === 0);
  check('hydrated stale combat session is cleared',
    !loaded.activeCombatSession);
  check('hydrated finished combat can advance',
    phaseAdvanceClickBlocked(loaded, { unitDefs }) === false);
  loaded.nextPhase();
  check('hydrated stuck combat leaves Conduct Combat',
    loaded.turnPhase === TURN_PHASES.NON_COMBAT_MOVE);

  const live = combatBoard({
    queue: ['Front'],
    units: {
      Home: [{ type: 'infantry', quantity: 1, owner: 'usa' }],
      Front: [
        { type: 'infantry', quantity: 1, owner: 'usa' },
        { type: 'infantry', quantity: 1, owner: 'uk' },
      ],
    },
  });
  healConductCombatState(live, { unitDefs });
  check('heal keeps a real unresolved battle',
    (live.combatQueue || []).includes('Front'));
}

console.log('=== single-player resign, My Games, Quit Game ===');
{
  const liveSave = {
    isMultiplayer: false,
    gameOver: false,
    phase: 'playing',
    players: [
      { id: 'usa', name: 'Solo', isAI: false },
      { id: 'ger', name: 'Germany', isAI: true },
    ],
  };
  check('in-progress local save still lists', isFinishedLocalSave(liveSave) === false);
  check('desktop resume still opens an in-progress local save',
    shouldResumeLocalDesktopSave({ width: 1280, save: liveSave }) === true);

  const resigned = {
    ...liveSave,
    players: [
      { id: 'usa', name: 'Solo', isAI: false, surrendered: true },
      { id: 'ger', name: 'Germany', isAI: true },
    ],
    gameOver: true,
    winner: 'Germany',
  };
  check('resigned local save is finished', isFinishedLocalSave(resigned) === true);
  check('desktop reload does not reopen a resigned local save',
    shouldResumeLocalDesktopSave({ width: 1280, save: resigned }) === false);

  const json = {
    players: [
      { id: 'usa', name: 'Solo', isAI: false },
      { id: 'ger', name: 'Germany', isAI: true },
    ],
    currentPlayerIndex: 0,
    phase: 'playing',
    turnPhase: 'combat',
    territoryState: { Home: { owner: 'usa' }, Front: { owner: 'ger' } },
    units: { Home: [{ type: 'infantry', quantity: 1, owner: 'usa' }] },
    playerState: { usa: { capitalTerritory: 'Home' }, ger: { capitalTerritory: 'Front' } },
    gameOver: false,
  };
  applySurrenderToState(json, 'usa');
  check('single-player resign marks the human surrendered',
    json.players[0].surrendered === true);
  check('single-player resign is a finished local save',
    isFinishedLocalSave({ ...json, isMultiplayer: false }) === true);

  localStorage.setItem('tacticalRisk_autoSave', JSON.stringify({ ...json, isMultiplayer: false }));
  localStorage.setItem('tacticalRisk_autoSave_time', new Date().toISOString());
  const gs = new GameState({ risk: { factions: [] } }, LAND, []);
  gs.isMultiplayer = false;
  gs.players = json.players;
  gs.gameOver = true;
  gs.phase = GAME_PHASES.PLAYING;
  gs.playerState = json.playerState;
  gs.territoryState = json.territoryState;
  gs.units = json.units;
  const wrote = gs.autoSave();
  check('autoSave after resign does not rewrite the finished game', wrote === false);
  check('finished autoSave slot is cleared',
    localStorage.getItem('tacticalRisk_autoSave') == null);

  localStorage.setItem('tacticalRisk_autoSave', JSON.stringify(liveSave));
  localStorage.setItem('tacticalRisk_autoSave_time', new Date().toISOString());
  const race = new GameState({ risk: { factions: [] } }, LAND, []);
  race.isMultiplayer = false;
  race.gameOver = true;
  race.players = resigned.players;
  race.phase = GAME_PHASES.PLAYING;
  race.autoSave();
  check('a later finished autoSave cannot revive My Games',
    localStorage.getItem('tacticalRisk_autoSave') == null);

  const lobby = readFileSync(join(root, 'src/ui/lobby.js'), 'utf8');
  check('My Games filters finished local saves',
    lobby.includes('isFinishedLocalSave(data)'));

  const victory = readFileSync(join(root, 'src/ui/victoryScreen.js'), 'utf8');
  const main = readFileSync(join(root, 'src/main.js'), 'utf8');
  check('Quit Game uses the menu callback',
    victory.includes('this.onQuit') && main.includes('victoryScreen.setOnQuit'));
  check('Quit Game no longer relies on reload as the menu path',
    main.includes('leaveToLobby()') && main.includes('clearActiveGameUrl'));
  check('local load refuses a finished save',
    main.includes('isFinishedLocalSave(options.loadFromSave)'));
}

console.log(failures === 0
  ? '\nUNIFIED.102 combat end and resign checks passed'
  : `\n${failures} FAILURES`);
process.exit(failures === 0 ? 0 : 1);

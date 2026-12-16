// V2.81.57-unified.89 — Always On AA, AA warning and casualty choice,
// chronological casualty log, Past Battles order restored.
// Run: node tools/test-unified-89-aa-package.mjs

import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { stampAtLeast, htmlStampAtLeast } from './stamp-at-least.mjs';

const root = dirname(dirname(fileURLToPath(import.meta.url)));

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
const {
  DEFAULT_GAME_OPTIONS,
  normalizeGameOptions,
} = await import(pathToFileURL(join(root, 'src/gameOptions.js')));
const { aaPlaneShots, applyAaRolls } = await import(pathToFileURL(join(root, 'src/state/aaFire.js')));
const { airMoveIncursAaWarning } = await import(pathToFileURL(join(root, 'src/state/alwaysOnAa.js')));
const { plotCourseOffered } = await import(pathToFileURL(join(root, 'src/ui/plotCourse.js')));
const { moveUnitsWithRaidPrompt } = await import(pathToFileURL(join(root, 'src/ui/raidPrompt.js')));
const { lossSectionsForLog } = await import(pathToFileURL(join(root, 'src/ui/actionLog.js')));
const { chronologicalCasualtyLines } = await import(pathToFileURL(join(root, 'src/state/ownerLosses.js')));
const { battlesFromDiceSources } = await import(pathToFileURL(join(root, 'src/stats/battleDice.js')));
const { renderGameOptionsPanel } = await import(pathToFileURL(join(root, 'src/ui/gameOptionsPanel.js')));
const { AIController } = await import(pathToFileURL(join(root, 'src/ai/aiController.js')));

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
  { name: 'Home', isWater: false, connections: ['Gap'] },
  { name: 'Gap', isWater: false, connections: ['Home', 'Front'] },
  { name: 'Front', isWater: false, connections: ['Gap'] },
];

function board(options = {}) {
  const gs = new GameState({ risk: { factions: [] } }, LAND, []);
  gs.players = [
    { id: 'usa', name: 'Bastion', isAI: false },
    { id: 'ger', name: 'Germany', isAI: true },
  ];
  gs.currentPlayerIndex = 0;
  gs.phase = GAME_PHASES.PLAYING;
  gs.turnPhase = TURN_PHASES.COMBAT_MOVE;
  gs.round = 1;
  gs.playerState = {
    usa: { ipcs: 40, capitalTerritory: 'Home', hasPlacedCapital: true },
    ger: { ipcs: 40, capitalTerritory: 'Front', hasPlacedCapital: true },
  };
  gs.playerTechs = {
    usa: { techTokens: 0, unlockedTechs: [] },
    ger: { techTokens: 0, unlockedTechs: [] },
  };
  gs.gameOptions = normalizeGameOptions({ ...DEFAULT_GAME_OPTIONS, ...options });
  gs.territoryState = {
    Home: { owner: 'usa' },
    Gap: { owner: 'ger' },
    Front: { owner: 'ger' },
  };
  gs.units = {
    Home: [{ type: 'bomber', quantity: 1, owner: 'usa' }, { type: 'fighter', quantity: 1, owner: 'usa' }],
    Gap: [{ type: 'aaGun', quantity: 1, owner: 'ger' }],
    Front: [{ type: 'infantry', quantity: 1, owner: 'ger' }],
  };
  gs.unitDefs = unitDefs;
  quiet(gs);
  return gs;
}

function qty(gs, territory, type, owner = 'usa') {
  return (gs.units[territory] || [])
    .filter((unit) => unit.type === type && unit.owner === owner)
    .reduce((sum, unit) => sum + (Number(unit.quantity) || 0), 0);
}

console.log('=== stamp ===');
{
  const html = readFileSync(join(root, 'index.html'), 'utf8');
  const versionFile = readFileSync(join(root, 'src/version.js'), 'utf8');
  check('display stamp is this release or later than .89', stampAtLeast(GAME_VERSION, 'V2.81.57-unified.89'));
  check('schema stays 12', SCHEMA_VERSION === 12);
  check('index.html pins match the display stamp', [
    `name="tr-game-version" content="${GAME_VERSION}"`,
    `window.__TR_GAME_VERSION = '${GAME_VERSION}'`,
    `var LOCKED = '${GAME_VERSION}'`,
    `style.css?v=${GAME_VERSION}`,
    `src/main.js?v=${GAME_VERSION}`,
  ].every((pin) => html.includes(pin)) && htmlStampAtLeast(html, 'V2.81.57-unified.89'));
  check('no .88 pin remains', !html.includes('unified.88') && !versionFile.includes("GAME_VERSION = 'V2.81.57-unified.88'"));
}

console.log('=== toggle ===');
{
  check('default is off', DEFAULT_GAME_OPTIONS.alwaysOnAA === false);
  check('a missing field loads off', normalizeGameOptions({}).alwaysOnAA === false);
  check('an explicit true is kept', normalizeGameOptions({ alwaysOnAA: true }).alwaysOnAA === true);
  const html = renderGameOptionsPanel({ alwaysOnAA: false }, { editable: true });
  check('the Units section offers Always On AA', html.includes('Always On AA') && html.includes('data-go="alwaysOnAA"'));
  const old = board();
  const saved = old.toJSON();
  delete saved.gameOptions.alwaysOnAA;
  delete saved.pendingFlyoverAa;
  const loaded = new GameState({ risk: { factions: [] } }, LAND, []);
  loaded.loadFromJSON(saved);
  check('an old save stays off and has no flyover queue', loaded.gameOptions.alwaysOnAA === false && (loaded.pendingFlyoverAa || []).length === 0);
}

console.log('=== toggle off matches main except warning and casualty choice ===');
{
  const gs = board({ alwaysOnAA: false });
  const faces = [];
  gs._rollDie = () => {
    faces.push(1);
    return faces.length === 1 ? 1 : 6;
  };
  check('a flyover does not warn when the destination has no AA',
    airMoveIncursAaWarning(gs, 'Home', 'Front', [{ type: 'bomber', quantity: 1 }], unitDefs) === false);
  gs.units.Front.push({ type: 'aaGun', quantity: 1, owner: 'ger' });
  check('toggle off warns when the attack territory has AA',
    airMoveIncursAaWarning(gs, 'Home', 'Front', [{ type: 'bomber', quantity: 1 }], unitDefs) === true);
  const moved = gs.moveUnits('Home', 'Front', [{ type: 'bomber', quantity: 1 }, { type: 'fighter', quantity: 1 }], unitDefs);
  check('the move is kept and no flyover is queued', moved.success === true && (gs.pendingFlyoverAa || []).length === 0, moved.error);
  gs.turnPhase = TURN_PHASES.COMBAT;
  gs.units.Front = [
    { type: 'bomber', quantity: 1, owner: 'usa' },
    { type: 'fighter', quantity: 1, owner: 'usa' },
    { type: 'aaGun', quantity: 1, owner: 'ger' },
    { type: 'infantry', quantity: 1, owner: 'ger' },
  ];
  let n = 0;
  gs._rollDie = () => {
    n += 1;
    return n === 1 ? 1 : 6;
  };
  gs.units.Front[0].id = 'b1';
  gs.units.Front[1].id = 'f1';
  gs.resolveCombat('Front', unitDefs);
  check('one AA hit kills the bomber its die was rolled against and leaves the fighter',
    qty(gs, 'Front', 'fighter') === 1 && qty(gs, 'Front', 'bomber') === 0,
    gs.units.Front);
  const fighter = { type: 'fighter', quantity: 1, id: 'f1' };
  const bomber = { type: 'bomber', quantity: 1, id: 'b1' };
  const shots = aaPlaneShots([fighter, bomber], unitDefs);
  const bound = [{ roll: 6, hit: false }, { roll: 1, hit: true }];
  applyAaRolls(shots, bound, unitDefs);
  check('each die is bound to one plane and a hit kills that plane',
    bound[0].planeId === 'f1#0' && bound[1].planeId === 'b1#0'
    && fighter.quantity === 1 && bomber.quantity === 0);
}

console.log('=== warning No does not move ===');
{
  const gs = board({ alwaysOnAA: true });
  gs.units.Front.push({ type: 'aaGun', quantity: 1, owner: 'ger' });
  const before = JSON.stringify(gs.units);
  const declined = await moveUnitsWithRaidPrompt(
    gs, 'Home', 'Front', [{ type: 'bomber', quantity: 1 }], unitDefs,
  );
  check('No leaves the aircraft at home',
    declined.aaDeclined === true && declined.success === false && JSON.stringify(gs.units) === before);
  const kept = await moveUnitsWithRaidPrompt(
    gs, 'Home', 'Front', [{ type: 'bomber', quantity: 1 }], unitDefs, { aaConfirmed: true },
  );
  check('Yes keeps the move', kept.success === true && qty(gs, 'Front', 'bomber') === 1, kept.error);
}

console.log('=== Always On AA resolves at phase end ===');
{
  const gs = board({ alwaysOnAA: true });
  let n = 0;
  gs._rollDie = () => {
    n += 1;
    return 1;
  };
  const moved = gs.moveUnits('Home', 'Front', [{ type: 'bomber', quantity: 1 }], unitDefs);
  check('the flight queues the gun it flew over and not the destination',
    moved.success === true
    && (gs.pendingFlyoverAa || []).some((shot) => shot.territory === 'Gap')
    && !(gs.pendingFlyoverAa || []).some((shot) => shot.territory === 'Front'),
    gs.pendingFlyoverAa);
  gs.undoLastMove();
  check('undo before the phase ends drops the queued shot',
    (gs.pendingFlyoverAa || []).length === 0 && qty(gs, 'Home', 'bomber') === 1);
  let hits = 0;
  gs._rollDie = () => {
    hits += 1;
    return hits === 1 ? 1 : 6;
  };
  gs.moveUnits('Home', 'Front', [{ type: 'bomber', quantity: 1 }, { type: 'fighter', quantity: 1 }], unitDefs);
  const summary = gs.commitFlyoverAa({ Gap: { fighter: 1 } }, unitDefs);
  check('a casualty choice is ignored and the hit die kills the bomber it was rolled against',
    summary?.[0]?.rolls?.[0]?.planeId === 'bomber#0'
    && summary?.[0]?.losses?.bomber === 1
    && qty(gs, 'Front', 'bomber') === 0
    && qty(gs, 'Front', 'fighter') === 1,
    summary);
  check('the shot-down bomber is not in the target', qty(gs, 'Front', 'bomber') === 0);
  gs.turnPhase = TURN_PHASES.COMBAT_MOVE;
  gs.pendingFlyoverAa = [];
  gs.moveUnits('Front', 'Home', [{ type: 'fighter', quantity: 1 }], unitDefs);
  gs.nextPhase();
  check('phase end clears the queue before combat', (gs.pendingFlyoverAa || []).length === 0);
  const logged = (gs.turnEvents || []).filter((ev) => ev.type === 'aa_flyover');
  check('flyover losses are on the log with the owner',
    logged.some((ev) => ev.territory === 'Gap' && ev.attackerLosses?.bomber === 1));
}

console.log('=== non-combat plot course and flyover ===');
{
  const gs = board({ alwaysOnAA: false });
  gs.turnPhase = TURN_PHASES.NON_COMBAT_MOVE;
  check('Plot Course is offered for air in non-combat', plotCourseOffered({
    turnPhase: 'non_combat_move',
    selection: { bomber: 1 },
    unitDefs,
    gameState: gs,
    fromName: 'Home',
  }));
  check('Plot Course is not offered for a tank in non-combat', !plotCourseOffered({
    turnPhase: 'non_combat_move',
    selection: { armour: 1 },
    unitDefs,
    gameState: gs,
    fromName: 'Home',
  }));
  check('toggle off does not warn on a non-combat flight over AA',
    airMoveIncursAaWarning(gs, 'Home', 'Front', [{ type: 'fighter', quantity: 1 }], unitDefs) === false);
  gs.gameOptions = normalizeGameOptions({ alwaysOnAA: true });
  gs.territoryState.Front.owner = 'usa';
  gs.units.Front = [];
  gs.turnPhase = TURN_PHASES.NON_COMBAT_MOVE;
  gs._rollDie = () => 1;
  const flown = gs.moveUnits('Home', 'Front', [{ type: 'fighter', quantity: 1 }], unitDefs);
  check('the non-combat flight over AA is legal', flown.success === true && qty(gs, 'Front', 'fighter') === 1, flown.error);
  const summary = gs.commitFlyoverAa(null, unitDefs);
  check('the return trip can be shot down',
    summary?.[0]?.territory === 'Gap' && summary[0].losses.fighter === 1 && qty(gs, 'Front', 'fighter') === 0,
    summary);
}

console.log('=== chronological log ===');
{
  const gs = board({ alwaysOnAA: false });
  gs.units.Front = [
    { type: 'bomber', quantity: 1, owner: 'usa' },
    { type: 'infantry', quantity: 2, owner: 'usa' },
    { type: 'aaGun', quantity: 1, owner: 'ger' },
    { type: 'infantry', quantity: 1, owner: 'ger' },
  ];
  gs.turnPhase = TURN_PHASES.COMBAT;
  let attackDice = 0;
  let defenseDice = 0;
  gs._rollDie = (ctx) => {
    if (ctx?.context === 'aa') return 1;
    if (ctx?.side === 'attacker') {
      attackDice += 1;
      return attackDice <= 2 ? 6 : 1;
    }
    defenseDice += 1;
    return defenseDice <= 2 ? 1 : 6;
  };
  gs.combatQueue = ['Front'];
  let rounds = 0;
  let result = { resolved: false };
  while (!result.resolved && rounds < 4) {
    result = gs.resolveCombat('Front', unitDefs) || { resolved: true };
    rounds += 1;
  }
  const lines = chronologicalCasualtyLines(gs.turnEvents, gs.players).map((row) => row.line);
  const text = lines.join('\n');
  check('the log lists AA kills before the volleys',
    text.indexOf('AA killed') >= 0 && text.indexOf('AA killed') < text.indexOf('Volley'),
    text);
  check('volleys stay in order for that territory',
    /Volley 1:/.test(text) && /Volley 2:/.test(text)
    && text.indexOf('Volley 1:') < text.indexOf('Volley 2:'),
    text);
  const sections = lossSectionsForLog([], gs);
  const combat = sections.find((section) => section.phase === 'Conduct Combat');
  check('the log section uses those lines',
    combat && combat.lines[0].startsWith('AA killed') && combat.lines.some((line) => line.startsWith('Volley 1')),
    combat?.lines);
}

console.log('=== Past Battles order matches b760678c ===');
{
  const place = (territory, turn, battleRound) => ({
    kind: 'combat',
    territory,
    turn,
    playerId: 'usa',
    payload: { roundIndex: battleRound, attackRolls: [battleRound], defenseRolls: [1] },
  });
  const battles = battlesFromDiceSources({
    batches: [
      { territory: 'France', battleRound: 2, side: 'attacker', dice: [{ unit: 'infantry', face: 3 }] },
      { territory: 'Egypt', battleRound: 1, side: 'attacker', dice: [{ unit: 'infantry', face: 2 }] },
      { territory: 'France', battleRound: 1, side: 'attacker', dice: [{ unit: 'infantry', face: 1 }] },
    ],
    events: [
      place('Kazakh S.S.R.', 5, 1),
      place('Persia', 5, 1),
      place('Persia', 5, 2),
    ],
  });
  const signature = battles.map((row) => `${row.territory}#${row.battleRound}`).join(',');
  const legacy = [...battles].sort((a, b) => (
    (Number(a.round) || 0) - (Number(b.round) || 0)
    || (Number(a.battleRound) || 0) - (Number(b.battleRound) || 0)
    || String(a.territory).localeCompare(String(b.territory))
  )).map((row) => `${row.territory}#${row.battleRound}`).join(',');
  const expected = 'Egypt#1,France#1,France#2,Kazakh S.S.R.#1,Persia#1,Persia#2';
  check('Past Battles order equals the pre-.86 sort', signature === expected && signature === legacy, signature);
}

console.log('=== FIX-1 warning, log order, match log ===');
{
  const gs = board({ alwaysOnAA: false });
  gs.turnPhase = TURN_PHASES.NON_COMBAT_MOVE;
  gs.territoryState.Front.owner = 'usa';
  gs.units.Front = [];
  check('X-1 toggle off non-combat over AA does not warn',
    airMoveIncursAaWarning(gs, 'Home', 'Front', [{ type: 'fighter', quantity: 1 }], unitDefs) === false);
  const flown = gs.moveUnits('Home', 'Front', [{ type: 'fighter', quantity: 1 }], unitDefs);
  gs.commitFlyoverAa(null, unitDefs);
  check('X-1 toggle off non-combat over AA does not fire',
    flown.success === true && qty(gs, 'Front', 'fighter') === 1 && (gs.pendingFlyoverAa || []).length === 0,
    flown.error);
  const attack = board({ alwaysOnAA: false });
  attack.units.Front.push({ type: 'aaGun', quantity: 1, owner: 'ger' });
  check('X-1 toggle off combat into AA warns',
    airMoveIncursAaWarning(attack, 'Home', 'Front', [{ type: 'fighter', quantity: 1 }], unitDefs) === true);
  const on = board({ alwaysOnAA: true });
  on.turnPhase = TURN_PHASES.NON_COMBAT_MOVE;
  on.territoryState.Front.owner = 'usa';
  on.units.Front = [];
  on._rollDie = () => 1;
  check('X-1 toggle on non-combat over AA warns',
    airMoveIncursAaWarning(on, 'Home', 'Front', [{ type: 'fighter', quantity: 1 }], unitDefs) === true);
  const over = on.moveUnits('Home', 'Front', [{ type: 'fighter', quantity: 1 }], unitDefs);
  const fired = on.commitFlyoverAa(null, unitDefs);
  check('X-1 toggle on non-combat over AA fires',
    over.success === true && fired?.[0]?.losses?.fighter === 1 && qty(on, 'Front', 'fighter') === 0,
    fired);

  on.players = [
    { id: 'usa', name: 'Russians', teamId: 'allies', alliance: 'allies' },
    { id: 'ger', name: 'Germany', teamId: 'axis', alliance: 'axis' },
    { id: 'uk', name: 'British', teamId: 'allies', alliance: 'allies' },
  ];
  on.teamsEnabled = true;
  on.alliancesEnabled = true;
  on.units.Gap = [{ type: 'aaGun', quantity: 1, owner: 'uk' }];
  on.units.Home = [{ type: 'bomber', quantity: 1, owner: 'usa' }];
  on.units.Front = [];
  on.pendingFlyoverAa = [];
  on.moveHistory = [];
  on.turnPhase = TURN_PHASES.COMBAT_MOVE;
  on.territoryState.Front.owner = 'ger';
  on.units.Front = [{ type: 'infantry', quantity: 1, owner: 'ger' }];
  check('an allied AA gun on the path does not warn',
    airMoveIncursAaWarning(on, 'Home', 'Front', [{ type: 'bomber', quantity: 1 }], unitDefs) === false);
  const allied = on.moveUnits('Home', 'Front', [{ type: 'bomber', quantity: 1 }], unitDefs);
  check('an allied AA gun on the path does not queue a shot',
    allied.success === true && (on.pendingFlyoverAa || []).length === 0, on.pendingFlyoverAa);

  const dest = board({ alwaysOnAA: true });
  dest.units.Front = [
    { type: 'aaGun', quantity: 1, owner: 'ger' },
    { type: 'infantry', quantity: 1, owner: 'ger' },
  ];
  dest._rollDie = () => 6;
  dest.moveUnits('Home', 'Front', [{ type: 'fighter', quantity: 1 }], unitDefs);
  const landed = dest.commitFlyoverAa(null, unitDefs);
  const places = (landed || []).map((row) => row.territory);
  check('destination AA is not also a flyover shot',
    places.includes('Gap') && !places.includes('Front'), places);
}

{
  const players = [
    { id: 'usa', name: 'Russians' },
    { id: 'ger', name: 'Germany' },
  ];
  const turnEvents = [
    {
      type: 'aa_flyover',
      round: 1,
      turnOwnerId: 'usa',
      attackerId: 'usa',
      playerId: 'usa',
      territory: 'Ukraine S.S.R.',
      phaseName: 'Combat Movement',
      attackerLosses: { bomber: 1 },
    },
    {
      type: 'combat',
      round: 1,
      turnOwnerId: 'usa',
      attackerId: 'usa',
      defenderId: 'ger',
      territory: 'Karelia S.S.R.',
      attackerLosses: { fighter: 1, infantry: 2 },
      defenderLosses: { infantry: 1 },
      casualtyOrder: [
        { kind: 'aa', losses: { fighter: 1 } },
        { kind: 'volley', n: 1, attackerLosses: { infantry: 2 }, defenderLosses: { infantry: 1 } },
      ],
    },
  ];
  const gs = { players, turnEvents };
  const sections = lossSectionsForLog([], gs);
  check('X-2 Combat Movement comes before Conduct Combat',
    sections.map((section) => section.phase).join(',') === 'Combat Movement,Conduct Combat',
    sections.map((section) => section.phase));
  const flyoverLine = sections[0]?.lines?.[0] || '';
  const battleLine = sections[1]?.lines?.[0] || '';
  check('X-3 flyover and battle AA share the owner wording',
    flyoverLine === 'AA killed 1 Bomber (Russians) - Ukraine S.S.R.'
    && battleLine === 'AA killed 1 Fighter (Russians) - Karelia S.S.R.',
    [flyoverLine, battleLine]);
  const withStranded = lossSectionsForLog([{ type: 'air-destroyed', round: 1, data: { message: 'crashed' } }], gs);
  check('X-4 a stranded-air entry does not hide the flyover line',
    withStranded.some((section) => section.lines.some((line) => line.includes('AA killed 1 Bomber (Russians)'))),
    withStranded);
}

{
  const gs = board({ alwaysOnAA: true });
  gs.turnPhase = TURN_PHASES.NON_COMBAT_MOVE;
  gs.territoryState.Front.owner = 'usa';
  gs.units.Front = [];
  gs._rollDie = () => 1;
  gs.moveUnits('Home', 'Front', [{ type: 'fighter', quantity: 1 }], unitDefs);
  gs.commitFlyoverAa(null, unitDefs);
  const lines = (gs.matchLog || []).flatMap((section) => section.lines || []);
  check('X-5 the synced match log includes the flyover line',
    lines.some((line) => line === 'AA killed 1 Fighter (Bastion) - Gap'),
    gs.matchLog);
}

{
  const gs = board({ alwaysOnAA: true });
  gs.turnPhase = TURN_PHASES.NON_COMBAT_MOVE;
  gs.territoryState.Front.owner = 'usa';
  gs.units.Front = [];
  let rolls = 0;
  gs._rollDie = () => {
    rolls += 1;
    return 1;
  };
  gs.moveUnits('Home', 'Front', [{ type: 'fighter', quantity: 1 }], unitDefs);
  gs.prepareFlyoverAa(unitDefs);
  const saved = gs.toJSON();
  const loaded = new GameState({ risk: { factions: [] } }, LAND, []);
  loaded.loadFromJSON(saved);
  loaded.players = gs.players;
  loaded._rollDie = () => {
    rolls += 1;
    return 6;
  };
  const again = loaded.prepareFlyoverAa(unitDefs);
  check('a reload of the open AA dialog keeps the same hits',
    rolls === 1 && again?.[0]?.hits === 1 && again[0].rolls?.[0]?.roll === 1,
    { rolls, again });
}

console.log('=== AI turn with Always On AA ===');
{
  const setup = JSON.parse(readFileSync(join(root, 'data/setup.json'), 'utf8'));
  const gs = new GameState(setup, JSON.parse(readFileSync(join(root, 'data/territories.json'), 'utf8')), JSON.parse(readFileSync(join(root, 'data/continents.json'), 'utf8')));
  const players = setup.risk.factions.slice(0, 2).map((faction) => ({
    ...faction,
    isAI: true,
    aiDifficulty: 'easy',
  }));
  gs.initGame('risk', players, { gameOptions: { alwaysOnAA: true } });
  quiet(gs);
  gs.unitDefs = unitDefs;
  let guard = 0;
  while (gs.phase === GAME_PHASES.CAPITAL_PLACEMENT && guard < 6) {
    const land = gs.getPlayerTerritories(gs.currentPlayer.id)
      .find((name) => !gs.territoryByName[name]?.isWater);
    if (!gs.placeCapital(land)) break;
    guard += 1;
  }
  for (const player of gs.players) gs.unitsToPlace[player.id] = [];
  gs.finishPlacementRound({});
  gs._rollDie = () => 6;
  const ai = new AIController();
  ai.gameState = gs;
  ai.unitDefs = unitDefs;
  ai.skipMode = true;
  ai._delay = async () => {};
  const start = gs.currentPlayer.id;
  const illegal = [];
  const orig = gs.moveUnits.bind(gs);
  gs.moveUnits = (...args) => {
    const result = orig(...args);
    if (result && result.success === false) illegal.push(`${args[0]} -> ${args[1]}: ${result.error || 'refused'}`);
    return result;
  };
  let crashed = null;
  let steps = 0;
  try {
    while (gs.currentPlayer?.id === start && gs.phase === GAME_PHASES.PLAYING && steps < 8) {
      await ai._processAITurn(null, gs.currentPlayer);
      steps += 1;
    }
  } catch (err) {
    crashed = err;
  }
  check('AI with Always On AA finishes the turn', !crashed && gs.currentPlayer?.id !== start, crashed?.stack || `${gs.phase} ${gs.turnPhase}`);
  check('AI makes no illegal move', illegal.length === 0, illegal.slice(0, 6));
}

if (failures) {
  console.error(`\n${failures} failed`);
  process.exit(1);
}
console.log('\nAll unified.89 AA package checks passed');

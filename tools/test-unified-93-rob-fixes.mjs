// V2.81.57-unified.93 — per-plane AA, Partisans, City State capture IPC,
// Paratroopers in Non-Combat Move.
// Run: node tools/test-unified-93-rob-fixes.mjs

import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const STAMP = 'V2.81.57-unified.101';

if (typeof globalThis.localStorage === 'undefined') {
  const mem = new Map();
  globalThis.localStorage = {
    getItem(key) { return mem.has(key) ? mem.get(key) : null; },
    setItem(key, value) { mem.set(key, String(value)); },
    removeItem(key) { mem.delete(key); },
  };
}

const { GAME_VERSION, SCHEMA_VERSION } = await import(pathToFileURL(join(root, 'src/version.js')));
const { GameState, GAME_PHASES, TURN_PHASES, TECHNOLOGIES } = await import(pathToFileURL(join(root, 'src/state/gameState.js')));
const { aaShotTargets, applyAaRolls } = await import(pathToFileURL(join(root, 'src/state/aaFire.js')));
const {
  BATTLE_SPHERE_GROUPS,
  battleSphereResearchIds,
} = await import(pathToFileURL(join(root, 'src/state/battleSphere.js')));
const { resolveTechInfo, researchableTechIds } = await import(pathToFileURL(join(root, 'src/state/radioDeception.js')));
const { classifyParadropMove, paradropBomberCount, removeParadropInfantry } = await import(pathToFileURL(join(root, 'src/state/paratroopers.js')));
const { sharedMoveDestinations } = await import(pathToFileURL(join(root, 'src/state/combatMoveEligibility.js')));
const { dragMovementRoute } = await import(pathToFileURL(join(root, 'src/map/dragPath.js')));
const { CombatUI, AA_RESULT_PHASE } = await import(pathToFileURL(join(root, 'src/ui/combatUI.js')));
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

function qty(gs, territory, type, owner) {
  return (gs.units[territory] || [])
    .filter((unit) => unit.type === type && (!owner || unit.owner === owner))
    .reduce((sum, unit) => sum + (Number(unit.quantity) || 0), 0);
}

console.log('=== stamp ===');
{
  const html = readFileSync(join(root, 'index.html'), 'utf8');
  check('display stamp is V2.81.57-unified.101', GAME_VERSION === STAMP);
  check('schema stays 12', SCHEMA_VERSION === 12);
  check('index.html pins .94', [
    `name="tr-game-version" content="${STAMP}"`,
    `window.__TR_GAME_VERSION = '${STAMP}'`,
    `var LOCKED = '${STAMP}'`,
    `style.css?v=${STAMP}`,
    `src/main.js?v=${STAMP}`,
  ].every((pin) => html.includes(pin)));
  check('no .92 pin remains', !html.includes('unified.92'));
}

console.log('=== AA per plane ===');
{
  const fighter = { type: 'fighter', quantity: 1, id: 'f1', owner: 'usa' };
  const bomber = { type: 'bomber', quantity: 1, id: 'b1', owner: 'usa', paradropTurn: true };
  const infantry = { type: 'infantry', quantity: 1, owner: 'usa', paradropTurn: true };
  const targets = aaShotTargets([fighter, bomber], unitDefs);
  check('one shot per air unit, in board order', targets.length === 2 && targets[0] === fighter && targets[1] === bomber);
  const rolls = [{ roll: 6, hit: false }, { roll: 1, hit: true }];
  const attackers = [fighter, bomber, infantry];
  const before = paradropBomberCount(attackers);
  const losses = applyAaRolls(targets, rolls, unitDefs);
  const cargo = removeParadropInfantry(attackers, before - paradropBomberCount(attackers));
  if (cargo > 0) losses.infantry = (losses.infantry || 0) + cargo;
  check('the bomber die kills the bomber and its infantry, not the cheaper fighter',
    rolls[1].planeId === 'b1#0'
    && fighter.quantity === 1 && bomber.quantity === 0 && infantry.quantity === 0 && losses.bomber === 1,
    { fighter: fighter.quantity, bomber: bomber.quantity, infantry: infantry.quantity, losses, rolls });

  const LAND = [
    { name: 'Home', isWater: false, connections: ['Gap', 'Front'] },
    { name: 'Gap', isWater: false, connections: ['Home', 'Front'] },
    { name: 'Front', isWater: false, connections: ['Home', 'Gap'] },
  ];
  const gs = new GameState({ risk: { factions: [] } }, LAND, []);
  quiet(gs);
  gs.players = [
    { id: 'usa', name: 'Bastion', isAI: false },
    { id: 'ger', name: 'Germany', isAI: true },
  ];
  gs.currentPlayerIndex = 0;
  gs.phase = GAME_PHASES.PLAYING;
  gs.turnPhase = TURN_PHASES.COMBAT;
  gs.round = 1;
  gs.playerState = {
    usa: { ipcs: 30, capitalTerritory: 'Home', hasPlacedCapital: true },
    ger: { ipcs: 30, capitalTerritory: 'Front', hasPlacedCapital: true },
  };
  gs.playerTechs = { usa: { unlockedTechs: [] }, ger: { unlockedTechs: [] } };
  gs.territoryState = { Home: { owner: 'usa' }, Gap: { owner: 'ger' }, Front: { owner: 'ger' } };
  gs.units = {
    Front: [
      { type: 'fighter', quantity: 1, owner: 'usa', id: 'f9' },
      { type: 'bomber', quantity: 1, owner: 'usa', id: 'b9' },
      { type: 'aaGun', quantity: 1, owner: 'ger' },
      { type: 'infantry', quantity: 1, owner: 'ger' },
    ],
  };
  gs.unitDefs = unitDefs;
  let n = 0;
  gs._rollDie = (ctx) => {
    if (ctx?.context !== 'aa') return 6;
    n += 1;
    return n === 1 ? 6 : 1;
  };
  gs.resolveCombat('Front', unitDefs);
  check('resolveCombat kills the second plane when only that die hits',
    qty(gs, 'Front', 'fighter', 'usa') === 1 && qty(gs, 'Front', 'bomber', 'usa') === 0);

  if (typeof globalThis.document === 'undefined') {
    const el = () => ({
      id: '', className: '', innerHTML: '', style: {}, children: [],
      classList: { add() {}, remove() {}, contains() { return false; }, toggle() {} },
      appendChild(child) { this.children.push(child); return child; },
      querySelector() { return null; },
      querySelectorAll() { return []; },
      addEventListener() {},
      setAttribute() {},
      removeAttribute() {},
    });
    globalThis.document = { documentElement: el(), body: el(), createElement: el, getElementById() { return null; } };
  }
  const ui = new CombatUI();
  ui._render = () => {};
  ui.setGameState(gs);
  ui.setUnitDefs(unitDefs);
  ui.actionLog = { entries: [], log(_type, data) { this.entries.push({ data }); } };
  ui.currentTerritory = 'Front';
  gs.units.Front = [
    { type: 'fighter', quantity: 1, owner: 'usa', id: 'f2' },
    { type: 'bomber', quantity: 1, owner: 'usa', id: 'b2' },
    { type: 'aaGun', quantity: 1, owner: 'ger' },
    { type: 'infantry', quantity: 1, owner: 'ger' },
  ];
  ui.combatState = {
    attackers: gs.units.Front.filter((unit) => unit.owner === 'usa'),
    defenders: gs.units.Front.filter((unit) => unit.owner === 'ger'),
    phase: 'aaFire',
    totalAttackerLosses: {},
    totalDefenderLosses: {},
    selectedAACasualties: {},
    hasAA: true,
  };
  n = 0;
  ui._rollAAFire();
  check('the battle popup is the result list and not a chooser',
    ui.combatState.phase === AA_RESULT_PHASE
    && ui.combatState.phase !== 'selectAACasualties'
    && !ui.combatState.pendingAACasualties
    && ui.combatState.aaResults.rolls[1].planeId === 'b2#0'
    && ui.combatState.selectedAACasualties.bomber === 1
    && !(ui.combatState.selectedAACasualties.fighter > 0));

  gs.gameOptions = { alwaysOnAA: true };
  gs.territoryByName.Home.connections = ['Gap'];
  gs.territoryByName.Front.connections = ['Gap'];
  gs.turnPhase = TURN_PHASES.COMBAT_MOVE;
  gs.units = {
    Home: [
      { type: 'bomber', quantity: 1, owner: 'usa' },
      { type: 'fighter', quantity: 1, owner: 'usa' },
    ],
    Gap: [{ type: 'aaGun', quantity: 1, owner: 'ger' }],
    Front: [{ type: 'infantry', quantity: 1, owner: 'ger' }],
  };
  gs.pendingFlyoverAa = [];
  gs.moveHistory = [];
  n = 0;
  gs._rollDie = () => {
    n += 1;
    return n === 1 ? 1 : 6;
  };
  const moved = gs.moveUnits('Home', 'Front', [
    { type: 'bomber', quantity: 1 },
    { type: 'fighter', quantity: 1 },
  ], unitDefs);
  const plan = gs.prepareFlyoverAa(unitDefs);
  check('a flyover rolls one die per plane at that plane',
    moved.success === true
    && plan[0]?.planes?.length === 2
    && plan[0].rolls[0].planeId === 'bomber#0'
    && plan[0].rolls[1].planeId === 'fighter#0'
    && plan[0].rolls[0].hit === true
    && plan[0].rolls[1].hit === false,
    plan);
  const summary = gs.commitFlyoverAa({ Gap: { fighter: 1 } }, unitDefs);
  check('the flyover choice is ignored and the hit plane dies',
    summary?.[0]?.losses?.bomber === 1
    && !summary?.[0]?.losses?.fighter
    && qty(gs, 'Front', 'bomber', 'usa') === 0
    && qty(gs, 'Front', 'fighter', 'usa') === 1,
    summary);
}

console.log('=== flyover hits the plane that ended in that territory ===');
{
  const LAND = [
    { name: 'H1', isWater: false, connections: ['G'] },
    { name: 'H2', isWater: false, connections: ['G'] },
    { name: 'H3', isWater: false, connections: ['G'] },
    { name: 'G', isWater: false, connections: ['H1', 'H2', 'H3', 'D1', 'D2', 'D3'] },
    { name: 'D1', isWater: false, connections: ['G'] },
    { name: 'D2', isWater: false, connections: ['G'] },
    { name: 'D3', isWater: false, connections: ['G'] },
  ];
  function crossBoard() {
    const board = new GameState({ risk: { factions: [] } }, LAND, []);
    quiet(board);
    board.players = [
      { id: 'usa', name: 'Bastion', isAI: false },
      { id: 'ger', name: 'Germany', isAI: true },
    ];
    board.currentPlayerIndex = 0;
    board.phase = GAME_PHASES.PLAYING;
    board.turnPhase = TURN_PHASES.NON_COMBAT_MOVE;
    board.round = 2;
    board.gameOptions = { alwaysOnAA: true };
    board.playerState = {
      usa: { ipcs: 20, capitalTerritory: 'H1', hasPlacedCapital: true },
      ger: { ipcs: 20, capitalTerritory: 'G', hasPlacedCapital: true },
    };
    board.playerTechs = { usa: { unlockedTechs: [] }, ger: { unlockedTechs: [] } };
    board.territoryState = {};
    board.units = {};
    for (const row of LAND) {
      const owner = row.name === 'G' ? 'ger' : 'usa';
      board.territoryState[row.name] = { owner };
      board.units[row.name] = [];
    }
    board.units.G = [{ type: 'aaGun', quantity: 1, owner: 'ger' }];
    board.friendlyTerritoriesAtTurnStart = new Set(['H1', 'H2', 'H3', 'D1', 'D2', 'D3']);
    board.unitDefs = unitDefs;
    return board;
  }
  function cross(faces, starts) {
    const board = crossBoard();
    for (const [name, type] of starts) {
      board.units[name].push({ type, quantity: 1, owner: 'usa' });
    }
    let i = 0;
    board._rollDie = () => faces[i++] ?? 6;
    const moves = starts.map(([from, type], index) => ({
      from,
      to: `D${index + 1}`,
      units: [{ type, quantity: 1 }],
    }));
    for (const move of moves) {
      const result = board.moveUnits(move.from, move.to, move.units, unitDefs);
      if (!result?.success) return { success: false, error: result?.error, board };
    }
    const summary = board.commitFlyoverAa(null, unitDefs);
    return { success: true, summary, board };
  }
  const second = cross([6, 1], [['H1', 'fighter'], ['H2', 'fighter']]);
  check('a miss then a hit kills the second fighter in its own territory',
    second.success === true
    && qty(second.board, 'D1', 'fighter', 'usa') === 1
    && qty(second.board, 'D2', 'fighter', 'usa') === 0,
    second.error || second.summary);
  const first = cross([1, 6], [['H1', 'fighter'], ['H2', 'fighter']]);
  check('a hit then a miss kills the first fighter in its own territory',
    first.success === true
    && qty(first.board, 'D1', 'fighter', 'usa') === 0
    && qty(first.board, 'D2', 'fighter', 'usa') === 1,
    first.error || first.summary);
  const mixed = cross(
    [6, 6, 1],
    [['H1', 'fighter'], ['H2', 'bomber'], ['H3', 'fighter']],
  );
  check('only the third plane dies, and it is the fighter that ended at D3',
    mixed.success === true
    && qty(mixed.board, 'D1', 'fighter', 'usa') === 1
    && qty(mixed.board, 'D2', 'bomber', 'usa') === 1
    && qty(mixed.board, 'D3', 'fighter', 'usa') === 0,
    mixed.error || mixed.summary);

  const legacy = crossBoard();
  legacy.units.H1 = [{ type: 'fighter', quantity: 1, owner: 'usa' }];
  legacy._rollDie = () => 1;
  const legacyMove = legacy.moveUnits('H1', 'D1', [{ type: 'fighter', quantity: 1 }], unitDefs);
  legacy.prepareFlyoverAa(unitDefs);
  const raw = legacy.toJSON();
  raw.turnEvents = (raw.turnEvents || []).filter((ev) => ev.type !== 'partisans');
  for (const stacks of Object.values(raw.units || {})) {
    for (const unit of stacks || []) delete unit.paradropTurn;
  }
  for (const shot of raw.pendingFlyoverAa || []) {
    shot.rolls = (shot.rolls || []).map((row) => ({ roll: row.roll, hit: !!row.hit }));
  }
  const bare = new GameState({ risk: { factions: [] } }, LAND, []);
  let threw = null;
  try {
    bare.loadFromJSON(raw);
    bare.players = legacy.players;
    bare.unitDefs = unitDefs;
    quiet(bare);
    bare.nextPhase();
  } catch (err) {
    threw = err;
  }
  const savedRolls = (raw.pendingFlyoverAa || []).flatMap((shot) => shot.rolls || []);
  check('an old flyover save loads and the queued hit resolves',
    legacyMove.success === true
    && !threw
    && savedRolls.length > 0
    && savedRolls.every((row) => row.planeId == null)
    && !(raw.turnEvents || []).some((ev) => ev.type === 'partisans')
    && bare.turnPhase !== TURN_PHASES.NON_COMBAT_MOVE
    && qty(bare, 'D1', 'fighter', 'usa') === 0,
    threw?.stack || `${bare.turnPhase} D1=${qty(bare, 'D1', 'fighter', 'usa')}`);
}

console.log('=== Partisans ===');
{
  const source = readFileSync(join(root, 'src/state/battleSphere.js'), 'utf8');
  const byId = Object.fromEntries(BATTLE_SPHERE_GROUPS.map((group) => [group.id, group.techIds.slice()]));
  const live = battleSphereResearchIds();
  check('Land lists Partisans and Cruiser Transports is live',
    byId.land.includes('partisans')
    && !/\/\/ 'partisans'/.test(source)
    && /'cruiserTransports'/.test(source)
    && !/\/\/ 'cruiserTransports'/.test(source)
    && byId.naval.includes('cruiserTransports'));
  const techTable = TECHNOLOGIES;
  const info = resolveTechInfo('partisans', techTable, { techSet: 'battleSphere' });
  check('Partisans has a one-line description',
    info?.name === 'Partisans' && info.description && !info.description.includes('\n') && !/[<>]/.test(info.description));
  const sphere = researchableTechIds(Object.keys(techTable).length ? Object.keys(techTable) : live, { techSet: 'battleSphere' });
  const classic = researchableTechIds(Object.keys(techTable).length ? Object.keys(techTable) : ['industrialTech'], { techSet: 'classic' });
  check('only Battle Sphere can research Partisans',
    (sphere.includes('partisans') || live.includes('partisans')) && !classic.includes('partisans'));

  const LAND = [
    { name: 'Empty', isWater: false, connections: ['One'] },
    { name: 'One', isWater: false, connections: ['Empty', 'Two'] },
    { name: 'Two', isWater: false, connections: ['One', 'Three'] },
    { name: 'Three', isWater: false, connections: ['Two'] },
    { name: 'Tank', isWater: false, connections: ['One'] },
    { name: 'Gun', isWater: false, connections: ['One'] },
    { name: 'Factory', isWater: false, connections: ['One'] },
    { name: 'Hold', isWater: false, connections: ['One'] },
    { name: 'Ally', isWater: false, connections: ['One'] },
    { name: 'Sea', isWater: true, connections: ['One'] },
    { name: 'Other', isWater: false, connections: [] },
  ];
  const gs = new GameState({ risk: { factions: [] } }, LAND, []);
  quiet(gs);
  gs.players = [
    { id: 'usa', name: 'Bastion', isAI: false },
    { id: 'ger', name: 'Germany', isAI: false },
    { id: 'uk', name: 'Britain', isAI: true },
  ];
  gs.currentPlayerIndex = 0;
  gs.phase = GAME_PHASES.PLAYING;
  gs.turnPhase = TURN_PHASES.COLLECT_INCOME;
  gs.round = 3;
  gs.gameOptions = { techSet: 'battleSphere' };
  gs.playerState = {
    usa: { ipcs: 10, capitalTerritory: 'Hold', hasPlacedCapital: true },
    ger: { ipcs: 10, capitalTerritory: 'Other', hasPlacedCapital: true },
    uk: { ipcs: 10, capitalTerritory: 'Ally', hasPlacedCapital: true },
  };
  gs.playerTechs = {
    usa: { unlockedTechs: [] },
    ger: { unlockedTechs: ['partisans'] },
    uk: { unlockedTechs: ['partisans'] },
  };
  gs.territoryState = {};
  gs.units = {};
  for (const row of LAND) {
    const owner = row.name === 'Other' ? 'ger' : (row.name === 'Ally' ? 'uk' : (row.isWater ? null : 'usa'));
    gs.territoryState[row.name] = { owner };
    gs.units[row.name] = [];
  }
  gs.units.One = [{ type: 'infantry', quantity: 1, owner: 'usa' }];
  gs.units.Two = [
    { type: 'infantry', quantity: 1, owner: 'usa' },
    { type: 'infantry', quantity: 1, owner: 'usa', moved: true },
  ];
  gs.units.Three = [{ type: 'infantry', quantity: 3, owner: 'usa' }];
  gs.units.Tank = [{ type: 'infantry', quantity: 1, owner: 'usa' }, { type: 'armour', quantity: 1, owner: 'usa' }];
  gs.units.Gun = [{ type: 'aaGun', quantity: 1, owner: 'usa' }];
  gs.units.Factory = [{ type: 'factory', quantity: 1, owner: 'usa' }];
  gs.units.Hold = [{ type: 'garrison', quantity: 1, owner: 'usa' }, { type: 'infantry', quantity: 1, owner: 'usa' }];
  gs.units.Ally = [{ type: 'infantry', quantity: 1, owner: 'uk' }];
  gs.units.Other = [];
  const beforeEmpty = qty(gs, 'Empty', 'infantry', 'usa');
  const beforeOther = qty(gs, 'Other', 'infantry', 'ger');
  const beforeAlly = qty(gs, 'Ally', 'infantry', 'uk');
  gs.turnPhase = TURN_PHASES.MOBILIZE;
  gs.nextPhase();
  check('another player\'s Partisans does nothing on your turn',
    qty(gs, 'Empty', 'infantry', 'usa') === beforeEmpty
    && qty(gs, 'One', 'infantry', 'usa') === 1
    && qty(gs, 'Other', 'infantry', 'ger') === beforeOther
    && qty(gs, 'Ally', 'infantry', 'uk') === beforeAlly
    && !(gs.turnEvents || []).some((ev) => ev.type === 'partisans'));
  gs.playerTechs.usa.unlockedTechs = ['partisans'];
  gs.currentPlayerIndex = 0;
  gs.turnPhase = TURN_PHASES.MOBILIZE;
  gs.phase = GAME_PHASES.PLAYING;
  gs.turnPhase = TURN_PHASES.MOBILIZE;
  gs.nextPhase();
  check('end of turn adds one infantry where it qualifies',
    qty(gs, 'Empty', 'infantry', 'usa') === 1
    && qty(gs, 'One', 'infantry', 'usa') === 2
    && qty(gs, 'Two', 'infantry', 'usa') === 3
    && qty(gs, 'Three', 'infantry', 'usa') === 3
    && qty(gs, 'Tank', 'infantry', 'usa') === 1
    && qty(gs, 'Hold', 'infantry', 'usa') === 2
    && qty(gs, 'Factory', 'infantry', 'usa') === 0);
  const lines = (gs.turnEvents || []).filter((ev) => ev.type === 'partisans').map((ev) => ev.message);
  check('one log line per territory',
    lines.some((line) => line === 'Partisans: Bastion +1 infantry in Empty')
    && lines.some((line) => line === 'Partisans: Bastion +1 infantry in One')
    && lines.every((line) => !/[<>]/.test(line)));
  const saved = gs.toJSON();
  const loaded = new GameState({ risk: { factions: [] } }, LAND, []);
  loaded.loadFromJSON(saved);
  loaded.players = gs.players;
  quiet(loaded);
  const emptyAfter = qty(loaded, 'Empty', 'infantry', 'usa');
  loaded.currentPlayerIndex = 0;
  loaded.phase = GAME_PHASES.PLAYING;
  loaded.turnPhase = TURN_PHASES.MOBILIZE;
  loaded.nextPhase();
  check('a reload does not spawn again',
    qty(loaded, 'Empty', 'infantry', 'usa') === emptyAfter && qty(loaded, 'Two', 'infantry', 'usa') === 3);

  const setup = JSON.parse(readFileSync(join(root, 'data/setup.json'), 'utf8'));
  const map = JSON.parse(readFileSync(join(root, 'data/territories.json'), 'utf8'));
  const continents = JSON.parse(readFileSync(join(root, 'data/continents.json'), 'utf8'));
  const aiGame = new GameState(setup, map, continents);
  const players = setup.risk.factions.slice(0, 2).map((faction) => ({
    ...faction,
    isAI: true,
    aiDifficulty: 'easy',
  }));
  aiGame.initGame('risk', players, { gameOptions: { techSet: 'battleSphere' } });
  quiet(aiGame);
  aiGame.unitDefs = unitDefs;
  let guard = 0;
  while (aiGame.phase === GAME_PHASES.CAPITAL_PLACEMENT && guard < 6) {
    const land = aiGame.getPlayerTerritories(aiGame.currentPlayer.id)
      .find((name) => !aiGame.territoryByName[name]?.isWater);
    if (!aiGame.placeCapital(land)) break;
    guard += 1;
  }
  for (const player of aiGame.players) aiGame.unitsToPlace[player.id] = [];
  aiGame.finishPlacementRound({});
  const start = aiGame.currentPlayer.id;
  aiGame.playerTechs[start].unlockedTechs.push('partisans');
  aiGame._rollDie = () => 6;
  const ai = new AIController();
  ai.gameState = aiGame;
  ai.unitDefs = unitDefs;
  ai.skipMode = true;
  ai._delay = async () => {};
  const illegal = [];
  const orig = aiGame.moveUnits.bind(aiGame);
  aiGame.moveUnits = (...args) => {
    const result = orig(...args);
    if (result && result.success === false && /Paratroopers|Partisans/.test(result.error || '')) {
      illegal.push(result.error);
    }
    return result;
  };
  let crashed = null;
  let steps = 0;
  try {
    while (aiGame.currentPlayer?.id === start && aiGame.phase === GAME_PHASES.PLAYING && steps < 8) {
      await ai._processAITurn(null, aiGame.currentPlayer);
      steps += 1;
    }
  } catch (err) {
    crashed = err;
  }
  check('AI with Partisans finishes the turn', !crashed && aiGame.currentPlayer?.id !== start, crashed?.stack || `${aiGame.phase} ${aiGame.turnPhase}`);
  check('AI makes no illegal Partisans or Paratroopers move', illegal.length === 0, illegal.slice(0, 4));
}

console.log('=== City State capture ===');
{
  const LAND = [
    { name: 'Home', isWater: false, connections: ['Coast'], production: 8 },
    { name: 'Coast', isWater: false, connections: ['Home'], production: 3 },
    { name: 'Away', isWater: false, connections: ['Home'], production: 2 },
  ];
  const gs = new GameState({ risk: { factions: [] } }, LAND, []);
  quiet(gs);
  gs.players = [
    { id: 'usa', name: 'Bastion', isAI: false },
    { id: 'ger', name: 'Germany', isAI: false },
  ];
  gs.currentPlayerIndex = 0;
  gs.phase = GAME_PHASES.PLAYING;
  gs.turnPhase = TURN_PHASES.DEVELOP_TECH;
  gs.round = 2;
  gs.gameOptions = { techSet: 'battleSphere' };
  gs.playerState = {
    usa: { ipcs: 40, capitalTerritory: 'Home', hasPlacedCapital: true },
    ger: { ipcs: 20, capitalTerritory: 'Away', hasPlacedCapital: true },
  };
  gs.playerTechs = {
    usa: { unlockedTechs: [] },
    ger: { unlockedTechs: [] },
  };
  gs.territoryState = {
    Home: { owner: 'usa', isCapital: true },
    Coast: { owner: 'usa' },
    Away: { owner: 'ger', isCapital: true },
  };
  gs.units = { Home: [], Coast: [], Away: [] };
  gs.factoriesAtTurnStart = new Set(['Home', 'Coast', 'Away']);
  gs.unlockTech('usa', 'cityState', { territory: 'Coast' });
  check('the owner collects the city state value', gs.getEffectiveIpc('Coast') === 5);
  gs.territoryState.Coast.owner = 'ger';
  const factory = (gs.units.Coast || []).find((unit) => unit.type === 'factory');
  if (factory) factory.owner = 'ger';
  check('a captor keeps the city state IPC and a normal minor factory',
    gs.getEffectiveIpc('Coast') === 5
    && gs.incomePayout('ger').lines.some((row) => row.name === 'Coast' && row.ipc === 5)
    && gs.getFactoryCapacity('Coast') === 5);
  gs.territoryState.Coast.owner = 'usa';
  if (factory) factory.owner = 'usa';
  check('the original owner gets the city state factory back',
    gs.getEffectiveIpc('Coast') === 5 && gs.getFactoryCapacity('Coast') === 10);
}

console.log('=== Paratroopers non-combat ===');
{
  const LAND = [
    { name: 'Home', isWater: false, connections: ['Mid', 'Hostile', 'Sea'] },
    { name: 'Mid', isWater: false, connections: ['Home', 'Friend'] },
    { name: 'Friend', isWater: false, connections: ['Mid'] },
    { name: 'Hostile', isWater: false, connections: ['Home', 'Past'] },
    { name: 'Past', isWater: false, connections: ['Hostile'] },
    { name: 'Sea', isWater: true, connections: ['Home'] },
  ];
  function board(techs = ['paratroopers']) {
    const gs = new GameState({ risk: { factions: [] } }, LAND, []);
    quiet(gs);
    gs.players = [
      { id: 'usa', name: 'Bastion', isAI: false },
      { id: 'ger', name: 'Germany', isAI: true },
    ];
    gs.currentPlayerIndex = 0;
    gs.phase = GAME_PHASES.PLAYING;
    gs.turnPhase = TURN_PHASES.NON_COMBAT_MOVE;
    gs.round = 2;
    gs.gameOptions = { techSet: 'battleSphere', alwaysOnAA: false };
    gs.playerState = {
      usa: { ipcs: 20, capitalTerritory: 'Home', hasPlacedCapital: true },
      ger: { ipcs: 20, capitalTerritory: 'Hostile', hasPlacedCapital: true },
    };
    gs.playerTechs = {
      usa: { unlockedTechs: techs.slice() },
      ger: { unlockedTechs: [] },
    };
    gs.territoryState = {
      Home: { owner: 'usa' },
      Mid: { owner: 'usa' },
      Friend: { owner: 'usa' },
      Past: { owner: 'usa' },
      Hostile: { owner: 'ger' },
      Sea: { owner: null },
    };
    gs.units = {
      Home: [
        { type: 'bomber', quantity: 1, owner: 'usa' },
        { type: 'infantry', quantity: 1, owner: 'usa' },
      ],
      Mid: [],
      Friend: [],
      Past: [],
      Hostile: [{ type: 'infantry', quantity: 1, owner: 'ger' }],
      Sea: [],
    };
    gs.friendlyTerritoriesAtTurnStart = new Set(['Home', 'Mid', 'Friend', 'Past']);
    gs.unitDefs = unitDefs;
    return gs;
  }
  const gs = board();
  const names = sharedMoveDestinations(gs, 'Home', { bomber: 1, infantry: 1 }, unitDefs).map((row) => row.name);
  check('non-combat carry offers the friendly landing and not hostile or sea',
    names.includes('Friend') && names.includes('Mid') && !names.includes('Hostile') && !names.includes('Sea') && !names.includes('Past'),
    names);
  const route = dragMovementRoute(gs, {
    from: 'Home',
    to: 'Friend',
    playerId: 'usa',
    isCombatMove: false,
    selection: { bomber: 1, infantry: 1 },
    unitDefs,
  });
  check('the path preview reaches the friendly territory',
    route?.kind === 'paradrop' && route.names[0] === 'Home' && route.names.at(-1) === 'Friend');
  const moved = gs.moveUnits('Home', 'Friend', [
    { type: 'bomber', quantity: 1 },
    { type: 'infantry', quantity: 1 },
  ], unitDefs);
  check('bomber and infantry arrive together',
    moved.success === true
    && qty(gs, 'Friend', 'bomber', 'usa') === 1
    && qty(gs, 'Friend', 'infantry', 'usa') === 1
    && qty(gs, 'Home', 'bomber', 'usa') === 0,
    moved.error);
  const undo = gs.undoLastMove();
  check('undo restores both units',
    undo.success === true
    && qty(gs, 'Home', 'bomber', 'usa') === 1
    && qty(gs, 'Home', 'infantry', 'usa') === 1
    && qty(gs, 'Friend', 'bomber', 'usa') === 0);
  const sea = gs.moveUnits('Home', 'Sea', [{ type: 'bomber', quantity: 1 }, { type: 'infantry', quantity: 1 }], unitDefs);
  const hostile = gs.moveUnits('Home', 'Hostile', [{ type: 'bomber', quantity: 1 }, { type: 'infantry', quantity: 1 }], unitDefs);
  const blocked = gs.moveUnits('Home', 'Past', [{ type: 'bomber', quantity: 1 }, { type: 'infantry', quantity: 1 }], unitDefs);
  check('sea, hostile land, and a path through hostile land are refused',
    sea.success === false && hostile.success === false && blocked.success === false
    && /friendly territory/.test(sea.error || '')
    && /friendly territory/.test(hostile.error || '')
    && /hostile land/.test(blocked.error || ''),
    [sea.error, hostile.error, blocked.error]);
  gs.units.Home.push({ type: 'mechanizedInfantry', quantity: 1, owner: 'usa' });
  const mech = classifyParadropMove({
    gameState: gs,
    playerId: 'usa',
    isNonCombatMove: true,
    units: [{ type: 'bomber', quantity: 1 }, { type: 'mechanizedInfantry', quantity: 1 }],
    from: 'Home',
    to: 'Friend',
    unitDefs,
  });
  check('mechanized infantry is not carried', mech.kind === 'none');
  gs.units.Home = gs.units.Home.filter((unit) => unit.type !== 'mechanizedInfantry');
  gs.units.Home.find((unit) => unit.type === 'infantry').moved = true;
  const walked = gs.moveUnits('Home', 'Friend', [{ type: 'bomber', quantity: 1 }, { type: 'infantry', quantity: 1 }], unitDefs);
  check('infantry that already moved cannot be carried', walked.success === false && /already moved/.test(walked.error || ''), walked.error);
  const fresh = board();
  fresh.units.Home.find((unit) => unit.type === 'bomber').moved = true;
  const flown = fresh.moveUnits('Home', 'Friend', [{ type: 'bomber', quantity: 1 }, { type: 'infantry', quantity: 1 }], unitDefs);
  check('a bomber that already moved cannot carry', flown.success === false && /already moved/.test(flown.error || ''), flown.error);
  const plain = board([]);
  const normal = plain.moveUnits('Home', 'Friend', [{ type: 'bomber', quantity: 1 }, { type: 'infantry', quantity: 1 }], unitDefs);
  check('without the tech the infantry does not fly', normal.success === false);
  const combat = board();
  combat.turnPhase = TURN_PHASES.COMBAT_MOVE;
  const dropped = combat.moveUnits('Home', 'Hostile', [{ type: 'bomber', quantity: 1 }, { type: 'infantry', quantity: 1 }], unitDefs);
  check('combat-move drop into the first hostile territory is unchanged',
    dropped.success === true && qty(combat, 'Hostile', 'infantry', 'usa') === 1, dropped.error);

  const aa = board();
  aa.gameOptions.alwaysOnAA = true;
  aa.units.Mid = [{ type: 'aaGun', quantity: 1, owner: 'ger' }];
  aa._rollDie = () => 1;
  const carried = aa.moveUnits('Home', 'Friend', [{ type: 'bomber', quantity: 1 }, { type: 'infantry', quantity: 1 }], unitDefs);
  const shot = aa.commitFlyoverAa(null, unitDefs);
  check('AA on the carry path kills the bomber and its infantry',
    carried.success === true
    && shot?.[0]?.territory === 'Mid'
    && qty(aa, 'Friend', 'bomber', 'usa') === 0
    && qty(aa, 'Friend', 'infantry', 'usa') === 0,
    shot);
}

if (failures) {
  console.error(`\n${failures} failed`);
  process.exit(1);
}
console.log('\nAll unified.93 checks passed');

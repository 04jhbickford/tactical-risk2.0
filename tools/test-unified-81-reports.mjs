// V2.81.57-unified.81 — Japan sea icons, no single-player turn ping,
// Plot Course tally / drag / dropdown, movement left after End Plotting,
// Return to base keeps plotted aircraft and warns on enemy AA.
// Run: node tools/test-unified-81-reports.mjs

import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

globalThis.localStorage ??= { getItem() { return null; }, setItem() {}, removeItem() {} };
globalThis.Image ??= class Image {
  set src(_) {}
};

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const unitDefs = JSON.parse(readFileSync(join(root, 'data/units.json'), 'utf8'));
const { GAME_VERSION, SCHEMA_VERSION } = await import(pathToFileURL(join(root, 'src/version.js')));
const { stampAtLeast } = await import(pathToFileURL(join(root, 'tools/stamp-at-least.mjs')));
const { GameState, GAME_PHASES, TURN_PHASES } = await import(pathToFileURL(join(root, 'src/state/gameState.js')));
const { UnitRenderer } = await import(pathToFileURL(join(root, 'src/map/unitRenderer.js')));
const { bindDiscordTurnPing } = await import(pathToFileURL(join(root, 'src/multiplayer/discordTurnPing.js')));
const {
  applyPlotCrossings,
  applyPlotRoute,
  applyPlotStep,
  createPlotSession,
  endPlotSession,
  plotDragSteps,
  plotCourseOffered,
  plotOverlay,
  plotPaneHtml,
  plotRouteNames,
  plotTally,
  undoPlotTo,
} = await import(pathToFileURL(join(root, 'src/ui/plotCourse.js')));
const {
  applyNcmReturnToBase,
  listNcmReturnToBaseMoves,
  listedAircraftMoveLabel,
  returnHomeAaTerritories,
} = await import(pathToFileURL(join(root, 'src/state/airLanding.js')));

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

function playing(territories, owners, units) {
  const gs = new GameState({ risk: { factions: [] } }, territories, []);
  gs.players = [
    { id: 'usa', name: 'Bastion', isAI: false },
    { id: 'ger', name: 'Germany', isAI: true },
    { id: 'uk', name: 'UK', isAI: false },
  ];
  gs.currentPlayerIndex = 0;
  gs.phase = GAME_PHASES.PLAYING;
  gs.turnPhase = TURN_PHASES.COMBAT_MOVE;
  gs.playerState = {
    usa: { ipcs: 20, capitalTerritory: 'Home', hasPlacedCapital: true },
    ger: { ipcs: 20, capitalTerritory: 'Gap', hasPlacedCapital: true },
    uk: { ipcs: 20, capitalTerritory: 'Far', hasPlacedCapital: true },
  };
  gs.playerTechs = {
    usa: { techTokens: 0, unlockedTechs: [] },
    ger: { techTokens: 0, unlockedTechs: [] },
    uk: { techTokens: 0, unlockedTechs: [] },
  };
  gs.territoryState = {};
  gs.units = {};
  for (const territory of territories) {
    gs.territoryState[territory.name] = { owner: owners[territory.name] || null };
    gs.units[territory.name] = units[territory.name] ? units[territory.name].map((unit) => ({ ...unit })) : [];
  }
  gs._unitDefs = unitDefs;
  gs.unitDefs = unitDefs;
  return gs;
}

const AIR = [
  { name: 'Home', isWater: false, connections: ['West', 'North'] },
  { name: 'West', isWater: false, connections: ['Home', 'Far'] },
  { name: 'North', isWater: false, connections: ['Home'] },
  { name: 'Far', isWater: false, connections: ['Gap', 'West'] },
  { name: 'Gap', isWater: false, connections: ['Far', 'Home'] },
];

console.log('=== stamp ===');
{
  const html = readFileSync(join(root, 'index.html'), 'utf8');
  const stamp = 'V2.81.57-unified.81';
  check('display stamp is V2.81.57-unified.81 or later', stampAtLeast(GAME_VERSION, stamp));
  check('schema stays 12', SCHEMA_VERSION === 12);
  check('index.html pins the current stamp five times', [
    `name="tr-game-version" content="${GAME_VERSION}"`,
    `window.__TR_GAME_VERSION = '${GAME_VERSION}'`,
    `var LOCKED = '${GAME_VERSION}'`,
    `style.css?v=${GAME_VERSION}`,
    `src/main.js?v=${GAME_VERSION}`,
  ].every((pin) => html.includes(pin)));
}

console.log('=== A. Japan sea icons are not on land ===');
{
  const maps = [
    ['classic', JSON.parse(readFileSync(join(root, 'data/territories.json'), 'utf8'))],
    ['pacific', JSON.parse(readFileSync(join(root, 'data/maps/pacific/territories.json'), 'utf8'))],
  ];
  for (const [label, territories] of maps) {
    const renderer = new UnitRenderer({ units: {} }, territories, unitDefs);
    const lands = territories.filter((territory) => !territory.isWater);
    const japan = territories.find((territory) => territory.name === 'Japan Sea Zone');
    if (japan) {
      const [cx, cy] = renderer._getTerritoryCenter(japan);
      const anchor = renderer._adjustSeaZoneCenter(japan, cx, cy);
      const onJapan = renderer._pointInPolygons(anchor.x, anchor.y, renderer.territoryByName.Japan?.polygons || []);
      const inSea = renderer._pointInPolygons(anchor.x, anchor.y, japan.polygons);
      check('Japan Sea Zone anchor is in the water', inSea === true && onJapan === false, anchor);
    }
    let onLand = 0;
    for (const zone of territories) {
      if (!zone.isWater || !zone.polygons?.length) continue;
      const [cx, cy] = renderer._getTerritoryCenter(zone);
      if (cx == null) continue;
      const anchor = renderer._adjustSeaZoneCenter(zone, cx, cy);
      const insideSea = renderer._pointInPolygons(anchor.x, anchor.y, zone.polygons);
      const landHit = lands.some((land) => renderer._pointInPolygons(anchor.x, anchor.y, land.polygons || []));
      if (!insideSea || landHit) onLand += 1;
    }
    check(`${label} sea-zone anchors stay in water and off land`, onLand === 0, onLand);
  }
}

console.log('=== B. single-player sends no turn ping ===');
{
  const posts = [];
  const gs = playing(AIR, { Home: 'usa', West: 'usa', North: 'usa', Far: 'usa', Gap: 'ger' }, {});
  gs.localPlay = true;
  gs.round = 1;
  gs.phase = GAME_PHASES.UNIT_PLACEMENT;
  bindDiscordTurnPing(gs, {
    getGameId: () => 'DAEWJH',
    post: () => {
      posts.push('local');
      return { ok: true };
    },
  });
  gs.currentPlayerIndex = 2;
  gs._notify();
  check('an explicit local game does not post, even with a leftover code', posts.length === 0, posts);

  const online = [];
  const live = playing(AIR, { Home: 'usa', West: 'usa', North: 'usa', Far: 'usa', Gap: 'ger' }, {});
  delete live.localPlay;
  bindDiscordTurnPing(live, {
    getGameId: () => 'ONLINE',
    post: () => {
      online.push('mp');
      return { ok: true };
    },
  });
  live.currentPlayerIndex = 2;
  live._notify();
  check('a game state that is not marked local still pings once', online.length === 1, online);

  const mainSrc = readFileSync(join(root, 'src/main.js'), 'utf8');
  const localStart = mainSrc.slice(
    mainSrc.indexOf('Initialize game state for local game'),
    mainSrc.indexOf('Wire up all game components'),
  );
  check('local start is explicitly local after a save load',
    localStart.includes('loadFromJSON')
    && localStart.includes('localPlay = true')
    && localStart.lastIndexOf('localPlay = true') > localStart.indexOf('loadFromJSON')
    && localStart.includes('currentGameCode = null'));
}

console.log('=== C. tally, route, and Move to dropdown ===');
{
  const owners = { Home: 'usa', West: 'usa', North: 'usa', Far: 'usa', Gap: 'ger' };
  const gs = playing(AIR, owners, {
    Home: [{ type: 'bomber', quantity: 1, owner: 'usa' }],
  });
  const session = createPlotSession({
    from: 'Home', selection: { bomber: 1 }, unitDefs, gameState: gs,
  });
  const step = await applyPlotStep(gs, session, 'West', unitDefs);
  check('the first bomber step moves', step.success === true && qty(gs, 'West', 'bomber') === 1, step.error);
  delete gs.airUnitOrigins;
  const tally = plotTally(gs, session, unitDefs);
  check('the first step still costs 1 when the move label is missing', tally.remaining === 5 && tally.total === 6, tally);

  const fresh = playing(AIR, owners, {
    Home: [{ type: 'bomber', quantity: 1, owner: 'usa' }],
  });
  const plot = createPlotSession({
    from: 'Home', selection: { bomber: 1 }, unitDefs, gameState: fresh,
  });
  const route = typeof plotRouteNames === 'function' ? plotRouteNames(fresh, plot, 'Far', unitDefs) : null;
  check('a two-territory drag is one step per territory', route?.join(',') === 'West,Far', route);
  const flown = typeof applyPlotRoute === 'function'
    ? await applyPlotRoute(fresh, plot, 'Far', unitDefs)
    : { success: false, error: 'missing' };
  check('the route logs both steps and the tally is 4 of 6',
    flown.success === true && plot.steps.length === 2 && plotTally(fresh, plot, unitDefs).remaining === 4
    && qty(fresh, 'Far', 'bomber') === 1, flown.error);
  const html = plotPaneHtml(plotOverlay(fresh, plot, unitDefs));
  check('the plotting pane keeps Move to', html.includes('Move to:') && html.includes('data-plot-move-to="1"') && html.includes('4 of 6 movement remaining'));
}

console.log('=== D. movement left after End Plotting is one turn budget ===');
{
  const owners = { Home: 'usa', West: 'usa', North: 'usa', Far: 'usa', Gap: 'usa' };
  const gs = playing(AIR, owners, {
    Home: [{ type: 'bomber', quantity: 1, owner: 'usa' }],
  });
  const session = createPlotSession({
    from: 'Home', selection: { bomber: 1 }, unitDefs, gameState: gs,
  });
  await applyPlotStep(gs, session, 'West', unitDefs);
  endPlotSession(gs, session, unitDefs);
  const stack = (gs.units.West || []).find((unit) => unit.type === 'bomber');
  check('ending keeps the moved flag and the step already spent',
    stack?.moved === true && (stack.movementUsed || 0) === 1, stack);
  const again = gs.moveUnits('West', 'Far', [{ type: 'bomber', quantity: 1 }], unitDefs);
  check('the bomber can still move with movement left', again.success === true && qty(gs, 'Far', 'bomber') === 1, again.error);
  gs.turnPhase = TURN_PHASES.NON_COMBAT_MOVE;
  const third = gs.moveUnits('Far', 'Gap', [{ type: 'bomber', quantity: 1 }], unitDefs);
  const fourth = gs.moveUnits('Gap', 'Home', [{ type: 'bomber', quantity: 1 }], unitDefs);
  const fifth = gs.moveUnits('Home', 'North', [{ type: 'bomber', quantity: 1 }], unitDefs);
  const sixth = gs.moveUnits('North', 'Home', [{ type: 'bomber', quantity: 1 }], unitDefs);
  const seventh = gs.moveUnits('Home', 'West', [{ type: 'bomber', quantity: 1 }], unitDefs);
  check('combat and non-combat share the six steps',
    third.success === true && fourth.success === true && fifth.success === true
    && sixth.success === true && seventh.success === false && qty(gs, 'Home', 'bomber') === 1,
    { third: third.error, fourth: fourth.error, fifth: fifth.error, sixth: sixth.error, seventh: seventh.error });

  const normal = playing(AIR, owners, {
    Home: [{ type: 'bomber', quantity: 1, owner: 'usa' }],
  });
  const once = normal.moveUnits('Home', 'Far', [{ type: 'bomber', quantity: 1 }], unitDefs);
  const twice = normal.moveUnits('Far', 'Gap', [{ type: 'bomber', quantity: 1 }], unitDefs);
  check('a normal air move is still one commitment', once.success === true && twice.success === false, twice.error);
}

console.log('=== E. return to base keeps plotted aircraft and warns on AA ===');
{
  const owners = { Home: 'usa', West: 'usa', North: 'usa', Far: 'usa', Gap: 'ger' };
  const gs = playing(AIR, owners, {
    Home: [{ type: 'bomber', quantity: 1, owner: 'usa' }],
    Gap: [{ type: 'aaGun', quantity: 1, owner: 'ger' }],
  });
  const session = createPlotSession({
    from: 'Home', selection: { bomber: 1 }, unitDefs, gameState: gs,
  });
  const out = typeof applyPlotRoute === 'function'
    ? await applyPlotRoute(gs, session, 'Far', unitDefs)
    : { success: false, error: 'missing' };
  check('combat plot reaches Far', out.success === true && qty(gs, 'Far', 'bomber') === 1, out.error);
  endPlotSession(gs, session, unitDefs);
  const before = qty(gs, 'Home', 'bomber') + qty(gs, 'West', 'bomber') + qty(gs, 'Far', 'bomber');
  gs.turnPhase = TURN_PHASES.NON_COMBAT_MOVE;
  // Far was taken this turn, so the bomber is still airborne.
  gs.friendlyTerritoriesAtTurnStart = new Set(['Home', 'West', 'North']);
  gs.capturedThisTurn = new Set(['Far']);
  const planned = listNcmReturnToBaseMoves(gs, unitDefs);
  check('return to base still sees the plotted bomber',
    planned.some((step) => step.type === 'bomber' && step.from === 'Far' && step.to === 'Home' && step.quantity === 1),
    planned);
  const skulls = typeof returnHomeAaTerritories === 'function' ? returnHomeAaTerritories(gs, unitDefs) : [];
  check('the flight home warns on the enemy AA territory', skulls.includes('Gap'), skulls);
  check('plot course is offered for the flight home', plotCourseOffered({
    turnPhase: 'non_combat_move',
    selection: { bomber: 1 },
    unitDefs,
    gameState: gs,
    fromName: 'Far',
  }));
  check('plot course is not offered for a tank non-combat move', !plotCourseOffered({
    turnPhase: 'non_combat_move',
    selection: { armour: 1 },
    unitDefs,
    gameState: gs,
    fromName: 'Far',
  }));
  const home = createPlotSession({
    from: 'Far', selection: { bomber: 1 }, unitDefs, gameState: gs,
  });
  const safe = typeof plotRouteNames === 'function' ? plotRouteNames(gs, home, 'Home', unitDefs) : null;
  check('the flight home can plot around the AA gun', safe?.join(',') === 'West,Home', safe);
  const sent = applyNcmReturnToBase(gs, unitDefs);
  const after = qty(gs, 'Home', 'bomber') + qty(gs, 'West', 'bomber') + qty(gs, 'Far', 'bomber') + qty(gs, 'Gap', 'bomber');
  check('return to base flies the bomber home and does not remove it',
    sent.moved === 1 && qty(gs, 'Home', 'bomber') === 1 && after === before, { sent, before, after });
}

console.log('=== fresh bombers are not charged another stack origin ===');
{
  const names = ['S', 'M', 'T1', 'T2', 'T3', 'T4', 'T5', 'T6'];
  const line = names.map((name, index) => ({
    name,
    isWater: false,
    connections: [names[index - 1], names[index + 1]].filter(Boolean),
  }));
  const owners = Object.fromEntries(names.map((name) => [name, 'usa']));
  const gs = playing(line, owners, {
    S: [{ type: 'bomber', quantity: 1, owner: 'usa' }],
    M: [{ type: 'bomber', quantity: 2, owner: 'usa' }],
  });
  const arrived = gs.moveUnits('S', 'M', [{ type: 'bomber', quantity: 1 }], unitDefs);
  check('a normal bomber can land on fresh bombers', arrived.success === true, arrived.error);
  const far = gs.moveUnits('M', 'T6', [{ type: 'bomber', quantity: 2 }], unitDefs);
  check('the fresh bombers still have their own range of 6', far.success === true && qty(gs, 'T6', 'bomber') === 2, far.error);
  const again = playing(line, owners, {
    S: [{ type: 'bomber', quantity: 1, owner: 'usa' }],
    M: [{ type: 'bomber', quantity: 2, owner: 'usa' }],
  });
  again.moveUnits('S', 'M', [{ type: 'bomber', quantity: 1 }], unitDefs);
  const session = createPlotSession({
    from: 'M', selection: { bomber: 2 }, unitDefs, gameState: again,
  });
  const tally = plotTally(again, session, unitDefs);
  check('plot course on the fresh bombers starts at 6 of 6', tally.remaining === 6 && tally.total === 6, tally);
  const step = await applyPlotStep(again, session, 'T1', unitDefs);
  check('the first step from the fresh bombers is allowed', step.success === true && qty(again, 'T1', 'bomber') === 2, step.error);
}

console.log('=== a finished normal flight does not join a plotted stack ===');
{
  const names = ['A', 'B', 'C', 'D', 'E'];
  const line = names.map((name, index) => ({
    name,
    isWater: false,
    connections: [names[index - 1], names[index + 1]].filter(Boolean),
  }));
  const owners = Object.fromEntries(names.map((name) => [name, 'usa']));
  const gs = playing(line, owners, {
    A: [{ type: 'bomber', quantity: 1, owner: 'usa' }],
    E: [{ type: 'bomber', quantity: 2, owner: 'usa', moved: true, movementUsed: 1 }],
  });
  gs.airUnitOrigins = { E: { bomber: { origin: 'D', distance: 1, movement: 6 } } };
  const flown = gs.moveUnits('A', 'E', [{ type: 'bomber', quantity: 1 }], unitDefs);
  check('the distance-4 flight lands', flown.success === true, flown.error);
  const atE = (gs.units.E || []).filter((unit) => unit.type === 'bomber');
  const spent = atE.find((unit) => unit.moved && !(Number(unit.movementUsed) > 0));
  const plotted = atE.find((unit) => (Number(unit.movementUsed) || 0) === 1);
  check('the finished flight stays its own spent stack',
    spent?.quantity === 1 && plotted?.quantity === 2, atE);
  const tooMany = gs.moveUnits('E', 'D', [{ type: 'bomber', quantity: 3 }], unitDefs);
  check('the spent bomber cannot fly on with the plotted ones', tooMany.success === false, tooMany.error);
  const rest = gs.moveUnits('E', 'D', [{ type: 'bomber', quantity: 2 }], unitDefs);
  check('the plotted bombers can still spend their own movement',
    rest.success === true && qty(gs, 'D', 'bomber') === 2 && qty(gs, 'E', 'bomber') === 1, rest.error);
}

console.log('=== a drag follows the territories the pointer crosses ===');
{
  const board = [
    { name: 'Home', isWater: false, connections: ['Novosibirsk'] },
    { name: 'Novosibirsk', isWater: false, connections: ['Home', 'Mongolia', 'China'] },
    { name: 'Mongolia', isWater: false, connections: ['Novosibirsk', 'China'] },
    { name: 'China', isWater: false, connections: ['Novosibirsk', 'Mongolia', 'Manchuria'] },
    { name: 'Manchuria', isWater: false, connections: ['China'] },
  ];
  const owners = Object.fromEntries(board.map((t) => [t.name, 'usa']));
  const gs = playing(board, owners, {
    Novosibirsk: [{ type: 'bomber', quantity: 1, owner: 'usa' }],
  });
  const session = createPlotSession({
    from: 'Novosibirsk', selection: { bomber: 1 }, unitDefs, gameState: gs,
  });
  const shortest = typeof plotRouteNames === 'function'
    ? plotRouteNames(gs, session, 'Manchuria', unitDefs)
    : null;
  const crossed = ['Mongolia', 'China', 'Manchuria'];
  const steered = typeof plotDragSteps === 'function' ? plotDragSteps(gs, session, crossed) : [];
  check('the shortest path skips Mongolia', shortest?.join(',') === 'China,Manchuria', shortest);
  check('the drag keeps the territories the pointer crossed', steered.join(',') === crossed.join(','), steered);
  const flown = typeof applyPlotCrossings === 'function'
    ? await applyPlotCrossings(gs, session, crossed, unitDefs)
    : { success: false, error: 'missing' };
  check('each crossed territory is one plotted step',
    flown.success === true
    && session.steps.map((step) => step.territory).join(',') === crossed.join(',')
    && plotTally(gs, session, unitDefs).remaining === 3
    && qty(gs, 'Manchuria', 'bomber') === 1,
    flown.error);
}

console.log('=== reload keeps movement that is still left ===');
{
  const names = ['A', 'B', 'C', 'D', 'E', 'F', 'G'];
  const line = names.map((name, index) => ({
    name,
    isWater: false,
    connections: [names[index - 1], names[index + 1]].filter(Boolean),
  }));
  const owners = Object.fromEntries(names.map((name) => [name, 'usa']));
  const gs = playing(line, owners, {
    A: [{ type: 'bomber', quantity: 1, owner: 'usa' }],
  });
  const session = createPlotSession({
    from: 'A', selection: { bomber: 1 }, unitDefs, gameState: gs,
  });
  const one = await applyPlotStep(gs, session, 'B', unitDefs);
  check('reload setup takes one step', one.success === true, one.error);
  endPlotSession(gs, session, unitDefs);
  const loaded = new GameState({ risk: { factions: [] } }, line, []);
  loaded.loadFromJSON(gs.toJSON());
  const more = loaded.moveUnits('B', 'C', [{ type: 'bomber', quantity: 1 }], unitDefs);
  check('a reload can spend movement that is still left', more.success === true && qty(loaded, 'C', 'bomber') === 1, more.error);

  const spentGame = playing(line, owners, {
    A: [{ type: 'bomber', quantity: 1, owner: 'usa' }],
  });
  const spentSession = createPlotSession({
    from: 'A', selection: { bomber: 1 }, unitDefs, gameState: spentGame,
  });
  let walked = true;
  for (const name of ['B', 'C', 'D', 'E', 'F', 'G']) {
    const step = await applyPlotStep(spentGame, spentSession, name, unitDefs);
    if (!step.success) walked = false;
  }
  endPlotSession(spentGame, spentSession, unitDefs);
  const spentLoad = new GameState({ risk: { factions: [] } }, line, []);
  spentLoad.loadFromJSON(spentGame.toJSON());
  const past = spentLoad.moveUnits('G', 'F', [{ type: 'bomber', quantity: 1 }], unitDefs);
  check('a reload cannot move a bomber that spent all six',
    walked && past.success === false && qty(spentLoad, 'G', 'bomber') === 1, past.error);
}

console.log('=== undo keeps the movement that is still left ===');
{
  const owners = { Home: 'usa', West: 'usa', North: 'usa', Far: 'usa', Gap: 'usa' };
  const gs = playing(AIR, owners, {
    Home: [{ type: 'bomber', quantity: 1, owner: 'usa' }],
  });
  const session = createPlotSession({
    from: 'Home', selection: { bomber: 1 }, unitDefs, gameState: gs,
  });
  await applyPlotStep(gs, session, 'West', unitDefs);
  await applyPlotStep(gs, session, 'Far', unitDefs);
  const undone = undoPlotTo(gs, session, session.steps[1].id, unitDefs);
  check('a single-step undo leaves the first step', undone.success === true && session.steps.length === 1, undone);
  endPlotSession(gs, session, unitDefs);
  const live = (gs.units.West || []).find((unit) => unit.type === 'bomber');
  const onward = gs.moveUnits('West', 'Far', [{ type: 'bomber', quantity: 1 }], unitDefs);
  check('after undo and End Plotting the bomber can still move',
    live?.moved === true && (live.movementUsed || 0) === 1 && onward.success === true, onward.error);

  const again = playing(AIR, owners, {
    Home: [{ type: 'bomber', quantity: 1, owner: 'usa' }],
  });
  const againSession = createPlotSession({
    from: 'Home', selection: { bomber: 1 }, unitDefs, gameState: again,
  });
  await applyPlotStep(again, againSession, 'West', unitDefs);
  await applyPlotStep(again, againSession, 'Far', unitDefs);
  undoPlotTo(again, againSession, againSession.steps[1].id, unitDefs);
  endPlotSession(again, againSession, unitDefs);
  const loaded = new GameState({ risk: { factions: [] } }, AIR, []);
  loaded.loadFromJSON(again.toJSON());
  const kept = (loaded.units.West || []).find((unit) => unit.type === 'bomber');
  const after = loaded.moveUnits('West', 'Far', [{ type: 'bomber', quantity: 1 }], unitDefs);
  check('that remainder survives a reload',
    kept?.moved === true && (kept.movementUsed || 0) === 1 && after.success === true, after.error);
  const extra = [];
  let from = 'Far';
  for (const to of ['Gap', 'Home', 'North', 'Home', 'West']) {
    const hop = loaded.moveUnits(from, to, [{ type: 'bomber', quantity: 1 }], unitDefs);
    extra.push(hop.success);
    if (hop.success) from = to;
  }
  check('a reload cannot grant more movement than remains',
    extra.join(',') === 'true,true,true,true,false', extra);

  const chain = [
    { name: 'P0', isWater: false, connections: ['P1'] },
    { name: 'P1', isWater: false, connections: ['P0', 'P2'] },
    { name: 'P2', isWater: false, connections: ['P1', 'P3'] },
    { name: 'P3', isWater: false, connections: ['P2', 'P4'] },
    { name: 'P4', isWater: false, connections: ['P3'] },
  ];
  const chainOwners = Object.fromEntries(chain.map((t) => [t.name, 'usa']));
  const cascaded = playing(chain, chainOwners, {
    P0: [{ type: 'bomber', quantity: 1, owner: 'usa' }],
  });
  const cascade = createPlotSession({
    from: 'P0', selection: { bomber: 1 }, unitDefs, gameState: cascaded,
  });
  for (const name of ['P1', 'P2', 'P3', 'P4']) {
    await applyPlotStep(cascaded, cascade, name, unitDefs);
  }
  undoPlotTo(cascaded, cascade, cascade.steps[2].id, unitDefs);
  endPlotSession(cascaded, cascade, unitDefs);
  const away = (cascaded.units.P2 || []).find((unit) => unit.type === 'bomber');
  const cascadeLoad = new GameState({ risk: { factions: [] } }, chain, []);
  cascadeLoad.loadFromJSON(cascaded.toJSON());
  const awayLoaded = (cascadeLoad.units.P2 || []).find((unit) => unit.type === 'bomber');
  const still = cascadeLoad.moveUnits('P2', 'P3', [{ type: 'bomber', quantity: 1 }], unitDefs);
  check('a cascade undo that leaves the bomber away keeps the steps that remain',
    cascade.steps.length === 2
    && away?.moved === true && (away.movementUsed || 0) === 2
    && awayLoaded?.moved === true && (awayLoaded.movementUsed || 0) === 2
    && still.success === true,
    { steps: cascade.steps.length, away, awayLoaded, error: still.error });
}

console.log('=== a mixed movement level cannot fly on the fresh range ===');
{
  const names = ['A', 'B', 'C', 'D', 'E', 'F', 'G'];
  const line = names.map((name, index) => ({
    name,
    isWater: false,
    connections: [names[index - 1], names[index + 1]].filter(Boolean),
  }));
  const owners = Object.fromEntries(names.map((name) => [name, 'usa']));
  const gs = playing(line, owners, {
    A: [
      { type: 'bomber', quantity: 2, owner: 'usa' },
      { type: 'bomber', quantity: 1, owner: 'usa', moved: true, movementUsed: 4 },
    ],
  });
  const tooFar = gs.moveUnits('A', 'G', [{ type: 'bomber', quantity: 3 }], unitDefs);
  check('moveUnits refuses a mixed stack the most-spent bomber cannot finish',
    tooFar.success === false && qty(gs, 'A', 'bomber') === 3, tooFar.error);
  const mid = gs.moveUnits('A', 'C', [{ type: 'bomber', quantity: 3 }], unitDefs);
  const spent = (gs.units.C || []).find((unit) => unit.type === 'bomber' && (unit.movementUsed || 0) >= 6);
  check('a two-step mixed move stays inside the spent bomber allowance',
    mid.success === true && spent?.quantity === 1 && (spent.movementUsed || 0) === 6, mid.error);
}

console.log('=== undo restores the movement already spent ===');
{
  const names = ['Evenki', 'Novosibirsk', 'Mongolia', 'China', 'Manchuria', 'Kwangtung', 'Siam', 'Indo'];
  const route = names.map((name, index) => ({
    name,
    isWater: false,
    connections: [names[index - 1], names[index + 1]].filter(Boolean),
  }));
  const owners = Object.fromEntries(names.map((name) => [name, 'usa']));
  const bomberAt = (gs, territory) => (gs.units[territory] || []).find((unit) => (
    unit.type === 'bomber' && unit.owner === 'usa' && !unit.id
  ));
  const reloadOf = (gs) => {
    const loaded = new GameState({ risk: { factions: [] } }, route, []);
    loaded.loadFromJSON(gs.toJSON());
    loaded.unitDefs = unitDefs;
    loaded._unitDefs = unitDefs;
    return loaded;
  };
  const walk = (gs, start, hops) => {
    const out = [];
    let from = start;
    for (const to of hops) {
      const hop = gs.moveUnits(from, to, [{ type: 'bomber', quantity: 1 }], unitDefs);
      out.push(hop.success === true);
      if (hop.success) from = to;
    }
    return out.join(',');
  };
  const kept = (gs, territory, used, left) => {
    const unit = bomberAt(gs, territory);
    const origin = gs.airUnitOrigins?.[territory]?.bomber;
    const label = listedAircraftMoveLabel(gs, territory, 'bomber', unitDefs);
    return !!unit
      && unit.moved === true
      && (unit.movementUsed || 0) === used
      && origin?.distance === used
      && label?.remaining === left
      && qty(gs, territory, 'bomber') === 1;
  };

  const r1 = playing(route, owners, {
    Evenki: [{ type: 'bomber', quantity: 1, owner: 'usa' }],
  });
  const r1Session = createPlotSession({
    from: 'Evenki', selection: { bomber: 1 }, unitDefs, gameState: r1,
  });
  for (const name of ['Novosibirsk', 'Mongolia']) {
    const step = await applyPlotStep(r1, r1Session, name, unitDefs);
    check(`R1 plot reaches ${name}`, step.success === true, step.error);
  }
  endPlotSession(r1, r1Session, unitDefs);
  const onward = r1.moveUnits('Mongolia', 'China', [{ type: 'bomber', quantity: 1 }], unitDefs);
  const undone = r1.undoLastMove();
  check('R1 undoes the normal move and keeps 4 left',
    onward.success === true && undone.success === true && kept(r1, 'Mongolia', 2, 4),
    { error: undone.error, unit: bomberAt(r1, 'Mongolia'), origin: r1.airUnitOrigins?.Mongolia?.bomber });
  const r1Loaded = reloadOf(r1);
  check('R1 reload keeps 4 left', kept(r1Loaded, 'Mongolia', 2, 4), bomberAt(r1Loaded, 'Mongolia'));
  check('R1 can spend the 4 left and no more',
    walk(r1, 'Mongolia', ['China', 'Manchuria', 'Kwangtung', 'Siam', 'Indo']) === 'true,true,true,true,false');
  check('R1 reload can spend the 4 left and no more',
    walk(r1Loaded, 'Mongolia', ['China', 'Manchuria', 'Kwangtung', 'Siam', 'Indo']) === 'true,true,true,true,false');

  const r2 = playing(route, owners, {
    Evenki: [{ type: 'bomber', quantity: 1, owner: 'usa' }],
  });
  const r2First = createPlotSession({
    from: 'Evenki', selection: { bomber: 1 }, unitDefs, gameState: r2,
  });
  for (const name of ['Novosibirsk', 'Mongolia']) await applyPlotStep(r2, r2First, name, unitDefs);
  endPlotSession(r2, r2First, unitDefs);
  const r2Again = createPlotSession({
    from: 'Mongolia', selection: { bomber: 1 }, unitDefs, gameState: r2,
  });
  const r2Step = await applyPlotStep(r2, r2Again, 'China', unitDefs);
  const r2Undo = undoPlotTo(r2, r2Again, r2Again.steps[0].id, unitDefs);
  endPlotSession(r2, r2Again, unitDefs);
  check('R2 undoes the new plot step and keeps 4 left',
    r2Step.success === true && r2Undo.success === true && r2Again.steps.length === 0 && kept(r2, 'Mongolia', 2, 4),
    { unit: bomberAt(r2, 'Mongolia'), origin: r2.airUnitOrigins?.Mongolia?.bomber });
  const r2Loaded = reloadOf(r2);
  check('R2 reload keeps 4 left', kept(r2Loaded, 'Mongolia', 2, 4), bomberAt(r2Loaded, 'Mongolia'));
  check('R2 reload can spend the 4 left and no more',
    walk(r2Loaded, 'Mongolia', ['China', 'Manchuria', 'Kwangtung', 'Siam', 'Indo']) === 'true,true,true,true,false');

  const r3 = playing(route, owners, {
    Evenki: [{ type: 'bomber', quantity: 1, owner: 'usa' }],
  });
  const r3Session = createPlotSession({
    from: 'Evenki', selection: { bomber: 1 }, unitDefs, gameState: r3,
  });
  for (const name of ['Novosibirsk', 'Mongolia', 'China', 'Mongolia']) {
    const step = await applyPlotStep(r3, r3Session, name, unitDefs);
    check(`R3 plot reaches ${name}`, step.success === true, step.error);
  }
  endPlotSession(r3, r3Session, unitDefs);
  const r3Undo = r3.undoLastMove();
  check('R3 undoes the newest plotted step and keeps 3 left',
    r3Undo.success === true && kept(r3, 'China', 3, 3) && qty(r3, 'Mongolia', 'bomber') === 0,
    { unit: bomberAt(r3, 'China'), origin: r3.airUnitOrigins?.China?.bomber });
  const r3Loaded = reloadOf(r3);
  check('R3 reload keeps 3 left', kept(r3Loaded, 'China', 3, 3), bomberAt(r3Loaded, 'China'));
  check('R3 reload can spend the 3 left and no more',
    walk(r3Loaded, 'China', ['Manchuria', 'Kwangtung', 'Siam', 'Indo']) === 'true,true,true,false');
}

if (failures) {
  console.error(`\n${failures} failed`);
  process.exit(1);
}
console.log('\nunified.81 checks passed');

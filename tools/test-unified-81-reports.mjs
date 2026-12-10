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
const { GameState, GAME_PHASES, TURN_PHASES } = await import(pathToFileURL(join(root, 'src/state/gameState.js')));
const { UnitRenderer } = await import(pathToFileURL(join(root, 'src/map/unitRenderer.js')));
const { bindDiscordTurnPing } = await import(pathToFileURL(join(root, 'src/multiplayer/discordTurnPing.js')));
const {
  applyPlotRoute,
  applyPlotStep,
  createPlotSession,
  endPlotSession,
  plotCourseOffered,
  plotOverlay,
  plotPaneHtml,
  plotRouteNames,
  plotTally,
} = await import(pathToFileURL(join(root, 'src/ui/plotCourse.js')));
const {
  applyNcmReturnToBase,
  listNcmReturnToBaseMoves,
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
  check('display stamp is V2.81.57-unified.81', GAME_VERSION === stamp);
  check('schema stays 12', SCHEMA_VERSION === 12);
  check('index.html pins the stamp five times', [
    `name="tr-game-version" content="${stamp}"`,
    `window.__TR_GAME_VERSION = '${stamp}'`,
    `var LOCKED = '${stamp}'`,
    `style.css?v=${stamp}`,
    `src/main.js?v=${stamp}`,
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

if (failures) {
  console.error(`\n${failures} failed`);
  process.exit(1);
}
console.log('\nunified.81 checks passed');

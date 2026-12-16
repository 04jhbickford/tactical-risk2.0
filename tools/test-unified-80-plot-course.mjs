// V2.81.57-unified.80 — Plot Course. One adjacent combat-move step per click.
// Run: node tools/test-unified-80-plot-course.mjs

import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

globalThis.localStorage ??= { getItem() { return null; }, setItem() {}, removeItem() {} };

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const unitDefs = JSON.parse(readFileSync(join(root, 'data/units.json'), 'utf8'));
const { GAME_VERSION, SCHEMA_VERSION } = await import(pathToFileURL(join(root, 'src/version.js')));
const { stampAtLeast } = await import(pathToFileURL(join(root, 'tools/stamp-at-least.mjs')));
const { GameState, GAME_PHASES, TURN_PHASES } = await import(pathToFileURL(join(root, 'src/state/gameState.js')));
const {
  applyPlotStep,
  createPlotSession,
  endPlotSession,
  phonePlotViewportBoxes,
  plotCourseOffered,
  plotNextNames,
  plotOverlay,
  plotPaneHtml,
  plotTally,
  sweepEmptyAirOrigins,
  territoryHasEnemyAa,
  undoPlotTo,
} = await import(pathToFileURL(join(root, 'src/ui/plotCourse.js')));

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

const AIR = [
  { name: 'Evenki', isWater: false, connections: ['Russia', 'Novosibirsk', 'Far East'] },
  { name: 'Russia', isWater: false, connections: ['Evenki', 'Novosibirsk'] },
  { name: 'Novosibirsk', isWater: false, connections: ['Evenki', 'Russia', 'Far East', 'Mongolia', 'China', 'Kazakh'] },
  { name: 'Far East', isWater: false, connections: ['Evenki', 'Novosibirsk'] },
  { name: 'Mongolia', isWater: false, connections: ['Novosibirsk', 'China'] },
  { name: 'China', isWater: false, connections: ['Novosibirsk', 'Mongolia'] },
  { name: 'Kazakh', isWater: false, connections: ['Novosibirsk'] },
];

function playing(territories, owners, units) {
  const gs = new GameState({ risk: { factions: [] } }, territories, []);
  gs.players = [
    { id: 'usa', name: 'Bastion', isAI: false },
    { id: 'ger', name: 'Germany', isAI: true },
  ];
  gs.currentPlayerIndex = 0;
  gs.phase = GAME_PHASES.PLAYING;
  gs.turnPhase = TURN_PHASES.COMBAT_MOVE;
  gs.playerState = {
    usa: { ipcs: 20, capitalTerritory: 'Evenki', hasPlacedCapital: true },
    ger: { ipcs: 20, capitalTerritory: 'China', hasPlacedCapital: true },
  };
  gs.playerTechs = {
    usa: { techTokens: 0, unlockedTechs: [] },
    ger: { techTokens: 0, unlockedTechs: [] },
  };
  gs.territoryState = {};
  gs.units = {};
  for (const territory of territories) {
    gs.territoryState[territory.name] = { owner: owners[territory.name] || null };
    gs.units[territory.name] = units[territory.name] ? units[territory.name].map((unit) => ({ ...unit })) : [];
  }
  return gs;
}

console.log('=== stamp ===');
{
  const html = readFileSync(join(root, 'index.html'), 'utf8');
  const stamp = 'V2.81.57-unified.80';
  check('display stamp is V2.81.57-unified.80 or later', stampAtLeast(GAME_VERSION, stamp));
  check('schema stays 12', SCHEMA_VERSION === 12);
  check('index.html pins the current stamp five times', [
    `name="tr-game-version" content="${GAME_VERSION}"`,
    `window.__TR_GAME_VERSION = '${GAME_VERSION}'`,
    `var LOCKED = '${GAME_VERSION}'`,
    `style.css?v=${GAME_VERSION}`,
    `src/main.js?v=${GAME_VERSION}`,
  ].every((pin) => html.includes(pin)));
  const panel = readFileSync(join(root, 'src/ui/playerPanel.js'), 'utf8');
  const plotSrc = readFileSync(join(root, 'src/ui/plotCourse.js'), 'utf8');
  const renderer = readFileSync(join(root, 'src/map/territoryRenderer.js'), 'utf8');
  check('right pane offers Plot Course', panel.includes('data-action="plot-course"') && panel.includes('>Plot Course<'));
  check('right pane can end plotting', plotSrc.includes('End Plotting') && panel.includes('plotPaneHtml'));
  check('skull is drawn in code', renderer.includes('function paintPlotSkull') && renderer.includes('#e74c3c'));
  check('skull is not an emoji', !renderer.includes('💀') && !panel.includes('💀'));
}

console.log('=== who is offered the button ===');
{
  const gs = playing(AIR, {
    Evenki: 'usa', Russia: 'usa', Novosibirsk: 'usa', 'Far East': 'usa', Mongolia: 'usa', China: 'ger', Kazakh: 'usa',
  }, { Evenki: [{ type: 'bomber', quantity: 2, owner: 'usa' }, { type: 'infantry', quantity: 1, owner: 'usa' }] });
  check('combat move bombers are offered', plotCourseOffered({
    turnPhase: 'combat_move', selection: { bomber: 2 }, unitDefs, gameState: gs, fromName: 'Evenki',
  }));
  check('infantry alone is not offered', !plotCourseOffered({
    turnPhase: 'combat_move', selection: { infantry: 1 }, unitDefs, gameState: gs, fromName: 'Evenki',
  }));
  check('noncombat air is offered', plotCourseOffered({
    turnPhase: 'non_combat_move', selection: { bomber: 2 }, unitDefs, gameState: gs, fromName: 'Evenki',
  }));
  const session = createPlotSession({
    from: 'Evenki', selection: { bomber: 2, infantry: 1 }, unitDefs, gameState: gs,
  });
  check('infantry is not part of the plotted stack', session.moving.bomber === 2 && !session.moving.infantry);
  check('tally starts at 6 of 6', plotTally(gs, session, unitDefs).remaining === 6
    && plotTally(gs, session, unitDefs).total === 6);
  const saved = gs.toJSON();
  check('schema on the save stays 12', saved.version === 12);
  check('plotting is not a saved field', saved.plotCourse == null && saved.plot == null);
}

console.log('=== bomber steps, numbers, AA skull, undo ===');
{
  const owners = {
    Evenki: 'usa', Russia: 'usa', Novosibirsk: 'usa', 'Far East': 'usa', Mongolia: 'usa', China: 'ger', Kazakh: 'usa',
  };
  const gs = playing(AIR, owners, {
    Evenki: [{ type: 'bomber', quantity: 2, owner: 'usa' }],
    China: [{ type: 'aaGun', quantity: 1, owner: 'ger' }],
  });
  const session = createPlotSession({
    from: 'Evenki', selection: { bomber: 2 }, unitDefs, gameState: gs,
  });
  const first = plotNextNames(gs, session, unitDefs).sort();
  check('only the adjacent territories are next', first.join(',') === ['Far East', 'Novosibirsk', 'Russia'].sort().join(','), first);
  check('Mongolia is not a first step', !first.includes('Mongolia'));
  const refused = await applyPlotStep(gs, session, 'Mongolia', unitDefs);
  check('a click that is not a next step does nothing', refused.success === false && qty(gs, 'Evenki', 'bomber') === 2 && gs.moveHistory.length === 0);

  const step1 = await applyPlotStep(gs, session, 'Novosibirsk', unitDefs);
  check('first step moves the bombers', step1.success === true && qty(gs, 'Novosibirsk', 'bomber') === 2 && qty(gs, 'Evenki', 'bomber') === 0);
  check('first step is one history row', gs.moveHistory.length === 1 && gs.moveHistory[0].from === 'Evenki' && gs.moveHistory[0].to === 'Novosibirsk');
  check('tally is 5 of 6', plotTally(gs, session, unitDefs).remaining === 5);
  const overlay1 = plotOverlay(gs, session, unitDefs);
  check('step 1 is numbered on Novosibirsk', overlay1.numbers.Novosibirsk === 1);
  check('China is a later step and shows an AA skull', overlay1.next.includes('China') && overlay1.skulls.includes('China'));
  check('the skull does not block the move', territoryHasEnemyAa(gs, 'China', 'usa') === true);

  const step2 = await applyPlotStep(gs, session, 'China', unitDefs);
  check('second step enters the AA territory', step2.success === true && qty(gs, 'China', 'bomber') === 2);
  const overlay2 = plotOverlay(gs, session, unitDefs);
  check('numbers read 1 then 2', overlay2.numbers.Novosibirsk === 1 && overlay2.numbers.China === 2);
  check('tally is 4 of 6 after two steps', plotTally(gs, session, unitDefs).remaining === 4 && plotTally(gs, session, unitDefs).total === 6);
  check('combat entry has no further plot step', overlay2.next.length === 0, overlay2.next);
  check('the log is newest first', overlay2.stepsNewestFirst.map((step) => step.number).join(',') === '2,1');

  const html = plotPaneHtml(overlay2);
  check('pane text is escaped and says the tally', html.includes('4 of 6 movement remaining') && html.includes('End Plotting'));
  const hostile = plotPaneHtml({
    tallyText: '1 of 6 movement remaining',
    stepsNewestFirst: [{ id: 'mv9', number: 1, territory: '<img src=x>' }],
  });
  check('territory names render as text', hostile.includes('&lt;img src=x&gt;') && !hostile.includes('<img src=x>'));

  const undone = undoPlotTo(gs, session, gs.moveHistory[0].id, unitDefs);
  check('undoing the older step undoes the later step too', undone.success === true && undone.undone === 2);
  check('bombers are back at the start', qty(gs, 'Evenki', 'bomber') === 2 && qty(gs, 'China', 'bomber') === 0 && qty(gs, 'Novosibirsk', 'bomber') === 0);
  check('the chain is gone from history', gs.moveHistory.length === 0 && session.steps.length === 0);
  check('tally is 6 of 6 again', plotTally(gs, session, unitDefs).remaining === 6);
}

console.log('=== a normal air move is still one commitment ===');
{
  const owners = {
    Evenki: 'usa', Russia: 'usa', Novosibirsk: 'usa', 'Far East': 'usa', Mongolia: 'usa', China: 'usa', Kazakh: 'usa',
  };
  const gs = playing(AIR, owners, {
    Evenki: [{ type: 'bomber', quantity: 1, owner: 'usa' }],
  });
  const flown = gs.moveUnits('Evenki', 'Mongolia', [{ type: 'bomber', quantity: 1 }], unitDefs);
  check('a normal two-territory flight still succeeds', flown.success === true && qty(gs, 'Mongolia', 'bomber') === 1, flown.error);
  const again = gs.moveUnits('Mongolia', 'China', [{ type: 'bomber', quantity: 1 }], unitDefs);
  check('that flight still commits the bomber', again.success === false);
}

console.log('=== tank steps and cascade undo ===');
{
  const land = [
    { name: 'Home', isWater: false, connections: ['Gap'] },
    { name: 'Gap', isWater: false, connections: ['Home', 'Front'] },
    { name: 'Front', isWater: false, connections: ['Gap'] },
  ];
  const gs = playing(land, { Home: 'usa', Gap: 'ger', Front: 'ger' }, {
    Home: [{ type: 'armour', quantity: 1, owner: 'usa' }],
    Front: [{ type: 'infantry', quantity: 1, owner: 'ger' }],
  });
  gs.playerState.usa.capitalTerritory = 'Home';
  gs.playerState.ger.capitalTerritory = 'Front';
  const session = createPlotSession({
    from: 'Home', selection: { armour: 1 }, unitDefs, gameState: gs,
  });
  check('tank tally is 2 of 2', plotTally(gs, session, unitDefs).remaining === 2 && plotTally(gs, session, unitDefs).total === 2);
  const intoGap = await applyPlotStep(gs, session, 'Gap', unitDefs);
  check('tank takes the empty enemy territory', intoGap.success === true && gs.getOwner('Gap') === 'usa' && qty(gs, 'Gap', 'armour') === 1);
  check('one movement is spent', plotTally(gs, session, unitDefs).remaining === 1);
  const intoFront = await applyPlotStep(gs, session, 'Front', unitDefs);
  check('second step reaches the defended territory', intoFront.success === true && qty(gs, 'Front', 'armour') === 1, intoFront.error);
  check('no movement remains', plotTally(gs, session, unitDefs).remaining === 0);
  const firstId = session.steps[0].id;
  const undone = undoPlotTo(gs, session, firstId, unitDefs);
  check('clicking the first step undoes both', undone.success === true && qty(gs, 'Home', 'armour') === 1 && gs.getOwner('Gap') === 'ger');
  endPlotSession(gs, session, unitDefs);
  check('ending clears the session', session.active === false);
}

console.log('=== long range aircraft uses the longer total ===');
{
  const gs = playing(AIR, {
    Evenki: 'usa', Russia: 'usa', Novosibirsk: 'usa', 'Far East': 'usa', Mongolia: 'usa', China: 'usa', Kazakh: 'usa',
  }, { Evenki: [{ type: 'bomber', quantity: 1, owner: 'usa' }] });
  gs.playerTechs.usa.unlockedTechs.push('longRangeAircraft');
  const session = createPlotSession({
    from: 'Evenki', selection: { bomber: 1 }, unitDefs, gameState: gs,
  });
  check('long range tally is 8 of 8', plotTally(gs, session, unitDefs).remaining === 8 && plotTally(gs, session, unitDefs).total === 8);
}

function emptyOriginNames(gs) {
  return Object.entries(gs.airUnitOrigins || {})
    .filter(([, row]) => !row || typeof row !== 'object' || !Object.keys(row).length)
    .map(([name]) => name);
}

console.log('=== one-step guard and plotCourseStep selection ===');
{
  const gs = playing(AIR, {
    Evenki: 'usa', Russia: 'usa', Novosibirsk: 'usa', 'Far East': 'usa', Mongolia: 'usa', China: 'usa', Kazakh: 'usa',
  }, {
    Evenki: [
      { type: 'bomber', quantity: 1, owner: 'usa', moved: true, movementUsed: 1 },
      { type: 'bomber', quantity: 1, owner: 'usa' },
    ],
  });
  const refused = gs.moveUnits('Evenki', 'Mongolia', [{ type: 'bomber', quantity: 1 }], unitDefs, {
    plotCourseStep: true,
    airSpent: { bomber: 0 },
  });
  check('plotCourseStep refuses a hop that is not adjacent', refused.success === false, refused.error);
  check('the fresh bomber is still at Evenki', qty(gs, 'Evenki', 'bomber') === 2);
  const stepped = gs.moveUnits('Evenki', 'Russia', [{ type: 'bomber', quantity: 1 }], unitDefs, {
    plotCourseStep: true,
    airSpent: { bomber: 0 },
  });
  check('plotCourseStep takes the unspent stack', stepped.success === true, stepped.error);
  const spentLeft = (gs.units.Evenki || []).some((unit) => unit.type === 'bomber' && unit.moved && (unit.movementUsed || 0) === 1);
  check('the already-spent bomber was not the one that stepped', spentLeft);
}

console.log('=== mixed tally, AA skull rules, empty origins ===');
{
  const gs = playing(AIR, {
    Evenki: 'usa', Russia: 'usa', Novosibirsk: 'usa', 'Far East': 'usa', Mongolia: 'ger', China: 'ger', Kazakh: 'usa',
  }, {
    Evenki: [
      { type: 'bomber', quantity: 1, owner: 'usa' },
      { type: 'armour', quantity: 2, owner: 'usa' },
      { type: 'infantry', quantity: 1, owner: 'usa' },
      { type: 'aaGun', quantity: 1, owner: 'usa' },
    ],
    Russia: [{ type: 'aaGun', quantity: 1, owner: 'ger' }],
    Mongolia: [{ type: 'aaGun', quantity: 1, owner: 'ger' }],
  });
  gs.players[1].alliance = 'Allies';
  const ally = playing(AIR, {
    Evenki: 'usa', Russia: 'usa', Novosibirsk: 'usa', 'Far East': 'usa', Mongolia: 'usa', China: 'usa', Kazakh: 'usa',
  }, { Russia: [{ type: 'aaGun', quantity: 1, owner: 'ger' }] });
  ally.alliancesEnabled = true;
  ally.players[0].alliance = 'Allies';
  ally.players[1].alliance = 'Allies';
  const session = createPlotSession({
    from: 'Evenki',
    selection: { bomber: 1, armour: 2, infantry: 1 },
    unitDefs,
    gameState: gs,
  });
  const tally = plotTally(gs, session, unitDefs);
  check('mixed tally uses the smallest remaining movement', tally.remaining === 2 && tally.total === 2, tally);
  check('own AA is not a skull', territoryHasEnemyAa(gs, 'Evenki', 'usa') === false);
  check('allied AA is not a skull', territoryHasEnemyAa(ally, 'Russia', 'usa') === false);
  const overlay = plotOverlay(gs, session, unitDefs);
  check('enemy AA on the next territory is a skull', overlay.skulls.includes('Russia'));
  check('enemy AA that is not a next step is not a skull', !overlay.skulls.includes('Mongolia'), overlay.skulls);
  session.active = false;
  const quiet = plotOverlay(gs, session, unitDefs);
  check('skulls are not listed once plotting is off', quiet.skulls.length === 0 && quiet.next.length === 0);
  const mainSrc = readFileSync(join(root, 'src/main.js'), 'utf8');
  const skullCalls = mainSrc.split('renderPlotMarkers').length - 1;
  check('the skull is drawn only from the plotting branch', skullCalls === 1);

  session.active = true;
  const first = await applyPlotStep(gs, session, 'Novosibirsk', unitDefs);
  check('first plotted step leaves the pane data', first.success === true);
  const second = await applyPlotStep(gs, session, 'Mongolia', unitDefs);
  check('second step reaches Mongolia', second.success === true, second.error);
  endPlotSession(gs, session, unitDefs);
  check('ending plotting drops empty air-origin entries', emptyOriginNames(gs).length === 0, emptyOriginNames(gs));
  const booked = Object.keys(gs.airUnitOrigins || {});
  check('the bombers still have an origin where they finished', booked.includes('Mongolia'), booked);
}

console.log('=== pane stays up, handlers, phone viewport ===');
{
  function makeEl() {
    const classSet = new Set();
    const el = {
      id: '', className: '', innerHTML: '', style: {}, children: [], dataset: {},
      classList: {
        add(...names) { names.forEach((name) => classSet.add(name)); el.className = [...classSet].join(' '); },
        remove(...names) { names.forEach((name) => classSet.delete(name)); el.className = [...classSet].join(' '); },
        toggle(name, on) {
          if (on === undefined) on = !classSet.has(name);
          if (on) classSet.add(name); else classSet.delete(name);
          el.className = [...classSet].join(' ');
          return on;
        },
        contains(name) { return classSet.has(name); },
      },
      appendChild(child) { this.children.push(child); return child; },
      querySelector() { return null; },
      querySelectorAll() { return []; },
      addEventListener() {},
      setAttribute() {},
      getAttribute() { return null; },
      getBoundingClientRect() { return { width: 0, height: 0, top: 0, left: 0 }; },
    };
    return el;
  }
  const rootEl = makeEl();
  rootEl.style = {
    removeProperty() {},
    setProperty() {},
    getPropertyValue() { return ''; },
  };
  globalThis.document = {
    documentElement: rootEl,
    body: makeEl(),
    createElement() { return makeEl(); },
    getElementById(id) { return id === 'sidebar' ? sidebar : null; },
    querySelector() { return null; },
    querySelectorAll() { return []; },
  };
  globalThis.getComputedStyle = () => ({ display: 'block', visibility: 'visible' });
  globalThis.window = globalThis;
  globalThis.requestAnimationFrame = (fn) => { fn(); return 1; };
  globalThis.cancelAnimationFrame = () => {};
  const sidebar = makeEl();
  sidebar.id = 'sidebar';
  const { PlayerPanel } = await import(pathToFileURL(join(root, 'src/ui/playerPanel.js')));
  const { TURN_PHASES } = await import(pathToFileURL(join(root, 'src/state/gameState.js')));

  function mount(gs, territoryName) {
    const panel = new PlayerPanel();
    panel.setGameState(gs);
    panel.setUnitDefs(unitDefs);
    panel.setTerritories(gs.territories);
    panel.selectedTerritory = gs.territoryByName[territoryName];
    panel.onAction = () => {};
    return panel;
  }

  const air = playing(AIR, {
    Evenki: 'usa', Russia: 'usa', Novosibirsk: 'usa', 'Far East': 'usa', Mongolia: 'usa', China: 'ger', Kazakh: 'usa',
  }, {
    Evenki: [{ type: 'bomber', quantity: 1, owner: 'usa' }, { type: 'infantry', quantity: 1, owner: 'usa' }],
    China: [{ type: 'aaGun', quantity: 1, owner: 'ger' }],
  });
  const bombers = mount(air, 'Evenki');
  bombers.moveSelectedUnits = { bomber: 1, infantry: 1 };
  bombers.startPlotCourse();
  const russia = air.territoryByName.Russia;
  const stepped = await bombers.plotCourseClick(russia);
  check('the pane click performs the first bomber step', stepped.moved === true && qty(air, 'Russia', 'bomber') === 1);
  bombers.flushRender();
  const afterBomber = bombers.contentEl.innerHTML;
  check('End Plotting stays after the bomber\'s first step', afterBomber.includes('End Plotting'));
  check('the tally stays after the bomber\'s first step', afterBomber.includes('5 of 6 movement remaining'));
  check('the plot log stays after the bomber\'s first step', afterBomber.includes('data-action="undo-plot"') && afterBomber.includes('Russia'));

  const land = [
    { name: 'Home', isWater: false, connections: ['Gap'] },
    { name: 'Gap', isWater: false, connections: ['Home', 'Front'] },
    { name: 'Front', isWater: false, connections: ['Gap'] },
  ];
  const tanks = playing(land, { Home: 'usa', Gap: 'usa', Front: 'usa' }, {
    Home: [{ type: 'armour', quantity: 1, owner: 'usa' }, { type: 'infantry', quantity: 1, owner: 'usa' }],
  });
  tanks.playerState.usa.capitalTerritory = 'Home';
  const tankPanel = mount(tanks, 'Home');
  tankPanel.moveSelectedUnits = { armour: 1, infantry: 1 };
  tankPanel.startPlotCourse();
  await tankPanel.plotCourseClick(tanks.territoryByName.Gap);
  await tankPanel.plotCourseClick(tanks.territoryByName.Front);
  tankPanel.flushRender();
  const afterTank = tankPanel.contentEl.innerHTML;
  check('End Plotting stays when the tank has no movement left', afterTank.includes('End Plotting') && plotTally(tanks, tankPanel._plot, unitDefs).remaining === 0);
  check('the tally shows 0 of 2 on the tank\'s last step', afterTank.includes('0 of 2 movement remaining'));
  check('the plot log lists both tank steps', afterTank.includes('Gap') && afterTank.includes('Front') && afterTank.includes('data-action="undo-plot"'));

  const undoId = tankPanel._plot.steps[0].id;
  tankPanel._dispatchAction({ dataset: { action: 'undo-plot', moveId: undoId } });
  check('undo-plot undoes the chain', tankPanel._plot.steps.length === 0 && qty(tanks, 'Home', 'armour') === 1 && qty(tanks, 'Front', 'armour') === 0);

  await tankPanel.plotCourseClick(tanks.territoryByName.Gap);
  tankPanel._dispatchAction({ dataset: { action: 'end-plot' } });
  check('End Plotting exits plotting mode', tankPanel.isPlotting() === false);
  check('End Plotting keeps the units that moved and drops the infantry', tankPanel.moveSelectedUnits.armour === 1 && !tankPanel.moveSelectedUnits.infantry, tankPanel.moveSelectedUnits);
  check('the infantry is still at home', qty(tanks, 'Home', 'infantry') === 1 && qty(tanks, 'Gap', 'armour') === 1);

  const phasePanel = mount(air, 'Russia');
  phasePanel.moveSelectedUnits = { bomber: 1 };
  phasePanel.startPlotCourse();
  air.turnPhase = TURN_PHASES.PURCHASE;
  phasePanel.flushRender();
  check('plotting ends when the phase changes', phasePanel.isPlotting() === false);
  air.turnPhase = TURN_PHASES.COMBAT_MOVE;

  const selectPanel = mount(air, 'Russia');
  selectPanel.moveSelectedUnits = { bomber: 1 };
  selectPanel.startPlotCourse();
  selectPanel.moveSelectedUnits = { bomber: 2 };
  selectPanel.flushRender();
  check('plotting ends when the selection changes', selectPanel.isPlotting() === false);

  air.turnPhase = TURN_PHASES.NON_COMBAT_MOVE;
  const ncm = mount(air, 'Russia');
  ncm.moveSelectedUnits = { bomber: 1 };
  ncm.flushRender();
  check('Plot Course is offered for air in Non-Combat Movement', ncm.contentEl.innerHTML.includes('data-action="plot-course"'));
  air.turnPhase = TURN_PHASES.COMBAT_MOVE;

  rootEl.classList.add('mobile-shell');
  const phoneGame = playing(AIR, {
    Evenki: 'usa', Russia: 'usa', Novosibirsk: 'usa', 'Far East': 'usa', Mongolia: 'usa', China: 'usa', Kazakh: 'usa',
  }, { Evenki: [{ type: 'bomber', quantity: 1, owner: 'usa' }] });
  const phone = mount(phoneGame, 'Evenki');
  phone.moveSelectedUnits = { bomber: 1 };
  phone.flushRender();
  const phoneHtml = phone.contentEl.innerHTML;
  const peekAt = phoneHtml.indexOf('pp-bottom-actions');
  const peek = peekAt >= 0 ? phoneHtml.slice(peekAt) : '';
  check('Plot Course is in the phone peek', peek.includes('data-action="plot-course"'));
  phone.startPlotCourse();
  await phone.plotCourseClick(phoneGame.territoryByName.Russia);
  phone.flushRender();
  const plottingPeek = phone.contentEl.innerHTML.slice(phone.contentEl.innerHTML.indexOf('pp-bottom-actions'));
  check('the phone peek keeps the tally after a step', plottingPeek.includes('5 of 6 movement remaining'));
  check('the phone peek keeps End Plotting after a step', plottingPeek.includes('End Plotting'));
  check('the phone peek keeps the plot log after a step', plottingPeek.includes('data-action="undo-plot"'));
  check('rendered phone sheet holds the tally', /class="pp-plot-tally"/.test(plottingPeek));
  check('rendered phone sheet holds End Plotting', /<button[^>]*data-action="end-plot"/.test(plottingPeek));
  check('rendered phone sheet holds an undo step', /<button[^>]*data-action="undo-plot"/.test(plottingPeek));

  const mixedOwners = {
    Evenki: 'usa', Russia: 'usa', Novosibirsk: 'usa', 'Far East': 'usa', Mongolia: 'usa', China: 'usa', Kazakh: 'usa',
  };
  const mixedGame = playing(AIR, mixedOwners, {
    Evenki: [
      { type: 'bomber', quantity: 1, owner: 'usa' },
      { type: 'armour', quantity: 1, owner: 'usa' },
    ],
  });
  const mixedPhone = mount(mixedGame, 'Evenki');
  mixedPhone._phoneDeployLandName = 'Evenki';
  mixedPhone.moveSelectedUnits = { bomber: 1, armour: 1 };
  mixedPhone.startPlotCourse();
  await mixedPhone.plotCourseClick(mixedGame.territoryByName.Novosibirsk);
  mixedPhone._dispatchAction({ dataset: { action: 'end-plot' } });
  mixedPhone.flushRender();
  const mixedSheet = mixedPhone.contentEl.innerHTML.slice(mixedPhone.contentEl.innerHTML.indexOf('pp-bottom-actions'));
  check('phone End Plotting drops units that are no longer on that land', !mixedPhone.moveSelectedUnits.bomber && !mixedPhone.moveSelectedUnits.armour, mixedPhone.moveSelectedUnits);
  check('phone sheet does not keep the departed mix', !mixedSheet.includes('1 bomber') && !mixedSheet.includes('1 tank'));
  check('phone sheet does not offer Plot Course after the units left', !mixedSheet.includes('data-action="plot-course"'));
  check('phone sheet does not open an empty movement session', !mixedSheet.includes('movement remaining'));
  mixedPhone.moveSelectedUnits = { bomber: 1, armour: 1 };
  check('Plot Course is not offered for units that are not on the land', plotCourseOffered({
    turnPhase: 'combat_move',
    selection: { bomber: 1, armour: 1 },
    unitDefs,
    gameState: mixedGame,
    fromName: 'Evenki',
  }) === false);
  mixedPhone.startPlotCourse();
  check('tapping Plot Course does not open an empty session', mixedPhone.isPlotting() === false);

  const css = readFileSync(join(root, 'style.css'), 'utf8');
  const plotCss = css.slice(css.indexOf('.pp-plot-actions {'));
  check('plot controls are at least 44px', /\.pp-plot-actions \.pp-action-btn,\s*\.pp-plot-step \{\s*min-height: 44px/.test(plotCss));
  check('plot CSS does not set touch-action none', !plotCss.slice(0, 1800).includes('touch-action: none') && !plotCss.slice(0, 1800).includes('touch-action:none'));
  for (const mode of ['offer', 'plotting']) {
    const boxes = phonePlotViewportBoxes({
      viewportWidth: 390,
      viewportHeight: 844,
      mode,
      steps: mode === 'plotting' ? 2 : 0,
    });
    const inside = boxes.every((box) => box.top >= 0 && box.top + box.height <= 844 && box.left >= 0 && box.left + box.width <= 390);
    const targets = boxes.filter((box) => box.name !== 'tally' && box.name !== 'end-phase');
    check(`phone ${mode} controls sit inside 390x844`, inside && targets.every((box) => box.height >= 44), boxes);
  }
  rootEl.classList.remove('mobile-shell');
}

console.log('=== cascade undo is what a reload restores ===');
{
  const store = new Map();
  globalThis.localStorage = {
    getItem(key) { return store.has(key) ? store.get(key) : null; },
    setItem(key, value) { store.set(key, String(value)); },
    removeItem(key) { store.delete(key); },
  };
  const owners = {
    Evenki: 'usa', Russia: 'usa', Novosibirsk: 'usa', 'Far East': 'usa', Mongolia: 'usa', China: 'ger', Kazakh: 'usa',
  };
  const gs = playing(AIR, owners, {
    Evenki: [{ type: 'bomber', quantity: 2, owner: 'usa' }],
    China: [{ type: 'aaGun', quantity: 1, owner: 'ger' }],
  });
  const session = createPlotSession({
    from: 'Evenki', selection: { bomber: 2 }, unitDefs, gameState: gs,
  });
  for (const name of ['Novosibirsk', 'Mongolia', 'Novosibirsk', 'Mongolia']) {
    const step = await applyPlotStep(gs, session, name, unitDefs);
    check(`cascade setup reaches ${name}`, step.success === true, step.error);
  }
  const undone = undoPlotTo(gs, session, session.steps[2].id, unitDefs);
  check('undoing step 3 also undoes step 4', undone.success === true && undone.undone === 2 && session.steps.length === 2, undone);
  endPlotSession(gs, session, unitDefs);
  const saved = JSON.parse(localStorage.getItem('tacticalRisk_autoSave') || '{}');
  const savedBombers = (saved.units?.Mongolia || []).filter((unit) => unit.type === 'bomber');
  check('the save still has both bombers in Mongolia', savedBombers.reduce((sum, unit) => sum + (Number(unit.quantity) || 0), 0) === 2, savedBombers);
  check('the save keeps the moved flag', savedBombers.length > 0 && savedBombers.every((unit) => unit.moved === true), savedBombers);
  check('the save keeps the air origin', saved.airUnitOrigins?.Mongolia?.bomber?.origin === 'Evenki'
    && saved.airUnitOrigins.Mongolia.bomber.distance === 2, saved.airUnitOrigins);
  const loaded = new GameState({ risk: { factions: [] } }, AIR, []);
  loaded.loadFromJSON(saved);
  const reloaded = (loaded.units.Mongolia || []).filter((unit) => unit.type === 'bomber');
  // Two steps remain, so four movement is left. A reload must not wipe
  // that remainder, and it must not hand back a fresh allowance of six.
  check('reloaded bombers keep the steps that remain',
    reloaded.length > 0 && reloaded.every((unit) => unit.moved === true && (unit.movementUsed || 0) === 2),
    reloaded);
  const walk = ['Novosibirsk', 'Evenki', 'Russia', 'Novosibirsk'];
  let from = 'Mongolia';
  let within = true;
  for (const to of walk) {
    const hop = loaded.moveUnits(from, to, [{ type: 'bomber', quantity: 2 }], unitDefs);
    if (!hop.success) within = false;
    from = to;
  }
  const past = loaded.moveUnits(from, 'Evenki', [{ type: 'bomber', quantity: 2 }], unitDefs);
  check('a reload can spend the movement left and no more',
    within && past.success === false && qty(loaded, from, 'bomber') === 2, past.error);
}

console.log('=== mixed air and land use the smallest remaining movement ===');
{
  const land = [
    { name: 'Home', isWater: false, connections: ['Gap'] },
    { name: 'Gap', isWater: false, connections: ['Home', 'Front'] },
    { name: 'Front', isWater: false, connections: ['Gap', 'Beyond'] },
    { name: 'Beyond', isWater: false, connections: ['Front'] },
  ];
  const gs = playing(land, { Home: 'usa', Gap: 'usa', Front: 'usa', Beyond: 'usa' }, {
    Home: [
      { type: 'bomber', quantity: 1, owner: 'usa' },
      { type: 'armour', quantity: 1, owner: 'usa' },
    ],
  });
  gs.playerState.usa.capitalTerritory = 'Home';
  const session = createPlotSession({
    from: 'Home', selection: { bomber: 1, armour: 1 }, unitDefs, gameState: gs,
  });
  const first = await applyPlotStep(gs, session, 'Gap', unitDefs);
  check('the mixed stack takes one step', first.success === true, first.error);
  const mid = plotTally(gs, session, unitDefs);
  check('the tally is the tank remaining, not the bomber', mid.remaining === 1 && mid.total === 2, mid);
  const second = await applyPlotStep(gs, session, 'Front', unitDefs);
  check('the mixed stack takes the tank last step', second.success === true, second.error);
  const spent = plotTally(gs, session, unitDefs);
  check('the tally is 0 once the tank is spent', spent.remaining === 0 && spent.total === 2, spent);
  const plotted = await applyPlotStep(gs, session, 'Beyond', unitDefs);
  const normal = await gs.moveUnits('Front', 'Beyond', [
    { type: 'bomber', quantity: 1 },
    { type: 'armour', quantity: 1 },
  ], unitDefs);
  check('plotting refuses a step a normal mixed move refuses', plotted.success === false && normal.success === false, {
    plotted: plotted.error,
    normal: normal.error,
  });
  check('that refusal leaves both units on the last legal land', qty(gs, 'Front', 'bomber') === 1 && qty(gs, 'Front', 'armour') === 1 && qty(gs, 'Beyond', 'bomber') === 0);
}

if (failures) {
  console.error(`\n${failures} failed`);
  process.exit(1);
}
console.log('\nall checks passed');

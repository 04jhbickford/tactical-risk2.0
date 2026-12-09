// V2.81.57-unified.80 — Plot Course. One adjacent combat-move step per click.
// Run: node tools/test-unified-80-plot-course.mjs

import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

globalThis.localStorage ??= { getItem() { return null; }, setItem() {}, removeItem() {} };

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const unitDefs = JSON.parse(readFileSync(join(root, 'data/units.json'), 'utf8'));
const { GAME_VERSION, SCHEMA_VERSION } = await import(pathToFileURL(join(root, 'src/version.js')));
const { GameState, GAME_PHASES, TURN_PHASES } = await import(pathToFileURL(join(root, 'src/state/gameState.js')));
const {
  applyPlotStep,
  createPlotSession,
  endPlotSession,
  plotCourseOffered,
  plotNextNames,
  plotOverlay,
  plotPaneHtml,
  plotTally,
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
  check('display stamp is V2.81.57-unified.80', GAME_VERSION === stamp);
  check('schema stays 12', SCHEMA_VERSION === 12);
  const pins = [
    `name="tr-game-version" content="${stamp}"`,
    `window.__TR_GAME_VERSION = '${stamp}'`,
    `var LOCKED = '${stamp}'`,
    `style.css?v=${stamp}`,
    `src/main.js?v=${stamp}`,
  ];
  check('index.html pins the stamp five times', pins.every((pin) => html.includes(pin)));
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
  check('noncombat is not offered', !plotCourseOffered({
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

if (failures) {
  console.error(`\n${failures} failed`);
  process.exit(1);
}
console.log('\nall checks passed');

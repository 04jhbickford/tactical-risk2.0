// V2.81.57-unified.119 — attacker sneak shot, air vs subs with a destroyer,
// Submarine Combat Core Rules, and the Conduct Combat log shape.
// Run: node tools/test-unified-115-sub-combat-rules-log.mjs

import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const STAMP = 'V2.81.57-unified.119';

if (typeof globalThis.localStorage === 'undefined') {
  const mem = new Map();
  globalThis.localStorage = {
    getItem(key) { return mem.has(key) ? mem.get(key) : null; },
    setItem(key, value) { mem.set(key, String(value)); },
    removeItem(key) { mem.delete(key); },
  };
}

function makeEl() {
  const classSet = new Set();
  return {
    id: '',
    className: '',
    innerHTML: '',
    textContent: '',
    style: {},
    children: [],
    classList: {
      add(...names) { names.forEach((n) => classSet.add(n)); },
      remove(...names) { names.forEach((n) => classSet.delete(n)); },
      contains(name) { return classSet.has(name); },
      toggle() { return false; },
    },
    appendChild(child) { this.children.push(child); return child; },
    querySelector() { return null; },
    querySelectorAll() { return []; },
    addEventListener() {},
    setAttribute() {},
    getAttribute() { return null; },
    contains() { return false; },
  };
}
if (typeof globalThis.document === 'undefined') {
  globalThis.document = {
    documentElement: makeEl(),
    body: makeEl(),
    createElement() { return makeEl(); },
    getElementById() { return null; },
    querySelector() { return null; },
    querySelectorAll() { return []; },
    addEventListener() {},
  };
}
globalThis.window ??= globalThis;
globalThis.requestAnimationFrame ??= (cb) => setTimeout(cb, 0);

const { GAME_VERSION, SCHEMA_VERSION } = await import(pathToFileURL(join(root, 'src/version.js')).href);
const { GameState, GAME_PHASES, TURN_PHASES } = await import(pathToFileURL(join(root, 'src/state/gameState.js')).href);
const { CombatUI } = await import(pathToFileURL(join(root, 'src/ui/combatUI.js')).href);
const { sharedMoveDestinations } = await import(pathToFileURL(join(root, 'src/state/combatMoveEligibility.js')).href);
const {
  ActionLog,
  formatCombatBattleLine,
  formatCombatOutcomeLine,
  logOriginTerritory,
  lossSectionsForLog,
} = await import(pathToFileURL(join(root, 'src/ui/actionLog.js')).href);
const { healConductCombatState } = await import(pathToFileURL(join(root, 'src/state/combatPhaseGate.js')).href);
const unitDefs = JSON.parse(readFileSync(join(root, 'data/units.json'), 'utf8'));
const territories = JSON.parse(readFileSync(join(root, 'data/territories.json'), 'utf8'));
const continents = JSON.parse(readFileSync(join(root, 'data/continents.json'), 'utf8'));

let failures = 0;
const check = (label, cond, extra) => {
  if (!cond) {
    failures += 1;
    console.error('FAIL:', label, extra === undefined ? '' : extra);
  } else console.log('ok  :', label);
};

function quiet(gs) {
  gs.autoSave = () => {};
  gs._emitLedger = () => {};
  gs._notify = () => {};
}

function seaBoard() {
  const gs = new GameState({ risk: { factions: [] } }, [
    { name: 'Caspian Sea Zone', isWater: true, connections: [] },
  ], []);
  gs.players = [
    { id: 'Germans', name: 'Germany', isAI: false, color: '#888' },
    { id: 'Russians', name: 'Russia', isAI: false, color: '#822' },
  ];
  gs.currentPlayerIndex = 0;
  gs.phase = GAME_PHASES.PLAYING;
  gs.turnPhase = TURN_PHASES.COMBAT;
  gs.playerState = { Germans: { ipcs: 0 }, Russians: { ipcs: 0 } };
  gs.units = { 'Caspian Sea Zone': [] };
  gs.combatQueue = ['Caspian Sea Zone'];
  quiet(gs);
  return gs;
}

function openCombat(attackers, defenders) {
  const gs = seaBoard();
  gs.units['Caspian Sea Zone'] = [...attackers, ...defenders].map((u) => ({ ...u }));
  const ui = new CombatUI();
  ui.setGameState(gs);
  ui.setUnitDefs(unitDefs);
  ui.actionLog = { log() {}, entries: [] };
  ui.showNextCombat();
  return { gs, ui };
}

function classicBoard() {
  const gs = new GameState({ risk: { factions: [] } }, territories, continents);
  gs.players = [
    { id: 'Americans', name: 'US', isAI: false, color: '#88f' },
    { id: 'Germans', name: 'Germany', isAI: false, color: '#888' },
  ];
  gs.currentPlayerIndex = 0;
  gs.phase = GAME_PHASES.PLAYING;
  gs.turnPhase = TURN_PHASES.COMBAT_MOVE;
  gs.playerTechs = {
    Americans: { techTokens: 0, unlockedTechs: [] },
    Germans: { techTokens: 0, unlockedTechs: [] },
  };
  gs.territoryState = {};
  gs.units = {};
  for (const t of territories) {
    gs.territoryState[t.name] = { owner: t.isWater ? null : 'Americans', isCapital: false };
    gs.units[t.name] = [];
  }
  quiet(gs);
  return gs;
}

console.log('=== stamp ===');
{
  const html = readFileSync(join(root, 'index.html'), 'utf8');
  check('display stamp is V2.81.57-unified.119', GAME_VERSION === STAMP);
  check('schema stays 13', SCHEMA_VERSION === 13);
  check('index.html pins .116', [
    `name="tr-game-version" content="${STAMP}"`,
    `window.__TR_GAME_VERSION = '${STAMP}'`,
    `var LOCKED = '${STAMP}'`,
    `style.css?v=${STAMP}`,
    `src/main.js?v=${STAMP}`,
  ].every((pin) => html.includes(pin)));
}

console.log('=== A. sneak shot ===');
{
  const { ui } = openCombat(
    [{ type: 'submarine', quantity: 1, owner: 'Germans' }],
    [{ type: 'cruiser', quantity: 1, owner: 'Russians' }],
  );
  const html = ui.el.innerHTML;
  check('sneak shot is listed, not a button',
    ui.combatState.phase === 'submarineFirstStrike'
    && html.includes('Sneak Shot Available')
    && !html.includes('Fire First Strike')
    && !/data-action="sneak-shot"/.test(html)
    && html.includes('Continue'),
    html.slice(0, 400));
  check('submerge stays available with no defending destroyer',
    html.includes('Submerge') && ui.combatState.attackerSubsCanSubmerge === true);
  ui._rollD6 = () => 1;
  ui._rollSubmarineFirstStrike();
  check('sneak shot auto-resolves for attacking subs with no defending destroyer',
    ui.combatState.submarineFirstStrikeFired === true
    && (ui.combatState.subFirstStrikeRolls || []).some((row) => row.side === 'attacker' && row.hit)
    && (ui.combatState.defenders || []).every((unit) => unit.type !== 'cruiser' || (unit.quantity || 0) === 0),
    { rolls: ui.combatState.subFirstStrikeRolls, defenders: ui.combatState.defenders, phase: ui.combatState.phase });
}

{
  const { ui } = openCombat(
    [{ type: 'cruiser', quantity: 1, owner: 'Germans' }],
    [{ type: 'submarine', quantity: 1, owner: 'Russians' }],
  );
  check('defending subs sneak-shot when the attacker has no destroyer',
    ui.combatState.defenderSubsHaveFirstStrike === true
    && ui.el.innerHTML.includes('Sneak Shot Available'));
  let rolls = 0;
  ui._rollD6 = () => { rolls += 1; return 1; };
  ui._rollSubmarineFirstStrike();
  check('defending subs fire a sneak-shot die', rolls === 1, rolls);
}

{
  const { ui } = openCombat(
    [{ type: 'submarine', quantity: 1, owner: 'Germans' }],
    [{ type: 'destroyer', quantity: 1, owner: 'Russians' }],
  );
  check('enemy destroyer cancels submerge and sneak shot',
    ui.combatState.phase !== 'submarineFirstStrike'
    && ui.combatState.attackerSubsHaveFirstStrike !== true
    && ui.combatState.attackerSubsCanSubmerge !== true
    && !ui.el.innerHTML.includes('Sneak Shot Available')
    && !ui.el.innerHTML.includes('Submerge'),
    { phase: ui.combatState.phase, html: ui.el.innerHTML.slice(0, 300) });
}

{
  const gs = seaBoard();
  gs.units['Caspian Sea Zone'] = [
    { type: 'submarine', quantity: 1, owner: 'Germans' },
    { type: 'fighter', quantity: 1, owner: 'Russians' },
    { type: 'cruiser', quantity: 1, owner: 'Russians' },
  ];
  gs._rollDie = (ctx) => (ctx?.context === 'sub' ? 1 : 6);
  gs.resolveCombat('Caspian Sea Zone', unitDefs);
  const fighter = (gs.units['Caspian Sea Zone'] || []).find((u) => u.type === 'fighter' && u.owner === 'Russians');
  const cruiser = (gs.units['Caspian Sea Zone'] || []).find((u) => u.type === 'cruiser' && u.owner === 'Russians');
  check('sub hits cannot go on air',
    (fighter?.quantity || 0) === 1 && !(cruiser && (cruiser.quantity || 0) > 0),
    { fighter, cruiser, units: gs.units['Caspian Sea Zone'] });
}

{
  const gs = seaBoard();
  gs.units['Caspian Sea Zone'] = [
    { type: 'cruiser', quantity: 1, owner: 'Germans' },
    { type: 'submarine', quantity: 1, owner: 'Russians' },
  ];
  const seen = [];
  gs._rollDie = (ctx) => {
    seen.push(ctx);
    return 6;
  };
  gs.resolveCombat('Caspian Sea Zone', unitDefs);
  check('AI defending subs sneak-shot when the attacker has no destroyer',
    seen.some((ctx) => ctx?.side === 'defender' && ctx?.context === 'sub')
    && seen.every((ctx) => !(ctx?.side === 'defender' && ctx?.unit === 'submarine' && ctx?.context === 'combat')),
    seen);
}

console.log('=== B. air vs sub ===');
{
  const gs = classicBoard();
  gs.units['Carribean Sea Zone'] = [{ type: 'fighter', quantity: 2, owner: 'Americans' }];
  gs.units['West Africa Sea Zone'] = [
    { type: 'submarine', quantity: 1, owner: 'Germans' },
    { id: 'dd1', type: 'destroyer', quantity: 1, owner: 'Americans' },
  ];
  const dests = sharedMoveDestinations(gs, 'Carribean Sea Zone', { fighter: 2 }, unitDefs).map((row) => row.name);
  check('fighters can fly to a sub zone where the attacker already has a destroyer',
    dests.includes('West Africa Sea Zone'), dests);
  const moved = gs.moveUnits('Carribean Sea Zone', 'West Africa Sea Zone', [{ type: 'fighter', quantity: 2 }], unitDefs);
  check('that combat move lands the fighters in West Africa', moved.success === true, moved);
  gs.turnPhase = TURN_PHASES.COMBAT;
  gs._detectCombats(unitDefs);
  const ui = new CombatUI();
  ui.setGameState(gs);
  ui.setUnitDefs(unitDefs);
  ui.showNextCombat();
  ui._rollD6 = () => 1;
  const rolled = ui._rollDice();
  ui.combatState.pendingDefenderCasualties = rolled.attackHits;
  ui.combatState.pendingAttackerCasualties = rolled.defenseHits;
  ui.combatState.phase = 'selectCasualties';
  ui._autoSelectCasualties();
  check('fighters can assign hits to the sub when the attacker has a destroyer there',
    ui.combatState.attackerHasDestroyer === true
    && (ui.combatState.selectedDefenderCasualties.submarine || 0) >= 1,
    { rolled, selected: ui.combatState.selectedDefenderCasualties, attackers: ui.combatState.attackers });
}

{
  const gs = classicBoard();
  gs.units['Carribean Sea Zone'] = [
    { type: 'fighter', quantity: 2, owner: 'Americans' },
    { id: 'dd2', type: 'destroyer', quantity: 1, owner: 'Americans' },
  ];
  gs.units['West Africa Sea Zone'] = [{ type: 'submarine', quantity: 1, owner: 'Germans' }];
  const movedAir = gs.moveUnits('Carribean Sea Zone', 'West Africa Sea Zone', [{ type: 'fighter', quantity: 2 }], unitDefs);
  const movedDd = gs.moveUnits('Carribean Sea Zone', 'West Africa Sea Zone', [], unitDefs, { shipIds: ['dd2'] });
  check('fighters and a destroyer can arrive in the same Combat Move',
    movedAir.success && movedDd.success, { movedAir, movedDd });
}

{
  const gs = seaBoard();
  gs.units['Caspian Sea Zone'] = [
    { type: 'fighter', quantity: 2, owner: 'Germans' },
    { type: 'submarine', quantity: 1, owner: 'Russians' },
  ];
  const ui = new CombatUI();
  ui.setGameState(gs);
  ui.setUnitDefs(unitDefs);
  ui.showNextCombat();
  check('fighters cannot hit a sub without an attacking destroyer',
    ui.combatState.phase === 'resolved' && ui.combatState.winner === 'submerged',
    { phase: ui.combatState.phase, winner: ui.combatState.winner });
}

console.log('=== C. rules ===');
{
  const rules = readFileSync(join(root, 'src/ui/rulesPanel.js'), 'utf8');
  const subAt = rules.indexOf('Submarine Combat Core Rules');
  const transportAt = rules.indexOf('Transport & Carrier Rules');
  check('rules section sits above Transport & Carrier Rules',
    subAt >= 0 && transportAt > subAt);
  check('rules copy has the tester bullets',
    rules.includes('All submarines can submerge at the start of their combat round (provided there is no enemy destroyer present)')
    && !rules.includes('Sneak shot is only available to attacking submarines (not defending).')
    && rules.includes('Destroyers prevent both submerge and sneak shot against enemy submarines.')
    && rules.includes('Air units are not able to attack submarine units, unless the attacking player also has a destroyer in the same sea zone.')
    && rules.includes('Hits from submarines cannot be taken on air units.'));
}

console.log('=== D. combat log ===');
{
  const take = formatCombatBattleLine(
    'French Indo China',
    { infantry: 2 },
    { infantry: 3 },
    {
      attacker: 'Russia',
      defender: 'Japan',
      attackerForce: { infantry: 3, armour: 2, fighter: 1 },
      defenderForce: { infantry: 3 },
      attackerWon: true,
    },
  );
  check('take example matches the tester shape',
    take === [
      'French Indo China Battle',
      '->Russia (Attacker): 3 Infantry, 2 Tanks, 1 Fighter',
      '->Japan (Defender): 3 Infantry',
      'Losses:',
      '->Russia (Attacker): 2 Infantry',
      '->Japan (Defender): 3 Infantry',
      'Russia takes French Indo China from Japan',
    ].join('\n'),
    take);

  const hold = formatCombatBattleLine(
    'French Indo China',
    { armour: 1, fighter: 1 },
    { infantry: 2 },
    {
      attacker: 'Russia',
      defender: 'Japan',
      attackerForce: { armour: 1, fighter: 1 },
      defenderForce: { infantry: 3 },
      attackerWon: false,
    },
  );
  check('hold example matches the tester shape',
    hold === [
      'French Indo China Battle',
      '->Russia (Attacker): 1 Tank, 1 Fighter',
      '->Japan (Defender): 3 Infantry',
      'Losses:',
      '->Russia (Attacker): 1 Tank, 1 Fighter',
      '->Japan (Defender): 2 Infantry',
      'Japan holds French Indo China',
    ].join('\n'),
    hold);

  const sea = formatCombatBattleLine(
    'Red Sea Zone',
    { submarine: 2, fighter: 1 },
    { destroyer: 2 },
    {
      attacker: 'Russia',
      defender: 'Japan',
      attackerForce: { submarine: 2, fighter: 1 },
      defenderForce: { destroyer: 3 },
      attackerWon: false,
    },
  );
  check('sea-zone example matches the tester shape',
    sea === [
      'Red Sea Zone Battle',
      '->Russia (Attacker): 2 Submarines, 1 Fighter',
      '->Japan (Defender): 3 Destroyers',
      'Losses:',
      '->Russia (Attacker): 2 Submarines, 1 Fighter',
      '->Japan (Defender): 2 Destroyers',
      'Japan holds Red Sea Zone',
    ].join('\n'),
    sea);

  check('a side with no losses reads None',
    formatCombatBattleLine('Poland', {}, { infantry: 1 }, {
      attacker: 'Germany', defender: 'Britain', attackerWon: true,
      attackerForce: { infantry: 2 }, defenderForce: { infantry: 1 },
    }).includes('->Germany (Attacker): None'));
  check('outcome lines use takes/holds',
    formatCombatOutcomeLine('French Indo China', 'Russia', 'Japan', true) === 'Russia takes French Indo China from Japan'
    && formatCombatOutcomeLine('Red Sea Zone', 'Russia', 'Japan', false) === 'Japan holds Red Sea Zone');
  check('clickable log origin still reads the battle place',
    logOriginTerritory({ type: 'combat-battle', data: { message: take } }) === 'French Indo China');
  check('untrusted names stay plain text in the formatter',
    formatCombatBattleLine('Poland', {}, {}, {
      attacker: '<b>Russia</b>',
      defender: 'Japan',
      attackerWon: false,
    }).includes('->Japan (Defender): None'));
}

console.log('=== D-1. captured land battle names the real defender ===');
{
  function persiaBoard() {
    const gs = new GameState({ risk: { factions: [] } }, [
      { name: 'Persia', isWater: false, connections: ['Iraq'], production: 2 },
      { name: 'Iraq', isWater: false, connections: ['Persia'], production: 2 },
    ], []);
    gs.players = [
      { id: 'Germans', name: 'Germans', isAI: false, color: '#888' },
      { id: 'Russians', name: 'Russians', isAI: false, color: '#822' },
    ];
    gs.currentPlayerIndex = 0;
    gs.phase = GAME_PHASES.PLAYING;
    gs.turnPhase = TURN_PHASES.COMBAT;
    gs.round = 1;
    gs.playerState = { Germans: { ipcs: 0 }, Russians: { ipcs: 0 } };
    gs.territoryState = { Persia: { owner: 'Russians' }, Iraq: { owner: 'Germans' } };
    gs.units = {
      Persia: [
        { type: 'infantry', quantity: 10, owner: 'Germans' },
        { type: 'armour', quantity: 6, owner: 'Germans' },
        { type: 'infantry', quantity: 1, owner: 'Russians' },
      ],
      Iraq: [],
    };
    gs.combatQueue = ['Persia'];
    gs._unitDefs = unitDefs;
    gs.autoSave = () => {};
    gs._emitLedger = () => {};
    // Live Conduct Combat re-renders heal a finished land hold and flip
    // the owner before the combat screen writes the log.
    gs._notify = () => { healConductCombatState(gs, { unitDefs }); };
    return gs;
  }

  async function resolvePersia({ auto }) {
    const gs = persiaBoard();
    const log = new ActionLog();
    log.setGameState(gs);
    const ui = new CombatUI();
    ui.setGameState(gs);
    ui.setUnitDefs(unitDefs);
    ui.setActionLog(log);
    ui.showNextCombat();
    gs._rollDie = () => 1;
    ui._rollD6 = () => 1;
    if (auto) {
      await ui._autoBattle();
    } else {
      for (let i = 0; i < 10 && ui.combatState?.phase !== 'resolved'; i += 1) {
        if (ui.combatState.phase === 'ready' || ui.combatState.phase === 'rolling') {
          const rolled = ui._rollDice();
          ui.combatState.pendingDefenderCasualties = rolled.attackHits;
          ui.combatState.pendingAttackerCasualties = rolled.defenseHits;
          ui.combatState.phase = 'selectCasualties';
          ui._autoSelectCasualties();
        }
        if (ui.combatState.phase === 'selectCasualties') ui._applyCasualties();
      }
    }
    if (ui.combatState && !ui.combatState._finalized) ui._finalizeCombat();
    const lines = lossSectionsForLog(log.entries, gs).flatMap((section) => section.lines);
    return { gs, lines, event: (gs.turnEvents || []).find((ev) => ev.type === 'combat' && ev.territory === 'Persia') };
  }

  const manual = await resolvePersia({ auto: false });
  const manualBlock = manual.lines.find((line) => String(line).includes('Persia Battle')) || '';
  check('manual land capture names Russians as Defender',
    manual.gs.getOwner('Persia') === 'Germans'
    && manual.event?.defender === 'Russians'
    && manual.event?.defenderId === 'Russians'
    && manualBlock.includes('->Russians (Defender): 1 Infantry')
    && !manualBlock.includes('->Germans (Defender)')
    && manualBlock.includes('Germans takes Persia from Russians'),
    { owner: manual.gs.getOwner('Persia'), event: manual.event, block: manualBlock });

  const auto = await resolvePersia({ auto: true });
  const autoBlock = auto.lines.find((line) => String(line).includes('Persia Battle')) || '';
  check('Auto Battle land capture names Russians as Defender',
    auto.gs.getOwner('Persia') === 'Germans'
    && auto.event?.defender === 'Russians'
    && auto.event?.defenderId === 'Russians'
    && autoBlock.includes('->Russians (Defender): 1 Infantry')
    && !autoBlock.includes('->Germans (Defender)')
    && autoBlock.includes('Germans takes Persia from Russians'),
    { owner: auto.gs.getOwner('Persia'), event: auto.event, block: autoBlock });
}

if (failures) {
  console.error(`\n${failures} failed`);
  process.exit(1);
}
console.log('\nAll unified.115 sub combat, rules, and log checks passed');

// V2.81.57-unified.76 — tech must be picked before Develop Tech ends,
// aircraft land in non-combat on every map, land retreat to one origin,
// turn order is re-rolled once after placement.
// Run: node tools/test-unified-76-reports.mjs

import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { stampAtLeast, htmlStampAtLeast } from './stamp-at-least.mjs';

function makeEl() {
  const classSet = new Set();
  const el = {
    id: '', className: '', innerHTML: '', style: {
      removeProperty() {},
      setProperty() {},
    },
    children: [],
    dataset: {},
    classList: {
      add(...names) { names.forEach((n) => classSet.add(n)); el.className = [...classSet].join(' '); },
      remove(...names) { names.forEach((n) => classSet.delete(n)); el.className = [...classSet].join(' '); },
      contains(name) { return classSet.has(name); },
      toggle() {},
    },
    appendChild(child) { this.children.push(child); return child; },
    querySelector() { return null; },
    querySelectorAll() { return []; },
    addEventListener() {},
    setAttribute() {},
    getAttribute() { return null; },
  };
  return el;
}
const sidebar = makeEl();
globalThis.document = {
  documentElement: makeEl(),
  body: makeEl(),
  createElement() { return makeEl(); },
  getElementById(id) { return id === 'sidebar' ? sidebar : null; },
  querySelector() { return null; },
  querySelectorAll() { return []; },
};
globalThis.localStorage ??= { getItem() { return null; }, setItem() {}, removeItem() {} };
globalThis.window ??= globalThis;
globalThis.requestAnimationFrame = (fn) => { fn(); return 1; };
globalThis.cancelAnimationFrame = () => {};

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const unitDefs = JSON.parse(readFileSync(join(root, 'data/units.json'), 'utf8'));
const { GAME_VERSION, SCHEMA_VERSION } = await import(pathToFileURL(join(root, 'src/version.js')));
const { GameState, GAME_PHASES, TURN_PHASES } = await import(pathToFileURL(join(root, 'src/state/gameState.js')));
const { airLandsDuringNonCombat } = await import(pathToFileURL(join(root, 'src/state/airLanding.js')));
const { CombatUI } = await import(pathToFileURL(join(root, 'src/ui/combatUI.js')));
const { PlayerPanel } = await import(pathToFileURL(join(root, 'src/ui/playerPanel.js')));

let failures = 0;
const check = (label, cond, extra) => {
  if (!cond) {
    failures += 1;
    console.error('FAIL:', label, extra === undefined ? '' : extra);
  } else console.log('ok  :', label);
};

function qty(gs, territory, type, owner) {
  return (gs.units[territory] || [])
    .filter((unit) => unit.type === type && (!owner || unit.owner === owner))
    .reduce((sum, unit) => sum + (Number(unit.quantity) || 0), 0);
}

function quiet(gs) {
  gs._notify = () => {};
  gs.autoSave = () => {};
}

console.log('=== stamp ===');
{
  const html = readFileSync(join(root, 'index.html'), 'utf8');
  check('display stamp is this release or later than .76', stampAtLeast(GAME_VERSION, 'V2.81.57-unified.76'));
  check('html stamp is this release or later than .76', htmlStampAtLeast(html, 'V2.81.57-unified.76'));
  check('schema stays 12', SCHEMA_VERSION === 12);
}

console.log('=== 1 breakthrough must be picked before Develop Tech ends ===');
{
  const territories = [
    { name: 'United Kingdom', isWater: false, connections: [], production: 8 },
  ];
  function techGame({ ai = false, mode = 'dice', tokens = 1, multiple = false } = {}) {
    const gs = new GameState({ risk: { factions: [] } }, territories, []);
    gs.players = [{ id: 'British', name: 'UK', isAI: ai }];
    gs.currentPlayerIndex = 0;
    gs.phase = GAME_PHASES.PLAYING;
    gs.turnPhase = TURN_PHASES.DEVELOP_TECH;
    gs.round = 2;
    gs.playerState = { British: { ipcs: 40, hasPlacedCapital: true, capitalTerritory: 'United Kingdom' } };
    gs.territoryState = { 'United Kingdom': { owner: 'British', isCapital: true } };
    gs.playerTechs = { British: { techTokens: tokens, unlockedTechs: [] } };
    gs.gameOptions = { ...gs.gameOptions, techAcquisition: mode, multipleTech: multiple };
    quiet(gs);
    return gs;
  }

  const human = techGame();
  human._rollDie = () => 6;
  const rolled = human.rollTechDice('British');
  human.nextPhase();
  check('a 6 does not leave Develop Tech',
    rolled.success === true
    && human.turnPhase === TURN_PHASES.DEVELOP_TECH
    && human.mustPickTech('British') === true
    && human.pendingTechPick?.picks === 1,
    { phase: human.turnPhase, pending: human.pendingTechPick });
  human.nextPhase();
  check('End Phase stays blocked until the technology is chosen',
    human.turnPhase === TURN_PHASES.DEVELOP_TECH && human.mustPickTech('British') === true);

  const panel = new PlayerPanel();
  panel.setUnitDefs(unitDefs);
  panel.setTerritories(territories);
  panel.setGameState(human);
  panel._render();
  const html = panel.contentEl.innerHTML || '';
  const endPhase = html.includes('Choose a technology before ending Develop Tech')
    && /data-action="next-phase"[^>]*disabled/.test(html);
  const pick = html.includes('data-action="pick-tech"') && html.includes('data-tech="jets"');
  check('the side pane blocks End Phase and offers the technologies', endPhase && pick, html.slice(html.indexOf('pp-bottom'), html.indexOf('pp-bottom') + 500));

  const saved = human.toJSON();
  const reloaded = new GameState({ risk: { factions: [] } }, territories, []);
  quiet(reloaded);
  reloaded.loadFromJSON(saved);
  reloaded.nextPhase();
  check('a reload still blocks End Phase on the unpicked breakthrough',
    reloaded.turnPhase === TURN_PHASES.DEVELOP_TECH
    && reloaded.mustPickTech('British') === true
    && reloaded.toJSON().version === 12);

  human.unlockTech('British', 'jets');
  check('the pick clears the block', human.mustPickTech('British') === false && human.pendingTechPick == null);
  human.nextPhase();
  check('Develop Tech ends after the pick', human.turnPhase === TURN_PHASES.PURCHASE);

  const kept = techGame({ mode: 'keep', tokens: 2 });
  kept._rollDie = () => 6;
  kept.nextPhase();
  check('Develop Tech stays open while carried dice are unrolled',
    kept.turnPhase === TURN_PHASES.DEVELOP_TECH
    && (kept.playerTechs.British.techTokens || 0) === 2);
  kept.rollTechDice('British');
  kept.nextPhase();
  check('a carried 6 is not left behind when Develop Tech ends',
    kept.turnPhase === TURN_PHASES.DEVELOP_TECH
    && kept.mustPickTech('British') === true
    && (kept.playerTechs.British.techTokens || 0) === 1);

  const miss = techGame({ mode: 'keep', tokens: 2 });
  miss._rollDie = () => 1;
  miss.rollTechDice('British');
  miss.nextPhase();
  check('a carried miss still ends the phase and keeps the dice',
    miss.turnPhase === TURN_PHASES.PURCHASE && miss.playerTechs.British.techTokens === 2);

  const ai = techGame({ ai: true, mode: 'keep', tokens: 1 });
  ai._rollDie = () => 6;
  ai.rollTechDice('British');
  ai.nextPhase();
  check('an AI breakthrough is chosen and the phase ends',
    ai.turnPhase === TURN_PHASES.PURCHASE
    && (ai.playerTechs.British.unlockedTechs || []).length === 1
    && ai.pendingTechPick == null);

  const multi = techGame({ tokens: 2, multiple: true });
  multi._rollDie = () => 6;
  multi.rollTechDice('British');
  multi.unlockTech('British', 'jets');
  multi.nextPhase();
  check('each 6 still needs its own pick',
    multi.pendingTechPick?.picks === 1 && multi.turnPhase === TURN_PHASES.DEVELOP_TECH);
  multi.unlockTech('British', 'radar');
  multi.nextPhase();
  check('the phase ends after the last pick', multi.turnPhase === TURN_PHASES.PURCHASE);
}

console.log('=== 2 Pacific aircraft stay and land in non-combat ===');
{
  const territories = [
    { name: 'Home', isWater: false, connections: ['Battle'] },
    { name: 'Battle', isWater: false, connections: ['Home'] },
  ];
  const gs = new GameState({ risk: { factions: [] } }, territories, []);
  gs.mapId = 'pacific';
  gs.players = [{ id: 'usa', name: 'Robfox', isAI: false }];
  gs.currentPlayerIndex = 0;
  gs.phase = GAME_PHASES.PLAYING;
  gs.turnPhase = TURN_PHASES.COMBAT;
  gs.playerState = { usa: { ipcs: 20, capitalTerritory: 'Home' } };
  gs.territoryState = { Home: { owner: 'usa' }, Battle: { owner: 'japan' } };
  gs.friendlyTerritoriesAtTurnStart = new Set(['Home']);
  gs.units = {
    Home: [],
    Battle: [{ type: 'fighter', quantity: 1, owner: 'usa', moved: true }],
  };
  gs.airUnitOrigins = { Battle: { fighter: { origin: 'Home', distance: 1, movement: 4 } } };
  gs.combatQueue = [];
  gs._unitDefs = unitDefs;
  gs.unitDefs = unitDefs;
  quiet(gs);
  check('Pacific uses non-combat landing', airLandsDuringNonCombat(gs) === true);
  const ui = new CombatUI();
  ui.setGameState(gs);
  ui.setUnitDefs(unitDefs);
  let prompts = 0;
  ui.setOnAirLandingRequired(() => { prompts += 1; });
  ui.currentTerritory = 'Battle';
  ui.combatState = {
    attackers: [{ type: 'fighter', quantity: 1, owner: 'usa' }],
    phase: 'selectCasualties',
    isRetreating: false,
  };
  ui._checkAirLanding();
  check('Pacific does not open the landing sheet',
    prompts === 0 && ui.combatState.phase === 'resolved' && qty(gs, 'Battle', 'fighter', 'usa') === 1);
  gs.nextPhase();
  check('leaving combat leaves the fighter on the battle hex',
    gs.turnPhase === TURN_PHASES.NON_COMBAT_MOVE && qty(gs, 'Battle', 'fighter', 'usa') === 1);
  const moved = gs.moveUnits('Battle', 'Home', [{ type: 'fighter', quantity: 1 }], unitDefs);
  check('non-combat can land that fighter within range',
    moved.success === true && qty(gs, 'Home', 'fighter', 'usa') === 1 && qty(gs, 'Battle', 'fighter', 'usa') === 0,
    moved);
}

console.log('=== 3 land retreat to one origin; sea retreat unchanged; air stays ===');
{
  const territories = [
    { name: 'Battle', isWater: false, connections: ['Home', 'Other', 'Sea', 'Hostile'] },
    { name: 'Hostile', isWater: false, connections: ['Battle'] },
    { name: 'Home', isWater: false, connections: ['Battle', 'Far'] },
    { name: 'Other', isWater: false, connections: ['Battle'] },
    { name: 'Far', isWater: false, connections: ['Home'] },
    { name: 'Sea', isWater: true, connections: ['Battle', 'Deep'] },
    { name: 'Deep', isWater: true, connections: ['Sea'] },
  ];
  const gs = new GameState({ risk: { factions: [] } }, territories, []);
  gs.mapId = 'pacific';
  gs.players = [
    { id: 'usa', name: 'Robfox', isAI: false },
    { id: 'japan', name: 'Japan', isAI: true },
  ];
  gs.currentPlayerIndex = 0;
  gs.phase = GAME_PHASES.PLAYING;
  gs.turnPhase = TURN_PHASES.COMBAT;
  gs.playerState = {
    usa: { ipcs: 20, capitalTerritory: 'Home' },
    japan: { ipcs: 20, capitalTerritory: 'Other' },
  };
  gs.territoryState = {
    Battle: { owner: 'japan' },
    Home: { owner: 'usa' },
    Other: { owner: 'usa' },
    Far: { owner: 'usa' },
    Hostile: { owner: 'japan' },
    Sea: { owner: null },
    Deep: { owner: null },
  };
  gs.friendlyTerritoriesAtTurnStart = new Set(['Home', 'Other', 'Far']);
  gs.units = {
    Battle: [
      { type: 'infantry', quantity: 2, owner: 'usa' },
      { type: 'armour', quantity: 1, owner: 'usa' },
      { type: 'fighter', quantity: 1, owner: 'usa' },
      { type: 'infantry', quantity: 1, owner: 'japan' },
    ],
    Home: [],
    Other: [],
    Far: [],
    Hostile: [],
    Sea: [],
    Deep: [],
  };
  gs.airUnitOrigins = { Battle: { fighter: { origin: 'Home', distance: 1, movement: 4 } } };
  gs.moveHistory = [
    { from: 'Home', to: 'Battle', player: 'usa', units: [{ type: 'infantry', quantity: 1 }] },
    { from: 'Other', to: 'Battle', player: 'usa', units: [{ type: 'armour', quantity: 1 }] },
    { from: 'Far', to: 'Battle', player: 'usa', units: [{ type: 'infantry', quantity: 1 }] },
    { from: 'Sea', to: 'Battle', player: 'usa', units: [{ type: 'infantry', quantity: 1 }] },
    { from: 'Hostile', to: 'Battle', player: 'usa', units: [{ type: 'infantry', quantity: 1 }] },
  ];
  gs._unitDefs = unitDefs;
  gs.unitDefs = unitDefs;
  quiet(gs);
  const options = gs.getRetreatDestinations('Battle');
  check('land retreat offers only adjacent friendly origins (not a Far, Sea or enemy-held origin)',
    options.includes('Home') && options.includes('Other') && !options.includes('Far') && !options.includes('Sea') && !options.includes('Hostile'),
    options);
  const keptHistory = gs.moveHistory;
  gs.moveHistory = keptHistory.filter((move) => move.from === 'Sea');
  check('a purely amphibious attack has no land retreat',
    gs.getRetreatDestinations('Battle').length === 0, gs.getRetreatDestinations('Battle'));
  gs.moveHistory = keptHistory;
  const result = gs.retreatToTerritory('Battle', 'Home');
  check('every land unit goes to that one territory',
    result.success === true
    && qty(gs, 'Home', 'infantry', 'usa') === 2
    && qty(gs, 'Home', 'armour', 'usa') === 1
    && qty(gs, 'Other', 'infantry', 'usa') === 0
    && qty(gs, 'Other', 'armour', 'usa') === 0);
  check('the fighter stays on the battle hex', qty(gs, 'Battle', 'fighter', 'usa') === 1);
  gs.turnPhase = TURN_PHASES.NON_COMBAT_MOVE;
  const landed = gs.moveUnits('Battle', 'Other', [{ type: 'fighter', quantity: 1 }], unitDefs);
  check('the fighter lands in non-combat on a chosen territory in range',
    landed.success === true && qty(gs, 'Other', 'fighter', 'usa') === 1, landed);

  const sea = new GameState({ risk: { factions: [] } }, territories, []);
  sea.players = gs.players;
  sea.currentPlayerIndex = 0;
  sea.phase = GAME_PHASES.PLAYING;
  sea.turnPhase = TURN_PHASES.COMBAT;
  sea.playerState = gs.playerState;
  sea.territoryState = { ...gs.territoryState, Sea: { owner: null }, Deep: { owner: null } };
  sea.friendlyTerritoriesAtTurnStart = new Set(['Home']);
  sea.units = {
    Sea: [
      { type: 'cruiser', quantity: 1, owner: 'usa' },
      { type: 'fighter', quantity: 1, owner: 'usa' },
      { type: 'cruiser', quantity: 1, owner: 'japan' },
    ],
    Deep: [],
    Home: [],
  };
  sea.moveHistory = [{ from: 'Deep', to: 'Sea', player: 'usa', units: [{ type: 'cruiser', quantity: 1 }] }];
  sea._unitDefs = unitDefs;
  sea.unitDefs = unitDefs;
  quiet(sea);
  const seaOptions = sea.getRetreatDestinations('Sea');
  check('sea retreat still offers only the sea zone the ships came from',
    seaOptions.length === 1 && seaOptions[0] === 'Deep', seaOptions);
  check('a sea retreat onto land is still refused', sea.retreatToTerritory('Sea', 'Home').success === false);
  const seaRetreat = sea.retreatToTerritory('Sea', 'Deep');
  check('ships still retreat to that sea zone and the fighter stays',
    seaRetreat.success === true
    && qty(sea, 'Deep', 'cruiser', 'usa') === 1
    && qty(sea, 'Sea', 'fighter', 'usa') === 1
    && qty(sea, 'Sea', 'cruiser', 'japan') === 1);
}

console.log('=== 4 turn order is re-rolled once after placement ===');
{
  const territories = [
    { name: 'Aland', isWater: false, connections: [] },
    { name: 'Bland', isWater: false, connections: [] },
    { name: 'Cland', isWater: false, connections: [] },
  ];
  const gs = new GameState({ risk: { factions: [] } }, territories, []);
  gs.players = [
    { id: 'a', name: 'Alice', isAI: false },
    { id: 'b', name: 'Bob', isAI: false, surrendered: true },
    { id: 'c', name: 'Cara', isAI: true },
  ];
  gs.currentPlayerIndex = 0;
  gs.phase = GAME_PHASES.UNIT_PLACEMENT;
  gs.turnPhase = 'purchase';
  gs.round = 1;
  gs.playerState = { a: {}, b: {}, c: {} };
  gs.unitsToPlace = { a: [], b: [], c: [] };
  gs.territoryState = { Aland: { owner: 'a' }, Bland: { owner: 'b' }, Cland: { owner: 'c' } };
  gs.unitsPlacedThisRound = 6;
  quiet(gs);
  const orderBefore = gs.players.map((player) => player.id).join(',');
  gs._shuffleArray = (list) => {
    list.reverse();
    return list;
  };
  const pass = gs.finishPlacementRound(unitDefs);
  const orderAfter = gs.players.filter((player) => !player.surrendered).map((player) => player.id);
  check('placement ends in a new stored order',
    pass.ok === true
    && gs.phase === GAME_PHASES.PLAYING
    && gs.playTurnOrderRolled === true
    && orderBefore === 'a,b,c'
    && orderAfter.join(',') === 'c,a'
    && gs.currentPlayer.id === 'c'
    && gs.playTurnOrderLine === 'Turn order: Cara, Alice',
    { orderAfter, line: gs.playTurnOrderLine, phase: gs.phase });
  gs._shuffleArray = () => { throw new Error('re-rolled twice'); };
  let rerolledTwice = false;
  try { gs._rerollPlayTurnOrder(); } catch { rerolledTwice = true; }
  check('a second placement end never re-rolls the order',
    rerolledTwice === false
    && gs.players.filter((player) => !player.surrendered).map((player) => player.id).join(',') === 'c,a');
  const saved = gs.toJSON();
  const again = new GameState({ risk: { factions: [] } }, territories, []);
  again._shuffleArray = () => { throw new Error('re-rolled'); };
  quiet(again);
  again.loadFromJSON(saved);
  check('reload keeps the rolled order and does not roll again',
    again.playTurnOrderRolled === true
    && again.players.filter((player) => !player.surrendered).map((player) => player.id).join(',') === 'c,a'
    && again.playTurnOrderLine === 'Turn order: Cara, Alice'
    && again.currentPlayer.id === 'c');

  const panel = new PlayerPanel();
  panel.setUnitDefs(unitDefs);
  panel.setTerritories(territories);
  panel.setGameState(again);
  panel.activeTab = 'log';
  panel._render();
  const html = panel.contentEl.innerHTML || '';
  check('the new order is in the turn pane and the log',
    html.includes('data-turn-order="1"') && html.includes('Turn order: Cara, Alice'));
}

console.log('=== 5 income hint matches turn-start income ===');
{
  const panel = readFileSync(join(root, 'src/ui/playerPanel.js'), 'utf8');
  check('collect-income hint is start of turn',
    panel.includes('Income is collected at the start of your turn')
    && !panel.includes('Income will be collected automatically'));
}

if (failures) {
  console.error(`\n${failures} failed`);
  process.exit(1);
}
console.log('\nall unified.76 checks passed');

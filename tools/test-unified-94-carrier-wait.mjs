// V2.81.57-unified.94 — carrier purchase lets fighters and tactical bombers
// wait in a factory sea zone through Non-Combat, then land in Mobilize.
// Run: node tools/test-unified-94-carrier-wait.mjs

import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const STAMP = 'V2.81.57-unified.108';
const NOTE = 'Air units not placed on a carrier at the end of the turn will be destroyed.';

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
const { ncmAirWarningCopy, shouldPromptNcmAirWarning } = await import(pathToFileURL(join(root, 'src/state/ncmAirCheck.js')));
const { confirmNcmAirWarning } = await import(pathToFileURL(join(root, 'src/ui/ncmAirWarning.js')));
const { formatLogLossLine, ownerLossFacts } = await import(pathToFileURL(join(root, 'src/state/ownerLosses.js')));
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

const TERRITORIES = [
  { name: 'East US', isWater: false, connections: ['East US Sea Zone', 'West US'] },
  { name: 'West US', isWater: false, connections: ['East US', 'West US Sea Zone'] },
  { name: 'East US Sea Zone', isWater: true, connections: ['East US'] },
  { name: 'West US Sea Zone', isWater: true, connections: ['West US'] },
  { name: 'Japan Sea Zone', isWater: true, connections: ['Japan'] },
  { name: 'Japan', isWater: false, connections: ['Japan Sea Zone'] },
];

function board() {
  return TERRITORIES.map((row) => ({ ...row, connections: row.connections.slice() }));
}

function makeGs() {
  const gs = new GameState({ risk: { factions: [] } }, board(), []);
  quiet(gs);
  gs.players = [
    { id: 'usa', name: 'Robert', isAI: false },
    { id: 'ger', name: 'German Easy AI', isAI: true },
  ];
  gs.currentPlayerIndex = 0;
  gs.phase = GAME_PHASES.PLAYING;
  gs.turnPhase = TURN_PHASES.NON_COMBAT_MOVE;
  gs.round = 2;
  gs.gameOptions = { tacticalBombers: true };
  gs.playerState = {
    usa: { ipcs: 80, capitalTerritory: 'East US', hasPlacedCapital: true },
    ger: { ipcs: 40, capitalTerritory: 'Japan', hasPlacedCapital: true },
  };
  gs.playerTechs = { usa: { unlockedTechs: [] }, ger: { unlockedTechs: [] } };
  gs.territoryState = {
    'East US': { owner: 'usa', isCapital: true },
    'West US': { owner: 'usa' },
    Japan: { owner: 'ger', isCapital: true },
  };
  gs.friendlyTerritoriesAtTurnStart = new Set(['East US', 'West US']);
  gs.factoriesAtTurnStart = new Set(['East US', 'West US']);
  gs.units = {
    'East US': [
      { type: 'factory', quantity: 1, owner: 'usa' },
      { type: 'fighter', quantity: 1, owner: 'usa', id: 'home' },
    ],
    'West US': [{ type: 'factory', quantity: 1, owner: 'usa' }],
  };
  gs.pendingPurchases = [];
  gs.combatQueue = [];
  gs.turnEvents = [];
  gs.unitDefs = unitDefs;
  gs._unitDefs = unitDefs;
  return gs;
}

function buyCarrier(gs, quantity = 1) {
  gs.pendingPurchases.push({ type: 'carrier', quantity, owner: 'usa', cost: 14 });
}

function loose(gs, zone, type) {
  return (gs.units[zone] || [])
    .filter((unit) => unit.type === type && unit.owner === 'usa')
    .reduce((sum, unit) => sum + (Number(unit.quantity) || 0), 0);
}

function aboard(gs, zone, type) {
  let n = 0;
  for (const unit of gs.units[zone] || []) {
    if (unit.type !== 'carrier' || unit.owner !== 'usa') continue;
    for (const craft of unit.aircraft || []) {
      if (type && craft.type !== type) continue;
      if ((craft.owner || 'usa') !== 'usa') continue;
      n += Number(craft.quantity) || 1;
    }
  }
  return n;
}

function waitingIds(gs, zone) {
  return (gs.units[zone] || [])
    .filter((unit) => unit.carrierWait && unit.owner === 'usa')
    .map((unit) => unit.id || unit.type);
}

function mobilizeLoss(gs) {
  return (gs.turnEvents || []).filter((ev) => ev?.type === 'air_destroyed' && ev.phaseName === 'Mobilize Units');
}

function lossLine(gs) {
  const facts = ownerLossFacts(gs.turnEvents, { players: gs.players })
    .filter((fact) => fact.phase === 'Mobilize Units');
  return facts.map((fact) => formatLogLossLine(fact.ownerName, fact.types, fact.place)).filter(Boolean);
}

console.log('=== stamp ===');
{
  const html = readFileSync(join(root, 'index.html'), 'utf8');
  check('display stamp is V2.81.57-unified.108', GAME_VERSION === STAMP);
  check('schema stays 12', SCHEMA_VERSION === 12);
  check('index.html pins .94', [
    `name="tr-game-version" content="${STAMP}"`,
    `window.__TR_GAME_VERSION = '${STAMP}'`,
    `var LOCKED = '${STAMP}'`,
    `style.css?v=${STAMP}`,
    `src/main.js?v=${STAMP}`,
  ].every((pin) => html.includes(pin)));
  check('no .93 pin remains', !html.includes('unified.93') && !readFileSync(join(root, 'src/version.js'), 'utf8').includes("GAME_VERSION = 'V2.81.57-unified.93'"));
}

console.log('=== carrier bought, fighter waits then lands ===');
{
  const gs = makeGs();
  buyCarrier(gs);
  gs.units['East US Sea Zone'] = [{ type: 'fighter', quantity: 1, owner: 'usa', id: 'f1' }];
  const before = JSON.stringify(gs.units);
  const preview = gs.previewNcmAirDestruction(unitDefs);
  const copy = ncmAirWarningCopy(preview);
  check('warning lists the fighter and adds the carrier sentence',
    copy.count === 1
    && copy.title === '1 aircraft will be destroyed for lack of a landing site'
    && copy.lines.includes('1x Fighter in East US Sea Zone')
    && copy.note === NOTE
    && JSON.stringify(gs.units) === before
    && shouldPromptNcmAirWarning({ isAI: false, count: copy.count }) === true);
  gs.nextPhase();
  check('fighter stays through the end of non-combat',
    gs.turnPhase === TURN_PHASES.MOBILIZE
    && loose(gs, 'East US Sea Zone', 'fighter') === 1
    && waitingIds(gs, 'East US Sea Zone').includes('f1')
    && loose(gs, 'East US', 'fighter') === 1
    && !(gs.turnEvents || []).some((ev) => ev.type === 'air_destroyed'));
  const placed = gs.mobilizeUnit('carrier', 'East US Sea Zone', unitDefs);
  check('a carrier placed in that sea zone picks the fighter up',
    placed.success === true
    && aboard(gs, 'East US Sea Zone', 'fighter') === 1
    && loose(gs, 'East US Sea Zone', 'fighter') === 0
    && !JSON.stringify(gs.units).includes('placedThisStep'));
  gs.nextPhase();
  const landed = (gs.units['East US Sea Zone'] || [])
    .filter((unit) => unit.type === 'carrier')
    .flatMap((unit) => unit.aircraft || []);
  check('the landed fighter survives the end of the turn and the mark is cleared',
    aboard(gs, 'East US Sea Zone', 'fighter') === 1
    && mobilizeLoss(gs).length === 0
    && loose(gs, 'East US', 'fighter') === 1
    && landed.every((craft) => !craft.carrierWait));

  const both = makeGs();
  buyCarrier(both);
  both.pendingPurchases.push({ type: 'fighter', quantity: 1, owner: 'usa', cost: 10 });
  both.units['East US Sea Zone'] = [{ type: 'fighter', quantity: 1, owner: 'usa', id: 'wait' }];
  both.nextPhase();
  both.mobilizeUnit('carrier', 'East US Sea Zone', unitDefs);
  const bought = both.mobilizeUnit('fighter', 'East US Sea Zone', unitDefs);
  const undoBuy = both.undoMobilization(unitDefs);
  const hull = (both.units['East US Sea Zone'] || []).find((unit) => unit.type === 'carrier');
  check('undoing a purchased fighter leaves the waiting fighter on the carrier',
    bought.success === true
    && undoBuy.success === true
    && aboard(both, 'East US Sea Zone', 'fighter') === 1
    && hull?.aircraft?.[0]?.carrierWait === true);
}

console.log('=== capacity, cost, and the other sea zone ===');
{
  const gs = makeGs();
  buyCarrier(gs);
  gs.units['East US Sea Zone'] = [
    { type: 'fighter', quantity: 1, owner: 'usa', id: 'a' },
    { type: 'fighter', quantity: 1, owner: 'usa', id: 'b' },
    { type: 'tacticalBomber', quantity: 1, owner: 'usa', id: 't' },
  ];
  gs.nextPhase();
  check('tactical bomber waits the same way',
    waitingIds(gs, 'East US Sea Zone').slice().sort().join(',') === 'a,b,t');
  gs.mobilizeUnit('carrier', 'East US Sea Zone', unitDefs);
  check('short capacity keeps the tactical bomber and the earlier fighter',
    aboard(gs, 'East US Sea Zone', 'tacticalBomber') === 1
    && aboard(gs, 'East US Sea Zone', 'fighter') === 1
    && waitingIds(gs, 'East US Sea Zone').join(',') === 'b');
  gs.nextPhase();
  const lines = lossLine(gs);
  check('the fighter left without space is destroyed with one loss line',
    aboard(gs, 'East US Sea Zone', 'tacticalBomber') === 1
    && aboard(gs, 'East US Sea Zone', 'fighter') === 1
    && loose(gs, 'East US Sea Zone', 'fighter') === 0
    && lines.length === 1
    && lines[0] === 'Robert lost 1 Fighter - East US Sea Zone',
    lines);

  const three = makeGs();
  buyCarrier(three);
  three.units['East US Sea Zone'] = [
    { type: 'fighter', quantity: 1, owner: 'usa', id: 'a' },
    { type: 'fighter', quantity: 1, owner: 'usa', id: 'b' },
    { type: 'fighter', quantity: 1, owner: 'usa', id: 'c' },
  ];
  three.nextPhase();
  three.mobilizeUnit('carrier', 'East US Sea Zone', unitDefs);
  check('three fighters and one carrier: the later stack is the one left waiting',
    aboard(three, 'East US Sea Zone', 'fighter') === 2
    && waitingIds(three, 'East US Sea Zone').join(',') === 'c');
  const undone = three.undoMobilization(unitDefs);
  check('undo puts the picked-up fighters back in the sea zone',
    undone.success === true
    && loose(three, 'East US Sea Zone', 'fighter') === 3
    && aboard(three, 'East US Sea Zone', 'fighter') === 0
    && (three.units['East US Sea Zone'] || []).filter((unit) => unit.carrierWait).reduce((sum, unit) => sum + unit.quantity, 0) === 3
    && three.pendingPurchases.some((row) => row.type === 'carrier' && row.quantity > 0));

  const elsewhere = makeGs();
  buyCarrier(elsewhere);
  elsewhere.units['East US Sea Zone'] = [{ type: 'fighter', quantity: 2, owner: 'usa' }];
  elsewhere.nextPhase();
  const west = elsewhere.mobilizeUnit('carrier', 'West US Sea Zone', unitDefs);
  elsewhere.nextPhase();
  check('a carrier placed in a different sea zone does not save them',
    west.success === true
    && aboard(elsewhere, 'West US Sea Zone', 'fighter') === 0
    && loose(elsewhere, 'East US Sea Zone', 'fighter') === 0
    && lossLine(elsewhere).includes('Robert lost 2 Fighters - East US Sea Zone'));
}

console.log('=== unchanged cases ===');
{
  const none = makeGs();
  none.pendingPurchases = [{ type: 'infantry', quantity: 1, owner: 'usa', cost: 3 }];
  none.units['East US Sea Zone'] = [{ type: 'fighter', quantity: 1, owner: 'usa' }];
  const copy = ncmAirWarningCopy(none.previewNcmAirDestruction(unitDefs));
  none.nextPhase();
  check('no carrier bought: warning has no added sentence and the fighter is destroyed',
    copy.note == null
    && copy.title === '1 aircraft will be destroyed for lack of a landing site'
    && loose(none, 'East US Sea Zone', 'fighter') === 0
    && none.turnPhase === TURN_PHASES.MOBILIZE);

  const far = makeGs();
  buyCarrier(far);
  far.units['Japan Sea Zone'] = [{ type: 'fighter', quantity: 1, owner: 'usa' }];
  const farCopy = ncmAirWarningCopy(far.previewNcmAirDestruction(unitDefs));
  far.nextPhase();
  check('a sea zone that cannot take a carrier still destroys the fighter',
    farCopy.note == null
    && loose(far, 'Japan Sea Zone', 'fighter') === 0);

  const bomber = makeGs();
  buyCarrier(bomber);
  bomber.units['East US Sea Zone'] = [{ type: 'bomber', quantity: 1, owner: 'usa' }];
  const bomberCopy = ncmAirWarningCopy(bomber.previewNcmAirDestruction(unitDefs));
  bomber.nextPhase();
  check('a bomber is never eligible',
    bomberCopy.note == null
    && loose(bomber, 'East US Sea Zone', 'bomber') === 0);

  const mixed = makeGs();
  buyCarrier(mixed);
  mixed.units['East US Sea Zone'] = [
    { type: 'bomber', quantity: 1, owner: 'usa' },
    { type: 'fighter', quantity: 1, owner: 'usa', id: 'f' },
  ];
  const mixedCopy = ncmAirWarningCopy(mixed.previewNcmAirDestruction(unitDefs));
  mixed.nextPhase();
  check('the same warning keeps the old wording for the bomber and the added sentence for the fighter',
    mixedCopy.note === NOTE
    && mixedCopy.lines.includes('1x Bomber in East US Sea Zone')
    && mixedCopy.lines.includes('1x Fighter in East US Sea Zone')
    && loose(mixed, 'East US Sea Zone', 'bomber') === 0
    && waitingIds(mixed, 'East US Sea Zone').includes('f'));

  const parked = makeGs();
  buyCarrier(parked);
  parked.units['East US Sea Zone'] = [
    { type: 'carrier', quantity: 1, owner: 'usa', id: 'old', aircraft: [] },
    { type: 'fighter', quantity: 1, owner: 'usa', id: 'fit' },
  ];
  const parkedCopy = ncmAirWarningCopy(parked.previewNcmAirDestruction(unitDefs));
  parked.nextPhase();
  check('a fighter that already fits an existing carrier is left alone',
    parkedCopy.count === 0
    && parkedCopy.note == null
    && loose(parked, 'East US Sea Zone', 'fighter') === 1
    && !waitingIds(parked, 'East US Sea Zone').includes('fit')
    && loose(parked, 'East US', 'fighter') === 1);
}

console.log('=== reload, peer, old save, collapse ===');
{
  const gs = makeGs();
  buyCarrier(gs);
  gs.units['East US Sea Zone'] = [{ type: 'fighter', quantity: 1, owner: 'usa', id: 'f1' }];
  gs.nextPhase();
  const mid = JSON.parse(JSON.stringify(gs.toJSON()));
  check('the waiting mark is on the synced units',
    JSON.stringify(mid.units['East US Sea Zone']).includes('"carrierWait":true'));
  const peer = new GameState({ risk: { factions: [] } }, board(), []);
  quiet(peer);
  peer.loadFromJSON(mid);
  peer.unitDefs = unitDefs;
  peer._unitDefs = unitDefs;
  check('a reload between non-combat and mobilize keeps the fighter',
    peer.turnPhase === TURN_PHASES.MOBILIZE
    && loose(peer, 'East US Sea Zone', 'fighter') === 1
    && (peer.units['East US Sea Zone'] || []).some((unit) => unit.carrierWait));
  peer.mobilizeUnit('carrier', 'East US Sea Zone', unitDefs);
  check('the other client lands the same fighter on the placed carrier',
    aboard(peer, 'East US Sea Zone', 'fighter') === 1
    && loose(peer, 'East US Sea Zone', 'fighter') === 0);
  peer.nextPhase();
  const again = new GameState({ risk: { factions: [] } }, board(), []);
  quiet(again);
  again.loadFromJSON(JSON.parse(JSON.stringify(peer.toJSON())));
  check('loading the finished turn does not destroy the fighter a second time',
    aboard(again, 'East US Sea Zone', 'fighter') === 1
    && mobilizeLoss(again).length === 0);

  const old = makeGs();
  old.turnPhase = TURN_PHASES.PURCHASE;
  old.pendingPurchases = [];
  const saved = old.toJSON();
  check('an old save has no waiting mark', !JSON.stringify(saved.units).includes('carrierWait'));
  const loaded = new GameState({ risk: { factions: [] } }, board(), []);
  quiet(loaded);
  loaded.loadFromJSON(JSON.parse(JSON.stringify(saved)));
  check('an old save loads and the fighter on land is still there',
    loaded.phase === GAME_PHASES.PLAYING
    && loose(loaded, 'East US', 'fighter') === 1
    && SCHEMA_VERSION === 12);

  const many = makeGs();
  buyCarrier(many);
  const east = many.territoryByName['East US'];
  for (let i = 0; i < 9; i += 1) {
    const name = `Wait Sea ${i}`;
    many.territories.push({ name, isWater: true, connections: ['East US'] });
    many.territoryByName[name] = many.territories[many.territories.length - 1];
    east.connections.push(name);
    many.units[name] = [{ type: 'fighter', quantity: 1, owner: 'usa' }];
  }
  many.nextPhase();
  many.mobilizeUnit('carrier', 'East US Sea Zone', unitDefs);
  many.nextPhase();
  const collapsed = mobilizeLoss(many);
  check('more than 8 sea zones collapse to one count',
    collapsed.length === 1
    && collapsed[0].collapsed === true
    && collapsed[0].lines.length === 1
    && collapsed[0].lines[0] === 'Robert lost 9 Fighters'
    && lossLine(many).join(' | ') === 'Robert lost 9 Fighters',
    collapsed[0] && collapsed[0].lines);
}

console.log('=== warning text is text ===');
{
  const gs = makeGs();
  buyCarrier(gs);
  const nasty = '<img src=x onerror=alert(1)>';
  gs.territories.push({ name: nasty, isWater: true, connections: ['East US'] });
  gs.territoryByName[nasty] = gs.territories[gs.territories.length - 1];
  gs.territoryByName['East US'].connections.push(nasty);
  gs.units[nasty] = [{ type: 'fighter', quantity: 1, owner: 'usa' }];
  const copy = ncmAirWarningCopy(gs.previewNcmAirDestruction(unitDefs));
  const els = [];
  const make = () => {
    const el = {
      className: '',
      textContent: '',
      innerHTML: '',
      style: {},
      dataset: {},
      children: [],
      classList: { add() {}, remove() {}, contains() { return false; } },
      setAttribute() {},
      appendChild(child) { this.children.push(child); return child; },
      addEventListener(type, fn) { this[`on${type}`] = fn; },
      remove() {},
      focus() {},
    };
    els.push(el);
    return el;
  };
  const body = make();
  const prev = globalThis.document;
  globalThis.document = {
    body,
    documentElement: { classList: { contains() { return false; } } },
    activeElement: null,
    createElement: make,
    addEventListener() {},
    removeEventListener() {},
  };
  const pending = confirmNcmAirWarning(copy);
  const noteEl = els.find((el) => el.dataset.carrierWaitNote === '1' && el.textContent === NOTE);
  const nastyEl = els.find((el) => String(el.textContent).includes(nasty));
  const endBtn = els.find((el) => el.textContent === 'End anyway');
  endBtn?.onclick?.({ preventDefault() {}, key: 'Enter' });
  const proceeded = await pending;
  globalThis.document = prev;
  check('the added sentence and the sea-zone name are text, not HTML',
    proceeded === true
    && !!noteEl
    && noteEl.innerHTML === ''
    && !!nastyEl
    && nastyEl.innerHTML === ''
    && !String(nastyEl.innerHTML).includes('onerror'));
}

console.log('=== AI ===');
{
  const gs = makeGs();
  gs.players[0].isAI = true;
  gs.players[0].aiDifficulty = 'easy';
  buyCarrier(gs);
  gs.units['East US Sea Zone'] = [{ type: 'fighter', quantity: 1, owner: 'usa' }];
  const ai = new AIController();
  ai.gameState = gs;
  ai.unitDefs = unitDefs;
  ai.skipMode = true;
  ai._delay = async () => {};
  let crashed = null;
  let steps = 0;
  try {
    while (gs.currentPlayer?.id === 'usa' && gs.phase === GAME_PHASES.PLAYING && steps < 8) {
      await ai._processAITurn(null, gs.currentPlayer);
      steps += 1;
    }
  } catch (err) {
    crashed = err;
  }
  const negative = Object.values(gs.units).some((stacks) => (
    (stacks || []).some((unit) => (Number(unit?.quantity) || 0) < 0)
  ));
  check('AI with a carrier purchase finishes the turn',
    !crashed && gs.currentPlayer?.id !== 'usa' && !negative,
    crashed?.stack || `${gs.phase} ${gs.turnPhase} steps=${steps}`);
}

console.log('=== move into the sea ===');
{
  const fly = makeGs();
  buyCarrier(fly);
  fly.units['East US'].push({ type: 'fighter', quantity: 1, owner: 'usa' });
  const moved = fly.moveUnits('East US', 'East US Sea Zone', [{ type: 'fighter', quantity: 1 }], unitDefs);
  check('NCM move into the empty factory sea zone is accepted',
    moved.success === true && loose(fly, 'East US Sea Zone', 'fighter') === 1, moved);
  fly.nextPhase();
  check('that fighter is marked and still there in Mobilize',
    fly.turnPhase === TURN_PHASES.MOBILIZE
    && loose(fly, 'East US Sea Zone', 'fighter') === 1
    && (fly.units['East US Sea Zone'] || []).some((unit) => unit.type === 'fighter' && unit.carrierWait));
  fly.mobilizeUnit('carrier', 'East US Sea Zone', unitDefs);
  fly.nextPhase();
  check('the fighter that flew there survives on the placed carrier',
    aboard(fly, 'East US Sea Zone', 'fighter') === 1
    && mobilizeLoss(fly).length === 0);

  const tac = makeGs();
  buyCarrier(tac);
  tac.gameOptions = { tacticalBombers: true };
  tac.units['East US'].push({ type: 'tacticalBomber', quantity: 1, owner: 'usa' });
  const tacMove = tac.moveUnits('East US', 'East US Sea Zone', [{ type: 'tacticalBomber', quantity: 1 }], unitDefs);
  check('a tactical bomber can make the same Non-Combat move',
    tacMove.success === true && loose(tac, 'East US Sea Zone', 'tacticalBomber') === 1, tacMove);

  const partial = makeGs();
  buyCarrier(partial);
  partial.units['East US'].push({ type: 'fighter', quantity: 3, owner: 'usa' });
  partial.units['East US Sea Zone'] = [{
    type: 'carrier', quantity: 1, owner: 'usa', id: 'old', aircraft: [{ type: 'fighter', owner: 'usa' }],
  }];
  const three = partial.moveUnits('East US', 'East US Sea Zone', [{ type: 'fighter', quantity: 3 }], unitDefs);
  check('three fighters may enter a sea zone whose carrier has one free slot',
    three.success === true
    && loose(partial, 'East US', 'fighter') === 1
    && loose(partial, 'East US Sea Zone', 'fighter') === 3, three);

  const bare = makeGs();
  bare.units['East US'].push({ type: 'fighter', quantity: 1, owner: 'usa' });
  const noBuy = bare.moveUnits('East US', 'East US Sea Zone', [{ type: 'fighter', quantity: 1 }], unitDefs);
  check('no carrier bought: the sea move is still refused',
    noBuy.success === false && noBuy.error === 'Not enough carrier capacity for aircraft', noBuy);

  const far = makeGs();
  buyCarrier(far);
  far.territories.push({ name: 'Inland', isWater: false, connections: ['Far Sea'] });
  far.territoryByName.Inland = far.territories[far.territories.length - 1];
  far.territories.push({ name: 'Far Sea', isWater: true, connections: ['Inland'] });
  far.territoryByName['Far Sea'] = far.territories[far.territories.length - 1];
  far.territoryState.Inland = { owner: 'usa' };
  far.units.Inland = [{ type: 'fighter', quantity: 1, owner: 'usa' }];
  const farMove = far.moveUnits('Inland', 'Far Sea', [{ type: 'fighter', quantity: 1 }], unitDefs);
  check('a sea zone that is not next to the factory still refuses the move',
    farMove.success === false && farMove.error === 'Not enough carrier capacity for aircraft', farMove);

  const bomb = makeGs();
  buyCarrier(bomb);
  bomb.units['East US'].push({ type: 'bomber', quantity: 1, owner: 'usa' });
  const bombMove = bomb.moveUnits('East US', 'East US Sea Zone', [{ type: 'bomber', quantity: 1 }], unitDefs);
  check('a bomber is still refused',
    bombMove.success === false && bombMove.error === 'Aircraft cannot land on water without a carrier', bombMove);

  const combat = makeGs();
  buyCarrier(combat);
  combat.turnPhase = TURN_PHASES.COMBAT_MOVE;
  combat.units['East US'].push({ type: 'fighter', quantity: 1, owner: 'usa' });
  const combatMove = combat.moveUnits('East US', 'East US Sea Zone', [{ type: 'fighter', quantity: 1 }], unitDefs);
  check('Combat Move into an empty sea zone is still refused',
    combatMove.success === false && combatMove.error === 'Not enough carrier capacity for aircraft', combatMove);

  const full = makeGs();
  buyCarrier(full);
  full.factoryDamage = { 'East US': 20 };
  full.units['East US'].push({ type: 'fighter', quantity: 1, owner: 'usa' });
  full.units['East US Sea Zone'] = [{ type: 'fighter', quantity: 1, owner: 'usa', id: 'stuck' }];
  const fullMove = full.moveUnits('East US', 'East US Sea Zone', [{ type: 'fighter', quantity: 1 }], unitDefs);
  full.nextPhase();
  check('a factory with no production left does not qualify its sea zone',
    fullMove.success === false
    && fullMove.error === 'Not enough carrier capacity for aircraft'
    && loose(full, 'East US Sea Zone', 'fighter') === 0, fullMove);

  const other = makeGs();
  other.pendingPurchases = [{ type: 'carrier', quantity: 1, owner: 'ger', cost: 14 }];
  other.units['East US'].push({ type: 'fighter', quantity: 1, owner: 'usa' });
  const otherMove = other.moveUnits('East US', 'East US Sea Zone', [{ type: 'fighter', quantity: 1 }], unitDefs);
  check('another player\'s pending carrier does not open the move',
    otherMove.success === false && otherMove.error === 'Not enough carrier capacity for aircraft', otherMove);
}

if (failures) {
  console.error(`\n${failures} failed`);
  process.exit(1);
}
console.log('\nAll unified.94 carrier-wait checks passed');

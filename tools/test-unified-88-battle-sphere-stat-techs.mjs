// V2.81.57-unified.88 — Battle Sphere stat techs.
// Run: node tools/test-unified-88-battle-sphere-stat-techs.mjs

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
if (typeof globalThis.document === 'undefined') {
  const el = () => ({
    classList: { add() {}, remove() {}, toggle() {}, contains() { return false; } },
    style: {},
    appendChild() {},
    setAttribute() {},
    addEventListener() {},
    querySelector() { return null; },
    querySelectorAll() { return []; },
    innerHTML: '',
  });
  globalThis.document = {
    createElement: el,
    getElementById() { return null; },
    querySelector() { return null; },
    querySelectorAll() { return []; },
    body: el(),
    documentElement: el(),
  };
}

const { GAME_VERSION, SCHEMA_VERSION } = await import(pathToFileURL(join(root, 'src/version.js')));
const { GameState, GAME_PHASES, TURN_PHASES, TECHNOLOGIES } = await import(pathToFileURL(join(root, 'src/state/gameState.js')));
const {
  BATTLE_SPHERE_GROUPS,
  battleSphereResearchIds,
} = await import(pathToFileURL(join(root, 'src/state/battleSphere.js')));
const { researchableTechIds, resolveTechInfo } = await import(pathToFileURL(join(root, 'src/state/radioDeception.js')));
const {
  ADVANCED_ARTILLERY,
  ADVANCED_NAVAL_RANGE,
  BATTLE_SPHERE_STAT_TECH,
  EXPANDED_CARRIERS,
  MOBILE_ARTILLERY,
  artillerySupportPerGun,
  unitMoveRange,
} = await import(pathToFileURL(join(root, 'src/state/techStats.js')));
const { carrierCapacity } = await import(pathToFileURL(join(root, 'src/state/carrierPlacement.js')));
const { rollCombatSide, battleBoardStat, formatBattleBoardStat } = await import(pathToFileURL(join(root, 'src/state/combatRoll.js')));
const { CombatUI, formatAttackerCombatLine } = await import(pathToFileURL(join(root, 'src/ui/combatUI.js')));
const { addMovedAirToTerritory } = await import(pathToFileURL(join(root, 'src/state/airLanding.js')));
const { listIllegalAir } = await import(pathToFileURL(join(root, 'src/state/ncmAirCheck.js')));
const { sharedMoveDestinations } = await import(pathToFileURL(join(root, 'src/state/combatMoveEligibility.js')));
const { AIController } = await import(pathToFileURL(join(root, 'src/ai/aiController.js')));

const unitDefs = JSON.parse(readFileSync(join(root, 'data/units.json'), 'utf8'));
const FOUR = [ADVANCED_NAVAL_RANGE, EXPANDED_CARRIERS, ADVANCED_ARTILLERY, MOBILE_ARTILLERY];
const NAVAL = ['transport', 'submarine', 'destroyer', 'cruiser', 'battleship', 'carrier'];

let failures = 0;
const check = (label, cond, extra) => {
  if (!cond) {
    failures += 1;
    console.error('FAIL:', label, extra === undefined ? '' : extra);
  } else console.log('ok  :', label);
};

function readJson(rel) {
  return JSON.parse(readFileSync(join(root, rel), 'utf8'));
}

function quiet(gs) {
  gs._notify = () => {};
  gs.autoSave = () => {};
}

function playState(territories, { techs = [], phase = TURN_PHASES.NON_COMBAT_MOVE, options = {} } = {}) {
  const gs = new GameState({ risk: { factions: [] } }, territories, []);
  gs.players = [
    { id: 'usa', name: 'Bastion <i>', isAI: false },
    { id: 'ger', name: 'Germany', isAI: true },
  ];
  gs.currentPlayerIndex = 0;
  gs.phase = GAME_PHASES.PLAYING;
  gs.turnPhase = phase;
  gs.round = 2;
  gs.playerState = {
    usa: { ipcs: 40, hasPlacedCapital: true, capitalTerritory: 'Home' },
    ger: { ipcs: 20, hasPlacedCapital: true, capitalTerritory: 'Berlin' },
  };
  gs.playerTechs = {
    usa: { techTokens: 0, unlockedTechs: techs.slice() },
    ger: { techTokens: 0, unlockedTechs: [] },
  };
  gs.gameOptions = { techSet: 'battleSphere', chooseTechnology: false, ...options };
  gs.territoryState = {};
  for (const row of territories) {
    gs.territoryState[row.name] = { owner: row.owner || null };
  }
  gs.units = {};
  for (const row of territories) gs.units[row.name] = [];
  quiet(gs);
  return gs;
}

function seaChain() {
  const names = ['S0', 'S1', 'S2', 'S3', 'S4'];
  return names.map((name, i) => ({
    name,
    isWater: true,
    connections: [names[i - 1], names[i + 1]].filter(Boolean),
    owner: null,
  }));
}

function landChain() {
  return [
    { name: 'Home', isWater: false, connections: ['Mid'], owner: 'usa' },
    { name: 'Mid', isWater: false, connections: ['Home', 'Far'], owner: 'usa' },
    { name: 'Far', isWater: false, connections: ['Mid', 'Beyond', 'Gap'], owner: 'ger' },
    { name: 'Beyond', isWater: false, connections: ['Far'], owner: 'ger' },
    { name: 'Gap', isWater: false, connections: ['Home', 'Past'], owner: 'ger' },
    { name: 'Past', isWater: false, connections: ['Gap'], owner: 'ger' },
  ].map((row) => {
    if (row.name === 'Home') row.connections = ['Mid', 'Gap'];
    return row;
  });
}

console.log('=== stamp and groups ===');
{
  const html = readFileSync(join(root, 'index.html'), 'utf8');
  const versionFile = readFileSync(join(root, 'src/version.js'), 'utf8');
  check('display stamp is this release or later than .88', stampAtLeast(GAME_VERSION, 'V2.81.57-unified.88'));
  check('schema stays 12', SCHEMA_VERSION === 12);
  check('index.html pins match the display stamp', [
    `name="tr-game-version" content="${GAME_VERSION}"`,
    `window.__TR_GAME_VERSION = '${GAME_VERSION}'`,
    `var LOCKED = '${GAME_VERSION}'`,
    `style.css?v=${GAME_VERSION}`,
    `src/main.js?v=${GAME_VERSION}`,
  ].every((pin) => html.includes(pin)) && htmlStampAtLeast(html, 'V2.81.57-unified.88'));
  check('no .87 pin remains in index or version',
    !html.includes('unified.87') && !versionFile.includes('unified.87'));
  const byId = Object.fromEntries(BATTLE_SPHERE_GROUPS.map((group) => [group.id, group.techIds.slice()]));
  check('Air lists Paratroopers',
    JSON.stringify(byId.air) === JSON.stringify(['longRangeAircraft', 'jets', 'heavyBombers', 'radar', 'paratroopers']));
  check('Naval is Super Subs, Advanced Naval Range, Expanded Carriers, and Large Transports',
    JSON.stringify(byId.naval) === JSON.stringify(['superSubs', 'advancedNavalRange', 'cruiserTransports', 'expandedCarriers', 'largeTransports']));
  check('Land is Advanced Artillery, Mobile Artillery, and Partisans',
    JSON.stringify(byId.land) === JSON.stringify(['advancedArtillery', 'mobileArtillery', 'partisans']));
  check('Economy is Industrial Technology plus the economy techs',
    JSON.stringify(byId.economy) === JSON.stringify([
      'industrialTech', 'warBonds', 'increasedProduction', 'cityState', 'convoyBlockades', 'industrialEspionage',
    ]));
  const live = battleSphereResearchIds();
  check('Paratroopers, Partisans, and Cruiser Transports are live',
    live.includes('paratroopers')
    && live.includes('partisans')
    && live.includes('cruiserTransports'));
  const sphereIds = researchableTechIds(Object.keys(TECHNOLOGIES), { techSet: 'battleSphere' });
  check('Battle Sphere research includes the four new techs',
    FOUR.every((id) => sphereIds.includes(id)) && sphereIds.length === live.length);
  const classicIds = researchableTechIds(Object.keys(TECHNOLOGIES), { techSet: 'classic' });
  const expandedIds = researchableTechIds(Object.keys(TECHNOLOGIES), { techSet: 'expanded' });
  check('Classic and Expanded do not offer the four techs',
    FOUR.every((id) => !classicIds.includes(id) && !expandedIds.includes(id))
    && expandedIds.includes('wasserfall')
    && classicIds.includes('superSubs'));
  check('each new tech has a one-line description', FOUR.every((id) => {
    const info = resolveTechInfo(id, TECHNOLOGIES, { techSet: 'battleSphere' });
    return info?.name && info.description && !info.description.includes('\n') && !/[<>]/.test(info.description);
  }));
  check('Classic does not resolve the new tech rows',
    resolveTechInfo(ADVANCED_NAVAL_RANGE, TECHNOLOGIES, { techSet: 'classic' }) == null);
}

console.log('=== naval range ===');
{
  const territories = seaChain();
  for (const type of NAVAL) {
    const plain = playState(territories, { techs: [] });
    plain.units.S0 = [{ type, quantity: 1, owner: 'usa' }];
    const boosted = playState(territories, { techs: [ADVANCED_NAVAL_RANGE] });
    boosted.units.S0 = [{ type, quantity: 1, owner: 'usa' }];
    const base = unitDefs[type].movement;
    check(`${type} base move is unchanged without the tech`,
      unitMoveRange(plain, 'usa', type, unitDefs[type]) === base);
    check(`${type} gains +1 with Advanced Naval Range`,
      unitMoveRange(boosted, 'usa', type, unitDefs[type]) === base + 1);
    const far = boosted.moveUnits('S0', 'S3', [{ type, quantity: 1 }], unitDefs);
    const tooFar = playState(territories, { techs: [ADVANCED_NAVAL_RANGE] });
    tooFar.units.S0 = [{ type, quantity: 1, owner: 'usa' }];
    const over = tooFar.moveUnits('S0', 'S4', [{ type, quantity: 1 }], unitDefs);
    const denied = plain.moveUnits('S0', 'S3', [{ type, quantity: 1 }], unitDefs);
    check(`${type} can move the extra sea zone and not one past it`,
      far.success === true && over.success === false && denied.success === false,
      { far: far.error, over: over.error, denied: denied.error });
  }
  const lit = playState(seaChain(), { techs: [ADVANCED_NAVAL_RANGE], phase: TURN_PHASES.COMBAT_MOVE });
  lit.units.S0 = [{ type: 'destroyer', quantity: 1, owner: 'usa' }];
  const names = sharedMoveDestinations(lit, 'S0', { destroyer: 1 }, unitDefs).map((row) => row.name);
  check('the move highlight includes the extra sea zone',
    names.includes('S3') && !names.includes('S4'), names);
  const dark = playState(seaChain(), { techs: [], phase: TURN_PHASES.COMBAT_MOVE });
  dark.units.S0 = [{ type: 'destroyer', quantity: 1, owner: 'usa' }];
  const baseNames = sharedMoveDestinations(dark, 'S0', { destroyer: 1 }, unitDefs).map((row) => row.name);
  check('without the tech the highlight stops at the base move',
    baseNames.includes('S2') && !baseNames.includes('S3'), baseNames);
}

console.log('=== mobile artillery ===');
{
  const territories = landChain();
  const withTech = [MOBILE_ARTILLERY];
  for (const type of ['artillery', 'aaGun']) {
    check(`${type} stays at 1 without Mobile Artillery`,
      unitMoveRange(playState(territories), 'usa', type, unitDefs[type]) === 1);
    check(`${type} moves 2 with Mobile Artillery`,
      unitMoveRange(playState(territories, { techs: withTech }), 'usa', type, unitDefs[type]) === 2);
  }
  const combat = playState(territories, { techs: withTech, phase: TURN_PHASES.COMBAT_MOVE });
  combat.units.Home = [{ type: 'artillery', quantity: 1, owner: 'usa' }];
  combat.units.Far = [{ type: 'infantry', quantity: 1, owner: 'ger' }];
  const attacked = combat.moveUnits('Home', 'Far', [{ type: 'artillery', quantity: 1 }], unitDefs);
  check('artillery can attack two territories away', attacked.success === true, attacked.error);
  const stopped = playState(territories, { techs: [], phase: TURN_PHASES.COMBAT_MOVE });
  stopped.units.Home = [{ type: 'artillery', quantity: 1, owner: 'usa' }];
  stopped.units.Far = [{ type: 'infantry', quantity: 1, owner: 'ger' }];
  const noTech = stopped.moveUnits('Home', 'Far', [{ type: 'artillery', quantity: 1 }], unitDefs);
  check('without the tech artillery stays at one territory', noTech.success === false);
  const blitz = playState(territories, { techs: withTech, phase: TURN_PHASES.COMBAT_MOVE });
  blitz.units.Home = [{ type: 'artillery', quantity: 1, owner: 'usa' }];
  const through = blitz.moveUnits('Home', 'Past', [{ type: 'artillery', quantity: 1 }], unitDefs);
  check('artillery does not blitz through an empty enemy territory', through.success === false, through.error);
  const aaCombat = playState(territories, { techs: withTech, phase: TURN_PHASES.COMBAT_MOVE });
  aaCombat.units.Home = [{ type: 'aaGun', quantity: 1, owner: 'usa' }];
  const aaDenied = aaCombat.moveUnits('Home', 'Mid', [{ type: 'aaGun', quantity: 1 }], unitDefs);
  check('AA guns still cannot move in combat', aaDenied.success === false);
  const aaMove = playState(territories, { techs: withTech, phase: TURN_PHASES.NON_COMBAT_MOVE });
  aaMove.territoryState.Far.owner = 'usa';
  aaMove.units.Home = [{ type: 'aaGun', quantity: 1, owner: 'usa' }];
  const aaOk = aaMove.moveUnits('Home', 'Far', [{ type: 'aaGun', quantity: 1 }], unitDefs);
  check('AA guns move 2 in non-combat', aaOk.success === true, aaOk.error);
  const aaFar = playState(territories, { techs: withTech, phase: TURN_PHASES.NON_COMBAT_MOVE });
  aaFar.territoryState.Beyond.owner = 'usa';
  aaFar.territoryState.Far.owner = 'usa';
  aaFar.units.Home = [{ type: 'aaGun', quantity: 1, owner: 'usa' }];
  const aaOver = aaFar.moveUnits('Home', 'Beyond', [{ type: 'aaGun', quantity: 1 }], unitDefs);
  check('AA guns do not move 3', aaOver.success === false);
}

console.log('=== expanded carriers ===');
{
  const territories = [
    { name: 'Coast', isWater: false, connections: ['S0'], owner: 'usa' },
    { name: 'S0', isWater: true, connections: ['Coast'], owner: null },
  ];
  function embark(techs, quantity, already = 0) {
    const gs = playState(territories, { techs });
    gs.units.Coast = [{ type: 'fighter', quantity, owner: 'usa' }];
    gs.units.S0 = [{
      type: 'carrier',
      quantity: 1,
      owner: 'usa',
      id: 'cv1',
      aircraft: Array.from({ length: already }, () => ({ type: 'fighter', owner: 'usa' })),
    }];
    const moved = gs.moveUnits('Coast', 'S0', [{ type: 'fighter', quantity }], unitDefs);
    const aboard = (gs.units.S0 || []).find((unit) => unit.type === 'carrier')?.aircraft?.length || 0;
    return { moved, aboard, capacity: carrierCapacity(unitDefs, gs, 'usa') };
  }
  const three = embark([EXPANDED_CARRIERS], 3);
  check('a carrier accepts 3 fighters when the owner has Expanded Carriers',
    three.capacity === 3 && three.moved.success === true && three.aboard === 3, three);
  const refused = embark([], 3);
  check('the same carrier refuses a 3rd fighter without the tech',
    refused.capacity === 2 && refused.moved.success === false && refused.aboard === 0, refused);
  const third = embark([EXPANDED_CARRIERS], 1, 2);
  check('landing a 3rd fighter on a carrier that already holds 2 succeeds',
    third.moved.success === true && third.aboard === 3, third);
  const fourth = embark([EXPANDED_CARRIERS], 1, 3);
  check('a 4th fighter is refused', fourth.moved.success === false && fourth.aboard === 3, fourth);
  const classicCap = playState(territories, { techs: [], options: { techSet: 'classic' } });
  check('Classic carrier capacity stays 2', carrierCapacity(unitDefs, classicCap, 'usa') === 2);

  const landed = playState(territories, { techs: [EXPANDED_CARRIERS] });
  landed.units.Coast = [{ type: 'fighter', quantity: 1, owner: 'usa' }];
  landed.units.S0 = [{
    type: 'carrier', quantity: 1, owner: 'usa', id: 'cv2',
    aircraft: [
      { type: 'fighter', owner: 'usa' },
      { type: 'tacticalBomber', owner: 'usa' },
    ],
  }];
  const onto = landed.landOnCarrier('S0', 0, 'fighter', 'Coast', unitDefs);
  const hull = (landed.units.S0 || []).find((unit) => unit.id === 'cv2');
  check('landOnCarrier accepts the 3rd aircraft, counting a tactical bomber',
    onto.success === true && hull.aircraft.length === 3, onto);
  const noRoom = landed.landOnCarrier('S0', 0, 'fighter', 'Coast', unitDefs);
  check('landOnCarrier refuses a 4th', noRoom.success === false && hull.aircraft.length === 3, noRoom);
}

console.log('=== advanced artillery ===');
{
  function needs(techs, units, type = 'attack') {
    const gs = playState([{ name: 'Home', isWater: false, connections: [], owner: 'usa' }], { techs });
    const rolled = rollCombatSide({
      units,
      type,
      unitDefs,
      gameState: gs,
      applyInfantry: type === 'attack',
      rollDie: () => 6,
      seatOwner: 'usa',
    });
    return rolled.rolls.filter((row) => row.unit === 'infantry').map((row) => (
      type === 'attack' ? row.attackValue : row.defenseValue
    ));
  }
  const two = needs([ADVANCED_ARTILLERY], [
    { type: 'artillery', quantity: 1, owner: 'usa' },
    { type: 'infantry', quantity: 2, owner: 'usa' },
  ]);
  const three = needs([ADVANCED_ARTILLERY], [
    { type: 'artillery', quantity: 1, owner: 'usa' },
    { type: 'infantry', quantity: 3, owner: 'usa' },
  ]);
  const all = needs([ADVANCED_ARTILLERY], [
    { type: 'artillery', quantity: 2, owner: 'usa' },
    { type: 'infantry', quantity: 3, owner: 'usa' },
  ]);
  const plain = needs([], [
    { type: 'artillery', quantity: 1, owner: 'usa' },
    { type: 'infantry', quantity: 2, owner: 'usa' },
  ]);
  const defense = needs([ADVANCED_ARTILLERY], [
    { type: 'artillery', quantity: 1, owner: 'usa' },
    { type: 'infantry', quantity: 2, owner: 'usa' },
  ], 'defense');
  check('1 artillery supports 2 infantry', JSON.stringify(two) === JSON.stringify([2, 2]), two);
  check('1 artillery supports exactly 2 of 3 infantry',
    three.filter((n) => n === 2).length === 2 && three.filter((n) => n === 1).length === 1, three);
  check('2 artillery support 3 infantry', JSON.stringify(all) === JSON.stringify([2, 2, 2]), all);
  check('without the tech 1 artillery supports 1',
    JSON.stringify(plain) === JSON.stringify([2, 1]), plain);
  check('defence is unchanged', JSON.stringify(defense) === JSON.stringify([2, 2]), defense);
  check('support per gun is 2 only for the owner',
    artillerySupportPerGun({ hasTech: (id, tech) => id === 'usa' && tech === ADVANCED_ARTILLERY }, 'usa') === 2
    && artillerySupportPerGun({ hasTech: () => false }, 'usa') === 1);

  const gs = playState([{ name: 'Home', isWater: false, connections: [], owner: 'usa' }], {
    techs: [ADVANCED_ARTILLERY],
  });
  const attackers = [
    { type: 'infantry', quantity: 2, owner: 'usa' },
    { type: 'artillery', quantity: 1, owner: 'usa' },
  ];
  const line = formatAttackerCombatLine(attackers, {
    enabled: false,
    perGun: artillerySupportPerGun(gs, 'usa'),
    statFor: (type, flags) => formatBattleBoardStat(battleBoardStat({
      unitType: type,
      side: 'attack',
      unitDefs,
      owner: 'usa',
      gameState: gs,
      supported: !!flags.supported,
    })),
  });
  check('the odds label shows both infantry at attack 2',
    line.includes('2 infantry A2') && line.includes('1 artillery A2') && !line.includes('1 infantry A1'),
    line);
  const shown = battleBoardStat({
    unitType: 'infantry', side: 'attack', unitDefs, owner: 'usa', gameState: gs, supported: true,
  });
  check('the battle board stat for supported infantry is 2', shown.value === 2 && formatBattleBoardStat(shown) === 'A2');
}

function forceHtml(gs, attackers, defenders, { dice = null } = {}) {
  const ui = Object.create(CombatUI.prototype);
  ui.gameState = gs;
  ui.unitDefs = unitDefs;
  ui.combatState = {
    attackers,
    defenders,
    phase: dice ? 'selectCasualties' : 'ready',
  };
  ui.lastRolls = dice;
  ui.currentTerritory = 'Home';
  const usa = { id: 'usa', name: 'Usa', color: '#c00' };
  const ger = { id: 'ger', name: 'Ger', color: '#333' };
  return ui._renderExpandedForces(attackers, defenders, usa, ger);
}

function phoneOdds(gs, attackers, defenders) {
  const ui = Object.create(CombatUI.prototype);
  ui.gameState = gs;
  ui.unitDefs = unitDefs;
  ui.combatState = { attackers, defenders, phase: 'ready' };
  ui.currentTerritory = 'Home';
  ui.phoneCombatDetailSide = null;
  ui._calculateProbability = () => 50;
  ui._getTotalUnits = (units) => (units || []).reduce((sum, unit) => sum + (Number(unit.quantity) || 0), 0);
  ui._currentTerritoryIsWater = () => false;
  return ui._renderPhoneCombatSummary(
    { id: 'usa', name: 'Usa', color: '#c00' },
    { id: 'ger', name: 'Ger', color: '#333' },
    'ready',
    null,
  );
}

function artilleryOnBoard(html) {
  let guns = 0;
  for (const row of String(html).split('combat-unit-row').slice(1)) {
    const qty = row.match(/combat-unit-qty">([^<]+)</);
    const type = row.match(/combat-type-name">([^<]+)</);
    if (!qty || !type) continue;
    if (type[1].includes('Inf + Art')) {
      const parts = qty[1].split('+').map((part) => Number(part.trim()));
      guns += parts[1] || 0;
    } else if (/artillery/i.test(type[1])) {
      guns += Number(qty[1]) || 0;
    }
  }
  return guns;
}

console.log('=== battle board keeps every artillery ===');
{
  const classic = playState([{ name: 'Home', isWater: false, connections: [], owner: 'usa' }], {
    techs: [],
    options: { techSet: 'classic', mechanizedInfantry: true },
  });
  const mix = [
    { type: 'artillery', quantity: 2, owner: 'usa' },
    { type: 'infantry', quantity: 1, owner: 'usa' },
    { type: 'mechanizedInfantry', quantity: 1, owner: 'usa' },
  ];
  const defenders = [{ type: 'infantry', quantity: 1, owner: 'ger' }];
  const dice = {
    attackRolls: [
      { unitType: 'artillery', attackValue: 2, roll: 3, hit: false },
      { unitType: 'artillery', attackValue: 2, roll: 1, hit: true },
    ],
    defenseRolls: [],
  };
  const mixed = forceHtml(classic, mix, defenders, { dice });
  check('classic mech mix still shows both artillery',
    artilleryOnBoard(mixed) === 2
    && mixed.includes('1 + 1')
    && mixed.includes('Mech infantry 2 (supported)')
    && mixed.includes('artillery (unpaired)')
    && (mixed.match(/die-mini/g) || []).length === 2,
    mixed);
  const oneGun = forceHtml(classic, [
    { type: 'artillery', quantity: 1, owner: 'usa' },
    { type: 'infantry', quantity: 2, owner: 'usa' },
  ], defenders);
  check('classic 1 artillery and 2 infantry stays 1 + 1',
    oneGun.includes('1 + 1') && !oneGun.includes('2 + 1') && artilleryOnBoard(oneGun) === 1);
  const twoGuns = forceHtml(classic, [
    { type: 'artillery', quantity: 2, owner: 'usa' },
    { type: 'infantry', quantity: 1, owner: 'usa' },
  ], defenders);
  check('classic 2 artillery and 1 infantry keeps the spare gun',
    twoGuns.includes('1 + 1') && artilleryOnBoard(twoGuns) === 2 && twoGuns.includes('artillery (unpaired)'));

  const sphere = playState([{ name: 'Home', isWater: false, connections: [], owner: 'usa' }], {
    techs: [ADVANCED_ARTILLERY],
  });
  const boosted = forceHtml(sphere, [
    { type: 'artillery', quantity: 1, owner: 'usa' },
    { type: 'infantry', quantity: 2, owner: 'usa' },
  ], defenders);
  check('Advanced Artillery board shows 2 infantry on 1 gun at A2',
    boosted.includes('2 + 1') && boosted.includes('>A2<') && artilleryOnBoard(boosted) === 1);
  const third = forceHtml(sphere, [
    { type: 'artillery', quantity: 1, owner: 'usa' },
    { type: 'infantry', quantity: 3, owner: 'usa' },
  ], []);
  check('the third infantry stays at A1 on the board',
    third.includes('2 + 1') && third.includes('infantry (unpaired)') && third.includes('>A1<'));
  const odds = phoneOdds(sphere, [
    { type: 'infantry', quantity: 2, owner: 'usa' },
    { type: 'artillery', quantity: 1, owner: 'usa' },
  ], defenders);
  check('the phone odds line uses two-per-gun support',
    odds.includes('2 infantry A2') && odds.includes('1 artillery A2') && !odds.includes('1 infantry A1'),
    odds);
}

console.log('=== range and capacity stay on the owner ===');
{
  const moved = playState(landChain(), { techs: [MOBILE_ARTILLERY] });
  check('Mobile Artillery does not change infantry movement',
    unitMoveRange(moved, 'usa', 'infantry', unitDefs.infantry) === 1);
  check('Mobile Artillery does not change armour movement',
    unitMoveRange(moved, 'usa', 'armour', unitDefs.armour) === unitDefs.armour.movement);

  const host = playState([
    { name: 'Sea', isWater: true, connections: [], owner: null },
  ], { techs: [EXPANDED_CARRIERS] });
  host.areAllies = () => true;
  host.currentPlayerIndex = 1;
  const aboard = {
    Sea: [{
      type: 'carrier',
      id: 'cv-ally',
      owner: 'usa',
      quantity: 1,
      aircraft: [
        { type: 'fighter', owner: 'ger' },
        { type: 'fighter', owner: 'ger' },
      ],
    }],
  };
  const landed = addMovedAirToTerritory(aboard, {
    destination: 'Sea',
    type: 'fighter',
    owner: 'ger',
    quantity: 1,
    destIsWater: true,
    unitDefs,
    gameState: host,
  });
  const hull = aboard.Sea.find((unit) => unit.type === 'carrier');
  check('post-combat landing puts a 3rd fighter on the tech holder hull',
    landed === 1 && hull.aircraft.length === 3, { landed, aboard: hull.aircraft.length });

  const guestHull = {
    Sea: [{
      type: 'carrier',
      id: 'cv-guest',
      owner: 'ger',
      quantity: 1,
      aircraft: [
        { type: 'fighter', owner: 'usa' },
        { type: 'fighter', owner: 'usa' },
      ],
    }],
  };
  host.currentPlayerIndex = 0;
  const refused = addMovedAirToTerritory(guestHull, {
    destination: 'Sea',
    type: 'fighter',
    owner: 'usa',
    quantity: 1,
    destIsWater: true,
    unitDefs,
    gameState: host,
  });
  check('an allied hull without the tech still refuses a 3rd fighter',
    refused === 0 && guestHull.Sea[0].aircraft.length === 2, refused);

  const loose = {
    hasTech(id, tech) { return id === 'usa' && tech === EXPANDED_CARRIERS; },
    areAllies() { return true; },
    territoryByName: { Sea: { isWater: true } },
    units: {
      Sea: [
        { type: 'carrier', id: 'cv-loose', owner: 'usa', quantity: 1, aircraft: [] },
        { type: 'fighter', owner: 'ger', quantity: 3 },
      ],
    },
  };
  const over = listIllegalAir(loose, unitDefs, 'ger');
  const dropped = over.filter((row) => row.type === 'fighter').reduce((sum, row) => sum + row.quantity, 0);
  check('three loose fighters fit a 3-slot allied hull', dropped === 0, over);
}

console.log('=== tech log ===');
{
  const gs = playState([{ name: 'Home', isWater: false, connections: [], owner: 'usa' }]);
  gs.turnPhase = TURN_PHASES.DEVELOP_TECH;
  gs.playerTechs.usa.techTokens = 1;
  gs.playerTechs.usa.techTokensByGroup = { air: 0, naval: 1, land: 0, economy: 0 };
  let i = 0;
  const script = [6, 2, 1, 3, 4, 5];
  gs._rollDie = () => script[i++] ?? 1;
  const rolled = gs.rollTechDice('usa', { groupId: 'naval' });
  check('the tech log uses the existing researched line',
    rolled.assigned?.[0] === ADVANCED_NAVAL_RANGE
    && gs.lastTechNotice?.[0] === `Bastion <i> researched ${BATTLE_SPHERE_STAT_TECH[ADVANCED_NAVAL_RANGE].name}`,
    gs.lastTechNotice);
}

console.log('=== AI turn ===');
{
  const setup = readJson('data/setup.json');
  const gs = new GameState(setup, readJson('data/territories.json'), readJson('data/continents.json'));
  const players = setup.risk.factions.slice(0, 2).map((faction) => ({
    ...faction,
    isAI: true,
    aiDifficulty: 'easy',
  }));
  gs.initGame('risk', players, {
    gameOptions: { techSet: 'battleSphere', chooseTechnology: false, garrisons: false },
  });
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
  for (const player of gs.players) {
    gs.playerTechs[player.id] = { techTokens: 0, unlockedTechs: FOUR.slice() };
    if (gs.playerState[player.id]) gs.playerState[player.id].ipcs = 12;
  }
  gs._rollDie = () => 1;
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
  check('AI with all four techs finishes the turn without throwing',
    !crashed && gs.currentPlayer?.id !== start, crashed?.stack || `${gs.phase} ${gs.turnPhase} steps=${steps}`);
  check('AI makes no illegal move', illegal.length === 0, illegal.slice(0, 8));
}

if (failures) {
  console.error(`\n${failures} failed`);
  process.exit(1);
}
console.log('\nAll unified.88 Battle Sphere stat tech checks passed');

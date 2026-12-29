// V2.81.57-unified.92 — Battle Sphere Paratroopers.
// Run: node tools/test-unified-92-battle-sphere-paratroopers.mjs

import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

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
    removeEventListener() {},
    querySelector() { return null; },
    querySelectorAll() { return []; },
    innerHTML: '',
    textContent: '',
    hidden: false,
  });
  globalThis.document = {
    createElement: el,
    getElementById() { return null; },
    querySelector() { return null; },
    querySelectorAll() { return []; },
    addEventListener() {},
    removeEventListener() {},
    body: el(),
    documentElement: el(),
  };
}

const { GAME_VERSION, SCHEMA_VERSION } = await import(pathToFileURL(join(root, 'src/version.js')));
const { GameState, GAME_PHASES, TURN_PHASES, TECHNOLOGIES } = await import(pathToFileURL(join(root, 'src/state/gameState.js')));
const { BATTLE_SPHERE_GROUPS, battleSphereResearchIds } = await import(pathToFileURL(join(root, 'src/state/battleSphere.js')));
const { researchableTechIds, resolveTechInfo } = await import(pathToFileURL(join(root, 'src/state/radioDeception.js')));
const { raidPromptApplies } = await import(pathToFileURL(join(root, 'src/state/strategicBombing.js')));
const { sharedMoveDestinations, combatMoveReachableDests } = await import(pathToFileURL(join(root, 'src/state/combatMoveEligibility.js')));
const { activeFlyoverShots } = await import(pathToFileURL(join(root, 'src/state/alwaysOnAa.js')));
const { dragMovementRoute } = await import(pathToFileURL(join(root, 'src/map/dragPath.js')));
const { AIController } = await import(pathToFileURL(join(root, 'src/ai/aiController.js')));
const { cleanParadropPaths, isHostileLand, paradropRetreatApplies } = await import(pathToFileURL(join(root, 'src/state/paratroopers.js')));
const { hasLegalAirLandingFrom } = await import(pathToFileURL(join(root, 'src/state/airLanding.js')));
const { CombatUI } = await import(pathToFileURL(join(root, 'src/ui/combatUI.js')));

const unitDefs = JSON.parse(readFileSync(join(root, 'data/units.json'), 'utf8'));
const STAMP = 'V2.81.57-unified.118';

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

const MAP = [
  { name: 'Home', isWater: false, connections: ['Mid', 'NearEnemy', 'FriendHold', 'S1'] },
  { name: 'Mid', isWater: false, connections: ['Home', 'Sea'] },
  { name: 'Sea', isWater: true, connections: ['Mid', 'Enemy', 'FarSea'] },
  { name: 'Enemy', isWater: false, connections: ['Sea', 'Past', 'FriendHold', 'AllyLand'] },
  { name: 'Past', isWater: false, connections: ['Enemy', 'Deep'] },
  { name: 'Deep', isWater: false, connections: ['Past'] },
  { name: 'FriendHold', isWater: false, connections: ['Home', 'Enemy'] },
  { name: 'AllyLand', isWater: false, connections: ['Enemy'] },
  { name: 'NearEnemy', isWater: false, connections: ['Home'] },
  { name: 'FarSea', isWater: true, connections: ['Sea', 'Distant'] },
  { name: 'Distant', isWater: false, connections: ['FarSea', 'Safe'] },
  { name: 'Safe', isWater: false, connections: ['Distant'] },
  { name: 'S1', isWater: true, connections: ['Home', 'S2'] },
  { name: 'S2', isWater: true, connections: ['S1', 'S3'] },
  { name: 'S3', isWater: true, connections: ['S2', 'S4'] },
  { name: 'S4', isWater: true, connections: ['S3', 'S5'] },
  { name: 'S5', isWater: true, connections: ['S4', 'S6'] },
  { name: 'S6', isWater: true, connections: ['S5', 'LraLand', 'Pad'] },
  { name: 'LraLand', isWater: false, connections: ['S6', 'Pad'] },
  { name: 'Pad', isWater: false, connections: ['S6', 'LraLand'] },
];

const FRIENDLY = ['Home', 'Mid', 'FriendHold', 'Safe', 'AllyLand', 'Pad'];
const GER = new Set(['NearEnemy', 'Enemy', 'Past', 'Deep', 'Distant', 'LraLand']);

function board({ techs = ['paratroopers'], techSet = 'battleSphere', ai = false } = {}) {
  const gs = new GameState({ risk: { factions: [] } }, MAP, []);
  quiet(gs);
  gs.players = [
    { id: 'usa', name: 'Bastion', isAI: ai, color: '#2244aa', alliance: 'allies' },
    { id: 'ger', name: 'Germany', isAI: false, color: '#882222', alliance: 'axis' },
    { id: 'uk', name: 'Britain', isAI: false, color: '#226622', alliance: 'allies' },
  ];
  gs.alliancesEnabled = true;
  gs.currentPlayerIndex = 0;
  gs.phase = GAME_PHASES.PLAYING;
  gs.turnPhase = TURN_PHASES.COMBAT_MOVE;
  gs.round = 2;
  gs.gameOptions = { techSet, chooseTechnology: false, landBridges: false };
  gs.playerState = {
    usa: { ipcs: 40, hasPlacedCapital: true, capitalTerritory: 'Home' },
    ger: { ipcs: 20, hasPlacedCapital: true, capitalTerritory: 'Enemy' },
    uk: { ipcs: 10, hasPlacedCapital: true, capitalTerritory: 'AllyLand' },
  };
  gs.playerTechs = {
    usa: { techTokens: 0, unlockedTechs: techs.slice() },
    ger: { techTokens: 0, unlockedTechs: [] },
    uk: { techTokens: 0, unlockedTechs: [] },
  };
  gs.territoryState = {};
  gs.units = {};
  for (const row of MAP) {
    let owner = null;
    if (!row.isWater) {
      if (GER.has(row.name)) owner = 'ger';
      else if (row.name === 'AllyLand') owner = 'uk';
      else owner = 'usa';
    }
    gs.territoryState[row.name] = {
      owner,
      isCapital: row.name === 'Home' || row.name === 'Enemy' || row.name === 'AllyLand',
    };
    gs.units[row.name] = [];
  }
  gs.unitDefs = unitDefs;
  gs._unitDefs = unitDefs;
  gs.turnEvents = [];
  gs.friendlyTerritoriesAtTurnStart = new Set(FRIENDLY);
  gs.factoriesAtTurnStart = new Set(['Home', 'Enemy']);
  gs.units.Home.push({ type: 'factory', quantity: 1, owner: 'usa' });
  gs.units.Enemy.push({ type: 'factory', quantity: 1, owner: 'ger' });
  return gs;
}

function put(gs, territory, type, quantity, owner, extra = {}) {
  gs.units[territory].push({ type, quantity, owner, ...extra });
}

function qty(gs, territory, type, owner) {
  return (gs.units[territory] || [])
    .filter((unit) => unit.type === type && unit.owner === owner)
    .reduce((sum, unit) => sum + (Number(unit.quantity) || 0), 0);
}

function flagged(gs, territory, type) {
  return (gs.units[territory] || []).find((unit) => unit.type === type && unit.owner === 'usa' && unit.paradropTurn);
}

console.log('=== stamp and group ===');
{
  const html = readFileSync(join(root, 'index.html'), 'utf8');
  const versionFile = readFileSync(join(root, 'src/version.js'), 'utf8');
  const source = readFileSync(join(root, 'src/state/battleSphere.js'), 'utf8');
  check('display stamp is V2.81.57-unified.118', GAME_VERSION === STAMP);
  check('schema stays 13', SCHEMA_VERSION === 13);
  check('index.html pins .97', [
    `name="tr-game-version" content="${STAMP}"`,
    `window.__TR_GAME_VERSION = '${STAMP}'`,
    `var LOCKED = '${STAMP}'`,
    `style.css?v=${STAMP}`,
    `style.css?v=${STAMP}`,
    `src/main.js?v=${STAMP}`,
  ].every((pin) => html.includes(pin)));
  check('no .91 pin remains', !html.includes('unified.91') && !versionFile.includes('unified.91'));
  const byId = Object.fromEntries(BATTLE_SPHERE_GROUPS.map((group) => [group.id, group.techIds.slice()]));
  check('Air lists Paratroopers', byId.air.includes('paratroopers')
    && byId.air.indexOf('paratroopers') === byId.air.length - 1);
  check('Partisans and Cruiser Transports are live',
    /'cruiserTransports'/.test(source) && !/\/\/ 'cruiserTransports'/.test(source)
    && !/\/\/ 'partisans'/.test(source)
    && /'partisans'/.test(source)
    && byId.naval.includes('cruiserTransports') && byId.land.includes('partisans'));
  const live = battleSphereResearchIds();
  check('live research includes Paratroopers, Partisans, and Cruiser Transports',
    live.includes('paratroopers') && live.includes('partisans') && live.includes('cruiserTransports'));
  const sphere = researchableTechIds(Object.keys(TECHNOLOGIES), { techSet: 'battleSphere' });
  const classic = researchableTechIds(Object.keys(TECHNOLOGIES), { techSet: 'classic' });
  const expanded = researchableTechIds(Object.keys(TECHNOLOGIES), { techSet: 'expanded' });
  check('Battle Sphere can research Paratroopers', sphere.includes('paratroopers'));
  check('Classic and Expanded cannot', !classic.includes('paratroopers') && !expanded.includes('paratroopers'));
  const info = resolveTechInfo('paratroopers', TECHNOLOGIES, { techSet: 'battleSphere' });
  check('one-line description', info?.name === 'Paratroopers' && info.description
    && !info.description.includes('\n') && !/[<>]/.test(info.description));
  check('Classic does not resolve the row', resolveTechInfo('paratroopers', TECHNOLOGIES, { techSet: 'classic' }) == null);
  const rules = readFileSync(join(root, 'src/ui/rulesPanel.js'), 'utf8');
  check('rules panel names the drop', rules.includes('Paratroopers') && rules.includes('first hostile territory') && !rules.includes('data-rules-paratroopers'));
  const gs = board({ techs: [] });
  check('unlock writes the id', gs.unlockTech('usa', 'paratroopers') === true && gs.hasTech('usa', 'paratroopers'));
  const lines = gs._noteTechResearch('usa', ['paratroopers']);
  check('tech log uses the existing line', lines[0] === 'Bastion researched Paratroopers');
  const classicGame = board({ techSet: 'classic', techs: [] });
  check('Classic cannot unlock it', classicGame.unlockTech('usa', 'paratroopers') === false);
}

console.log('=== drop ===');
{
  const gs = board();
  put(gs, 'Home', 'bomber', 2, 'usa');
  put(gs, 'Home', 'infantry', 2, 'usa');
  const picked = { bomber: 2, infantry: 2 };
  const names = sharedMoveDestinations(gs, 'Home', picked, unitDefs).map((row) => row.name);
  check('shared dests are hostile stops', names.includes('Distant') && names.includes('NearEnemy') && names.includes('Enemy')
    && !names.includes('Past') && !names.includes('FriendHold') && !names.includes('Sea') && !names.includes('Safe'));
  const reach = combatMoveReachableDests(gs, 'Home', picked, unitDefs).map((row) => row.name);
  check('combat reach matches those stops', reach.includes('Distant') && !reach.includes('Past') && !reach.includes('Sea'));
  const route = dragMovementRoute(gs, {
    from: 'Home',
    to: 'Distant',
    playerId: 'usa',
    isCombatMove: true,
    selection: picked,
    unitDefs,
  });
  check('path preview ends at the first hostile', Array.isArray(route?.names)
    && route.names[0] === 'Home'
    && route.names[route.names.length - 1] === 'Distant'
    && !route.names.includes('Past'));
  check('a path through a hostile is not offered', dragMovementRoute(gs, {
    from: 'Home', to: 'Past', playerId: 'usa', isCombatMove: true, selection: picked, unitDefs,
  }) == null);

  const moved = gs.moveUnits('Home', 'Distant', [
    { type: 'bomber', quantity: 2 },
    { type: 'infantry', quantity: 2 },
  ], unitDefs);
  check('two bombers carry two infantry', moved.success === true, moved.error);
  check('both arrive', qty(gs, 'Distant', 'bomber', 'usa') === 2 && qty(gs, 'Distant', 'infantry', 'usa') === 2);
  check('Home is empty of them', qty(gs, 'Home', 'bomber', 'usa') === 0 && qty(gs, 'Home', 'infantry', 'usa') === 0);
  check('the drop captured the empty territory', gs.getOwner('Distant') === 'usa');
  const bomber = flagged(gs, 'Distant', 'bomber');
  const infantry = flagged(gs, 'Distant', 'infantry');
  check('the transient flag is on both', !!bomber?.paradropTurn && !!infantry?.paradropTurn);
  check('infantry did not spend air movement', !(Number(infantry?.movementUsed) > 0) && infantry?.moved === true);
  check('bomber combat move ended', bomber?.moved === true && bomber?.raid !== true);
  const lines = (gs.turnEvents || []).filter((ev) => ev.type === 'paradrop').map((ev) => ev.message);
  check('one log line per drop', lines.length === 2
    && lines.every((line) => line === 'Paratroopers: Bastion drops 1 infantry into Distant')
    && lines.every((line) => !line.includes('<')));
  const undone = gs.undoLastMove();
  check('undo restores both', undone.success === true
    && qty(gs, 'Home', 'bomber', 'usa') === 2
    && qty(gs, 'Home', 'infantry', 'usa') === 2
    && qty(gs, 'Distant', 'bomber', 'usa') === 0
    && qty(gs, 'Distant', 'infantry', 'usa') === 0
    && gs.getOwner('Distant') === 'ger');
  check('undo clears the flag', !flagged(gs, 'Home', 'bomber') && !flagged(gs, 'Home', 'infantry'));
}

console.log('=== refusals ===');
{
  const gs = board();
  put(gs, 'Home', 'bomber', 1, 'usa');
  put(gs, 'Home', 'infantry', 2, 'usa');
  const over = gs.moveUnits('Home', 'NearEnemy', [
    { type: 'bomber', quantity: 1 },
    { type: 'infantry', quantity: 2 },
  ], unitDefs);
  check('one bomber and two infantry is refused', over.success === false && over.error === 'A bomber carries one infantry', over.error);
  check('nothing moved', qty(gs, 'Home', 'infantry', 'usa') === 2 && qty(gs, 'NearEnemy', 'infantry', 'usa') === 0);
  check('no destination is offered for the illegal load',
    sharedMoveDestinations(gs, 'Home', { bomber: 1, infantry: 2 }, unitDefs).length === 0);

  for (const type of ['mechanizedInfantry', 'artillery', 'armour', 'aaGun']) {
    const trial = board();
    put(trial, 'Home', 'bomber', 1, 'usa');
    put(trial, 'Home', type, 1, 'usa');
    const result = trial.moveUnits('Home', 'Distant', [
      { type: 'bomber', quantity: 1 },
      { type, quantity: 1 },
    ], unitDefs);
    check(`${type} is not carried`, result.success === false
      && qty(trial, 'Distant', type, 'usa') === 0
      && qty(trial, 'Home', type, 'usa') === 1, result.error);
  }

  const movedInf = board();
  put(movedInf, 'Home', 'bomber', 1, 'usa');
  put(movedInf, 'Home', 'infantry', 1, 'usa', { moved: true });
  const already = movedInf.moveUnits('Home', 'NearEnemy', [
    { type: 'bomber', quantity: 1 },
    { type: 'infantry', quantity: 1 },
  ], unitDefs);
  check('infantry that already moved is refused', already.success === false && /already moved/i.test(already.error || ''), already.error);

  const elsewhere = board();
  put(elsewhere, 'Home', 'bomber', 1, 'usa');
  put(elsewhere, 'Mid', 'infantry', 1, 'usa');
  const apart = elsewhere.moveUnits('Home', 'NearEnemy', [
    { type: 'bomber', quantity: 1 },
    { type: 'infantry', quantity: 1 },
  ], unitDefs);
  check('infantry in another territory is refused', apart.success === false
    && qty(elsewhere, 'Mid', 'infantry', 'usa') === 1, apart.error);

  const through = board();
  put(through, 'Home', 'bomber', 1, 'usa');
  put(through, 'Home', 'infantry', 1, 'usa');
  const past = through.moveUnits('Home', 'Past', [
    { type: 'bomber', quantity: 1 },
    { type: 'infantry', quantity: 1 },
  ], unitDefs);
  check('a path through hostile land is refused', past.success === false
    && past.error === 'Paratroopers stop in the first hostile territory', past.error);

  const friendly = through.moveUnits('Home', 'FriendHold', [
    { type: 'bomber', quantity: 1 },
    { type: 'infantry', quantity: 1 },
  ], unitDefs);
  check('a carrying bomber cannot end on friendly land', friendly.success === false
    && friendly.error === 'Paratroopers drop only in a hostile territory', friendly.error);
  const sea = through.moveUnits('Home', 'Sea', [
    { type: 'bomber', quantity: 1 },
    { type: 'infantry', quantity: 1 },
  ], unitDefs);
  check('a carrying bomber cannot end in a sea zone', sea.success === false, sea.error);

  through.turnPhase = TURN_PHASES.NON_COMBAT_MOVE;
  const ncm = through.moveUnits('Home', 'FriendHold', [
    { type: 'bomber', quantity: 1 },
    { type: 'infantry', quantity: 1 },
  ], unitDefs);
  check('non-combat marks the carry when neither unit moved',
    ncm.success === true
    && !!flagged(through, 'FriendHold', 'bomber')
    && !!flagged(through, 'FriendHold', 'infantry'),
    ncm.error);

  const plain = board({ techs: [] });
  put(plain, 'Home', 'bomber', 1, 'usa');
  put(plain, 'Home', 'infantry', 1, 'usa');
  const bare = plain.moveUnits('Home', 'Distant', [
    { type: 'bomber', quantity: 1 },
    { type: 'infantry', quantity: 1 },
  ], unitDefs);
  check('without the tech the infantry cannot fly', bare.success === false
    && qty(plain, 'Distant', 'infantry', 'usa') === 0, bare.error);

  const classic = board({ techSet: 'classic', techs: ['paratroopers'] });
  put(classic, 'Home', 'bomber', 1, 'usa');
  put(classic, 'Home', 'infantry', 1, 'usa');
  const classicMove = classic.moveUnits('Home', 'Distant', [
    { type: 'bomber', quantity: 1 },
    { type: 'infantry', quantity: 1 },
  ], unitDefs);
  check('Classic does not carry', classicMove.success === false, classicMove.error);

  const other = board({ techs: [] });
  other.playerTechs.ger.unlockedTechs = ['paratroopers'];
  put(other, 'Home', 'bomber', 1, 'usa');
  put(other, 'Home', 'infantry', 1, 'usa');
  const borrowed = other.moveUnits('Home', 'Distant', [
    { type: 'bomber', quantity: 1 },
    { type: 'infantry', quantity: 1 },
  ], unitDefs);
  check('another player\'s tech does not let you carry', borrowed.success === false, borrowed.error);
}

console.log('=== raid, AA, retreat, landing ===');
{
  const gs = board();
  put(gs, 'Home', 'bomber', 2, 'usa');
  put(gs, 'Home', 'infantry', 1, 'usa');
  put(gs, 'Enemy', 'infantry', 1, 'ger');
  put(gs, 'Enemy', 'aaGun', 1, 'ger');
  check('a carrying selection does not ask for a raid', raidPromptApplies({
    gameState: gs,
    player: gs.currentPlayer,
    isCombatMove: true,
    units: [{ type: 'bomber', quantity: 1 }, { type: 'infantry', quantity: 1 }],
    territory: 'Enemy',
  }) === false);
  check('a bomber that is not carrying can still raid', raidPromptApplies({
    gameState: gs,
    player: gs.currentPlayer,
    isCombatMove: true,
    units: [{ type: 'bomber', quantity: 1 }],
    territory: 'Enemy',
  }) === true);

  const dropped = gs.moveUnits('Home', 'Enemy', [
    { type: 'bomber', quantity: 1 },
    { type: 'infantry', quantity: 1 },
  ], unitDefs);
  check('drop into a defended territory', dropped.success === true, dropped.error);
  const retreats = gs.getRetreatDestinations('Enemy');
  check('retreat offers an adjacent friendly the infantry did not come from',
    retreats.includes('FriendHold') && retreats.includes('AllyLand') && !retreats.includes('Home'), retreats);
  const retreated = gs.retreatToTerritory('Enemy', 'AllyLand');
  check('the infantry retreats there', retreated.success === true
    && qty(gs, 'AllyLand', 'infantry', 'usa') === 1, retreated.error);
  check('the bomber stays for its own landing', qty(gs, 'Enemy', 'bomber', 'usa') === 1
    && qty(gs, 'AllyLand', 'bomber', 'usa') === 0);

  const fight = board();
  put(fight, 'Home', 'bomber', 1, 'usa');
  put(fight, 'Home', 'infantry', 1, 'usa');
  put(fight, 'Enemy', 'infantry', 1, 'ger');
  fight._rollDie = () => 6;
  const into = fight.moveUnits('Home', 'Enemy', [
    { type: 'bomber', quantity: 1 },
    { type: 'infantry', quantity: 1 },
  ], unitDefs);
  check('the pair enters the battle', into.success === true, into.error);
  fight._detectCombats(unitDefs);
  check('the territory is a normal combat', (fight.combatQueue || []).includes('Enemy')
    && !(fight.raidQueue || []).includes('Enemy'));
  const round = fight.resolveCombat('Enemy', unitDefs);
  check('both still fight after AA misses', round && qty(fight, 'Enemy', 'bomber', 'usa') === 1
    && qty(fight, 'Enemy', 'infantry', 'usa') === 1, round);

  const flak = board();
  flak.gameOptions.alwaysOnAA = true;
  put(flak, 'Home', 'bomber', 1, 'usa');
  put(flak, 'Home', 'infantry', 1, 'usa');
  put(flak, 'Enemy', 'aaGun', 2, 'ger');
  flak._rollDie = () => 1;
  const under = flak.moveUnits('Home', 'Enemy', [
    { type: 'bomber', quantity: 1 },
    { type: 'infantry', quantity: 1 },
  ], unitDefs);
  check('the drop is on the board before AA', under.success === true, under.error);
  const active = activeFlyoverShots(flak.pendingFlyoverAa, flak.moveHistory);
  check('the stop territory is not flyover AA', !active.some((shot) => shot.territory === 'Enemy'));
  const shot = flak.resolveCombat('Enemy', unitDefs);
  check('AA that hits the bomber removes the infantry', shot?.winner === 'defender'
    && qty(flak, 'Enemy', 'bomber', 'usa') === 0
    && qty(flak, 'Enemy', 'infantry', 'usa') === 0, shot);

  const land = board();
  put(land, 'Home', 'bomber', 1, 'usa');
  put(land, 'Home', 'infantry', 1, 'usa');
  const flew = land.moveUnits('Home', 'Distant', [
    { type: 'bomber', quantity: 1 },
    { type: 'infantry', quantity: 1 },
  ], unitDefs);
  check('non-adjacent drop', flew.success === true, flew.error);
  const origin = land.airUnitOrigins?.Distant?.bomber;
  check('distance flown is stored', origin && origin.distance > 0 && origin.distance < 6, origin);
  land._releaseAirForNonCombatLanding(unitDefs);
  land.turnPhase = TURN_PHASES.NON_COMBAT_MOVE;
  const homeLeg = land.moveUnits('Distant', 'Safe', [{ type: 'bomber', quantity: 1 }], unitDefs);
  check('non-combat landing uses the movement left', homeLeg.success === true
    && qty(land, 'Safe', 'bomber', 'usa') === 1, homeLeg.error);
  const tooFar = board();
  put(tooFar, 'Home', 'bomber', 1, 'usa');
  put(tooFar, 'Home', 'infantry', 1, 'usa');
  tooFar.moveUnits('Home', 'Distant', [
    { type: 'bomber', quantity: 1 },
    { type: 'infantry', quantity: 1 },
  ], unitDefs);
  tooFar._releaseAirForNonCombatLanding(unitDefs);
  tooFar.turnPhase = TURN_PHASES.NON_COMBAT_MOVE;
  const overRange = tooFar.moveUnits('Distant', 'Home', [{ type: 'bomber', quantity: 1 }], unitDefs);
  check('the bomber cannot fly its full range again', overRange.success === false, overRange.error);

  const lraOff = board();
  put(lraOff, 'Home', 'bomber', 1, 'usa');
  put(lraOff, 'Home', 'infantry', 1, 'usa');
  const short = lraOff.moveUnits('Home', 'LraLand', [
    { type: 'bomber', quantity: 1 },
    { type: 'infantry', quantity: 1 },
  ], unitDefs);
  check('seven spaces is beyond a normal bomber', short.success === false, short.error);
  lraOff.playerTechs.usa.unlockedTechs.push('longRangeAircraft');
  const longer = lraOff.moveUnits('Home', 'LraLand', [
    { type: 'bomber', quantity: 1 },
    { type: 'infantry', quantity: 1 },
  ], unitDefs);
  check('Long Range Aircraft extends the drop', longer.success === true
    && qty(lraOff, 'LraLand', 'infantry', 'usa') === 1, longer.error);
}

console.log('=== save, turn end, AI ===');
{
  const gs = board();
  put(gs, 'Home', 'bomber', 1, 'usa');
  put(gs, 'Home', 'infantry', 1, 'usa');
  gs.moveUnits('Home', 'NearEnemy', [
    { type: 'bomber', quantity: 1 },
    { type: 'infantry', quantity: 1 },
  ], unitDefs);
  const raw = gs.toJSON();
  check('schema on the save stays 13', raw.version === 13);
  check('the flag is the only extra unit mark', (raw.units.NearEnemy || []).some((unit) => unit.paradropTurn === true));
  const old = JSON.parse(JSON.stringify(raw));
  for (const stacks of Object.values(old.units || {})) {
    for (const unit of stacks || []) delete unit.paradropTurn;
  }
  const loaded = new GameState({ risk: { factions: [] } }, MAP, []);
  quiet(loaded);
  loaded.loadFromJSON(old);
  check('an old save without the flag loads', loaded.getOwner('NearEnemy') === 'usa'
    && qty(loaded, 'NearEnemy', 'infantry', 'usa') === 1
    && !(loaded.units.NearEnemy || []).some((unit) => unit.paradropTurn));
  const kept = new GameState({ risk: { factions: [] } }, MAP, []);
  quiet(kept);
  kept.loadFromJSON(raw);
  check('a save with the flag reloads it', (kept.units.NearEnemy || []).some((unit) => unit.paradropTurn === true));
  kept.nextTurn();
  const leftover = Object.values(kept.units || {}).some((stacks) => (
    (stacks || []).some((unit) => unit?.paradropTurn)
  ));
  check('the flag is cleared at turn end', leftover === false);

  const aiGame = board({ ai: true });
  put(aiGame, 'Home', 'bomber', 1, 'usa');
  put(aiGame, 'Home', 'infantry', 2, 'usa');
  put(aiGame, 'Home', 'armour', 1, 'usa');
  put(aiGame, 'NearEnemy', 'infantry', 1, 'ger');
  aiGame.turnPhase = TURN_PHASES.DEVELOP_TECH;
  const ai = new AIController();
  ai.gameState = aiGame;
  ai.unitDefs = unitDefs;
  ai.skipMode = true;
  ai._delay = async () => {};
  ai._logAction = () => {};
  ai._updateStatus = () => {};
  let threw = null;
  try {
    for (let i = 0; i < 10 && aiGame.currentPlayer?.id === 'usa'; i += 1) {
      await ai._processAITurn({ level: 'easy' }, aiGame.currentPlayer);
    }
  } catch (err) {
    threw = err;
  }
  check('AI with the tech finishes a turn', !threw && aiGame.currentPlayer?.id !== 'usa', threw && threw.stack);
  let illegal = false;
  for (const [name, stacks] of Object.entries(aiGame.units || {})) {
    const water = !!aiGame.territoryByName?.[name]?.isWater;
    for (const unit of stacks || []) {
      const def = unitDefs[unit?.type];
      if (water && def?.isLand && !unit?.id) illegal = true;
      if (!water && def?.isSea) illegal = true;
    }
  }
  check('AI leaves no land unit loose in a sea zone', illegal === false);
}

console.log('=== Y-1 clean path ===');
{
  const chain = [
    { name: 'Home', isWater: false, connections: ['Hostile', 'Sea'] },
    { name: 'Hostile', isWater: false, connections: ['Home', 'Target'] },
    { name: 'Sea', isWater: true, connections: ['Home', 'Sea2'] },
    { name: 'Sea2', isWater: true, connections: ['Sea', 'Target'] },
    { name: 'Target', isWater: false, connections: ['Hostile', 'Sea2', 'Pad'] },
    { name: 'Pad', isWater: false, connections: ['Target', 'A'] },
    { name: 'A', isWater: false, connections: ['Pad', 'B'] },
    { name: 'B', isWater: false, connections: ['A', 'Far'] },
    { name: 'Far', isWater: false, connections: ['B'] },
  ];
  const gs = new GameState({ risk: { factions: [] } }, chain, []);
  quiet(gs);
  gs.players = [
    { id: 'usa', name: 'Bastion', isAI: false, color: '#2244aa' },
    { id: 'ger', name: 'Germany', isAI: false, color: '#882222' },
  ];
  gs.currentPlayerIndex = 0;
  gs.phase = GAME_PHASES.PLAYING;
  gs.turnPhase = TURN_PHASES.COMBAT_MOVE;
  gs.round = 2;
  gs.gameOptions = { techSet: 'battleSphere', landBridges: false };
  gs.playerState = {
    usa: { ipcs: 40, hasPlacedCapital: true, capitalTerritory: 'Home' },
    ger: { ipcs: 20, hasPlacedCapital: true, capitalTerritory: 'Hostile' },
  };
  gs.playerTechs = {
    usa: { techTokens: 0, unlockedTechs: ['paratroopers'] },
    ger: { techTokens: 0, unlockedTechs: [] },
  };
  gs.territoryState = {};
  gs.units = {};
  for (const row of chain) {
    const owner = row.isWater ? null : (row.name === 'Hostile' || row.name === 'Target' ? 'ger' : 'usa');
    gs.territoryState[row.name] = { owner };
    gs.units[row.name] = [];
  }
  gs.unitDefs = unitDefs;
  gs._unitDefs = unitDefs;
  gs.turnEvents = [];
  gs.friendlyTerritoriesAtTurnStart = new Set(['Home', 'Pad', 'A', 'B', 'Far']);
  put(gs, 'Home', 'bomber', 1, 'usa');
  put(gs, 'Home', 'infantry', 1, 'usa');
  const offered = sharedMoveDestinations(gs, 'Home', { bomber: 1, infantry: 1 }, unitDefs);
  const target = offered.find((row) => row.name === 'Target');
  check('Target is offered on the sea path, not the hostile shortcut', target && target.distance === 3, offered);
  const moved = gs.moveUnits('Home', 'Target', [
    { type: 'bomber', quantity: 1 },
    { type: 'infantry', quantity: 1 },
  ], unitDefs);
  check('the sea-path drop lands', moved.success === true, moved.error);
  check('spent movement is the clean distance 3', gs.airUnitOrigins?.Target?.bomber?.distance === 3, gs.airUnitOrigins?.Target?.bomber);
  gs.nextPhase();
  check('an empty drop with no other battle reaches Non-Combat Move', gs.turnPhase === TURN_PHASES.NON_COMBAT_MOVE, gs.turnPhase);
  const near = gs.moveUnits('Target', 'Pad', [{ type: 'bomber', quantity: 1 }], unitDefs);
  check('the bomber lands within the movement it has left', near.success === true, near.error);
  const beyond = gs.moveUnits('Pad', 'Far', [{ type: 'bomber', quantity: 1 }], unitDefs);
  check('the bomber is refused past the movement it has left', beyond.success === false, beyond.error);
  const parked = qty(gs, 'Pad', 'bomber', 'usa');
  gs.nextPhase();
  check('the landed bomber is not destroyed when Non-Combat Move ends', qty(gs, 'Pad', 'bomber', 'usa') === parked && parked === 1);

  const busy = new GameState({ risk: { factions: [] } }, chain, []);
  quiet(busy);
  busy.players = gs.players;
  busy.currentPlayerIndex = 0;
  busy.phase = GAME_PHASES.PLAYING;
  busy.turnPhase = TURN_PHASES.COMBAT_MOVE;
  busy.round = 2;
  busy.gameOptions = gs.gameOptions;
  busy.playerState = gs.playerState;
  busy.playerTechs = { usa: { techTokens: 0, unlockedTechs: ['paratroopers'] }, ger: { techTokens: 0, unlockedTechs: [] } };
  busy.territoryState = {};
  busy.units = {};
  for (const row of chain) {
    const owner = row.isWater ? null : (row.name === 'Hostile' || row.name === 'Target' ? 'ger' : 'usa');
    busy.territoryState[row.name] = { owner };
    busy.units[row.name] = [];
  }
  busy.unitDefs = unitDefs;
  busy._unitDefs = unitDefs;
  busy.friendlyTerritoriesAtTurnStart = new Set(['Home', 'Pad', 'A', 'B', 'Far']);
  put(busy, 'Home', 'bomber', 1, 'usa');
  put(busy, 'Home', 'infantry', 1, 'usa');
  put(busy, 'Pad', 'infantry', 1, 'usa');
  put(busy, 'A', 'infantry', 1, 'ger');
  busy.moveUnits('Home', 'Target', [
    { type: 'bomber', quantity: 1 },
    { type: 'infantry', quantity: 1 },
  ], unitDefs);
  busy.moveUnits('Pad', 'A', [{ type: 'infantry', quantity: 1 }], unitDefs);
  busy.nextPhase();
  check('another battle keeps Conduct Combat', busy.turnPhase === TURN_PHASES.COMBAT, busy.turnPhase);
  busy._rollDie = () => 1;
  let guard = 0;
  while ((busy.combatQueue || []).length && guard < 12) {
    busy.resolveCombat(busy.combatQueue[0], unitDefs);
    guard += 1;
  }
  busy.nextPhase();
  check('after the other battle, Non-Combat Move still lets the bomber land',
    busy.turnPhase === TURN_PHASES.NON_COMBAT_MOVE
    && busy.moveUnits('Target', 'Pad', [{ type: 'bomber', quantity: 1 }], unitDefs).success === true,
    busy.turnPhase);
}

console.log('=== Y-3 flag stays on the carried units ===');
{
  const lands = [
    { name: 'Home', isWater: false, connections: ['X'] },
    { name: 'X', isWater: false, connections: ['Home'] },
  ];
  function mixBoard() {
    const gs = new GameState({ risk: { factions: [] } }, lands, []);
    quiet(gs);
    gs.players = [
      { id: 'usa', name: 'Bastion', isAI: false, color: '#2244aa' },
      { id: 'ger', name: 'Germany', isAI: false, color: '#882222' },
    ];
    gs.currentPlayerIndex = 0;
    gs.phase = GAME_PHASES.PLAYING;
    gs.turnPhase = TURN_PHASES.COMBAT_MOVE;
    gs.round = 2;
    gs.gameOptions = { techSet: 'battleSphere', landBridges: false };
    gs.playerState = {
      usa: { ipcs: 40, hasPlacedCapital: true, capitalTerritory: 'Home' },
      ger: { ipcs: 20, hasPlacedCapital: true, capitalTerritory: 'X' },
    };
    gs.playerTechs = {
      usa: { techTokens: 0, unlockedTechs: ['paratroopers'] },
      ger: { techTokens: 0, unlockedTechs: [] },
    };
    gs.territoryState = { Home: { owner: 'usa' }, X: { owner: 'ger' } };
    gs.units = { Home: [], X: [] };
    gs.unitDefs = unitDefs;
    gs._unitDefs = unitDefs;
    gs.friendlyTerritoriesAtTurnStart = new Set(['Home']);
    gs.turnEvents = [];
    return gs;
  }
  function flaggedCount(gs, type) {
    return (gs.units.X || []).filter((unit) => unit.owner === 'usa' && unit.type === type && unit.paradropTurn)
      .reduce((sum, unit) => sum + (Number(unit.quantity) || 0), 0);
  }
  function runOrder(dropFirst) {
    const gs = mixBoard();
    put(gs, 'Home', 'bomber', 2, 'usa');
    put(gs, 'Home', 'infantry', 2, 'usa');
    put(gs, 'X', 'aaGun', 1, 'ger');
    put(gs, 'X', 'infantry', 1, 'ger');
    const drop = () => gs.moveUnits('Home', 'X', [
      { type: 'bomber', quantity: 1 },
      { type: 'infantry', quantity: 1 },
    ], unitDefs);
    const plain = () => {
      gs.moveUnits('Home', 'X', [{ type: 'bomber', quantity: 1 }], unitDefs);
      gs.moveUnits('Home', 'X', [{ type: 'infantry', quantity: 1 }], unitDefs);
    };
    if (dropFirst) {
      drop();
      plain();
    } else {
      plain();
      drop();
    }
    return gs;
  }
  for (const dropFirst of [true, false]) {
    const gs = runOrder(dropFirst);
    check(`order ${dropFirst ? 'drop then walk' : 'walk then drop'} flags exactly one of each`,
      flaggedCount(gs, 'bomber') === 1 && flaggedCount(gs, 'infantry') === 1
      && qty(gs, 'X', 'bomber', 'usa') === 2 && qty(gs, 'X', 'infantry', 'usa') === 2,
      { bombers: flaggedCount(gs, 'bomber'), infantry: flaggedCount(gs, 'infantry') });
    const spare = runOrder(dropFirst);
    spare.units.X.sort((a, b) => (a.paradropTurn ? 1 : 0) - (b.paradropTurn ? 1 : 0));
    let rolls = 0;
    spare._rollDie = () => {
      rolls += 1;
      return rolls === 1 ? 1 : 6;
    };
    spare.resolveCombat('X', unitDefs);
    check(`losing the non-carrying bomber removes no infantry (${dropFirst ? 'drop first' : 'walk first'})`,
      flaggedCount(spare, 'infantry') === 1 && qty(spare, 'X', 'infantry', 'usa') === 2);
    const hit = runOrder(dropFirst);
    hit.units.X.sort((a, b) => (a.paradropTurn ? 0 : 1) - (b.paradropTurn ? 0 : 1));
    rolls = 0;
    hit._rollDie = () => {
      rolls += 1;
      return rolls === 1 ? 1 : 6;
    };
    hit.resolveCombat('X', unitDefs);
    check(`losing the carrying bomber removes one dropped infantry (${dropFirst ? 'drop first' : 'walk first'})`,
      flaggedCount(hit, 'infantry') === 0 && qty(hit, 'X', 'infantry', 'usa') === 1);
  }
}

console.log('=== Y-4 retreat together ===');
{
  const lands = [
    { name: 'Home', isWater: false, connections: ['Battle', 'Wing'] },
    { name: 'Wing', isWater: false, connections: ['Home', 'Battle'] },
    { name: 'Battle', isWater: false, connections: ['Home', 'Wing', 'Nest'] },
    { name: 'Nest', isWater: false, connections: ['Battle'] },
  ];
  function retreatBoard() {
    const gs = new GameState({ risk: { factions: [] } }, lands, []);
    quiet(gs);
    gs.players = [
      { id: 'usa', name: 'Bastion', isAI: false, color: '#2244aa', alliance: 'allies' },
      { id: 'ger', name: 'Germany', isAI: false, color: '#882222', alliance: 'axis' },
    ];
    gs.alliancesEnabled = true;
    gs.currentPlayerIndex = 0;
    gs.phase = GAME_PHASES.PLAYING;
    gs.turnPhase = TURN_PHASES.COMBAT_MOVE;
    gs.round = 2;
    gs.gameOptions = { techSet: 'battleSphere', landBridges: false };
    gs.playerState = {
      usa: { ipcs: 40, hasPlacedCapital: true, capitalTerritory: 'Home' },
      ger: { ipcs: 20, hasPlacedCapital: true, capitalTerritory: 'Battle' },
    };
    gs.playerTechs = {
      usa: { techTokens: 0, unlockedTechs: ['paratroopers'] },
      ger: { techTokens: 0, unlockedTechs: [] },
    };
    gs.territoryState = {
      Home: { owner: 'usa' },
      Wing: { owner: 'usa' },
      Nest: { owner: 'usa' },
      Battle: { owner: 'ger' },
    };
    gs.units = { Home: [], Wing: [], Nest: [], Battle: [] };
    gs.unitDefs = unitDefs;
    gs._unitDefs = unitDefs;
    gs.friendlyTerritoriesAtTurnStart = new Set(['Home', 'Wing', 'Nest']);
    return gs;
  }
  const mixed = retreatBoard();
  put(mixed, 'Nest', 'bomber', 1, 'usa');
  put(mixed, 'Nest', 'infantry', 1, 'usa');
  put(mixed, 'Home', 'armour', 1, 'usa');
  put(mixed, 'Battle', 'infantry', 2, 'ger');
  mixed.moveUnits('Nest', 'Battle', [
    { type: 'bomber', quantity: 1 },
    { type: 'infantry', quantity: 1 },
  ], unitDefs);
  mixed.moveUnits('Home', 'Battle', [{ type: 'armour', quantity: 1 }], unitDefs);
  const mixedDests = mixed.getRetreatDestinations('Battle');
  check('a mixed battle retreats only to where a land attacker came from',
    mixedDests.includes('Home') && mixedDests.includes('Nest') && !mixedDests.includes('Wing'), mixedDests);
  const refused = mixed.retreatToTerritory('Battle', 'Wing');
  check('a non-origin retreat is refused while armour is in the battle', refused.success === false, refused.error);
  check('the armour is still in the battle', qty(mixed, 'Battle', 'armour', 'usa') === 1);
  const pure = retreatBoard();
  put(pure, 'Nest', 'bomber', 1, 'usa');
  put(pure, 'Nest', 'infantry', 1, 'usa');
  put(pure, 'Battle', 'infantry', 1, 'ger');
  pure.moveUnits('Nest', 'Battle', [
    { type: 'bomber', quantity: 1 },
    { type: 'infantry', quantity: 1 },
  ], unitDefs);
  const pureDests = pure.getRetreatDestinations('Battle');
  check('a pure drop lists adjacent friendly land', pureDests.includes('Home') && pureDests.includes('Wing'), pureDests);
  const note = (territory, state) => CombatUI.prototype._retreatChoiceNote.call({
    gameState: state,
    currentTerritory: territory,
  });
  check('the mixed note keeps the ordinary sentence',
    note('Battle', mixed) === 'All land units go to one adjacent friendly territory an attacker came from. Aircraft stay here and land during Noncombat Move.');
  check('the pure-drop note names Paratroopers',
    note('Battle', pure) === 'Paratroopers can retreat to any adjacent friendly territory. Aircraft stay here and land during Noncombat Move.');
  check('the helper matches the picker', paradropRetreatApplies(pure, 'Battle', 'usa') === true
    && paradropRetreatApplies(mixed, 'Battle', 'usa') === false);
  // The live client keeps the catalog on the panels, not on the game.
  pure.unitDefs = null;
  pure._unitDefs = null;
  mixed.unitDefs = null;
  mixed._unitDefs = null;
  const barePure = pure.getRetreatDestinations('Battle');
  const bareMixed = mixed.getRetreatDestinations('Battle');
  check('a pure drop still lists adjacent land when the game has no unit catalog',
    paradropRetreatApplies(pure, 'Battle', 'usa') === true && barePure.includes('Wing'), barePure);
  check('a mixed battle still retreats to origins only when the game has no unit catalog',
    paradropRetreatApplies(mixed, 'Battle', 'usa') === false && !bareMixed.includes('Wing'), bareMixed);
}

console.log('=== Y-1 real map ===');
{
  const setup = JSON.parse(readFileSync(join(root, 'data/setup.json'), 'utf8'));
  const territories = JSON.parse(readFileSync(join(root, 'data/territories.json'), 'utf8'));
  const continents = JSON.parse(readFileSync(join(root, 'data/continents.json'), 'utf8'));
  const gs = new GameState(setup, territories, continents);
  const players = setup.risk.factions.slice(0, 2).map((faction) => ({ ...faction, isAI: false }));
  gs.initGame('risk', players, { gameOptions: { techSet: 'battleSphere', chooseTechnology: false, garrisons: false, landBridges: true } });
  quiet(gs);
  gs.unitDefs = unitDefs;
  gs._unitDefs = unitDefs;
  gs.turnPhase = TURN_PHASES.COMBAT_MOVE;
  const player = gs.currentPlayer;
  gs.playerTechs[player.id].unlockedTechs = ['paratroopers'];
  const own = Object.entries(gs.territoryState)
    .filter(([name, row]) => row?.owner === player.id && gs.territoryByName[name] && !gs.territoryByName[name].isWater)
    .map(([name]) => name);
  let missed = 0;
  let extra = 0;
  let checked = 0;
  for (const from of own) {
    const range = 6;
    const clean = cleanParadropPaths(gs, from, player.id, range);
    const expect = [];
    for (const [name, info] of clean) {
      if (!isHostileLand(gs, name, player.id)) continue;
      if (!hasLegalAirLandingFrom(gs, name, range - info.distance, 'bomber', unitDefs, player.id)) continue;
      expect.push(name);
    }
    const offered = new Set(sharedMoveDestinations(gs, from, { bomber: 1, infantry: 1 }, unitDefs).map((row) => row.name));
    // The selection list also needs an infantry and a bomber present, or the
    // destination function still answers from the tech and the map.
    for (const name of expect) if (!offered.has(name)) missed += 1;
    for (const name of offered) if (!expect.includes(name)) extra += 1;
    checked += 1;
  }
  check('every clean hostile landing within bomber range is offered, and nothing else',
    missed === 0 && extra === 0, { origins: checked, missed, extra });
}

if (failures) {
  console.error(`\n${failures} failed`);
  process.exit(1);
}
console.log('\nAll unified.92 Paratroopers checks passed');

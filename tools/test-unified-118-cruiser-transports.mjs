// V2.81.57-unified.119 — Advanced Cruiser Transports copy and two bombard shots.
// Run: node tools/test-unified-118-cruiser-transports.mjs

import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const STAMP = 'V2.81.57-unified.119';
const COPY = 'Each cruiser can now transport 1x ground unit (AA gun, tank, infantry, or artillery), and functions the same as a transport and follows all rules for transports. The cruiser still retains all abilities of a cruiser including shore bombardment, and acting as a combat naval unit. Cruisers now get two bombardment shots in each shore bombardment.';

if (typeof globalThis.localStorage === 'undefined') {
  const mem = new Map();
  globalThis.localStorage = {
    getItem(key) { return mem.has(key) ? mem.get(key) : null; },
    setItem(key, value) { mem.set(key, String(value)); },
    removeItem(key) { mem.delete(key); },
  };
}
const mk = () => ({
  style: {},
  classList: { add() {}, remove() {}, contains() { return false; }, toggle() {} },
  appendChild(c) { return c; },
  querySelector() { return null; },
  querySelectorAll() { return []; },
  addEventListener() {},
  setAttribute() {},
  removeAttribute() {},
});
globalThis.document ??= {
  documentElement: mk(),
  body: mk(),
  createElement: mk,
  getElementById() { return null; },
};

const { GAME_VERSION, SCHEMA_VERSION } = await import(pathToFileURL(join(root, 'src/version.js')).href);
const { GameState, GAME_PHASES, TURN_PHASES, TECHNOLOGIES } = await import(pathToFileURL(join(root, 'src/state/gameState.js')).href);
const { resolveTechInfo, techDisplayName } = await import(pathToFileURL(join(root, 'src/state/radioDeception.js')).href);
const { battleSphereResearchIds } = await import(pathToFileURL(join(root, 'src/state/battleSphere.js')).href);
const { cruiserBombardShots, bombardShotsForShip } = await import(pathToFileURL(join(root, 'src/state/techStats.js')).href);
const { BATTLE_SPHERE_TECH_RULES } = await import(pathToFileURL(join(root, 'src/ui/rulesPanel.js')).href);
const { CombatUI } = await import(pathToFileURL(join(root, 'src/ui/combatUI.js')).href);
const unitDefs = JSON.parse(readFileSync(join(root, 'data/units.json'), 'utf8'));

let failures = 0;
const check = (label, cond, extra) => {
  if (!cond) {
    failures += 1;
    console.error('FAIL:', label, extra === undefined ? '' : extra);
  } else console.log('ok  :', label);
};

const TERRITORIES = [
  { name: 'Home', isWater: false, connections: ['Near'] },
  { name: 'Enemy', isWater: false, connections: ['Near'] },
  { name: 'Near', isWater: true, connections: ['Home', 'Enemy'] },
];

function quiet(gs) {
  gs._notify = () => {};
  gs.autoSave = () => {};
}

function makeGs({ tech = true } = {}) {
  const gs = new GameState({ risk: { factions: [] } }, TERRITORIES.map((row) => ({
    ...row, connections: row.connections.slice(),
  })), []);
  quiet(gs);
  gs.players = [
    { id: 'Germans', name: 'Robert', isAI: false },
    { id: 'British', name: 'British Easy AI', isAI: true },
  ];
  gs.currentPlayerIndex = 0;
  gs.phase = GAME_PHASES.PLAYING;
  gs.turnPhase = TURN_PHASES.COMBAT_MOVE;
  gs.gameOptions = { techSet: 'battleSphere' };
  gs.playerState = {
    Germans: { ipcs: 40, capitalTerritory: 'Home', hasPlacedCapital: true },
    British: { ipcs: 40, capitalTerritory: 'Enemy', hasPlacedCapital: true },
  };
  gs.playerTechs = {
    Germans: { techTokens: 0, unlockedTechs: tech ? ['cruiserTransports'] : [] },
    British: { techTokens: 0, unlockedTechs: [] },
  };
  gs.territoryState = {
    Home: { owner: 'Germans', isCapital: true },
    Enemy: { owner: 'British', isCapital: true },
  };
  gs.units = {
    Home: [{ type: 'infantry', quantity: 2, owner: 'Germans' }],
    Near: [
      { type: 'cruiser', quantity: 1, owner: 'Germans' },
      { type: 'battleship', quantity: 1, owner: 'Germans' },
    ],
    Enemy: [{ type: 'infantry', quantity: 2, owner: 'British' }],
  };
  gs.amphibiousTerritories = new Set(['Enemy']);
  gs.unitDefs = unitDefs;
  gs._unitDefs = unitDefs;
  gs._rollDie = () => 1;
  return gs;
}

console.log('=== stamp and copy ===');
{
  const html = readFileSync(join(root, 'index.html'), 'utf8');
  check('display stamp is V2.81.57-unified.119', GAME_VERSION === STAMP);
  check('schema stays 13', SCHEMA_VERSION === 13);
  check('index.html pins .118', html.includes(`content="${STAMP}"`));
  const info = resolveTechInfo('cruiserTransports', TECHNOLOGIES, { techSet: 'battleSphere' });
  check('tech id stays cruiserTransports and the name is Advanced Cruiser Transports',
    battleSphereResearchIds().includes('cruiserTransports')
    && info?.name === 'Advanced Cruiser Transports'
    && info.description === COPY
    && techDisplayName('cruiserTransports', { techSet: 'battleSphere' }) === 'Advanced Cruiser Transports');
  const rules = (BATTLE_SPHERE_TECH_RULES || []).find((row) => row.id === 'cruiserTransports');
  check('rules text uses the tester copy',
    rules?.name === 'Advanced Cruiser Transports' && rules.text === COPY);
  const src = [
    readFileSync(join(root, 'src/state/techStats.js'), 'utf8'),
    readFileSync(join(root, 'src/ui/rulesPanel.js'), 'utf8'),
  ].join('\n');
  check('player-facing copy no longer says Cruiser Transports as the tech name',
    !/name: 'Cruiser Transports'/.test(src)
    && !/name: 'Cruiser Transports'/.test(readFileSync(join(root, 'src/ui/rulesPanel.js'), 'utf8')));
}

console.log('=== cargo still one ground unit ===');
{
  const gs = makeGs();
  gs.turnPhase = TURN_PHASES.NON_COMBAT_MOVE;
  for (const unitType of ['infantry', 'armour', 'artillery', 'aaGun']) {
    const play = makeGs();
    play.turnPhase = TURN_PHASES.NON_COMBAT_MOVE;
    play.units.Home = [{ type: unitType, quantity: 2, owner: 'Germans' }];
    const loaded = play.moveUnits('Home', 'Near', [{ type: unitType, quantity: 1 }], unitDefs);
    const hull = (play.units.Near || []).find((unit) => unit.type === 'cruiser');
    check(`${unitType} still loads onto a cruiser with the tech`,
      loaded.success === true && hull?.cargo?.length === 1 && hull.cargo[0].type === unitType,
      loaded);
  }
  const plain = makeGs({ tech: false });
  plain.turnPhase = TURN_PHASES.NON_COMBAT_MOVE;
  const refused = plain.moveUnits('Home', 'Near', [{ type: 'infantry', quantity: 1 }], unitDefs);
  check('without the tech a cruiser still carries nothing', refused.success === false, refused);
}

console.log('=== shore bombardment shots ===');
{
  const withTech = makeGs({ tech: true });
  const without = makeGs({ tech: false });
  check('shot counts follow the tech',
    cruiserBombardShots(withTech, 'Germans') === 2
    && cruiserBombardShots(without, 'Germans') === 1
    && bombardShotsForShip(withTech, { type: 'cruiser', owner: 'Germans' }) === 2
    && bombardShotsForShip(withTech, { type: 'battleship', owner: 'Germans' }) === 1);

  const techShot = withTech._calculateShoreBombardment('Enemy', 'Germans', unitDefs);
  const plainShot = without._calculateShoreBombardment('Enemy', 'Germans', unitDefs);
  const cruiserTech = techShot.rolls.filter((row) => row.unit === 'cruiser');
  const cruiserPlain = plainShot.rolls.filter((row) => row.unit === 'cruiser');
  const bbTech = techShot.rolls.filter((row) => row.unit === 'battleship');
  check('AI/gameState: tech cruiser rolls two bombard dice, plain cruiser one, battleship one',
    cruiserTech.length === 2 && cruiserPlain.length === 1 && bbTech.length === 1,
    { tech: techShot.rolls, plain: plainShot.rolls });

  function boardRolls(gs) {
    const ui = Object.create(CombatUI.prototype);
    ui.gameState = gs;
    ui.unitDefs = unitDefs;
    ui.currentTerritory = 'Enemy';
    gs.hasAmphibiousAssault = () => true;
    gs.isSeaZoneClearedForBombardment = () => true;
    return ui._calculateBombardment().rolls;
  }
  const humanTech = boardRolls(makeGs({ tech: true }));
  const humanPlain = boardRolls(makeGs({ tech: false }));
  check('battle board: tech cruiser lists two bombard dice',
    humanTech.filter((row) => row.unit === 'cruiser').length === 2
    && humanPlain.filter((row) => row.unit === 'cruiser').length === 1
    && humanTech.filter((row) => row.unit === 'battleship').length === 1,
    { humanTech, humanPlain });
}

console.log('=== old saves keep the tech id ===');
{
  const gs = makeGs({ tech: true });
  const raw = gs.toJSON();
  const peer = new GameState({ risk: { factions: [] } }, TERRITORIES.map((row) => ({
    ...row, connections: row.connections.slice(),
  })), []);
  quiet(peer);
  peer.loadFromJSON(raw);
  check('reload keeps cruiserTransports and the two-shot rule',
    peer.hasTech('Germans', 'cruiserTransports')
    && cruiserBombardShots(peer, 'Germans') === 2);
}

if (failures) {
  console.error(`\n${failures} failed`);
  process.exit(1);
}
console.log('\nAll unified.118 Advanced Cruiser Transports checks passed');

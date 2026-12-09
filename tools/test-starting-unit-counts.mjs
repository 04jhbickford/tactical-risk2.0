// Modify starting units. Off is today's 25-unit army. On is one slider per type.
// A total of 0 cannot start. Half-tracks and tactical bombers are extra sliders.
// Run: node tools/test-starting-unit-counts.mjs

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

const { GAME_VERSION, SCHEMA_VERSION } = await import(pathToFileURL(join(root, 'src/version.js')));
const { stampAtLeast } = await import(pathToFileURL(join(root, 'tools/stamp-at-least.mjs')));
const { GameState, GAME_PHASES, RISK_STARTING_UNITS } = await import(pathToFileURL(join(root, 'src/state/gameState.js')));
const { registerBoard } = await import(pathToFileURL(join(root, 'src/map/boardCatalog.js')));
const {
  DEFAULT_GAME_OPTIONS,
  EMPTY_STARTING_ARMY_REASON,
  PROTECTED_OPTION_KEYS,
  settingsEditError,
  clampStartingUnitOptions,
  clampSyncedGameState,
  dealtStartingUnitTotal,
  describe,
  isStandardRules,
  mergeGameOptionsIntoSettings,
  normalizeGameOptions,
  optionsFromSettings,
  resolvedStartingUnits,
  scaleStartingUnits,
  startingSliderTypes,
  startingUnitsStartBlock,
} = await import(pathToFileURL(join(root, 'src/gameOptions.js')));
const { renderGameOptionsPanel } = await import(pathToFileURL(join(root, 'src/ui/gameOptionsPanel.js')));
const { Lobby } = await import(pathToFileURL(join(root, 'src/ui/lobby.js')));
const { resolveGuestReadyControl, resolveHostLobbyPrimaryCta } = await import(pathToFileURL(join(root, 'src/multiplayer/lobbyStart.js')));

let failures = 0;
const check = (label, cond, extra) => {
  if (!cond) {
    failures += 1;
    console.error('FAIL:', label, extra === undefined ? '' : extra);
  } else console.log('ok  :', label);
};

const TYPES = [...RISK_STARTING_UNITS.land, ...RISK_STARTING_UNITS.naval];
const CATALOG_TOTAL = TYPES.reduce((sum, row) => sum + row.quantity, 0);
const TERRITORIES = [
  { name: 'Germany', isWater: false, connections: ['Britain'], production: 10 },
  { name: 'Britain', isWater: false, connections: ['Germany'], production: 6 },
];

function zeroCounts(extra = {}) {
  const counts = {};
  for (const row of TYPES) counts[row.type] = 0;
  return { ...counts, ...extra };
}

function catalogTray(army = 'standard') {
  const scaled = scaleStartingUnits(RISK_STARTING_UNITS, army);
  return [...scaled.land, ...scaled.naval]
    .filter((row) => row.quantity > 0)
    .map((row) => ({ type: row.type, quantity: row.quantity }));
}

function trayOf(gs, playerId) {
  return (gs.unitsToPlace[playerId] || [])
    .filter((row) => (Number(row.quantity) || 0) > 0)
    .map((row) => ({ type: row.type, quantity: row.quantity }));
}

function trayTotal(rows) {
  return (rows || []).reduce((sum, row) => sum + row.quantity, 0);
}

function boot(gameOptions, players) {
  const gs = new GameState({ risk: { factions: [] } }, TERRITORIES, []);
  gs.initGame('risk', players || [
    { id: 'germans', name: 'Germany', isAI: false },
    { id: 'british', name: 'UK', isAI: true },
  ], {
    startingIPCs: 80,
    gameOptions,
  });
  return gs;
}

function freshState() {
  return new GameState({ risk: { factions: [] } }, TERRITORIES, []);
}

function sliderTag(html, type) {
  return html.match(new RegExp(`<input\\b[^>]*data-unit-type="${type}"[^>]*>`))?.[0] || null;
}

function sliderValue(html, type) {
  const tag = sliderTag(html, type);
  const count = tag?.match(/\bdata-count="(\d+)"/);
  return count ? Number(count[1]) : null;
}

function sliderPresent(html, type) {
  return !!sliderTag(html, type);
}

console.log('=== 1. Modify starting units defaults off to the catalog ===');
{
  check('catalog army is 25', CATALOG_TOTAL === 25);
  check('the default option is off', DEFAULT_GAME_OPTIONS.startingUnitsEnabled === false);
  const defaults = normalizeGameOptions(null);
  check('default toggle is off', defaults.startingUnitsEnabled === false);
  check('default keeps the old slider unset', defaults.startingUnits == null);
  check('defaults stay standard rules', isStandardRules(null) === true && describe(null) === 'Standard rules');
  const off = resolvedStartingUnits(RISK_STARTING_UNITS, { startingUnitsEnabled: false });
  check(
    'off returns exactly the catalog counts',
    TYPES.every((row) => off.counts[row.type] === row.quantity)
      && Object.keys(off.counts).length === TYPES.length,
    off.counts,
  );
  check('off deals 25 units', dealtStartingUnitTotal({ startingUnitsEnabled: false }) === 25);
  const standard = boot(null);
  const bare = boot(undefined);
  for (const player of standard.players) {
    check(
      `default tray matches the catalog for ${player.id}`,
      JSON.stringify(trayOf(standard, player.id)) === JSON.stringify(catalogTray('standard')),
    );
  }
  check(
    'an AI seat gets the same tray as the human',
    JSON.stringify(trayOf(standard, 'germans')) === JSON.stringify(trayOf(standard, 'british')),
  );
  check(
    'default settings deal the same tray as a game with no options',
    standard.players.every((player) => (
      JSON.stringify(trayOf(standard, player.id)) === JSON.stringify(trayOf(bare, player.id))
    )),
  );
  const ignored = boot({
    startingUnitsEnabled: false,
    tacticalBombers: true,
    mechanizedInfantry: true,
    startingUnitCounts: { infantry: 1, tacticalBomber: 4, mechanizedInfantry: 4 },
  });
  check(
    'off ignores stored counts and extra units',
    ignored.players.every((player) => (
      JSON.stringify(trayOf(ignored, player.id)) === JSON.stringify(catalogTray('standard'))
    )),
  );
  const light = boot({ startingArmy: 'light' });
  check(
    'light army still scales the catalog',
    light.players.every((player) => (
      JSON.stringify(trayOf(light, player.id)) === JSON.stringify(catalogTray('light'))
    )),
  );
  const host = renderGameOptionsPanel(null, { editable: true });
  check('the lobby labels the toggle Modify starting units', host.includes('>Modify starting units</span>'));
  check('the old Starting units label is gone', !host.includes('>Starting units</span>'));
  check('the lobby has the toggle', host.includes('data-go="startingUnitsEnabled"') && host.includes('role="switch"'));
  check('the default toggle is off', /data-go="startingUnitsEnabled"[^>]*aria-checked="false"/.test(host));
  check('per-type sliders hide when the toggle is off', /class="go-unit-counts"[^>]*hidden/.test(host));
  check('the single starting-units slider is gone', !host.includes('id="go-startingUnits"'));
  const opened = renderGameOptionsPanel({ startingUnitsEnabled: true }, { editable: true });
  check('turning the toggle on shows the sliders', !/class="go-unit-counts"[^>]*hidden/.test(opened));
  for (const row of TYPES) {
    check(
      `lobby slider for ${row.type} starts at the catalog count`,
      sliderValue(opened, row.type) === row.quantity,
      sliderValue(opened, row.type),
    );
  }
  check('off is not described as no starting units', !describe({ startingUnitsEnabled: false }).includes('no starting units'));
}

console.log('=== 2. a zero total cannot start, and load or sync clamps it ===');
{
  const zeros = { startingUnitsEnabled: true, startingUnitCounts: zeroCounts() };
  check('slider total 0 is blocked', startingUnitsStartBlock(zeros) === EMPTY_STARTING_ARMY_REASON);
  check('the standard army is not blocked', startingUnitsStartBlock(null) === '');
  const zeroPanel = renderGameOptionsPanel(zeros, { editable: true });
  check('the options panel shows the reason', zeroPanel.includes(EMPTY_STARTING_ARMY_REASON));
  const lobby = Object.create(Lobby.prototype);
  Object.assign(lobby, {
    setup: {
      risk: {
        factions: [
          { id: 'germans', name: 'Germany', color: '#222', flag: 'germany.png' },
          { id: 'british', name: 'UK', color: '#333', flag: 'uk.png' },
        ],
      },
    },
    mode: 'local-setup',
    selectedPlayers: ['germans', 'british'],
    gameOptions: normalizeGameOptions(zeros),
    playerNames: {},
    playerColors: {},
    playerAI: {},
    playerTeams: {},
    mapId: 'classic',
    _optionsOpen: false,
  });
  const setup = lobby._renderLocalSetupColumn();
  check('Start stays labelled Start', /data-action="start"[^>]*>\s*Start\s*</.test(setup));
  check('Start is disabled at zero', /data-action="start"[^>]*disabled/.test(setup));
  check('Start shows the reason', setup.includes(EMPTY_STARTING_ARMY_REASON));
  lobby.gameOptions = normalizeGameOptions({ startingUnitsEnabled: true, startingUnitCounts: { infantry: 1 } });
  const openSetup = lobby._renderLocalSetupColumn();
  check('a positive total enables Start',
    /data-action="start"(?![^>]*disabled)/.test(openSetup) && !openSetup.includes(EMPTY_STARTING_ARMY_REASON));
  const hostCta = resolveHostLobbyPrimaryCta({
    isHost: true,
    playerCount: 2,
    allHaveFactions: true,
    hostHasFaction: true,
    gameOptions: zeros,
  });
  check('host Start is disabled at zero', hostCta.disabled === true && hostCta.label === 'Start Game');
  check('host Start shows the reason', hostCta.hint === EMPTY_STARTING_ARMY_REASON);
  const ready = resolveGuestReadyControl({ hasFaction: true, isReady: false, gameOptions: zeros });
  check('Ready is disabled at zero', ready.disabled === true && ready.label === 'Ready Up');
  check('Ready shows the reason', ready.hint === EMPTY_STARTING_ARMY_REASON);
  const open = resolveGuestReadyControl({ hasFaction: true, isReady: false, gameOptions: null });
  check('Ready is enabled for the standard army', open.disabled === false && open.hint === '');

  const started = boot(zeros);
  check('starting at zero is clamped off', started.gameOptions.startingUnitsEnabled === false);
  check(
    'a clamped start deals the catalog to every seat',
    started.players.every((player) => (
      JSON.stringify(trayOf(started, player.id)) === JSON.stringify(catalogTray('standard'))
    )),
  );

  const live = boot({ startingUnitsEnabled: true, startingUnitCounts: { infantry: 4, artillery: 2, transport: 1 } });
  const saved = live.toJSON();
  saved.gameOptions = {
    ...saved.gameOptions,
    startingUnitsEnabled: true,
    startingUnitCounts: zeroCounts(),
  };
  for (const id of Object.keys(saved.unitsToPlace || {})) saved.unitsToPlace[id] = [];
  const loaded = freshState();
  loaded.loadFromJSON(saved);
  check('load clamps a zero army off', loaded.gameOptions.startingUnitsEnabled === false);
  check(
    'load refills an empty opening tray to 25',
    loaded.players.every((player) => trayTotal(trayOf(loaded, player.id)) === 25),
  );
  const synced = clampSyncedGameState({
    phase: 'capital_placement',
    gameOptions: zeros,
  });
  check('sync clamps a zero army', dealtStartingUnitTotal(synced.gameOptions) === 25);
  check('sync leaves a custom army alone', dealtStartingUnitTotal(clampSyncedGameState({
    gameOptions: { startingUnitsEnabled: true, startingUnitCounts: { infantry: 4 } },
  }).gameOptions) > 0 && clampSyncedGameState({
    gameOptions: { startingUnitsEnabled: true, startingUnitCounts: { infantry: 4 } },
  }).gameOptions.startingUnitCounts.infantry === 4);
  const syncSrc = readFileSync(join(root, 'src/multiplayer/syncManager.js'), 'utf8');
  check('game sync calls the clamp', syncSrc.includes('clampSyncedGameState('));
  const kept = mergeGameOptionsIntoSettings({ password: 'nope' }, {
    startingUnitsEnabled: true,
    startingUnitCounts: zeroCounts(),
  });
  check('lobby sync still carries a zero total', startingUnitsStartBlock(kept.gameOptions) === EMPTY_STARTING_ARMY_REASON);
  check('clamp on that synced zero restores 25', dealtStartingUnitTotal(clampStartingUnitOptions(kept.gameOptions)) === 25);
}

console.log('=== 3. half-tracks and tactical bombers ===');
{
  const plain = renderGameOptionsPanel({ startingUnitsEnabled: true }, { editable: true });
  check('tactical bomber slider hides while the option is off', !sliderPresent(plain, 'tacticalBomber'));
  check('half-track slider hides while the option is off', !sliderPresent(plain, 'mechanizedInfantry'));
  const tacOnly = renderGameOptionsPanel({
    startingUnitsEnabled: true,
    tacticalBombers: true,
  }, { editable: true });
  check('tactical bomber slider starts at 0', sliderValue(tacOnly, 'tacticalBomber') === 0);
  check('half-track slider stays hidden', !sliderPresent(tacOnly, 'mechanizedInfantry'));
  const mechOnly = renderGameOptionsPanel({
    startingUnitsEnabled: true,
    mechanizedInfantry: true,
  }, { editable: true });
  check('half-track slider starts at 0', sliderValue(mechOnly, 'mechanizedInfantry') === 0);
  check('tactical bomber slider stays hidden', !sliderPresent(mechOnly, 'tacticalBomber'));
  const bothOff = resolvedStartingUnits(RISK_STARTING_UNITS, {
    startingUnitsEnabled: true,
    tacticalBombers: false,
    mechanizedInfantry: false,
    startingUnitCounts: { tacticalBomber: 5, mechanizedInfantry: 5, infantry: 9 },
  });
  check('an option that is off forces that count to 0',
    bothOff.counts.tacticalBomber == null && bothOff.counts.mechanizedInfantry == null
      && !bothOff.land.some((row) => row.type === 'tacticalBomber' || row.type === 'mechanizedInfantry'));
  const dropped = normalizeGameOptions({
    startingUnitsEnabled: true,
    tacticalBombers: false,
    mechanizedInfantry: false,
    startingUnitCounts: { tacticalBomber: 5, mechanizedInfantry: 5, infantry: 4 },
  });
  check('normalize drops a count whose option is off',
    dropped.startingUnitCounts?.tacticalBomber == null
      && dropped.startingUnitCounts?.mechanizedInfantry == null
      && dropped.startingUnitCounts?.infantry === 4);
  const idle = boot({ tacticalBombers: true, mechanizedInfantry: true });
  check(
    'options on with the toggle off add nothing to the 25',
    idle.players.every((player) => trayTotal(trayOf(idle, player.id)) === 25)
      && !Object.values(idle.unitsToPlace).some((rows) => (rows || []).some((row) => (
        row.type === 'tacticalBomber' || row.type === 'mechanizedInfantry'
      ))),
  );
  const armed = boot({
    startingUnitsEnabled: true,
    tacticalBombers: true,
    mechanizedInfantry: true,
    startingUnitCounts: { tacticalBomber: 2, mechanizedInfantry: 3 },
  });
  check('the two extra counts add to the total', dealtStartingUnitTotal(armed.gameOptions) === 25 + 2 + 3);
  check(
    'each seat receives the extra units',
    armed.players.every((player) => {
      const tray = trayOf(armed, player.id);
      const tac = tray.find((row) => row.type === 'tacticalBomber');
      const mech = tray.find((row) => row.type === 'mechanizedInfantry');
      return tac?.quantity === 2 && mech?.quantity === 3;
    }),
  );
  check(
    'slider order puts the bomber with fighters and the half-track with infantry',
    startingSliderTypes({ tacticalBombers: true, mechanizedInfantry: true }).join(',')
      === 'bomber,fighter,tacticalBomber,armour,artillery,infantry,mechanizedInfantry,factory,battleship,carrier,cruiser,destroyer,submarine,transport',
  );
}

console.log('=== 4. stamp at least V2.81.57-unified.79, schema 12 ===');
{
  const html = readFileSync(join(root, 'index.html'), 'utf8');
  check('display stamp is this release or later than .79', stampAtLeast(GAME_VERSION, 'V2.81.57-unified.79'));
  check('schema stays 12', SCHEMA_VERSION === 12);
  check('a started game saves schema 12', boot(null).toJSON().version === 12);
  check('index.html pins the same stamp',
    html.includes(`name="tr-game-version" content="${GAME_VERSION}"`)
      && html.includes(`window.__TR_GAME_VERSION = '${GAME_VERSION}'`)
      && html.includes(`var LOCKED = '${GAME_VERSION}'`)
      && html.includes(`style.css?v=${GAME_VERSION}`)
      && html.includes(`src/main.js?v=${GAME_VERSION}`));
}

console.log('=== save, load, and lobby sync carry the sliders ===');
{
  const counts = zeroCounts({ infantry: 4, artillery: 2, transport: 1, tacticalBomber: 2 });
  const custom = boot({
    startingUnitsEnabled: true,
    tacticalBombers: true,
    startingUnitCounts: counts,
  });
  check(
    'the human and the AI deal the same custom tray',
    JSON.stringify(trayOf(custom, 'germans')) === JSON.stringify(trayOf(custom, 'british'))
      && trayOf(custom, 'germans').find((row) => row.type === 'infantry')?.quantity === 4
      && trayOf(custom, 'germans').find((row) => row.type === 'tacticalBomber')?.quantity === 2,
  );
  const saved = custom.toJSON();
  const loaded = freshState();
  loaded.loadFromJSON(saved);
  check('save and load keep the toggle on', loaded.gameOptions.startingUnitsEnabled === true);
  check('save and load keep the infantry count', loaded.gameOptions.startingUnitCounts?.infantry === 4);
  check('save and load keep the tactical bomber count', loaded.gameOptions.startingUnitCounts?.tacticalBomber === 2);
  check(
    'save and load keep each seat tray',
    custom.players.every((player) => (
      JSON.stringify(trayOf(loaded, player.id)) === JSON.stringify(trayOf(custom, player.id))
    )),
  );
  const merged = mergeGameOptionsIntoSettings({ password: 'nope' }, {
    startingUnitsEnabled: true,
    tacticalBombers: true,
    mechanizedInfantry: true,
    startingUnitCounts: { infantry: 4, tacticalBomber: 2, mechanizedInfantry: 3 },
  });
  check('lobby settings sync the toggle', merged.gameOptions.startingUnitsEnabled === true);
  check('lobby settings sync infantry', merged.gameOptions.startingUnitCounts?.infantry === 4);
  check('lobby settings sync the tactical bomber', merged.gameOptions.startingUnitCounts?.tacticalBomber === 2);
  check('lobby settings sync the half-track', merged.gameOptions.startingUnitCounts?.mechanizedInfantry === 3);
  const roundTrip = optionsFromSettings(merged);
  check('a joiner reads the same slider values',
    roundTrip.startingUnitCounts?.infantry === 4
      && roundTrip.startingUnitCounts?.tacticalBomber === 2
      && roundTrip.startingUnitCounts?.mechanizedInfantry === 3);

  const legacy = normalizeGameOptions({ startingUnits: 3 });
  check('legacy single value keeps the number', legacy.startingUnits === 3);
  check('legacy single value turns the toggle on', legacy.startingUnitsEnabled === true);
  check(
    'legacy single value maps onto one count per type',
    TYPES.every((row) => legacy.startingUnitCounts?.[row.type] === 3),
  );
  const dealt = boot({ startingUnits: 3 });
  const flat = TYPES.map((row) => ({ type: row.type, quantity: 3 }));
  check(
    'legacy single value still deals that count of each type',
    dealt.players.every((player) => JSON.stringify(trayOf(dealt, player.id)) === JSON.stringify(flat)),
  );
  const cleared = normalizeGameOptions({ startingUnits: -1 });
  check('the old detent still stores no single value', cleared.startingUnits == null && cleared.startingUnitsEnabled === false);
  check('a missing count does not invent a custom map', cleared.startingUnitCounts == null);
}

console.log('=== 5. a guest cannot edit sliders; historical setups ignore them ===');
{
  check('a non-host is refused', settingsEditError({ isHost: false }) === 'Only host can update settings');
  check('the host is allowed', settingsEditError({ isHost: true }) === null);
  check('lobby settings protect the toggle and the counts',
    PROTECTED_OPTION_KEYS.includes('startingUnitsEnabled')
      && PROTECTED_OPTION_KEYS.includes('startingUnitCounts'));
  const guest = renderGameOptionsPanel({ startingUnitsEnabled: true, startingUnitCounts: { infantry: 4 } }, { editable: false });
  check('a guest sees On and the counts as text',
    guest.includes('>Modify starting units</span>')
      && guest.includes('>On<')
      && guest.includes('>Infantry</span>')
      && guest.includes('go-readonly')
      && guest.includes('>4</span>'));
  check('a guest gets no sliders or switch to change them',
    !guest.includes('role="switch"')
      && !guest.includes('type="range"')
      && !sliderPresent(guest, 'infantry'));
}

{
  const readJson = (rel) => JSON.parse(readFileSync(join(root, rel), 'utf8'));
  const classic = {
    setup: readJson('data/setup.json'),
    territories: readJson('data/territories.json'),
    continents: readJson('data/continents.json'),
  };
  const pacific = {
    setup: readJson('data/maps/pacific/setup.json'),
    territories: readJson('data/maps/pacific/territories.json'),
    continents: readJson('data/maps/pacific/continents.json'),
  };
  registerBoard('classic', classic);
  registerBoard('pacific', pacific);
  const custom = {
    startingUnitsEnabled: true,
    startingUnitCounts: Object.fromEntries(TYPES.map((row) => [row.type, 20])),
  };
  const seats = (setup, count) => setup.risk.factions.slice(0, count).map((faction, index) => ({
    ...faction,
    isAI: index > 0,
  }));
  const tally = (gs) => {
    const out = {};
    for (const stacks of Object.values(gs.units || {})) {
      for (const unit of stacks || []) {
        const key = `${unit.owner}:${unit.type}`;
        out[key] = (out[key] || 0) + (Number(unit.quantity) || 0);
      }
    }
    return out;
  };
  const trayQty = (gs) => (gs.players || []).reduce((sum, player) => (
    sum + (gs.unitsToPlace?.[player.id] || []).reduce((inner, row) => inner + (Number(row.quantity) || 0), 0)
  ), 0);
  const classicOff = new GameState(classic.setup, classic.territories, classic.continents);
  classicOff.initGame('classic', seats(classic.setup, 5), { mapId: 'classic' });
  const classicOn = new GameState(classic.setup, classic.territories, classic.continents);
  classicOn.initGame('classic', seats(classic.setup, 5), { mapId: 'classic', gameOptions: custom });
  check('Classic historical setup skips placement', classicOff.phase === GAME_PHASES.PLAYING && trayQty(classicOff) === 0);
  check('Classic historical units ignore the sliders',
    classicOn.phase === GAME_PHASES.PLAYING
      && trayQty(classicOn) === 0
      && JSON.stringify(tally(classicOn)) === JSON.stringify(tally(classicOff)));
  const pacificOff = new GameState(pacific.setup, pacific.territories, pacific.continents);
  pacificOff.initGame('risk', seats(pacific.setup, 5), { mapId: 'pacific', gameOptions: { territorySetup: 'pacific1940' } });
  const pacificOn = new GameState(pacific.setup, pacific.territories, pacific.continents);
  pacificOn.initGame('risk', seats(pacific.setup, 5), { mapId: 'pacific', gameOptions: { ...custom, territorySetup: 'pacific1940' } });
  check('Pacific 1940 skips placement', pacificOff.phase === GAME_PHASES.PLAYING && trayQty(pacificOff) === 0);
  check('Pacific 1940 units ignore the sliders',
    pacificOn.phase === GAME_PHASES.PLAYING
      && trayQty(pacificOn) === 0
      && JSON.stringify(tally(pacificOn)) === JSON.stringify(tally(pacificOff)));
}


if (failures) {
  console.error(`\n${failures} failed`);
  process.exit(1);
}
console.log('\nAll starting-unit count checks passed');

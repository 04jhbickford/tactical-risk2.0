// Lobby starting units: on/off toggle plus one count per starting type.
// Run: node tools/test-starting-unit-counts.mjs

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

const { GameState, RISK_STARTING_UNITS } = await import(pathToFileURL(join(root, 'src/state/gameState.js')));
const {
  describe,
  isStandardRules,
  mergeGameOptionsIntoSettings,
  normalizeGameOptions,
  optionsFromSettings,
  scaleStartingUnits,
} = await import(pathToFileURL(join(root, 'src/gameOptions.js')));
const { renderGameOptionsPanel } = await import(pathToFileURL(join(root, 'src/ui/gameOptionsPanel.js')));

let failures = 0;
const check = (label, cond, extra) => {
  if (!cond) {
    failures += 1;
    console.error('FAIL:', label, extra === undefined ? '' : extra);
  } else console.log('ok  :', label);
};

const TYPES = [...RISK_STARTING_UNITS.land, ...RISK_STARTING_UNITS.naval];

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

function boot(gameOptions) {
  const gs = new GameState(
    { risk: { factions: [] } },
    [
      { name: 'Germany', isWater: false, connections: ['Britain'], production: 10 },
      { name: 'Britain', isWater: false, connections: ['Germany'], production: 6 },
    ],
    [],
  );
  gs.initGame('risk', [
    { id: 'germans', name: 'Germany', isAI: false },
    { id: 'british', name: 'UK', isAI: false },
  ], {
    startingIPCs: 80,
    gameOptions,
  });
  return gs;
}

function sliderValue(html, type) {
  const match = html.match(new RegExp(`data-unit-type="${type}"[^>]*\\bdata-count="(\\d+)"`));
  return match ? Number(match[1]) : null;
}

console.log('=== starting unit toggle and per-type counts ===');

{
  const defaults = normalizeGameOptions(null);
  check('default toggle is on', defaults.startingUnitsEnabled === true);
  check('default keeps the old slider unset', defaults.startingUnits == null);
  check('defaults stay standard rules', isStandardRules(null) === true && describe(null) === 'Standard rules');
  const standard = boot(null);
  const bare = boot(undefined);
  for (const player of standard.players) {
    check(
      `default tray matches the catalog for ${player.id}`,
      JSON.stringify(trayOf(standard, player.id)) === JSON.stringify(catalogTray('standard')),
    );
  }
  check(
    'default settings deal the same tray as a game with no options',
    standard.players.every((player) => (
      JSON.stringify(trayOf(standard, player.id)) === JSON.stringify(trayOf(bare, bare.players.find((seat) => seat.id === player.id)?.id))
    )),
  );
  const light = boot({ startingArmy: 'light' });
  for (const player of light.players) {
    check(
      `light army still scales the catalog for ${player.id}`,
      JSON.stringify(trayOf(light, player.id)) === JSON.stringify(catalogTray('light')),
    );
  }
}

{
  const off = boot({ startingUnitsEnabled: false, tacticalBombers: true });
  for (const player of off.players) {
    check(`toggle off deals no starting tray for ${player.id}`, trayOf(off, player.id).length === 0);
  }
  const lands = Object.values(off.units);
  check(
    'toggle off still deals one infantry on each territory',
    lands.length === 2 && lands.every((stack) => stack.some((unit) => unit.type === 'infantry' && unit.quantity === 1)),
  );
  check(
    'toggle off adds no tactical bomber',
    !Object.values(off.unitsToPlace).some((rows) => (rows || []).some((row) => row.type === 'tacticalBomber' && row.quantity > 0)),
  );
}

{
  const counts = {};
  for (const row of TYPES) counts[row.type] = 0;
  counts.infantry = 4;
  counts.artillery = 2;
  counts.transport = 1;
  const custom = boot({ startingUnitsEnabled: true, startingUnitCounts: counts });
  const want = [
    { type: 'artillery', quantity: 2 },
    { type: 'infantry', quantity: 4 },
    { type: 'transport', quantity: 1 },
  ];
  for (const player of custom.players) {
    check(
      `toggle on deals exactly the configured counts for ${player.id}`,
      JSON.stringify(trayOf(custom, player.id)) === JSON.stringify(want),
      JSON.stringify(trayOf(custom, player.id)),
    );
  }
  const stored = normalizeGameOptions({ startingUnitsEnabled: true, startingUnitCounts: counts });
  check(
    'configured counts round-trip on the settings object',
    TYPES.every((row) => stored.startingUnitCounts?.[row.type] === counts[row.type]),
  );
  check('custom counts are not standard rules', isStandardRules(stored) === false);
  check('custom counts are named in the summary', describe(stored).includes('chosen starting units'));
}

{
  const legacy = normalizeGameOptions({ startingUnits: 3 });
  check('legacy single value keeps the number', legacy.startingUnits === 3);
  check('legacy single value turns the toggle on', legacy.startingUnitsEnabled === true);
  check(
    'legacy single value maps onto one count per type',
    TYPES.every((row) => legacy.startingUnitCounts?.[row.type] === 3)
      && Object.keys(legacy.startingUnitCounts || {}).length === TYPES.length,
  );
  const loaded = optionsFromSettings({ gameOptions: { startingUnits: 5 } });
  check(
    'a saved lobby with only the old value loads the new fields',
    loaded.startingUnitsEnabled === true
      && TYPES.every((row) => loaded.startingUnitCounts?.[row.type] === 5),
  );
  const dealt = boot({ startingUnits: 3 });
  const flat = TYPES.map((row) => ({ type: row.type, quantity: 3 }));
  for (const player of dealt.players) {
    check(
      `legacy single value still deals that count of each type for ${player.id}`,
      JSON.stringify(trayOf(dealt, player.id)) === JSON.stringify(flat),
    );
  }
  const cleared = normalizeGameOptions({ startingUnits: -1 });
  check('the old detent still stores no single value', cleared.startingUnits == null && cleared.startingUnitsEnabled === true);
  check('a missing count does not invent a custom map', cleared.startingUnitCounts == null);
}

{
  const merged = mergeGameOptionsIntoSettings(
    { password: 'nope' },
    { startingUnitsEnabled: false, startingUnitCounts: { infantry: 2 } },
  );
  check('lobby settings sync the toggle', merged.gameOptions.startingUnitsEnabled === false);
  check('lobby settings sync the per-type counts', merged.gameOptions.startingUnitCounts?.infantry === 2);
  check('turning starting units off is not standard', isStandardRules({ startingUnitsEnabled: false }) === false);
  check('turning starting units off is named', describe({ startingUnitsEnabled: false }).includes('no starting units'));
}

{
  const host = renderGameOptionsPanel(null, { editable: true });
  check('the lobby has a starting-units toggle', host.includes('data-go="startingUnitsEnabled"') && host.includes('role="switch"'));
  check('the default toggle is on', /data-go="startingUnitsEnabled"[^>]*aria-checked="true"/.test(host));
  check('the single starting-units slider is gone', !host.includes('id="go-startingUnits"'));
  for (const row of TYPES) {
    check(
      `lobby slider for ${row.type} defaults to the catalog count`,
      sliderValue(host, row.type) === row.quantity,
      sliderValue(host, row.type),
    );
  }
  const off = renderGameOptionsPanel({ startingUnitsEnabled: false }, { editable: true });
  check('the off toggle is unchecked', /data-go="startingUnitsEnabled"[^>]*aria-checked="false"/.test(off));
  check('per-type sliders hide when the toggle is off', /class="go-unit-counts"[^>]*hidden/.test(off));
  const legacy = renderGameOptionsPanel({ startingUnits: 2 }, { editable: true });
  check(
    'a legacy single value paints every slider at that count',
    TYPES.every((row) => sliderValue(legacy, row.type) === 2),
  );
}

if (failures) {
  console.error(`\n${failures} failed`);
  process.exit(1);
}
console.log('\nAll starting-unit count checks passed');

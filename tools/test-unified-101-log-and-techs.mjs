// V2.81.57-unified.108 — right-pane Log phase order (no Moves bucket) and
// Players-tab own technologies under the own player name.
// Run: node tools/test-unified-101-log-and-techs.mjs

import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const mem = new Map();
globalThis.localStorage = {
  get length() { return mem.size; },
  key(index) { return [...mem.keys()][index] ?? null; },
  getItem(key) { return mem.has(key) ? mem.get(key) : null; },
  setItem(key, value) { mem.set(key, String(value)); },
  removeItem(key) { mem.delete(key); },
};

function makeEl() {
  return {
    id: '',
    className: '',
    innerHTML: '',
    style: {},
    children: [],
    classList: { add() {}, remove() {}, contains() { return false; }, toggle() { return false; } },
    appendChild(child) { this.children.push(child); return child; },
    querySelector() { return null; },
    querySelectorAll() { return []; },
    addEventListener() {},
    setAttribute() {},
    getAttribute() { return null; },
    contains() { return false; },
  };
}
globalThis.document ??= {
  getElementById() { return makeEl(); },
  createElement() { return makeEl(); },
  documentElement: { classList: { add() {}, remove() {}, toggle() {} } },
  body: makeEl(),
  addEventListener() {},
};
globalThis.Image ??= class Image { set src(_) {} };

const { GAME_VERSION, SCHEMA_VERSION } = await import(pathToFileURL(join(root, 'src/version.js')).href);
const { GameState, GAME_PHASES, TURN_PHASES } = await import(pathToFileURL(join(root, 'src/state/gameState.js')).href);
const { ActionLog, buildLogDisclosure } = await import(pathToFileURL(join(root, 'src/ui/actionLog.js')).href);
const { PlayerPanel } = await import(pathToFileURL(join(root, 'src/ui/playerPanel.js')).href);

const STAMP = 'V2.81.57-unified.108';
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
  gs._emitLedger = () => {};
}

function phaseTitles(tree, turnTitle) {
  const turn = tree[0]?.turns?.find((item) => item.title === turnTitle) || tree[0]?.turns?.[0];
  return (turn?.phases || []).map((phase) => phase.title);
}

function entriesUnder(tree, title) {
  const turn = tree[0]?.turns?.[0];
  return (turn?.phases || []).find((phase) => phase.title === title)?.entries || [];
}

function namedFive(titles) {
  const want = ['Purchases', 'Combat Moves', 'Conduct Combat', 'Non-Combat Moves', 'Mobilize'];
  const got = titles.filter((title) => want.includes(title));
  return got.join('|') === want.join('|');
}

console.log('=== stamp ===');
{
  const html = readFileSync(join(root, 'index.html'), 'utf8');
  check('display stamp is V2.81.57-unified.108', GAME_VERSION === STAMP);
  check('schema stays 12', SCHEMA_VERSION === 12);
  check('index.html pins .101', [
    'name="tr-game-version" content="V2.81.57-unified.108"',
    "window.__TR_GAME_VERSION = 'V2.81.57-unified.108'",
    "var LOCKED = 'V2.81.57-unified.108'",
    'style.css?v=V2.81.57-unified.108',
    'src/main.js?v=V2.81.57-unified.108',
  ].every((pin) => html.includes(pin)));
  check('no .100 pin remains', !html.includes('unified.100'));
}

console.log('=== log: no Moves bucket, combat vs non-combat, canonical order ===');
{
  const player = { id: 'germans', name: 'Germany', color: '#555' };
  const log = new ActionLog();
  log.logTurnStart(player, 1);
  log.logPhaseChange('Purchase Units', player);
  log.log('purchase', { message: 'Germany purchased 2 Infantry', units: [{ type: 'infantry', quantity: 2 }] }, player);
  log.logPhaseChange('Combat Movement', player);
  log.logAttack('Germany', 'Poland', player, null, [{ type: 'infantry', quantity: 2 }]);
  log.logPhaseChange('Conduct Combat', player);
  log.log('combat', { message: 'Battle at Poland', territory: 'Poland' }, player);
  log.logPhaseChange('Non-Combat Movement', player);
  log.logNonCombatMove('Poland', 'Germany', [{ type: 'infantry', quantity: 1 }], player);
  log.logPhaseChange('Mobilize Units', player);
  log.logMobilize(player, [{ type: 'infantry', quantity: 1 }], 'Germany');

  const tree = buildLogDisclosure(log.entries);
  const titles = phaseTitles(tree, 'Germany Turn 1');
  check('no Moves section is emitted', !titles.includes('Moves'), titles);
  check('named sections appear in turn order', namedFive(titles), titles);
  check('the combat move sits under Combat Moves',
    entriesUnder(tree, 'Combat Moves').some((entry) => entry.type === 'attack' || String(entry.data?.message || '').includes('Poland')),
    entriesUnder(tree, 'Combat Moves').map((entry) => entry.data?.message));
  check('the non-combat move sits under Non-Combat Moves',
    entriesUnder(tree, 'Non-Combat Moves').some((entry) => entry.type === 'ncm'),
    entriesUnder(tree, 'Non-Combat Moves').map((entry) => entry.data?.message));
}

console.log('=== log: unphased and legacy moves still file by type ===');
{
  const player = { id: 'germans', name: 'Germany', color: '#555' };
  const entries = [
    { type: 'turn', round: 2, player, data: { message: 'Round 2 - Germany turn begins' } },
    { type: 'attack', round: 2, player, data: { message: 'Germany moved 1 infantry from Germany to Poland', from: 'Germany', to: 'Poland', units: [{ type: 'infantry', quantity: 1 }] } },
    { type: 'ncm', round: 2, player, data: { message: 'Germany moved 1 infantry from Poland to Germany', from: 'Poland', to: 'Germany', units: [{ type: 'infantry', quantity: 1 }] } },
    { type: 'archived', round: 2, player, data: { message: 'Germany moved 1 tank from Germany to Poland' } },
  ];
  const tree = buildLogDisclosure(entries);
  const titles = phaseTitles(tree, 'Germany Turn 2');
  const text = JSON.stringify(tree);
  check('legacy lines never open a Moves section', !titles.includes('Moves') && !text.includes('"title":"Moves"'), titles);
  check('an unphased attack files under Combat Moves',
    entriesUnder(tree, 'Combat Moves').some((entry) => entry.type === 'attack'),
    titles);
  check('an unphased ncm files under Non-Combat Moves',
    entriesUnder(tree, 'Non-Combat Moves').some((entry) => entry.type === 'ncm'),
    titles);
  check('an archived moved line is not dropped',
    text.includes('Germany moved 1 tank from Germany to Poland'),
    text);
}

console.log('=== log: out-of-order headers still sort to turn order ===');
{
  const player = { id: 'germans', name: 'Germany', color: '#555' };
  const log = new ActionLog();
  log.logTurnStart(player, 3);
  log.logPhaseChange('Combat Movement', player);
  log.logAttack('Germany', 'Poland', player, null, [{ type: 'infantry', quantity: 1 }]);
  log.logPhaseChange('Purchase Units', player);
  log.log('purchase', { message: 'Germany purchased 1 Infantry' }, player);
  log.logPhaseChange('Mobilize Units', player);
  log.logMobilize(player, [{ type: 'infantry', quantity: 1 }], 'Germany');
  log.logPhaseChange('Non-Combat Movement', player);
  log.logNonCombatMove('Poland', 'Germany', [{ type: 'infantry', quantity: 1 }], player);
  log.logPhaseChange('Conduct Combat', player);
  log.log('combat', { message: 'Battle at Poland' }, player);
  const titles = phaseTitles(buildLogDisclosure(log.entries), 'Germany Turn 3');
  check('scrambled headers still read Purchases → Combat Moves → Conduct Combat → Non-Combat Moves → Mobilize',
    namedFive(titles), titles);
}

console.log('=== Players tab: own technologies sit under the own name ===');
{
  const lands = [
    { name: 'Germany', isWater: false, connections: ['Poland'], production: 10 },
    { name: 'Britain', isWater: false, connections: [], production: 8 },
  ];
  const gs = new GameState({ risk: { factions: [] } }, lands, []);
  gs.players = [
    { id: 'germans', name: 'Germany', color: '#555', oderId: 'local-user' },
    { id: 'british', name: 'UK', color: '#246', oderId: 'other-user' },
  ];
  gs.currentPlayerIndex = 0;
  gs.phase = GAME_PHASES.PLAYING;
  gs.turnPhase = TURN_PHASES.PURCHASE;
  gs.round = 1;
  gs.playerState = {
    germans: { ipcs: 40, capitalTerritory: 'Germany', hasPlacedCapital: true },
    british: { ipcs: 30, capitalTerritory: 'Britain', hasPlacedCapital: true },
  };
  gs.territoryState = {
    Germany: { owner: 'germans', isCapital: true },
    Britain: { owner: 'british', isCapital: true },
  };
  gs.units = {
    Germany: [{ type: 'infantry', quantity: 2, owner: 'germans' }],
    Britain: [{ type: 'infantry', quantity: 2, owner: 'british' }],
  };
  gs.playerTechs = {
    germans: { techTokens: 0, unlockedTechs: ['jets'] },
    british: { techTokens: 0, unlockedTechs: ['heavyBombers'] },
  };
  quiet(gs);

  const panel = new PlayerPanel();
  panel.gameState = gs;
  const single = panel._renderStatsTab(gs.currentPlayer);
  check('single-player own Jets sit on the Germany card',
    single.includes('Jets') && single.includes('Heavy Bombers'),
    single.slice(0, 400));
  check('own techs use the same chip markup as opponents',
    (single.match(/pp-tech-name/g) || []).length >= 2
    && single.includes('<span class="pp-tech-name">Jets</span>')
    && single.includes('<span class="pp-tech-name">Heavy Bombers</span>'),
    single);
  check('own techs are not parked in a separate Your Technologies block',
    !single.includes('Your Technologies'));

  gs.isMultiplayer = true;
  panel.localUserId = 'local-user';
  const multi = panel._renderStatsTab(gs.players[1]);
  check('multiplayer own Jets still sit under Germany',
    multi.includes('<span class="pp-tech-name">Jets</span>')
    && multi.includes('<span class="pp-tech-name">Heavy Bombers</span>')
    && !multi.includes('Your Technologies'),
    multi);

  gs.players[1].isAI = false;
  gs.currentPlayerIndex = 1;
  panel.localUserId = null;
  gs.isMultiplayer = false;
  const hotseat = panel._renderStatsTab(gs.currentPlayer);
  check('hotseat still lists both players technologies on their cards',
    hotseat.includes('<span class="pp-tech-name">Jets</span>')
    && hotseat.includes('<span class="pp-tech-name">Heavy Bombers</span>'));
}

if (failures) {
  console.error(`\n${failures} failed`);
  process.exit(1);
}
console.log('\nAll unified.101 log and tech checks passed');

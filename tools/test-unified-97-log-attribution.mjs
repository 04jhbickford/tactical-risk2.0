// V2.81.57-unified.121 — Log files each capital under the seat who placed it.
// Run: node tools/test-unified-97-log-attribution.mjs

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

const { GAME_VERSION, SCHEMA_VERSION } = await import(pathToFileURL(join(root, 'src/version.js')).href);
const { GameState, GAME_PHASES, TURN_PHASES } = await import(pathToFileURL(join(root, 'src/state/gameState.js')).href);
const actionMod = await import(pathToFileURL(join(root, 'src/ui/actionLog.js')).href);
const { PlayerPanel } = await import(pathToFileURL(join(root, 'src/ui/playerPanel.js')).href);
const { AIController } = await import(pathToFileURL(join(root, 'src/ai/aiController.js')).href);
const { ActionLog, buildLogDisclosure } = actionMod;
const formatCapitalLine = actionMod.formatCapitalLine
  || ((territory) => {
    const place = String(territory ?? '').replace(/\s+/g, ' ').trim();
    return place ? `Initial Capital Deployment ${place}` : '';
  });
const withCapitalPlacements = actionMod.withCapitalPlacements
  || ((entries) => (Array.isArray(entries) ? entries.slice() : []));

const STAMP = 'V2.81.57-unified.121';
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

function seat(id, name, isAI) {
  return { id, name, isAI: !!isAI, color: '#446688', aiDifficulty: 'medium' };
}

const HOSTILE = 'Robert007 <img src=x onerror=alert(1)>';

function capitalGame(matchId = 'log-attr-97') {
  const lands = [
    { name: 'Panama', isWater: false, connections: [] },
    { name: 'East Canada', isWater: false, connections: [] },
    { name: 'Novosibirsk', isWater: false, connections: [] },
    { name: 'France', isWater: false, connections: [] },
    { name: 'Berlin', isWater: false, connections: [] },
  ];
  const players = [
    seat('robert', HOSTILE, false),
    seat('medium', 'Medium Bot', true),
    seat('japan', 'Japan', true),
    seat('dne', 'DNE', false),
    seat('bastion', 'Bastion', false),
  ];
  const gs = new GameState({ risk: { factions: [] } }, lands, []);
  gs.players = players;
  gs.currentPlayerIndex = 0;
  gs.phase = GAME_PHASES.CAPITAL_PLACEMENT;
  gs.round = 1;
  gs.localMatchId = matchId;
  gs.playerState = {};
  gs.territoryState = {};
  gs.units = {};
  const owned = ['Panama', 'East Canada', 'Novosibirsk', 'France', 'Berlin'];
  players.forEach((player, index) => {
    gs.playerState[player.id] = { ipcs: 20, hasPlacedCapital: false, capitalTerritory: null };
    gs.territoryState[owned[index]] = { owner: player.id, isCapital: false };
    gs.units[owned[index]] = [];
  });
  quiet(gs);
  return gs;
}

function territoriesUnder(rounds, playerId) {
  const out = [];
  for (const round of rounds || []) {
    for (const turn of round.turns || []) {
      if (turn.playerId !== playerId) continue;
      for (const phase of turn.phases || []) {
        for (const entry of phase.entries || []) {
          if (entry?.type === 'capital' && entry?.data?.territory) out.push(entry.data.territory);
        }
      }
    }
  }
  return out;
}

function capitalLines(entries) {
  return (entries || []).filter((entry) => entry?.type === 'capital');
}

console.log('=== stamp ===');
{
  const html = readFileSync(join(root, 'index.html'), 'utf8');
  const versionFile = readFileSync(join(root, 'src/version.js'), 'utf8');
  check('display stamp is V2.81.57-unified.121', GAME_VERSION === STAMP);
  check('schema stays 13', SCHEMA_VERSION === 13);
  check('index.html pins .97', [
    'name="tr-game-version" content="V2.81.57-unified.121"',
    "window.__TR_GAME_VERSION = 'V2.81.57-unified.121'",
    "var LOCKED = 'V2.81.57-unified.121'",
    'style.css?v=V2.81.57-unified.121',
    'src/main.js?v=V2.81.57-unified.121',
  ].every((pin) => html.includes(pin)));
  check('no .96 pin remains', !html.includes('unified.96') && !versionFile.includes("GAME_VERSION = 'V2.81.57-unified.96'"));
}

console.log('=== five seats, two AIs in a row ===');
{
  const gs = capitalGame();
  const log = new ActionLog();
  log.setGameState(gs);
  const ai = new AIController();
  ai.gameState = gs;
  ai.actionLog = log;
  ai.unitDefs = {};

  const placed = [];
  const human = (land) => {
    const who = gs.currentPlayer?.id;
    const ok = gs.placeCapital(land);
    placed.push({ who, land, ok, now: gs.currentPlayer?.id });
  };
  human('Panama');
  await ai._handleCapitalPlacement(null, gs.players[1]);
  await ai._handleCapitalPlacement(null, gs.players[2]);
  human('France');
  human('Berlin');

  const lines = capitalLines(log.entries);
  const tree = buildLogDisclosure(lines);
  const style = formatCapitalLine('Panama');
  check('turn order still advances one seat per capital',
    placed.map((row) => `${row.who}->${row.now}:${row.ok}`).join(',')
      === 'robert->medium:true,dne->bastion:true,bastion->robert:true'
    && gs.phase === GAME_PHASES.UNIT_PLACEMENT
    && gs.playerState.medium.capitalTerritory === 'East Canada'
    && gs.playerState.japan.capitalTerritory === 'Novosibirsk',
    { placed, phase: gs.phase, medium: gs.playerState.medium, japan: gs.playerState.japan });
  check('each capital is one line under the seat who placed it',
    lines.length === 5
    && territoriesUnder(tree, 'robert').join() === 'Panama'
    && territoriesUnder(tree, 'medium').join() === 'East Canada'
    && territoriesUnder(tree, 'japan').join() === 'Novosibirsk'
    && territoriesUnder(tree, 'dne').join() === 'France'
    && territoriesUnder(tree, 'bastion').join() === 'Berlin',
    { lines: lines.map((entry) => `${entry.actorId}:${entry.data?.territory}`), tree });
  check('human and AI capitals use the same line',
    lines.every((entry) => entry.data?.message === formatCapitalLine(entry.data?.territory))
    && style.startsWith('Initial Capital Deployment')
    && style.includes('Initial Capital Deployment Panama')
    && !lines.some((entry) => /placed capital at/.test(String(entry.data?.message || ''))));
  const doc = JSON.stringify(gs.toJSON());
  check('the synced game doc gains no actor id', !doc.includes('actorId') && !doc.includes('onCapitalPlaced'));

  const panel = new PlayerPanel();
  panel.gameState = gs;
  panel.actionLog = log;
  const html = panel._renderLogTab();
  check('a hostile player name renders as text',
    html.includes('Robert007 &lt;img src=x onerror=alert(1)&gt;')
    && !html.includes('<img src=x')
    && html.includes(formatCapitalLine('Panama'))
    && html.includes(formatCapitalLine('Novosibirsk')));
  check('the panel does not duplicate a capital that was logged',
    html.split(formatCapitalLine('Panama')).length - 1 === 1
    && html.split(formatCapitalLine('Novosibirsk')).length - 1 === 1);

  log.flush();
  const peer = new ActionLog();
  peer.setGameState(gs);
  const peerTree = buildLogDisclosure(capitalLines(peer.entries));
  check('a reload keeps the same grouping',
    territoriesUnder(peerTree, 'robert').join() === 'Panama'
    && territoriesUnder(peerTree, 'medium').join() === 'East Canada'
    && territoriesUnder(peerTree, 'japan').join() === 'Novosibirsk'
    && territoriesUnder(peerTree, 'dne').join() === 'France'
    && territoriesUnder(peerTree, 'bastion').join() === 'Berlin'
    && peer.entries.filter((entry) => entry.type === 'capital').every((entry) => entry.actorId));

  const other = new ActionLog();
  other.entries = [];
  const otherPanel = new PlayerPanel();
  otherPanel.gameState = gs;
  otherPanel.actionLog = other;
  const otherHtml = otherPanel._renderLogTab();
  const otherTree = buildLogDisclosure(withCapitalPlacements([], gs));
  check('a peer with no local lines still files each capital under its seat',
    territoriesUnder(otherTree, 'robert').join() === 'Panama'
    && territoriesUnder(otherTree, 'medium').join() === 'East Canada'
    && territoriesUnder(otherTree, 'japan').join() === 'Novosibirsk'
    && territoriesUnder(otherTree, 'dne').join() === 'France'
    && territoriesUnder(otherTree, 'bastion').join() === 'Berlin'
    && otherHtml.includes('Robert007 &lt;img src=x onerror=alert(1)&gt;')
    && otherHtml.includes(formatCapitalLine('Novosibirsk'))
    && !otherHtml.includes('<img src=x'));
}

console.log('=== same tick cannot overwrite the previous capital ===');
{
  const gs = capitalGame('log-attr-97-tick');
  gs.currentPlayerIndex = 3;
  const log = new ActionLog();
  log.setGameState(gs);
  const shared = { territory: 'East Canada', message: 'temp', ai: true };
  log.log('capital', shared, gs.players[1]);
  shared.territory = 'Novosibirsk';
  shared.message = 'temp 2';
  log.log('capital', shared, gs.players[2]);
  const lines = capitalLines(log.entries);
  const tree = buildLogDisclosure(lines);
  check('two capitals written together both remain, under their own seats',
    lines.length === 2
    && lines[0].data.territory === 'East Canada'
    && lines[1].data.territory === 'Novosibirsk'
    && territoriesUnder(tree, 'medium').join() === 'East Canada'
    && territoriesUnder(tree, 'japan').join() === 'Novosibirsk'
    && territoriesUnder(tree, 'dne').length === 0,
    lines.map((entry) => `${entry.actorId}:${entry.data?.territory}`));
}

console.log('=== a log call after the index moves still names the actor ===');
{
  const gs = capitalGame('log-attr-97-after');
  gs.currentPlayerIndex = 1;
  const log = new ActionLog();
  log.setGameState(gs);
  log.logCapitalPlacement('Panama', gs.players[0]);
  const ai = new AIController();
  ai.actionLog = log;
  ai._logAction('draft', { message: 'Japan drafted Novosibirsk', territory: 'Novosibirsk' }, gs.players[2]);
  const tree = buildLogDisclosure(log.entries);
  check('capital and draft stay with the seat who acted',
    territoriesUnder(tree, 'robert').join() === 'Panama'
    && tree.some((round) => (round.turns || []).some((turn) => (
      turn.playerId === 'japan'
      && (turn.phases || []).some((phase) => (phase.entries || []).some((entry) => (
        String(entry?.data?.message || '').includes('Novosibirsk')
      )))
    )))
    && !territoriesUnder(tree, 'medium').includes('Panama'));
}

console.log('=== an old line keeps the grouping it was saved with ===');
{
  const gs = capitalGame('log-attr-97-old');
  gs.playerState.robert.capitalTerritory = 'Panama';
  gs.playerState.japan.capitalTerritory = 'Novosibirsk';
  const old = [{
    type: 'capital',
    round: 1,
    player: { id: 'medium', name: 'Medium Bot' },
    playerId: 'medium',
    data: { territory: 'Panama', message: 'Robert placed capital at Panama' },
  }];
  const tree = buildLogDisclosure(old);
  const filled = withCapitalPlacements(old, gs);
  const filledTree = buildLogDisclosure(filled);
  check('an old capital line is not moved, and a missing one is added under its seat',
    territoriesUnder(tree, 'medium').join() === 'Panama'
    && territoriesUnder(tree, 'robert').length === 0
    && territoriesUnder(filledTree, 'medium').join() === 'Panama'
    && territoriesUnder(filledTree, 'robert').length === 0
    && territoriesUnder(filledTree, 'japan').join() === 'Novosibirsk'
    && filled.filter((entry) => entry?.data?.territory === 'Panama').length === 1);
}

console.log('=== a move stays with the mover after the turn passes ===');
{
  const lands = [
    { name: 'Home', isWater: false, connections: ['Away'] },
    { name: 'Away', isWater: false, connections: ['Home'] },
  ];
  const gs = new GameState({ risk: { factions: [] } }, lands, []);
  const mover = seat('mover', 'Bastion', false);
  const next = seat('next', 'DNE', false);
  gs.players = [mover, next];
  gs.currentPlayerIndex = 0;
  gs.phase = GAME_PHASES.PLAYING;
  gs.turnPhase = TURN_PHASES.NON_COMBAT_MOVE;
  gs.round = 1;
  gs.localMatchId = 'log-attr-97-move';
  gs.playerState = {
    mover: { ipcs: 20, hasPlacedCapital: true, capitalTerritory: 'Home' },
    next: { ipcs: 20, hasPlacedCapital: true, capitalTerritory: 'Away' },
  };
  gs.territoryState = {
    Home: { owner: 'mover', isCapital: true },
    Away: { owner: 'next', isCapital: true },
  };
  gs.units = {
    Home: [{ type: 'infantry', quantity: 2, owner: 'mover' }],
    Away: [{ type: 'infantry', quantity: 1, owner: 'next' }],
  };
  gs.friendlyTerritoriesAtTurnStart = new Set(['Home', 'Away']);
  quiet(gs);
  const log = new ActionLog();
  log.setGameState(gs);
  log.logNonCombatMove('Home', 'Away', [{ type: 'infantry', quantity: 1 }], mover);
  gs.nextTurn();
  const tree = buildLogDisclosure(log.entries);
  const move = (tree[0]?.turns || []).find((turn) => turn.playerId === 'mover');
  check('the move is still under the seat who moved',
    gs.currentPlayer?.id === 'next'
    && move
    && (move.phases || []).some((phase) => (phase.entries || []).some((entry) => (
      entry.type === 'ncm' && entry.data?.from === 'Home' && entry.data?.to === 'Away'
    )))
    && !(tree[0]?.turns || []).some((turn) => turn.playerId === 'next' && (turn.phases || []).some((phase) => (
      (phase.entries || []).some((entry) => entry.type === 'ncm')
    ))),
    tree);
}

if (failures) {
  console.error(`\n${failures} failed`);
  process.exit(1);
}
console.log('\nAll unified.99 log-attribution checks passed');

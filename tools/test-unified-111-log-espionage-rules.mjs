// V2.81.57-unified.119 — side-pane log, deferred Industrial Espionage, Risk Cards copy.
// Run: node tools/test-unified-111-log-espionage-rules.mjs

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
    textContent: '',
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
  documentElement: { classList: { add() {}, remove() {}, toggle() {}, contains() { return false; } } },
  body: makeEl(),
  addEventListener() {},
  removeEventListener() {},
};
globalThis.Image ??= class Image { set src(_) {} };

const { GAME_VERSION, SCHEMA_VERSION } = await import(pathToFileURL(join(root, 'src/version.js')).href);
const { GameState, GAME_PHASES, TURN_PHASES } = await import(pathToFileURL(join(root, 'src/state/gameState.js')).href);
const {
  ActionLog,
  buildLogDisclosure,
  formatCapitalLine,
  formatCombatBattleLine,
  formatCombatOutcomeLine,
  logOriginTerritory,
  lossSectionsForLog,
} = await import(pathToFileURL(join(root, 'src/ui/actionLog.js')).href);
const { PlayerPanel } = await import(pathToFileURL(join(root, 'src/ui/playerPanel.js')).href);
const { promptEspionage } = await import(pathToFileURL(join(root, 'src/ui/espionagePrompt.js')).href);

const STAMP = 'V2.81.57-unified.119';
const RISK_COPY = 'Risk Cards: Earn a card when conquering at least one territory per turn. Trade sets for IPCs. A RISK set is three of a kind or one of each kind. RISKs must be traded in after a set number of turns.';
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

function board() {
  const lands = [
    { name: 'Germany', isWater: false, connections: ['Poland'], production: 10 },
    { name: 'Poland', isWater: false, connections: ['Germany', 'Baltic Sea'], production: 3 },
    { name: 'Russia', isWater: false, connections: [], production: 6 },
    { name: 'Baltic Sea', isWater: true, connections: ['Poland'], production: 0 },
    { name: 'Britain', isWater: false, connections: [], production: 8 },
  ];
  const gs = new GameState({ risk: { factions: [] } }, lands, []);
  gs.players = [
    { id: 'germans', name: 'Germany', color: '#555', isAI: false },
    { id: 'russians', name: 'Russia', color: '#822', isAI: false },
    { id: 'british', name: 'Britain', color: '#246', isAI: false },
  ];
  gs.currentPlayerIndex = 0;
  gs.phase = GAME_PHASES.PLAYING;
  gs.turnPhase = TURN_PHASES.PURCHASE;
  gs.round = 1;
  gs.playerState = {
    germans: { ipcs: 40, capitalTerritory: 'Germany', hasPlacedCapital: true },
    russians: { ipcs: 16, capitalTerritory: 'Russia', hasPlacedCapital: true },
    british: { ipcs: 22, capitalTerritory: 'Britain', hasPlacedCapital: true },
  };
  gs.playerTechs = {
    germans: { techTokens: 0, unlockedTechs: ['industrialEspionage'] },
    russians: { techTokens: 0, unlockedTechs: [] },
    british: { techTokens: 0, unlockedTechs: [] },
  };
  gs.gameOptions = { techSet: 'battleSphere', chooseTechnology: false };
  gs.territoryState = {
    Germany: { owner: 'germans', isCapital: true },
    Poland: { owner: 'british', isCapital: false },
    Russia: { owner: 'russians', isCapital: true },
    Britain: { owner: 'british', isCapital: true },
    'Baltic Sea': { owner: null, isCapital: false },
  };
  gs.units = {
    Germany: [{ type: 'factory', quantity: 1, owner: 'germans' }, { type: 'infantry', quantity: 4, owner: 'germans' }],
    Poland: [{ type: 'infantry', quantity: 2, owner: 'british' }],
    Russia: [{ type: 'infantry', quantity: 2, owner: 'russians' }],
    Britain: [{ type: 'infantry', quantity: 3, owner: 'british' }],
    'Baltic Sea': [],
  };
  gs.lastIncomeRound = { germans: 1, russians: 1, british: 1 };
  quiet(gs);
  return gs;
}

function phaseTitles(tree, turnTitle) {
  const turn = tree.flatMap((round) => round.turns || []).find((item) => item.title === turnTitle)
    || tree[0]?.turns?.[0];
  return (turn?.phases || []).map((phase) => phase.title);
}

function phaseEntries(tree, turnTitle, title) {
  const turn = tree.flatMap((round) => round.turns || []).find((item) => item.title === turnTitle)
    || tree[0]?.turns?.[0];
  return (turn?.phases || []).find((phase) => phase.title === title)?.entries || [];
}

function messages(entries) {
  return (entries || []).map((entry) => String(entry?.data?.message || ''));
}

console.log('=== stamp ===');
{
  const html = readFileSync(join(root, 'index.html'), 'utf8');
  check('display stamp is V2.81.57-unified.119', GAME_VERSION === STAMP);
  check('schema is 13 for deferred espionage', SCHEMA_VERSION === 13);
  check('index.html pins .111', [
    'name="tr-game-version" content="V2.81.57-unified.119"',
    "window.__TR_GAME_VERSION = 'V2.81.57-unified.119'",
    "var LOCKED = 'V2.81.57-unified.119'",
    'style.css?v=V2.81.57-unified.119',
    'src/main.js?v=V2.81.57-unified.119',
  ].every((pin) => html.includes(pin)));
}

console.log('=== Risk Cards copy ===');
{
  const rules = readFileSync(join(root, 'src/ui/rulesPanel.js'), 'utf8');
  check('Territory Control Risk Cards copy is the Rob sentence',
    rules.includes('A RISK set is three of a kind or one of each kind. RISKs must be traded in after a set number of turns.')
    && rules.includes('Earn a card when conquering at least one territory per turn. Trade sets for IPCs.'));
}

console.log('=== Setup order, first turn only, Initial Capital Deployment ===');
{
  check('capital line is Initial Capital Deployment plus territory',
    formatCapitalLine('Germany') === 'Initial Capital Deployment Germany');
  const germany = { id: 'germans', name: 'Germany', color: '#555' };
  const britain = { id: 'british', name: 'Britain', color: '#246' };
  const log = new ActionLog();
  log.gameState = { round: 1 };
  log.logCapitalPlacement('Germany', germany);
  log.logInitialPlacement(germany, 'infantry', 'Germany');
  log.logTurnStart(germany, 1);
  log.logPhaseChange('Develop Tech', germany);
  log.log('tech', { message: 'Germany failed to research technology' }, germany);
  log.logPhaseChange('Purchase Units', germany);
  log.log('purchase', { message: 'Germany purchased 2 Infantry', units: [{ type: 'infantry', quantity: 2 }] }, germany);
  log.logTurnStart(britain, 1);
  log.logCapitalPlacement('Britain', britain);
  log.logInitialPlacement(britain, 'infantry', 'Britain');
  log.logPhaseChange('Develop Tech', britain);
  log.gameState = { round: 2 };
  log.logTurnStart(germany, 2);
  log.logPhaseChange('Develop Tech', germany);
  log.log('tech', { message: 'Germany unlocked Jets' }, germany);

  const tree = buildLogDisclosure(log.entries);
  const first = phaseTitles(tree, 'Germany Turn 1');
  check('Setup sits above Develop Tech on the first turn',
    first[0] === 'Setup' && first.indexOf('Setup') < first.indexOf('Develop Tech'), first);
  const setup = messages(phaseEntries(tree, 'Germany Turn 1', 'Setup'));
  check('Setup starts with Initial Capital Deployment and the territory',
    setup[0] === 'Initial Capital Deployment Germany', setup);
  check('Setup lists that player\'s placements',
    setup.some((line) => /infantry/i.test(line) && /Germany/.test(line)), setup);
  const later = phaseTitles(tree, 'Germany Turn 2');
  check('Setup is only on that player\'s first turn log',
    !later.includes('Setup'), later);
}

console.log('=== Purchases starting IPCs, espionage, repairs ===');
{
  const gs = board();
  gs.factoryDamage = { Germany: 6 };
  gs.turnPhase = TURN_PHASES.DEVELOP_TECH;
  gs.nextPhase();
  check('entering Purchase writes Starting IPCs',
    (gs.phaseLog || []).some((row) => row?.data?.message === 'Starting IPCs: 40'),
    gs.phaseLog);
  const repaired = gs.repairFactoryDamage('Germany', 4);
  check('repair spends and logs the amount',
    repaired.success && repaired.cost === 4
    && (gs.phaseLog || []).some((row) => row?.data?.message === 'Repaired Germany factory: 4 IPCs'),
    { repaired, phaseLog: gs.phaseLog });
}

console.log('=== Conduct Combat Takes / Holds ===');
{
  check('battle line uses zone, attacker losses, defender losses',
    formatCombatBattleLine('Poland', { infantry: 1 }, { infantry: 2 }, {
      attacker: 'Germany', defender: 'Britain', attackerWon: true,
      attackerForce: { infantry: 3 }, defenderForce: { infantry: 2 },
    }).includes('Poland Battle')
    && formatCombatBattleLine('Poland', { infantry: 1 }, { infantry: 2 }, {
      attacker: 'Germany', defender: 'Britain', attackerWon: true,
    }).includes('->Germany (Attacker): 1 Infantry'));
  check('attacker win is Takes',
    formatCombatOutcomeLine('Poland', 'Germany', 'Britain', true) === 'Germany takes Poland from Britain');
  check('defender win is Holds',
    formatCombatOutcomeLine('Baltic Sea', 'Germany', 'Britain', false) === 'Britain holds Baltic Sea');

  const gs = board();
  gs.round = 2;
  gs.turnEvents = [{
    type: 'combat',
    playerId: 'germans',
    round: 2,
    turnOwnerId: 'germans',
    territory: 'Poland',
    attacker: 'Germany',
    defender: 'Britain',
    attackerId: 'germans',
    defenderId: 'british',
    attackerLosses: { infantry: 1 },
    defenderLosses: { infantry: 2 },
    outcome: 'attacker',
  }, {
    type: 'territory_captured',
    territory: 'Poland',
    round: 2,
    playerId: 'germans',
  }];
  const sections = lossSectionsForLog([], gs);
  const lines = sections.flatMap((section) => section.lines);
  check('Conduct Combat log is BATTLE then Takes',
    lines.some((line) => line.includes('Poland Battle') && line.includes('Germany takes Poland from Britain')),
    lines);

  const held = board();
  held.round = 2;
  held.turnEvents = [{
    type: 'combat',
    playerId: 'germans',
    round: 2,
    turnOwnerId: 'germans',
    territory: 'Baltic Sea',
    attacker: 'Germany',
    defender: 'Britain',
    attackerId: 'germans',
    defenderId: 'british',
    attackerLosses: { submarine: 1 },
    defenderLosses: { destroyer: 1 },
    outcome: 'defender',
  }];
  const heldLines = lossSectionsForLog([], held).flatMap((section) => section.lines);
  check('a held sea zone is Holds',
    heldLines.some((line) => line.includes('Baltic Sea Battle') && line.includes('Britain holds Baltic Sea')),
    heldLines);
}

console.log('=== log item origin for map centre ===');
{
  const entry = {
    type: 'attack',
    data: { from: 'Germany', to: 'Poland', message: 'Germany moved 2 infantry from Germany to Poland' },
  };
  check('a move originates from the starting territory', logOriginTerritory(entry) === 'Germany');
  check('a battle item originates from the zone',
    logOriginTerritory({ type: 'combat-battle', data: { message: 'Poland Battle\n->Germany (Attacker): None', territory: 'Poland' } }) === 'Poland');
  check('a purchase IPC line has no territory',
    logOriginTerritory({ type: 'purchase-note', data: { message: 'Starting IPCs: 40' } }) === '');

  const gs = board();
  const log = new ActionLog();
  log.setGameState(gs);
  log.logAttack('Germany', 'Poland', gs.players[0], gs.players[1], [{ type: 'infantry', quantity: 2 }]);
  const panel = new PlayerPanel();
  panel.gameState = gs;
  panel.actionLog = log;
  const html = panel._renderLogTab();
  check('a log item with a territory is a button',
    html.includes('data-log-origin="Germany"') && html.includes('pp-log-entry-btn'),
    html.slice(0, 400));
  check('a starting IPC line is not a button',
    !/Starting IPCs:[\s\S]{0,80}data-log-origin/.test(html));
}

console.log('=== Industrial Espionage deferred roll ===');
{
  const gs = board();
  gs.turnPhase = TURN_PHASES.NON_COMBAT_MOVE;
  gs.pendingPurchases = [];
  const rows = gs.espionageTargetRows();
  check('an opponent who has not moved shows current IPCs only',
    rows.some((row) => row.id === 'british' && row.takenTurn === false && row.ipcs === 22),
    rows);

  const later = board();
  later.currentPlayerIndex = 2;
  later.playerTechs.british = { techTokens: 0, unlockedTechs: ['industrialEspionage'] };
  later.playerState.germans.ipcs = 4;
  const after = later.espionageTargetRows();
  check('an opponent who already moved shows current IPCs and Anticipated IPCs',
    after[0]?.id === 'germans' && after[0].takenTurn === true
    && after[0].ipcs === 4
    && after[0].anticipatedIpcs === 4 + 10,
    after);

  const play = board();
  play.turnPhase = TURN_PHASES.NON_COMBAT_MOVE;
  play.playerState.british.ipcs = 18;
  let rolls = 0;
  play._rollDie = () => { rolls += 1; return 3; };
  check('the human must choose before the turn ends', play.needsEspionageChoice() === true);
  play.nextPhase();
  check('ending without a choice does not roll', rolls === 0 && play.currentPlayer.id === 'germans');
  check('the human can arm Britain', play.armEspionageChoice('british') === true);
  play.nextPhase();
  check('the choice queues the roll and leaves Britain\'s IPCs alone',
    rolls === 0 && play.playerState.british.ipcs === 18
    && play.currentPlayer?.id === 'russians'
    && (play.pendingEspionage || []).some((row) => row.targetId === 'british'),
    { rolls, ipcs: play.playerState.british.ipcs, pending: play.pendingEspionage, seat: play.currentPlayer?.id });

  const saved = play.toJSON();
  check('the save keeps schema 13 and the pending target',
    saved.version === 13 && (saved.pendingEspionage || []).some((row) => row.targetId === 'british'));

  const loaded = board();
  loaded.loadFromJSON(saved);
  loaded._rollDie = () => { rolls += 1; return 3; };
  check('resume before Britain\'s turn still has not rolled',
    loaded.playerState.british.ipcs === 18 && rolls === 0);

  let guard = 0;
  while (loaded.currentPlayer?.id !== 'british' && loaded.phase === GAME_PHASES.PLAYING && guard < 6) {
    loaded.nextTurn();
    guard += 1;
  }
  check('the roll happens at the start of the target\'s next turn',
    loaded.currentPlayer?.id === 'british' && rolls === 2 && loaded.playerState.british.ipcs === 12,
    { seat: loaded.currentPlayer?.id, rolls, ipcs: loaded.playerState.british.ipcs });

  loaded.turnPhase = TURN_PHASES.DEVELOP_TECH;
  loaded.nextPhase();
  const notes = (loaded.phaseLog || []).map((row) => row?.data?.message);
  check('Purchase log shows starting IPCs, IPCs taken, then final available',
    notes.includes('Starting IPCs: 18')
    && notes.includes('Industrial Espionage: 6 IPCs taken')
    && notes.includes('Final available IPCs: 12'),
    notes);

  const again = loaded.toJSON();
  const reloaded = board();
  let replay = 0;
  reloaded.loadFromJSON(again);
  reloaded._rollDie = () => { replay += 1; return 6; };
  check('save/resume after the roll does not roll again',
    replay === 0 && reloaded.playerState.british.ipcs === loaded.playerState.british.ipcs);
  check('espionageHits survive save and load',
    again.espionageHits?.british?.lost === 6
    && reloaded.espionageHits?.british?.lost === 6
    && reloaded.espionageHits?.british?.actorId === 'germans',
    { saved: again.espionageHits, loaded: reloaded.espionageHits });
  reloaded.phaseLog = (reloaded.phaseLog || []).filter((row) => (
    !/^(Starting IPCs:|Industrial Espionage:|Final available IPCs:)/.test(String(row?.data?.message || ''))
  ));
  reloaded.turnPhase = TURN_PHASES.PURCHASE;
  reloaded.notePurchasePhaseLog();
  const reloadedNotes = (reloaded.phaseLog || []).map((row) => row?.data?.message);
  check('a reload still writes the espionage purchase lines from the saved hit',
    reloadedNotes.includes('Starting IPCs: 18')
    && reloadedNotes.includes('Industrial Espionage: 6 IPCs taken')
    && reloadedNotes.includes('Final available IPCs: 12'),
    reloadedNotes);

  const online = board();
  online.isMultiplayer = true;
  online.turnPhase = TURN_PHASES.NON_COMBAT_MOVE;
  online.armEspionageChoice('british');
  online.nextPhase();
  const doc = online.toJSON();
  const peer = board();
  peer.isMultiplayer = true;
  peer.loadFromJSON(doc);
  check('multiplayer sync carries the pending target and does not roll on the peer load',
    (peer.pendingEspionage || []).some((row) => row.targetId === 'british')
    && peer.playerState.british.ipcs === 22);

  const gone = board();
  gone.turnPhase = TURN_PHASES.NON_COMBAT_MOVE;
  gone.armEspionageChoice('british');
  gone.nextPhase();
  gone.territoryState.Britain.owner = 'germans';
  gone.units.Britain = [];
  gone.players.find((player) => player.id === 'british').surrendered = true;
  gone._sweepDeadEspionage();
  check('an eliminated target drops the queued roll',
    !(gone.pendingEspionage || []).length
    && (gone.turnEvents || []).some((ev) => ev.kind === 'espionage-miss'));
}

console.log('=== espionage picker copy ===');
{
  const gs = board();
  gs.turnPhase = TURN_PHASES.NON_COMBAT_MOVE;
  const made = [];
  function el(tag) {
    const node = {
      tag,
      className: '',
      textContent: '',
      disabled: false,
      children: [],
      attrs: {},
      listeners: {},
      style: {},
      classList: { add() {}, remove() {}, contains() { return false; } },
      setAttribute(key, value) { this.attrs[key] = value; },
      appendChild(child) { this.children.push(child); return child; },
      addEventListener(type, fn) { this.listeners[type] = fn; },
      removeEventListener() {},
      focus() { made.focus = node; },
      remove() { this.removed = true; },
    };
    made.push(node);
    return node;
  }
  const previous = globalThis.document;
  const doc = {
    body: el('body'),
    documentElement: {
      classList: {
        _on: new Set(),
        add(name) { this._on.add(name); },
        remove(name) { this._on.delete(name); },
        contains(name) { return this._on.has(name); },
      },
    },
    activeElement: null,
    createElement: el,
    addEventListener() {},
    removeEventListener() {},
  };
  doc.body.appendChild = (child) => { doc.body.children.push(child); return child; };
  globalThis.document = doc;
  const pending = promptEspionage(gs);
  const title = made.find((node) => node.className === 'tr-confirm-message' && node.textContent.includes('Choose an opponent'));
  const note = made.find((node) => String(node.className).includes('tr-espionage-note'));
  const button = made.find((node) => node.attrs?.['data-espionage-target'] === 'british');
  check('the picker title is Choose an opponent for Industrial Espionage',
    title?.textContent === 'Choose an opponent for Industrial Espionage');
  check('an opponent who has not moved shows current IPCs',
    button?.textContent === 'Britain · 22 IPCs', button?.textContent);
  check('the footer says the roll waits for the opponent\'s next turn',
    note?.textContent === "Industrial Espionage will take place at the beginning of this opponent's next turn.");
  const panel = made.find((node) => String(node.className).includes('tr-confirm-panel'));
  check('the bottom notice is appended to the modal',
    !!panel && panel.children.includes(note),
    panel?.children?.map((child) => child.className || child.textContent));
  button.listeners.click();
  check('picking an opponent resolves that id', await pending === 'british');

  const moved = board();
  moved.currentPlayerIndex = 2;
  moved.playerTechs.british = { techTokens: 0, unlockedTechs: ['industrialEspionage'] };
  moved.playerState.germans.ipcs = 4;
  made.length = 0;
  const movedPrompt = promptEspionage(moved);
  const movedButton = made.find((node) => node.attrs?.['data-espionage-target'] === 'germans');
  check('an opponent who already moved shows Anticipated IPCs on the button',
    movedButton?.textContent === 'Germany · 4 IPCs · Anticipated IPCs 14',
    movedButton?.textContent);
  movedButton?.listeners?.click?.();
  await movedPrompt;
  globalThis.document = previous;
}

console.log('=== phone log item re-centre binding ===');
{
  const panelSrc = readFileSync(join(root, 'src/ui/playerPanel.js'), 'utf8');
  const bindStart = panelSrc.indexOf('_bindLogDisclosureEvents()');
  const bindEnd = panelSrc.indexOf('_readPointerLock', bindStart);
  const disclosure = panelSrc.slice(bindStart, bindEnd > bindStart ? bindEnd : bindStart + 2500);
  const bindEvents = panelSrc.slice(panelSrc.indexOf('_bindEvents()'), panelSrc.indexOf('_plotSignature'));
  check('phone and HUD-menu log items re-centre through a document listener',
    /document\.addEventListener\(\s*'click'/.test(disclosure)
    && /pp-log-entry-btn/.test(disclosure)
    && /data-log-origin/.test(disclosure)
    && /onCenterTerritory/.test(disclosure),
    disclosure.slice(0, 500));
  check('the re-centre click is not bound only inside contentEl',
    !/contentEl\.querySelectorAll\('\.pp-log-entry'\)[\s\S]*onCenterTerritory/.test(bindEvents),
    bindEvents.slice(0, 200));
}

if (failures) {
  console.error(`\n${failures} failed`);
  process.exit(1);
}
console.log('\nAll unified.111 log, espionage, and rules checks passed');

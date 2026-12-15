// V2.81.57-unified.86 — Past Battles newest first, battle board shows
// the attack/defence the dice use.
// Run: node tools/test-unified-86-reports.mjs

import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = dirname(dirname(fileURLToPath(import.meta.url)));

function makeEl() {
  const classSet = new Set();
  const el = {
    id: '',
    className: '',
    innerHTML: '',
    style: {},
    children: [],
    classList: {
      add(...names) {
        names.forEach((name) => classSet.add(name));
        el.className = [...classSet].join(' ');
      },
      remove(...names) {
        names.forEach((name) => classSet.delete(name));
        el.className = [...classSet].join(' ');
      },
      contains(name) { return classSet.has(name); },
      toggle() { return false; },
    },
    appendChild(child) { this.children.push(child); return child; },
    querySelector() { return null; },
    querySelectorAll() { return []; },
    addEventListener() {},
    setAttribute() {},
    getAttribute() { return null; },
    contains() { return false; },
  };
  return el;
}

globalThis.document ??= {
  documentElement: makeEl(),
  body: makeEl(),
  createElement() { return makeEl(); },
  getElementById() { return null; },
  addEventListener() {},
};

const { GAME_VERSION, SCHEMA_VERSION } = await import(pathToFileURL(join(root, 'src/version.js')));
const { battlesFromDiceSources } = await import(pathToFileURL(join(root, 'src/stats/battleDice.js')));
const { renderBattleDiceFromModel } = await import(pathToFileURL(join(root, 'src/ui/battleDicePanel.js')));
const combatRoll = await import(pathToFileURL(join(root, 'src/state/combatRoll.js')));
const { aaGunDefendValue } = await import(pathToFileURL(join(root, 'src/state/radioDeception.js')));
const { CombatUI } = await import(pathToFileURL(join(root, 'src/ui/combatUI.js')));

const unitDefs = JSON.parse(readFileSync(join(root, 'data/units.json'), 'utf8'));

let failures = 0;
const check = (label, cond, extra) => {
  if (!cond) {
    failures += 1;
    console.error('FAIL:', label, extra === undefined ? '' : extra);
  } else console.log('ok  :', label);
};

function place(territory, turn, battleRound, playerId, turnIndex, battleOrder, ts) {
  return {
    kind: 'combat',
    territory,
    turn,
    playerId,
    turnIndex,
    battleOrder,
    ts,
    payload: {
      roundIndex: battleRound,
      attackRolls: [battleRound],
      defenseRolls: [1],
    },
  };
}

console.log('=== stamp ===');
{
  const html = readFileSync(join(root, 'index.html'), 'utf8');
  const version = readFileSync(join(root, 'src/version.js'), 'utf8');
  check('display stamp is V2.81.57-unified.86', GAME_VERSION === 'V2.81.57-unified.86');
  check('schema stays 12', SCHEMA_VERSION === 12);
  check('index.html pins .86', [
    'name="tr-game-version" content="V2.81.57-unified.86"',
    "window.__TR_GAME_VERSION = 'V2.81.57-unified.86'",
    "var LOCKED = 'V2.81.57-unified.86'",
    'style.css?v=V2.81.57-unified.86',
    'src/main.js?v=V2.81.57-unified.86',
  ].every((pin) => html.includes(pin)));
  check('no .85 pin remains', !html.includes('unified.85') && !version.includes('unified.85'));
}

console.log('=== past battles order ===');
{
  const events = [
    place('Kazakh S.S.R.', 5, 4, 'ai', 0, 1, 400),
    place('Persia', 5, 4, 'human', 1, 2, 140),
    place('Persia', 5, 1, 'human', 1, 2, 110),
    place('Kazakh S.S.R.', 5, 1, 'ai', 0, 1, 310),
    place('Persia', 5, 3, 'human', 1, 2, 130),
    place('Kazakh S.S.R.', 5, 2, 'ai', 0, 1, 320),
    place('Persia', 5, 2, 'human', 1, 2, 120),
    place('Kazakh S.S.R.', 5, 3, 'ai', 0, 1, 330),
    place('<script>', 4, 2, 'human', 0, 1, 50),
  ];
  const battles = battlesFromDiceSources({
    batches: [
      { territory: 'France', battleRound: 2, side: 'attacker', dice: [{ unit: 'infantry', face: 3 }] },
      { territory: 'Egypt', battleRound: 1, side: 'attacker', dice: [{ unit: 'infantry', face: 2 }] },
      { territory: 'France', battleRound: 1, side: 'attacker', dice: [{ unit: 'infantry', face: 1 }] },
    ],
    events,
  });
  const signature = battles.map((row) => `${row.territory}#${row.battleRound}`).join(',');
  const expected = [
    'Persia#1', 'Persia#2', 'Persia#3', 'Persia#4',
    'Kazakh S.S.R.#1', 'Kazakh S.S.R.#2', 'Kazakh S.S.R.#3', 'Kazakh S.S.R.#4',
    '<script>#2',
    'Egypt#1', 'France#1', 'France#2',
  ].join(',');
  check('newest turn is first and each battle keeps rounds 1..n', signature === expected, signature);

  const html = renderBattleDiceFromModel({ status: 'ready', battles, placement: 'sheet', signedIn: true });
  const persia1 = html.indexOf('Persia');
  const persia4 = html.indexOf('Round 4 · turn 5');
  const kazakh = html.indexOf('Kazakh S.S.R.');
  check('the list paints that order', persia1 >= 0 && persia1 < kazakh && persia4 > persia1 && persia4 < kazakh, html.slice(0, 400));
  check('territory text is escaped', html.includes('&lt;script&gt;') && !html.includes('<script>'));

  const byTime = battlesFromDiceSources({
    events: [
      place('Kazakh S.S.R.', 6, 2, 'ai', null, null, 200),
      place('Persia', 6, 4, 'human', null, null, 500),
      place('Persia', 6, 1, 'human', null, null, 480),
      place('Kazakh S.S.R.', 6, 1, 'ai', null, null, 180),
    ],
  });
  const timed = byTime.map((row) => `${row.territory}#${row.battleRound}`).join(',');
  check('without a turn index, later battles still sit above earlier ones',
    timed === 'Persia#1,Persia#4,Kazakh S.S.R.#1,Kazakh S.S.R.#2',
    timed);
}

console.log('=== battle board stats ===');
{
  const gameState = {
    hasTech(id, tech) {
      if (id === 'ru' && (tech === 'jets' || tech === 'radar')) return true;
      if (id === 'uk' && (tech === 'heavyBombers' || tech === 'superSubs')) return true;
      return false;
    },
    playerTechs: {
      ru: { unlockedTechs: ['jets', 'radar'] },
      uk: { unlockedTechs: ['heavyBombers', 'superSubs'] },
    },
  };
  const { rollCombatSide, battleBoardStat, formatBattleBoardStat } = combatRoll;
  check('the board reads the same stat function the dice use',
    typeof battleBoardStat === 'function' && typeof formatBattleBoardStat === 'function');

  const fighterRoll = rollCombatSide({
    units: [{ type: 'fighter', owner: 'ru', quantity: 1 }],
    type: 'defense',
    unitDefs,
    gameState,
    seatOwner: 'ru',
    rollDie: () => 5,
  });
  const fighterStat = typeof battleBoardStat === 'function'
    ? battleBoardStat({
      unitType: 'fighter', side: 'defense', unitDefs, owner: 'ru', gameState,
    })
    : null;
  const fighterLabel = fighterStat && formatBattleBoardStat
    ? formatBattleBoardStat(fighterStat, 'defense')
    : '';
  check('a jets fighter defends at 5 on the die and on the label',
    fighterRoll.rolls.length === 1
    && fighterRoll.rolls[0].defenseValue === 5
    && fighterLabel === 'D5'
    && fighterStat?.value === fighterRoll.rolls[0].defenseValue);

  const bomberRoll = rollCombatSide({
    units: [{ type: 'bomber', owner: 'uk', quantity: 1 }],
    type: 'attack',
    unitDefs,
    gameState,
    seatOwner: 'uk',
    rollDie: () => 4,
  });
  const bomberStat = typeof battleBoardStat === 'function'
    ? battleBoardStat({
      unitType: 'bomber', side: 'attack', unitDefs, owner: 'uk', gameState,
    })
    : null;
  const bomberLabel = bomberStat && formatBattleBoardStat
    ? formatBattleBoardStat(bomberStat, 'attack')
    : '';
  check('a heavy bomber rolls two dice at 4 and the label says so',
    bomberRoll.rolls.length === 2
    && bomberRoll.rolls.every((row) => row.attackValue === 4)
    && bomberLabel === 'A4×2'
    && bomberStat?.value === 4
    && bomberStat?.dice === 2);

  const subRoll = rollCombatSide({
    units: [{ type: 'submarine', owner: 'uk', quantity: 1 }],
    type: 'attack',
    unitDefs,
    gameState,
    seatOwner: 'uk',
    rollDie: () => 3,
  });
  const subLabel = typeof formatBattleBoardStat === 'function'
    ? formatBattleBoardStat(battleBoardStat({
      unitType: 'submarine', side: 'attack', unitDefs, owner: 'uk', gameState,
    }), 'attack')
    : '';
  check('super subs attack at 3',
    subRoll.rolls[0].attackValue === 3 && subLabel === 'A3');

  const infRoll = rollCombatSide({
    units: [
      { type: 'infantry', owner: 'uk', quantity: 1 },
      { type: 'artillery', owner: 'uk', quantity: 1 },
    ],
    supportUnits: [
      { type: 'infantry', owner: 'uk', quantity: 1 },
      { type: 'artillery', owner: 'uk', quantity: 1 },
    ],
    type: 'attack',
    unitDefs,
    gameState,
    seatOwner: 'uk',
    applyInfantry: true,
    rollDie: () => 2,
  });
  const infLabel = typeof formatBattleBoardStat === 'function'
    ? formatBattleBoardStat(battleBoardStat({
      unitType: 'infantry', side: 'attack', unitDefs, owner: 'uk', gameState, supported: true,
    }), 'attack')
    : '';
  check('artillery support is the same 2 the infantry die uses',
    infRoll.rolls[0].unitType === 'infantry'
    && infRoll.rolls[0].attackValue === 2
    && infLabel === 'A2');

  const aaLabel = typeof formatBattleBoardStat === 'function'
    ? formatBattleBoardStat(battleBoardStat({
      unitType: 'aaGun', side: 'defense', unitDefs, owner: 'ru', gameState,
    }), 'defense')
    : '';
  check('radar AA uses the same defend value as the AA roll',
    aaGunDefendValue(gameState, 'ru') === 2 && aaLabel === 'D2');

  const uk = { id: 'uk', name: 'UK', color: '#224488' };
  const ru = { id: 'ru', name: 'Russia', color: '#882222' };
  const ui = new CombatUI();
  ui.setUnitDefs(unitDefs);
  ui.setGameState({
    ...gameState,
    currentPlayer: uk,
    gameOptions: {},
    getPlayer(id) { return id === 'uk' ? uk : ru; },
  });
  ui.combatState = {
    attackers: [{ type: 'bomber', owner: 'uk', quantity: 1 }],
    defenders: [
      { type: 'fighter', owner: 'ru', quantity: 1 },
      { type: 'aaGun', owner: 'ru', quantity: 1 },
    ],
    phase: 'ready',
    combatRound: 1,
  };
  const board = ui._renderExpandedForces(
    ui.combatState.attackers,
    ui.combatState.defenders,
    uk,
    ru,
  );
  check('the battle board prints the modified bomber and fighter stats',
    board.includes('>A4×2<') && board.includes('>D5<') && board.includes('>D2<') && !board.includes('>D4<'));
}

console.log(failures === 0 ? '\nall unified.86 checks passed' : `\n${failures} FAILURES`);
process.exit(failures === 0 ? 0 : 1);

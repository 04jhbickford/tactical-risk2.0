// V2.81.57-unified.86 — Past Battles newest first, battle board shows
// the attack/defence the dice use.
// Run: node tools/test-unified-86-reports.mjs

import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { stampAtLeast, htmlStampAtLeast } from './stamp-at-least.mjs';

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
const { CombatUI, formatAttackerCombatLine } = await import(pathToFileURL(join(root, 'src/ui/combatUI.js')));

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
  check('display stamp is this release or later than .86', stampAtLeast(GAME_VERSION, 'V2.81.57-unified.86'));
  check('schema stays 12', SCHEMA_VERSION === 12);
  check('index.html pins match the display stamp', [
    `name="tr-game-version" content="${GAME_VERSION}"`,
    `window.__TR_GAME_VERSION = '${GAME_VERSION}'`,
    `var LOCKED = '${GAME_VERSION}'`,
    `style.css?v=${GAME_VERSION}`,
    `src/main.js?v=${GAME_VERSION}`,
  ].every((pin) => html.includes(pin)) && htmlStampAtLeast(html, 'V2.81.57-unified.86'));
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

console.log('=== odds line matches the dice ===');
{
  const quiet = { hasTech() { return false; }, gameOptions: {} };
  const statFor = (type, flags = {}) => combatRoll.formatBattleBoardStat(combatRoll.battleBoardStat({
    unitType: type,
    side: 'attack',
    unitDefs,
    owner: 'X',
    gameState: quiet,
    supported: !!flags.supported,
    paired: !!flags.paired,
  }), 'attack');
  const needsByType = (units) => {
    const by = {};
    combatRoll.rollCombatSide({
      units,
      type: 'attack',
      unitDefs,
      gameState: quiet,
      rollDie: (meta) => {
        const list = by[meta.unit] || [];
        list.push(meta.need);
        by[meta.unit] = list;
        return 1;
      },
      applyInfantry: true,
      contextLabel: 'odds',
      side: 'attacker',
      seatOwner: 'X',
      gameOptions: {},
    });
    return by;
  };
  const lineByType = (line) => {
    const by = {};
    for (const part of String(line).split(' · ')) {
      const match = part.trim().match(/^(\d+)\s+(.+?)\s+A(\d+)/);
      if (!match) continue;
      const count = Number(match[1]);
      const name = match[2].toLowerCase();
      const type = name.includes('artillery') ? 'artillery' : 'infantry';
      const value = Number(match[3]);
      const list = by[type] || [];
      for (let i = 0; i < count; i += 1) list.push(value);
      by[type] = list;
    }
    return by;
  };
  const same = (a, b) => {
    const keys = [...new Set([...Object.keys(a), ...Object.keys(b)])].sort();
    return keys.every((key) => {
      const left = (a[key] || []).slice().sort((x, y) => x - y).join(',');
      const right = (b[key] || []).slice().sort((x, y) => x - y).join(',');
      return left === right;
    });
  };
  const cases = [
    [{ type: 'infantry', quantity: 2, owner: 'X' }, { type: 'artillery', quantity: 1, owner: 'X' }],
    [{ type: 'infantry', quantity: 3, owner: 'X' }, { type: 'artillery', quantity: 1, owner: 'X' }],
    [{ type: 'infantry', quantity: 1, owner: 'X' }, { type: 'artillery', quantity: 2, owner: 'X' }],
    [{ type: 'infantry', quantity: 2, owner: 'X' }],
  ];
  for (const units of cases) {
    const dice = needsByType(units);
    const line = formatAttackerCombatLine(units, { enabled: true, statFor });
    const label = units.map((unit) => `${unit.quantity}${unit.type[0]}`).join('+');
    check(`odds line numbers match the dice (${label})`, same(dice, lineByType(line)), line);
  }
  const mixed = formatAttackerCombatLine(cases[0], { enabled: true, statFor });
  check('one supported infantry and one plain infantry are separate runs',
    mixed.includes('1 infantry A2') && mixed.includes('1 infantry A1') && mixed.includes('1 artillery A2'),
    mixed);
  const plain = formatAttackerCombatLine(cases[3], { enabled: true, statFor });
  check('infantry with no artillery stay one run at A1', plain === '2 infantry A1', plain);
}

console.log('=== modifier scope and order ties ===');
{
  const lbl = (tech, type, side) => combatRoll.formatBattleBoardStat(combatRoll.battleBoardStat({
    unitType: type,
    side,
    unitDefs,
    owner: 'X',
    gameState: { hasTech: (id, name) => name === tech, playerTechs: {} },
  }), side);
  check('Jets raises fighters only',
    lbl('jets', 'fighter', 'defense') === 'D5'
    && lbl('jets', 'infantry', 'defense') === 'D2'
    && lbl('jets', 'bomber', 'defense') === 'D1'
    && lbl('jets', 'fighter', 'attack') === 'A4');
  check('Heavy Bombers adds a die for bombers only',
    lbl('heavyBombers', 'bomber', 'attack') === 'A4×2'
    && lbl('heavyBombers', 'infantry', 'attack') === 'A1');
  check('Super Subs raises submarines only',
    lbl('superSubs', 'submarine', 'attack') === 'A3'
    && lbl('superSubs', 'destroyer', 'attack') === `A${unitDefs.destroyer.attack}`);

  const ev = (territory, turn, battleRound, playerId, extra = {}) => ({
    kind: 'combat',
    territory,
    turn,
    playerId,
    payload: { roundIndex: battleRound, attackRolls: [1], defenseRolls: [1] },
    ...extra,
  });
  const seq = (events) => battlesFromDiceSources({ batches: [], events })
    .map((row) => `${row.territory}#${row.battleRound}`).join(' ');
  check('two battles by one attacker stay separate blocks, later first',
    seq([
      ev('Persia', 7, 1, 'A', { ts: 10 }),
      ev('Persia', 7, 2, 'A', { ts: 20 }),
      ev('Persia', 7, 3, 'A', { ts: 30 }),
      ev('Kazakh', 7, 1, 'A', { ts: 40 }),
      ev('Kazakh', 7, 2, 'A', { ts: 50 }),
    ]) === 'Kazakh#1 Kazakh#2 Persia#1 Persia#2 Persia#3');
  const split = battlesFromDiceSources({
    batches: [],
    events: [ev('Persia', 7, 1, 'A', { ts: 10 }), ev('Persia', 7, 1, 'B', { ts: 20 })],
  });
  check('two attackers in one territory and round stay separate', split.length === 2, split.length);
  check('battle order breaks a tie when time is missing',
    seq([
      ev('Persia', 7, 1, 'A', { turnIndex: 1, battleOrder: 1 }),
      ev('Kazakh', 7, 1, 'A', { turnIndex: 1, battleOrder: 2 }),
    ]) === 'Kazakh#1 Persia#1');
  check('arrival order breaks the last tie',
    seq([
      ev('Persia', 7, 1, 'A'),
      ev('Persia', 7, 2, 'A'),
      ev('Kazakh', 7, 1, 'A'),
    ]) === 'Kazakh#1 Persia#1 Persia#2');
  check('a newer game round is first',
    seq([
      ev('Persia', 8, 1, 'A', { ts: 5 }),
      ev('Kazakh', 9, 1, 'A', { ts: 1 }),
    ]) === 'Kazakh#1 Persia#1');

  const mk = (territory, battleRound, side, seat, ts, diceSeq) => ({
    territory,
    battleRound,
    side,
    playerSeat: seat,
    round: 5,
    ts,
    seq: diceSeq,
    dice: [{ unit: 'infantry', face: 3, need: 2 }],
  });
  const batches = [];
  let diceSeq = 0;
  for (let round = 1; round <= 4; round += 1) {
    diceSeq += 1;
    batches.push(mk('Persia', round, 'attacker', 'human', 1000 + round, diceSeq));
    diceSeq += 1;
    batches.push(mk('Persia', round, 'defender', 'dne', 1000 + round, diceSeq));
  }
  for (let round = 1; round <= 4; round += 1) {
    diceSeq += 1;
    batches.push(mk('Kazakh S.S.R.', round, 'attacker', 'ai', 2000 + round, diceSeq));
    diceSeq += 1;
    batches.push(mk('Kazakh S.S.R.', round, 'defender', 'rus', 2000 + round, diceSeq));
  }
  const shuffled = batches.slice().sort((a, b) => ((a.seq * 7) % 5) - ((b.seq * 7) % 5));
  const cloud = battlesFromDiceSources({ batches: shuffled, events: [] });
  const cloudSig = cloud.map((row) => `${row.territory}#${row.battleRound}`).join(' ');
  check('cloud batches put the newer battle first with rounds 1..4',
    cloudSig === 'Kazakh S.S.R.#1 Kazakh S.S.R.#2 Kazakh S.S.R.#3 Kazakh S.S.R.#4 Persia#1 Persia#2 Persia#3 Persia#4',
    cloudSig);
  check('each cloud battle round keeps both sides',
    cloud.every((row) => row.attacker.length === 1 && row.defender.length === 1));
}

console.log(failures === 0 ? '\nall unified.86 checks passed' : `\n${failures} FAILURES`);
process.exit(failures === 0 ? 0 : 1);

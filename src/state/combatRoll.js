// One combat-dice path for the combat screen and for auto-resolve.
// Tech bonuses match the played battle: jets, super submarines, and
// heavy bombers. Infantry artillery support applies to attackers on both
// the played battle and auto-resolve (unified.69 parity fix).

import { GARRISON } from './garrison.js';
import { artillerySupportState, consumeArtillerySupport, MECHANIZED_INFANTRY } from './mechanizedInfantry.js';
import { artillerySupportPerGun } from './techStats.js';
import { aaGunDefendValue } from './radioDeception.js';
import { consumePairedAttack, countPairing, tacticalBombersEnabled } from './tacticalPairing.js';

// One read of the techs that change a combat die. The roller and the
// battle-board label both use this so a fighter with Jets cannot show D4
// while the die hits on 5.
export function combatSideModifiers(gameState, owner, attack) {
  return {
    hasJets: !!(owner && gameState?.hasTech?.(owner, 'jets')),
    hasSuperSubs: !!(attack && owner && gameState?.hasTech?.(owner, 'superSubs')),
    hasHeavyBombers: !!(attack && owner && gameState?.hasTech?.(owner, 'heavyBombers')),
  };
}

export function combatDicePerUnit(unitType, attack, hasHeavyBombers) {
  return attack && unitType === 'bomber' && hasHeavyBombers ? 2 : 1;
}

// The need for one die. Artillery support and tactical pairing apply to
// the first die only, matching the roller. Jets and super subs apply to
// every die of that unit.
export function applyCombatModifiers({
  unitType,
  attack = false,
  dieIndex = 0,
  base = 0,
  hasJets = false,
  hasSuperSubs = false,
  artillery = null,
  pairedLeft = 0,
} = {}) {
  let need = base;
  let nextPaired = pairedLeft;
  if (attack && dieIndex === 0 && artillery) {
    need = consumeArtillerySupport(unitType, need, artillery);
  }
  if (unitType === 'fighter' && hasJets) need += 1;
  if (attack && unitType === 'submarine' && hasSuperSubs) need += 1;
  if (attack && dieIndex === 0) {
    const paired = consumePairedAttack(unitType, need, nextPaired);
    need = paired.attack;
    nextPaired = paired.pairedLeft;
  }
  return { need, pairedLeft: nextPaired };
}

// Attack or defence shown on the battle board. AA defence is the value
// the AA shot rolls (Radar / Wasserfall), not the catalog 0.
export function battleBoardStat({
  unitType,
  side = 'attack',
  unitDefs = {},
  owner = null,
  gameState = null,
  supported = false,
  paired = false,
} = {}) {
  const attack = side !== 'defense' && side !== 'defender';
  const def = unitDefs?.[unitType] || {};
  const base = attack ? (Number(def.attack) || 0) : (Number(def.defense) || 0);
  if (!attack && unitType === 'aaGun') {
    return { value: aaGunDefendValue(gameState, owner), dice: 1, base };
  }
  const mods = combatSideModifiers(gameState, owner, attack);
  let artillery = null;
  if (attack && supported) {
    const rowType = unitType === MECHANIZED_INFANTRY ? MECHANIZED_INFANTRY : 'infantry';
    artillery = artillerySupportState(
      [
        { type: rowType, quantity: 1 },
        { type: 'artillery', quantity: 1 },
      ],
      { applyInfantry: rowType === 'infantry' },
    );
  }
  const applied = applyCombatModifiers({
    unitType,
    attack,
    dieIndex: 0,
    base,
    hasJets: mods.hasJets,
    hasSuperSubs: mods.hasSuperSubs,
    artillery,
    pairedLeft: paired ? 1 : 0,
  });
  return {
    value: applied.need,
    dice: combatDicePerUnit(unitType, attack, mods.hasHeavyBombers),
    base,
  };
}

export function formatBattleBoardStat(stat, side = 'attack') {
  const letter = (side === 'defense' || side === 'defender') ? 'D' : 'A';
  const value = Number(stat?.value);
  const shown = Number.isFinite(value) ? value : 0;
  const dice = Number(stat?.dice) || 1;
  return dice > 1 ? `${letter}${shown}×${dice}` : `${letter}${shown}`;
}

export function rollCombatSide({
  units = [],
  supportUnits = null,
  type = 'attack',
  unitDefs = {},
  gameState = null,
  rollDie,
  applyInfantry = false,
  contextLabel = 'combat',
  side = 'attacker',
  seatOwner = null,
  gameOptions = null,
} = {}) {
  const attack = type === 'attack';
  const rolling = units || [];
  const supportFrom = supportUnits || rolling;
  const options = gameOptions || gameState?.gameOptions;
  const owner = seatOwner || rolling.find((unit) => unit?.owner)?.owner || null;
  const { hasJets, hasSuperSubs, hasHeavyBombers } = combatSideModifiers(gameState, owner, attack);
  let pairedLeft = attack
    ? countPairing(supportFrom, { enabled: tacticalBombersEnabled(options) }).paired
    : 0;
  const artillery = attack
    ? artillerySupportState(supportFrom, {
      applyInfantry: applyInfantry === true,
      perGun: artillerySupportPerGun(gameState, owner),
    })
    : null;
  const rolls = [];
  let hits = 0;
  const roll = typeof rollDie === 'function' ? rollDie : () => 1;

  for (const unit of rolling) {
    const def = unitDefs?.[unit?.type];
    if (!def) continue;
    if ((Number(unit.quantity) || 0) <= 0) continue;
    if (attack && (unit.type === GARRISON || def.defendOnly)) continue;
    const dicePerUnit = combatDicePerUnit(unit.type, attack, hasHeavyBombers);

    for (let i = 0; i < unit.quantity; i++) {
      for (let d = 0; d < dicePerUnit; d++) {
        const applied = applyCombatModifiers({
          unitType: unit.type,
          attack,
          dieIndex: d,
          base: attack ? def.attack : def.defense,
          hasJets,
          hasSuperSubs,
          artillery,
          pairedLeft,
        });
        pairedLeft = applied.pairedLeft;
        const need = applied.need;
        const face = roll({
          context: contextLabel,
          side,
          unit: unit.type,
          need,
          playerSeat: owner,
        });
        const hit = face <= need;
        const row = {
          unit: unit.type,
          unitType: unit.type,
          roll: face,
          hit,
        };
        if (attack) row.attackValue = need;
        else row.defenseValue = need;
        rolls.push(row);
        if (hit) hits += 1;
      }
    }
  }

  return { hits, rolls };
}

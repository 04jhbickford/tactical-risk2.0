// Enhanced combat resolution UI with dice animation, probability, and casualty selection

import { getUnitIconPath } from '../utils/unitIcons.js';
import { formatUnitName } from '../utils/unitNames.js';
import { isMobileShell, setShellFlag } from './mobileShell.js';
import { syncBottomSurfaces } from './bottomSurface.js';
import { airLandsDuringNonCombat, airStackSpent, mergeLiveCarrierLoads, remainingAirLandingsToAssign } from '../state/airLanding.js';
import {
  getEnemyCombatUnits,
  getFriendlyCombatUnits,
  countLivingUnits,
  territoryHasEnemyCombatUnits,
  territoryCombatAlreadyResolved,
  summarizeCombatForce,
  livingForcePicture,
  applyCasualtySelection,
  attackerCanSneakShot,
  defenderCanSneakShot,
  SNEAK_SHOT_AVAILABLE_LABEL,
  sideHasDestroyer,
  combatSessionLocked,
  countAirHits,
  unitsForGeneralCombat,
  unitsSubsMayRoll,
  airVersusSubStalemate,
  battleHasNoLegalHit,
  sideHasNonTransportUnit,
  transportsLackAShield,
  AIR_CANNOT_HIT_SUBS_HINT,
  NO_LEGAL_AIR_LANDING_NOTE,
} from '../state/combatUnits.js';
import { dequeueResolvedCombatHeads, applyTerritoryCapture } from '../state/combatFinalize.js';
import { persistableUnit } from '../state/persistState.js';
import { isRaidMission } from '../state/strategicBombing.js';
import { aaPlaneShots, applyAaRolls } from '../state/aaFire.js';
import { paradropBomberCount, paradropRetreatApplies, removeParadropInfantry } from '../state/paratroopers.js';
import { emitGameEvent, getGameEventLog } from '../multiplayer/gameEventLog.js';
import { flushDiceBuffer } from '../stats/diceTracker.js';
import { renderCombatBattleList } from './battleOrder.js';
import {
  countPairing,
  TACTICAL_PAIR_LABEL,
  tacticalBombersEnabled,
} from '../state/tacticalPairing.js';
import {
  artillerySupportState,
  MECHANIZED_INFANTRY,
  MECHANIZED_SUPPORT_LABEL,
} from '../state/mechanizedInfantry.js';
import {
  GARRISON,
  clampGarrisonSelection,
  garrisonHitAllowed,
} from '../state/garrison.js';
import { battleBoardStat, formatBattleBoardStat, rollCombatSide } from '../state/combatRoll.js';
import { artillerySupportPerGun, bombardShotsForShip } from '../state/techStats.js';
import { defendingAaNeed } from '../state/radioDeception.js';

export {
  getEnemyCombatUnits,
  getFriendlyCombatUnits,
  countLivingUnits,
  territoryHasEnemyCombatUnits,
  territoryCombatAlreadyResolved,
  summarizeCombatForce,
};

// Readable AA result step (UI only). One die per attacking aircraft,
// hit on the AA defend value (1, or 2 with Wasserfall). That die kills
// that aircraft. No attacker choice.
export const AA_RESULT_PHASE = 'aaResults';
export const AA_RESULT_AUTO_PAUSE_MS = 600;

export function formatCombatForceLine(units, formatName = formatUnitName, statFor = null) {
  return summarizeCombatForce(units)
    .map(({ type, quantity }) => {
      const name = String(formatName(type) || type).toLowerCase();
      const extra = typeof statFor === 'function' ? statFor(type) : '';
      return extra ? `${quantity} ${name} ${extra}` : `${quantity} ${name}`;
    })
    .join(' · ');
}

// Attackers only. A paired tactical bomber shows its boosted attack.
// Defenders keep the plain catalog line.
export function formatAttackerCombatLine(units, { enabled = true, statFor = null, perGun = 1 } = {}) {
  const pairing = countPairing(units, { enabled: enabled !== false });
  // Same support book the dice consume: infantry take the guns first,
  // then mechanized infantry. One call, not a second copy of the +1.
  const support = artillerySupportState(units, { applyInfantry: true, perGun });
  let pairedLeft = pairing.paired;
  let infantryLeft = support.infantrySupported;
  let mechLeft = support.mechSupported;
  const mark = (type, flags) => {
    if (typeof statFor !== 'function') return '';
    const label = statFor(type, flags) || '';
    return label ? ` ${label}` : '';
  };
  const parts = [];
  for (const { type, quantity } of summarizeCombatForce(units)) {
    const qty = Math.max(0, Number(quantity) || 0);
    if (qty <= 0) continue;
    const name = String(formatUnitName(type) || type).toLowerCase();
    if (type === 'tacticalBomber' && pairedLeft > 0) {
      const boosted = Math.min(qty, pairedLeft);
      pairedLeft -= boosted;
      parts.push(`${boosted} ${TACTICAL_PAIR_LABEL}${mark(type, { paired: true })}`);
      const rest = qty - boosted;
      if (rest > 0) parts.push(`${rest} ${name}${mark(type, {})}`);
      continue;
    }
    if (type === MECHANIZED_INFANTRY && mechLeft > 0) {
      const boosted = Math.min(qty, mechLeft);
      mechLeft -= boosted;
      parts.push(`${boosted} ${MECHANIZED_SUPPORT_LABEL}${mark(type, { supported: true })}`);
      const rest = qty - boosted;
      if (rest > 0) parts.push(`${rest} ${name}${mark(type, {})}`);
      continue;
    }
    // Supported and plain infantry roll different numbers. Show each run.
    // When every die agrees, keep one count.
    if (type === 'infantry' && infantryLeft > 0 && typeof statFor === 'function') {
      const boosted = Math.min(qty, infantryLeft);
      infantryLeft -= boosted;
      const supportedLabel = mark(type, { supported: true });
      const plainLabel = mark(type, {});
      if (supportedLabel === plainLabel) {
        parts.push(`${qty} ${name}${plainLabel}`);
      } else {
        parts.push(`${boosted} ${name}${supportedLabel}`);
        const rest = qty - boosted;
        if (rest > 0) parts.push(`${rest} ${name}${plainLabel}`);
      }
      continue;
    }
    parts.push(`${qty} ${name}${mark(type, {})}`);
  }
  return parts.join(' · ');
}

function boardStatLabel(unitDefs, gameState, unitType, side, owner, flags = {}) {
  return formatBattleBoardStat(battleBoardStat({
    unitType,
    side,
    unitDefs,
    owner,
    gameState,
    supported: !!flags.supported,
    paired: !!flags.paired,
  }), side);
}

function unitStatTitle(unitDefs, gameState, unitType, owner) {
  const attack = battleBoardStat({
    unitType, side: 'attack', unitDefs, owner, gameState,
  });
  const defense = battleBoardStat({
    unitType, side: 'defense', unitDefs, owner, gameState,
  });
  const dice = (stat) => (stat.dice > 1 ? `${stat.value} ×${stat.dice}` : String(stat.value));
  return `Attack ${dice(attack)}, Defense ${dice(defense)}`;
}

export function resolveCombatNextLine(phase, { winner = null } = {}) {
  if (phase === 'resolved') {
    return winner === 'attacker' ? 'Attacker wins' : 'Defender holds';
  }
  if (phase === 'aaFire') return 'Next: AA fire';
  if (phase === AA_RESULT_PHASE) return 'AA results — Continue';
  if (phase === 'bombardment') return 'Next: shore bombardment';
  if (phase === 'selectCasualties') return 'Assign hits, then Confirm';
  if (phase === 'selectAACasualties') return 'Assign AA hits, then Confirm';
  if (phase === 'selectBombardmentCasualties') return 'Assign bombardment hits, then Confirm';
  if (phase === 'rolling') return 'Rolling…';
  if (phase === 'ready') return 'Next: roll combat';
  if (phase === 'airLanding') return 'Land aircraft';
  if (phase === 'submarineFirstStrike') return 'Next: submarine sneak shot';
  if (phase === 'selectRetreat') return 'Choose retreat';
  return 'Combat';
}

export function shouldUsePhoneCombatSummary({ mobile = false } = {}) {
  return !!mobile;
}

export const PHONE_COMBAT_STEPS = ['odds', 'select', 'resolve'];

// Progressive disclosure. One job per chip — not one packed 42dvh modal.
// Odds: take-chance + who-vs-who. Select: assign hits. Resolve: dice / result.
export function resolvePhoneCombatStep(phase) {
  if (phase === 'selectCasualties'
    || phase === 'selectAACasualties'
    || phase === 'selectBombardmentCasualties'
    || phase === 'selectRetreat'
    || phase === 'airLanding') {
    return 'select';
  }
  if (phase === 'rolling' || phase === AA_RESULT_PHASE || phase === 'resolved') {
    return 'resolve';
  }
  return 'odds';
}

export function phoneCombatStepIndex(step) {
  const i = PHONE_COMBAT_STEPS.indexOf(step);
  return i >= 0 ? i + 1 : 1;
}

// 390-tall landscape (and short phones) cannot host the 40px hero + 3 CTAs.
export function shouldCompactPhoneCombatHero({ viewportHeight = 0 } = {}) {
  const h = Number(viewportHeight);
  return Number.isFinite(h) && h > 0 && h <= 500;
}

function escapeReportText(value) {
  return String(value ?? '').replace(/[&<>"']/g, (ch) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  }[ch]));
}

// Group rolls that were already made. Does not roll.
export function groupRollsByUnitType(rolls) {
  const groups = [];
  const index = new Map();
  for (const roll of rolls || []) {
    const unitType = roll?.unitType || 'unit';
    let group = index.get(unitType);
    if (!group) {
      group = { unitType, rolls: [], hits: 0 };
      index.set(unitType, group);
      groups.push(group);
    }
    group.rolls.push(roll);
    if (roll?.hit) group.hits += 1;
  }
  return groups;
}

// Classic naval battle report. Reads lastRolls only — never calls Math.random.
export function renderNavalDiceReport(lastRolls) {
  if (!lastRolls) return '';
  const attackGroups = groupRollsByUnitType(lastRolls.attackRolls);
  const defenseGroups = groupRollsByUnitType(lastRolls.defenseRolls);

  const side = (label, groups, totalHits, sideClass) => {
    const rows = groups.length
      ? groups.map((group) => {
        const faces = group.rolls.map((roll) => {
          const face = Number(roll?.roll);
          const shown = Number.isFinite(face) ? String(face) : '';
          return `<span class="die-mini ${roll?.hit ? 'hit' : 'miss'}">${shown}</span>`;
        }).join('');
        const hits = group.hits;
        return `<div class="naval-dice-row">
          <span class="naval-dice-type">${escapeReportText(group.unitType)}</span>
          <span class="naval-dice-faces">${faces}</span>
          <span class="naval-dice-hits">${hits} hit${hits === 1 ? '' : 's'}</span>
        </div>`;
      }).join('')
      : '<div class="naval-dice-empty">No dice</div>';
    const total = Number(totalHits) || 0;
    return `<div class="naval-dice-side ${sideClass}">
      <div class="naval-dice-head"><span>${label}</span><span class="naval-dice-total">${total} hit${total === 1 ? '' : 's'}</span></div>
      ${rows}
    </div>`;
  };

  return `<div class="naval-dice-report" data-naval-dice-report="1">
    ${side('Attack', attackGroups, lastRolls.attackHits, 'attacker')}
    ${side('Defense', defenseGroups, lastRolls.defenseHits, 'defender')}
  </div>`;
}

// Same simplified expected-hits model the desktop bar uses. UI only —
// does not change combat resolution.
export function phoneCombatAttackerWinPercent({
  attackers = [],
  defenders = [],
  unitDefs = {},
  tacticalBombers = false,
} = {}) {
  const pairing = countPairing(attackers, { enabled: tacticalBombers === true });
  let pairedLeft = pairing.paired;
  let mechLeft = artillerySupportState(attackers, { applyInfantry: true }).mechSupported;
  let attackPower = 0;
  let attackUnits = 0;
  for (const unit of attackers || []) {
    const def = unitDefs?.[unit.type];
    const qty = Number(unit?.quantity) || 0;
    if (def && def.attack > 0 && qty > 0) {
      let power = (def.attack / 6) * qty;
      if (unit.type === 'tacticalBomber' && pairedLeft > 0) {
        const boosted = Math.min(qty, pairedLeft);
        power = (4 / 6) * boosted + (def.attack / 6) * (qty - boosted);
        pairedLeft -= boosted;
      }
      if (unit.type === MECHANIZED_INFANTRY && mechLeft > 0) {
        const boosted = Math.min(qty, mechLeft);
        power = (2 / 6) * boosted + (def.attack / 6) * (qty - boosted);
        mechLeft -= boosted;
      }
      attackPower += power;
      attackUnits += qty;
    }
  }

  let defensePower = 0;
  let defenseUnits = 0;
  for (const unit of defenders || []) {
    const def = unitDefs?.[unit.type];
    if (def && def.defense > 0) {
      defensePower += (def.defense / 6) * unit.quantity;
      defenseUnits += unit.quantity;
    }
  }

  if (attackUnits === 0 || defenseUnits === 0) {
    return attackUnits > 0 ? 100 : 0;
  }

  const attackerAdvantage = (attackPower / defenseUnits) - (defensePower / attackUnits);
  const probability = 50 + (attackerAdvantage * 30);
  return Math.max(5, Math.min(95, probability));
}

// Land units take a land territory. A sea unit that clears a sea zone keeps
// the existing "captures" line. Aircraft do not take either.
export const AIR_ONLY_VICTORY_NOTE = 'Victory - but the territory remains under their control.';

// An undamaged battleship absorbs the first hit as damage. Destroy stays
// unavailable until that hit is assigned. A ship already damaged can be sunk
// with the next single hit.
export function battleshipDestroyCap(damagedCount = 0, undamagedCount = 0, pendingDamage = 0) {
  const damaged = Math.max(0, Number(damagedCount) || 0);
  const fresh = Math.max(0, Number(undamagedCount) || 0);
  const pending = Math.max(0, Number(pendingDamage) || 0);
  return damaged + Math.min(pending, fresh);
}

export function attackerSurvivorsCaptureTerritory(attackers, unitDefs) {
  return (attackers || []).some((unit) => {
    if (!unit || unit.type === 'aaGun') return false;
    if ((Number(unit.quantity) || 0) <= 0) return false;
    const def = unitDefs?.[unit.type];
    return !!(def && def.isLand);
  });
}

function attackerSurvivorsIncludeSea(attackers, unitDefs) {
  return (attackers || []).some((unit) => {
    if (!unit || (Number(unit.quantity) || 0) <= 0) return false;
    return !!unitDefs?.[unit.type]?.isSea;
  });
}

export function combatVictoryClaimsCapture({
  winner = null,
  attackers = [],
  unitDefs = {},
  isWater = false,
} = {}) {
  if (winner !== 'attacker') return false;
  if (attackerSurvivorsCaptureTerritory(attackers, unitDefs)) return true;
  if (isWater && attackerSurvivorsIncludeSea(attackers, unitDefs)) return true;
  return false;
}

export function formatPhoneCombatHeroOdds({
  attackerWinPercent = 0,
  territoryName = '',
  hasAttackers = false,
  hasDefenders = false,
  phase = null,
  winner = null,
  captured = true,
} = {}) {
  const land = String(territoryName || '').trim();
  if (phase === 'resolved') {
    if (winner === 'attacker') {
      const took = captured !== false;
      return {
        percent: 100,
        text: '100%',
        label: took
          ? (land ? `Taken · ${land}` : 'Territory taken')
          : (land ? `Not taken · ${land}` : 'Territory not taken'),
      };
    }
    return {
      percent: 0,
      text: '0%',
      label: land ? `Held · ${land}` : 'Defender holds',
    };
  }
  const pct = Math.round(Math.max(0, Math.min(100, Number(attackerWinPercent) || 0)));
  let label = land ? `to take ${land}` : 'to take this territory';
  if (!hasAttackers) label = 'no attacking units';
  else if (!hasDefenders) label = land ? `undefended · ${land}` : 'undefended';
  return { percent: pct, text: `${pct}%`, label };
}

export class CombatUI {
  constructor() {
    this.gameState = null;
    this.unitDefs = null;
    this.actionLog = null;
    this.onCombatComplete = null;
    this.onCombatStart = null; // Callback when a combat starts (for camera centering)
    this.onAirLandingRequired = null; // Callback when air landing phase starts

    this.currentTerritory = null;
    this.combatState = null; // { attackers, defenders, phase, pendingCasualties }
    this.diceAnimation = null;
    this.lastRolls = null;
    this.cardAwarded = null;
    this.isMinimized = false;
    this.phoneCombatDetailSide = null;
    this._phoneCombatStepPin = null;
    this._lastPhoneCombatPhase = null;

    this._create();
  }

  setOnAirLandingRequired(callback) {
    this.onAirLandingRequired = callback;
  }

  setOnCombatStart(callback) {
    this.onCombatStart = callback;
  }

  _create() {
    this.el = document.createElement('div');
    this.el.id = 'combatPopup';
    this.el.className = 'combat-popup hidden';
    document.body.appendChild(this.el);
  }

  setGameState(gameState) {
    this.gameState = gameState;
  }

  setUnitDefs(unitDefs) {
    this.unitDefs = unitDefs;
  }

  setOnComplete(callback) {
    this.onCombatComplete = callback;
  }

  setOnAllCombatsResolved(callback) {
    this.onAllCombatsResolved = callback;
  }

  setActionLog(actionLog) {
    this.actionLog = actionLog;
  }

  hasCombats() {
    return this.gameState && this.gameState.combatQueue.length > 0;
  }

  showNextCombat() {
    this._airLandingDelegatedTerritory = null;
    const skipped = this._dequeueResolvedCombatHeads();
    if (!this.hasCombats()) {
      this.hide();
      return { shown: false, skipped };
    }

    const savedSession = this.gameState.activeCombatSession || null;
    if (combatSessionLocked(savedSession) && savedSession.territory
      && (this.gameState.combatQueue || []).includes(savedSession.territory)
      && this.gameState.combatQueue[0] !== savedSession.territory) {
      this.gameState.moveCombatToFront?.(savedSession.territory);
    }
    this.currentTerritory = this.gameState.combatQueue[0];
    this._initCombatState();
    if (savedSession?.territory === this.currentTerritory) {
      this._applySavedCombatSession(savedSession);
    }
    this._persistCombatSession();
    this._render();
    this.el.classList.remove('hidden');
    this._syncCombatChromeFlag();

    // Notify main.js to center camera on combat territory
    if (this.onCombatStart) {
      this.onCombatStart(this.currentTerritory);
    }
    return { shown: true, skipped };
  }

  // Queue head with no enemy combat units is already resolved (win committed
  // or empty). A 0-attacker leftover (AA wipe synced, reload before Next)
  // is also done — do not paint Roll Dice with nobody left to fight.
  // AA-only still counts while attacking air (or any friendly combat unit) remains.
  _dequeueResolvedCombatHeads() {
    const { skipped } = dequeueResolvedCombatHeads(this.gameState, {
      unitDefs: this.unitDefs || {},
      logSoftLock: (entry) => getGameEventLog()?.logSoftLockEscape(entry),
    });
    return skipped;
  }

  hide() {
    const session = this.gameState?.activeCombatSession;
    const stillQueued = session?.territory && (this.gameState?.combatQueue || []).includes(session.territory);
    if (!combatSessionLocked(session) || !stillQueued) {
      this.gameState?.setActiveCombatSession?.(null);
    }
    flushDiceBuffer(this.gameState);
    this.el.classList.add('hidden');
    this._syncCombatChromeFlag();
    this._airLandingDelegatedTerritory = null;
    this.currentTerritory = null;
    this.combatState = null;
    this.diceAnimation = null;
    this.lastRolls = null;
    this.phoneCombatDetailSide = null;
    this._phoneCombatStepPin = null;
    this._lastPhoneCombatPhase = null;
  }

  _syncCombatChromeFlag() {
    const visible = !!this.el && !this.el.classList.contains('hidden');
    setShellFlag('combat-active', visible);
    syncBottomSurfaces();
  }

  _initCombatState() {
    const player = this.gameState.currentPlayer;
    const units = this.gameState.getUnitsAt(this.currentTerritory);

    const cloneCombatUnit = (unit) => {
      const copy = { ...unit };
      if (Array.isArray(unit.cargo)) copy.cargo = unit.cargo.map((item) => ({ ...item }));
      if (Array.isArray(unit.aircraft)) copy.aircraft = unit.aircraft.map((item) => ({ ...item }));
      return copy;
    };
    const attackers = units
      .filter(u => u.owner === player.id && u.raid !== true && u.raided !== true)
      .map(cloneCombatUnit);

    // Include aircraft from carriers as separate combat units
    // In A&A rules, carrier-based aircraft launch and participate in combat
    const attackerCarriers = attackers.filter(u => u.type === 'carrier');
    for (const carrier of attackerCarriers) {
      if (carrier.aircraft && carrier.aircraft.length > 0) {
        for (const aircraft of carrier.aircraft) {
          // Find if we already have this type of aircraft in attackers
          const existing = attackers.find(u => (
            u.type === aircraft.type
            && u.owner === aircraft.owner
            && airStackSpent(u, 0) === airStackSpent(aircraft, 0)
          ));
          if (existing) {
            existing.quantity = (existing.quantity || 1) + 1;
          } else {
            attackers.push({ type: aircraft.type, owner: aircraft.owner, quantity: 1, fromCarrier: true });
          }
        }
        // Clear aircraft from carrier - they're now in combat separately
        // They will need to land after combat (on this carrier or another valid location)
        carrier.aircraft = [];
      }
    }

    // Exclude factories from combat - they are captured, not destroyed
    const defenders = units
      .filter(u => u.owner !== player.id && !this.gameState.areAllies(player.id, u.owner) && u.type !== 'factory')
      .map(cloneCombatUnit);

    // Include aircraft from defender carriers as combat units
    const defenderCarriers = defenders.filter(u => u.type === 'carrier');
    for (const carrier of defenderCarriers) {
      if (carrier.aircraft && carrier.aircraft.length > 0) {
        for (const aircraft of carrier.aircraft) {
          const existing = defenders.find(u => (
            u.type === aircraft.type
            && u.owner === aircraft.owner
            && airStackSpent(u, 0) === airStackSpent(aircraft, 0)
          ));
          if (existing) {
            existing.quantity = (existing.quantity || 1) + 1;
          } else {
            defenders.push({ type: aircraft.type, owner: aircraft.owner, quantity: 1, fromCarrier: true });
          }
        }
        carrier.aircraft = [];
      }
    }

    // Check for AA guns and attacking aircraft
    const aaGuns = defenders.filter(u => u.type === 'aaGun');
    const attackingAir = attackers.filter(u => {
      const def = this.unitDefs[u.type];
      return def && def.isAir;
    });

    // A&A Submarine Rules: Check for submarines and destroyers
    // IMPORTANT: Must check quantity > 0 to ensure units are actually present, not just empty entries
    const attackerSubs = attackers.filter(u => u.type === 'submarine' && u.quantity > 0);
    const defenderSubs = defenders.filter(u => u.type === 'submarine' && u.quantity > 0);
    const attackerHasDestroyer = attackers.some(u => u.type === 'destroyer' && u.quantity > 0);
    const defenderHasDestroyer = defenders.some(u => u.type === 'destroyer' && u.quantity > 0);
    // Each side sneak-shots when the opposing side has no destroyer and a
    // unit those hits can be assigned to. Both sides may qualify together.
    const attackerSubsHaveFirstStrike = attackerCanSneakShot(attackerSubs, defenders, defenderHasDestroyer, this.unitDefs);
    const defenderSubsHaveFirstStrike = defenderCanSneakShot(defenderSubs, attackers, attackerHasDestroyer, this.unitDefs);
    const attackerSubsCanSubmergeNow = attackerSubs.length > 0 && !defenderHasDestroyer;
    const defenderSubsCanSubmergeNow = defenderSubs.length > 0 && !attackerHasDestroyer;
    const hasSubmarineFirstStrike = attackerSubsHaveFirstStrike
      || defenderSubsHaveFirstStrike
      || attackerSubsCanSubmergeNow
      || defenderSubsCanSubmergeNow;

    // Calculate shore bombardment for amphibious assaults
    const bombardmentResult = this._calculateBombardment();

    // Determine initial phase - check bombardment, AA fire, submarine first strike, then ready
    let initialPhase = 'ready';
    if (bombardmentResult.rolls.length > 0) {
      initialPhase = 'bombardment';
    } else if (aaGuns.length > 0 && attackingAir.length > 0) {
      initialPhase = 'aaFire';
    } else if (hasSubmarineFirstStrike) {
      initialPhase = 'submarineFirstStrike';
    }

    // Check if submarines should auto-submerge (facing only air units)
    const attackerHasOnlyAir = attackers.length > 0 && attackers.every(u => this.unitDefs[u.type]?.isAir);
    const defenderHasOnlyAir = defenders.filter(u => u.type !== 'aaGun').length > 0 &&
      defenders.filter(u => u.type !== 'aaGun').every(u => this.unitDefs[u.type]?.isAir);

    // Track submerged submarines (they exit combat but stay in the zone)
    const attackerSubsCanSubmerge = attackerSubs.length > 0 && !defenderHasDestroyer;
    const defenderSubsCanSubmerge = defenderSubs.length > 0 && !attackerHasDestroyer;

    this.combatState = {
      attackers,
      defenders,
      phase: initialPhase,
      pendingAttackerCasualties: 0,
      pendingDefenderCasualties: 0,
      selectedAttackerCasualties: {},
      selectedDefenderCasualties: {},
      winner: null,
      aaFired: false,
      aaResults: null,
      aaCasualtiesApplied: false,
      bombardmentRolls: bombardmentResult.rolls,
      bombardmentHits: bombardmentResult.hits,
      bombardmentFired: false,
      hasAA: aaGuns.length > 0 && attackingAir.length > 0,
      // A&A Submarine rules tracking
      attackerSubsHaveFirstStrike,
      defenderSubsHaveFirstStrike,
      hasSubmarineFirstStrike,
      submarineFirstStrikeFired: false,
      // Submarine submerge tracking
      attackerSubsCanSubmerge,
      defenderSubsCanSubmerge,
      attackerSubmergedSubs: 0, // Count of submerged attacking subs
      defenderSubmergedSubs: 0, // Count of submerged defending subs
      attackerHasOnlyAir,
      defenderHasOnlyAir,
      defenderSeatId: defenders.find((u) => u.owner)?.owner || null,
      combatRound: 1,
      // Track submarine hits in regular combat (can't hit air)
      attackerSubHits: 0,
      defenderSubHits: 0,
      attackerAirHits: 0,
      defenderAirHits: 0,
      attackerHasDestroyer,
      defenderHasDestroyer,
      // Air landing tracking
      airUnitsToLand: [], // { type, quantity, landingOptions }
      selectedLandings: {}, // { unitType: territoryName }
      // Battle summary tracking - accumulate losses throughout battle
      totalAttackerLosses: {}, // { unitType: count }
      totalDefenderLosses: {}, // { unitType: count }
      // Store initial forces for summary
      initialAttackers: attackers.map(u => ({ type: u.type, quantity: u.quantity })),
      initialDefenders: defenders.map(u => ({ type: u.type, quantity: u.quantity })),
    };

    this.lastRolls = null;

    // Fail-closed: never open Roll Dice / rolling with nobody left to attack
    // (reload after AA wipe synced 0 attackers but dequeue missed).
    if (countLivingUnits(this.combatState.attackers) <= 0) {
      this.combatState.phase = 'resolved';
      this.combatState.winner = 'defender';
    }
    this._applyOpeningSeaRules();
  }

  _persistCombatSession() {
    if (!this.gameState?.setActiveCombatSession || !this.currentTerritory || !this.combatState) return;
    const state = this.combatState;
    this.gameState.setActiveCombatSession({
      territory: this.currentTerritory,
      combatRound: state.combatRound || 1,
      phase: state.phase || 'ready',
      pendingAttackerCasualties: state.pendingAttackerCasualties || 0,
      pendingDefenderCasualties: state.pendingDefenderCasualties || 0,
      selectedAttackerCasualties: state.selectedAttackerCasualties || {},
      selectedDefenderCasualties: state.selectedDefenderCasualties || {},
      aaFired: !!state.aaFired,
      bombardmentFired: !!state.bombardmentFired,
      submarineFirstStrikeFired: !!state.submarineFirstStrikeFired,
      attackerSubmergedSubs: state.attackerSubmergedSubs || 0,
      defenderSubmergedSubs: state.defenderSubmergedSubs || 0,
      attackerSubHits: state.attackerSubHits || 0,
      defenderSubHits: state.defenderSubHits || 0,
      attackerAirHits: state.attackerAirHits || 0,
      defenderAirHits: state.defenderAirHits || 0,
      attackerHasDestroyer: !!state.attackerHasDestroyer,
      defenderHasDestroyer: !!state.defenderHasDestroyer,
      lastRolls: this.lastRolls ? {
        attackRolls: (this.lastRolls.attackRolls || []).map((row) => ({ ...row })),
        defenseRolls: (this.lastRolls.defenseRolls || []).map((row) => ({ ...row })),
        attackHits: Number(this.lastRolls.attackHits) || 0,
        defenseHits: Number(this.lastRolls.defenseHits) || 0,
        attackerSubHits: Number(this.lastRolls.attackerSubHits) || 0,
        defenderSubHits: Number(this.lastRolls.defenderSubHits) || 0,
        attackerAirHits: Number(this.lastRolls.attackerAirHits) || 0,
        defenderAirHits: Number(this.lastRolls.defenderAirHits) || 0,
      } : null,
    });
    const sync = this.gameState?.syncManager;
    if (sync?.pushStateNow) {
      try { sync.pushStateNow(); } catch { /* the next notify still retries */ }
    }
  }

  _applySavedCombatSession(saved) {
    if (!this.combatState || !saved) return;
    if (saved.combatRound) this.combatState.combatRound = Number(saved.combatRound) || 1;
    if (saved.phase) this.combatState.phase = saved.phase;
    if (saved.pendingAttackerCasualties) {
      this.combatState.pendingAttackerCasualties = Number(saved.pendingAttackerCasualties) || 0;
    }
    if (saved.pendingDefenderCasualties) {
      this.combatState.pendingDefenderCasualties = Number(saved.pendingDefenderCasualties) || 0;
    }
    if (saved.selectedAttackerCasualties) {
      this.combatState.selectedAttackerCasualties = { ...saved.selectedAttackerCasualties };
    }
    if (saved.selectedDefenderCasualties) {
      this.combatState.selectedDefenderCasualties = { ...saved.selectedDefenderCasualties };
    }
    if (saved.aaFired) this.combatState.aaFired = true;
    if (saved.bombardmentFired) this.combatState.bombardmentFired = true;
    if (saved.submarineFirstStrikeFired) this.combatState.submarineFirstStrikeFired = true;
    if (saved.attackerSubmergedSubs) this.combatState.attackerSubmergedSubs = saved.attackerSubmergedSubs;
    if (saved.defenderSubmergedSubs) this.combatState.defenderSubmergedSubs = saved.defenderSubmergedSubs;
    if (saved.attackerSubHits) this.combatState.attackerSubHits = Number(saved.attackerSubHits) || 0;
    if (saved.defenderSubHits) this.combatState.defenderSubHits = Number(saved.defenderSubHits) || 0;
    if (saved.attackerAirHits) this.combatState.attackerAirHits = Number(saved.attackerAirHits) || 0;
    if (saved.defenderAirHits) this.combatState.defenderAirHits = Number(saved.defenderAirHits) || 0;
    if (saved.attackerHasDestroyer) this.combatState.attackerHasDestroyer = true;
    if (saved.defenderHasDestroyer) this.combatState.defenderHasDestroyer = true;
    if (saved.lastRolls && typeof saved.lastRolls === 'object') {
      this.lastRolls = {
        attackRolls: Array.isArray(saved.lastRolls.attackRolls) ? saved.lastRolls.attackRolls.map((row) => ({ ...row })) : [],
        defenseRolls: Array.isArray(saved.lastRolls.defenseRolls) ? saved.lastRolls.defenseRolls.map((row) => ({ ...row })) : [],
        attackHits: Number(saved.lastRolls.attackHits) || 0,
        defenseHits: Number(saved.lastRolls.defenseHits) || 0,
        attackerSubHits: Number(saved.lastRolls.attackerSubHits) || 0,
        defenderSubHits: Number(saved.lastRolls.defenderSubHits) || 0,
        attackerAirHits: Number(saved.lastRolls.attackerAirHits) || 0,
        defenderAirHits: Number(saved.lastRolls.defenderAirHits) || 0,
      };
      // A reload during the roll animation must keep the faces already thrown.
      if (this.combatState.phase === 'rolling' && (this.lastRolls.attackRolls.length || this.lastRolls.defenseRolls.length)) {
        this.combatState.phase = 'selectCasualties';
        this.combatState.pendingDefenderCasualties = this.lastRolls.attackHits;
        this.combatState.pendingAttackerCasualties = this.lastRolls.defenseHits;
      }
    }
  }

  // Subs facing only aircraft leave the fight and stay in the zone.
  // The battle does not roll again.
  _restowCombatCarrierAir() {
    const combined = [
      ...(this.combatState?.attackers || []),
      ...(this.combatState?.defenders || []),
    ];
    this.gameState?._restowCarrierAir?.(combined, this.unitDefs);
  }

  _openAirSubStalemate() {
    if (!this.combatState || !this._currentTerritoryIsWater()) return false;
    const { attackers, defenders } = this.combatState;
    const stalled = airVersusSubStalemate(attackers, defenders, this.unitDefs)
      || battleHasNoLegalHit(attackers, defenders, this.unitDefs);
    if (!stalled) return false;
    this._restowCombatCarrierAir();
    this.combatState.phase = 'resolved';
    this.combatState.winner = 'submerged';
    this.combatState.submerged = true;
    const territory = this.currentTerritory;
    if (territory && this.gameState) {
      this.gameState.combatQueue = (this.gameState.combatQueue || []).filter((name) => name !== territory);
      this._syncCombatStateToGame();
      this._logNavalLossesIfNeeded('submerged');
    }
    return true;
  }

  // Transports with no hittable escort are removed when the enemy can hit them.
  // A submarine aircraft cannot hit does not escort them. The sub stays.
  _scrapUndefendedTransports() {
    if (!this.combatState || !this._currentTerritoryIsWater()) return false;
    const { attackers, defenders, totalAttackerLosses, totalDefenderLosses } = this.combatState;
    let changed = false;
    const scrap = (list, losses, byOwner) => {
      for (const transport of (list || []).filter((unit) => unit.type === 'transport' && (Number(unit.quantity) || 0) > 0)) {
        if (byOwner) this._addTypedLoss(losses, transport.owner, 'transport', transport.quantity);
        else losses.transport = (losses.transport || 0) + (Number(transport.quantity) || 0);
        transport.quantity = 0;
        this._recordHullCargo(transport, losses, this._extraLossMap());
        changed = true;
      }
    };
    if (transportsLackAShield(defenders, attackers, this.unitDefs, 'attack')) {
      scrap(defenders, totalDefenderLosses, true);
    }
    if (transportsLackAShield(attackers, defenders, this.unitDefs, 'defense')) {
      scrap(attackers, totalAttackerLosses, false);
    }
    if (!changed) return false;
    this.combatState.attackers = (attackers || []).filter((unit) => (Number(unit.quantity) || 0) > 0);
    this.combatState.defenders = (defenders || []).filter((unit) => (Number(unit.quantity) || 0) > 0);
    return true;
  }

  _applyOpeningSeaRules() {
    const scrapped = this._scrapUndefendedTransports();
    if (scrapped) this._syncCombatStateToGame();
    if (this._openAirSubStalemate()) return true;
    if (!scrapped) return false;
    const { attackers, defenders } = this.combatState;
    if ((defenders || []).length === 0 && (attackers || []).length > 0) {
      this.combatState.winner = 'attacker';
      this._checkAirLanding();
    } else if ((attackers || []).length === 0) {
      this.combatState.winner = 'defender';
      this.combatState.phase = 'resolved';
    }
    return true;
  }

  _calculateBombardment() {
    // Calculate shore bombardment from ships in adjacent sea zones
    // A&A Rule: Shore bombardment ONLY occurs during amphibious assaults (units from transports)
    const player = this.gameState.currentPlayer;
    const territory = this.currentTerritory;
    const hits = [];
    const rolls = [];

    // Check if this is a land territory
    const t = this.gameState.territoryByName[territory];
    if (!t || t.isWater) return { hits: 0, rolls: [] };

    // Shore bombardment only allowed when units are amphibiously assaulting (came from transports)
    if (!this.gameState.hasAmphibiousAssault(territory)) {
      return { hits: 0, rolls: [] };
    }

    // Find adjacent sea zones with friendly ships that can bombard
    const connections = t.connections || [];
    for (const connName of connections) {
      const connT = this.gameState.territoryByName[connName];
      if (!connT?.isWater) continue;

      // A&A Anniversary Rule: Check if sea zone is cleared (no enemy naval units)
      // Shore bombardment only allowed from sea zones where naval battle was already won
      // or there were no enemy naval units to begin with
      if (!this.gameState.isSeaZoneClearedForBombardment(connName)) {
        continue; // Cannot bombard from contested sea zones
      }

      // Check for friendly ships that can bombard
      const seaUnits = this.gameState.units[connName] || [];
      for (const unit of seaUnits) {
        if (unit.owner !== player.id) continue;

        const def = this.unitDefs[unit.type];
        if (!def?.isSea) continue;

        // Ships that can bombard: battleships (attack 4) and cruisers (attack 3)
        if (unit.type === 'battleship' || unit.type === 'cruiser') {
          const shots = bombardShotsForShip(this.gameState, unit);
          for (let i = 0; i < unit.quantity; i++) {
            for (let shot = 0; shot < shots; shot++) {
              rolls.push({
                unit: unit.type,
                source: connName,
                attackValue: def.attack,
                roll: null,  // Will be set when fired
                hit: null
              });
            }
          }
        }
      }
    }

    return { hits: 0, rolls };
  }

  _fireBombardment() {
    const { bombardmentRolls } = this.combatState;
    let hits = 0;

    // Roll for each bombarding ship
    for (const roll of bombardmentRolls) {
      roll.roll = this._rollD6({
        context: 'bombard',
        side: 'attacker',
        unit: roll.unit,
        need: roll.attackValue,
        playerSeat: this.gameState?.currentPlayer?.id || null,
      });
      roll.hit = roll.roll <= roll.attackValue;
      if (roll.hit) hits++;
    }

    this.combatState.bombardmentHits = hits;
    this.combatState.bombardmentFired = true;

    // If there are hits, let the defender choose casualties before combat
    if (hits > 0) {
      this.combatState.pendingBombardmentCasualties = hits;
      this.combatState.selectedBombardmentCasualties = {};
      // Pre-select cheapest as default suggestion
      this.combatState.selectedBombardmentCasualties = this._selectCheapestCasualties(
        this.combatState.defenders, hits
      );
      this.combatState.phase = 'selectBombardmentCasualties';
    } else {
      // No hits - move to next phase
      this._proceedAfterBombardment();
    }

    this._render();
    flushDiceBuffer(this.gameState);
  }

  _applyBombardmentCasualties() {
    const { selectedBombardmentCasualties, totalDefenderLosses } = this.combatState;

    // A&A Anniversary Rule: Bombardment casualties fire back in the first combat round
    // Store the selected casualties but don't remove them yet - they will be removed
    // after the first round of combat along with regular combat casualties
    this.combatState.pendingBombardmentLosses = clampGarrisonSelection(
      this.combatState.defenders,
      { ...selectedBombardmentCasualties },
    );

    // Track total losses for battle summary (they will definitely die)
    for (const [type, count] of Object.entries(selectedBombardmentCasualties)) {
      totalDefenderLosses[type] = (totalDefenderLosses[type] || 0) + count;
    }

    this.combatState.bombardmentApplied = true;
    // Units are NOT removed here - they will fire back in combat and be removed after first round

    this._proceedAfterBombardment();
    this._render();
    flushDiceBuffer(this.gameState);
  }

  _proceedAfterBombardment() {
    // Move to next phase (AA fire, submarine first strike, or ready)
    if (this.combatState.hasAA) {
      this.combatState.phase = 'aaFire';
    } else if (this.combatState.hasSubmarineFirstStrike && !this.combatState.submarineFirstStrikeFired) {
      this.combatState.phase = 'submarineFirstStrike';
    } else {
      this.combatState.phase = 'ready';
    }
  }

  _rollD6(context = 'combat') {
    const ctx = (context && typeof context === 'object') ? { ...context } : { context };
    if (this.currentTerritory) {
      ctx.territory = ctx.territory || this.currentTerritory;
      ctx.battleRound = ctx.battleRound ?? (this.combatState?.combatRound || 1);
    }
    if (typeof this.gameState?._rollDie === 'function') {
      return this.gameState._rollDie(ctx);
    }
    return Math.floor(Math.random() * 6) + 1;
  }

  _aaHitPhrase() {
    const stored = Number(this.combatState?.aaResults?.need);
    const need = stored > 0
      ? stored
      : defendingAaNeed(this.gameState, this.combatState?.defenders);
    return `hits on ${need}`;
  }

  _rollAAFire() {
    if (this.combatState?.aaFired) return;
    const { attackers } = this.combatState;
    const attackForceBefore = summarizeCombatForce(attackers);

    // Count attacking aircraft
    const attackingAir = attackers.filter(u => {
      const def = this.unitDefs[u.type];
      return def && def.isAir;
    });

    const shots = aaPlaneShots(attackingAir, this.unitDefs);

    // One die per aircraft, bound to that aircraft. A hit kills that
    // aircraft. Classic AA hits on 1. Wasserfall hits on 2 or less.
    const rolls = [];
    let hits = 0;
    const aaSeat = (this.combatState.defenders || []).find((u) => u.type === 'aaGun')?.owner || null;
    const need = defendingAaNeed(this.gameState, this.combatState.defenders);
    for (const shot of shots) {
      const roll = this._rollD6({
        context: 'aa',
        side: 'defender',
        unit: 'aaGun',
        need,
        playerSeat: aaSeat,
      });
      const hit = roll <= need;
      rolls.push({ roll, hit, planeId: shot.id, type: shot.type });
      if (hit) hits += 1;
    }

    const beforeBombers = paradropBomberCount(attackers);
    const losses = applyAaRolls(shots, rolls, this.unitDefs);
    const cargo = removeParadropInfantry(attackers, beforeBombers - paradropBomberCount(attackers));
    if (cargo > 0) losses.infantry = (losses.infantry || 0) + cargo;

    this.combatState.aaResults = { rolls, hits, need, losses };
    this.combatState.aaFired = true;
    this.combatState.selectedAACasualties = losses;
    this.combatState.pendingAACasualties = 0;
    this.combatState.aaHitsAlreadyApplied = true;
    this.combatState.phase = AA_RESULT_PHASE;

    this.gameState?.recordCombatTelemetry?.({
      kind: 'aa',
      territory: this.currentTerritory,
      hits,
      rolls: rolls.map((r) => r.roll),
      attackForce: attackForceBefore,
      defenseForce: summarizeCombatForce(this.combatState.defenders),
      survivors: summarizeCombatForce(this.combatState.attackers),
      wiped: countLivingUnits(this.combatState.attackers) <= 0,
    });

    if (hits > 0) this._applyAACasualties({ proceed: false });
    else this._logAAFireResults();
    this.combatState.phase = AA_RESULT_PHASE;
    this._render();
    flushDiceBuffer(this.gameState);
  }

  _logAAFireResults() {
    if (!this.actionLog?.log) return;
    const { hits } = this.combatState.aaResults || {};
    const losses = this.combatState.selectedAACasualties || {};
    const lossStr = Object.entries(losses)
      .filter(([, n]) => n > 0)
      .map(([type, n]) => `${n} ${type}`)
      .join(', ');
    const territory = this.currentTerritory;
    const message = hits > 0
      ? `AA fire at ${territory}: ${hits} hit(s) — ${lossStr} lost`
      : `AA fire at ${territory}: 0 hits`;
    this.actionLog.log('aa-fire', { message, territory, hits, losses });
  }

  _applyAACasualties({ proceed = true } = {}) {
    const { attackers, selectedAACasualties, totalAttackerLosses } = this.combatState;
    if (selectedAACasualties && !this.combatState.aaCasualtiesApplied) {
      const beforeBombers = paradropBomberCount(attackers);
      if (!this.combatState.aaHitsAlreadyApplied) {
        for (const [type, count] of Object.entries(selectedAACasualties)) {
          let remaining = Number(count) || 0;
          for (const unit of attackers.filter((u) => u.type === type)) {
            if (remaining <= 0) break;
            const take = Math.min(Number(unit.quantity) || 0, remaining);
            unit.quantity = (Number(unit.quantity) || 0) - take;
            remaining -= take;
          }
        }
        const cargo = removeParadropInfantry(attackers, beforeBombers - paradropBomberCount(attackers));
        if (cargo > 0) selectedAACasualties.infantry = (selectedAACasualties.infantry || 0) + cargo;
      }
      for (const [type, count] of Object.entries(selectedAACasualties)) {
        totalAttackerLosses[type] = (totalAttackerLosses[type] || 0) + count;
      }
      this.combatState.attackers = attackers.filter(u => (Number(u.quantity) || 0) > 0);
      this.combatState.aaCasualtiesApplied = true;
      if (!this.combatState.casualtyOrder) this.combatState.casualtyOrder = [];
      const aaLosses = {};
      for (const [type, count] of Object.entries(selectedAACasualties || {})) {
        if ((Number(count) || 0) > 0) aaLosses[type] = Number(count);
      }
      if (Object.keys(aaLosses).length) {
        this.combatState.casualtyOrder.push({ kind: 'aa', losses: aaLosses });
      }
      if (countLivingUnits(this.combatState.attackers) <= 0) {
        const last = this.gameState?.combatTelemetry?.[this.gameState.combatTelemetry.length - 1];
        if (last?.kind === 'aa') last.wiped = true;
      }
      this._logAAFireResults();
      // Persist the board immediately so a reload cannot resurrect dead air
      // or reopen this fight as Roll Dice with 0 attackers.
      this._syncCombatStateToGame();
    }

    if (proceed) {
      this._proceedAfterAAFire();
      this._render();
    }
  }

  _confirmAAResults() {
    this._proceedAfterAAFire();
    if (this.combatState.phase === 'resolved') {
      this._persistResolvedCombat();
    }
    this._render();
  }

  _failCloseIfAttackerWiped({ persist = false } = {}) {
    if (!this.combatState) return false;
    if (countLivingUnits(this.combatState.attackers) > 0) return false;
    this.combatState.phase = 'resolved';
    this.combatState.winner = 'defender';
    if (persist) this._persistResolvedCombat();
    try {
      getGameEventLog()?.logSoftLockEscape({
        reason: 'attacker_wiped',
        territory: this.currentTerritory,
        payload: { persist: !!persist },
      });
    } catch { /* fail-closed */ }
    return true;
  }

  _persistResolvedCombat() {
    if (!this.combatState || this.combatState._finalized) return;
    this._finalizeCombat();
  }

  _proceedAfterAAFire() {
    if (this._failCloseIfAttackerWiped()) return;
    if (countLivingUnits(this.combatState.defenders, { excludeTypes: ['aaGun'] }) <= 0) {
      this.combatState.phase = 'resolved';
      this.combatState.winner = 'attacker';
      return;
    }
    if (this.combatState.hasSubmarineFirstStrike && !this.combatState.submarineFirstStrikeFired) {
      this.combatState.phase = 'submarineFirstStrike';
    } else {
      this.combatState.phase = 'ready';
    }
  }

  // A&A Submarine Rules: Submerge submarines (they exit combat but stay in zone)
  _submergeSub(side, count) {
    const { attackers, defenders, attackerSubmergedSubs, defenderSubmergedSubs, phase } = this.combatState;

    let subsToSubmerge = 0;

    if (side === 'attacker') {
      const attackerSubCount = attackers.filter(u => u.type === 'submarine').reduce((s, u) => s + u.quantity, 0);

      if (count === 'all') {
        subsToSubmerge = attackerSubCount;
        this.combatState.attackerSubmergedSubs = attackerSubCount;
      } else {
        subsToSubmerge = Math.min(count, attackerSubCount - attackerSubmergedSubs);
        this.combatState.attackerSubmergedSubs = Math.min(attackerSubmergedSubs + count, attackerSubCount);
      }
    } else if (side === 'defender') {
      const defenderSubCount = defenders.filter(u => u.type === 'submarine').reduce((s, u) => s + u.quantity, 0);

      if (count === 'all') {
        subsToSubmerge = defenderSubCount;
        this.combatState.defenderSubmergedSubs = defenderSubCount;
      } else {
        subsToSubmerge = Math.min(count, defenderSubCount - defenderSubmergedSubs);
        this.combatState.defenderSubmergedSubs = Math.min(defenderSubmergedSubs + count, defenderSubCount);
      }
    }

    // If in ready phase (regular combat), immediately remove submerged subs
    if (phase === 'ready' && subsToSubmerge > 0) {
      this._removeSubmergedSubs(side, subsToSubmerge);
      // Reset the counter since we've already removed them
      if (side === 'attacker') {
        this.combatState.attackerSubmergedSubs = 0;
      } else {
        this.combatState.defenderSubmergedSubs = 0;
      }
    }

    this._render();
  }

  // A&A Submarine Rules: Roll submarine first strike
  _rollSubmarineFirstStrike() {
    const { attackers, defenders, attackerSubsHaveFirstStrike, defenderSubsHaveFirstStrike,
            attackerSubmergedSubs, defenderSubmergedSubs,
            totalAttackerLosses, totalDefenderLosses } = this.combatState;

    const subFirstStrikeRolls = [];
    let attackerSubHits = 0;
    let defenderSubHits = 0;

    // Each qualifying side fires the sneak shot. Only non-submerged subs
    // fire. Both sides roll before casualties are removed.
    if (attackerSubsHaveFirstStrike) {
      const attackerSubs = attackers.filter(u => u.type === 'submarine');
      const totalAttackerSubs = attackerSubs.reduce((s, u) => s + u.quantity, 0);
      const activeSubs = totalAttackerSubs - (attackerSubmergedSubs || 0);

      for (let i = 0; i < activeSubs; i++) {
        const def = this.unitDefs['submarine'];
        const roll = this._rollD6({
          context: 'sub',
          side: 'attacker',
          unit: 'submarine',
          need: def.attack,
          playerSeat: this.gameState?.currentPlayer?.id || null,
        });
        const hit = roll <= def.attack;
        subFirstStrikeRolls.push({ roll, hit, unitType: 'submarine', side: 'attacker' });
        if (hit) attackerSubHits++;
      }
    }

    if (defenderSubsHaveFirstStrike) {
      const defenderSubUnits = defenders.filter(u => u.type === 'submarine');
      const totalDefenderSubs = defenderSubUnits.reduce((s, u) => s + u.quantity, 0);
      const activeSubs = totalDefenderSubs - (defenderSubmergedSubs || 0);
      const defenderSeat = this.combatState?.defenderSeatId || null;

      for (let i = 0; i < activeSubs; i++) {
        const def = this.unitDefs['submarine'];
        const roll = this._rollD6({
          context: 'sub',
          side: 'defender',
          unit: 'submarine',
          need: def.defense,
          playerSeat: defenderSeat,
        });
        const hit = roll <= def.defense;
        subFirstStrikeRolls.push({ roll, hit, unitType: 'submarine', side: 'defender' });
        if (hit) defenderSubHits++;
      }
    }

    // Submerged subs leave the fight and stay in the zone, whether or not
    // a sneak shot fired this round.
    if (attackerSubmergedSubs > 0) {
      this._removeSubmergedSubs('attacker', attackerSubmergedSubs);
    }
    if (defenderSubmergedSubs > 0) {
      this._removeSubmergedSubs('defender', defenderSubmergedSubs);
    }

    this.combatState.subFirstStrikeRolls = subFirstStrikeRolls;
    this.combatState.pendingSubFirstStrikeAttackerCasualties = defenderSubHits; // Attacker takes hits from defender subs
    this.combatState.pendingSubFirstStrikeDefenderCasualties = attackerSubHits; // Defender takes hits from attacker subs
    this.combatState.submarineFirstStrikeFired = true;
    this.combatState.preStrikeAttackForce = summarizeCombatForce(attackers);
    this.combatState.preStrikeDefenseForce = summarizeCombatForce(defenders);

    // If there are casualties to select, go to casualty selection
    if (attackerSubHits > 0 || defenderSubHits > 0) {
      // First strike casualties don't fire back - apply immediately with auto-selection
      this._applySubmarineFirstStrikeCasualties();
    } else {
      this.gameState?.recordCombatTelemetry?.({
        kind: 'combat',
        step: 'surprise',
        territory: this.currentTerritory,
        roundIndex: this.combatState.combatRound || 1,
        hits: { attack: attackerSubHits, defense: defenderSubHits },
        attackForce: this.combatState.preStrikeAttackForce,
        defenseForce: this.combatState.preStrikeDefenseForce,
        casualties: { attacker: {}, defender: {} },
      });
      this.combatState.phase = 'ready';
    }

    this._render();
    flushDiceBuffer(this.gameState);
  }

  // Apply submarine first strike casualties (they don't fire back)
  // Remove submerged submarines from combat (they stay in the sea zone)
  _removeSubmergedSubs(side, count) {
    const units = side === 'attacker' ? this.combatState.attackers : this.combatState.defenders;
    const subUnit = units.find(u => u.type === 'submarine');
    if (subUnit && count > 0) {
      // Store submerged subs to be restored to the zone after combat
      if (!this.combatState.submergedSubsToRestore) {
        this.combatState.submergedSubsToRestore = { attacker: [], defender: [] };
      }
      const bag = this.combatState.submergedSubsToRestore;
      const owner = subUnit.owner || null;
      if (typeof bag[side] === 'number') {
        const kept = bag[side];
        bag[side] = [];
        for (let i = 0; i < kept; i++) bag[side].push({ owner });
      }
      if (!Array.isArray(bag[side])) bag[side] = [];
      const take = Math.min(count, subUnit.quantity || 0);
      const wholeStack = take >= (subUnit.quantity || 0);
      for (let i = 0; i < take; i++) {
        const entry = { owner };
        if (wholeStack && subUnit.id && i === 0) entry.id = subUnit.id;
        bag[side].push(entry);
      }

      // Remove from combat (reduce quantity)
      subUnit.quantity = Math.max(0, subUnit.quantity - take);
      if (subUnit.quantity === 0) {
        if (side === 'attacker') {
          this.combatState.attackers = this.combatState.attackers.filter(u => u.type !== 'submarine');
        } else {
          this.combatState.defenders = this.combatState.defenders.filter(u => u.type !== 'submarine');
        }
      }
    }
  }

  _applySubmarineFirstStrikeCasualties() {
    const { attackers, defenders, pendingSubFirstStrikeAttackerCasualties,
            pendingSubFirstStrikeDefenderCasualties, totalAttackerLosses, totalDefenderLosses } = this.combatState;

    const strikeAttackerPicks = {};
    const strikeDefenderPicks = {};

    // Apply attacker casualties from defender submarines (non-sub, non-air units only)
    if (pendingSubFirstStrikeAttackerCasualties > 0) {
      const nonSubAttackers = attackers.filter(u => u.type !== 'submarine' && !this.unitDefs[u.type]?.isAir);
      const selected = this._selectCheapestCasualties(nonSubAttackers, pendingSubFirstStrikeAttackerCasualties);
      Object.assign(strikeAttackerPicks, selected);
      const result = applyCasualtySelection(attackers, selected);
      for (const hit of result.applied) {
        totalAttackerLosses[hit.type] = (totalAttackerLosses[hit.type] || 0) + hit.taken;
      }
      for (const unit of result.sunk) this._recordHullCargo(unit, totalAttackerLosses, this._extraLossMap());
    }

    // Apply defender casualties from attacker submarines (non-sub, non-air units only)
    if (pendingSubFirstStrikeDefenderCasualties > 0) {
      const nonSubDefenders = defenders.filter(u => u.type !== 'submarine' && !this.unitDefs[u.type]?.isAir);
      const selected = this._selectCheapestCasualties(nonSubDefenders, pendingSubFirstStrikeDefenderCasualties);
      Object.assign(strikeDefenderPicks, selected);
      const result = applyCasualtySelection(defenders, selected);
      for (const hit of result.applied) {
        this._addTypedLoss(totalDefenderLosses, hit.unit?.owner, hit.type, hit.taken);
      }
      for (const unit of result.sunk) this._recordHullCargo(unit, totalDefenderLosses, this._extraLossMap());
    }

    this.gameState?.recordCombatTelemetry?.({
      kind: 'combat',
      step: 'surprise',
      territory: this.currentTerritory,
      roundIndex: this.combatState.combatRound || 1,
      hits: {
        attack: pendingSubFirstStrikeDefenderCasualties || 0,
        defense: pendingSubFirstStrikeAttackerCasualties || 0,
      },
      attackForce: this.combatState.preStrikeAttackForce || summarizeCombatForce(attackers),
      defenseForce: this.combatState.preStrikeDefenseForce || summarizeCombatForce(defenders),
      casualties: { attacker: strikeAttackerPicks, defender: strikeDefenderPicks },
    });

    // Remove dead units
    this.combatState.attackers = attackers.filter(u => u.quantity > 0);
    this.combatState.defenders = defenders.filter(u => u.quantity > 0);

    // Check if combat should continue
    if (this._getTotalUnits(this.combatState.attackers) === 0) {
      this.combatState.phase = 'resolved';
      this.combatState.winner = 'defender';
    } else if (this._getTotalUnits(this.combatState.defenders.filter(u => u.type !== 'aaGun')) === 0) {
      this.combatState.phase = 'resolved';
      this.combatState.winner = 'attacker';
    } else {
      this.combatState.phase = 'ready';
    }

    this._render();
  }

  _selectCheapestAircraftCasualties(units, count) {
    const airUnits = units.filter(u => {
      const def = this.unitDefs[u.type];
      return def && def.isAir && u.quantity > 0;
    }).sort((a, b) => {
      const costA = this.unitDefs[a.type]?.cost || 999;
      const costB = this.unitDefs[b.type]?.cost || 999;
      return costA - costB;
    });

    const selected = {};
    let remaining = count;

    for (const unit of airUnits) {
      if (remaining <= 0) break;
      const take = Math.min(unit.quantity, remaining);
      selected[unit.type] = (selected[unit.type] || 0) + take;
      remaining -= take;
    }

    return selected;
  }

  _calculateProbability() {
    return phoneCombatAttackerWinPercent({
      attackers: this.combatState?.attackers,
      defenders: this.combatState?.defenders,
      unitDefs: this.unitDefs,
      tacticalBombers: tacticalBombersEnabled(this.gameState?.gameOptions),
    });
  }

  _getTotalUnits(units) {
    return countLivingUnits(units);
  }

  _currentTerritoryIsWater() {
    return !!this.gameState?.territoryByName?.[this.currentTerritory]?.isWater;
  }

  _rollDice() {
    if (this.combatState?.phase === 'resolved' || this.combatState?.winner === 'submerged') {
      return { attackHits: 0, defenseHits: 0 };
    }
    if (this._openAirSubStalemate()) return { attackHits: 0, defenseHits: 0 };
    const { attackers, defenders } = this.combatState;
    this.combatState.attackerPicksTouched = false;
    this.combatState.defenderPicksTouched = false;
    this.combatState.preRollAttackForce = summarizeCombatForce(attackers);
    this.combatState.preRollDefenseForce = summarizeCombatForce(defenders);
    const attackerId = this.gameState.currentPlayer?.id;
    const defenderId = defenders[0]?.owner;

    // A surprise strike already fired is that sub's only roll this round.
    // Later rounds (combatRound > 1) roll those subs in this step.
    const openingStrike = !!this.combatState.submarineFirstStrikeFired
      && (this.combatState.combatRound || 1) === 1;
    const attackPool = unitsSubsMayRoll(unitsForGeneralCombat(
      attackers,
      openingStrike && !!this.combatState.attackerSubsHaveFirstStrike,
    ), defenders, this.unitDefs);
    const defensePool = unitsSubsMayRoll(unitsForGeneralCombat(
      defenders,
      openingStrike && !!this.combatState.defenderSubsHaveFirstStrike,
    ), attackers, this.unitDefs);

    const attackRolled = rollCombatSide({
      units: attackPool,
      supportUnits: attackers,
      type: 'attack',
      unitDefs: this.unitDefs,
      gameState: this.gameState,
      rollDie: (meta) => this._rollD6({ ...meta, playerSeat: attackerId }),
      applyInfantry: true,
      contextLabel: 'combat',
      side: 'attacker',
      seatOwner: attackerId,
      gameOptions: this.gameState?.gameOptions,
    });
    const defenseRolled = rollCombatSide({
      units: defensePool,
      type: 'defense',
      unitDefs: this.unitDefs,
      gameState: this.gameState,
      rollDie: (meta) => this._rollD6({ ...meta, playerSeat: defenderId }),
      applyInfantry: false,
      contextLabel: 'combat',
      side: 'defender',
      seatOwner: defenderId,
      gameOptions: this.gameState?.gameOptions,
    });
    const attackRolls = attackRolled.rolls;
    const defenseRolls = defenseRolled.rolls;
    const attackHits = attackRolled.hits;
    const defenseHits = defenseRolled.hits;

    // Track submarine hits separately (subs can only hit sea units, not air)
    const attackerSubHits = attackRolls.filter(r => r.unitType === 'submarine' && r.hit).length;
    const defenderSubHits = defenseRolls.filter(r => r.unitType === 'submarine' && r.hit).length;
    const attackerAirHits = countAirHits(attackRolls, this.unitDefs);
    const defenderAirHits = countAirHits(defenseRolls, this.unitDefs);

    // Store sub hits for casualty selection (defender takes attacker sub hits, etc.)
    this.combatState.attackerSubHits = attackerSubHits;
    this.combatState.defenderSubHits = defenderSubHits;
    this.combatState.attackerAirHits = attackerAirHits;
    this.combatState.defenderAirHits = defenderAirHits;
    this.combatState.attackerHasDestroyer = sideHasDestroyer(attackers);
    this.combatState.defenderHasDestroyer = sideHasDestroyer(defenders);

    this.lastRolls = {
      attackRolls, defenseRolls, attackHits, defenseHits,
      attackerSubHits, defenderSubHits, attackerAirHits, defenderAirHits,
    };
    this.gameState?.recordCombatTelemetry?.({
      kind: 'combat',
      step: 'round',
      territory: this.currentTerritory,
      roundIndex: this.combatState.combatRound || 1,
      hits: { attack: attackHits, defense: defenseHits },
      attackRolls: attackRolls.map((r) => r.roll),
      defenseRolls: defenseRolls.map((r) => r.roll),
      attackForce: this.combatState.preRollAttackForce || summarizeCombatForce(attackers),
      defenseForce: this.combatState.preRollDefenseForce || summarizeCombatForce(defenders),
      survivors: summarizeCombatForce(attackers),
    });
    flushDiceBuffer(this.gameState);
    return { attackHits, defenseHits };
  }

  async _animateDiceRoll() {
    if (this._failCloseIfAttackerWiped({ persist: true })) {
      this._render();
      return { attackHits: 0, defenseHits: 0 };
    }
    // Roll and save before the faces are shown. A reload then restores
    // the same dice instead of throwing a new round.
    const result = this._rollDice();
    this.combatState.pendingDefenderCasualties = result.attackHits;
    this.combatState.pendingAttackerCasualties = result.defenseHits;
    this.combatState.phase = 'selectCasualties';
    this._autoSelectCasualties();
    this._persistCombatSession();

    this.combatState.phase = 'rolling';
    this._render();

    // Animate dice for 0.5 seconds (faster animation)
    const duration = 500;
    const startTime = Date.now();

    return new Promise(resolve => {
      const animate = () => {
        const elapsed = Date.now() - startTime;
        if (elapsed < duration) {
          // Update with random dice values - 3D rolling effect
          this._renderDiceAnimation();
          requestAnimationFrame(animate);
        } else {
          this.combatState.phase = 'selectCasualties';
          this._persistCombatSession();
          this._render();
          resolve(result);
        }
      };
      animate();
    });
  }

  _renderDiceAnimation() {
    // Update dice display with random values - 3D rolling effect
    const diceContainer = this.el.querySelector('.dice-animation');
    if (!diceContainer) return;

    const { attackers, defenders } = this.combatState;
    const attackCount = this._getTotalUnits(attackers);
    const defenseCount = this._getTotalUnits(defenders);

    let html = '<div class="dice-row attacking">';
    html += '<span class="dice-row-label">Attack:</span>';
    for (let i = 0; i < Math.min(attackCount, 10); i++) {
      const roll = Math.floor(Math.random() * 6) + 1;
      const delay = i * 30;
      html += `<div class="die die-3d rolling" style="animation-delay: ${delay}ms">${roll}</div>`;
    }
    if (attackCount > 10) html += `<span class="dice-more">+${attackCount - 10}</span>`;
    html += '</div>';

    html += '<div class="dice-row defending">';
    html += '<span class="dice-row-label">Defense:</span>';
    for (let i = 0; i < Math.min(defenseCount, 10); i++) {
      const roll = Math.floor(Math.random() * 6) + 1;
      const delay = i * 30;
      html += `<div class="die die-3d rolling" style="animation-delay: ${delay}ms">${roll}</div>`;
    }
    if (defenseCount > 10) html += `<span class="dice-more">+${defenseCount - 10}</span>`;
    html += '</div>';

    diceContainer.innerHTML = html;
  }

  // Hits on `side` were fired by the other side. Air hits from that fire
  // can land on subs only while the firing side has a living destroyer.
  _airVsSubProfile(casualtySide) {
    const state = this.combatState || {};
    if (casualtySide === 'attacker') {
      return {
        airHits: state.defenderAirHits || 0,
        subHits: state.defenderSubHits || 0,
        canAirHitSubs: !!state.defenderHasDestroyer,
      };
    }
    return {
      airHits: state.attackerAirHits || 0,
      subHits: state.attackerSubHits || 0,
      canAirHitSubs: !!state.attackerHasDestroyer,
    };
  }

  _pendingCasualties(casualtySide) {
    const state = this.combatState || {};
    return casualtySide === 'attacker'
      ? (state.pendingAttackerCasualties || 0)
      : (state.pendingDefenderCasualties || 0);
  }

  _unitsTakingCasualties(casualtySide) {
    const state = this.combatState || {};
    return casualtySide === 'attacker' ? (state.attackers || []) : (state.defenders || []);
  }

  _assignableCasualtyHits(units, pendingHits, profile) {
    const pending = Math.max(0, pendingHits || 0);
    if (pending <= 0) return 0;
    const max = this._getMaxAbsorbableCasualties(units);
    if (max <= 0) return 0;
    // Count the hits a legal assignment can actually place. Sub hits take
    // sea hulls first, then air hits that cannot touch a sub spend only
    // non-sub HP. Adding those pools separately counted the same destroyer twice.
    const picked = this._selectCasualtiesWithSubHits(
      units,
      pending,
      profile?.subHits || 0,
      {
        canAirHitSubs: profile?.canAirHitSubs,
        airHits: profile?.airHits,
        preferBattleshipDamage: false,
      },
    );
    return Math.min(pending, max, this._getTotalSelectedCasualties(picked));
  }

  _effectiveCasualtyCount(casualtySide) {
    return this._assignableCasualtyHits(
      this._unitsTakingCasualties(casualtySide),
      this._pendingCasualties(casualtySide),
      this._airVsSubProfile(casualtySide),
    );
  }

  _maxLegalSubSelections(casualtySide) {
    const profile = this._airVsSubProfile(casualtySide);
    const pending = this._pendingCasualties(casualtySide);
    if (profile.canAirHitSubs) return pending;
    return Math.max(0, pending - (profile.airHits || 0));
  }

  _airHitsWasted(casualtySide) {
    const profile = this._airVsSubProfile(casualtySide);
    const pending = this._pendingCasualties(casualtySide);
    if (profile.canAirHitSubs || !(profile.airHits > 0) || pending <= 0) return false;
    const units = this._unitsTakingCasualties(casualtySide);
    const hasSub = (units || []).some((unit) => unit?.type === 'submarine' && (Number(unit.quantity) || 0) > 0);
    if (!hasSub) return false;
    const nonSubMax = this._getMaxAbsorbableCasualties(
      units.filter((u) => u.type !== 'submarine'),
    );
    return profile.airHits > nonSubMax;
  }

  _autoSelectCasualties() {
    // Auto-select cheapest units as casualties
    // A&A Rule: Submarine hits can only be assigned to sea units, not air units.
    // Aircraft hits can only be assigned to subs when that side has a destroyer.
    // A side the player already edited is left alone. A new roll clears the flag.
    const { attackers, defenders, pendingAttackerCasualties, pendingDefenderCasualties,
            attackerSubHits, defenderSubHits } = this.combatState;
    const onAttackers = this._airVsSubProfile('attacker');
    const onDefenders = this._airVsSubProfile('defender');

    if (!this.combatState.attackerPicksTouched) {
      // Attacker casualties: defenderSubHits must go to non-air units
      this.combatState.selectedAttackerCasualties = this._selectCasualtiesWithSubHits(
        attackers, pendingAttackerCasualties, defenderSubHits || 0,
        { ...this._casualtyDefaultOptions(attackers), ...onAttackers },
      );
    }

    if (!this.combatState.defenderPicksTouched) {
      // Defender casualties: attackerSubHits must go to non-air units
      this.combatState.selectedDefenderCasualties = this._selectCasualtiesWithSubHits(
        defenders, pendingDefenderCasualties, attackerSubHits || 0,
        { ...this._casualtyDefaultOptions(defenders), ...onDefenders },
      );
    }
  }

  // Human sides damage an undamaged battleship before spending a cheaper hull.
  // A missing owner is treated as human. AI sides keep cheapest-first.
  _casualtyDefaultOptions(units) {
    const owner = (units || []).find((unit) => unit?.owner != null)?.owner;
    const player = owner != null ? this.gameState?.getPlayer?.(owner) : null;
    return { preferBattleshipDamage: !player?.isAI };
  }

  _mergeCasualtyPicks(base, extra) {
    const merged = { ...(base || {}) };
    for (const [type, count] of Object.entries(extra || {})) {
      if (!count) continue;
      merged[type] = (merged[type] || 0) + count;
    }
    return merged;
  }

  // Copies quantities so a later pass cannot spend a hull twice.
  // The copy is spent with the same stack walk as Confirm, so the
  // "left with" line matches the next round and the saved board.
  _unitsAfterCasualtyPick(units, picked) {
    const copy = (units || []).map((u) => ({
      ...u,
      aircraft: Array.isArray(u.aircraft) ? u.aircraft.map((craft) => ({ ...craft })) : u.aircraft,
      cargo: Array.isArray(u.cargo) ? u.cargo.map((item) => ({ ...item })) : u.cargo,
    }));
    applyCasualtySelection(copy, picked);
    return copy.filter((u) => (Number(u.quantity) || 0) > 0);
  }

  _leftWithLine(units, selected) {
    const left = livingForcePicture(this._unitsAfterCasualtyPick(units, selected));
    if (!left.length) return 'Left: none';
    const text = left.map((row) => {
      const name = formatUnitName(row.type);
      const dmg = row.damagedCount ? ` (${row.damagedCount} damaged)` : '';
      return `${row.quantity}x ${name}${dmg}`;
    }).join(', ');
    return `Left: ${text}`;
  }

  // Select casualties accounting for submarine hits (which can't hit air)
  // and aircraft hits (which can't hit subs unless that side has a destroyer).
  // Excess air hits that have no legal non-sub target are not reassigned.
  _selectCasualtiesWithSubHits(units, totalHits, subHits, options = {}) {
    const subBudget = Math.min(Math.max(0, subHits || 0), Math.max(0, totalHits || 0));
    const blockAir = options.canAirHitSubs === false;
    const airBudget = blockAir
      ? Math.min(Math.max(0, options.airHits || 0), Math.max(0, totalHits - subBudget))
      : 0;
    if ((subBudget === 0 && airBudget === 0) || totalHits === 0) {
      return this._selectCheapestCasualties(units, totalHits, options);
    }

    const seaUnitsOf = (list) => list.filter((u) => {
      const def = this.unitDefs[u.type];
      return def && def.isSea && !def.isAir && u.quantity > 0;
    });

    let pool = units.map((u) => ({ ...u }));
    let picked = {};
    if (subBudget > 0) {
      const subCasualties = this._selectCheapestCasualties(seaUnitsOf(pool), subBudget, options);
      picked = this._mergeCasualtyPicks(picked, subCasualties);
      pool = this._unitsAfterCasualtyPick(pool, subCasualties);
    }
    if (airBudget > 0) {
      const nonSubs = pool.filter((u) => u.type !== 'submarine' && u.quantity > 0);
      const airCasualties = this._selectCheapestCasualties(nonSubs, airBudget, options);
      picked = this._mergeCasualtyPicks(picked, airCasualties);
      pool = this._unitsAfterCasualtyPick(pool, airCasualties);
    }
    const flexBudget = totalHits - subBudget - airBudget;
    if (flexBudget > 0) {
      const flexCasualties = this._selectCheapestCasualties(pool, flexBudget, options);
      picked = this._mergeCasualtyPicks(picked, flexCasualties);
    }
    return picked;
  }

  _selectCheapestCasualties(units, count, options = {}) {
    // A&A Anniversary Rule: Transports are defenseless and cannot be taken as casualties
    // They are automatically destroyed when all other combat units are eliminated
    // Factories are captured, not destroyed - exclude from casualties
    // Default casualty priority: cheapest units first, then battleship damage (which is free)
    // A human side with an undamaged battleship takes that free damage hit first.
    const selected = {};
    let remaining = count;

    // One owner keeps the plain type key. Two factions of the same type
    // each get type@owner so a hit cannot spend the other faction's hull.
    const ownersByType = new Map();
    for (const unit of units) {
      if (!unit?.type || !(unit.quantity > 0)) continue;
      if (!ownersByType.has(unit.type)) ownersByType.set(unit.type, new Set());
      ownersByType.get(unit.type).add(unit.owner);
    }
    const pickKey = (unit) => {
      const owners = ownersByType.get(unit.type);
      if (owners && owners.size > 1 && unit.owner) return `${unit.type}@${unit.owner}`;
      return unit.type;
    };
    const bbSplit = (ownersByType.get('battleship')?.size || 0) > 1;

    // Get battleships for later
    const battleships = units.filter(u => u.type === 'battleship' && u.quantity > 0);
    const hasUndamagedBattleship = battleships.some((battleship) => {
      const def = this.unitDefs[battleship.type];
      if (!(def?.hp > 1)) return false;
      return battleship.quantity - (battleship.damagedCount || 0) > 0;
    });
    const damageFirst = !!options.preferBattleshipDamage && hasUndamagedBattleship;

    const takeCheapest = () => {
      const sorted = [...units]
        .filter(u => u.quantity > 0 && u.type !== 'transport' && u.type !== 'factory' && u.type !== 'battleship' && u.type !== 'aaGun' && u.type !== GARRISON)
        .sort((a, b) => {
          const costA = this.unitDefs[a.type]?.cost || 999;
          const costB = this.unitDefs[b.type]?.cost || 999;
          return costA - costB;
        });

      for (const unit of sorted) {
        if (remaining <= 0) break;
        const take = Math.min(unit.quantity, remaining);
        const key = pickKey(unit);
        selected[key] = (selected[key] || 0) + take;
        remaining -= take;
      }
    };

    // Damage undamaged battleships (2-hit system - this absorbs a hit for free)
    const damageUndamaged = () => {
      for (const battleship of battleships) {
        if (remaining <= 0) break;
        const def = this.unitDefs[battleship.type];
        if (def?.hp > 1) {
          const undamaged = battleship.quantity - (battleship.damagedCount || 0);
          if (undamaged > 0) {
            const toDamage = Math.min(undamaged, remaining);
            selected.battleship_damage = (selected.battleship_damage || 0) + toDamage;
            remaining -= toDamage;
          }
        }
      }
    };

    // Destroy battleships that were already damaged before this default.
    const destroyPredamaged = () => {
      for (const battleship of battleships) {
        if (remaining <= 0) break;
        const damagedCount = battleship.damagedCount || 0;
        if (damagedCount > 0) {
          const toDestroy = Math.min(damagedCount, remaining);
          selected.battleship = (selected.battleship || 0) + toDestroy;
          remaining -= toDestroy;
        }
      }
    };

    // A ship damaged in this same default can still take its second hit.
    // Do not subtract battleship_damage from the undamaged count — that
    // zeroed the ship and left Confirm short (Red Sea, 3 of 4).
    const destroyJustDamaged = () => {
      if (remaining <= 0) return;
      const preDamaged = battleships.reduce((sum, ship) => sum + (ship.damagedCount || 0), 0);
      const damagedThisPass = selected.battleship_damage || 0;
      const freshDestroys = Math.max(0, (selected.battleship || 0) - preDamaged);
      const room = Math.max(0, damagedThisPass - freshDestroys);
      const toDestroy = Math.min(room, remaining);
      if (toDestroy > 0) {
        selected.battleship = (selected.battleship || 0) + toDestroy;
        remaining -= toDestroy;
      }
    };

    const damageUndamagedSplit = () => {
      for (const battleship of battleships) {
        if (remaining <= 0) break;
        const def = this.unitDefs[battleship.type];
        if (!(def?.hp > 1)) continue;
        const undamaged = battleship.quantity - (battleship.damagedCount || 0);
        if (undamaged <= 0) continue;
        const toDamage = Math.min(undamaged, remaining);
        const key = `battleship_damage@${battleship.owner}`;
        selected[key] = (selected[key] || 0) + toDamage;
        remaining -= toDamage;
      }
    };
    const destroyPredamagedSplit = () => {
      for (const battleship of battleships) {
        if (remaining <= 0) break;
        const damagedCount = battleship.damagedCount || 0;
        if (damagedCount <= 0) continue;
        const toDestroy = Math.min(damagedCount, remaining);
        const key = `battleship@${battleship.owner}`;
        selected[key] = (selected[key] || 0) + toDestroy;
        remaining -= toDestroy;
      }
    };
    const destroyJustDamagedSplit = () => {
      if (remaining <= 0) return;
      const owners = ownersByType.get('battleship') || new Set();
      for (const owner of owners) {
        if (remaining <= 0) break;
        const ships = battleships.filter((ship) => ship.owner === owner);
        const preDamaged = ships.reduce((sum, ship) => sum + (ship.damagedCount || 0), 0);
        const damagedThisPass = selected[`battleship_damage@${owner}`] || 0;
        const freshDestroys = Math.max(0, (selected[`battleship@${owner}`] || 0) - preDamaged);
        const room = Math.max(0, damagedThisPass - freshDestroys);
        const toDestroy = Math.min(room, remaining);
        if (toDestroy <= 0) continue;
        const key = `battleship@${owner}`;
        selected[key] = (selected[key] || 0) + toDestroy;
        remaining -= toDestroy;
      }
    };

    const damage = bbSplit ? damageUndamagedSplit : damageUndamaged;
    const pre = bbSplit ? destroyPredamagedSplit : destroyPredamaged;
    const just = bbSplit ? destroyJustDamagedSplit : destroyJustDamaged;
    if (damageFirst) damage();
    takeCheapest();
    if (!damageFirst) damage();
    pre();
    just();

    // A transport is a valid target once no hittable escort can take the hit.
    if (remaining > 0 && !this._sideShieldsTransports(units)) {
      const transports = units.filter((unit) => unit.type === 'transport' && unit.quantity > 0);
      for (const unit of transports) {
        if (remaining <= 0) break;
        const take = Math.min(unit.quantity, remaining);
        const key = pickKey(unit);
        selected[key] = (selected[key] || 0) + take;
        remaining -= take;
      }
    }

    // Garrison is lost only after every other unit has been taken.
    if (remaining > 0) {
      const garrisons = units.filter((unit) => unit.type === GARRISON && unit.quantity > 0);
      for (const unit of garrisons) {
        if (remaining <= 0) break;
        const take = Math.min(unit.quantity, remaining);
        const key = pickKey(unit);
        selected[key] = (selected[key] || 0) + take;
        remaining -= take;
      }
    }

    return selected;
  }

  _getTotalSelectedCasualties(selected) {
    return Object.values(selected).reduce((sum, n) => sum + n, 0);
  }

  _confirmAirLandings() {
    const { airUnitsToLand, selectedLandings, attackers } = this.combatState;

    const crashes = {}; // { unitType: quantity }

    // Check if current territory was friendly at turn start (valid to stay)
    const friendlyAtStart = this.gameState.friendlyTerritoriesAtTurnStart || new Set();
    const canStayInCurrent = friendlyAtStart.has(this.currentTerritory);

    // Merge overlay selections with any destinations already recorded on
    // gameState so a key mismatch (id vs type_index) cannot drop a pick.
    const pendingGroup = this.gameState.getPendingAirLandings?.()
      ?.find((entry) => entry.originTerritory === this.currentTerritory);
    const mergedLandings = { ...(selectedLandings || {}) };
    if (pendingGroup) {
      for (const unit of pendingGroup.units || []) {
        if (unit.id && unit.destination && !mergedLandings[unit.id]) {
          mergedLandings[unit.id] = unit.destination;
        }
      }
    }

    const applied = this.gameState.applyAirLandings(this.currentTerritory, {
      landings: mergedLandings,
      airUnitsToLand,
      unitDefs: this.unitDefs,
      notify: false,
    });
    const landedByType = {};
    for (const item of applied.applied || []) {
      if (item.stayed) continue;
      landedByType[item.type] = (landedByType[item.type] || 0) + (item.quantity || 1);
    }

    // Process each air unit landing (now individually tracked by ID)
    airUnitsToLand.forEach((airUnit, index) => {
      const destination = mergedLandings[airUnit.id]
        || mergedLandings[`${airUnit.type}_${index}`]
        || mergedLandings[airUnit.type]
        || airUnit.destination;
      const option = (airUnit.landingOptions || []).find((opt) => opt.territory === destination);
      const loadedHere = (applied.applied || []).some((item) => (
        !item.stayed
        && item.destination === this.currentTerritory
        && item.type === airUnit.type
      ));
      const carrierInBattle = destination === this.currentTerritory && (option?.isCarrier || loadedHere);

      if (airUnit.landingOptions.length === 0) {
        if (this.combatState.isRetreating) {
          // Already parked for the end-of-NCM check. Do not delete it.
        } else {
          crashes[airUnit.type] = (crashes[airUnit.type] || 0) + airUnit.quantity;
          console.log(`${airUnit.type} crashed - no valid landing location`);
        }
      } else if (destination && destination !== this.currentTerritory) {
        // Board apply already moved these. Still drop them from attackers
        // so _finalizeCombat cannot write them back onto the battle hex.
      } else if (carrierInBattle) {
        // Same sea zone is a carrier landing, not a crash (9.21.26.08).
      } else if (destination === this.currentTerritory && canStayInCurrent) {
        // Explicitly selected current territory and it's valid - unit stays
      } else if (!destination && canStayInCurrent) {
        // No selection made but current territory is valid - unit stays
      } else {
        crashes[airUnit.type] = (crashes[airUnit.type] || 0) + airUnit.quantity;
        console.log(`${airUnit.type} crashed - no landing selected and cannot stay in captured territory`);
      }
    });

    // Apply crashes - reduce attacker quantities
    for (const [unitType, crashCount] of Object.entries(crashes)) {
      const attackerUnit = attackers.find(u => u.type === unitType);
      if (attackerUnit) {
        attackerUnit.quantity = Math.max(0, attackerUnit.quantity - crashCount);
      }
    }

    // Remove landed aircraft from attackers so finalize cannot restore them
    for (const [unitType, quantity] of Object.entries(landedByType)) {
      if (quantity <= 0) continue;
      const attackerUnit = attackers.find(u => u.type === unitType);
      if (attackerUnit) {
        attackerUnit.quantity = Math.max(0, attackerUnit.quantity - quantity);
      }
    }

    // Clean up attackers list
    this.combatState.attackers = attackers.filter(u => u.quantity > 0);

    // Clear air unit origins for this territory
    this.gameState.clearAirUnitOrigins(this.currentTerritory);

    // Check if this was a retreat - if so, skip to next combat
    if (this.combatState.isRetreating) {
      // Remove from combat queue and proceed to next combat
      this.gameState.combatQueue = this.gameState.combatQueue.filter(t => t !== this.currentTerritory);
      this.gameState._notify();
      this._nextCombat();
    } else {
      // Finalize combat (apply territory capture, etc.) then move to next
      this._finalizeCombat();
      this.gameState.combatQueue = this.gameState.combatQueue.filter(t => t !== this.currentTerritory);
      this.gameState._notify();
      this._nextCombat();
    }
  }

  _retreatDestinations() {
    if (!this.gameState?.getRetreatDestinations || !this.currentTerritory) return [];
    return this.gameState.getRetreatDestinations(this.currentTerritory) || [];
  }

  _retreatButtonHtml() {
    if (this._retreatDestinations().length > 0) {
      return `<button class="combat-btn retreat" data-action="retreat">Retreat</button>`;
    }
    return `<button class="combat-btn retreat" disabled title="No retreat from this battle">Retreat</button>`;
  }

  _retreatChoiceNote() {
    const water = !!this.gameState?.territoryByName?.[this.currentTerritory]?.isWater;
    const playerId = this.gameState?.currentPlayer?.id;
    if (!water && paradropRetreatApplies(this.gameState, this.currentTerritory, playerId)) {
      return 'Paratroopers can retreat to any adjacent friendly territory. Aircraft stay here and land during Noncombat Move.';
    }
    const who = water
      ? 'Ships go together to one adjacent sea zone an attacker came from.'
      : 'All land units go to one adjacent friendly territory an attacker came from.';
    return `${who} Aircraft stay here and land during Noncombat Move.`;
  }

  _checkAirLanding() {
    // No map opens a landing sheet when the battle or the retreat ends.
    // The aircraft stay on the hex and fly during non-combat.
    if (airLandsDuringNonCombat(this.gameState)) {
      this.combatState.phase = 'resolved';
      return;
    }
    const player = this.gameState.currentPlayer;
    const { attackers } = this.combatState;

    // Find ALL surviving air units - they MUST select a landing location
    // Air units can ONLY land in territories that were friendly at the START of the turn
    const airUnitsToLand = [];
    const territory = this.currentTerritory;

    let unitIdCounter = 0;
    for (const unit of attackers) {
      const def = this.unitDefs[unit.type];
      if (!def?.isAir || unit.quantity <= 0) continue;

      // Get valid landing options (only territories friendly at turn start)
      const landingOptions = this.gameState.getAirLandingOptions(territory, unit.type, this.unitDefs);

      // Expand each unit into individual entries for separate landing selection
      // This allows 2x fighters to be sent to different territories
      for (let i = 0; i < unit.quantity; i++) {
        airUnitsToLand.push({
          id: `${unit.type}_${unitIdCounter++}`,
          type: unit.type,
          quantity: 1, // Each entry is now a single unit
          landingOptions: landingOptions,
        });
      }
    }

    if (airUnitsToLand.length > 0) {
      this.combatState.airUnitsToLand = airUnitsToLand;
      this.combatState.selectedLandings = {};
      this.combatState.phase = 'airLanding';

      // The player panel owns the landing prompt. Do not also paint one here.
      if (this.onAirLandingRequired) {
        if (this._airLandingDelegatedTerritory === territory) return;
        this._airLandingDelegatedTerritory = territory;
        this.el.classList.add('hidden');
        this._syncCombatChromeFlag();

        this.onAirLandingRequired({
          airUnitsToLand,
          combatTerritory: this.currentTerritory,
          isRetreating: this.combatState.isRetreating || false,
        });
        return;
      }
    } else {
      this.combatState.phase = 'resolved';
    }
  }

  // Called from external AirLandingUI / player panel when landing selection is complete
  handleAirLandingComplete(result) {
    this._airLandingDelegatedTerritory = null;
    const origin = result?.combatTerritory || this.currentTerritory;
    if (!this.combatState) {
      // Overlay was dismissed (resync / hide) — still land from board state.
      if (origin && this.gameState?.applyAirLandings) {
        this.gameState.applyAirLandings(origin, {
          landings: result?.landings || {},
          airUnitsToLand: result?.airUnitsToLand || [],
          unitDefs: this.unitDefs,
        });
      }
      return;
    }

    // Apply landings from the external UI
    this.combatState.selectedLandings = result.landings || {};
    if (origin && origin !== this.currentTerritory) {
      this.currentTerritory = origin;
    }
    this._confirmAirLandings();
  }

  _applyAirLandings_unused(landings, crashes, originTerritory) {
    // This method is no longer used - keeping for reference
    const player = this.gameState.currentPlayer;
    const units = this.gameState.getUnitsAt(originTerritory) || [];

    // Process landings
    for (const [unitKey, destTerritory] of Object.entries(landings)) {
      // unitKey format: "fighter_0", "bomber_1", etc.
      const unitType = unitKey.split('_')[0];

      // Find and remove unit from origin
      const unitIdx = units.findIndex(u => u.type === unitType && u.owner === player.id && (u.quantity || 1) > 0);
      if (unitIdx >= 0) {
        const unit = units[unitIdx];
        if ((unit.quantity || 1) <= 1) {
          units.splice(unitIdx, 1);
        } else {
          unit.quantity--;
        }

        // Add to destination
        this.gameState.addUnit(destTerritory, unitType, player.id, 1);
      }
    }

    // Process crashes
    for (const unitKey of crashes) {
      const unitType = unitKey.split('_')[0];
      const unitIdx = units.findIndex(u => u.type === unitType && u.owner === player.id && (u.quantity || 1) > 0);
      if (unitIdx >= 0) {
        const unit = units[unitIdx];
        if ((unit.quantity || 1) <= 1) {
          units.splice(unitIdx, 1);
        } else {
          unit.quantity--;
        }
      }
    }

    this.gameState.units[originTerritory] = units.filter(u => (u.quantity || 1) > 0);
  }

  _clampIllegalSubCasualties() {
    for (const side of ['attacker', 'defender']) {
      const selected = side === 'attacker'
        ? this.combatState.selectedAttackerCasualties
        : this.combatState.selectedDefenderCasualties;
      if (!selected) continue;
      const cap = this._maxLegalSubSelections(side);
      if ((selected.submarine || 0) > cap) selected.submarine = cap;
      if (!selected.submarine) delete selected.submarine;
    }
  }

  _casualtyContext(units) {
    const state = this.combatState || {};
    const attackers = state.attackers || [];
    const defenders = state.defenders || [];
    const owner = (units || []).find((unit) => unit?.owner)?.owner;
    const attackerOwner = attackers.find((unit) => unit?.owner)?.owner;
    if (owner && attackerOwner && owner === attackerOwner) {
      return { enemies: defenders, enemyRoll: 'defense', unitDefs: this.unitDefs };
    }
    return { enemies: attackers, enemyRoll: 'attack', unitDefs: this.unitDefs };
  }

  _sideShieldsTransports(units) {
    const ctx = this._casualtyContext(units);
    return sideHasNonTransportUnit(units, ctx.enemies, ctx.unitDefs, ctx.enemyRoll);
  }

  // A transport pick is illegal while a hittable non-transport is still alive.
  // Drop it and spend those hits on a combat unit.
  _clampIllegalTransportCasualties() {
    for (const side of ['attacker', 'defender']) {
      const units = side === 'attacker' ? this.combatState.attackers : this.combatState.defenders;
      const selected = side === 'attacker'
        ? this.combatState.selectedAttackerCasualties
        : this.combatState.selectedDefenderCasualties;
      if (!selected?.transport || !this._sideShieldsTransports(units)) continue;
      const dropped = Number(selected.transport) || 0;
      delete selected.transport;
      if (dropped <= 0) continue;
      const room = (units || []).filter((unit) => unit.type !== 'transport').map((unit) => ({ ...unit }));
      applyCasualtySelection(room, selected);
      const refill = this._selectCheapestCasualties(
        room.filter((unit) => (Number(unit.quantity) || 0) > 0),
        dropped,
        this._casualtyDefaultOptions(units),
      );
      delete refill.transport;
      for (const [type, count] of Object.entries(refill)) {
        if (!count) continue;
        selected[type] = (selected[type] || 0) + count;
      }
    }
  }

  _applyCasualties() {
    this._clampIllegalSubCasualties();
    this._clampIllegalTransportCasualties();
    const { attackers, defenders, selectedAttackerCasualties, selectedDefenderCasualties,
            totalAttackerLosses, totalDefenderLosses, pendingBombardmentLosses } = this.combatState;

    // Apply attacker casualties across every stack of the type, including
    // an explicit transport pick. Damage stays on the battleship hull.
    this.combatState.selectedAttackerCasualties = clampGarrisonSelection(attackers, selectedAttackerCasualties);
    this.combatState.selectedDefenderCasualties = clampGarrisonSelection(defenders, selectedDefenderCasualties);
    const attackerPicks = this.combatState.selectedAttackerCasualties;
    const defenderPicks = this.combatState.selectedDefenderCasualties;
    const volleyAttack = {};
    const volleyDefend = {};
    for (const [type, count] of Object.entries(attackerPicks || {})) {
      if ((Number(count) || 0) > 0) volleyAttack[type] = Number(count);
    }
    for (const [type, count] of Object.entries(defenderPicks || {})) {
      if ((Number(count) || 0) > 0) volleyDefend[type] = Number(count);
    }
    if (Object.keys(volleyAttack).length || Object.keys(volleyDefend).length) {
      if (!this.combatState.casualtyOrder) this.combatState.casualtyOrder = [];
      this.combatState.casualtyOrder.push({
        kind: 'volley',
        n: this.combatState.combatRound || 1,
        attackerLosses: volleyAttack,
        defenderLosses: volleyDefend,
      });
    }

    const attackerApplied = applyCasualtySelection(
      attackers,
      attackerPicks,
      this._casualtyContext(attackers),
    );
    for (const hit of attackerApplied.applied) {
      totalAttackerLosses[hit.type] = (totalAttackerLosses[hit.type] || 0) + hit.taken;
    }
    for (const unit of attackerApplied.sunk) {
      this._recordHullCargo(unit, totalAttackerLosses, this._extraLossMap());
    }

    const defenderApplied = applyCasualtySelection(
      defenders,
      defenderPicks,
      this._casualtyContext(defenders),
    );
    for (const hit of defenderApplied.applied) {
      this._addTypedLoss(totalDefenderLosses, hit.unit?.owner, hit.type, hit.taken);
    }
    for (const unit of defenderApplied.sunk) {
      this._recordHullCargo(unit, totalDefenderLosses, this._extraLossMap());
    }

    // A&A Anniversary Rule: Apply pending bombardment casualties after first round
    // Bombardment casualties fired back in combat, now they die (losses already tracked)
    if (pendingBombardmentLosses) {
      applyCasualtySelection(defenders, pendingBombardmentLosses);
      // Clear pending bombardment losses - only applied once (first round)
      this.combatState.pendingBombardmentLosses = null;
    }

    this.gameState?.recordCombatTelemetry?.({
      kind: 'combat',
      step: 'casualties',
      territory: this.currentTerritory,
      roundIndex: this.combatState.combatRound || 1,
      attackForce: this.combatState.preRollAttackForce || summarizeCombatForce(attackers),
      defenseForce: this.combatState.preRollDefenseForce || summarizeCombatForce(defenders),
      casualties: {
        attacker: attackerPicks,
        defender: defenderPicks,
      },
    });

    // Remove dead units
    this.combatState.attackers = attackers.filter(u => (Number(u.quantity) || 0) > 0);
    this.combatState.defenders = defenders.filter(u => (Number(u.quantity) || 0) > 0);

    // Unshielded transports, including a sub aircraft cannot hit, are removed
    // with no further dice. A hittable escort still protects them.
    this._scrapUndefendedTransports();

    this.combatState.lastCasualtyReport = {
      attacker: livingForcePicture(this.combatState.attackers),
      defender: livingForcePicture(this.combatState.defenders),
    };

    // IMMEDIATE UPDATE: Sync casualties to gameState so map updates in real-time
    this._syncCombatStateToGame();

    // An AA gun is not a defender that can hold the hex.
    const attackersLeft = countLivingUnits(this.combatState.attackers);
    const defendersLeft = countLivingUnits(this.combatState.defenders, { excludeTypes: ['aaGun'] });
    if (attackersLeft > 0 && defendersLeft <= 0) {
      this.combatState.winner = 'attacker';
      this._checkAirLanding();
    } else if (attackersLeft === 0) {
      this.combatState.winner = 'defender';
      this._checkAirLanding();
    } else if (this._openAirSubStalemate()) {
      this._syncCombatStateToGame();
    } else {
      // Continue combat
      this.combatState.phase = 'ready';
      this.combatState.combatRound = (this.combatState.combatRound || 1) + 1;
      this._persistCombatSession();
      this.combatState.pendingAttackerCasualties = 0;
      this.combatState.pendingDefenderCasualties = 0;
      this.combatState.selectedAttackerCasualties = {};
      this.combatState.selectedDefenderCasualties = {};
      this.lastRolls = null;
    }

    this._render();
  }

  // Bombers committed to a raid share the hex but are not in the combat copies.
  _preservedRaidUnits(existingUnits) {
    return (existingUnits || [])
      .filter((unit) => isRaidMission(unit) && (Number(unit.quantity) || 0) > 0)
      .map((unit) => ({ ...unit }));
  }

  // Sync current combat state to gameState.units for real-time map updates
  _syncCombatStateToGame() {
    if (!this.currentTerritory) return;

    // Build units array from current combat state
    const units = [];

    // Add surviving attackers
    for (const unit of this.combatState.attackers) {
      if (unit.quantity > 0) {
        const clean = persistableUnit(unit);
        if (clean) units.push(clean);
      }
    }

    // Add surviving defenders
    for (const unit of this.combatState.defenders) {
      if (unit.quantity > 0) {
        const clean = persistableUnit(unit);
        if (clean) units.push(clean);
      }
    }

    // IMPORTANT: Preserve factories - they are NOT part of combat (excluded from defenders)
    // They will be captured/transferred during _finalizeCombat()
    // Raiders are a separate battle in this same territory. The combat copies
    // never included them, so writing the battle back must put them back.
    const existingUnits = this.gameState.units[this.currentTerritory] || [];
    const factory = existingUnits.find(u => u.type === 'factory');
    if (factory) {
      units.push({ ...factory });
    }
    units.push(...this._preservedRaidUnits(existingUnits));

    // Update gameState and trigger re-render
    this.gameState.units[this.currentTerritory] = units;
    this.gameState._notify();
  }

  _seatedOwner(owner) {
    if (!owner) return null;
    return this.gameState?.getPlayer?.(owner) ? owner : null;
  }

  // The side that defended this battle. Saved when the fight opened.
  // After a land capture the territory owner is the attacker, so the
  // current owner cannot name the defender.
  _battleDefenderSeat() {
    const attackerId = this.gameState?.currentPlayer?.id || null;
    const saved = this.combatState?.defenderSeatId || null;
    if (saved && saved !== attackerId) return saved;
    const fromUnits = (this.combatState?.initialDefenders || this.combatState?.defenders || [])
      .find((unit) => unit?.owner && unit.owner !== attackerId)?.owner || null;
    if (fromUnits) return fromUnits;
    const owner = this.gameState?.getOwner?.(this.currentTerritory) || null;
    if (owner && owner !== attackerId) return owner;
    return saved || null;
  }

  _logNavalLossesIfNeeded(winner) {
    if (!this.combatState || this.combatState._lossesLogged || !this.gameState?.logCombat) return;
    const countOf = (raw) => Object.values(raw || {}).reduce((sum, n) => sum + (Number(n) || 0), 0);
    const attackerLosses = this.combatState.totalAttackerLosses || {};
    const defenderLosses = this.combatState.totalDefenderLosses || {};
    const extra = this.combatState.extraDefenderLosses || {};
    const extraCount = Object.values(extra).reduce((sum, row) => sum + countOf(row), 0);
    if (countOf(attackerLosses) + countOf(defenderLosses) + extraCount <= 0) return;
    const player = this.gameState.currentPlayer;
    if (!player) return;
    const defenderId = this._battleDefenderSeat();
    const defenderPlayer = this.gameState.getPlayer?.(defenderId);
    this.gameState.logCombat({
      territory: this.currentTerritory,
      attacker: player.name,
      defender: defenderPlayer?.name || this.gameState.getPlayer?.(defenderId)?.name || 'Unknown',
      attackerId: player.id,
      defenderId,
      winner: winner || this.combatState.winner,
      attackerLosses,
      defenderLosses,
      attackerForce: this._forceMap(this.combatState.initialAttackers),
      defenderForce: this._forceMap(this.combatState.initialDefenders),
    });
    for (const [owner, losses] of Object.entries(extra)) {
      if (!owner || owner === player.id || owner === defenderId) continue;
      const copy = {};
      for (const [type, n] of Object.entries(losses || {})) {
        if ((Number(n) || 0) > 0) copy[type] = Number(n);
      }
      if (!Object.keys(copy).length) continue;
      this.gameState.logCombat({
        territory: this.currentTerritory,
        attacker: player.name,
        defender: this.gameState.getPlayer?.(owner)?.name || owner,
        attackerId: player.id,
        defenderId: owner,
        winner: winner || this.combatState.winner,
        attackerLosses: {},
        defenderLosses: copy,
      });
    }
    this.combatState._lossesLogged = true;
  }

  _unambiguousSubOwner(side) {
    const lists = [
      side === 'attacker' ? this.combatState?.attackers : this.combatState?.defenders,
      this.combatState?.initialAttackers,
      this.combatState?.initialDefenders,
    ];
    const owners = new Set();
    if (side === 'defender') {
      for (const unit of this.combatState?.defenders || []) {
        if (unit?.owner) owners.add(unit.owner);
      }
      const seeded = this.combatState?.defenderSeatId;
      if (seeded) owners.add(seeded);
    }
    if (side === 'attacker' && this.gameState?.currentPlayer?.id) {
      return this.gameState.currentPlayer.id;
    }
    for (const list of lists) {
      for (const unit of list || []) {
        if (unit?.type === 'submarine' && unit.owner) owners.add(unit.owner);
      }
    }
    if (owners.size === 1) return [...owners][0];
    return null;
  }

  _restoreSubmergedSide(units, raw, fallbackOwner, moved) {
    let entries = [];
    if (Array.isArray(raw)) entries = raw;
    else if ((Number(raw) || 0) > 0 && fallbackOwner) {
      entries = Array.from({ length: Number(raw) }, () => ({ owner: fallbackOwner }));
    }
    for (const entry of entries) {
      const owner = entry?.owner || fallbackOwner;
      if (!owner) continue;
      if (entry?.id) {
        units.push({
          type: 'submarine',
          owner,
          quantity: 1,
          id: entry.id,
          ...(moved ? { moved: true } : {}),
        });
        continue;
      }
      const existing = units.find((unit) => unit.type === 'submarine' && unit.owner === owner && !unit.id);
      if (existing) existing.quantity = (existing.quantity || 1) + 1;
      else units.push({ type: 'submarine', owner, quantity: 1, ...(moved ? { moved: true } : {}) });
    }
  }

  _extraLossMap() {
    if (!this.combatState.extraDefenderLosses) this.combatState.extraDefenderLosses = {};
    return this.combatState.extraDefenderLosses;
  }

  _addTypedLoss(primaryMap, owner, type, count) {
    const qty = Number(count) || 0;
    if (!type || qty <= 0) return;
    const attackerId = this.gameState?.currentPlayer?.id;
    const seat = this.combatState?.defenderSeatId || null;
    if (owner && owner !== attackerId && seat && owner !== seat) {
      const extra = this._extraLossMap();
      const bucket = extra[owner] || (extra[owner] = {});
      bucket[type] = (bucket[type] || 0) + qty;
      return;
    }
    primaryMap[type] = (primaryMap[type] || 0) + qty;
  }

  _forceMap(units) {
    const map = {};
    for (const unit of units || []) {
      const type = unit?.type;
      const qty = Number(unit?.quantity) || 0;
      if (!type || qty <= 0) continue;
      map[type] = (map[type] || 0) + qty;
    }
    return map;
  }

  _subFirstStrikeCanFire() {
    const state = this.combatState;
    if (!state) return false;
    const active = (side) => {
      const list = side === 'attacker' ? state.attackers : state.defenders;
      const total = (list || []).filter((u) => u.type === 'submarine').reduce((sum, u) => sum + (Number(u.quantity) || 0), 0);
      const submerged = side === 'attacker' ? (state.attackerSubmergedSubs || 0) : (state.defenderSubmergedSubs || 0);
      return Math.max(0, total - submerged);
    };
    return !!((state.attackerSubsHaveFirstStrike && active('attacker') > 0)
      || (state.defenderSubsHaveFirstStrike && active('defender') > 0));
  }

  _recordHullCargo(unit, lossMap, ownerMap) {
    if (!unit || (Number(unit.quantity) || 0) > 0 || unit._cargoNoted) return;
    if (unit.type !== 'transport' && unit.type !== 'carrier' && unit.type !== 'cruiser') return;
    unit._cargoNoted = true;
    const manifest = unit.type === 'carrier' ? (unit.aircraft || []) : (unit.cargo || []);
    const attackerId = this.gameState?.currentPlayer?.id;
    const seat = this.combatState?.defenderSeatId || null;
    for (const item of manifest) {
      if (!item?.type) continue;
      const qty = Number(item.quantity) || 1;
      const owner = item.owner || unit.owner;
      if (!owner) continue;
      if (owner === attackerId || !seat || owner === seat) {
        if (lossMap) lossMap[item.type] = (lossMap[item.type] || 0) + qty;
      }
      if (!ownerMap) continue;
      const bucket = ownerMap[owner] || (ownerMap[owner] = {});
      bucket[item.type] = (bucket[item.type] || 0) + qty;
    }
  }

  _finalizeCombat() {
    if (this.combatState?._finalized) return;
    // Apply final state to game. Snapshot carrier loads first: applyAirLandings
    // already wrote aircraft onto the live board, and the overlay rebuild below
    // does not (9.21.26.08).
    const liveCarrierBoard = (this.gameState.units[this.currentTerritory] || []).map((unit) => ({
      ...unit,
      aircraft: Array.isArray(unit.aircraft) ? unit.aircraft.map((craft) => ({ ...craft })) : unit.aircraft,
    }));
    const player = this.gameState.currentPlayer;
    const units = [];
    const previousOwner = this.gameState.getOwner(this.currentTerritory);
    const defenderPlayer = this.gameState.getPlayer(previousOwner);

    // Add surviving attackers
    for (const unit of this.combatState.attackers) {
      if (unit.quantity > 0) {
        const clean = persistableUnit(unit, { moved: true });
        if (clean) units.push(clean);
      }
    }

    // Only add surviving defenders if defender won
    // If attacker won, ALL defender units are destroyed (including AA guns)
    if (this.combatState.winner !== 'attacker') {
      for (const unit of this.combatState.defenders) {
        if (unit.quantity > 0) {
          const clean = persistableUnit(unit);
          if (clean) units.push(clean);
        }
      }
    }

    // Handle factory and AA gun capture - transfer ownership to attacker (A&A Anniversary rules)
    if (this.combatState.winner === 'attacker') {
      const existingUnits = this.gameState.units[this.currentTerritory] || [];
      // Capture factories
      const factory = existingUnits.find(u => u.type === 'factory');
      if (factory) {
        const clean = persistableUnit({ ...factory, owner: player.id });
        if (clean) units.push(clean);
      }
      // AA is captured only when a land unit takes the territory. Air-only
      // leaves the gun with the defender.
      const aaGuns = existingUnits.filter(u => u.type === 'aaGun' && u.owner !== player.id);
      const landCapture = attackerSurvivorsCaptureTerritory(
        this.combatState.attackers,
        this.unitDefs,
      ) && !this.gameState.territoryByName?.[this.currentTerritory]?.isWater;
      for (const aa of aaGuns) {
        const clean = persistableUnit({
          ...aa,
          owner: landCapture ? player.id : aa.owner,
          capturedThisTurn: landCapture ? true : aa.capturedThisTurn,
        });
        if (clean) units.push(clean);
      }
    }

    // Restore submerged submarines to the zone (they exited combat but stay in the zone)
    const submergedSubs = this.combatState.submergedSubsToRestore;
    if (submergedSubs) {
      const attackerOwner = player.id;
      const defenderOwner = this._unambiguousSubOwner('defender') || this._seatedOwner(previousOwner);
      this._restoreSubmergedSide(units, submergedSubs.attacker, attackerOwner, true);
      this._restoreSubmergedSide(units, submergedSubs.defender, defenderOwner, false);
    }

    const raidUnits = this._preservedRaidUnits(this.gameState.units[this.currentTerritory] || []);
    this.gameState.units[this.currentTerritory] = mergeLiveCarrierLoads(
      liveCarrierBoard,
      units.concat(raidUnits),
    );

    // Log combat result from the seat that defended, not the owner after
    // a land capture. Sea zones have no owner.
    const defenderId = this._battleDefenderSeat();
    const defendingPlayer = this.gameState.getPlayer?.(defenderId) || defenderPlayer;
    const extra = this.combatState.extraDefenderLosses || {};
    if (!this.combatState._lossesLogged) {
      this.gameState.logCombat({
        territory: this.currentTerritory,
        attacker: player.name,
        defender: defendingPlayer?.name || 'Unknown',
        attackerId: player.id,
        defenderId,
        winner: this.combatState.winner,
        attackerSurvivors: this._getTotalUnits(this.combatState.attackers),
        defenderSurvivors: this._getTotalUnits(this.combatState.defenders),
        attackerLosses: this.combatState.totalAttackerLosses || {},
        defenderLosses: this.combatState.totalDefenderLosses || {},
        attackerForce: this._forceMap(this.combatState.initialAttackers),
        defenderForce: this._forceMap(this.combatState.initialDefenders),
        casualtyOrder: this.combatState.casualtyOrder,
      });
      for (const [owner, losses] of Object.entries(extra)) {
        if (!owner || owner === player.id || owner === defenderId) continue;
        const copy = {};
        for (const [type, n] of Object.entries(losses || {})) {
          if ((Number(n) || 0) > 0) copy[type] = Number(n);
        }
        if (!Object.keys(copy).length) continue;
        this.gameState.logCombat({
          territory: this.currentTerritory,
          attacker: player.name,
          defender: this.gameState.getPlayer?.(owner)?.name || owner,
          attackerId: player.id,
          defenderId: owner,
          winner: this.combatState.winner,
          attackerLosses: {},
          defenderLosses: copy,
        });
      }
      this.combatState._lossesLogged = true;
    }

    // Update territory ownership if attacker won AND has land units
    // Air units cannot capture territory - only land units can
    if (this.combatState.winner === 'attacker') {
      const hasLandUnit = attackerSurvivorsCaptureTerritory(
        this.combatState.attackers,
        this.unitDefs,
      );

      if (hasLandUnit) {
        const capture = applyTerritoryCapture(this.gameState, this.currentTerritory, {
          playerId: player.id,
          previousOwner,
          unitDefs: this.unitDefs || {},
        });
        if (capture.cardAwarded) {
          this.cardAwarded = capture.cardAwarded;
          if (this.actionLog) {
            this.actionLog.logCardEarned(player, capture.cardAwarded);
          }
        }
      } else {
        // Air units killed defenders but cannot capture - territory remains with original owner
        // Air units will need to land elsewhere
        console.log('Air units cannot capture territory - territory remains contested');
      }
    }

    // Remove from combat queue
    this.gameState.combatQueue = this.gameState.combatQueue.filter(t => t !== this.currentTerritory);

    // A&A Rule: If this was a naval battle and the attacker LOST, cancel dependent amphibious assaults
    // Units that unloaded from transports are destroyed (go down with the transport)
    const t = this.gameState.territoryByName[this.currentTerritory];
    if (t?.isWater) {
      // This was a naval battle - mark the sea zone
      this.gameState.markSeaZoneCleared(this.currentTerritory);

      if (this.combatState.winner === 'defender') {
        // Attacker lost the naval battle - cancel all dependent amphibious assaults
        const dependentAssaults = this.gameState.getAmphibiousAssaultsFromSeaZone(this.currentTerritory);
        for (const landTerritory of dependentAssaults) {
          const result = this.gameState.cancelAmphibiousAssault(landTerritory);
          if (result.cancelled) {
            console.log(`Amphibious assault to ${landTerritory} cancelled - naval battle lost`);
            // Log the cancellation
            if (this.actionLog) {
              const player = this.gameState.currentPlayer;
              this.actionLog.add({
                type: 'combat-cancelled',
                data: {
                  territory: landTerritory,
                  reason: 'Naval battle lost',
                  unitsDestroyed: result.destroyedUnits,
                  color: player?.color
                }
              });
            }
          }
        }
      }
    }

    this.combatState._finalized = true;
    this.gameState._notify();
  }

  // Rebuild combat UI from the authoritative gameState after a failed push
  // reloads the last confirmed doc. Local combatState can be several rounds
  // ahead of what actually committed; leaving that overlay up is a soft-lock.
  syncFromAuthoritativeState() {
    this.hide();
    emitGameEvent('ui', {
      gameState: this.gameState,
      payload: { action: 'syncFromAuthoritativeState', softLockEscape: true },
    });
    if (this.gameState?.turnPhase !== 'combat' || !this.hasCombats()) {
      return { shown: false, skipped: [] };
    }
    const result = this.showNextCombat();
    if (!result.shown) {
      if (this.onAllCombatsResolved) this.onAllCombatsResolved();
      if (this.onCombatComplete) this.onCombatComplete();
    }
    return result;
  }

  async _autoBattle() {
    // One notify (and therefore one Firestore push) for the whole auto-battle
    // instead of a push per combat round — rapid per-round notifies were
    // exhausting retries and leaving the client on un-persisted combat state.
    this.gameState?.pauseNotifications?.();
    try {
      while (this.combatState.phase !== 'resolved' && this.combatState.phase !== 'airLanding') {
        if (this._openAirSubStalemate()) break;
        if (this._failCloseIfAttackerWiped({ persist: true })) break;
        if (this.combatState.phase === 'bombardment') {
          this._fireBombardment();
          await new Promise(r => setTimeout(r, 150));
        }
        if (this.combatState.phase === 'selectBombardmentCasualties') {
          this._applyBombardmentCasualties();
          await new Promise(r => setTimeout(r, 150));
        }
        if (this.combatState.phase === 'aaFire') {
          this._rollAAFire();
          // Must paint the AA result (hits and 0-hits) before advancing.
          await new Promise(r => setTimeout(r, AA_RESULT_AUTO_PAUSE_MS));
        }
        if (this.combatState.phase === AA_RESULT_PHASE) {
          this._confirmAAResults();
          await new Promise(r => setTimeout(r, 150));
        }
        // An in-progress battle saved on .89 can still be in this phase.
        // A new roll never enters it. Confirm applies the saved selection.
        if (this.combatState.phase === 'selectAACasualties') {
          this._applyAACasualties();
          await new Promise(r => setTimeout(r, 150));
        }
        // A&A Submarine Rules: Handle submarine first strike phase
        if (this.combatState.phase === 'submarineFirstStrike') {
          this._rollSubmarineFirstStrike();
          await new Promise(r => setTimeout(r, 150));
        }
        if (this.combatState.phase === 'ready') {
          await this._animateDiceRoll();
          await new Promise(r => setTimeout(r, 100));
        }
        if (this.combatState.phase === 'selectCasualties') {
          this._applyCasualties();
          await new Promise(r => setTimeout(r, 150));
        }
        if (this.combatState.phase === 'rolling') {
          // Animation never completed (no rAF / overlay resync). Do not spin.
          this._failCloseIfAttackerWiped({ persist: true });
          break;
        }
      }

      // Handle air landing phase
      // If external UI is connected, let the user select landings manually
      // Otherwise auto-select closest valid landing for each air unit
      if (this.combatState.phase === 'airLanding') {
        if (this.onAirLandingRequired) {
          // External UI will handle this - don't auto-select
          // The callback was already called in _checkAirLanding
        } else {
          // No external UI - auto-select landings
          const { airUnitsToLand } = this.combatState;
          for (const airUnit of airUnitsToLand) {
            if (airUnit.landingOptions.length > 0) {
              // Select the closest landing option (use unit ID for individual tracking)
              const unitKey = airUnit.id || airUnit.type;
              this.combatState.selectedLandings[unitKey] = airUnit.landingOptions[0].territory;
            }
          }
          this._confirmAirLandings();
        }
      }
    } finally {
      this.gameState?.resumeNotifications?.({ flush: true });
    }

    // Persist the completed battle in one shot — the per-round notifies were
    // suppressed above. Do not write while air landing is still open: that
    // snapshot has aircraft on the battle hex and races the landing apply.
    const waitingForLanding = this.combatState?.phase === 'airLanding';
    const sync = this.gameState?.syncManager;
    if (sync?.pushStateNow && !waitingForLanding) {
      await sync.pushStateNow();
    }
  }

  _render() {
    if (!this.currentTerritory || !this.gameState || !this.combatState) return;

    const player = this.gameState.currentPlayer;
    const { attackers, defenders, phase, winner } = this.combatState;

    const defenderOwner = defenders[0]?.owner;
    const defenderPlayer = this.gameState.getPlayer(defenderOwner);

    const probability = this._calculateProbability();
    const phoneSummary = shouldUsePhoneCombatSummary({ mobile: isMobileShell() });
    this.el.classList.toggle('combat-popup--phone', phoneSummary);
    if (phoneSummary) {
      this._renderPhoneCombatSheet(player, defenderPlayer, phase, winner);
      return;
    }

    let html = `
      <div class="combat-content">
        <div class="combat-header">
          <div class="combat-title">⚔ ${this.currentTerritory}</div>
          ${phoneSummary ? '' : `<button class="left-modal-minimize-btn" data-action="toggle-minimize" title="${this.isMinimized ? 'Expand' : 'Minimize'}">${this.isMinimized ? '□' : '—'}</button>`}
        </div>
        ${phoneSummary ? this._renderPhoneCombatSummary(player, defenderPlayer, phase, winner) : ''}

        <!-- Phase Progress Indicator -->
        ${this._renderPhaseIndicator(phase)}

        <!-- Compact Probability Bar -->
        <div class="probability-bar-compact">
          <span class="prob-name" style="color: ${player.color}">${player.name}</span>
          <div class="probability-bar">
            <div class="prob-fill attacker" style="width: ${probability}%; background: ${player.color}"></div>
            <div class="prob-fill defender" style="width: ${100 - probability}%; background: ${defenderPlayer?.color || '#888'}"></div>
          </div>
          <span class="prob-name" style="color: ${defenderPlayer?.color || '#888'}">${defenderPlayer?.name || 'Defender'}</span>
        </div>

        <!-- Forces - Compact Header -->
        <div class="combat-forces-header compact">
          <div class="force-header-col attacker" style="border-color: ${player.color}">
            <span class="force-count" style="color: ${player.color}">${this._getTotalUnits(attackers)} units</span>
          </div>
          <div class="force-header-col vs">VS</div>
          <div class="force-header-col defender" style="border-color: ${defenderPlayer?.color || '#888'}">
            <span class="force-count" style="color: ${defenderPlayer?.color || '#888'}">${this._getTotalUnits(defenders)} units</span>
          </div>
        </div>

        <div class="combat-forces-expanded">
          ${this._renderExpandedForces(attackers, defenders, player, defenderPlayer)}
        </div>
        ${phase === 'selectCasualties' && this._currentTerritoryIsWater()
          ? renderNavalDiceReport(this.lastRolls)
          : ''}
    `;

    // Shore Bombardment section
    if (this.combatState.bombardmentRolls?.length > 0) {
      if (phase === 'bombardment') {
        // Show bombardment ready to fire
        const shipCounts = {};
        for (const roll of this.combatState.bombardmentRolls) {
          shipCounts[roll.unit] = (shipCounts[roll.unit] || 0) + 1;
        }
        html += `
          <div class="bombardment-section">
            <div class="bombardment-title">⚓ Shore Bombardment</div>
            <div class="bombardment-desc">Naval support from adjacent sea zones</div>
            <div class="bombardment-ships">
              ${Object.entries(shipCounts).map(([unit, count]) =>
                `<span class="bombardment-ship">${count}× ${unit}</span>`
              ).join(', ')}
            </div>
          </div>
        `;
      } else if (this.combatState.bombardmentFired && phase === 'selectBombardmentCasualties') {
        // Show bombardment results only during casualty selection phase
        const { bombardmentRolls, bombardmentHits } = this.combatState;
        html += `
          <div class="bombardment-results">
            <div class="bombardment-result-header">⚓ Shore Bombardment: ${bombardmentHits} hit(s)</div>
            <div class="dice-display">
              ${bombardmentRolls.slice(0, 12).map(r =>
                `<div class="die ${r.hit ? 'hit' : 'miss'}" title="${r.unit} from ${r.source}">${r.roll}</div>`
              ).join('')}
              ${bombardmentRolls.length > 12 ? `<span class="dice-more">+${bombardmentRolls.length - 12}</span>` : ''}
            </div>
          </div>
        `;
      }
    }

    // AA Fire phase
    if (phase === 'aaFire') {
      html += `
        <div class="aa-fire-section">
          <div class="aa-title">Anti-Aircraft Fire</div>
          <div class="aa-desc">AA guns fire at attacking aircraft (${this._aaHitPhrase()})</div>
        </div>
      `;
    }

    // AA Results — shown on the dedicated result step (and leftover select phase)
    if (this.combatState.aaFired && this.combatState.aaResults &&
        (phase === 'selectAACasualties' || phase === AA_RESULT_PHASE)) {
      const { rolls, hits } = this.combatState.aaResults;
      const aaOwner = defenders.find(u => u.type === 'aaGun')?.owner;
      const aaPlayer = this.gameState.getPlayer(aaOwner) || defenderPlayer;
      const losses = this.combatState.selectedAACasualties || {};
      const lossStr = Object.entries(losses)
        .filter(([, n]) => n > 0)
        .map(([type, n]) => `${n}× ${type}`)
        .join(', ');
      html += `
        <div class="aa-results">
          <div class="aa-title">${aaPlayer?.name || 'Defender'} AA guns fire</div>
          <div class="aa-desc">Defending anti-aircraft (${this._aaHitPhrase()})</div>
          <div class="aa-result-header">AA Fire Results: ${hits} hit(s)</div>
          <div class="dice-display">
            ${rolls.slice(0, 12).map(r => `<div class="die ${r.hit ? 'hit' : 'miss'}">${r.roll}</div>`).join('')}
            ${rolls.length > 12 ? `<span class="dice-more">+${rolls.length - 12}</span>` : ''}
          </div>
          <div class="aa-desc">${hits > 0 ? `Aircraft lost: ${lossStr}` : 'No aircraft lost'}</div>
        </div>
      `;
    }

    // Select AA Casualties phase
    if (phase === 'selectAACasualties') {
      const { pendingAACasualties, selectedAACasualties } = this.combatState;
      const selectedTotal = this._getTotalSelectedCasualties(selectedAACasualties);
      html += `
        <div class="aa-casualty-selection">
          <div class="casualty-group attacker">
            <div class="casualty-header">
              <span class="casualty-title">Select ${pendingAACasualties} Aircraft to Lose (AA Fire)</span>
              <span class="casualty-count ${selectedTotal === pendingAACasualties ? 'complete' : 'incomplete'}">
                ${selectedTotal}/${pendingAACasualties}
              </span>
            </div>
            <div class="casualty-units">
              ${this._renderAACasualtyUnits()}
            </div>
          </div>
        </div>
      `;
    }

    // Select Bombardment Casualties phase
    if (phase === 'selectBombardmentCasualties') {
      const { pendingBombardmentCasualties, selectedBombardmentCasualties, defenders } = this.combatState;
      const selectedTotal = this._getTotalSelectedCasualties(selectedBombardmentCasualties);
      const maxAvailable = this._getTotalUnits(defenders);
      const effectiveCasualties = Math.min(pendingBombardmentCasualties, maxAvailable);
      const isComplete = selectedTotal === pendingBombardmentCasualties || selectedTotal === maxAvailable;
      html += `
        <div class="bombardment-casualty-selection">
          <div class="casualty-group defender">
            <div class="casualty-header">
              <span class="casualty-title">Select ${effectiveCasualties} Defender Casualties (Shore Bombardment)</span>
              <span class="casualty-count ${isComplete ? 'complete' : 'incomplete'}">
                ${selectedTotal}/${effectiveCasualties}
              </span>
              ${pendingBombardmentCasualties > maxAvailable ? `<span class="casualty-overflow">(${pendingBombardmentCasualties - maxAvailable} wasted)</span>` : ''}
            </div>
            <div class="casualty-units">
              ${this._renderBombardmentCasualtyUnits()}
            </div>
          </div>
        </div>
      `;
    }

    // Dice animation area
    if (phase === 'rolling') {
      html += `
        <div class="dice-section">
          <div class="dice-title">Rolling dice...</div>
          <div class="dice-animation"></div>
        </div>
      `;
    }

    // Casualty selection (hits-to-assign counter is shown in each side's header)
    if (phase === 'selectCasualties') {
      html += this._renderCasualtySelection();
    }

    // Victory/defeat message with battle summary
    if (phase === 'resolved') {
      const { totalAttackerLosses, totalDefenderLosses,
              initialAttackers, initialDefenders } = this.combatState;

      html += `
        <div class="combat-result ${winner}">
          <div class="result-message">
            ${this._renderResolvedResultMessage(player, defenderPlayer, winner)}
          </div>
        </div>

        <div class="battle-summary">
          <div class="battle-summary-header">Battle Summary</div>
          <div class="battle-summary-content">
            <div class="battle-summary-side attacker">
              <div class="summary-side-header" style="color: ${player.color}">
                ${player.name} Losses
              </div>
              ${this._renderLossSummary(totalAttackerLosses, initialAttackers, player.id)}
            </div>
            <div class="battle-summary-side defender">
              <div class="summary-side-header" style="color: ${defenderPlayer?.color || '#888'}">
                ${defenderPlayer?.name || 'Defender'} Losses
              </div>
              ${this._renderLossSummary(totalDefenderLosses, initialDefenders, defenderPlayer?.id)}
            </div>
          </div>
        </div>
      `;
    }

    // Air Landing phase - select where air units will land.
    // When the panel owns the prompt, this modal must not ask again.
    if (phase === 'airLanding' && !this.onAirLandingRequired) {
      const { airUnitsToLand, selectedLandings, isRetreating } = this.combatState;
      html += `
        <div class="air-landing-section">
          <div class="air-landing-header">
            <span class="air-landing-icon">✈️</span>
            <span class="air-landing-title">${isRetreating ? 'Retreat - ' : ''}Air Unit Landing Required</span>
          </div>
          <div class="air-landing-desc">
            ${isRetreating ? 'Aircraft will choose their own landing. ' : ''}Air units must land on friendly land within range. Fighters and tactical bombers may land on a friendly carrier. Bombers never land at sea.
            Newly captured territories are NOT valid landing locations.
          </div>
      `;

      for (let i = 0; i < airUnitsToLand.length; i++) {
        const airUnit = airUnitsToLand[i];
        const def = this.unitDefs[airUnit.type];
        const imageSrc = player ? getUnitIconPath(airUnit.type, player.id) : null;
        // Use unit ID for individual tracking (allows same type to land at different locations)
        const unitKey = airUnit.id || airUnit.type;
        const selectedDest = selectedLandings[unitKey];
        const hasOptions = airUnit.landingOptions.length > 0;

        // Get movement info for this unit
        const originInfo = this.gameState.airUnitOrigins[this.currentTerritory]?.[airUnit.type];
        const totalMovement = def?.movement || 4;
        const distanceTraveled = originInfo?.distance || 0;
        const remainingMovement = Math.max(0, totalMovement - distanceTraveled);

        // Display unit number if there are multiple of same type (e.g., "Fighter #1", "Fighter #2")
        const sameTypeUnits = airUnitsToLand.filter(u => u.type === airUnit.type);
        const unitIndex = sameTypeUnits.indexOf(airUnit) + 1;
        const displayName = sameTypeUnits.length > 1
          ? `${airUnit.type} #${unitIndex}`
          : `${airUnit.quantity}× ${airUnit.type}`;

        html += `
          <div class="air-landing-unit ${!hasOptions ? 'no-options' : ''}">
            <div class="air-landing-unit-info">
              ${imageSrc ? `<img src="${imageSrc}" class="air-landing-icon" alt="${airUnit.type}">` : ''}
              <div class="air-landing-unit-details">
                <span class="air-landing-name">${displayName}</span>
                <span class="air-landing-movement">Movement: ${remainingMovement}/${totalMovement} remaining</span>
              </div>
            </div>
            ${hasOptions ? `
              <select class="air-landing-select" data-unit="${unitKey}">
                <option value="">-- Select Landing --</option>
                ${airUnit.landingOptions.map(opt =>
                  `<option value="${opt.territory}" ${selectedDest === opt.territory ? 'selected' : ''}>
                    ${opt.territory} ${opt.isCarrier ? '🚢' : ''} (${opt.distance} away)
                  </option>`
                ).join('')}
              </select>
            ` : `
              <div class="air-landing-crash">
                <span class="crash-icon">${isRetreating ? '✈' : '💥'}</span>
                <span class="crash-text">${isRetreating ? NO_LEGAL_AIR_LANDING_NOTE : 'No valid landing - Unit will CRASH!'}</span>
              </div>
            `}
          </div>
        `;
      }

      html += `</div>`;
    }

    // Actions
    html += `<div class="combat-actions">`;

    if (phase === 'bombardment') {
      html += `
        <button class="combat-btn roll" data-action="fire-bombardment">
          <span class="btn-icon">⚓</span> Fire Shore Bombardment
        </button>
      `;
    } else if (phase === 'selectBombardmentCasualties') {
      const { pendingBombardmentCasualties, selectedBombardmentCasualties, defenders } = this.combatState;
      const selectedTotal = this._getTotalSelectedCasualties(selectedBombardmentCasualties);
      const maxAvailable = this._getTotalUnits(defenders);
      // Can confirm if all casualties selected OR if all defenders are selected (when hits > defenders)
      const canConfirm = selectedTotal === pendingBombardmentCasualties || selectedTotal === maxAvailable;
      html += `
        <button class="combat-btn confirm" data-action="confirm-bombardment-casualties" ${!canConfirm ? 'disabled' : ''}>
          Confirm Bombardment Casualties
        </button>
      `;
    } else if (phase === 'aaFire') {
      html += `
        <button class="combat-btn roll" data-action="aa-fire">
          <span class="btn-icon">🎯</span> Fire AA Guns
        </button>
      `;
    } else if (phase === AA_RESULT_PHASE) {
      html += `
        <button class="combat-btn confirm" data-action="confirm-aa-results">
          Continue
        </button>
      `;
    } else if (phase === 'selectAACasualties') {
      const { pendingAACasualties, selectedAACasualties } = this.combatState;
      const selectedTotal = this._getTotalSelectedCasualties(selectedAACasualties);
      const canConfirm = selectedTotal === pendingAACasualties;
      html += `
        <button class="combat-btn confirm" data-action="confirm-aa-casualties" ${!canConfirm ? 'disabled' : ''}>
          Confirm AA Casualties
        </button>
      `;
    } else if (phase === 'submarineFirstStrike') {
      // A&A Submarine Rules: Submarine First Strike with Submerge Option
      const { attackerSubsHaveFirstStrike, defenderSubsHaveFirstStrike,
              attackerSubsCanSubmerge, defenderSubsCanSubmerge,
              attackerSubmergedSubs, defenderSubmergedSubs, attackers, defenders } = this.combatState;

      const attackerSubCount = attackers.filter(u => u.type === 'submarine').reduce((s, u) => s + u.quantity, 0);
      const defenderSubCount = defenders.filter(u => u.type === 'submarine').reduce((s, u) => s + u.quantity, 0);

      html += `
        <div class="submarine-strike-section">
          ${((attackerSubsHaveFirstStrike && (attackerSubCount - attackerSubmergedSubs) > 0)
            || (defenderSubsHaveFirstStrike && (defenderSubCount - defenderSubmergedSubs) > 0)) ? `
          <div class="submarine-info sneak-shot-available" style="margin-bottom: 10px; color: #aaa; font-size: 12px; text-align: center;">
            ${SNEAK_SHOT_AVAILABLE_LABEL}
          </div>` : ''}

          <div class="submarine-options" style="display: flex; flex-direction: column; gap: 10px;">`;

      // Attacker submarine options
      if ((attackerSubsHaveFirstStrike || attackerSubsCanSubmerge) && attackerSubCount > 0) {
        const activeSubs = attackerSubCount - attackerSubmergedSubs;
        html += `
          <div class="sub-option-group" style="background: rgba(76,175,80,0.1); padding: 8px; border-radius: 4px; border-left: 3px solid #4caf50;">
            <div style="font-weight: bold; color: #4caf50; margin-bottom: 6px;">Attacking Submarines (${activeSubs} active${attackerSubmergedSubs > 0 ? `, ${attackerSubmergedSubs} submerged` : ''})</div>
            ${attackerSubsCanSubmerge && activeSubs > 0 ? `
              <div style="display: flex; gap: 8px; flex-wrap: wrap;">
                <button class="combat-btn submerge" data-action="submerge-sub" data-side="attacker" style="flex: 1;">
                  🌊 Submerge 1 Sub
                </button>
                ${activeSubs > 1 ? `
                  <button class="combat-btn submerge" data-action="submerge-all-subs" data-side="attacker" style="flex: 1;">
                    🌊 Submerge All (${activeSubs})
                  </button>
                ` : ''}
              </div>
            ` : ''}
          </div>`;
      }

      if ((defenderSubsHaveFirstStrike || defenderSubsCanSubmerge) && defenderSubCount > 0) {
        const activeSubs = defenderSubCount - defenderSubmergedSubs;
        html += `
          <div class="sub-option-group" style="background: rgba(244,67,54,0.1); padding: 8px; border-radius: 4px; border-left: 3px solid #f44336;">
            <div style="font-weight: bold; color: #f44336; margin-bottom: 6px;">Defending Submarines (${activeSubs} active${defenderSubmergedSubs > 0 ? `, ${defenderSubmergedSubs} submerged` : ''})</div>
            ${defenderSubsCanSubmerge && activeSubs > 0 ? `
              <div style="display: flex; gap: 8px; flex-wrap: wrap;">
                <button class="combat-btn submerge" data-action="submerge-sub" data-side="defender" style="flex: 1;">
                  🌊 Submerge 1 Sub
                </button>
                ${activeSubs > 1 ? `
                  <button class="combat-btn submerge" data-action="submerge-all-subs" data-side="defender" style="flex: 1;">
                    🌊 Submerge All (${activeSubs})
                  </button>
                ` : ''}
              </div>
            ` : ''}
          </div>`;
      }

      html += `
          </div>

          <div style="text-align: center; margin-top: 12px;">
            <button class="combat-btn roll" data-action="submarine-first-strike">
              Continue
            </button>
          </div>
        </div>
      `;
    } else if (phase === 'rolling') {
      if (countLivingUnits(this.combatState.attackers) <= 0) {
        html += `
          <button class="combat-btn next" data-action="end-empty-attack">
            End Battle
          </button>
        `;
      }
    } else if (phase === 'ready') {
      // Show submarine first strike result if just fired
      const { subFirstStrikeRolls, submarineFirstStrikeFired } = this.combatState;
      if (submarineFirstStrikeFired && subFirstStrikeRolls && subFirstStrikeRolls.length > 0) {
        const attackerRolls = subFirstStrikeRolls.filter(r => r.side === 'attacker');
        const defenderRolls = subFirstStrikeRolls.filter(r => r.side === 'defender');
        const attackerHits = attackerRolls.filter(r => r.hit).length;
        const defenderHits = defenderRolls.filter(r => r.hit).length;
        const totalHits = attackerHits + defenderHits;

        html += `
          <div class="sub-strike-result" style="background: rgba(100,149,237,0.15); padding: 10px; border-radius: 6px; margin-bottom: 12px; border-left: 3px solid #6495ED;">
            <div style="font-weight: 600; color: #7ab3ff; margin-bottom: 8px; display: flex; align-items: center; gap: 6px;">
              <span>🔱</span> Round 1 sneak shot
            </div>
            <div style="display: flex; gap: 12px; flex-wrap: wrap;">
              ${attackerRolls.length > 0 ? `
                <div style="flex: 1; min-width: 100px;">
                  <div style="font-size: 11px; color: #4caf50; margin-bottom: 4px;">Attacker Subs</div>
                  <div style="display: flex; gap: 3px; flex-wrap: wrap; margin-bottom: 4px;">
                    ${attackerRolls.map(r => `<span class="die-mini ${r.hit ? 'hit' : 'miss'}">${r.roll}</span>`).join('')}
                  </div>
                  <div style="font-size: 12px; font-weight: 600; color: ${attackerHits > 0 ? '#81c784' : '#666'};">
                    ${attackerHits > 0 ? `${attackerHits} hit${attackerHits > 1 ? 's' : ''}` : 'No hits'}
                  </div>
                </div>
              ` : ''}
              ${defenderRolls.length > 0 ? `
                <div style="flex: 1; min-width: 100px;">
                  <div style="font-size: 11px; color: #f44336; margin-bottom: 4px;">Defender Subs</div>
                  <div style="display: flex; gap: 3px; flex-wrap: wrap; margin-bottom: 4px;">
                    ${defenderRolls.map(r => `<span class="die-mini ${r.hit ? 'hit' : 'miss'}">${r.roll}</span>`).join('')}
                  </div>
                  <div style="font-size: 12px; font-weight: 600; color: ${defenderHits > 0 ? '#81c784' : '#666'};">
                    ${defenderHits > 0 ? `${defenderHits} hit${defenderHits > 1 ? 's' : ''}` : 'No hits'}
                  </div>
                </div>
              ` : ''}
            </div>
            ${totalHits === 0 ? `
              <div style="text-align: center; margin-top: 8px; padding: 6px; background: rgba(0,0,0,0.2); border-radius: 4px; color: #888; font-size: 12px;">
                ✓ No casualties from submarine sneak shot
              </div>
            ` : ''}
          </div>
        `;
      }

      // Check if submarines can submerge during this round
      const { attackerSubsCanSubmerge, defenderSubsCanSubmerge, attackers, defenders } = this.combatState;
      const attackerSubs = attackers.filter(u => u.type === 'submarine').reduce((s, u) => s + u.quantity, 0);
      const defenderSubs = defenders.filter(u => u.type === 'submarine').reduce((s, u) => s + u.quantity, 0);

      // Show submerge option if subs can submerge (no enemy destroyer)
      if ((attackerSubsCanSubmerge && attackerSubs > 0) || (defenderSubsCanSubmerge && defenderSubs > 0)) {
        const alreadyStruck = !!this.combatState.submarineFirstStrikeFired
          && (this.combatState.combatRound || 1) === 1;
        const submergeHint = alreadyStruck
          ? '🚢 Submarines already fired this round. Submerge to leave the battle:'
          : '🚢 Submarines can submerge instead of fighting:';
        html += `<div class="submarine-submerge-options" style="margin-bottom: 10px; padding: 8px; background: rgba(100,149,237,0.1); border-radius: 4px;">`;
        html += `<div style="font-size: 11px; color: #6495ED; margin-bottom: 6px;">${submergeHint}</div>`;
        html += `<div style="display: flex; gap: 8px; flex-wrap: wrap;">`;

        if (attackerSubsCanSubmerge && attackerSubs > 0) {
          html += `<button class="combat-btn submerge small" data-action="submerge-all-subs" data-side="attacker">
            🌊 Submerge Attacking (${attackerSubs})
          </button>`;
        }
        if (defenderSubsCanSubmerge && defenderSubs > 0) {
          html += `<button class="combat-btn submerge small" data-action="submerge-all-subs" data-side="defender">
            🌊 Submerge Defending (${defenderSubs})
          </button>`;
        }

        html += `</div></div>`;
      }

      html += `
        <button class="combat-btn roll" data-action="roll">
          <span class="btn-icon">🎲</span> Roll Dice
        </button>
        <button class="combat-btn auto" data-action="auto-battle">
          <span class="btn-icon">⚡</span> Auto Battle
        </button>
        ${this._retreatButtonHtml()}
      `;
    } else if (phase === 'selectRetreat') {
      // Ships and land units share one destination. Aircraft do not.
      const { retreatOptions } = this.combatState;
      html += `
        <div class="retreat-selection">
          <div class="retreat-header">Select Retreat Destination</div>
          <p class="retreat-air-note">${this._retreatChoiceNote()}</p>
          <div class="retreat-options">
            ${retreatOptions.map(dest => `
              <button class="combat-btn retreat-dest-btn" data-action="confirm-retreat" data-destination="${escapeCombatText(dest)}">
                ${escapeCombatText(dest)}
              </button>
            `).join('')}
          </div>
        </div>
      `;
    } else if (phase === 'selectCasualties') {
      // Validate casualty selection is complete
      const { attackers, defenders, pendingAttackerCasualties, pendingDefenderCasualties,
              selectedAttackerCasualties, selectedDefenderCasualties } = this.combatState;
      const attackerTotal = this._getTotalSelectedCasualties(selectedAttackerCasualties);
      const defenderTotal = this._getTotalSelectedCasualties(selectedDefenderCasualties);
      const effectiveAttacker = this._effectiveCasualtyCount('attacker');
      const effectiveDefender = this._effectiveCasualtyCount('defender');
      const canConfirm = attackerTotal >= effectiveAttacker && defenderTotal >= effectiveDefender;
      html += `
        <button class="combat-btn confirm" data-action="confirm-casualties" ${!canConfirm ? 'disabled' : ''}>
          Confirm Casualties
        </button>
      `;
    } else if (phase === 'airLanding' && !this.onAirLandingRequired) {
      const { airUnitsToLand, selectedLandings } = this.combatState;
      const remaining = remainingAirLandingsToAssign(airUnitsToLand, selectedLandings);
      html += `
        <button class="combat-btn confirm" data-action="confirm-landing" ${remaining > 0 ? 'disabled' : ''}>
          Confirm Landings
        </button>
      `;
    } else if (phase === 'resolved') {
      html += `
        <button class="combat-btn next" data-action="next">
          ${this.gameState.combatQueue.length > 1 ? 'Next Battle' : 'End Combat Phase'}
        </button>
      `;
    }

    html += `</div></div>`;

    this.el.innerHTML = html;
    this._bindEvents();
  }

  _phoneCombatStep(phase) {
    if (this._lastPhoneCombatPhase !== phase) {
      this._phoneCombatStepPin = null;
      this._lastPhoneCombatPhase = phase;
    }
    if (PHONE_COMBAT_STEPS.includes(this._phoneCombatStepPin)) {
      return this._phoneCombatStepPin;
    }
    return resolvePhoneCombatStep(phase);
  }

  _renderPhoneCombatSheet(player, defenderPlayer, phase, winner) {
    const step = this._phoneCombatStep(phase);
    const page = phoneCombatStepIndex(step);
    const compact = shouldCompactPhoneCombatHero({
      viewportHeight: typeof window !== 'undefined' ? window.innerHeight : 0,
    });
    this.el.classList.toggle('phone-combat-compact', compact);
    const chips = PHONE_COMBAT_STEPS.map((id) => {
      const on = id === step;
      const label = id === 'odds' ? 'Odds' : id === 'select' ? 'Select' : 'Resolve';
      return `<button type="button" class="phone-combat-chip${on ? ' is-current' : ''}" data-combat-step="${id}" aria-selected="${on ? 'true' : 'false'}">${label}</button>`;
    }).join('');
    this.el.innerHTML = `
      <div class="phone-combat-sheet">
        <div class="phone-combat-head">
          <div class="phone-combat-head-row">
            <p class="phone-combat-kicker">Battle</p>
            <p class="phone-combat-page">${page} / ${PHONE_COMBAT_STEPS.length}</p>
          </div>
          <h2 class="phone-combat-land">${this.currentTerritory}</h2>
          <div class="phone-combat-steps" role="tablist" aria-label="Battle steps">${chips}</div>
        </div>
        <div class="phone-combat-body">
          ${renderCombatBattleList(this.gameState, { phone: true })}
          ${this._renderPhoneCombatBody(step, player, defenderPlayer, phase, winner, compact)}
        </div>
        <div class="phone-combat-cta">
          ${this._renderPhoneCombatCta(phase)}
        </div>
      </div>`;
    this._bindEvents();
  }

  _renderPhoneCombatBody(step, player, defenderPlayer, phase, winner, compact) {
    if (step === 'select') {
      return this._renderPhoneCombatSelectBody(phase);
    }
    if (step === 'resolve') {
      return this._renderPhoneCombatResolveBody(player, defenderPlayer, phase, winner);
    }
    return this._renderPhoneCombatOddsBody(player, defenderPlayer, phase, winner, compact);
  }

  _renderPhoneCombatOddsBody(player, defenderPlayer, phase, winner, compact) {
    let html = this._renderPhoneCombatSummary(player, defenderPlayer, phase, winner, { compact });
    if (phase === 'aaFire') {
      html += `<p class="phone-combat-blurb">AA guns fire at attacking aircraft (${this._aaHitPhrase()}). Confirm is Fire AA.</p>`;
    } else if (phase === 'bombardment') {
      html += `<p class="phone-combat-blurb">Shore bombardment from adjacent sea. Confirm is Fire Bombardment.</p>`;
    } else if (phase === 'submarineFirstStrike') {
      if (!this.combatState?.attackerSubsHaveFirstStrike && !this.combatState?.defenderSubsHaveFirstStrike) {
        html += `<p class="phone-combat-blurb">Submerge from this page, then Continue.</p>`;
      }
      html += this._renderSubmarineStrikeBody();
    } else if (phase === 'ready') {
      html += `<p class="phone-combat-blurb">Tap your stack already happened. Roll to resolve — dice are this step.</p>`;
    }
    return html;
  }

  _renderPhoneCombatSelectBody(phase) {
    if (phase === 'selectCasualties') {
      const navalReport = this._currentTerritoryIsWater()
        ? renderNavalDiceReport(this.lastRolls)
        : '';
      return `<p class="phone-combat-blurb">Assign hits, then Confirm. This is the only verb that spends them.</p>${navalReport}${this._renderCasualtySelection()}`;
    }
    if (phase === 'selectAACasualties') {
      const { pendingAACasualties, selectedAACasualties } = this.combatState;
      const selectedTotal = this._getTotalSelectedCasualties(selectedAACasualties);
      return `
        <p class="phone-combat-blurb">Assign AA hits, then Confirm.</p>
        <div class="aa-casualty-selection">
          <div class="casualty-group attacker">
            <div class="casualty-header">
              <span class="casualty-title">Select ${pendingAACasualties} Aircraft to Lose (AA Fire)</span>
              <span class="casualty-count ${selectedTotal === pendingAACasualties ? 'complete' : 'incomplete'}">
                ${selectedTotal}/${pendingAACasualties}
              </span>
            </div>
            <div class="casualty-units">${this._renderAACasualtyUnits()}</div>
          </div>
        </div>`;
    }
    if (phase === 'selectBombardmentCasualties') {
      const { pendingBombardmentCasualties, selectedBombardmentCasualties, defenders } = this.combatState;
      const selectedTotal = this._getTotalSelectedCasualties(selectedBombardmentCasualties);
      const maxAvailable = this._getTotalUnits(defenders);
      const effectiveCasualties = Math.min(pendingBombardmentCasualties, maxAvailable);
      const isComplete = selectedTotal === pendingBombardmentCasualties || selectedTotal === maxAvailable;
      return `
        <p class="phone-combat-blurb">Assign bombardment hits, then Confirm.</p>
        <div class="bombardment-casualty-selection">
          <div class="casualty-group defender">
            <div class="casualty-header">
              <span class="casualty-title">Select ${effectiveCasualties} Defender Casualties (Shore Bombardment)</span>
              <span class="casualty-count ${isComplete ? 'complete' : 'incomplete'}">${selectedTotal}/${effectiveCasualties}</span>
            </div>
            <div class="casualty-units">${this._renderBombardmentCasualtyUnits()}</div>
          </div>
        </div>`;
    }
    if (phase === 'selectRetreat') {
      const { retreatOptions } = this.combatState;
      return `
        <p class="phone-combat-blurb">Tap one ${this.gameState?.territoryByName?.[this.currentTerritory]?.isWater ? 'sea zone' : 'territory'}. ${this._retreatChoiceNote()}</p>
        <div class="retreat-selection">
          ${(retreatOptions || []).map((dest) => `
            <button class="combat-btn retreat-dest-btn" data-action="confirm-retreat" data-destination="${escapeCombatText(dest)}">${escapeCombatText(dest)}</button>
          `).join('')}
        </div>`;
    }
    if (phase === 'airLanding') {
      return `<p class="phone-combat-blurb">Land each aircraft, then Confirm Landings.</p>${this._renderAirLandingSection()}`;
    }
    return `<p class="phone-combat-blurb">Hits to assign appear here after you roll. Stay on Odds to Roll Dice.</p>`;
  }

  _renderPhoneCombatResolveBody(player, defenderPlayer, phase, winner) {
    if (phase === 'rolling') {
      return `<div class="dice-section"><div class="dice-title">Rolling dice…</div><div class="dice-animation"></div></div>`;
    }
    if (phase === AA_RESULT_PHASE && this.combatState.aaFired && this.combatState.aaResults) {
      const { rolls, hits } = this.combatState.aaResults;
      const defenders = this.combatState.defenders || [];
      const aaOwner = defenders.find((u) => u.type === 'aaGun')?.owner;
      const aaPlayer = this.gameState.getPlayer(aaOwner) || defenderPlayer;
      const losses = this.combatState.selectedAACasualties || {};
      const lossStr = Object.entries(losses)
        .filter(([, n]) => n > 0)
        .map(([type, n]) => `${n}× ${type}`)
        .join(', ');
      return `
        <div class="aa-results">
          <div class="aa-title">${aaPlayer?.name || 'Defender'} AA guns fire</div>
          <div class="aa-result-header">AA Fire Results: ${hits} hit(s)</div>
          <div class="dice-display">
            ${rolls.slice(0, 12).map((r) => `<div class="die ${r.hit ? 'hit' : 'miss'}">${r.roll}</div>`).join('')}
            ${rolls.length > 12 ? `<span class="dice-more">+${rolls.length - 12}</span>` : ''}
          </div>
          <div class="aa-desc">${hits > 0 ? `Aircraft lost: ${lossStr}` : 'No aircraft lost'}</div>
        </div>`;
    }
    if (phase === 'resolved') {
      const { totalAttackerLosses, totalDefenderLosses, initialAttackers, initialDefenders } = this.combatState;
      return `
        <div class="combat-result ${winner}">
          <div class="result-message">
            ${this._renderResolvedResultMessage(player, defenderPlayer, winner)}
          </div>
        </div>
        <div class="battle-summary">
          <div class="battle-summary-header">Battle Summary</div>
          <div class="battle-summary-content">
            <div class="battle-summary-side attacker">
              <div class="summary-side-header" style="color: ${player.color}">${player.name} Losses</div>
              ${this._renderLossSummary(totalAttackerLosses, initialAttackers, player.id)}
            </div>
            <div class="battle-summary-side defender">
              <div class="summary-side-header" style="color: ${defenderPlayer?.color || '#888'}">${defenderPlayer?.name || 'Defender'} Losses</div>
              ${this._renderLossSummary(totalDefenderLosses, initialDefenders, defenderPlayer?.id)}
            </div>
          </div>
        </div>`;
    }
    return `<p class="phone-combat-blurb">Dice and the result land here after you roll.</p>`;
  }

  _renderPhoneCombatCta(phase) {
    if (phase === 'bombardment') {
      return `<button class="combat-btn roll" data-action="fire-bombardment">Confirm: Fire Shore Bombardment</button>`;
    }
    if (phase === 'selectBombardmentCasualties') {
      const { pendingBombardmentCasualties, selectedBombardmentCasualties, defenders } = this.combatState;
      const selectedTotal = this._getTotalSelectedCasualties(selectedBombardmentCasualties);
      const maxAvailable = this._getTotalUnits(defenders);
      const canConfirm = selectedTotal === pendingBombardmentCasualties || selectedTotal === maxAvailable;
      return `<button class="combat-btn confirm" data-action="confirm-bombardment-casualties" ${!canConfirm ? 'disabled' : ''}>Confirm: Take bombardment hits</button>`;
    }
    if (phase === 'aaFire') {
      return `<button class="combat-btn roll" data-action="aa-fire">Confirm: Fire AA</button>`;
    }
    if (phase === AA_RESULT_PHASE) {
      return `<button class="combat-btn confirm" data-action="confirm-aa-results">Confirm: Continue</button>`;
    }
    if (phase === 'selectAACasualties') {
      const { pendingAACasualties, selectedAACasualties } = this.combatState;
      const selectedTotal = this._getTotalSelectedCasualties(selectedAACasualties);
      const canConfirm = selectedTotal === pendingAACasualties;
      return `<button class="combat-btn confirm" data-action="confirm-aa-casualties" ${!canConfirm ? 'disabled' : ''}>Confirm: Take AA hits</button>`;
    }
    if (phase === 'submarineFirstStrike') {
      return `<button class="combat-btn roll" data-action="submarine-first-strike">Confirm: Continue</button>`;
    }
    if (phase === 'ready') {
      return `
        <button class="combat-btn roll" data-action="roll">Confirm: Roll combat</button>
        <div class="phone-combat-cta-secondary">
          <button class="combat-btn auto" data-action="auto-battle">Auto Battle</button>
          ${this._retreatButtonHtml()}
        </div>`;
    }
    if (phase === 'selectCasualties') {
      const { attackers, defenders, pendingAttackerCasualties, pendingDefenderCasualties,
              selectedAttackerCasualties, selectedDefenderCasualties } = this.combatState;
      const attackerTotal = this._getTotalSelectedCasualties(selectedAttackerCasualties);
      const defenderTotal = this._getTotalSelectedCasualties(selectedDefenderCasualties);
      const effectiveAttacker = this._effectiveCasualtyCount('attacker');
      const effectiveDefender = this._effectiveCasualtyCount('defender');
      const canConfirm = attackerTotal >= effectiveAttacker && defenderTotal >= effectiveDefender;
      return `<button class="combat-btn confirm" data-action="confirm-casualties" ${!canConfirm ? 'disabled' : ''}>Confirm: Take hits</button>`;
    }
    if (phase === 'airLanding' && !this.onAirLandingRequired) {
      const { airUnitsToLand, selectedLandings } = this.combatState;
      const remaining = remainingAirLandingsToAssign(airUnitsToLand, selectedLandings);
      return `<button class="combat-btn confirm" data-action="confirm-landing" ${remaining > 0 ? 'disabled' : ''}>Confirm: All Landings</button>`;
    }
    if (phase === 'resolved') {
      return `<button class="combat-btn next" data-action="next">${this.gameState.combatQueue.length > 1 ? 'Confirm: Next Battle' : 'End Phase · Combat'}</button>`;
    }
    if (phase === 'selectRetreat') {
      const sea = !!this.gameState?.territoryByName?.[this.currentTerritory]?.isWater;
      return `<p class="phone-combat-cta-hint">Tap a ${sea ? 'sea zone' : 'land'} above</p>`;
    }
    if (phase === 'rolling') {
      if (countLivingUnits(this.combatState.attackers) <= 0) {
        return `<button class="combat-btn next" data-action="end-empty-attack">End Battle</button>`;
      }
      return `<p class="phone-combat-cta-hint">Rolling…</p>`;
    }
    return '';
  }

  _renderSubmarineStrikeBody() {
    const {
      attackerSubsHaveFirstStrike, defenderSubsHaveFirstStrike,
      attackerSubsCanSubmerge, defenderSubsCanSubmerge,
      attackerSubmergedSubs, defenderSubmergedSubs, attackers, defenders,
    } = this.combatState;
    const attackerSubCount = attackers.filter((u) => u.type === 'submarine').reduce((s, u) => s + u.quantity, 0);
    const defenderSubCount = defenders.filter((u) => u.type === 'submarine').reduce((s, u) => s + u.quantity, 0);
    let html = `<div class="submarine-options phone-combat-sub-options">`;
    if ((attackerSubsHaveFirstStrike || attackerSubsCanSubmerge) && attackerSubCount > 0) {
      const activeSubs = attackerSubCount - attackerSubmergedSubs;
      html += `<div class="sub-option-group">
        <div>Attacking Submarines (${activeSubs} active)</div>
        ${attackerSubsCanSubmerge && activeSubs > 0 ? `
          <button class="combat-btn submerge" data-action="submerge-sub" data-side="attacker">Submerge 1 Sub</button>
          ${activeSubs > 1 ? `<button class="combat-btn submerge" data-action="submerge-all-subs" data-side="attacker">Submerge All (${activeSubs})</button>` : ''}
        ` : ''}
      </div>`;
    }
    if ((attackerSubsHaveFirstStrike && (attackerSubCount - attackerSubmergedSubs) > 0)
      || (defenderSubsHaveFirstStrike && (defenderSubCount - defenderSubmergedSubs) > 0)) {
      html = `<div class="sneak-shot-available">${SNEAK_SHOT_AVAILABLE_LABEL}</div>` + html;
    }
    if ((defenderSubsHaveFirstStrike || defenderSubsCanSubmerge) && defenderSubCount > 0) {
      const activeSubs = defenderSubCount - defenderSubmergedSubs;
      html += `<div class="sub-option-group">
        <div>Defending Submarines (${activeSubs} active)</div>
        ${defenderSubsCanSubmerge && activeSubs > 0 ? `
          <button class="combat-btn submerge" data-action="submerge-sub" data-side="defender">Submerge 1 Sub</button>
          ${activeSubs > 1 ? `<button class="combat-btn submerge" data-action="submerge-all-subs" data-side="defender">Submerge All (${activeSubs})</button>` : ''}
        ` : ''}
      </div>`;
    }
    html += `</div>`;
    return html;
  }

  _renderAirLandingSection() {
    const player = this.gameState.currentPlayer;
    const { airUnitsToLand, selectedLandings, isRetreating } = this.combatState;
    let html = `
      <div class="air-landing-section">
        <div class="air-landing-header">
          <span class="air-landing-title">${isRetreating ? 'Retreat — ' : ''}Air Unit Landing Required</span>
        </div>
        <div class="air-landing-desc">
          ${isRetreating ? 'Aircraft will choose their own landing. ' : ''}Air units must land in a territory that was friendly at the start of your turn.
        </div>`;
    for (const airUnit of airUnitsToLand) {
      const def = this.unitDefs[airUnit.type];
      const imageSrc = player ? getUnitIconPath(airUnit.type, player.id) : null;
      const unitKey = airUnit.id || airUnit.type;
      const selectedDest = selectedLandings[unitKey];
      const hasOptions = airUnit.landingOptions.length > 0;
      const originInfo = this.gameState.airUnitOrigins?.[this.currentTerritory]?.[airUnit.type];
      const totalMovement = def?.movement || 4;
      const distanceTraveled = originInfo?.distance || 0;
      const remainingMovement = Math.max(0, totalMovement - distanceTraveled);
      const sameTypeUnits = airUnitsToLand.filter((u) => u.type === airUnit.type);
      const unitIndex = sameTypeUnits.indexOf(airUnit) + 1;
      const displayName = sameTypeUnits.length > 1
        ? `${airUnit.type} #${unitIndex}`
        : `${airUnit.quantity}× ${airUnit.type}`;
      html += `
        <div class="air-landing-unit ${!hasOptions ? 'no-options' : ''}">
          <div class="air-landing-unit-info">
            ${imageSrc ? `<img src="${imageSrc}" class="air-landing-icon" alt="${airUnit.type}">` : ''}
            <div class="air-landing-unit-details">
              <span class="air-landing-name">${displayName}</span>
              <span class="air-landing-movement">Movement: ${remainingMovement}/${totalMovement} remaining</span>
            </div>
          </div>
          ${hasOptions ? `
            <select class="air-landing-select" data-unit="${unitKey}">
              <option value="">-- Select Landing --</option>
              ${airUnit.landingOptions.map((opt) =>
                `<option value="${opt.territory}" ${selectedDest === opt.territory ? 'selected' : ''}>
                  ${opt.territory} ${opt.isCarrier ? '🚢' : ''} (${opt.distance} away)
                </option>`
              ).join('')}
            </select>
          ` : `<div class="air-landing-crash"><span class="crash-text">${isRetreating ? NO_LEGAL_AIR_LANDING_NOTE : 'No valid landing — unit will crash'}</span></div>`}
        </div>`;
    }
    html += `</div>`;
    return html;
  }

  _renderResolvedResultMessage(player, defenderPlayer, winner) {
    const captured = combatVictoryClaimsCapture({
      winner,
      attackers: this.combatState?.attackers,
      unitDefs: this.unitDefs,
      isWater: this._currentTerritoryIsWater(),
    });
    if (winner === 'attacker' && !captured) return AIR_ONLY_VICTORY_NOTE;
    if (winner === 'attacker') {
      return `<span style="color: ${player.color}">${player.name}</span> captures ${this.currentTerritory}!`;
    }
    return `<span style="color: ${defenderPlayer?.color || '#888'}">${defenderPlayer?.name || 'Defender'}</span> holds ${this.currentTerritory}!`;
  }

  _renderPhoneCombatSummary(attackerPlayer, defenderPlayer, phase, winner, { compact = false } = {}) {
    const { attackers, defenders } = this.combatState;
    const statForSide = (units, side, fallbackOwner) => (type, flags = {}) => {
      const owner = (units || []).find((unit) => unit?.type === type && unit.owner)?.owner || fallbackOwner;
      return boardStatLabel(this.unitDefs, this.gameState, type, side, owner, flags);
    };
    const atk = formatAttackerCombatLine(attackers, {
      enabled: tacticalBombersEnabled(this.gameState?.gameOptions),
      statFor: statForSide(attackers, 'attack', attackerPlayer?.id),
      perGun: artillerySupportPerGun(this.gameState, attackerPlayer?.id),
    }) || 'none';
    const def = formatCombatForceLine(
      defenders,
      formatUnitName,
      statForSide(defenders, 'defense', defenderPlayer?.id),
    ) || 'none';
    const next = resolveCombatNextLine(phase, { winner });
    const hero = formatPhoneCombatHeroOdds({
      attackerWinPercent: this._calculateProbability(),
      territoryName: this.currentTerritory,
      hasAttackers: this._getTotalUnits(attackers) > 0,
      hasDefenders: this._getTotalUnits(defenders) > 0,
      phase,
      winner,
      captured: combatVictoryClaimsCapture({
        winner,
        attackers,
        unitDefs: this.unitDefs,
        isWater: this._currentTerritoryIsWater(),
      }),
    });
    const detail = this.phoneCombatDetailSide;
    const detailUnits = detail === 'defender' ? defenders : attackers;
    const detailName = detail === 'defender'
      ? (defenderPlayer?.name || 'Defender')
      : (attackerPlayer?.name || 'Attacker');
    let detailHtml = '';
    if (detail) {
      const rows = summarizeCombatForce(detailUnits);
      const pairing = detail === 'defender'
        ? { paired: 0 }
        : countPairing(detailUnits, { enabled: tacticalBombersEnabled(this.gameState?.gameOptions) });
      let pairedLeft = pairing.paired;
      let mechLeft = detail === 'defender'
        ? 0
        : artillerySupportState(detailUnits, {
          applyInfantry: true,
          perGun: artillerySupportPerGun(this.gameState, attackerPlayer?.id),
        }).mechSupported;
      const detailLines = [];
      for (const { type, quantity } of rows) {
        const qty = Math.max(0, Number(quantity) || 0);
        if (type === 'tacticalBomber' && pairedLeft > 0) {
          const boosted = Math.min(qty, pairedLeft);
          pairedLeft -= boosted;
          detailLines.push(`${boosted} ${TACTICAL_PAIR_LABEL}`);
          const rest = qty - boosted;
          if (rest > 0) detailLines.push(`${rest} ${formatUnitName(type)}`);
          continue;
        }
        if (type === MECHANIZED_INFANTRY && mechLeft > 0) {
          const boosted = Math.min(qty, mechLeft);
          mechLeft -= boosted;
          detailLines.push(`${boosted} ${MECHANIZED_SUPPORT_LABEL}`);
          const rest = qty - boosted;
          if (rest > 0) detailLines.push(`${rest} ${formatUnitName(type)}`);
          continue;
        }
        detailLines.push(`${qty} ${formatUnitName(type)}`);
      }
      detailHtml = `<div class="phone-combat-detail">
        <div class="phone-combat-detail-title">${detailName}</div>
        ${detailLines.length
          ? detailLines.map((line) => `<div class="phone-combat-detail-row">${line}</div>`).join('')
          : '<div class="phone-combat-detail-row">None left</div>'}
      </div>`;
    }
    return `
      <div class="phone-combat-summary">
        <div class="phone-combat-hero${compact ? ' phone-combat-hero--compact' : ''}" aria-live="polite">
          <div class="phone-combat-hero-pct">${hero.text}</div>
          <div class="phone-combat-hero-label">${hero.label}</div>
        </div>
        <div class="phone-combat-vs">${attackerPlayer?.name || 'Attacker'} vs ${defenderPlayer?.name || 'Defender'}</div>
        <button type="button" class="phone-combat-row${detail === 'attacker' ? ' open' : ''}" data-action="phone-combat-detail" data-side="attacker">
          <span class="phone-combat-row-who">Attack</span>
          <span class="phone-combat-row-mix">${atk}</span>
        </button>
        <button type="button" class="phone-combat-row${detail === 'defender' ? ' open' : ''}" data-action="phone-combat-detail" data-side="defender">
          <span class="phone-combat-row-who">Defend</span>
          <span class="phone-combat-row-mix">${def}</span>
        </button>
        <div class="phone-combat-next">${next}</div>
        ${detailHtml}
      </div>`;
  }

  _renderExpandedForces(attackers, defenders, attackerPlayer, defenderPlayer) {
    // Get dice rolls if available (for inline display)
    const diceRolls = this.lastRolls;
    const showDice = diceRolls && this.combatState.phase === 'selectCasualties';

    // Group dice rolls by unit type if available
    const attackDiceByType = {};
    const defenseDiceByType = {};
    if (showDice) {
      for (const r of diceRolls.attackRolls || []) {
        if (!attackDiceByType[r.unitType]) attackDiceByType[r.unitType] = [];
        attackDiceByType[r.unitType].push(r);
      }
      for (const r of diceRolls.defenseRolls || []) {
        if (!defenseDiceByType[r.unitType]) defenseDiceByType[r.unitType] = [];
        defenseDiceByType[r.unitType].push(r);
      }
    }

    // Helper to render inline dice
    const renderInlineDice = (rolls) => {
      if (!rolls || rolls.length === 0) return '';
      const hits = rolls.filter(r => r.hit).length;
      const round = this.combatState?.combatRound || 1;
      return `
        <div class="inline-dice-group">
          <div class="inline-dice">
            ${rolls.slice(0, 8).map(r => `<span class="die-mini ${r.hit ? 'hit' : 'miss'}">${r.roll}</span>`).join('')}
            ${rolls.length > 8 ? `<span class="dice-overflow">+${rolls.length - 8}</span>` : ''}
          </div>
          <span class="inline-dice-hits ${hits > 0 ? 'has-hits' : ''}">Round ${round}: ${hits} hit${hits !== 1 ? 's' : ''} from ${rolls.length} dice</span>
        </div>
      `;
    };

    // Get all unit types present in either army
    const allUnitTypes = new Set();
    attackers.forEach(u => { if (u.quantity > 0) allUnitTypes.add(u.type); });
    defenders.forEach(u => { if (u.quantity > 0) allUnitTypes.add(u.type); });

    if (allUnitTypes.size === 0) {
      return '<div class="no-units">No units remaining</div>';
    }

    const qtyOf = (list, type) => (list || []).reduce((sum, unit) => (
      unit?.type === type ? sum + (Number(unit.quantity) || 0) : sum
    ), 0);
    const damagedOf = (list, type) => (list || []).reduce((sum, unit) => {
      if (unit?.type !== type) return sum;
      const qty = Math.max(0, Number(unit.quantity) || 0);
      if (qty <= 0) return sum;
      const marked = unit.damaged ? qty : 0;
      return sum + Math.min(qty, Math.max(0, Number(unit.damagedCount) || marked));
    }, 0);
    const damageMark = (n) => (n > 0
      ? `<span class="combat-damage-mark" title="Damaged battleship">${n} damaged</span>`
      : '');

    // Calculate artillery support pairing for attackers.
    // One gun supports one infantry unless Advanced Artillery supports two.
    const attackerArtillery = qtyOf(attackers, 'artillery');
    const attackerInfantry = qtyOf(attackers, 'infantry');
    const attackerOwner = attackerPlayer?.id
      || (attackers || []).find((unit) => unit?.owner)?.owner
      || null;
    const perGun = artillerySupportPerGun(this.gameState, attackerOwner);
    const support = artillerySupportState(attackers, { applyInfantry: true, perGun });
    const pairedCount = support.infantrySupported;
    const extraInfantry = attackerInfantry - pairedCount;
    const gunsForInfantry = perGun > 0 ? Math.min(attackerArtillery, Math.ceil(pairedCount / perGun) || 0) : 0;
    const attackerMech = qtyOf(attackers, MECHANIZED_INFANTRY);
    const pairedMech = support.mechSupported;
    const extraMech = attackerMech - pairedMech;
    // The paired row shows the guns spent on infantry. A gun that only
    // supports mechanized infantry stays on the artillery row, the same
    // as one gun per infantry. Every artillery still appears once.
    const extraArtillery = attackerArtillery - gunsForInfantry;
    const tacPairing = countPairing(attackers, {
      enabled: tacticalBombersEnabled(this.gameState?.gameOptions),
    });
    const pairedTac = tacPairing.paired;

    // Build custom sorted list: paired units first, then other units
    let html = '';

    // Render paired Infantry + Artillery first (if any)
    if (pairedCount > 0) {
      const infantryIcon = attackerPlayer ? getUnitIconPath('infantry', attackerPlayer.id) : null;
      const artilleryIcon = attackerPlayer ? getUnitIconPath('artillery', attackerPlayer.id) : null;
      const infantryDef = this.unitDefs['infantry'];
      const artilleryDef = this.unitDefs['artillery'];

      // Get dice for supported infantry (attack value 2) and artillery
      const supportedInfDice = showDice ? (diceRolls.attackRolls || []).filter(r => r.unitType === 'infantry' && r.attackValue === 2) : [];
      const artilleryDice = showDice ? attackDiceByType['artillery'] || [] : [];
      const pairedDice = [...supportedInfDice, ...artilleryDice];

      html += `
        <div class="combat-unit-row ${showDice ? 'with-dice' : ''}">
          <div class="combat-unit-side attacker ${showDice ? 'with-dice' : ''}">
            ${showDice ? renderInlineDice(pairedDice) : ''}
            <div class="combat-unit-icons paired-icons" style="--player-color: ${attackerPlayer.color}">
              <span class="combat-unit-qty">${pairedCount} + ${gunsForInfantry}</span>
              ${infantryIcon ? `<img src="${infantryIcon}" class="combat-unit-icon" alt="infantry" title="Infantry (supported): Attack ${battleBoardStat({ unitType: 'infantry', side: 'attack', unitDefs: this.unitDefs, owner: attackerPlayer?.id, gameState: this.gameState, supported: true }).value}">` : ''}
              ${artilleryIcon ? `<img src="${artilleryIcon}" class="combat-unit-icon" alt="artillery" title="Artillery: Attack ${battleBoardStat({ unitType: 'artillery', side: 'attack', unitDefs: this.unitDefs, owner: attackerPlayer?.id, gameState: this.gameState }).value}">` : ''}
            </div>
            <span class="combat-unit-stat supported">${boardStatLabel(this.unitDefs, this.gameState, 'infantry', 'attack', attackerPlayer?.id, { supported: true })}</span>
          </div>
          <div class="combat-unit-type">
            <span class="combat-type-name">Inf + Art</span>
          </div>
          <div class="combat-unit-side defender empty"></div>
        </div>`;
    }

    if (pairedTac > 0) {
      const tacIcon = attackerPlayer ? getUnitIconPath('tacticalBomber', attackerPlayer.id) : null;
      const pairedDice = showDice
        ? (diceRolls.attackRolls || []).filter((r) => r.unitType === 'tacticalBomber' && r.attackValue === 4)
        : [];
      html += `
        <div class="combat-unit-row ${showDice ? 'with-dice' : ''}">
          <div class="combat-unit-side attacker ${showDice ? 'with-dice' : ''}">
            ${showDice ? renderInlineDice(pairedDice) : ''}
            <div class="combat-unit-icons" style="--player-color: ${attackerPlayer.color}">
              <span class="combat-unit-qty">${pairedTac}</span>
              ${tacIcon ? `<img src="${tacIcon}" class="combat-unit-icon" alt="Tactical bomber">` : ''}
            </div>
            <span class="combat-unit-stat supported">${boardStatLabel(this.unitDefs, this.gameState, 'tacticalBomber', 'attack', attackerPlayer?.id, { paired: true })}</span>
          </div>
          <div class="combat-unit-type">
            <span class="combat-type-name is-paired">${TACTICAL_PAIR_LABEL}</span>
          </div>
          <div class="combat-unit-side defender empty"></div>
        </div>`;
    }

    if (pairedMech > 0) {
      const mechIcon = attackerPlayer ? getUnitIconPath(MECHANIZED_INFANTRY, attackerPlayer.id) : null;
      const pairedDice = showDice
        ? (diceRolls.attackRolls || []).filter((r) => r.unitType === MECHANIZED_INFANTRY && r.attackValue === 2)
        : [];
      html += `
        <div class="combat-unit-row ${showDice ? 'with-dice' : ''}">
          <div class="combat-unit-side attacker ${showDice ? 'with-dice' : ''}">
            ${showDice ? renderInlineDice(pairedDice) : ''}
            <div class="combat-unit-icons" style="--player-color: ${attackerPlayer.color}">
              <span class="combat-unit-qty">${pairedMech}</span>
              ${mechIcon ? `<img src="${mechIcon}" class="combat-unit-icon" alt="Mechanized infantry">` : ''}
            </div>
            <span class="combat-unit-stat supported">${boardStatLabel(this.unitDefs, this.gameState, MECHANIZED_INFANTRY, 'attack', attackerPlayer?.id, { supported: true })}</span>
          </div>
          <div class="combat-unit-type">
            <span class="combat-type-name is-paired">${MECHANIZED_SUPPORT_LABEL}</span>
          </div>
          <div class="combat-unit-side defender empty"></div>
        </div>`;
    }

    // Sort remaining unit types by attack strength (highest probability on top)
    const sortedTypes = [...allUnitTypes].sort((a, b) => {
      const attackA = this.unitDefs[a]?.attack || 0;
      const attackB = this.unitDefs[b]?.attack || 0;
      // Use attack value as primary sort, cost as secondary (for equal attack)
      if (attackA !== attackB) return attackB - attackA;
      const costA = this.unitDefs[a]?.cost || 0;
      const costB = this.unitDefs[b]?.cost || 0;
      return costB - costA;
    });

    for (const unitType of sortedTypes) {
      const defendQtyCheck = qtyOf(defenders, unitType);

      // Skip infantry and artillery if they're fully paired AND defender doesn't have any
      // Don't skip if defender has these units - they need to be shown
      if (unitType === 'infantry' && extraInfantry <= 0 && pairedCount > 0 && defendQtyCheck === 0) continue;
      if (unitType === 'artillery' && extraArtillery <= 0 && pairedCount > 0 && defendQtyCheck === 0) continue;
      if (unitType === MECHANIZED_INFANTRY && extraMech <= 0 && pairedMech > 0 && defendQtyCheck === 0) continue;
      const def = this.unitDefs[unitType];

      // Get faction-specific icons
      const attackerIcon = attackerPlayer ? getUnitIconPath(unitType, attackerPlayer.id) : null;
      const defenderIcon = defenderPlayer ? getUnitIconPath(unitType, defenderPlayer.id) : null;

      let attackQty = qtyOf(attackers, unitType);
      const defendQty = qtyOf(defenders, unitType);
      const attackDamaged = damagedOf(attackers, unitType);
      const defendDamaged = damagedOf(defenders, unitType);

      // Adjust for unpaired infantry/artillery
      if (unitType === 'infantry' && pairedCount > 0) {
        attackQty = extraInfantry;
      }
      if (unitType === 'artillery' && pairedCount > 0) {
        attackQty = extraArtillery;
      }
      if (unitType === MECHANIZED_INFANTRY && pairedMech > 0) {
        attackQty = extraMech;
      }
      if (unitType === 'tacticalBomber' && pairedTac > 0) {
        attackQty = Math.max(0, attackQty - pairedTac);
      }

      // Get dice for this unit type (excluding paired infantry which was handled above)
      let attackerDice = [];
      let defenderDice = [];
      if (showDice) {
        if (unitType === 'infantry' && pairedCount > 0) {
          // Only unsupported infantry dice (attack value 1)
          attackerDice = (diceRolls.attackRolls || []).filter(r => r.unitType === 'infantry' && r.attackValue === 1);
        } else if (unitType === MECHANIZED_INFANTRY && pairedMech > 0) {
          attackerDice = (diceRolls.attackRolls || []).filter(r => r.unitType === MECHANIZED_INFANTRY && r.attackValue === 1);
        } else if (unitType === 'tacticalBomber' && pairedTac > 0) {
          attackerDice = (diceRolls.attackRolls || []).filter(r => r.unitType === 'tacticalBomber' && r.attackValue !== 4);
        } else if (unitType === 'artillery' && pairedCount > 0) {
          // Artillery dice already shown in paired row
          attackerDice = [];
        } else {
          attackerDice = attackDiceByType[unitType] || [];
        }
        defenderDice = defenseDiceByType[unitType] || [];
      }

      // Build attacker HTML
      let attackerHtml = '';
      if (attackQty > 0) {
        const attackOwner = attackers.find((unit) => unit?.type === unitType)?.owner || attackerPlayer?.id;
        const attackLabel = boardStatLabel(this.unitDefs, this.gameState, unitType, 'attack', attackOwner);

        attackerHtml = `
          <div class="combat-unit-side attacker ${showDice ? 'with-dice' : ''}">
            ${showDice ? renderInlineDice(attackerDice) : ''}
            <div class="combat-unit-icons" style="--player-color: ${attackerPlayer.color}">
              <span class="combat-unit-qty">${attackQty}</span>
              ${damageMark(attackDamaged)}
              ${attackerIcon ? `<img src="${attackerIcon}" class="combat-unit-icon${attackDamaged ? ' is-damaged' : ''}${unitType === GARRISON ? ' is-garrison' : ''}" alt="${unitType === GARRISON ? formatUnitName(unitType) : unitType}" title="${unitStatTitle(this.unitDefs, this.gameState, unitType, attackOwner)}">` : ''}
            </div>
            <span class="combat-unit-stat">${attackLabel}</span>
          </div>`;
      } else {
        attackerHtml = `<div class="combat-unit-side attacker empty"></div>`;
      }

      // Only show row if there are units on either side
      if (attackQty > 0 || defendQty > 0) {
        const rowLabel = unitType === 'infantry' && pairedCount > 0 && extraInfantry > 0 ? ' (unpaired)' : '';
        const artilleryLabel = unitType === 'artillery' && pairedCount > 0 && extraArtillery > 0 ? ' (unpaired)' : '';
        const mechLabel = unitType === MECHANIZED_INFANTRY && pairedMech > 0 && extraMech > 0 ? ' (unpaired)' : '';
        const typeLabel = unitType === MECHANIZED_INFANTRY || unitType === GARRISON
          ? formatUnitName(unitType)
          : unitType;

        html += `
          <div class="combat-unit-row ${showDice ? 'with-dice' : ''}">
            ${attackerHtml}
            <div class="combat-unit-type">
              <span class="combat-type-name">${typeLabel}${rowLabel}${artilleryLabel}${mechLabel}</span>
            </div>
            <div class="combat-unit-side defender ${defendQty > 0 ? '' : 'empty'} ${showDice ? 'with-dice' : ''}">
              ${defendQty > 0 ? `
                <span class="combat-unit-stat">${boardStatLabel(this.unitDefs, this.gameState, unitType, 'defense', defenders.find((unit) => unit?.type === unitType)?.owner || defenderPlayer?.id)}</span>
                <div class="combat-unit-icons" style="--player-color: ${defenderPlayer?.color || '#888'}">
                  ${defenderIcon ? `<img src="${defenderIcon}" class="combat-unit-icon${defendDamaged ? ' is-damaged' : ''}${unitType === GARRISON ? ' is-garrison' : ''}" alt="${unitType === GARRISON ? formatUnitName(unitType) : unitType}" title="${unitStatTitle(this.unitDefs, this.gameState, unitType, defenders.find((unit) => unit?.type === unitType)?.owner || defenderPlayer?.id)}">` : ''}
                  <span class="combat-unit-qty">${defendQty}</span>
                  ${damageMark(defendDamaged)}
                </div>
                ${showDice ? renderInlineDice(defenderDice) : ''}
              ` : ''}
            </div>
          </div>
        `;
      }
    }

    return html || '<div class="no-units">No units remaining</div>';
  }

  // Render compact hits summary below forces (dice are inline above)
  _renderHitsSummary() {
    if (!this.lastRolls) return '';

    const { attackHits, defenseHits } = this.lastRolls;
    const player = this.gameState.currentPlayer;
    const defenderOwner = this.combatState.defenders[0]?.owner;
    const defenderPlayer = this.gameState.getPlayer(defenderOwner);

    return `
      <div class="hits-summary">
        <div class="hits-side attacker" style="--side-color: ${player.color}">
          <span class="hits-label">${player.name}</span>
          <span class="hits-count ${attackHits > 0 ? 'has-hits' : ''}">${attackHits} hit${attackHits !== 1 ? 's' : ''}</span>
        </div>
        <div class="hits-divider">vs</div>
        <div class="hits-side defender" style="--side-color: ${defenderPlayer?.color || '#888'}">
          <span class="hits-count ${defenseHits > 0 ? 'has-hits' : ''}">${defenseHits} hit${defenseHits !== 1 ? 's' : ''}</span>
          <span class="hits-label">${defenderPlayer?.name || 'Defender'}</span>
        </div>
      </div>
    `;
  }

  // Render phase progress indicator
  _renderPhaseIndicator(currentPhase) {
    // Check if this is an amphibious assault
    const isAmphibious = this.gameState.hasAmphibiousAssault(this.currentTerritory);

    // Define the possible phases in order
    const phases = [
      { id: 'amphibious', label: 'Amphibious', icon: '🚢' },
      { id: 'bombardment', label: 'Bombardment', icon: '⚓' },
      { id: 'aaFire', label: 'AA Fire', icon: '🎯' },
      { id: 'submarineFirstStrike', label: 'Sneak Shot', icon: '🔱' },
      { id: 'ready', label: 'Combat', icon: '⚔️' },
      { id: 'selectCasualties', label: 'Casualties', icon: '💀' },
      { id: 'resolved', label: 'Result', icon: '🏆' },
    ];

    // Find which phases are active in this battle
    const { bombardmentRolls, hasAA, hasSubmarineFirstStrike } = this.combatState;
    const activePhases = phases.filter(p => {
      if (p.id === 'amphibious') return isAmphibious;
      if (p.id === 'bombardment') return bombardmentRolls?.length > 0;
      if (p.id === 'aaFire' || p.id === 'selectAACasualties' || p.id === AA_RESULT_PHASE) return hasAA;
      if (p.id === 'submarineFirstStrike') return hasSubmarineFirstStrike;
      return true;
    });

    // Map current phase to display phase
    let displayPhase = currentPhase;
    if (currentPhase === 'selectBombardmentCasualties') displayPhase = 'bombardment';
    if (currentPhase === 'selectAACasualties' || currentPhase === AA_RESULT_PHASE) displayPhase = 'aaFire';

    const currentIdx = activePhases.findIndex(p => p.id === displayPhase);

    return `
      <div class="combat-phase-indicator">
        ${activePhases.map((p, i) => {
          const isComplete = i < currentIdx;
          const isCurrent = i === currentIdx;
          return `
            <div class="phase-step ${isComplete ? 'complete' : ''} ${isCurrent ? 'current' : ''}">
              <span class="phase-icon">${p.icon}</span>
              <span class="phase-label">${p.label}</span>
            </div>
          `;
        }).join('<span class="phase-connector">›</span>')}
      </div>
    `;
  }

  _renderLossSummary(losses, initialForces, playerId) {
    const lossEntries = Object.entries(losses || {});

    if (lossEntries.length === 0) {
      return '<div class="summary-no-losses">✓ No losses</div>';
    }

    // Sort by unit cost (most expensive first)
    lossEntries.sort((a, b) => {
      const costA = this.unitDefs[a[0]]?.cost || 0;
      const costB = this.unitDefs[b[0]]?.cost || 0;
      return costB - costA;
    });

    // Calculate total IPC value lost
    const totalIpcLost = lossEntries.reduce((sum, [type, count]) => {
      const cost = this.unitDefs[type]?.cost || 0;
      return sum + (cost * count);
    }, 0);

    // Visual icon-based display with crossed-out icons
    let html = '<div class="summary-losses-visual">';
    for (const [type, count] of lossEntries) {
      const imageSrc = playerId ? getUnitIconPath(type, playerId) : null;

      html += `
        <div class="summary-loss-unit">
          <div class="loss-icon-wrapper">
            ${imageSrc ? `<img src="${imageSrc}" class="summary-loss-icon crossed" alt="${type}">` : ''}
            <span class="loss-x">✕</span>
          </div>
          <span class="loss-count">×${count}</span>
        </div>
      `;
    }
    html += '</div>';
    html += `<div class="summary-ipc-badge">-${totalIpcLost} IPCs</div>`;

    return html;
  }

  _renderForceUnits(units, side) {
    if (units.length === 0 || this._getTotalUnits(units) === 0) {
      return '<div class="no-units">No units remaining</div>';
    }

    return units.filter(u => u.quantity > 0).map(u => {
      const def = this.unitDefs[u.type];
      const imageSrc = def?.image ? `assets/units/${def.image}` : null;
      const boardSide = side === 'attacker' ? 'attack' : 'defense';
      const stat = battleBoardStat({
        unitType: u.type,
        side: boardSide,
        unitDefs: this.unitDefs,
        owner: u.owner,
        gameState: this.gameState,
      });
      const shown = stat.dice > 1 ? `${stat.value}×${stat.dice}` : String(stat.value || 0);
      const hitRange = stat.value > 0 ? (stat.value === 1 ? '1' : `1-${stat.value}`) : '-';

      return `
        <div class="combat-unit">
          ${imageSrc ? `<img src="${imageSrc}" class="combat-unit-icon" alt="${u.type}" title="${u.type}: ${unitStatTitle(this.unitDefs, this.gameState, u.type, u.owner)}, Cost ${def?.cost || 0}">` : ''}
          <span class="combat-unit-qty">×${u.quantity}</span>
          <span class="combat-unit-name">${u.type}</span>
          <span class="combat-unit-stat" title="Hits on ${hitRange}">
            ${side === 'attacker' ? '⚔' : '🛡'}${shown}
          </span>
        </div>
      `;
    }).join('');
  }

  _renderDiceResults() {
    const { attackRolls, defenseRolls, attackHits, defenseHits } = this.lastRolls;
    const player = this.gameState.currentPlayer;
    const defenderOwner = this.combatState.defenders[0]?.owner;
    const defenderPlayer = this.gameState.getPlayer(defenderOwner);

    // Group rolls by unit type
    const groupRolls = (rolls) => {
      const groups = {};
      for (const r of rolls) {
        const key = r.unitType;
        if (!groups[key]) {
          groups[key] = { rolls: [], hits: 0, unitType: r.unitType };
        }
        groups[key].rolls.push(r);
        if (r.hit) groups[key].hits++;
      }
      return groups;
    };

    const attackGroups = groupRolls(attackRolls);
    const defenseGroups = groupRolls(defenseRolls);

    // Render dice for a side
    const renderSideDice = (groups, playerId, totalHits, isAttacker) => {
      const entries = Object.entries(groups);
      if (entries.length === 0) return '<div class="dice-side-empty">No dice</div>';

      return entries.map(([unitType, data]) => {
        const imageSrc = playerId ? getUnitIconPath(unitType, playerId) : null;
        return `
          <div class="dice-unit-row">
            <div class="dice-unit-info">
              ${imageSrc ? `<img src="${imageSrc}" class="dice-unit-icon${unitType === GARRISON ? ' is-garrison' : ''}" alt="${unitType === GARRISON ? formatUnitName(unitType) : unitType}">` : ''}
              <span class="dice-unit-name">${unitType === GARRISON ? formatUnitName(unitType) : unitType}</span>
            </div>
            <div class="dice-unit-dice">
              ${data.rolls.slice(0, 6).map(r => `<span class="die-inline ${r.hit ? 'hit' : 'miss'}">${r.roll}</span>`).join('')}
              ${data.rolls.length > 6 ? `<span class="dice-more-inline">+${data.rolls.length - 6}</span>` : ''}
            </div>
            <div class="dice-unit-result ${data.hits > 0 ? 'has-hits' : ''}">
              ${data.hits}/${data.rolls.length}
            </div>
          </div>
        `;
      }).join('');
    };

    return `
      <div class="dice-results-split">
        <div class="dice-side attacker">
          <div class="dice-side-header" style="color: ${player.color}">
            <span class="dice-side-label">⚔ ${player.name} (Attacker)</span>
            <span class="dice-side-total">${attackHits} hits</span>
          </div>
          <div class="dice-side-content">
            ${renderSideDice(attackGroups, player.id, attackHits, true)}
          </div>
        </div>
        <div class="dice-side defender">
          <div class="dice-side-header" style="color: ${defenderPlayer?.color || '#888'}">
            <span class="dice-side-label">🛡 ${defenderPlayer?.name || 'Defender'}</span>
            <span class="dice-side-total">${defenseHits} hits</span>
          </div>
          <div class="dice-side-content">
            ${renderSideDice(defenseGroups, defenderPlayer?.id, defenseHits, false)}
          </div>
        </div>
      </div>
    `;
  }

  _renderCasualtySelection() {
    const {
      attackers, defenders,
      pendingAttackerCasualties, pendingDefenderCasualties,
      selectedAttackerCasualties, selectedDefenderCasualties
    } = this.combatState;

    const player = this.gameState.currentPlayer;
    const defenderOwner = defenders[0]?.owner;
    const defenderPlayer = this.gameState.getPlayer(defenderOwner);

    const attackerTotal = this._getTotalSelectedCasualties(selectedAttackerCasualties);
    const defenderTotal = this._getTotalSelectedCasualties(selectedDefenderCasualties);

    // Effective casualties omit air hits that can only land on subs.
    const effectiveAttackerCasualties = this._effectiveCasualtyCount('attacker');
    const effectiveDefenderCasualties = this._effectiveCasualtyCount('defender');

    // Calculate wasted hits
    const attackerWasted = Math.max(0, pendingDefenderCasualties - effectiveDefenderCasualties);
    const defenderWasted = Math.max(0, pendingAttackerCasualties - effectiveAttackerCasualties);
    const airHitsWasted = this._airHitsWasted('attacker') || this._airHitsWasted('defender');

    const attackerComplete = attackerTotal >= effectiveAttackerCasualties;
    const defenderComplete = defenderTotal >= effectiveDefenderCasualties;

    let html = '';
    if (airHitsWasted) {
      html += `<p class="casualty-air-sub-hint">${AIR_CANNOT_HIT_SUBS_HINT}</p>`;
    }
    html += `<div class="casualty-selection-split">`;

    // Attacker side (left)
    html += `
      <div class="casualty-side attacker">
        <div class="casualty-side-header" style="border-color: ${player.color}">
          <span class="casualty-side-label" style="color: ${player.color}">⚔ ${player.name}</span>
          <span class="casualty-side-role">(Attacker)</span>
        </div>
        ${pendingAttackerCasualties > 0 ? `
          <div class="casualty-hit-counter ${attackerComplete ? 'complete' : 'incomplete'}">
            <span class="hit-counter-label">Round ${this.combatState.combatRound || 1} hits to assign:</span>
            <span class="hit-counter-value">${attackerTotal}</span>
            <span class="hit-counter-sep">of</span>
            <span class="hit-counter-total">${effectiveAttackerCasualties}</span>
            ${defenderWasted > 0 ? `<span class="hit-counter-wasted">(${defenderWasted} overkill)</span>` : ''}
          </div>
          <div class="casualty-units-compact">
            ${this._renderCasualtyUnits(attackers, selectedAttackerCasualties, 'attacker')}
          </div>
          <div class="casualty-left-with">${this._leftWithLine(attackers, selectedAttackerCasualties)}</div>
        ` : `
          <div class="casualty-none">
            <span class="casualty-none-icon">✓</span>
            <span class="casualty-none-text">No casualties</span>
          </div>
        `}
      </div>
    `;

    // Defender side (right)
    html += `
      <div class="casualty-side defender">
        <div class="casualty-side-header" style="border-color: ${defenderPlayer?.color || '#888'}">
          <span class="casualty-side-label" style="color: ${defenderPlayer?.color || '#888'}">🛡 ${defenderPlayer?.name || 'Defender'}</span>
          <span class="casualty-side-role">(Defender)</span>
        </div>
        ${pendingDefenderCasualties > 0 ? `
          <div class="casualty-hit-counter ${defenderComplete ? 'complete' : 'incomplete'}">
            <span class="hit-counter-label">Round ${this.combatState.combatRound || 1} hits to assign:</span>
            <span class="hit-counter-value">${defenderTotal}</span>
            <span class="hit-counter-sep">of</span>
            <span class="hit-counter-total">${effectiveDefenderCasualties}</span>
            ${attackerWasted > 0 ? `<span class="hit-counter-wasted">(${attackerWasted} overkill)</span>` : ''}
          </div>
          <div class="casualty-units-compact">
            ${this._renderCasualtyUnits(defenders, selectedDefenderCasualties, 'defender')}
          </div>
          <div class="casualty-left-with">${this._leftWithLine(defenders, selectedDefenderCasualties)}</div>
        ` : `
          <div class="casualty-none">
            <span class="casualty-none-icon">✓</span>
            <span class="casualty-none-text">No casualties</span>
          </div>
        `}
      </div>
    `;

    html += `</div>`;
    return html;
  }

  // Calculate max casualties a unit list can absorb (accounting for battleship 2-hit system)
  _getMaxAbsorbableCasualties(units) {
    let max = 0;
    for (const unit of units) {
      if (unit.quantity <= 0) continue;
      // Factories are captured. A transport is not a casualty while any
      // other unit is alive. An undefended transport is removed with no dice.
      if (unit.type === 'factory' || unit.type === 'aaGun') continue;
      if (unit.type === 'transport' && this._sideShieldsTransports(units)) continue;

      if (unit.type === 'battleship') {
        // Battleships can take 2 hits each (1 damage + 1 destroy)
        const undamaged = unit.quantity - (unit.damagedCount || 0);
        const damaged = unit.damagedCount || 0;
        // Undamaged can absorb 2 hits each, damaged can absorb 1 hit each
        max += (undamaged * 2) + damaged;
      } else {
        // Other units absorb 1 hit each
        max += unit.quantity;
      }
    }
    return max;
  }

  _renderCasualtyUnits(units, selected, side, readonly = false) {
    // Factories are captured, not destroyed. A transport is hidden while any
    // other unit on that side is still in the battle. Stacks of one type share
    // one row; the count is the sum, which is what apply spends.
    let html = '';
    const concealTransports = typeof this._sideShieldsTransports === 'function'
      ? this._sideShieldsTransports(units)
      : sideHasNonTransportUnit(units);
    const living = (units || []).filter((u) => (
      (Number(u.quantity) || 0) > 0
      && u.type !== 'factory'
      && u.type !== 'aaGun'
      && !(concealTransports && u.type === 'transport')
    ));
    const rows = [];
    const seen = new Set();
    for (const unit of living) {
      if (seen.has(unit.type)) continue;
      seen.add(unit.type);
      const stacks = living.filter((row) => row.type === unit.type);
      const owners = [];
      for (const stack of stacks) {
        if (!owners.includes(stack.owner)) owners.push(stack.owner);
      }
      const groups = owners.length > 1
        ? owners.map((owner) => stacks.filter((row) => row.owner === owner))
        : [stacks];
      for (const group of groups) {
        const qualify = owners.length > 1 && group[0]?.owner;
        const owner = group[0]?.owner;
        rows.push({
          type: unit.type,
          owner,
          selectKey: qualify ? `${unit.type}@${owner}` : unit.type,
          damageKey: qualify ? `battleship_damage@${owner}` : 'battleship_damage',
          sinkKey: qualify ? `battleship@${owner}` : 'battleship',
          quantity: group.reduce((sum, row) => sum + (Number(row.quantity) || 0), 0),
          damagedCount: group.reduce((sum, row) => sum + Math.min(
            Number(row.quantity) || 0,
            Math.max(0, Number(row.damagedCount) || 0),
          ), 0),
        });
      }
    }

    for (const u of rows) {
      const def = this.unitDefs[u.type];
      const imageSrc = u.owner ? getUnitIconPath(u.type, u.owner) : (def?.image ? `assets/units/${def.image}` : null);

      // One battleship, two ways to spend hits. Not two ships.
      if (u.type === 'battleship') {
        const damagedCount = u.damagedCount || 0;
        const undamagedCount = u.quantity - damagedCount;
        const damageSelected = selected[u.damageKey] || 0;
        const destroySelected = selected[u.sinkKey] || 0;
        const pendingDamage = damageSelected;
        const maxDestroyable = battleshipDestroyCap(damagedCount, undamagedCount, pendingDamage);
        const choiceRow = (key, label, selectedCount, maxCount) => `
            <div class="casualty-unit ${selectedCount > 0 ? 'has-casualties' : ''}">
              <div class="casualty-unit-info">
                <span class="casualty-name">${label}</span>
              </div>
              ${!readonly ? `
                <div class="casualty-controls">
                  <button class="casualty-btn minus" data-side="${side}" data-unit="${key}" ${selectedCount <= 0 ? 'disabled' : ''}>−</button>
                  <span class="casualty-selected">${selectedCount}</span>
                  <button class="casualty-btn plus" data-side="${side}" data-unit="${key}" ${selectedCount >= maxCount ? 'disabled' : ''}>+</button>
                </div>
              ` : `
                <div class="casualty-controls readonly">
                  <span class="casualty-selected">${selectedCount}</span>
                </div>
              `}
            </div>`;
        html += `
          <div class="casualty-unit">
            <div class="casualty-unit-info">
              ${imageSrc ? `<img src="${imageSrc}" class="casualty-icon${(u.damagedCount || 0) > 0 ? ' damaged' : ''}" alt="battleship" title="Battleship">` : ''}
              <span class="casualty-name">Battleship</span>
              <span class="casualty-avail">(${u.quantity})</span>
            </div>
          </div>
        `;
        if (undamagedCount > 0) {
          html += choiceRow(
            u.damageKey,
            'Battleship — take 1 hit (damaged)',
            damageSelected,
            undamagedCount,
          );
        }
        if (damagedCount > 0 || undamagedCount > 0) {
          html += choiceRow(u.sinkKey, 'Battleship — sunk', destroySelected, maxDestroyable);
        }
      } else {
        // Standard units
        const selectedCount = selected[u.selectKey] || 0;
        const garrisonHeld = u.type !== GARRISON && (Number(selected[GARRISON]) || 0) > 0;
        const garrisonLocked = u.type === GARRISON && !garrisonHitAllowed(units, selected);
        const casualtyName = u.type === GARRISON ? formatUnitName(u.type) : u.type;
        html += `
          <div class="casualty-unit ${selectedCount > 0 ? 'has-casualties' : ''}${u.type === GARRISON ? ' is-garrison' : ''}">
            <div class="casualty-unit-info">
              ${imageSrc ? `<img src="${imageSrc}" class="casualty-icon${u.type === GARRISON ? ' is-garrison' : ''}" alt="${casualtyName}" title="${u.type === GARRISON ? 'Garrison: Defense 2. Lost last.' : `${u.type}: ${unitStatTitle(this.unitDefs, this.gameState, u.type, u.owner)}, Cost ${def?.cost || 0}`}">` : ''}
              <span class="casualty-name">${casualtyName}</span>
              <span class="casualty-avail">(${u.quantity})</span>
            </div>
            ${!readonly ? `
              <div class="casualty-controls">
                <button class="casualty-btn minus" data-side="${side}" data-unit="${u.selectKey}" ${selectedCount <= 0 || garrisonHeld ? 'disabled' : ''}>−</button>
                <span class="casualty-selected">${selectedCount}</span>
                <button class="casualty-btn plus" data-side="${side}" data-unit="${u.selectKey}" ${selectedCount >= u.quantity || garrisonLocked || (u.type === 'submarine' && selectedCount >= this._maxLegalSubSelections(side)) ? 'disabled' : ''}>+</button>
              </div>
            ` : `
              <div class="casualty-controls readonly">
                <span class="casualty-selected">${selectedCount}</span>
              </div>
            `}
          </div>
        `;
      }
    }

    return html;
  }

  _renderAACasualtyUnits() {
    const { attackers, selectedAACasualties } = this.combatState;
    // Only show aircraft for AA casualties
    const airUnits = attackers.filter(u => {
      const def = this.unitDefs[u.type];
      return def && def.isAir && u.quantity > 0;
    });

    return airUnits.map(u => {
      const def = this.unitDefs[u.type];
      const imageSrc = u.owner ? getUnitIconPath(u.type, u.owner) : (def?.image ? `assets/units/${def.image}` : null);
      const selectedCount = selectedAACasualties[u.type] || 0;

      return `
        <div class="casualty-unit ${selectedCount > 0 ? 'has-casualties' : ''}">
          <div class="casualty-unit-info">
            ${imageSrc ? `<img src="${imageSrc}" class="casualty-icon" alt="${u.type}" title="${u.type}: ${unitStatTitle(this.unitDefs, this.gameState, u.type, u.owner)}, Cost ${def?.cost || 0}">` : ''}
            <span class="casualty-name">${u.type}</span>
            <span class="casualty-avail">(${u.quantity})</span>
          </div>
          <div class="casualty-controls">
            <button class="casualty-btn minus" data-casualty-type="aa" data-unit="${u.type}" ${selectedCount <= 0 ? 'disabled' : ''}>−</button>
            <span class="casualty-selected">${selectedCount}</span>
            <button class="casualty-btn plus" data-casualty-type="aa" data-unit="${u.type}" ${selectedCount >= u.quantity ? 'disabled' : ''}>+</button>
          </div>
        </div>
      `;
    }).join('');
  }

  _renderBombardmentCasualtyUnits() {
    const { defenders, selectedBombardmentCasualties } = this.combatState;

    // A&A Anniversary: Transports are defenseless and cannot be selected as casualties
    // Factories are captured, not destroyed - exclude from casualties
    return defenders.filter(u => u.quantity > 0 && u.type !== 'transport' && u.type !== 'factory').map(u => {
      const def = this.unitDefs[u.type];
      const imageSrc = u.owner ? getUnitIconPath(u.type, u.owner) : (def?.image ? `assets/units/${def.image}` : null);
      const selectedCount = selectedBombardmentCasualties[u.type] || 0;
      const garrisonHeld = u.type !== GARRISON && (Number(selectedBombardmentCasualties[GARRISON]) || 0) > 0;
      const garrisonLocked = u.type === GARRISON && !garrisonHitAllowed(defenders, selectedBombardmentCasualties);
      const casualtyName = u.type === GARRISON ? formatUnitName(u.type) : u.type;

      return `
        <div class="casualty-unit ${selectedCount > 0 ? 'has-casualties' : ''}${u.type === GARRISON ? ' is-garrison' : ''}">
          <div class="casualty-unit-info">
            ${imageSrc ? `<img src="${imageSrc}" class="casualty-icon${u.type === GARRISON ? ' is-garrison' : ''}" alt="${casualtyName}" title="${u.type === GARRISON ? 'Garrison: Defense 2. Lost last.' : `${u.type}: ${unitStatTitle(this.unitDefs, this.gameState, u.type, u.owner)}, Cost ${def?.cost || 0}`}">` : ''}
            <span class="casualty-name">${casualtyName}</span>
            <span class="casualty-avail">(${u.quantity})</span>
          </div>
          <div class="casualty-controls">
            <button class="casualty-btn minus" data-casualty-type="bombardment" data-unit="${u.type}" ${selectedCount <= 0 || garrisonHeld ? 'disabled' : ''}>−</button>
            <span class="casualty-selected">${selectedCount}</span>
            <button class="casualty-btn plus" data-casualty-type="bombardment" data-unit="${u.type}" ${selectedCount >= u.quantity || garrisonLocked ? 'disabled' : ''}>+</button>
          </div>
        </div>
      `;
    }).join('');
  }

  _bindEvents() {
    // Minimize toggle
    this.el.querySelector('[data-action="toggle-minimize"]')?.addEventListener('click', () => {
      this.isMinimized = !this.isMinimized;
      this.el.classList.toggle('minimized', this.isMinimized);
      this._render();
    });

    this.el.querySelectorAll('[data-action="phone-combat-detail"]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const side = btn.dataset.side;
        this.phoneCombatDetailSide = this.phoneCombatDetailSide === side ? null : side;
        this._render();
      });
    });

    this.el.querySelectorAll('[data-combat-step]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const step = btn.dataset.combatStep;
        if (!PHONE_COMBAT_STEPS.includes(step)) return;
        this._phoneCombatStepPin = step;
        this._render();
      });
    });

    this.el.querySelectorAll('[data-action="pick-battle"]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const territory = btn.dataset.territory;
        if (!territory || btn.disabled || territory === this.currentTerritory) return;
        if (combatSessionLocked(this.gameState.activeCombatSession)) return;
        const picked = this.gameState.moveCombatToFront?.(territory);
        if (picked?.success) this.showNextCombat();
      });
    });

    // Action buttons
    this.el.querySelectorAll('.combat-btn').forEach(btn => {
      btn.addEventListener('click', async () => {
        const action = btn.dataset.action;

        switch (action) {
          case 'fire-bombardment':
            this._fireBombardment();
            break;
          case 'confirm-bombardment-casualties':
            this._applyBombardmentCasualties();
            break;
          case 'aa-fire':
            this._rollAAFire();
            break;
          case 'confirm-aa-results':
            this._confirmAAResults();
            break;
          case 'confirm-aa-casualties':
            this._applyAACasualties();
            break;
          case 'submarine-first-strike':
            this._rollSubmarineFirstStrike();
            break;
          case 'submerge-sub':
            this._submergeSub(btn.dataset.side, 1);
            break;
          case 'submerge-all-subs':
            this._submergeSub(btn.dataset.side, 'all');
            break;
          case 'roll':
            await this._animateDiceRoll();
            break;
          case 'auto-battle':
            await this._autoBattle();
            break;
          case 'retreat':
            this._retreat();
            break;
          case 'confirm-retreat':
            const destination = btn.dataset.destination;
            if (destination) {
              this._executeRetreat(destination);
            }
            break;
          case 'confirm-casualties':
            this._applyCasualties();
            break;
          case 'confirm-landing':
            this._confirmAirLandings();
            break;
          case 'next':
            this._finalizeCombat();
            this._nextCombat();
            break;
          case 'end-empty-attack':
            this._failCloseIfAttackerWiped({ persist: true });
            emitGameEvent('ui', {
              gameState: this.gameState,
              territory: this.currentTerritory,
              payload: { action: 'endBattle', softLockEscape: true },
            });
            this._nextCombat();
            break;
        }
      });
    });

    // Air landing select dropdowns
    this.el.querySelectorAll('.air-landing-select').forEach(select => {
      select.addEventListener('change', () => {
        const unitKey = select.dataset.unit;
        const destination = select.value;
        if (unitKey) this.combatState.selectedLandings[unitKey] = destination;
        this._render();
      });
    });

    // Casualty selection buttons
    this.el.querySelectorAll('.casualty-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        const side = btn.dataset.side;
        const casualtyType = btn.dataset.casualtyType;
        const unitType = btn.dataset.unit;
        const delta = btn.classList.contains('plus') ? 1 : -1;

        if (casualtyType === 'aa') {
          this._adjustAACasualty(unitType, delta);
        } else if (casualtyType === 'bombardment') {
          this._adjustBombardmentCasualty(unitType, delta);
        } else {
          this._adjustCasualty(side, unitType, delta);
        }
      });
    });
  }

  _adjustAACasualty(unitType, delta) {
    const { attackers, pendingAACasualties, selectedAACasualties } = this.combatState;

    // Only aircraft can be AA casualties
    const unit = attackers.find(u => u.type === unitType);
    if (!unit) return;

    const current = selectedAACasualties[unitType] || 0;
    const newValue = Math.max(0, Math.min(unit.quantity, current + delta));

    // Check we don't exceed required casualties
    const currentTotal = this._getTotalSelectedCasualties(selectedAACasualties);
    const newTotal = currentTotal - current + newValue;

    if (newTotal <= pendingAACasualties) {
      selectedAACasualties[unitType] = newValue;
      this._render();
    }
  }

  _adjustBombardmentCasualty(unitType, delta) {
    const { defenders, pendingBombardmentCasualties, selectedBombardmentCasualties } = this.combatState;

    const unit = defenders.find(u => u.type === unitType);
    if (!unit) return;
    if (delta > 0 && unitType === GARRISON && !garrisonHitAllowed(defenders, selectedBombardmentCasualties)) return;
    if (delta < 0 && unitType !== GARRISON && (Number(selectedBombardmentCasualties[GARRISON]) || 0) > 0) return;

    const current = selectedBombardmentCasualties[unitType] || 0;
    const newValue = Math.max(0, Math.min(unit.quantity, current + delta));

    // Check we don't exceed required casualties
    const currentTotal = this._getTotalSelectedCasualties(selectedBombardmentCasualties);
    const newTotal = currentTotal - current + newValue;

    if (newTotal <= pendingBombardmentCasualties) {
      selectedBombardmentCasualties[unitType] = newValue;
      this._render();
    }
  }

  _adjustCasualty(side, unitKey, delta) {
    const at = String(unitKey).indexOf('@');
    const unitType = at > 0 ? unitKey.slice(0, at) : unitKey;
    const owner = at > 0 ? unitKey.slice(at + 1) : null;
    const {
      attackers, defenders,
      pendingAttackerCasualties, pendingDefenderCasualties,
      selectedAttackerCasualties, selectedDefenderCasualties
    } = this.combatState;

    // Determine which side we're adjusting
    const units = side === 'attacker' ? attackers : defenders;
    const pendingCasualties = side === 'attacker' ? pendingAttackerCasualties : pendingDefenderCasualties;
    const selectedCasualties = side === 'attacker' ? selectedAttackerCasualties : selectedDefenderCasualties;
    const stacksOf = (type) => (units || []).filter((u) => (
      u?.type === type
      && (Number(u.quantity) || 0) > 0
      && (owner == null || u.owner === owner)
    ));

    // Special handling for battleship_damage (refers to undamaged battleships taking damage)
    if (unitType === 'battleship_damage') {
      const battleships = stacksOf('battleship');
      if (!battleships.length) return;

      const undamagedCount = battleships.reduce((sum, battleship) => (
        sum + Math.max(0, (Number(battleship.quantity) || 0) - (Number(battleship.damagedCount) || 0))
      ), 0);
      const current = selectedCasualties[unitKey] || 0;
      const newValue = Math.max(0, Math.min(undamagedCount, current + delta));

      // Check we don't exceed required casualties (air hits on subs are not assignable)
      const effectivePending = this._effectiveCasualtyCount(side);
      const currentTotal = this._getTotalSelectedCasualties(selectedCasualties);
      const newTotal = currentTotal - current + newValue;

      if (newTotal <= effectivePending) {
        selectedCasualties[unitKey] = newValue;
        const cap = battleshipDestroyCap(
          battleships.reduce((sum, ship) => sum + (Number(ship.damagedCount) || 0), 0),
          undamagedCount,
          newValue,
        );
        const sinkKey = owner ? `battleship@${owner}` : 'battleship';
        if ((selectedCasualties[sinkKey] || 0) > cap) selectedCasualties[sinkKey] = cap;
        if (side === 'attacker') this.combatState.attackerPicksTouched = true;
        else this.combatState.defenderPicksTouched = true;
        this._render();
      }
      return;
    }

    if (unitType === 'aaGun') return;

    const stacks = stacksOf(unitType);
    if (!stacks.length) return;
    if (unitType === 'transport' && this._sideShieldsTransports(units)) return;
    if (delta > 0 && unitType === GARRISON && !garrisonHitAllowed(units, selectedCasualties)) return;
    if (delta < 0 && unitType !== GARRISON && (Number(selectedCasualties[GARRISON]) || 0) > 0) return;

    // For battleship destruction, account for damage selections across stacks.
    let maxSelectable = stacks.reduce((sum, unit) => sum + (Number(unit.quantity) || 0), 0);
    if (unitType === 'battleship') {
      const damagedCount = stacks.reduce((sum, unit) => sum + (Number(unit.damagedCount) || 0), 0);
      const undamagedCount = maxSelectable - damagedCount;
      const damageKey = owner ? `battleship_damage@${owner}` : 'battleship_damage';
      const pendingDamage = selectedCasualties[damageKey] || 0;
      maxSelectable = battleshipDestroyCap(damagedCount, undamagedCount, pendingDamage);
    }

    const current = selectedCasualties[unitKey] || 0;
    const newValue = Math.max(0, Math.min(maxSelectable, current + delta));
    if (unitType === 'submarine' && newValue > this._maxLegalSubSelections(side)) return;
    if (this.unitDefs?.[unitType]?.isAir && newValue > current) {
      const profile = this._airVsSubProfile(side);
      const subBudget = Math.min(Math.max(0, profile.subHits || 0), pendingCasualties);
      const airCap = Math.max(0, pendingCasualties - subBudget);
      const airNow = Object.entries(selectedCasualties).reduce((sum, [type, count]) => {
        const bare = type.includes('@') ? type.slice(0, type.indexOf('@')) : type;
        return sum + (this.unitDefs?.[bare]?.isAir ? (Number(count) || 0) : 0);
      }, 0);
      if (airNow - current + newValue > airCap) return;
    }

    // Check we don't exceed required casualties (using max absorbable)
    const effectivePending = this._effectiveCasualtyCount(side);
    const currentTotal = this._getTotalSelectedCasualties(selectedCasualties);
    const newTotal = currentTotal - current + newValue;

    if (newTotal <= effectivePending) {
      selectedCasualties[unitKey] = newValue;
      if (side === 'attacker') this.combatState.attackerPicksTouched = true;
      else this.combatState.defenderPicksTouched = true;
      this._render();
    }
  }

  _retreat() {
    // Per A&A rules: Player selects ONE retreat destination for all units
    // Get valid retreat destinations (territories units came from)
    const retreatOptions = this.gameState.getRetreatDestinations(this.currentTerritory);

    if (retreatOptions.length === 0) {
      // No valid retreat - shouldn't happen but handle gracefully
      console.warn('No retreat destinations available');
      return;
    }

    if (retreatOptions.length === 1) {
      // Only one option - retreat there directly
      this._executeRetreat(retreatOptions[0]);
    } else {
      // Multiple options - show selection phase
      this.combatState.phase = 'selectRetreat';
      this.combatState.retreatOptions = retreatOptions;
      this._render();
    }
  }

  _logRetreatLosses() {
    const state = this.combatState;
    const player = this.gameState?.currentPlayer;
    if (!state || !player || !this.gameState?.logCombat) return;
    const countOf = (raw) => Object.values(raw || {}).reduce((sum, n) => sum + (Number(n) || 0), 0);
    const attackerLosses = state.totalAttackerLosses || {};
    const defenderLosses = state.totalDefenderLosses || {};
    const extra = state.extraDefenderLosses || {};
    const extraCount = Object.values(extra).reduce((sum, row) => sum + countOf(row), 0);
    if (countOf(attackerLosses) + countOf(defenderLosses) + extraCount <= 0) return;
    const defenderId = this._battleDefenderSeat();
    const defenderPlayer = this.gameState.getPlayer?.(defenderId);
    this.gameState.logCombat({
      territory: this.currentTerritory,
      attacker: player.name,
      defender: defenderPlayer?.name || this.gameState.getPlayer?.(defenderId)?.name || 'Unknown',
      attackerId: player.id,
      defenderId,
      winner: 'defender',
      attackerLosses,
      defenderLosses,
      attackerForce: this._forceMap(state.initialAttackers),
      defenderForce: this._forceMap(state.initialDefenders),
    });
    for (const [owner, losses] of Object.entries(extra)) {
      if (!owner || owner === player.id || owner === defenderId) continue;
      const copy = {};
      for (const [type, n] of Object.entries(losses || {})) {
        if ((Number(n) || 0) > 0) copy[type] = Number(n);
      }
      if (!Object.keys(copy).length) continue;
      this.gameState.logCombat({
        territory: this.currentTerritory,
        attacker: player.name,
        defender: this.gameState.getPlayer?.(owner)?.name || owner,
        attackerId: player.id,
        defenderId: owner,
        winner: 'defender',
        attackerLosses: {},
        defenderLosses: copy,
      });
    }
  }

  _executeRetreat(destination) {
    this.combatState.isRetreating = true;
    this._logRetreatLosses();

    // Ships and land units share the destination. Aircraft stay on the
    // hex and land during non-combat.
    const retreatResult = this.gameState.retreatToTerritory(this.currentTerritory, destination);
    if (!retreatResult.success) {
      console.warn('Retreat failed:', retreatResult.error);
    } else if (
      this.actionLog?.log
      && this.gameState.territoryByName?.[this.currentTerritory]?.isWater
    ) {
      const who = this.gameState.currentPlayer;
      this.actionLog.log('retreat', {
        message: `${who?.name || 'Attacker'} retreats from ${this.currentTerritory} to ${destination}`,
        from: this.currentTerritory,
        to: destination,
        color: who?.color,
      });
    }

    if (this.gameState.currentPlayer?.isAI) {
      this.gameState.combatQueue = this.gameState.combatQueue.filter(t => t !== this.currentTerritory);
      this.gameState._notify();
      this._nextCombat();
      return;
    }

    // Check for air landing BEFORE removing from queue
    this._checkAirLanding();

    // If air landing is required, render and wait for confirmation.
    // The panel path already opened the one landing prompt.
    if (this.combatState.phase === 'airLanding') {
      if (!this.onAirLandingRequired) this._render();
    } else {
      // No air units to land - remove from combat queue and proceed
      this.gameState.combatQueue = this.gameState.combatQueue.filter(t => t !== this.currentTerritory);
      this.gameState._notify();
      this._nextCombat();
    }
  }

  _nextCombat() {
    this.hide();
    if (this.hasCombats()) return;

    if (this.onAllCombatsResolved) {
      this.onAllCombatsResolved();
    }

    if (this.onCombatComplete) {
      this.onCombatComplete();
    }
  }
}

function escapeCombatText(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

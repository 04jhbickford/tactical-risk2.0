// Conduct Combat end-phase readiness. The green End Phase button, the
// click handler, and nextPhase share this gate so a finished fight
// cannot look ready while the click is swallowed.

import { territoryCombatAlreadyResolved, combatSessionLocked } from './combatUnits.js';
import { captureIfAttackerHolds } from './combatFinalize.js';

function unitsAt(gameState, name) {
  return gameState?.getUnitsAt?.(name) || gameState?.units?.[name] || [];
}

function liveRaidAt(gameState, name, playerId) {
  return (gameState?.units?.[name] || []).some((unit) => (
    unit
    && unit.owner === playerId
    && unit.raid === true
    && unit.type === 'bomber'
    && (Number(unit.quantity) || 0) > 0
  ));
}

// Drop queue rows whose fight is already over, leftover raids with no
// raider, and a combat session whose territory is no longer a live battle.
// Real unresolved battles stay queued.
export function healConductCombatState(gameState, { unitDefs = {} } = {}) {
  const empty = { pruned: [], raids: [], clearedSession: false };
  if (!gameState || gameState.turnPhase !== 'combat') return empty;

  const playerId = gameState.currentPlayer?.id;
  const areAllies = (a, b) => !!gameState.areAllies?.(a, b);
  const pruned = [];
  const kept = [];

  for (const name of gameState.combatQueue || []) {
    if (!name) continue;
    const units = unitsAt(gameState, name);
    if (playerId && territoryCombatAlreadyResolved(units, playerId, areAllies)) {
      captureIfAttackerHolds(gameState, name, { playerId, unitDefs });
      pruned.push(name);
      continue;
    }
    kept.push(name);
  }
  gameState.combatQueue = kept;

  const raids = [];
  const raidKept = [];
  for (const name of gameState.raidQueue || []) {
    if (!name || !liveRaidAt(gameState, name, playerId)) {
      if (name) raids.push(name);
      continue;
    }
    raidKept.push(name);
  }
  gameState.raidQueue = raidKept;

  let clearedSession = false;
  const session = gameState.activeCombatSession;
  if (session?.territory) {
    const stillQueued = (gameState.combatQueue || []).includes(session.territory);
    const units = unitsAt(gameState, session.territory);
    const resolved = playerId && territoryCombatAlreadyResolved(units, playerId, areAllies);
    if (!stillQueued || resolved) {
      gameState.activeCombatSession = null;
      clearedSession = true;
    }
  }

  return { pruned, raids, clearedSession };
}

export function conductCombatHasUnresolved(gameState) {
  return ((gameState?.combatQueue?.length || 0) + (gameState?.raidQueue?.length || 0)) > 0;
}

// A locked session still on a live queued fight means casualty / retreat /
// landing work remains. A stale session after the fight ended does not.
export function pendingCombatResolutionBlocks(gameState) {
  const session = gameState?.activeCombatSession;
  if (!combatSessionLocked(session) || !session?.territory) return false;
  if (!(gameState?.combatQueue || []).includes(session.territory)) return false;
  const playerId = gameState.currentPlayer?.id;
  if (!playerId) return true;
  const areAllies = (a, b) => !!gameState.areAllies?.(a, b);
  return !territoryCombatAlreadyResolved(unitsAt(gameState, session.territory), playerId, areAllies);
}

// Shared click / readiness check. Cash-in only holds Purchase.
export function phaseAdvanceClickBlocked(gameState, { heal = true, unitDefs = {} } = {}) {
  if (!gameState) return true;
  if (gameState.turnPhase === 'combat') {
    if (heal) healConductCombatState(gameState, { unitDefs });
    if (conductCombatHasUnresolved(gameState)) return true;
    if (pendingCombatResolutionBlocks(gameState)) return true;
  }
  if (gameState.turnPhase === 'purchase' && gameState.mustCashRiskCards?.()) return true;
  if (gameState.mustPickTech?.()) return true;
  if (gameState.turnPhase === 'develop_tech' && gameState.mustRollTechDice?.()) return true;
  return false;
}

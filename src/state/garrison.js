// Optional garrison. Off until the host turns it on. Schema stays 11:
// the flag is one more boolean on the existing gameOptions object, and the
// unit is one more stack in the territory unit list.

export const GARRISON = 'garrison';

export function garrisonsEnabled(gameOptions) {
  return gameOptions?.garrisons === true;
}

export function livingGarrisonCount(units) {
  return (units || []).reduce((sum, unit) => {
    if (unit?.type !== GARRISON) return sum;
    return sum + Math.max(0, Number(unit.quantity) || 0);
  }, 0);
}

/**
 * New games set this. An in-progress save that omits it keeps the old
 * end-of-turn respawn and does not receive the purchase grant.
 */
export function garrisonGrantRules(gameOptions) {
  return gameOptions?.garrisonGrant === true;
}

function ownedCapital(gameState, playerId) {
  if (!playerId) return null;
  const capital = gameState?.playerState?.[playerId]?.capitalTerritory;
  if (!capital) return null;
  if (gameState.getOwner?.(capital) !== playerId) return null;
  return capital;
}

function addGarrison(gameState, playerId, quantity) {
  if (!garrisonsEnabled(gameState?.gameOptions)) return false;
  const amount = Math.max(0, Number(quantity) || 0);
  if (amount <= 0) return false;
  const capital = ownedCapital(gameState, playerId);
  if (!capital) return false;
  let units = gameState.units?.[capital];
  if (!Array.isArray(units)) {
    units = [];
    gameState.units[capital] = units;
  }
  const row = units.find((unit) => unit?.type === GARRISON && unit.owner === playerId);
  if (row) row.quantity = (Number(row.quantity) || 0) + amount;
  else units.push({ type: GARRISON, quantity: amount, owner: playerId });
  return true;
}

/**
 * One free garrison on this player's original capital, and only there.
 * Old games only: skipped when the option is off, the capital is not
 * theirs, a garrison is already there, or the new grant schedule is on.
 */
export function respawnOriginalGarrison(gameState, playerId) {
  if (garrisonGrantRules(gameState?.gameOptions)) return false;
  if (!garrisonsEnabled(gameState?.gameOptions)) return false;
  if (!ownedCapital(gameState, playerId)) return false;
  const capital = gameState.playerState[playerId].capitalTerritory;
  const units = gameState.units?.[capital] || [];
  if (livingGarrisonCount(units) > 0) return false;
  return addGarrison(gameState, playerId, 1);
}

/** Capital selection. New games place one. Old games still respawn if missing. */
export function grantInitialGarrison(gameState, playerId) {
  if (!garrisonsEnabled(gameState?.gameOptions)) return false;
  if (garrisonGrantRules(gameState?.gameOptions)) return addGarrison(gameState, playerId, 1);
  return respawnOriginalGarrison(gameState, playerId);
}

/**
 * Start of Purchase, round 2 and after. One more free garrison on the
 * capital the player still holds. Round 1 does not grant. A lost capital
 * does not grant. Old games do not grant.
 */
export function grantPurchaseGarrison(gameState, playerId) {
  if (!garrisonGrantRules(gameState?.gameOptions)) return false;
  if ((Number(gameState?.round) || 1) < 2) return false;
  return addGarrison(gameState, playerId, 1);
}

/**
 * A garrison hit is legal only when every other casualty on that side is
 * already selected. Factories are captured. Transports follow their own
 * escort rule and are not a second lock.
 */
function pickedOfType(picked, type) {
  let n = Number(picked[type]) || 0;
  const prefix = `${type}@`;
  for (const [key, value] of Object.entries(picked)) {
    if (key.startsWith(prefix)) n += Number(value) || 0;
  }
  return n;
}

export function garrisonHitAllowed(units, selected = {}) {
  const picked = selected || {};
  const byType = new Map();
  for (const unit of units || []) {
    if (!unit || unit.type === GARRISON || unit.type === 'factory' || unit.type === 'transport' || unit.type === 'aaGun') continue;   // an AA gun is never a casualty (unified.61), so it never has to go first
    const qty = Math.max(0, Number(unit.quantity) || 0);
    if (qty <= 0) continue;
    byType.set(unit.type, (byType.get(unit.type) || 0) + qty);
  }
  for (const [type, qty] of byType) {
    if (pickedOfType(picked, type) < qty) return false;
  }
  return true;
}

/** Drop a garrison pick that would die before the other units. */
export function clampGarrisonSelection(units, selected) {
  if (!selected || !(Number(selected[GARRISON]) > 0)) return selected;
  if (!garrisonHitAllowed(units, selected)) {
    const next = { ...selected };
    delete next[GARRISON];
    return next;
  }
  const qty = livingGarrisonCount(units);
  if (selected[GARRISON] > qty) return { ...selected, [GARRISON]: qty };
  return selected;
}

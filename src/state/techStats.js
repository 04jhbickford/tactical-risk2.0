// Battle Sphere stat techs. The effect follows the player who owns the
// tech id, so every peer computes the same range, capacity, and support.
// Classic and Expanded games do not research these ids.

export const ADVANCED_NAVAL_RANGE = 'advancedNavalRange';
export const EXPANDED_CARRIERS = 'expandedCarriers';
export const ADVANCED_ARTILLERY = 'advancedArtillery';
export const MOBILE_ARTILLERY = 'mobileArtillery';

export const BATTLE_SPHERE_STAT_TECH = Object.freeze({
  [ADVANCED_NAVAL_RANGE]: Object.freeze({
    name: 'Advanced Naval Range',
    description: 'Naval units move 1 farther',
  }),
  [EXPANDED_CARRIERS]: Object.freeze({
    name: 'Expanded Carriers',
    description: 'Carriers carry 3 aircraft',
  }),
  [ADVANCED_ARTILLERY]: Object.freeze({
    name: 'Advanced Artillery',
    description: 'Each artillery supports two infantry or mechanized infantry on attack',
  }),
  [MOBILE_ARTILLERY]: Object.freeze({
    name: 'Mobile Artillery',
    description: 'Artillery and AA guns move 2',
  }),
});

export function playerHasTech(gameState, playerId, techId) {
  if (!playerId || !techId || !gameState) return false;
  if (typeof gameState.hasTech === 'function') return !!gameState.hasTech(playerId, techId);
  const list = gameState.playerTechs?.[playerId]?.unlockedTechs;
  return Array.isArray(list) && list.includes(techId);
}

// Added on top of the catalog move. Long Range Aircraft stays where it
// already is. Naval +1 and Mobile Artillery (move becomes 2) live here
// so highlight, validation, and the AI call the same number.
export function statTechMoveBonus(gameState, playerId, unitType, def) {
  if (!playerId || !unitType) return 0;
  if (def?.isSea && playerHasTech(gameState, playerId, ADVANCED_NAVAL_RANGE)) return 1;
  if ((unitType === 'artillery' || unitType === 'aaGun')
    && playerHasTech(gameState, playerId, MOBILE_ARTILLERY)) {
    const base = Number(def?.movement) || 0;
    return base < 2 ? 2 - base : 0;
  }
  return 0;
}

export function unitMoveRange(gameState, playerId, unitType, def, fallback = 0) {
  const raw = Number(def?.movement);
  const base = Number.isFinite(raw) && raw > 0 ? raw : (Number(fallback) || 0);
  return base + statTechMoveBonus(gameState, playerId, unitType, def);
}

// Attack support only. One gun supports one infantry or mechanized
// infantry. Advanced Artillery supports two. Defence is unchanged.
export function artillerySupportPerGun(gameState, ownerId) {
  return playerHasTech(gameState, ownerId, ADVANCED_ARTILLERY) ? 2 : 1;
}

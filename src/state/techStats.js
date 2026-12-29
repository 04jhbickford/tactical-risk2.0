// Battle Sphere stat techs. The effect follows the player who owns the
// tech id, so every peer computes the same range, capacity, and support.
// Classic and Expanded games do not research these ids.

export const ADVANCED_NAVAL_RANGE = 'advancedNavalRange';
export const EXPANDED_CARRIERS = 'expandedCarriers';
export const LARGE_TRANSPORTS = 'largeTransports';
export const CRUISER_TRANSPORTS = 'cruiserTransports';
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
  [LARGE_TRANSPORTS]: Object.freeze({
    name: 'Large Transports',
    description: 'Transports carry 3 units if one is infantry',
  }),
  [CRUISER_TRANSPORTS]: Object.freeze({
    name: 'Advanced Cruiser Transports',
    description: 'Each cruiser can now transport 1x ground unit (AA gun, tank, infantry, or artillery), and functions the same as a transport and follows all rules for transports. The cruiser still retains all abilities of a cruiser including shore bombardment, and acting as a combat naval unit. Cruisers now get two bombardment shots in each shore bombardment.',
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

// One slot larger than the classic load, and one extra non-infantry.
// Infantry is the unit type infantry. Mechanized infantry stays non-infantry.
// The resulting set is what matters, not the order the units were loaded.
export function transportCargoLimits(gameState, ownerId) {
  const large = playerHasTech(gameState, ownerId, LARGE_TRANSPORTS);
  return large
    ? { maxUnits: 3, maxNonInfantry: 2 }
    : { maxUnits: 2, maxNonInfantry: 1 };
}

// Transports always. A cruiser only while its owner has Advanced Cruiser Transports.
// Large Transports does not change that cruiser's one slot.
export function isCargoHull(unit, gameState) {
  if (!unit) return false;
  if (unit.type === 'transport') return true;
  return unit.type === 'cruiser' && playerHasTech(gameState, unit.owner, CRUISER_TRANSPORTS);
}

// Cruisers fire one shore-bombardment shot. Advanced Cruiser Transports
// gives each cruiser a second shot at the same attack value. Battleships stay at one.
export function cruiserBombardShots(gameState, ownerId) {
  return playerHasTech(gameState, ownerId, CRUISER_TRANSPORTS) ? 2 : 1;
}

export function bombardShotsForShip(gameState, unit) {
  if (!unit) return 0;
  if (unit.type === 'battleship') return 1;
  if (unit.type === 'cruiser') return cruiserBombardShots(gameState, unit.owner);
  return 0;
}

export function cargoLimitsForHull(gameState, unit) {
  if (unit?.type === 'cruiser') return { maxUnits: 1, maxNonInfantry: 1 };
  return transportCargoLimits(gameState, unit?.owner);
}

// Transports keep their old index. Cruisers follow, so a transport-only
// caller still points at the same hull.
export function orderedCargoHulls(units, playerId, gameState) {
  const transports = [];
  const cruisers = [];
  for (const unit of units || []) {
    if (!unit || unit.owner !== playerId || (Number(unit.quantity) || 0) <= 0) continue;
    if (unit.type === 'transport') transports.push(unit);
    else if (isCargoHull(unit, gameState)) cruisers.push(unit);
  }
  return transports.concat(cruisers);
}

function limitsOnHull(ship, limitsFor) {
  if (ship?.type === 'cruiser') return { maxUnits: 1, maxNonInfantry: 1 };
  return limitsFor(ship?.owner);
}

export function cargoWouldFit(cargo, unitType, limits) {
  const list = Array.isArray(cargo) ? cargo : [];
  let nonInfantry = unitType && unitType !== 'infantry' ? 1 : 0;
  for (const item of list) {
    if (item?.type !== 'infantry') nonInfantry += 1;
  }
  const cap = limits || { maxUnits: 2, maxNonInfantry: 1 };
  return list.length + 1 <= cap.maxUnits && nonInfantry <= cap.maxNonInfantry;
}

export function slotsRemainingForType(cargo, unitType, limits) {
  const trial = (Array.isArray(cargo) ? cargo : []).map((item) => ({ type: item?.type }));
  const cap = limits || { maxUnits: 2, maxNonInfantry: 1 };
  let room = 0;
  while (room < cap.maxUnits && cargoWouldFit(trial, unitType, cap)) {
    trial.push({ type: unitType });
    room += 1;
  }
  return room;
}

// A group keeps shared cargo on the first hull. Later hulls in that stack are empty.
function expandHulls(ship) {
  const count = ship?.id ? 1 : Math.max(0, Number(ship?.quantity) || 0);
  const hulls = [];
  for (let i = 0; i < count; i += 1) {
    const raw = ship.id || i === 0 ? (ship.cargo || []) : [];
    hulls.push(raw.map((item) => item?.type));
  }
  return hulls;
}

// True when some assignment of these units fits the hulls. Non-infantry
// is placed first because infantry can use any slot that remains.
export function cargoSelectionFits(ships, unitTypes, limitsFor) {
  const hulls = [];
  for (const ship of ships || []) {
    const limits = limitsOnHull(ship, limitsFor);
    for (const cargo of expandHulls(ship)) {
      hulls.push({ cargo: cargo.slice(), limits });
    }
  }
  const pending = (unitTypes || []).slice();
  pending.sort((a, b) => (a === 'infantry' ? 1 : 0) - (b === 'infantry' ? 1 : 0));
  for (const type of pending) {
    const hull = hulls.find((row) => cargoWouldFit(
      row.cargo.map((item) => ({ type: item })),
      type,
      row.limits,
    ));
    if (!hull) return false;
    hull.cargo.push(type);
  }
  return true;
}

export function slotsOnTransports(ships, unitType, limitsFor) {
  let slots = 0;
  for (const ship of ships || []) {
    const limits = limitsOnHull(ship, limitsFor);
    for (const cargo of expandHulls(ship)) {
      slots += slotsRemainingForType(cargo.map((type) => ({ type })), unitType, limits);
    }
  }
  return slots;
}

// Shown when Large Transports makes this selection illegal and a transport
// of the owner is the reason the move has nowhere to go.
export function largeTransportRefusal(gameState, fromName, selection, unitDefs, toName = '') {
  const playerId = gameState?.currentPlayer?.id;
  if (!playerHasTech(gameState, playerId, LARGE_TRANSPORTS)) return '';
  const types = [];
  for (const [type, qty] of Object.entries(selection || {})) {
    const def = unitDefs?.[type];
    const n = Math.max(0, Number(qty) || 0);
    if (!def?.isLand || def.isBuilding || n <= 0) continue;
    if (unitDefs?.transport?.canCarry && !unitDefs.transport.canCarry.includes(type)) continue;
    for (let i = 0; i < n; i += 1) types.push(type);
  }
  if (!types.length) return '';
  const seas = [];
  if (toName && gameState.territoryByName?.[toName]?.isWater) seas.push(toName);
  else {
    const links = gameState.getConnections?.(fromName)
      || gameState.territoryByName?.[fromName]?.connections
      || [];
    for (const name of links) {
      if (gameState.territoryByName?.[name]?.isWater) seas.push(name);
    }
  }
  const limitsFor = (ownerId) => transportCargoLimits(gameState, ownerId);
  let saw = false;
  for (const sea of seas) {
    const ships = (gameState.units?.[sea] || []).filter((unit) => (
      unit?.type === 'transport' && unit.owner === playerId && (Number(unit.quantity) || 0) > 0
    ));
    if (!ships.length) continue;
    saw = true;
    if (cargoSelectionFits(ships, types, limitsFor)) return '';
  }
  if (!saw) return '';
  return 'Transports carry 3 units, and one must be infantry';
}

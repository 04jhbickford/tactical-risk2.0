import { EXPANDED_CARRIERS, playerHasTech } from './techStats.js';

// Shared carrier-load eligibility for setup deploy and mobilize.
// A&A: new fighters may sit on a friendly carrier in a sea zone
// adjacent to a factory (mobilize) or an owned coast (setup), up to
// aircraftCapacity. Used by Classic placement/mobilize chrome and
// Experimental deploy/mobilize dests.

export function carrierCapacity(unitDefs, gameState = null, ownerId = null) {
  const cap = Number(unitDefs?.carrier?.aircraftCapacity);
  const base = Number.isFinite(cap) && cap > 0 ? cap : 2;
  if (playerHasTech(gameState, ownerId, EXPANDED_CARRIERS)) return Math.max(base, 3);
  return base;
}

export function carrierCanCarry(unitDefs, unitType) {
  return !!unitDefs?.carrier?.canCarry?.includes(unitType);
}

export function unitsAt(gameState, name) {
  if (!gameState || !name) return [];
  if (typeof gameState.getUnitsAt === 'function') return gameState.getUnitsAt(name) || [];
  return gameState.units?.[name] || [];
}

export function isWaterTerritory(gameState, name) {
  const t = gameState?.territoryByName?.[name];
  return !!(t?.isWater || t?.isSea);
}

export function friendlyCarriersAt(gameState, seaZoneName, playerId) {
  return unitsAt(gameState, seaZoneName)
    .filter((u) => u.type === 'carrier' && u.owner === playerId);
}

// NCM landing and the end-of-phase check. Own carriers and allied carriers.
// Mobilize keeps friendlyCarriersAt (your own hulls only).
export function isLandingCarrier(gameState, carrier, playerId) {
  if (!carrier || carrier.type !== 'carrier' || !playerId) return false;
  if (carrier.owner === playerId) return true;
  if (typeof gameState?.areAllies !== 'function') return false;
  return !!gameState.areAllies(playerId, carrier.owner)
    || !!gameState.areAllies(carrier.owner, playerId);
}

export function landingCarriersAt(gameState, seaZoneName, playerId) {
  return unitsAt(gameState, seaZoneName)
    .filter((unit) => isLandingCarrier(gameState, unit, playerId));
}

export function carrierHullCount(carrier) {
  if (!carrier) return 0;
  if (carrier.id) return 1;
  return Math.max(1, Number(carrier.quantity) || 1);
}

export function carrierOpenSlots(carrier, unitDefs, gameState = null) {
  const aboard = Array.isArray(carrier?.aircraft) ? carrier.aircraft.length : 0;
  const hulls = carrierHullCount(carrier);
  return Math.max(0, carrierCapacity(unitDefs, gameState, carrier?.owner) * hulls - aboard);
}

export function seaZoneCarrierCapacity(gameState, seaZoneName, playerId, unitDefs, unitType = 'fighter', { includeAllies = false } = {}) {
  if (!carrierCanCarry(unitDefs, unitType)) return 0;
  const carriers = includeAllies
    ? landingCarriersAt(gameState, seaZoneName, playerId)
    : friendlyCarriersAt(gameState, seaZoneName, playerId);
  let slots = 0;
  for (const carrier of carriers) {
    slots += carrierOpenSlots(carrier, unitDefs, gameState);
  }
  return slots;
}

export function isFactoryAdjacentSeaZone(gameState, seaZoneName, playerId) {
  const zones = gameState?._getValidNavalPlacementZones?.(playerId);
  if (zones instanceof Set) return zones.has(seaZoneName);
  if (Array.isArray(zones)) return zones.includes(seaZoneName);
  return false;
}

export function canPlaceAirOnCarrierInSeaZone(gameState, seaZoneName, unitType, playerId, unitDefs, {
  requireFactoryAdjacent = false,
} = {}) {
  if (!gameState || !seaZoneName || !unitType || !playerId) return false;
  if (!unitDefs?.[unitType]?.isAir) return false;
  if (!isWaterTerritory(gameState, seaZoneName)) return false;
  if (requireFactoryAdjacent && !isFactoryAdjacentSeaZone(gameState, seaZoneName, playerId)) {
    return false;
  }
  return seaZoneCarrierCapacity(gameState, seaZoneName, playerId, unitDefs, unitType) > 0;
}

export function pendingAirCanLoadInSeaZone(gameState, seaZoneName, pending, playerId, unitDefs) {
  return (pending || []).some((p) => {
    if (!(Number(p.quantity) > 0)) return false;
    if (!unitDefs?.[p.type]?.isAir) return false;
    return canPlaceAirOnCarrierInSeaZone(
      gameState,
      seaZoneName,
      p.type,
      playerId,
      unitDefs,
      { requireFactoryAdjacent: true },
    );
  });
}

export function individualizeCarrier(gameState, carrier) {
  if (!carrier) return carrier;
  if (!carrier.id) {
    const next = (Number(gameState?._shipIdCounter) || 0) + 1;
    if (gameState) gameState._shipIdCounter = next;
    carrier.id = `carrier_${next}`;
    carrier.quantity = 1;
  }
  return carrier;
}

export function loadOneAirOntoCarrier(gameState, seaZoneName, unitType, playerId, unitDefs) {
  if (!carrierCanCarry(unitDefs, unitType)) {
    return { success: false, error: 'No carrier with capacity to hold this aircraft' };
  }
  for (const carrier of friendlyCarriersAt(gameState, seaZoneName, playerId)) {
    if (carrierOpenSlots(carrier, unitDefs, gameState) <= 0) continue;
    individualizeCarrier(gameState, carrier);
    carrier.aircraft = carrier.aircraft || [];
    carrier.aircraft.push({ type: unitType, owner: playerId });
    return { success: true, carrier };
  }
  return { success: false, error: 'No carrier with capacity to hold this aircraft' };
}

export function countCarrierAir(gameState, seaZoneName, unitType, playerId) {
  let count = 0;
  for (const carrier of friendlyCarriersAt(gameState, seaZoneName, playerId)) {
    for (const craft of carrier.aircraft || []) {
      if (!craft || craft.moved) continue;
      if (craft.type !== unitType || craft.owner !== playerId) continue;
      count += Number(craft.quantity) || 1;
    }
  }
  return count;
}

export function takeAirFromCarriers(gameState, seaZoneName, unitType, playerId, quantity) {
  let left = Number(quantity) || 0;
  let taken = 0;
  if (left <= 0) return 0;
  for (const carrier of friendlyCarriersAt(gameState, seaZoneName, playerId)) {
    const aircraft = carrier.aircraft || [];
    for (let i = aircraft.length - 1; i >= 0 && left > 0; i--) {
      const craft = aircraft[i];
      if (!craft || craft.moved) continue;
      if (craft.type !== unitType || craft.owner !== playerId) continue;
      const have = Number(craft.quantity) || 1;
      const take = Math.min(have, left);
      if (take >= have) aircraft.splice(i, 1);
      else craft.quantity = have - take;
      left -= take;
      taken += take;
    }
  }
  return taken;
}

export function unloadOneAirFromCarrier(gameState, seaZoneName, unitType, playerId) {
  for (const carrier of friendlyCarriersAt(gameState, seaZoneName, playerId)) {
    const aircraft = carrier.aircraft || [];
    const idx = aircraft.findIndex((a) => a.type === unitType && a.owner === playerId);
    if (idx >= 0) {
      aircraft.splice(idx, 1);
      return true;
    }
  }
  return false;
}

export function seaFirstUnitEntries(selectedUnits, unitDefs) {
  return Object.entries(selectedUnits || {}).sort(([a], [b]) => {
    const seaA = !!unitDefs?.[a]?.isSea;
    const seaB = !!unitDefs?.[b]?.isSea;
    if (seaA === seaB) return 0;
    return seaA ? -1 : 1;
  });
}

export function seaFirstUnitTypes(unitTypes, unitDefs) {
  return [...(unitTypes || [])].sort((a, b) => {
    const seaA = !!unitDefs?.[a]?.isSea;
    const seaB = !!unitDefs?.[b]?.isSea;
    if (seaA === seaB) return 0;
    return seaA ? -1 : 1;
  });
}

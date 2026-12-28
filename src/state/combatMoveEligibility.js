import { hasLegalAirLandingFrom, parseAirMoveGroupKey, wasFriendlyAtTurnStart } from './airLanding.js';
import { seaZoneCarrierCapacity } from './carrierPlacement.js';
import { ncmPurchasedCarrierLanding } from './ncmAirCheck.js';
import {
  listNcmParadropDestinations,
  listParadropDestinations,
  ncmCarryReady,
  playerHasParatroopers,
  pureParadropSelection,
} from './paratroopers.js';
import { cargoSelectionFits, isCargoHull, statTechMoveBonus, transportCargoLimits } from './techStats.js';
import { landBlitzOptions } from './mechanizedInfantry.js';
import { enemyFactoryAt } from './strategicBombing.js';
import { formatUnitName } from '../utils/unitNames.js';
import { emitGameEvent } from '../multiplayer/gameEventLog.js';
import { GAME_VERSION } from '../version.js';

// Shared combat-move eligibility. A&A: you may empty a territory during
// combat move. All unmoved eligible units can leave. Friendly transit is
// legal; the attack dest is an enemy hex.

export function airSelectionType(key) {
  if (typeof key !== 'string') return key;
  if (key.startsWith('aircraft:')) return key.split(':').slice(2).join(':') || 'fighter';
  const grouped = parseAirMoveGroupKey(key);
  return grouped ? grouped.type : key;
}

export function moveUnitKey(unit) {
  if (!unit) return null;
  if (unit.isCargo || unit.isCarrierAircraft) return unit.cargoKey || null;
  if (unit.isIndividual && unit.id) return `ship:${unit.id}`;
  if (unit.groupKey) return unit.groupKey;
  return unit.type || null;
}

export function maxMoveSelection(movableUnits = []) {
  const selected = {};
  for (const unit of movableUnits || []) {
    const qty = Number(unit.quantity) || 0;
    if (qty <= 0) continue;
    let key;
    if (unit.isCargo) key = unit.cargoKey;
    else if (unit.isIndividual) key = `ship:${unit.id}`;
    else if (unit.isCarrierAircraft) key = unit.cargoKey;
    else key = moveUnitKey(unit);
    if (!key) continue;
    selected[key] = (selected[key] || 0) + qty;
  }
  return selected;
}

export function canEmptyTerritoryDuringCombatMove() {
  return true;
}

export function moveSelectionProfile(picked = {}, unitDefs = {}) {
  let land = false;
  let air = false;
  let sea = false;
  for (const [key, qty] of Object.entries(picked || {})) {
    if (!(Number(qty) > 0)) continue;
    if (key.startsWith('cargo:')) {
      land = true;
      continue;
    }
    if (key.startsWith('aircraft:')) {
      air = true;
      continue;
    }
    if (key.startsWith('ship:')) {
      sea = true;
      continue;
    }
    const def = unitDefs[airSelectionType(key)];
    if (def?.isLand) land = true;
    if (def?.isAir) air = true;
    if (def?.isSea) sea = true;
  }
  return {
    land,
    air,
    sea,
    landOnly: land && !air && !sea,
    airInclusive: air,
  };
}

function zoneHasEnemyUnits(gameState, name, playerId) {
  return (gameState.units?.[name] || []).some((unit) => (
    unit
    && unit.owner !== playerId
    && !gameState.areAllies?.(playerId, unit.owner)
    && (Number(unit.quantity) || 0) > 0
    && unit.type !== 'factory'
  ));
}

export function seaZoneHasEnemyForAirAttack(gameState, seaName, playerId) {
  const zone = gameState?.territoryByName?.[seaName];
  if (!zone?.isWater || !playerId) return false;
  return zoneHasEnemyUnits(gameState, seaName, playerId);
}

// Combat-move aircraft may end on start-of-turn friendly land, or on land
// that still has enemy units to fight. An empty enemy or neutral territory
// is not an attack and is not a landing — aircraft do not occupy it.
export function airCombatMoveMayOccupy(gameState, name, playerId) {
  const zone = gameState?.territoryByName?.[name];
  if (!zone || zone.isWater || !playerId) return false;
  if (wasFriendlyAtTurnStart(gameState, name, playerId)) return true;
  return zoneHasEnemyUnits(gameState, name, playerId);
}

function landCargoTypes(landUnits) {
  const types = [];
  for (const unit of landUnits || []) {
    const n = Math.max(0, Number(unit?.quantity) || 0);
    for (let i = 0; i < n; i += 1) types.push(unit.type);
  }
  return types;
}

// The whole selected load, not one unit of one type. A sea zone is a
// destination only when those units fit the owner's transports there.
function friendlyTransportCanLoad(gameState, seaName, playerId, landUnits) {
  const ships = (gameState.units?.[seaName] || []).filter((u) => (
    isCargoHull(u, gameState) && u.owner === playerId && (Number(u.quantity) || 0) > 0
  ));
  const types = landCargoTypes(landUnits);
  if (!ships.length || !types.length) return false;
  return cargoSelectionFits(ships, types, (ownerId) => transportCargoLimits(gameState, ownerId));
}

export function combatMoveReachableDests(gameState, fromName, picked = {}, unitDefs = {}) {
  if (!gameState || !fromName) return [];
  const dests = new Map();
  const playerId = gameState.currentPlayer?.id;
  if (!playerId) return [];

  const profile = moveSelectionProfile(picked, unitDefs);
  const selected = Object.entries(picked || {})
    .filter(([, n]) => Number(n) > 0)
    .map(([key, quantity]) => {
      const type = airSelectionType(key);
      const grouped = parseAirMoveGroupKey(key);
      return {
        type,
        quantity: Number(quantity),
        def: unitDefs[type],
        key,
        ...(grouped ? { remaining: grouped.remaining } : {}),
      };
    });

  const landUnits = selected.filter((u) => u.def?.isLand);
  const airUnits = selected.filter((u) => u.def?.isAir);
  const seaUnits = selected.filter((u) => u.def?.isSea);
  const fromT = gameState.territoryByName?.[fromName];
  const paradrop = paradropDestsForUnits(gameState, fromName, selected, unitDefs);
  if (paradrop) return paradrop;

  if (landUnits.length && !fromT?.isWater && typeof gameState.getReachableTerritoriesForLand === 'function') {
    const minMovement = Math.min(...landUnits.map((u) => (
      typeof gameState.landMovementRemaining === 'function'
        ? gameState.landMovementRemaining(fromName, u.type, playerId, u.def)
        : (u.def.movement || 1)
    )));
    const landBlitz = landBlitzOptions(landUnits, { isCombatMove: true });
    const reachable = gameState.getReachableTerritoriesForLand(fromName, minMovement, playerId, true, landBlitz);
    for (const [name, info] of reachable) {
      dests.set(name, {
        name,
        distance: info.distance,
        via: 'land',
        blitzed: (info.blitzedTerritories || []).length > 0,
      });
    }
    // Loading onto a friendly transport is a move, not a sea-zone attack.
    // A sea zone that still has enemies stays off this list (9.21.26.01).
    const seas = typeof gameState.getConnections === 'function'
      ? gameState.getConnections(fromName)
      : [];
    for (const name of seas) {
      const zone = gameState.territoryByName?.[name];
      if (!zone?.isWater || dests.has(name)) continue;
      if (seaZoneHasEnemyForAirAttack(gameState, name, playerId)) continue;
      if (!friendlyTransportCanLoad(gameState, name, playerId, landUnits)) continue;
      dests.set(name, { name, distance: 1, via: 'transport', attack: false });
    }
  }

  if (airUnits.length && typeof gameState.getReachableTerritoriesForAir === 'function') {
    const hasLongRange = !!gameState.hasTech?.(playerId, 'longRangeAircraft');
    const minMovement = Math.min(...airUnits.map((u) => {
      const base = u.def.movement || 4;
      return hasLongRange ? base + 2 : base;
    }));
    const airType = airUnits[0].type;
    const bombersOnly = airUnits.every((unit) => unit.type === 'bomber');
    const reachable = gameState.getReachableTerritoriesForAir(fromName, minMovement, playerId, true);
    for (const [name, info] of reachable) {
      if (dests.has(name)) continue;
      const zone = gameState.territoryByName?.[name];
      // Combat-move air may attack a sea zone only when something enemy is there.
      // Empty ocean is not an attack dest (landing is a carrier or a later phase).
      if (zone?.isWater && !seaZoneHasEnemyForAirAttack(gameState, name, playerId)) continue;
      // Empty enemy / neutral land is not an attack and not an occupation.
      // A stack of only strategic bombers may still fly to an enemy factory to raid.
      if (!zone?.isWater && !airCombatMoveMayOccupy(gameState, name, playerId)) {
        if (!(bombersOnly && enemyFactoryAt(gameState, name, playerId))) continue;
      }
      // Must still be able to land: start-of-turn friendly land, or a carrier,
      // within movement left after reaching this hex (9.21.26.11).
      const remaining = minMovement - (info.distance || 0);
      if (!hasLegalAirLandingFrom(gameState, name, remaining, airType, unitDefs, playerId)) continue;
      dests.set(name, { name, distance: info.distance, via: 'air', attack: true });
    }
  }

  if (seaUnits.length && fromT?.isWater && typeof gameState.getReachableTerritoriesForSea === 'function') {
    const minMovement = Math.min(...seaUnits.map((u) => (
      (u.def.movement || 2) + statTechMoveBonus(gameState, playerId, u.type, u.def)
    )));
    const reachable = gameState.getReachableTerritoriesForSea(fromName, minMovement, playerId, true);
    for (const [name, info] of reachable) {
      if (!dests.has(name)) dests.set(name, { name, distance: info.distance, via: 'sea' });
    }
  }

  dests.delete(fromName);

  // Land-only stacks never attack a sea zone. Amphibious assault unloads
  // onto a coastal land territory; a friendly transport load is not an attack.
  if (profile.landOnly) {
    for (const [name, info] of [...dests.entries()]) {
      if (gameState.territoryByName?.[name]?.isWater && info.via !== 'transport') {
        dests.delete(name);
      }
    }
  }

  return [...dests.values()];
}

export function landOnlySeaAttackIllegal(profile, destIsWater) {
  return !!(profile?.landOnly && destIsWater);
}

// Select-all / drag. A carrier id moves the hull and whatever is aboard.
// Aircraft and cargo keys for that hull are not also sent as loose units.
export function decomposeMoveSelection(selected = {}) {
  const units = [];
  const shipIds = [];
  const cargoUnloads = [];
  const entries = Object.entries(selected || {});
  for (const [key, qty] of entries) {
    if (!(Number(qty) > 0)) continue;
    if (String(key).startsWith('ship:')) shipIds.push(String(key).slice('ship:'.length));
  }
  const riding = new Set(shipIds);
  for (const [key, qty] of entries) {
    const count = Number(qty) || 0;
    if (count <= 0) continue;
    const name = String(key);
    if (name.startsWith('ship:')) continue;
    if (name.startsWith('cargo:')) {
      const parts = name.split(':');
      if (parts.length >= 3 && !riding.has(parts[1])) {
        cargoUnloads.push({
          transportId: parts[1],
          unitType: parts[2],
          quantity: count,
        });
      }
      continue;
    }
    if (name.startsWith('aircraft:')) {
      const carrierId = name.split(':')[1];
      if (riding.has(carrierId)) continue;
      units.push({ type: airSelectionType(name), quantity: count });
      continue;
    }
    const grouped = parseAirMoveGroupKey(name);
    if (grouped) {
      units.push({ type: grouped.type, quantity: count, remaining: grouped.remaining });
      continue;
    }
    units.push({ type: name, quantity: count });
  }
  return { units, shipIds, cargoUnloads };
}

function airCanEnter(gameState, fromName, toName, unit, unitDefs, playerId, isCombatMove) {
  const def = unitDefs[unit.type];
  if (!def?.isAir) return false;
  const toT = gameState.territoryByName?.[toName];
  if (!toT) return false;
  // sharedMoveDestinations already filtered this air set with one BFS.
  if (gameState._moveReach?.air) return gameState._moveReach.air.has(toName);
  const longRange = !!gameState.hasTech?.(playerId, 'longRangeAircraft');
  const catalog = (def.movement || 4) + (longRange ? 2 : 0);
  const range = unit?.remaining != null && Number.isFinite(Number(unit.remaining))
    ? Math.max(0, Math.min(catalog, Number(unit.remaining)))
    : catalog;
  if (fromName !== toName && typeof gameState.canAirUnitReach === 'function'
    && !gameState.canAirUnitReach(fromName, toName, range)) {
    return false;
  }
  if (isCombatMove && !toT.isWater && !airCombatMoveMayOccupy(gameState, toName, playerId)) {
    if (!(unit.type === 'bomber' && enemyFactoryAt(gameState, toName, playerId))) return false;
  }
  // Just-captured land is not an air landing. moveUnits refuses it the same way.
  if (!isCombatMove && !toT.isWater && !wasFriendlyAtTurnStart(gameState, toName, playerId)) {
    return false;
  }
  if (toT.isWater && isCombatMove && !seaZoneHasEnemyForAirAttack(gameState, toName, playerId)) {
    return false;
  }
  if (isCombatMove && typeof gameState._calculateAirDistance === 'function') {
    const remaining = range - (Number(gameState._calculateAirDistance(fromName, toName)) || 0);
    if (!hasLegalAirLandingFrom(gameState, toName, remaining, unit.type, unitDefs, playerId)) {
      return false;
    }
  }
  if (toT.isWater && !isCombatMove && !airCanLandInSeaZone(
    gameState, toName, unit, unitDefs, playerId, Number(unit.quantity) || 1,
  )) {
    return false;
  }
  return true;
}

function carrierAirNeeded(airUnits) {
  return (airUnits || []).reduce((sum, unit) => {
    if (!unit || unit.type === 'bomber') return sum;
    return sum + (Number(unit.quantity) || 0);
  }, 0);
}

function airCanLandInSeaZone(gameState, seaName, unit, unitDefs, playerId, needed = 1) {
  if (!unit || unit.type === 'bomber') return false;
  const slots = seaZoneCarrierCapacity(gameState, seaName, playerId, unitDefs, unit.type, { includeAllies: true });
  if (slots >= Math.max(1, Number(needed) || 1)) return true;
  return ncmPurchasedCarrierLanding(gameState, seaName, unit.type, unitDefs, playerId);
}

function landCanEnter(gameState, fromName, toName, unit, unitDefs, playerId, isCombatMove) {
  const def = unitDefs[unit.type];
  const toT = gameState.territoryByName?.[toName];
  if (!def?.isLand || !toT) return false;
  if (isCombatMove && unit.type === 'aaGun') return false;
  if (unit.type === 'aaGun' && unit.capturedThisTurn) return false;
  // A dest in the stack's land BFS is reachable for every selected land unit.
  if (gameState._moveReach?.land?.has(toName)) return true;
  const range = typeof gameState.landMovementRemaining === 'function'
    ? gameState.landMovementRemaining(fromName, unit.type, playerId, def)
    : (def.movement || 1);
  const adjacent = (gameState.getConnections?.(fromName) || []).includes(toName);
  if (range <= 0) return false;
  if (toT.isWater) {
    // A hostile sea is not a land-unit attack, even when a friendly transport
    // is also there (9.21.26.01). moveUnits can still load if called directly.
    if (isCombatMove && seaZoneHasEnemyForAirAttack(gameState, toName, playerId)) return false;
    if (!friendlyTransportCanLoad(gameState, toName, playerId, [unit])) return false;
    return adjacent || range > 1;
  }
  if (range <= 1) {
    if (!adjacent) return false;
    if (typeof gameState.landBridgeBlocks === 'function' && gameState.landBridgeBlocks(fromName, toName, playerId)) {
      return false;
    }
    return true;
  }
  const blitz = landBlitzOptions([unit], { isCombatMove });
  if (typeof gameState.canLandUnitReach !== 'function') return adjacent;
  return gameState.canLandUnitReach(fromName, toName, range, playerId, isCombatMove, blitz);
}

function seaCanEnter(gameState, fromName, toName, range, playerId, isCombatMove) {
  const toT = gameState.territoryByName?.[toName];
  if (!toT?.isWater) return false;
  if (gameState._moveReach?.sea?.has(toName)) return true;
  if (typeof gameState.canalTransitAllowed === 'function'
    && !gameState.canalTransitAllowed(fromName, toName, playerId)) {
    return false;
  }
  const adjacent = (gameState.getConnections?.(fromName) || []).includes(toName);
  const steps = Math.max(1, Number(range) || 1);
  if (steps <= 1) return adjacent;
  if (typeof gameState.canSeaUnitReach !== 'function') return adjacent;
  return gameState.canSeaUnitReach(fromName, toName, steps, playerId, isCombatMove);
}

// Select All stages every stack. A right-click dest is often legal for
// only some of them. Send those. Leave the rest where they are.
export function legalMoveForDestination(gameState, fromName, toName, selected, unitDefs = {}) {
  const empty = {
    units: [],
    shipIds: [],
    amphibiousShipIds: [],
    cargoUnloads: [],
    isAmphibiousUnload: false,
  };
  if (!gameState || !fromName || !toName) return empty;
  const fromT = gameState.territoryByName?.[fromName];
  const toT = gameState.territoryByName?.[toName];
  const playerId = gameState.currentPlayer?.id;
  if (!fromT || !toT || !playerId) return empty;
  const picked = decomposeMoveSelection(selected);
  const isCombatMove = gameState.turnPhase === 'combat_move';
  const adjacent = (gameState.getConnections?.(fromName) || []).includes(toName);
  const units = [];
  const shipIds = [];
  const amphibiousShipIds = [];
  const cargoUnloads = [];

  const paradropHere = isParadropDestination(gameState, fromName, toName, picked.units, unitDefs);
  for (const unit of picked.units) {
    const def = unitDefs[unit.type];
    if (!def) continue;
    if (paradropHere && (unit.type === 'bomber' || unit.type === 'infantry')) {
      units.push(unit);
      continue;
    }
    if (def.isAir && airCanEnter(gameState, fromName, toName, unit, unitDefs, playerId, isCombatMove)) {
      units.push(unit);
    } else if (def.isLand && landCanEnter(gameState, fromName, toName, unit, unitDefs, playerId, isCombatMove)) {
      units.push(unit);
    } else if (def.isSea) {
      const range = (def.movement || 1) + statTechMoveBonus(gameState, playerId, unit.type, def);
      if (seaCanEnter(gameState, fromName, toName, range, playerId, isCombatMove)) units.push(unit);
    }
  }

  const seaUnits = gameState.units?.[fromName] || [];
  if (fromT.isWater && toT.isWater) {
    for (const id of picked.shipIds) {
      const ship = seaUnits.find((unit) => unit?.id === id && unit.owner === playerId);
      if (!ship || ship.moved) continue;
      const shipDef = unitDefs[ship.type];
      const range = ((shipDef?.movement || 2) + statTechMoveBonus(gameState, playerId, ship.type, shipDef))
        - (Number(ship.movementUsed) || 0);
      if (range <= 0) continue;
      if (seaCanEnter(gameState, fromName, toName, range, playerId, isCombatMove)) shipIds.push(id);
    }
  }

  if (fromT.isWater && !toT.isWater && adjacent) {
    const owner = gameState.getOwner?.(toName);
    const enemy = owner && owner !== playerId && !gameState.areAllies?.(playerId, owner);
    if (isCombatMove || !enemy) {
      for (const id of picked.shipIds) {
        const ship = seaUnits.find((unit) => unit?.id === id && unit.owner === playerId);
        if (isCargoHull(ship, gameState) && (ship.cargo || []).some((item) => item && !item.moved)) {
          amphibiousShipIds.push(id);
        }
      }
      for (const row of picked.cargoUnloads) {
        const ship = seaUnits.find((unit) => unit?.id === row.transportId && unit.owner === playerId);
        const have = (ship?.cargo || []).filter((item) => item?.type === row.unitType && !item.moved).length;
        if (have > 0) cargoUnloads.push({ ...row, quantity: Math.min(row.quantity, have) });
      }
    }
  }

  return {
    units,
    shipIds,
    amphibiousShipIds,
    cargoUnloads,
    isAmphibiousUnload: amphibiousShipIds.length > 0 || cargoUnloads.length > 0,
  };
}

function pluralLabel(type, qty) {
  const name = formatUnitName(type);
  const n = Number(qty) || 0;
  if (!name) return '';
  if (n === 1 || name === 'Infantry' || name === 'Artillery' || /s$/i.test(name)) return name;
  return `${name}s`;
}

// A stack can be picked when at least one of its units still has a move,
// including cargo that can still leave a transport that has already sailed.
export function unitRowMovable(gameState, unit, territory, player, unitDefs) {
  if (!unit || !player || unit.owner !== player.id) return false;
  const def = unitDefs?.[unit.type];
  if (!def || def.movement <= 0 || def.isBuilding) return false;
  if (unit.type === 'aaGun' && gameState?.turnPhase === 'combat_move') return false;
  if (unit.type === 'aaGun' && unit.capturedThisTurn) return false;
  const airTotal = (def.movement || 0) + (def.isAir && gameState?.hasTech?.(player.id, 'longRangeAircraft') ? 2 : 0);
  const used = Number(unit.movementUsed) || 0;
  if (def.isAir && used > 0 && used < airTotal) return true;
  if (unit.moved) {
    return !!(
      territory?.isWater
      && isCargoHull(unit, gameState)
      && (unit.cargo || []).some((item) => item && !item.moved && (item.quantity || 1) > 0)
    );
  }
  return true;
}

export function territoryHasMovableUnits(gameState, territory, player, unitDefs) {
  if (!territory || !player || !gameState) return false;
  const units = gameState.getUnitsAt?.(territory.name) || gameState.units?.[territory.name] || [];
  if (units.some((unit) => unitRowMovable(gameState, unit, territory, player, unitDefs))) return true;
  if (!territory.isWater) return false;
  return units.some((unit) => (
    isCargoHull(unit, gameState)
    && unit.owner === player.id
    && (unit.cargo || []).some((item) => item && !item.moved && (item.quantity || 1) > 0)
  ));
}

function selectionFullyLegal(gameState, fromName, toName, selection, unitDefs) {
  const legal = legalMoveForDestination(gameState, fromName, toName, selection, unitDefs);
  const picked = decomposeMoveSelection(selection);
  if (picked.units.length) {
    const got = new Map();
    for (const unit of legal.units) {
      got.set(unit.type, (got.get(unit.type) || 0) + (Number(unit.quantity) || 0));
    }
    for (const unit of picked.units) {
      if ((got.get(unit.type) || 0) < (Number(unit.quantity) || 0)) return null;
    }
    return legal;
  }
  if (legal.shipIds.length || legal.cargoUnloads.length || legal.amphibiousShipIds.length) return legal;
  return null;
}

function boardStamp(gameState) {
  const parts = [
    gameState.actionSeq || 0,
    gameState._destEpoch || 0,
    gameState.round || 0,
    gameState.turnPhase || '',
    gameState.currentPlayer?.id || '',
    gameState.gameOptions?.landBridges === false ? 0 : 1,
    gameState.gameOptions?.landBridgeBlocking === false ? 0 : 1,
    JSON.stringify(gameState.playerTechs || {}),
  ];
  const owners = gameState.territoryState;
  if (owners) {
    for (const name of Object.keys(owners)) {
      const row = owners[name];
      if (!row?.owner && !row?.isCapital) continue;
      parts.push(name, row.owner || '', row.isCapital ? 1 : 0);
    }
  }
  const units = gameState.units;
  if (units) {
    for (const name of Object.keys(units)) {
      const list = units[name];
      if (!list?.length) continue;
      parts.push(name);
      for (const unit of list) {
        parts.push(
          unit?.type || '',
          unit?.owner || '',
          Number(unit?.quantity) || 0,
          unit?.moved ? 1 : 0,
          Number(unit?.movementUsed) || 0,
          unit?.id || '',
          Array.isArray(unit?.aircraft) ? unit.aircraft.length : 0,
        );
      }
    }
  }
  return parts.join('\u001f');
}

function selectionCacheKey(selection) {
  return Object.keys(selection || {})
    .filter((key) => Number(selection[key]) > 0)
    .sort()
    .map((key) => `${key}:${Number(selection[key]) || 0}`)
    .join(',');
}

function landRangeOf(gameState, fromName, unit, unitDefs, playerId) {
  const def = unitDefs[unit.type];
  return typeof gameState.landMovementRemaining === 'function'
    ? gameState.landMovementRemaining(fromName, unit.type, playerId, def)
    : (def?.movement || 1);
}

function airRangeOf(gameState, unit, unitDefs, playerId) {
  const def = unitDefs[unit.type];
  const base = def?.movement || 4;
  const total = base + (gameState.hasTech?.(playerId, 'longRangeAircraft') ? 2 : 0);
  if (unit?.remaining != null && Number.isFinite(Number(unit.remaining))) {
    return Math.max(0, Math.min(total, Number(unit.remaining)));
  }
  return total;
}

// Reachable names first, then legalMoveForDestination only on that set.
// One BFS per class. The full-map sweep was the frame-time regression.
function moveCandidateReach(gameState, fromName, selection, unitDefs) {
  const names = new Set();
  const phase = gameState.turnPhase;
  const isCombat = phase === 'combat_move';
  const playerId = gameState.currentPlayer?.id;
  const picked = decomposeMoveSelection(selection);
  const fromT = gameState.territoryByName?.[fromName];
  const landUnits = picked.units.filter((unit) => unitDefs?.[unit.type]?.isLand);
  const airUnits = picked.units.filter((unit) => unitDefs?.[unit.type]?.isAir);
  const seaUnits = picked.units.filter((unit) => unitDefs?.[unit.type]?.isSea);
  const land = new Map();
  const air = new Map();
  const sea = new Map();

  if (landUnits.length && !fromT?.isWater && typeof gameState.getReachableTerritoriesForLand === 'function') {
    const minMovement = Math.min(...landUnits.map((unit) => landRangeOf(gameState, fromName, unit, unitDefs, playerId)));
    if (minMovement > 0) {
      const reachable = gameState.getReachableTerritoriesForLand(
        fromName,
        minMovement,
        playerId,
        isCombat,
        landBlitzOptions(landUnits, { isCombatMove: isCombat }),
      );
      for (const [name, info] of reachable) {
        if (name === fromName) continue;
        land.set(name, info);
        names.add(name);
      }
      const addSea = (seaName) => {
        const zone = gameState.territoryByName?.[seaName];
        if (!zone?.isWater || names.has(seaName)) return;
        if (isCombat && seaZoneHasEnemyForAirAttack(gameState, seaName, playerId)) return;
        if (!friendlyTransportCanLoad(gameState, seaName, playerId, landUnits)) return;
        names.add(seaName);
      };
      for (const seaName of gameState.getConnections?.(fromName) || []) addSea(seaName);
      // landCanEnter allows any friendly transport sea once movement is 2+.
      if (minMovement > 1) {
        for (const seaName of Object.keys(gameState.units || {})) addSea(seaName);
      }
    }
  }

  if (airUnits.length && typeof gameState.getReachableTerritoriesForAir === 'function') {
    const ranges = airUnits.map((unit) => airRangeOf(gameState, unit, unitDefs, playerId));
    const minMovement = Math.min(...ranges);
    const bombersOnly = airUnits.every((unit) => unit.type === 'bomber');
    const reachable = gameState.getReachableTerritoriesForAir(fromName, minMovement, playerId, isCombat);
    for (const [name, info] of reachable) {
      if (name === fromName) continue;
      const zone = gameState.territoryByName?.[name];
      if (!zone) continue;
      if (isCombat && zone.isWater && !seaZoneHasEnemyForAirAttack(gameState, name, playerId)) continue;
      if (isCombat && !zone.isWater && !airCombatMoveMayOccupy(gameState, name, playerId)) {
        if (!(bombersOnly && enemyFactoryAt(gameState, name, playerId))) continue;
      }
      if (!isCombat && !zone.isWater && !wasFriendlyAtTurnStart(gameState, name, playerId)) continue;
      if (!isCombat && zone.isWater) {
        const needed = carrierAirNeeded(airUnits);
        const canLand = needed > 0 && airUnits.every((unit) => airCanLandInSeaZone(
          gameState, name, unit, unitDefs, playerId, needed,
        ));
        if (!canLand) continue;
      }
      if (isCombat) {
        const distance = Number(info?.distance) || 0;
        const lands = airUnits.every((unit, index) => hasLegalAirLandingFrom(
          gameState,
          name,
          ranges[index] - distance,
          unit.type,
          unitDefs,
          playerId,
        ));
        if (!lands) continue;
      }
      air.set(name, info);
      names.add(name);
    }
    // A fighter already in a sea zone can board a carrier there. The reach
    // search does not list the hex the aircraft is already in.
    if (!isCombat && fromT?.isWater) {
      const needed = carrierAirNeeded(airUnits);
      const canBoard = needed > 0 && airUnits.every((unit) => airCanLandInSeaZone(
        gameState, fromName, unit, unitDefs, playerId, needed,
      ));
      if (canBoard) {
        air.set(fromName, { distance: 0, path: [fromName] });
        names.add(fromName);
      }
    }
  }

  const shipRanges = [];
  if (fromT?.isWater) {
    for (const unit of seaUnits) {
      const def = unitDefs[unit.type];
      shipRanges.push((def?.movement || 2) + statTechMoveBonus(gameState, playerId, unit.type, def));
    }
    const here = gameState.units?.[fromName] || [];
    for (const id of picked.shipIds) {
      const ship = here.find((unit) => unit?.id === id && unit.owner === playerId);
      if (!ship || ship.moved) continue;
      const shipDef = unitDefs[ship.type];
      const range = ((shipDef?.movement || 2) + statTechMoveBonus(gameState, playerId, ship.type, shipDef))
        - (Number(ship.movementUsed) || 0);
      if (range > 0) shipRanges.push(range);
    }
  }
  if (shipRanges.length && fromT?.isWater && typeof gameState.getReachableTerritoriesForSea === 'function') {
    const minMovement = Math.min(...shipRanges);
    const reachable = gameState.getReachableTerritoriesForSea(fromName, minMovement, playerId, isCombat);
    for (const [name, info] of reachable) {
      if (name === fromName) continue;
      sea.set(name, info);
      names.add(name);
      for (const coast of gameState.getConnections?.(name) || []) {
        if (gameState.territoryByName?.[coast] && !gameState.territoryByName[coast].isWater) names.add(coast);
      }
    }
  }
  if (fromT?.isWater && (picked.cargoUnloads.length || picked.shipIds.length)) {
    for (const coast of gameState.getConnections?.(fromName) || []) {
      if (gameState.territoryByName?.[coast] && !gameState.territoryByName[coast].isWater) names.add(coast);
    }
  }

  names.delete(fromName);
  const paradrop = paradropReach(gameState, fromName, selection, unitDefs);
  if (paradrop) return paradrop;
  // names.delete drops the origin. A non-combat fighter in a sea zone may
  // still board a carrier in that same zone.
  if (gameState.turnPhase !== 'combat_move' && fromT?.isWater && air.has(fromName)) {
    names.add(fromName);
  }
  return { names, land, air, sea, landUnits };
}

function paradropUnitsOf(selection, unitDefs) {
  const picked = decomposeMoveSelection(selection);
  return picked.units.filter((unit) => unitDefs?.[unit.type]);
}

// Null when this selection is not a paradrop. An array (possibly empty)
// when it is, so a too-large load offers no destination.
function paradropDestsForUnits(gameState, fromName, units, unitDefs) {
  const combat = gameState?.turnPhase === 'combat_move';
  const ncm = gameState?.turnPhase === 'non_combat_move';
  if (!combat && !ncm) return null;
  const playerId = gameState.currentPlayer?.id;
  if (!playerHasParatroopers(gameState, playerId)) return null;
  const counts = pureParadropSelection(units);
  if (!counts) return null;
  if (counts.infantry > counts.bombers) return [];
  if (ncm && !ncmCarryReady(gameState, fromName, playerId, counts)) return [];
  const list = combat
    ? listParadropDestinations(gameState, fromName, playerId, unitDefs)
    : listNcmParadropDestinations(gameState, fromName, playerId, unitDefs);
  return list.map((row) => ({
    name: row.name,
    distance: row.distance,
    via: 'paradrop',
    attack: combat,
  }));
}

function isParadropDestination(gameState, fromName, toName, units, unitDefs) {
  const marked = gameState?._moveReach?.air?.get?.(toName);
  if (marked?.via === 'paradrop') return true;
  const rows = paradropDestsForUnits(gameState, fromName, units, unitDefs);
  return !!rows?.some((row) => row.name === toName);
}

function paradropReach(gameState, fromName, selection, unitDefs) {
  const units = paradropUnitsOf(selection, unitDefs);
  const rows = paradropDestsForUnits(gameState, fromName, units, unitDefs);
  if (!rows) return null;
  const names = new Set(rows.map((row) => row.name));
  const air = new Map(rows.map((row) => [row.name, row]));
  return { names, land: new Map(), air, sea: new Map(), landUnits: [] };
}

function computeSharedMoveDestinations(gameState, fromName, selection, unitDefs) {
  const phase = gameState.turnPhase;
  const playerId = gameState.currentPlayer.id;
  const reach = moveCandidateReach(gameState, fromName, selection, unitDefs);
  gameState._moveReach = reach;
  try {
    const out = [];
    for (const name of reach.names) {
      const legal = selectionFullyLegal(gameState, fromName, name, selection, unitDefs);
      if (!legal) continue;
      const zone = gameState.territoryByName[name];
      const owner = gameState.getOwner?.(name);
      const enemyUnits = (gameState.units?.[name] || []).some((unit) => (
        unit
        && unit.owner
        && unit.owner !== playerId
        && !gameState.areAllies?.(playerId, unit.owner)
        && (Number(unit.quantity) || 0) > 0
        && unit.type !== 'factory'
      ));
      const isEnemy = zone?.isWater
        ? enemyUnits
        : !!(owner && owner !== playerId && !gameState.areAllies?.(playerId, owner));
      out.push({
        name,
        isEnemy,
        isWater: !!zone?.isWater,
        distance: reach.land.get(name)?.distance
          || reach.air.get(name)?.distance
          || reach.sea.get(name)?.distance
          || 1,
        isAmphibious: !!legal.isAmphibiousUnload,
        isTransportLoad: !!zone?.isWater && reach.landUnits.length > 0,
      });
    }
    out.sort((a, b) => a.distance - b.distance || a.name.localeCompare(b.name));
    return out;
  } finally {
    gameState._moveReach = null;
  }
}

// Destinations moveUnits will take for this selection. Candidates come from
// one land, air, or sea reachability search. legalMoveForDestination runs
// only on those names. Repeated calls with the same board are cached.
export function sharedMoveDestinations(gameState, fromName, selection, unitDefs) {
  if (!gameState || !fromName) return [];
  const phase = gameState.turnPhase;
  if (phase !== 'combat_move' && phase !== 'non_combat_move') return [];
  const picked = selection || {};
  if (!Object.values(picked).some((qty) => Number(qty) > 0)) return [];
  if (!gameState.currentPlayer?.id) return [];
  const key = `${boardStamp(gameState)}|${fromName}|${selectionCacheKey(picked)}`;
  if (!gameState._destCache) gameState._destCache = new Map();
  const cached = gameState._destCache.get(key);
  if (cached) return cached;
  const rows = computeSharedMoveDestinations(gameState, fromName, picked, unitDefs);
  if (gameState._destCache.size > 8) gameState._destCache.clear();
  gameState._destCache.set(key, rows);
  return rows;
}

export function moveRefusalSentence(fromName, selection, unitDefs, toName = '') {
  const picked = decomposeMoveSelection(selection || {});
  const labels = [];
  const seen = new Set();
  for (const unit of picked.units) {
    if (seen.has(unit.type)) continue;
    seen.add(unit.type);
    const word = pluralLabel(unit.type, unit.quantity);
    if (word) labels.push(word);
  }
  const label = labels.length ? labels.join(', ') : 'Units';
  const place = String(fromName || 'that territory');
  const target = String(toName || '').trim();
  if (target) return `${label} in ${place} can't reach ${target}`;
  const landOnly = picked.units.length > 0 && picked.units.every((unit) => unitDefs?.[unit.type]?.isLand);
  return `${label} in ${place}: no legal ${landOnly ? 'land' : 'destination'} in range`;
}

// events subcollection, not the game doc. Once per from/to/gate per phase.
export function noteMoveRefused(gameState, {
  from = '',
  to = '',
  selection = null,
  unitTypes = null,
  gate = 'refused',
} = {}) {
  if (!gameState) return false;
  const phase = gameState.turnPhase || '';
  const round = gameState.round || 1;
  const key = `${round}|${phase}|${from}|${to || ''}|${gate}`;
  if (!gameState._moveRefusalKeys) gameState._moveRefusalKeys = new Set();
  if (gameState._moveRefusalKeys.has(key)) return false;
  gameState._moveRefusalKeys.add(key);
  const types = unitTypes || decomposeMoveSelection(selection || {}).units.map((unit) => unit.type);
  emitGameEvent('move_refused', {
    gameState,
    territory: from || null,
    payload: {
      action: 'move_refused',
      from: from || null,
      to: to || null,
      unitTypes: types,
      gate,
      turnPhase: phase,
      round,
      clientVersion: GAME_VERSION,
    },
  });
  return true;
}

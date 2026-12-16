// End of Non-Combat Move: every aircraft of the active power must already
// be on a legal landing spot. Legal means land that power or an ally
// controlled at the start of the turn, or a friendly or allied carrier
// with room for that air type. Anything else is destroyed once.
//
// Every map leaves aircraft that still need a landing airborne through
// combat. They fly during non-combat, and this check destroys whatever
// is still illegal when that phase ends.
//
// Exception (unified.94): a fighter or tactical bomber that ends Non-Combat
// in a sea zone where this player can place a carrier this turn is not
// destroyed yet, when a carrier is still in the pending purchases. The
// stack is marked carrierWait. Mobilize loads those planes onto a carrier
// placed in that same sea zone. Anything still marked at the end of the
// turn is destroyed then. The flag lives on the unit, which already syncs,
// and is gone once the plane embarks or is removed.

import { formatUnitName } from '../utils/unitNames.js';
import { formatLogLossLine } from './ownerLosses.js';
import { isAirUnitType, registerPurchasedCarrierLanding, wasFriendlyAtTurnStart } from './airLanding.js';
import {
  carrierCapacity,
  carrierOpenSlots,
  individualizeCarrier,
  isLandingCarrier,
  isWaterTerritory,
} from './carrierPlacement.js';
import { factoryProductionUsed, resolveSeaMobilizeFactory } from './mobilizeSource.js';

export const CARRIER_WAIT_NOTE = 'Air units not placed on a carrier at the end of the turn will be destroyed.';
export const CARRIER_WAIT_LOG_COLLAPSE = 8;

export function carrierPurchasedThisTurn(gameState, playerId) {
  if (!gameState || !playerId) return false;
  return (gameState.pendingPurchases || []).some((row) => (
    row
    && row.owner === playerId
    && row.type === 'carrier'
    && (Number(row.quantity) || 0) > 0
  ));
}

function placementRoom(gameState, factoryName, playerId) {
  if (typeof gameState?.getFactoryPlacementLimit !== 'function') return 1;
  const limit = Number(gameState.getFactoryPlacementLimit(factoryName, playerId)) || 0;
  const used = factoryProductionUsed(gameState.mobilizationHistory, factoryName, playerId);
  return Math.max(0, limit - used);
}

// A sea zone Mobilize can still put a carrier into this turn.
export function seaZoneCanReceivePurchasedCarrier(gameState, seaZone, playerId) {
  if (!gameState || !seaZone || !playerId) return false;
  if (!isWaterTerritory(gameState, seaZone)) return false;
  const zones = typeof gameState._getValidNavalPlacementZones === 'function'
    ? gameState._getValidNavalPlacementZones(playerId)
    : null;
  if (zones instanceof Set && !zones.has(seaZone)) return false;
  if (Array.isArray(zones) && !zones.includes(seaZone)) return false;
  const resolved = resolveSeaMobilizeFactory(gameState, seaZone, playerId, null);
  const factories = Array.isArray(resolved?.factories) ? resolved.factories : [];
  if (!factories.length) return false;
  if (!resolved.ok && !resolved.ambiguous) return false;
  return factories.some((name) => placementRoom(gameState, name, playerId) > 0);
}

// Non-Combat only. This player's fighter or tactical bomber may end here
// with no hull yet. Another player's purchase does not count.
export function ncmPurchasedCarrierLanding(gameState, seaZone, unitType, unitDefs, playerId) {
  if (!gameState || gameState.turnPhase !== 'non_combat_move') return false;
  if (unitType !== 'fighter' && unitType !== 'tacticalBomber') return false;
  const list = unitDefs?.carrier?.canCarry;
  if (Array.isArray(list) && !list.includes(unitType)) return false;
  if (!carrierPurchasedThisTurn(gameState, playerId)) return false;
  return seaZoneCanReceivePurchasedCarrier(gameState, seaZone, playerId);
}

registerPurchasedCarrierLanding(ncmPurchasedCarrierLanding);

export function carrierAllowsAirType(unitDefs, type) {
  const list = unitDefs?.carrier?.canCarry;
  if (Array.isArray(list)) return list.includes(type);
  return type === 'fighter' || type === 'tacticalBomber';
}

function craftOwner(craft, carrier) {
  return craft?.owner || carrier?.owner || null;
}

function note(rows, territory, type, quantity, owner, extra) {
  const qty = Math.max(0, Number(quantity) || 0);
  if (!territory || !type || qty <= 0) return;
  const existing = rows.find((row) => row.territory === territory && row.type === type && row.owner === owner);
  if (existing) {
    existing.quantity += qty;
    if (extra?.carrierWait) existing.carrierWait = true;
  } else {
    rows.push({ territory, type, quantity: qty, owner, ...(extra || {}) });
  }
}

function canWaitForPurchasedCarrier(unitDefs, unit) {
  const type = unit?.type;
  if (type !== 'fighter' && type !== 'tacticalBomber') return false;
  return carrierAllowsAirType(unitDefs, type);
}

function looseWaitsForCarrier(gameState, seaZone, unit, playerId, unitDefs) {
  if (!carrierPurchasedThisTurn(gameState, playerId)) return false;
  if (!canWaitForPurchasedCarrier(unitDefs, unit)) return false;
  return seaZoneCanReceivePurchasedCarrier(gameState, seaZone, playerId);
}

function markCarrierWait(list, unit, drop) {
  const qty = Math.max(0, Number(unit?.quantity) || 0);
  const n = Math.min(qty, Math.max(0, Number(drop) || 0));
  if (!unit || n <= 0) return;
  if (n >= qty) {
    unit.carrierWait = true;
    return;
  }
  unit.quantity = qty - n;
  const split = {
    type: unit.type,
    owner: unit.owner,
    quantity: n,
    carrierWait: true,
  };
  if (unit.moved) split.moved = true;
  if (unit.movementUsed) split.movementUsed = unit.movementUsed;
  list.push(split);
}

function dropEmptyStacks(units) {
  return (units || []).filter((unit) => (Number(unit?.quantity) || 0) > 0);
}

// Loose fighters and tactical bombers in a sea zone fill friendly carrier
// room in that zone. A bomber never does. Returns how many of each loose
// stack do not fit.
function looseAirOverage(gameState, stacks, playerId, unitDefs) {
  let room = 0;
  for (const unit of stacks || []) {
    if (unit?.type !== 'carrier' || !isLandingCarrier(gameState, unit, playerId)) continue;
    const hulls = unit.id ? 1 : Math.max(1, Number(unit.quantity) || 1);
    const cap = carrierCapacity(unitDefs, gameState, unit.owner) * hulls;
    let aboard = 0;
    for (const craft of unit.aircraft || []) {
      if (!carrierAllowsAirType(unitDefs, craft?.type)) continue;
      aboard += Math.max(0, Number(craft?.quantity) || 1);
    }
    room += Math.max(0, cap - aboard);
  }
  const over = [];
  for (const unit of stacks || []) {
    if (unit?.type === 'carrier') continue;
    if (unit?.owner !== playerId || !isAirUnitType(unit.type, unitDefs)) continue;
    const qty = Math.max(0, Number(unit.quantity) || 0);
    if (qty <= 0) continue;
    if (!carrierAllowsAirType(unitDefs, unit.type)) {
      over.push({ unit, drop: qty });
      continue;
    }
    const keep = Math.min(qty, room);
    room -= keep;
    if (qty > keep) over.push({ unit, drop: qty - keep });
  }
  return over;
}

// Read-only. `aboard` marks aircraft stored on a carrier.
export function listIllegalAir(gameState, unitDefs = {}, playerId) {
  const rows = [];
  const waiting = [];
  if (!gameState || !playerId) return rows;
  for (const [name, stacks] of Object.entries(gameState.units || {})) {
    const water = !!gameState.territoryByName?.[name]?.isWater;
    if (water) {
      for (const unit of stacks || []) {
        if (unit?.type === 'carrier') {
          const friendly = isLandingCarrier(gameState, unit, playerId);
          const room = friendly
            ? carrierCapacity(unitDefs, gameState, unit.owner) * (unit.id ? 1 : Math.max(1, Number(unit.quantity) || 1))
            : 0;
          let used = 0;
          for (const craft of unit.aircraft || []) {
            const owner = craftOwner(craft, unit);
            const qty = Math.max(0, Number(craft?.quantity) || 1);
            if (!craft?.type || qty <= 0) continue;
            if (owner !== playerId) {
              if (carrierAllowsAirType(unitDefs, craft.type)) {
                used += Math.min(qty, Math.max(0, room - used));
              }
              continue;
            }
            const allowed = friendly && carrierAllowsAirType(unitDefs, craft.type);
            const keep = allowed ? Math.min(qty, Math.max(0, room - used)) : 0;
            used += keep;
            note(rows, name, craft.type, qty - keep, playerId);
          }
          continue;
        }
      }
      for (const row of looseAirOverage(gameState, stacks, playerId, unitDefs)) {
        const waits = looseWaitsForCarrier(gameState, name, row.unit, playerId, unitDefs);
        note(
          waits ? waiting : rows,
          name,
          row.unit.type,
          row.drop,
          playerId,
          waits ? { carrierWait: true } : null,
        );
      }
      continue;
    }
    if (wasFriendlyAtTurnStart(gameState, name, playerId)) continue;
    for (const unit of stacks || []) {
      if (unit?.owner !== playerId || !isAirUnitType(unit.type, unitDefs)) continue;
      note(rows, name, unit.type, unit.quantity, playerId);
    }
  }
  return rows.concat(waiting);
}

export function destroyIllegalAir(gameState, unitDefs = {}, playerId) {
  const removed = [];
  if (!gameState || !playerId) return removed;
  for (const [name, stacks] of Object.entries(gameState.units || {})) {
    const list = stacks || [];
    const water = !!gameState.territoryByName?.[name]?.isWater;
    if (water) {
      for (const unit of list) {
        if (unit?.type === 'carrier') {
          const friendly = isLandingCarrier(gameState, unit, playerId);
          const room = friendly
            ? carrierCapacity(unitDefs, gameState, unit.owner) * (unit.id ? 1 : Math.max(1, Number(unit.quantity) || 1))
            : 0;
          let used = 0;
          const next = [];
          for (const craft of unit.aircraft || []) {
            const owner = craftOwner(craft, unit);
            const qty = Math.max(0, Number(craft?.quantity) || 1);
            if (!craft?.type || qty <= 0) continue;
            if (owner !== playerId) {
              if (carrierAllowsAirType(unitDefs, craft.type)) {
                used += Math.min(qty, Math.max(0, room - used));
              }
              next.push(craft);
              continue;
            }
            const allowed = friendly && carrierAllowsAirType(unitDefs, craft.type);
            const keep = allowed ? Math.min(qty, Math.max(0, room - used)) : 0;
            used += keep;
            const drop = qty - keep;
            if (keep > 0) next.push({ ...craft, quantity: keep });
            note(removed, name, craft.type, drop, playerId);
          }
          unit.aircraft = next;
          continue;
        }
      }
      for (const row of looseAirOverage(gameState, list, playerId, unitDefs)) {
        if (looseWaitsForCarrier(gameState, name, row.unit, playerId, unitDefs)) {
          markCarrierWait(list, row.unit, row.drop);
          continue;
        }
        note(removed, name, row.unit.type, row.drop, playerId);
        row.unit.quantity = Math.max(0, (Number(row.unit.quantity) || 0) - row.drop);
      }
      gameState.units[name] = dropEmptyStacks(list);
      continue;
    }
    if (wasFriendlyAtTurnStart(gameState, name, playerId)) continue;
    for (const unit of list) {
      if (unit?.owner !== playerId || !isAirUnitType(unit.type, unitDefs)) continue;
      note(removed, name, unit.type, unit.quantity, playerId);
      unit.quantity = 0;
    }
    gameState.units[name] = dropEmptyStacks(list);
  }
  return removed;
}

export function ncmAirWarningCopy(rows) {
  const list = Array.isArray(rows) ? rows : [];
  const count = list.reduce((sum, row) => sum + (Math.max(0, Number(row?.quantity) || 0)), 0);
  const lines = list
    .filter((row) => (Number(row?.quantity) || 0) > 0)
    .map((row) => `${row.quantity}x ${formatUnitName(row.type)} in ${row.territory}`);
  const carrierWait = list.some((row) => row?.carrierWait && (Number(row?.quantity) || 0) > 0);
  return {
    count,
    title: `${count} aircraft will be destroyed for lack of a landing site`,
    lines,
    ...(carrierWait ? { note: CARRIER_WAIT_NOTE } : {}),
  };
}

export function shouldPromptNcmAirWarning({ isAI = false, count = 0 } = {}) {
  if (isAI) return false;
  return (Number(count) || 0) > 0;
}

// Planes the end-of-NCM warning lists, including ones the carrier-purchase
// exception will keep until Mobilize. Pending named landings are applied
// on a copy. The live board is unchanged.
export function previewNcmAirDestruction(gameState, unitDefs = {}) {
  const playerId = gameState?.currentPlayer?.id;
  if (!gameState || !playerId) return [];
  const savedUnits = gameState.units;
  const savedPending = gameState.pendingAirLandings;
  const savedOrigins = gameState.airUnitOrigins;
  const savedShips = gameState._shipIdCounter;
  const units = JSON.parse(JSON.stringify(savedUnits || {}));
  const pending = JSON.parse(JSON.stringify(savedPending || []));
  try {
    gameState.units = units;
    gameState.pendingAirLandings = pending;
    gameState.airUnitOrigins = JSON.parse(JSON.stringify(savedOrigins || {}));
    if (pending.length && typeof gameState.applyPendingAirLandings === 'function') {
      gameState.applyPendingAirLandings({ notify: false, unitDefs });
    }
    return listIllegalAir(gameState, unitDefs, playerId);
  } finally {
    gameState.units = savedUnits;
    gameState.pendingAirLandings = savedPending;
    gameState.airUnitOrigins = savedOrigins;
    gameState._shipIdCounter = savedShips;
  }
}

// Most expensive first. A tie keeps the earlier stack in this sea zone.
function waitingCraft(stacks, playerId, unitDefs) {
  const rows = [];
  (stacks || []).forEach((unit, index) => {
    if (!unit?.carrierWait || unit.owner !== playerId) return;
    if (!canWaitForPurchasedCarrier(unitDefs, unit)) return;
    const qty = Math.max(0, Number(unit.quantity) || 0);
    if (qty <= 0) return;
    rows.push({
      unit,
      index,
      cost: Number(unitDefs?.[unit.type]?.cost) || 0,
    });
  });
  rows.sort((a, b) => (b.cost - a.cost) || (a.index - b.index));
  return rows;
}

// Load marked planes onto this hull, up to its open slots.
export function embarkWaitingAir(gameState, seaZone, hull, playerId, unitDefs) {
  if (!gameState || !hull || hull.type !== 'carrier' || !playerId) return [];
  const stacks = gameState.units?.[seaZone] || [];
  const picked = [];
  for (const row of waitingCraft(stacks, playerId, unitDefs)) {
    let left = Math.max(0, Number(row.unit.quantity) || 0);
    while (left > 0 && carrierOpenSlots(hull, unitDefs, gameState) > 0) {
      individualizeCarrier(gameState, hull);
      hull.aircraft = hull.aircraft || [];
      hull.aircraft.push({ type: row.unit.type, owner: playerId, carrierWait: true });
      left -= 1;
      const rec = picked.find((item) => item.type === row.unit.type);
      if (rec) rec.quantity += 1;
      else picked.push({ type: row.unit.type, quantity: 1 });
    }
    row.unit.quantity = left;
    if (left <= 0) delete row.unit.carrierWait;
  }
  if (gameState.units) gameState.units[seaZone] = dropEmptyStacks(stacks);
  return picked;
}

export function restoreWaitingAir(gameState, seaZone, hull, picked, playerId) {
  if (!gameState || !playerId) return;
  const stacks = gameState.units?.[seaZone] || (gameState.units[seaZone] = []);
  const aircraft = hull?.aircraft || [];
  for (const row of picked || []) {
    let left = Math.max(0, Number(row?.quantity) || 0);
    if (!row?.type || left <= 0) continue;
    for (let i = aircraft.length - 1; i >= 0 && left > 0; i--) {
      const craft = aircraft[i];
      if (!craft?.carrierWait || craft.type !== row.type) continue;
      if ((craft.owner || playerId) !== playerId) continue;
      aircraft.splice(i, 1);
      left -= 1;
    }
    const give = (Number(row.quantity) || 0) - left;
    if (give <= 0) continue;
    const existing = stacks.find((unit) => (
      unit?.carrierWait && unit.type === row.type && unit.owner === playerId && !unit.id
    ));
    if (existing) existing.quantity = (Number(existing.quantity) || 0) + give;
    else stacks.push({ type: row.type, owner: playerId, quantity: give, carrierWait: true });
  }
}

export function destroyCarrierWaitAir(gameState, playerId) {
  const removed = [];
  if (!gameState || !playerId) return removed;
  for (const [name, stacks] of Object.entries(gameState.units || {})) {
    for (const unit of stacks || []) {
      if (!unit?.carrierWait || unit.owner !== playerId) continue;
      note(removed, name, unit.type, unit.quantity, playerId);
      unit.quantity = 0;
      delete unit.carrierWait;
    }
    gameState.units[name] = dropEmptyStacks(stacks);
  }
  return removed;
}

export function carrierWaitLossCopy(rows, playerName) {
  const who = String(playerName || 'Player').replace(/\s+/g, ' ').trim() || 'Player';
  const list = (Array.isArray(rows) ? rows : []).filter((row) => (Number(row?.quantity) || 0) > 0);
  const lines = list
    .map((row) => formatLogLossLine(who, { [row.type]: Number(row.quantity) || 0 }, row.territory))
    .filter(Boolean);
  if (lines.length > CARRIER_WAIT_LOG_COLLAPSE) {
    const types = {};
    for (const row of list) {
      const qty = Number(row.quantity) || 0;
      if (!row.type || qty <= 0) continue;
      types[row.type] = (types[row.type] || 0) + qty;
    }
    const collapsed = formatLogLossLine(who, types, '');
    return { lines: collapsed ? [collapsed] : lines, collapsed: true };
  }
  return { lines, collapsed: false };
}

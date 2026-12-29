// Local-only pending Combat Move / Non-Combat Move. The board units stay
// where they are until Confirm. Preview copies are for the map only.

import { decomposeMoveSelection, legalMoveForDestination } from './combatMoveEligibility.js';

export function confirmMoveLabel(destName) {
  const name = String(destName || '').trim();
  return name ? `Confirm move ${name}?` : 'Confirm move?';
}

function selectedCounts(selected = {}) {
  const units = {};
  const ships = [];
  const cargo = [];
  const picked = decomposeMoveSelection(selected);
  for (const unit of picked.units) {
    const key = unit.remaining != null ? `${unit.type}@${unit.remaining}` : unit.type;
    units[key] = (units[key] || 0) + (Number(unit.quantity) || 0);
  }
  for (const id of picked.shipIds) ships.push(id);
  for (const row of picked.cargoUnloads) cargo.push(row);
  return { units, ships, cargo, picked };
}

function legalCounts(legal) {
  const units = {};
  for (const unit of legal.units || []) {
    const key = unit.remaining != null ? `${unit.type}@${unit.remaining}` : unit.type;
    units[key] = (units[key] || 0) + (Number(unit.quantity) || 0);
  }
  return {
    units,
    ships: [...(legal.shipIds || []), ...(legal.amphibiousShipIds || [])],
    cargo: legal.cargoUnloads || [],
  };
}

// True only when every selected unit, ship, and cargo row can enter the dest.
export function everySelectedUnitCanReach(gameState, fromName, toName, selected, unitDefs = {}) {
  if (!gameState || !fromName || !toName || fromName === toName) return false;
  const want = selectedCounts(selected);
  const hasPick = Object.values(want.units).some((n) => n > 0)
    || want.ships.length > 0
    || want.cargo.length > 0;
  if (!hasPick) return false;
  const legal = legalMoveForDestination(gameState, fromName, toName, selected, unitDefs);
  const got = legalCounts(legal);
  for (const [key, qty] of Object.entries(want.units)) {
    if ((got.units[key] || 0) < qty) {
      // Grouped air keys may collapse to type-only on the legal row.
      const type = key.includes('@') ? key.slice(0, key.lastIndexOf('@')) : key;
      if ((got.units[type] || 0) < qty && (got.units[key] || 0) < qty) return false;
    }
  }
  for (const id of want.ships) {
    if (!got.ships.includes(id)) return false;
  }
  for (const row of want.cargo) {
    const match = got.cargo.find((item) => (
      item.transportId === row.transportId && item.unitType === row.unitType
    ));
    if (!match || (Number(match.quantity) || 0) < (Number(row.quantity) || 0)) return false;
  }
  const moved = (legal.units || []).length
    + (legal.shipIds || []).length
    + (legal.amphibiousShipIds || []).length
    + (legal.cargoUnloads || []).length;
  return moved > 0;
}

function cloneStack(unit) {
  if (!unit) return unit;
  const copy = { ...unit };
  if (Array.isArray(unit.cargo)) copy.cargo = unit.cargo.map((item) => ({ ...item }));
  if (Array.isArray(unit.aircraft)) copy.aircraft = unit.aircraft.map((item) => ({ ...item }));
  return copy;
}

export function cloneUnitsMap(units) {
  const out = {};
  for (const [name, stacks] of Object.entries(units || {})) {
    out[name] = (stacks || []).map(cloneStack);
  }
  return out;
}

function takeFromStack(stacks, pred, qty) {
  let left = Math.max(0, Number(qty) || 0);
  for (const unit of stacks) {
    if (left <= 0) break;
    if (!pred(unit)) continue;
    const have = Math.max(0, Number(unit.quantity) || 0);
    const take = Math.min(have, left);
    unit.quantity = have - take;
    left -= take;
  }
  return stacks.filter((unit) => (Number(unit.quantity) || 0) > 0 || unit.id);
}

function addToTerritory(units, name, stack) {
  if (!units[name]) units[name] = [];
  const list = units[name];
  if (stack.id) {
    list.push(stack);
    return;
  }
  const existing = list.find((unit) => (
    unit.type === stack.type
    && unit.owner === stack.owner
    && !unit.id
    && (unit.remaining == null || unit.remaining === stack.remaining)
  ));
  if (existing) existing.quantity = (Number(existing.quantity) || 0) + (Number(stack.quantity) || 0);
  else list.push(stack);
}

// Display-only copy of units after a pending move. Original map is untouched.
export function previewUnitsForPendingMove(gameState, fromName, toName, selected, unitDefs = {}) {
  if (!everySelectedUnitCanReach(gameState, fromName, toName, selected, unitDefs)) return null;
  const legal = legalMoveForDestination(gameState, fromName, toName, selected, unitDefs);
  const preview = cloneUnitsMap(gameState.units);
  const owner = gameState.currentPlayer?.id;
  let from = preview[fromName] ? preview[fromName].map(cloneStack) : [];

  for (const unit of legal.units || []) {
    const qty = Number(unit.quantity) || 0;
    if (qty <= 0) continue;
    const moving = from.find((row) => row.type === unit.type && row.owner === owner && !row.id);
    from = takeFromStack(from, (row) => row.type === unit.type && row.owner === owner && !row.id, qty);
    addToTerritory(preview, toName, {
      type: unit.type,
      quantity: qty,
      owner,
      remaining: unit.remaining,
      moved: true,
      ...(moving?.id ? { id: moving.id } : {}),
    });
  }

  for (const id of legal.shipIds || []) {
    const idx = from.findIndex((row) => row.id === id);
    if (idx < 0) continue;
    const [ship] = from.splice(idx, 1);
    addToTerritory(preview, toName, { ...cloneStack(ship), moved: true });
  }

  const unloadIds = [
    ...(legal.amphibiousShipIds || []),
  ];
  for (const id of unloadIds) {
    const hull = from.find((row) => row.id === id);
    if (!hull) continue;
    for (const item of hull.cargo || []) {
      if (!item || item.moved) continue;
      addToTerritory(preview, toName, {
        type: item.type,
        quantity: 1,
        owner: item.owner || owner,
        moved: true,
      });
    }
    hull.cargo = [];
  }

  for (const row of legal.cargoUnloads || []) {
    const hull = from.find((item) => item.id === row.transportId);
    if (!hull) continue;
    let left = Number(row.quantity) || 0;
    const kept = [];
    for (const item of hull.cargo || []) {
      if (left > 0 && item?.type === row.unitType && !item.moved) {
        addToTerritory(preview, toName, {
          type: item.type,
          quantity: 1,
          owner: item.owner || owner,
          moved: true,
        });
        left -= 1;
      } else kept.push(item);
    }
    hull.cargo = kept;
  }

  preview[fromName] = from.filter((unit) => (Number(unit.quantity) || 0) > 0 || unit.id);
  return preview;
}

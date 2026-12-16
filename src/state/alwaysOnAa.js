// Always On AA. Off unless the host turns it on. A missing field loads off.
// Flyover shots are queued on the synced doc for the open move phase and
// cleared when that phase ends. Rolls use the synced die so every peer
// that resolves the same queue gets the same hits.

import { aaGunDefendValue } from './radioDeception.js';
import { removeParadropInfantry } from './paratroopers.js';
import { enemyFactoryAt } from './strategicBombing.js';

export function alwaysOnAaEnabled(gameState) {
  return gameState?.gameOptions?.alwaysOnAA === true;
}

export function enemyAaGunOwner(gameState, name, playerId) {
  if (!gameState || !name || !playerId) return null;
  const gun = (gameState.units?.[name] || []).find((unit) => (
    unit?.type === 'aaGun'
    && (Number(unit.quantity) || 0) > 0
    && unit.owner
    && unit.owner !== playerId
    && !gameState.areAllies?.(playerId, unit.owner)
  ));
  return gun?.owner || null;
}

export function airMovePath(gameState, from, to) {
  if (!from) return [];
  if (!to || from === to) return [from];
  const reachable = gameState?.getReachableTerritoriesForAir?.(from, 99, null, false);
  const info = reachable?.get?.(to);
  if (Array.isArray(info?.path) && info.path.length) return info.path.slice();
  return [from, to];
}

function airRows(units, unitDefs) {
  const rows = [];
  for (const unit of units || []) {
    if (!unitDefs?.[unit?.type]?.isAir) continue;
    const quantity = Math.max(0, Math.floor(Number(unit.quantity) || 0));
    if (quantity <= 0) continue;
    rows.push({ type: unit.type, quantity });
  }
  return rows;
}

function airOverlap(units, aircraft) {
  const want = new Set((aircraft || []).map((row) => row.type));
  return (units || []).some((unit) => want.has(unit?.type) && (Number(unit.quantity) || 0) > 0);
}

// The popup is only for AA that will actually fire at this move.
// Toggle on: any enemy AA the flight enters, including the destination.
// Toggle off: Combat Movement into a territory whose AA fires (the
// destination gun, or a bomber raid on an enemy factory). Non-combat
// with the toggle off does not warn. The map skull on a flight home stays.
export function airMoveIncursAaWarning(gameState, from, to, units, unitDefs) {
  const owner = gameState?.currentPlayer?.id;
  const air = airRows(units, unitDefs);
  if (!owner || !air.length) return false;
  const entered = airMovePath(gameState, from, to).filter((name) => name !== from);
  const aaNames = entered.filter((name) => enemyAaGunOwner(gameState, name, owner));
  if (alwaysOnAaEnabled(gameState)) return aaNames.length > 0;
  if (gameState?.turnPhase !== 'combat_move') return false;
  if (aaNames.includes(to)) return true;
  const bombing = air.some((row) => row.type === 'bomber');
  return bombing && !!enemyFactoryAt(gameState, to, owner);
}

export function flyoverShotsForMove(gameState, { moveId, from, to, units, unitDefs, owner, path } = {}) {
  if (!alwaysOnAaEnabled(gameState)) return [];
  const air = airRows(units, unitDefs);
  if (!owner || !air.length || !moveId) return [];
  const route = Array.isArray(path) && path.length >= 2 ? path : airMovePath(gameState, from, to);
  const shots = [];
  for (const name of route) {
    if (name === from) continue;
    const gunOwner = enemyAaGunOwner(gameState, name, owner);
    if (!gunOwner) continue;
    shots.push({
      moveId,
      owner,
      territory: name,
      gunOwner,
      aircraft: air.map((row) => ({ type: row.type, quantity: row.quantity })),
    });
  }
  return shots;
}

// A shot whose aircraft are still sitting in that AA territory is the
// destination. Combat AA fires there. A later hop makes it a flyover.
export function activeFlyoverShots(pending, history) {
  const moves = Array.isArray(history) ? history : [];
  const out = [];
  for (const shot of pending || []) {
    const idx = moves.findIndex((move) => move && move.id === shot?.moveId);
    if (idx < 0) continue;
    let at = moves[idx].to;
    for (let i = idx + 1; i < moves.length; i += 1) {
      const later = moves[i];
      if (!later || later.player !== shot.owner || later.from !== at) continue;
      if (!airOverlap(later.units, shot.aircraft)) continue;
      at = later.to;
    }
    if (at === shot.territory) continue;
    // The move that crossed this gun. A later hop only changes where the
    // aircraft now sit. Carrying is that move's own flag.
    out.push({ ...shot, removeFrom: at, carrying: moves[idx]?.paradrop === true });
  }
  return out;
}

export function dropFlyoverShots(pending, moveIds) {
  const drop = new Set((moveIds || []).filter(Boolean));
  return (pending || []).filter((shot) => shot && !drop.has(shot.moveId));
}

function mergeAircraft(into, rows) {
  for (const row of rows || []) {
    const qty = Math.max(0, Math.floor(Number(row?.quantity) || 0));
    if (!row?.type || qty <= 0) continue;
    const found = into.find((item) => item.type === row.type);
    if (found) found.quantity += qty;
    else into.push({ type: row.type, quantity: qty });
  }
}

// Keep the faces on the queued shots so a reload of the open casualty
// dialog does not roll again. Still the same pendingFlyoverAa field.
export function stampFlyoverRolls(pending, groups) {
  const byTerritory = new Map((groups || []).map((group) => [group.territory, group]));
  return (pending || []).map((shot) => {
    const group = byTerritory.get(shot?.territory);
    if (!group) return shot;
    return {
      ...shot,
      rolled: true,
      rolls: (group.rolls || []).map((row) => ({ roll: row.roll, hit: !!row.hit })),
      hits: group.hits || 0,
    };
  });
}

// One plane per aircraft, in the order every peer rebuilds: shot order,
// then the aircraft rows on that shot, then the index inside the row.
// Each plane keeps the territory it ended in. Nothing extra is stored.
function flyoverPlanes(shots) {
  const planes = [];
  const seen = {};
  for (const shot of shots || []) {
    for (const row of shot?.aircraft || []) {
      const qty = Math.max(0, Math.floor(Number(row?.quantity) || 0));
      if (!row?.type || qty <= 0) continue;
      for (let i = 0; i < qty; i += 1) {
        const n = seen[row.type] || 0;
        seen[row.type] = n + 1;
        planes.push({
          id: `${row.type}#${n}`,
          type: row.type,
          removeFrom: shot.removeFrom || null,
          moveId: shot.moveId || null,
          carrying: shot.carrying === true,
        });
      }
    }
  }
  return planes;
}

function bindFlyoverRolls(planes, rolls) {
  return (rolls || []).map((row, index) => {
    const plane = planes[index];
    return {
      roll: Math.max(1, Math.min(6, Math.floor(Number(row?.roll) || 1))),
      hit: !!row?.hit,
      planeId: plane?.id || null,
      type: plane?.type || null,
      removeFrom: plane?.removeFrom || null,
      moveId: plane?.moveId || null,
      carrying: plane?.carrying === true,
    };
  });
}

export function planFlyoverResolution(gameState, unitDefs = {}) {
  void unitDefs;
  const active = activeFlyoverShots(gameState?.pendingFlyoverAa, gameState?.moveHistory);
  const groups = [];
  const byTerritory = new Map();
  for (const shot of active) {
    let group = byTerritory.get(shot.territory);
    if (!group) {
      group = {
        territory: shot.territory,
        gunOwner: shot.gunOwner || null,
        owner: shot.owner,
        need: aaGunDefendValue(gameState, shot.gunOwner),
        aircraft: [],
        shots: [],
        planes: [],
        rolls: [],
        hits: 0,
      };
      byTerritory.set(shot.territory, group);
      groups.push(group);
    }
    mergeAircraft(group.aircraft, shot.aircraft);
    group.shots.push(shot);
  }
  for (const group of groups) {
    group.planes = flyoverPlanes(group.shots);
    const stored = (active || []).find((shot) => (
      shot.territory === group.territory
      && shot.rolled === true
      && Array.isArray(shot.rolls)
      && shot.rolls.length > 0
    ));
    if (stored) {
      group.rolls = bindFlyoverRolls(group.planes, stored.rolls);
    } else {
      const faces = [];
      for (let i = 0; i < group.planes.length; i += 1) {
        const roll = typeof gameState._rollDie === 'function'
          ? gameState._rollDie({
            context: 'aa',
            side: 'defender',
            unit: 'aaGun',
            need: group.need,
            playerSeat: group.gunOwner,
            territory: group.territory,
          })
          : 1;
        const face = Math.max(1, Math.min(6, Math.floor(Number(roll) || 1)));
        faces.push({ roll: face, hit: face <= group.need });
      }
      group.rolls = bindFlyoverRolls(group.planes, faces);
    }
    group.hits = group.rolls.filter((row) => row.hit).length;
  }
  return groups;
}

// Remove one aircraft of this type. A carrying hit prefers the stack
// that was dropped this turn. A non-carrying hit prefers the other stack,
// so two bombers that ended together do not share a casualty.
function takeOnePlane(gameState, territory, owner, type, { carrying = false } = {}) {
  const stacks = gameState?.units?.[territory] || [];
  const living = (unit) => unit && unit.type === type && unit.owner === owner && (Number(unit.quantity) || 0) > 0;
  let unit = stacks.find((row) => living(row) && !!row.paradropTurn === !!carrying);
  if (!unit) unit = stacks.find((row) => living(row));
  if (!unit) return { taken: 0, carryingLost: false };
  const carryingLost = !!unit.paradropTurn;
  unit.quantity = (Number(unit.quantity) || 0) - 1;
  if (gameState?.units) {
    gameState.units[territory] = stacks.filter((row) => (
      (Number(row?.quantity) || 0) > 0 || row?.type === 'factory'
    ));
  }
  const remain = (gameState?.units?.[territory] || []).some((row) => (
    row?.type === type && row?.owner === owner && (Number(row.quantity) || 0) > 0
  ));
  if (!remain && gameState?.airUnitOrigins?.[territory]) {
    delete gameState.airUnitOrigins[territory][type];
    if (!Object.keys(gameState.airUnitOrigins[territory]).length) {
      delete gameState.airUnitOrigins[territory];
    }
  }
  return { taken: 1, carryingLost };
}

// Each hit removes the plane that die was rolled against, from the
// territory that plane ended in. A passed choice is ignored. Only a hit
// on a carrying bomber removes its infantry.
export function applyFlyoverPlan(gameState, groups) {
  const summary = [];
  for (const group of groups || []) {
    const losses = {};
    const planes = group.planes || [];
    for (let i = 0; i < (group.rolls || []).length; i += 1) {
      const roll = group.rolls[i];
      if (!roll?.hit) continue;
      const plane = planes[i] || {};
      const type = roll.type || plane.type;
      const from = roll.removeFrom || plane.removeFrom;
      if (!type || !from) continue;
      const carrying = roll.carrying != null ? !!roll.carrying : !!plane.carrying;
      const taken = takeOnePlane(gameState, from, group.owner, type, { carrying });
      if (taken.taken <= 0) continue;
      losses[type] = (losses[type] || 0) + taken.taken;
      if (taken.carryingLost) {
        const cargo = removeParadropInfantry(gameState?.units?.[from], 1);
        if (cargo > 0) losses.infantry = (losses.infantry || 0) + cargo;
      }
    }
    summary.push({
      territory: group.territory,
      owner: group.owner,
      gunOwner: group.gunOwner,
      hits: group.hits,
      rolls: group.rolls,
      losses,
    });
  }
  return summary;
}

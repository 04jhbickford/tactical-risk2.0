// Always On AA. Off unless the host turns it on. A missing field loads off.
// Flyover shots are queued on the synced doc for the open move phase and
// cleared when that phase ends. Rolls use the synced die so every peer
// that resolves the same queue gets the same hits.

import { aaGunDefendValue } from './radioDeception.js';
import { cheapestAaCasualties } from './aaFire.js';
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

export function flyoverShotsForMove(gameState, { moveId, from, to, units, unitDefs, owner } = {}) {
  if (!alwaysOnAaEnabled(gameState)) return [];
  const air = airRows(units, unitDefs);
  if (!owner || !air.length || !moveId) return [];
  const shots = [];
  for (const name of airMovePath(gameState, from, to)) {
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
    out.push({ ...shot, removeFrom: at });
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

export function planFlyoverResolution(gameState, unitDefs = {}) {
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
        removals: [],
        rolls: [],
        hits: 0,
        preselect: {},
      };
      byTerritory.set(shot.territory, group);
      groups.push(group);
    }
    mergeAircraft(group.aircraft, shot.aircraft);
    for (const row of shot.aircraft || []) {
      group.removals.push({
        removeFrom: shot.removeFrom,
        type: row.type,
        quantity: row.quantity,
      });
    }
  }
  for (const group of groups) {
    const count = group.aircraft.reduce((sum, row) => sum + row.quantity, 0);
    const stored = (active || []).find((shot) => (
      shot.territory === group.territory
      && shot.rolled === true
      && Array.isArray(shot.rolls)
      && shot.rolls.length > 0
    ));
    if (stored) {
      group.rolls = stored.rolls.map((row) => ({
        roll: Math.max(1, Math.min(6, Math.floor(Number(row?.roll) || 1))),
        hit: !!row?.hit,
      }));
      group.hits = group.rolls.filter((row) => row.hit).length;
    } else {
      for (let i = 0; i < count; i += 1) {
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
        const hit = face <= group.need;
        group.rolls.push({ roll: face, hit });
        if (hit) group.hits += 1;
      }
    }
    group.preselect = cheapestAaCasualties(
      group.aircraft.map((row) => ({ type: row.type, quantity: row.quantity })),
      group.hits,
      unitDefs,
    );
  }
  return groups;
}

export function clampAaPick(aircraft, hits, picked, unitDefs) {
  const avail = {};
  for (const row of aircraft || []) {
    const qty = Math.max(0, Math.floor(Number(row?.quantity) || 0));
    if (!row?.type || qty <= 0) continue;
    avail[row.type] = (avail[row.type] || 0) + qty;
  }
  const out = {};
  let left = Math.max(0, Math.floor(Number(hits) || 0));
  for (const [type, raw] of Object.entries(picked || {})) {
    if (left <= 0) break;
    const take = Math.min(left, avail[type] || 0, Math.max(0, Math.floor(Number(raw) || 0)));
    if (take <= 0) continue;
    out[type] = take;
    avail[type] -= take;
    left -= take;
  }
  if (left > 0) {
    const extra = cheapestAaCasualties(
      Object.entries(avail).map(([type, quantity]) => ({ type, quantity })),
      left,
      unitDefs,
    );
    for (const [type, n] of Object.entries(extra)) {
      out[type] = (out[type] || 0) + n;
    }
  }
  return out;
}

function takeFromTerritory(gameState, territory, owner, type, count) {
  let left = Math.max(0, Math.floor(Number(count) || 0));
  const stacks = gameState?.units?.[territory] || [];
  for (const unit of stacks) {
    if (left <= 0) break;
    if (!unit || unit.type !== type || unit.owner !== owner) continue;
    const qty = Math.max(0, Math.floor(Number(unit.quantity) || 0));
    const take = Math.min(qty, left);
    if (take <= 0) continue;
    unit.quantity = qty - take;
    left -= take;
  }
  if (gameState?.units) {
    gameState.units[territory] = stacks.filter((unit) => (
      (Number(unit?.quantity) || 0) > 0 || unit?.type === 'factory'
    ));
  }
  const remain = (gameState?.units?.[territory] || []).some((unit) => (
    unit?.type === type && unit?.owner === owner && (Number(unit.quantity) || 0) > 0
  ));
  if (!remain && gameState?.airUnitOrigins?.[territory]) {
    delete gameState.airUnitOrigins[territory][type];
    if (!Object.keys(gameState.airUnitOrigins[territory]).length) {
      delete gameState.airUnitOrigins[territory];
    }
  }
  return Math.max(0, Math.floor(Number(count) || 0)) - left;
}

export function applyFlyoverPlan(gameState, groups, choicesByTerritory, unitDefs = {}) {
  const summary = [];
  for (const group of groups || []) {
    const choice = choicesByTerritory && Object.prototype.hasOwnProperty.call(choicesByTerritory, group.territory)
      ? choicesByTerritory[group.territory]
      : group.preselect;
    const picked = { ...clampAaPick(group.aircraft, group.hits, choice, unitDefs) };
    const losses = {};
    for (const row of group.removals || []) {
      const want = Math.min(row.quantity, picked[row.type] || 0);
      if (want <= 0) continue;
      const taken = takeFromTerritory(gameState, row.removeFrom, group.owner, row.type, want);
      if (taken <= 0) continue;
      picked[row.type] = Math.max(0, (picked[row.type] || 0) - taken);
      losses[row.type] = (losses[row.type] || 0) + taken;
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

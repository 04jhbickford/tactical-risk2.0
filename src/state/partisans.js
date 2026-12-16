// Battle Sphere Partisans. At the end of the owner's turn, each land
// territory they hold that contains only their infantry, 0 to 2 of them,
// gains one infantry. A factory, an AA gun, and any other non-infantry
// unit are units and block. The garrison is not a unit for this count.
// The infantry added to the board are the synced result. A turnEvents
// row, which the doc already stores, stops a second pass from spawning
// again. No new field is written.

import { battleSphereEnabled } from './battleSphere.js';
import { GARRISON } from './garrison.js';
import { playerHasTech } from './techStats.js';

export const PARTISANS = 'partisans';
export const PARTISANS_CAP = 3;
export const PARTISANS_LOG_COLLAPSE = 8;

export const BATTLE_SPHERE_PARTISANS_TECH = Object.freeze({
  [PARTISANS]: Object.freeze({
    name: 'Partisans',
    description: 'Each owned land territory with only 0, 1, or 2 infantry gains 1 infantry at the end of your turn, up to 3',
  }),
});

export function playerHasPartisans(gameState, playerId) {
  if (!battleSphereEnabled(gameState?.gameOptions)) return false;
  return playerHasTech(gameState, playerId, PARTISANS);
}

function livingCount(unit) {
  return Math.max(0, Math.floor(Number(unit?.quantity) || 0));
}

// True when this territory should gain one infantry.
export function territoryQualifiesForPartisans(gameState, playerId, territoryName) {
  if (!gameState || !playerId || !territoryName) return false;
  const zone = gameState.territoryByName?.[territoryName];
  if (!zone || zone.isWater || zone.impassable) return false;
  const owner = gameState.getOwner?.(territoryName) ?? gameState.territoryState?.[territoryName]?.owner;
  if (owner !== playerId) return false;
  let infantry = 0;
  for (const unit of gameState.units?.[territoryName] || []) {
    const n = livingCount(unit);
    if (n <= 0 || !unit?.type || unit.type === GARRISON) continue;
    if (unit.type === 'infantry' && unit.owner === playerId) {
      infantry += n;
      continue;
    }
    return false;
  }
  return infantry < PARTISANS_CAP;
}

export function qualifyingPartisanTerritories(gameState, playerId) {
  if (!playerHasPartisans(gameState, playerId)) return [];
  const names = new Set();
  for (const row of gameState?.territories || []) {
    if (row?.name) names.add(row.name);
  }
  for (const name of Object.keys(gameState?.territoryState || {})) names.add(name);
  const out = [];
  for (const name of names) {
    if (territoryQualifiesForPartisans(gameState, playerId, name)) out.push(name);
  }
  out.sort((a, b) => a.localeCompare(b));
  return out;
}

export function partisansLogLines(playerName, territories) {
  const name = String(playerName || 'Player');
  const list = (territories || []).filter(Boolean);
  if (list.length > PARTISANS_LOG_COLLAPSE) {
    return [`Partisans: ${name} +1 infantry in ${list.length} territories`];
  }
  return list.map((territory) => `Partisans: ${name} +1 infantry in ${territory}`);
}

function addInfantry(gameState, territoryName, playerId) {
  if (!gameState.units) gameState.units = {};
  const stacks = gameState.units[territoryName] || (gameState.units[territoryName] = []);
  const stack = stacks.find((unit) => (
    unit?.type === 'infantry' && unit.owner === playerId && !unit.id && !unit.moved
  ));
  if (stack) stack.quantity = livingCount(stack) + 1;
  else stacks.push({ type: 'infantry', quantity: 1, owner: playerId });
}

export function partisansAlreadySpawned(gameState, playerId) {
  const round = Number(gameState?.round) || 1;
  return (gameState?.turnEvents || []).some((ev) => (
    ev
    && ev.type === 'partisans'
    && ev.playerId === playerId
    && Number(ev.round) === round
    && ev.undone !== true
  ));
}

// Adds the infantry and the log rows. A second call in the same round
// does nothing. Returns the log lines, or [] when nothing spawned.
export function spawnPartisans(gameState, playerId) {
  if (!playerHasPartisans(gameState, playerId)) return [];
  if (partisansAlreadySpawned(gameState, playerId)) return [];
  const names = qualifyingPartisanTerritories(gameState, playerId);
  if (!names.length) return [];
  for (const name of names) addInfantry(gameState, name, playerId);
  const player = gameState.getPlayer?.(playerId);
  const lines = partisansLogLines(player?.name || playerId, names);
  if (!gameState.turnEvents) gameState.turnEvents = [];
  const round = Number(gameState.round) || 1;
  for (const message of lines) {
    gameState.turnEvents.push({
      type: 'partisans',
      playerId,
      round,
      turnOwnerId: playerId,
      timestamp: Date.now(),
      message,
    });
  }
  return lines;
}

// City State. The values follow the player who owns the tech and still
// holds the territory they chose. gameOptions is imported here, not from
// economyTechs, so that file does not cycle back through the tech catalog.

import { capitalFactoryOutputValue, capitalIpcValue } from '../gameOptions.js';
import { CITY_STATE } from './economyTechs.js';
import { playerHasTech } from './techStats.js';

export function cityStateIpcAmount(gameOptions) {
  return Math.floor(capitalIpcValue(gameOptions) / 2);
}

export function cityStateFactoryAmount(gameOptions) {
  return Math.floor(capitalFactoryOutputValue(gameOptions) / 2);
}

export function cityStateTerritoryName(gameState, playerId) {
  const name = gameState?.playerState?.[playerId]?.cityStateTerritory;
  return typeof name === 'string' && name ? name : null;
}

function territoryIsCapital(gameState, name) {
  if (!name) return false;
  if (gameState?.territoryState?.[name]?.isCapital) return true;
  return (gameState?.players || []).some((player) => (
    gameState.playerState?.[player.id]?.capitalTerritory === name
  ));
}

// Land the owner holds that is not any power's capital. Map order, then
// any owned land that is only on the save.
export function eligibleCityStateTerritories(gameState, playerId) {
  if (!gameState || !playerId) return [];
  const names = (gameState.territories || []).map((row) => row?.name).filter(Boolean);
  const seen = new Set();
  const out = [];
  const consider = (name) => {
    if (!name || seen.has(name)) return;
    seen.add(name);
    const zone = gameState.territoryByName?.[name];
    if (!zone || zone.isWater) return;
    const owner = gameState.getOwner?.(name) ?? gameState.territoryState?.[name]?.owner;
    if (owner !== playerId) return;
    if (territoryIsCapital(gameState, name)) return;
    out.push(name);
  };
  for (const name of names) consider(name);
  for (const name of Object.keys(gameState.territoryState || {})) consider(name);
  return out;
}

// Highest map IPC. A tie keeps the earlier territory.
export function pickCityStateTerritory(gameState, playerId) {
  let best = null;
  let bestIpc = -1;
  for (const name of eligibleCityStateTerritories(gameState, playerId)) {
    const ipc = Number(gameState.territoryByName?.[name]?.production) || 0;
    if (!best || ipc > bestIpc) {
      best = name;
      bestIpc = ipc;
    }
  }
  return best;
}

// The player who still has the tech and named this territory. Capture
// does not clear the name. Null when nobody's City State is this land.
export function cityStateSourceId(gameState, territoryName) {
  if (!territoryName) return null;
  for (const [id, row] of Object.entries(gameState?.playerState || {})) {
    if (row?.cityStateTerritory !== territoryName) continue;
    if (!playerHasTech(gameState, id, CITY_STATE)) continue;
    return id;
  }
  return null;
}

// IPC for whoever currently holds the City State territory. The increased
// value stays after an enemy capture. Otherwise null.
export function cityStateIncome(gameState, playerId, territoryName) {
  if (!playerId || !territoryName) return null;
  if (!cityStateSourceId(gameState, territoryName)) return null;
  const owner = gameState.getOwner?.(territoryName) ?? gameState.territoryState?.[territoryName]?.owner;
  if (owner !== playerId) return null;
  return cityStateIpcAmount(gameState?.gameOptions);
}

// Factory output only while the tech owner holds it. A captor keeps a
// normal minor factory. Otherwise null.
export function cityStateFactoryBase(gameState, territoryName, ownerId) {
  if (!ownerId || cityStateSourceId(gameState, territoryName) !== ownerId) return null;
  return cityStateFactoryAmount(gameState?.gameOptions);
}

export function cityStateLogLine(territoryName) {
  if (!territoryName) return 'City State: no eligible territory';
  return `City State: ${territoryName} (factory + AA gun)`;
}

export function cityStateTargetRows(gameState, playerId) {
  return eligibleCityStateTerritories(gameState, playerId).map((name) => ({
    name,
    ipc: Number(gameState.territoryByName?.[name]?.production) || 0,
  }));
}

// Battle Sphere economy techs. The effect follows the player who owns
// the tech id. Classic and Expanded games do not research these ids.
// Dice are rolled by the caller through GameState._rollDie, once, and the
// IPC change is what gets saved.

import { playerHasTech } from './techStats.js';

export const WAR_BONDS = 'warBonds';
export const INCREASED_PRODUCTION = 'increasedProduction';
export const CONVOY_BLOCKADES = 'convoyBlockades';
export const INDUSTRIAL_ESPIONAGE = 'industrialEspionage';
export const CITY_STATE = 'cityState';

export const INCREASED_PRODUCTION_BONUS = 5;

export const BATTLE_SPHERE_ECONOMY_TECH = Object.freeze({
  [WAR_BONDS]: Object.freeze({
    name: 'War Bonds',
    description: 'Collect Income adds 2d6 IPCs',
  }),
  [INCREASED_PRODUCTION]: Object.freeze({
    name: 'Increased Production',
    description: 'Each factory places 5 more units',
  }),
  [CONVOY_BLOCKADES]: Object.freeze({
    name: 'Convoy Blockades',
    description: 'Collect Income adds 2 IPCs per land bridge you hold with a warship and no enemy warship',
  }),
  [INDUSTRIAL_ESPIONAGE]: Object.freeze({
    name: 'Industrial Espionage',
    description: 'Choose one opponent. At the beginning of their next turn they lose 2d6 IPCs',
  }),
  [CITY_STATE]: Object.freeze({
    name: 'City State',
    description: 'One territory is worth half a capital, with a factory and an AA gun. You cannot place units in the City State factory on the first turn it becomes a City State.',
  }),
});

const COMBAT_NAVAL = new Set(['submarine', 'destroyer', 'cruiser', 'battleship', 'carrier']);

export function increasedProductionBonus(gameState, ownerId) {
  return playerHasTech(gameState, ownerId, INCREASED_PRODUCTION) ? INCREASED_PRODUCTION_BONUS : 0;
}

export function isCombatNavalType(type, defs) {
  if (!type || type === 'transport') return false;
  const def = defs?.[type];
  if (def) return !!def.isSea;
  return COMBAT_NAVAL.has(type);
}

function zoneNavalFlags(gameState, zone, playerId, defs) {
  let own = false;
  let enemy = false;
  for (const unit of gameState?.units?.[zone] || []) {
    if (!isCombatNavalType(unit?.type, defs)) continue;
    if ((Number(unit.quantity) || 0) <= 0 || !unit.owner) continue;
    if (unit.owner === playerId) own = true;
    else if (!gameState.areAllies?.(playerId, unit.owner)) enemy = true;
  }
  return { own, enemy };
}

// One land-bridge pair. Qualifies when the owner has a non-transport
// combat ship in any sea zone the bridge crosses, and no enemy combat
// ship in any of those zones. Allied ships do neither.
export function bridgeQualifiesForConvoy(gameState, playerId, t1, t2) {
  const zones = gameState?.landBridgeSeaZones?.(t1, t2) || [];
  if (!zones.length || !playerId) return false;
  const defs = gameState._unitDefs || gameState.unitDefs || null;
  let own = false;
  let enemy = false;
  for (const zone of zones) {
    const hit = zoneNavalFlags(gameState, zone, playerId, defs);
    if (hit.own) own = true;
    if (hit.enemy) enemy = true;
  }
  return own && !enemy;
}

export function convoyBlockadeIpc(gameState, playerId) {
  if (!playerHasTech(gameState, playerId, CONVOY_BLOCKADES)) return 0;
  if (typeof gameState?.activeLandBridges !== 'function') return 0;
  let bridges = 0;
  for (const pair of gameState.activeLandBridges() || []) {
    if (!pair || pair.length < 2) continue;
    if (bridgeQualifiesForConvoy(gameState, playerId, pair[0], pair[1])) bridges += 1;
  }
  return bridges * 2;
}

// Projected income may name the dice. It does not invent their total.
export function incomeTechNotes(gameState, playerId) {
  if (!playerId || !gameState) return [];
  if (typeof gameState.canCollectIncome === 'function' && !gameState.canCollectIncome(playerId)) {
    return [];
  }
  const notes = [];
  if (playerHasTech(gameState, playerId, WAR_BONDS)) {
    notes.push({ label: 'War Bonds', text: '+2d6' });
  }
  const convoy = convoyBlockadeIpc(gameState, playerId);
  if (convoy > 0) notes.push({ label: 'Convoy Blockades', text: `+${convoy}` });
  return notes;
}

export function warBondsLogLine(gained) {
  return `War Bonds IPC Gained ${Math.max(0, Math.floor(Number(gained) || 0))}`;
}

export function convoyLogLine(gained) {
  return `Convoy Blockades IPC Gained ${Math.max(0, Math.floor(Number(gained) || 0))}`;
}

export function espionageLogLine(playerName, lost) {
  const name = String(playerName || 'Player');
  const n = Math.max(0, Math.floor(Number(lost) || 0));
  return `IPC Sabotage from ${name} does ${n} IPCs loss`;
}

export function startingIpcsLogLine(ipcs) {
  return `Starting IPCs: ${Math.max(0, Math.floor(Number(ipcs) || 0))}`;
}

export function espionageTakenLogLine(lost) {
  return `Industrial Espionage: ${Math.max(0, Math.floor(Number(lost) || 0))} IPCs taken`;
}

export function finalIpcsLogLine(ipcs) {
  return `Final available IPCs: ${Math.max(0, Math.floor(Number(ipcs) || 0))}`;
}

export function repairFactoryLogLine(territory, amount) {
  const place = String(territory || '').replace(/\s+/g, ' ').trim() || 'factory';
  const n = Math.max(0, Math.floor(Number(amount) || 0));
  return `Repaired ${place} factory: ${n} IPCs`;
}

export function espionageMissedLogLine(targetName) {
  const name = String(targetName || 'Opponent').replace(/\s+/g, ' ').trim() || 'Opponent';
  return `Industrial Espionage found no target: ${name} is out of the game`;
}

// Living, non-allied opponents. The saboteur is not a target.
export function espionageTargets(gameState, playerId) {
  if (!gameState || !playerId) return [];
  return (gameState.players || []).filter((player) => {
    if (!player || player.id === playerId) return false;
    if (gameState.areAllies?.(playerId, player.id)) return false;
    if (typeof gameState._isOutOfPlay === 'function' && gameState._isOutOfPlay(player)) return false;
    return true;
  });
}

// Most IPCs. A tie goes to whoever is sooner after the saboteur in turn order.
export function pickEspionageTarget(gameState, playerId, targets) {
  const players = gameState?.players || [];
  const ids = new Set((targets || []).map((player) => player.id));
  const start = players.findIndex((player) => player.id === playerId);
  const origin = start < 0 ? 0 : start;
  const ordered = [];
  for (let step = 1; step <= players.length; step += 1) {
    const player = players[(origin + step) % players.length];
    if (player && ids.has(player.id)) ordered.push(player);
  }
  let best = null;
  let bestIpc = -1;
  for (const player of ordered) {
    const ipc = Math.max(0, Math.floor(Number(gameState.playerState?.[player.id]?.ipcs) || 0));
    if (!best || ipc > bestIpc) {
      best = player;
      bestIpc = ipc;
    }
  }
  return best;
}

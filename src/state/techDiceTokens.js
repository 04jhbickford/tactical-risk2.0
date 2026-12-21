// Battle Sphere keep-dice live on the category they were bought for.
// Old saves omit techTokensByGroup and keep the generic techTokens count.

import { BATTLE_SPHERE_GROUPS } from './battleSphere.js';

export const BATTLE_SPHERE_GROUP_IDS = Object.freeze(BATTLE_SPHERE_GROUPS.map((group) => group.id));

export function emptyTechTokensByGroup() {
  return { air: 0, naval: 0, land: 0, economy: 0 };
}

export function normalizeTechTokensByGroup(raw) {
  const out = emptyTechTokensByGroup();
  if (!raw || typeof raw !== 'object') return out;
  for (const id of BATTLE_SPHERE_GROUP_IDS) {
    out[id] = Math.max(0, Math.floor(Number(raw[id]) || 0));
  }
  return out;
}

export function techTokensByGroupTotal(map) {
  const row = normalizeTechTokensByGroup(map);
  return BATTLE_SPHERE_GROUP_IDS.reduce((sum, id) => sum + row[id], 0);
}

export function groupsWithCarriedTechTokens(techState) {
  const map = normalizeTechTokensByGroup(techState?.techTokensByGroup);
  return BATTLE_SPHERE_GROUP_IDS.filter((id) => map[id] > 0);
}

// Keep Dice Tokens: one die is spent per granted technology. Misses and
// unused 6s stay for the next round. Keep off spends every rolled die.
export function techDiceKeptAfterRoll(dice, granted, keep) {
  if (!keep) return 0;
  const n = Math.max(0, Math.floor(Number(dice) || 0));
  const used = Math.max(0, Math.floor(Number(granted) || 0));
  return Math.max(0, n - used);
}

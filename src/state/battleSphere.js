// Battle Sphere tech set. The groups are data. The next batch adds a
// technology by uncommenting its id in the group it belongs to.
// Commented ids are not researchable and are not shown.

export const TECH_SET_BATTLE_SPHERE = 'battleSphere';

export const BATTLE_SPHERE_GROUPS = Object.freeze([
  Object.freeze({
    id: 'air',
    label: 'Air',
    techIds: Object.freeze([
      'longRangeAircraft',
      'jets',
      'heavyBombers',
      'radar',
      'paratroopers', // Paratroopers
    ]),
  }),
  Object.freeze({
    id: 'naval',
    label: 'Naval',
    techIds: Object.freeze([
      'superSubs',
      'advancedNavalRange', // Advanced Naval Range
      'cruiserTransports', // Advanced Cruiser Transports
      'expandedCarriers', // Expanded Carriers
      'largeTransports', // Large Transports
    ]),
  }),
  Object.freeze({
    id: 'land',
    label: 'Land',
    techIds: Object.freeze([
      'advancedArtillery', // Advanced Artillery
      'mobileArtillery', // Mobile Artillery
      'partisans', // Partisans
    ]),
  }),
  Object.freeze({
    id: 'economy',
    label: 'Economy',
    techIds: Object.freeze([
      'industrialTech',
      'warBonds', // War Bonds
      'increasedProduction', // Increased Production
      'cityState', // City State
      'convoyBlockades', // Convoy Blockades
      'industrialEspionage', // Industrial Espionage
    ]),
  }),
]);

export function battleSphereEnabled(gameOptions) {
  return gameOptions?.techSet === TECH_SET_BATTLE_SPHERE;
}

export function battleSphereResearchIds() {
  const ids = [];
  for (const group of BATTLE_SPHERE_GROUPS) {
    for (const id of group.techIds) {
      if (id && !ids.includes(id)) ids.push(id);
    }
  }
  return ids;
}

export function groupTechIds(groupId) {
  const group = BATTLE_SPHERE_GROUPS.find((row) => row.id === groupId);
  return group ? group.techIds.slice() : [];
}

export function groupIdForTech(techId) {
  if (!techId) return null;
  const group = BATTLE_SPHERE_GROUPS.find((row) => row.techIds.includes(techId));
  return group?.id || null;
}

/** One row per group. A group with nothing left to research cannot be chosen. */
export function battleSphereGroupRows(availableIds) {
  const have = new Set(availableIds || []);
  return BATTLE_SPHERE_GROUPS.map((group) => {
    const defined = group.techIds.length;
    const left = group.techIds.filter((id) => have.has(id));
    const selectable = left.length > 0;
    let reason = '';
    if (!selectable) reason = defined === 0 ? 'None yet' : 'All owned';
    return {
      id: group.id,
      label: group.label,
      techIds: group.techIds.slice(),
      selectable,
      reason,
    };
  });
}

export function firstSelectableBattleSphereGroup(availableIds) {
  const row = battleSphereGroupRows(availableIds).find((group) => group.selectable);
  return row?.id || null;
}

export function rollBankedLabel(label, count) {
  const n = Math.max(0, Math.floor(Number(count) || 0));
  return `Roll Banked ${label} ${n}`;
}

// One AA die per attacking aircraft, in board order. Each die is bound
// to one plane. A hit kills that plane. There is no casualty choice.
// Main rolls one die per plane and has no per-gun cap, so the lists
// match. If a roll list is shorter, the first planes in this order
// receive the dice and the rest are not shot.

function isAirUnit(unit, unitDefs) {
  if (!unit?.type) return false;
  const def = unitDefs?.[unit.type];
  if (!def) return false;
  return !!def.isAir;
}

// Stable id for one aircraft inside a stack. A stack id plus the index
// within that stack. A stack with no id uses type and a running index.
export function aaPlaneShots(attackers, unitDefs) {
  const shots = [];
  const byStack = new Map();
  const byType = {};
  for (const unit of attackers || []) {
    if (!isAirUnit(unit, unitDefs)) continue;
    const qty = Math.max(0, Math.floor(Number(unit.quantity) || 0));
    for (let i = 0; i < qty; i += 1) {
      const within = byStack.get(unit) || 0;
      byStack.set(unit, within + 1);
      const typeIndex = byType[unit.type] || 0;
      byType[unit.type] = typeIndex + 1;
      const id = unit.id ? `${unit.id}#${within}` : `${unit.type}#${typeIndex}`;
      shots.push({
        id,
        unit,
        type: unit.type,
        owner: unit.owner || null,
      });
    }
  }
  return shots;
}

export function aaShotTargets(attackers, unitDefs) {
  return aaPlaneShots(attackers, unitDefs).map((shot) => shot.unit);
}

function planesFromTargets(targets, unitDefs) {
  if (!targets?.length) return [];
  if (targets[0]?.unit && targets[0]?.id) return targets;
  const unique = [];
  const seen = new Set();
  for (const unit of targets) {
    if (!unit || seen.has(unit)) continue;
    seen.add(unit);
    unique.push(unit);
  }
  const expanded = aaPlaneShots(unique, unitDefs);
  // aaShotTargets repeats the stack once per plane. Do not expand that
  // list again. A list of stacks (one object each) still expands by quantity.
  if (expanded.length === targets.length) {
    return targets.map((unit, index) => ({
      id: expanded[index]?.id || `${unit?.type || 'air'}#${index}`,
      unit,
      type: unit?.type,
      owner: unit?.owner || null,
    }));
  }
  return expanded;
}

// Hits remove the plane that die was rolled against. Losses are counts
// by type, which is what the popup and the log already print.
export function applyAaRolls(targets, rolls, unitDefs) {
  const planes = planesFromTargets(targets, unitDefs);
  const losses = {};
  const dice = Math.min(planes.length, (rolls || []).length);
  for (let i = 0; i < dice; i += 1) {
    const plane = planes[i];
    const roll = rolls[i];
    if (roll && plane) {
      if (roll.planeId == null) roll.planeId = plane.id;
      if (roll.type == null) roll.type = plane.type;
    }
    if (!roll?.hit || !plane?.unit) continue;
    const qty = Math.max(0, Math.floor(Number(plane.unit.quantity) || 0));
    if (qty <= 0) continue;
    plane.unit.quantity = qty - 1;
    const type = plane.type || plane.unit.type;
    if (!type) continue;
    losses[type] = (losses[type] || 0) + 1;
  }
  return losses;
}

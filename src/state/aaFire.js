// One AA die per attacking aircraft. Hits are a count. The attacker
// chooses which aircraft die. The default selection is the cheapest.

export function aaShotTargets(attackers, unitDefs) {
  const targets = [];
  for (const unit of attackers || []) {
    if (!unit || !unitDefs?.[unit.type]?.isAir) continue;
    const qty = Math.max(0, Math.floor(Number(unit.quantity) || 0));
    for (let i = 0; i < qty; i += 1) targets.push(unit);
  }
  return targets;
}

export function cheapestAaCasualties(attackers, hits, unitDefs) {
  const need = Math.max(0, Math.floor(Number(hits) || 0));
  const pools = [];
  for (const unit of attackers || []) {
    if (!unit?.type) continue;
    if (unitDefs && unitDefs[unit.type] && !unitDefs[unit.type].isAir) continue;
    const quantity = Math.max(0, Math.floor(Number(unit.quantity) || 0));
    if (quantity <= 0) continue;
    const cost = Number(unitDefs?.[unit.type]?.cost);
    pools.push({
      type: unit.type,
      quantity,
      cost: Number.isFinite(cost) ? cost : 0,
    });
  }
  const merged = [];
  for (const pool of pools) {
    const found = merged.find((row) => row.type === pool.type);
    if (found) {
      found.quantity += pool.quantity;
      found.cost = Math.min(found.cost, pool.cost);
    } else merged.push({ ...pool });
  }
  merged.sort((a, b) => a.cost - b.cost || a.type.localeCompare(b.type));
  const picked = {};
  let left = need;
  for (const pool of merged) {
    if (left <= 0) break;
    const take = Math.min(pool.quantity, left);
    if (take <= 0) continue;
    picked[pool.type] = (picked[pool.type] || 0) + take;
    left -= take;
  }
  return picked;
}

export function applyAaSelection(stacks, picked) {
  const losses = {};
  for (const [type, raw] of Object.entries(picked || {})) {
    let left = Math.max(0, Math.floor(Number(raw) || 0));
    if (!type || left <= 0) continue;
    for (const unit of stacks || []) {
      if (left <= 0) break;
      if (!unit || unit.type !== type) continue;
      const qty = Math.max(0, Math.floor(Number(unit.quantity) || 0));
      const take = Math.min(qty, left);
      if (take <= 0) continue;
      unit.quantity = qty - take;
      left -= take;
      losses[type] = (losses[type] || 0) + take;
    }
  }
  return losses;
}

export function applyAaRolls(targets, rolls, unitDefs) {
  const hits = (rolls || []).filter((row) => row?.hit).length;
  const stacks = [];
  const seen = new Set();
  for (const unit of targets || []) {
    if (!unit || seen.has(unit)) continue;
    seen.add(unit);
    stacks.push(unit);
  }
  const picked = cheapestAaCasualties(stacks, hits, unitDefs);
  return applyAaSelection(stacks, picked);
}

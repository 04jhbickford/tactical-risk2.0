// Second seat axis beside difficulty. One brain, extra knobs.
// A missing or unknown value is Balanced, which is today's AI.
// Rico is stored only while the Nukes lobby option is on. Schema stays 12.
// Saved 'bombadere' loads as Bombardier. The legacy misspelled Blitzkrieg id
// loads as Blitzkrieg. Saved 'infantryMan' / 'Infantry Man' load as Defensive.
// Saved 'General' still loads as Balanced. Random is a lobby pick only.

import { difficultyKnobs } from './difficulty.js';

export const DEFAULT_AI_SPECIALIZATION = 'general';
export const RANDOM_AI_SPECIALIZATION = 'random';
export const LEGACY_BOMBADERE_ID = 'bombadere';
export const LEGACY_BLITZKREIG_ID = 'blitzkreig';

export const AI_SPECIALIZATIONS = Object.freeze([
  {
    id: 'general',
    name: 'Balanced',
    desc: 'Uses every unit, strategy, and technology that is useful. No extra capital preference.',
  },
  {
    id: 'admiral',
    name: 'Admiral',
    desc: 'Sea-adjacent capital, naval purchases, escorted transports, and attacks from the sea.',
  },
  {
    id: 'infantry_man',
    name: 'Defensive',
    desc: 'Secures one continent and holds it. Infantry first, then fighters, then tanks. Submarines block land bridges around that continent.',
  },
  {
    id: 'blitzkrieg',
    name: 'Blitzkrieg',
    desc: 'Tanks, and mechanized infantry when that unit is on, as the main army. Fighters and bombers second. No naval priority. Aggressive land attacks, including equal trades, and as many territories as it can take. Mobile Artillery, Jets, then Increased Production.',
  },
  {
    id: 'logistics_officer',
    name: 'Logistics Officer',
    desc: 'The same plan as Balanced, and Industrial Technology early. No extra capital preference.',
  },
  {
    id: 'bombardier',
    name: 'Bombardier',
    desc: 'Bombers as the main expensive offense, with infantry kept for defense. Factory raids, factory-range captures, and Heavy Bombers plus Long Range Aircraft.',
  },
  {
    id: 'rico',
    name: 'Rico',
    desc: 'Reaches nuke technology quickly and uses it once acquired. Listed only while Nukes is on.',
    requiresNukes: true,
  },
]);

// Classic and Expanded have no nuke id today. A later tree can add one
// of these and Rico will prefer it. Anything else is skipped.
export const NUKE_TECH_CANDIDATES = Object.freeze([
  'nukes',
  'nuke',
  'atomicBomb',
  'atomBomb',
  'nuclearWeapons',
]);

export const ADMIRAL_NAVAL_TECHS = Object.freeze([
  'superSubs',
  'advancedNavalRange',
  'cruiserTransports',
  'expandedCarriers',
  'largeTransports',
]);

export const BLITZKRIEG_TECHS = Object.freeze([
  'mobileArtillery',
  'jets',
  'increasedProduction',
]);

export const DEFENSIVE_TECHS = Object.freeze([
  'industrialTech',
  'jets',
  'radar',
  'cityState',
]);

const TECH_ORDER = Object.freeze({
  logistics_officer: Object.freeze(['industrialTech']),
  admiral: ADMIRAL_NAVAL_TECHS,
  infantry_man: DEFENSIVE_TECHS,
  blitzkrieg: BLITZKRIEG_TECHS,
  bombardier: Object.freeze(['heavyBombers', 'longRangeAircraft']),
  rico: NUKE_TECH_CANDIDATES,
});

const PROFILES = Object.freeze({
  general: Object.freeze({
    capitalBias: 'none', preferBoats: false, raidFactories: false, attackBias: 'none',
  }),
  admiral: Object.freeze({
    capitalBias: 'seaAdjacent', preferBoats: true, raidFactories: false, attackBias: 'sea',
  }),
  infantry_man: Object.freeze({
    capitalBias: 'landCenter', preferBoats: false, raidFactories: false, attackBias: 'land',
  }),
  blitzkrieg: Object.freeze({
    capitalBias: 'landBorder', preferBoats: false, raidFactories: false, attackBias: 'blitz',
  }),
  logistics_officer: Object.freeze({
    capitalBias: 'none', preferBoats: false, raidFactories: false, attackBias: 'none',
  }),
  bombardier: Object.freeze({
    capitalBias: 'coastalAir', preferBoats: false, raidFactories: true, attackBias: 'raid',
  }),
  rico: Object.freeze({
    capitalBias: 'none', preferBoats: false, raidFactories: false, attackBias: 'nuke',
  }),
});

export const BOMBER_AIR_RANGE = 6;

export function nukesLobbyOn(gameOptions) {
  return gameOptions?.nukes === true;
}

export function specializationChoices(gameOptions) {
  const nukes = nukesLobbyOn(gameOptions);
  return AI_SPECIALIZATIONS.filter((row) => nukes || row.requiresNukes !== true);
}

export const RANDOM_SPECIALIZATION_CHOICE = Object.freeze({
  id: RANDOM_AI_SPECIALIZATION,
  name: 'Random',
  desc: 'Picks one of the listed specializations when the AI is seated.',
});

export function specializationSelectChoices(gameOptions) {
  return [...specializationChoices(gameOptions), RANDOM_SPECIALIZATION_CHOICE];
}

export function isRandomAiSpecialization(raw) {
  return String(raw ?? '').trim().toLowerCase() === RANDOM_AI_SPECIALIZATION;
}

function canonicalSpecializationKey(raw) {
  const key = String(raw ?? '').trim().toLowerCase().replace(/[\s-]+/g, '_');
  if (key === LEGACY_BOMBADERE_ID) return 'bombardier';
  if (key === LEGACY_BLITZKREIG_ID) return 'blitzkrieg';
  if (key === 'balanced') return 'general';
  if (key === 'defensive' || key === 'infantryman' || key === 'infantry_man') return 'infantry_man';
  return key;
}

export function normalizeAiSpecialization(raw, gameOptions) {
  const key = canonicalSpecializationKey(raw);
  const row = AI_SPECIALIZATIONS.find((item) => item.id === key);
  if (!row) return DEFAULT_AI_SPECIALIZATION;
  if (row.requiresNukes && !nukesLobbyOn(gameOptions)) return DEFAULT_AI_SPECIALIZATION;
  return row.id;
}

// Lobby Random never persists. A seated AI always stores a concrete id.
export function resolveAiSpecialization(raw, gameOptions, rng = Math.random) {
  if (!isRandomAiSpecialization(raw)) return normalizeAiSpecialization(raw, gameOptions);
  const pool = specializationChoices(gameOptions);
  if (!pool.length) return DEFAULT_AI_SPECIALIZATION;
  const roll = typeof rng === 'function' ? Number(rng()) : Number(rng);
  const unit = Number.isFinite(roll) ? Math.min(0.999999, Math.max(0, roll)) : 0;
  return pool[Math.floor(unit * pool.length)].id;
}

export function lobbySpecializationValue(raw, gameOptions) {
  if (isRandomAiSpecialization(raw)) return RANDOM_AI_SPECIALIZATION;
  return normalizeAiSpecialization(raw, gameOptions);
}

export function aiSpecializationLabel(raw, gameOptions) {
  const id = normalizeAiSpecialization(raw, gameOptions);
  return AI_SPECIALIZATIONS.find((row) => row.id === id)?.name || 'Balanced';
}

// Difficulty knobs stay the garrison plan. Blitzkrieg lowers the attack
// ratio to an even trade and raises the attack cap so it can take more
// territories. Other specializations leave the difficulty ratios alone.
export function layeredKnobs(difficulty, specialization, gameOptions) {
  const id = normalizeAiSpecialization(specialization, gameOptions);
  const profile = PROFILES[id] || PROFILES.general;
  const knobs = difficultyKnobs(difficulty);
  const blitz = id === 'blitzkrieg';
  return {
    ...knobs,
    attackRatio: blitz ? Math.min(knobs.attackRatio, 1) : knobs.attackRatio,
    attackCap: blitz ? Math.max(knobs.attackCap, 6) : knobs.attackCap,
    specialization: id,
    capitalBias: profile.capitalBias,
    preferBoats: profile.preferBoats,
    raidFactories: profile.raidFactories,
    attackBias: profile.attackBias,
  };
}

export function techBias(specialization, available, gameOptions) {
  const id = normalizeAiSpecialization(specialization, gameOptions);
  const order = TECH_ORDER[id] || [];
  const have = new Set(available || []);
  const pick = order.find((tech) => have.has(tech)) || null;
  return { id, pick, eager: pick != null };
}

// The named tech when it is researchable. Otherwise the caller's
// existing first choice, so a missing id does not change the pick.
export function preferredTechId(specialization, available, gameOptions) {
  const bias = techBias(specialization, available, gameOptions);
  if (bias.pick) return bias.pick;
  const list = available || [];
  return list.length ? list[0] : null;
}

export function nukeUnitType(unitDefs) {
  if (!unitDefs) return null;
  for (const id of NUKE_TECH_CANDIDATES) {
    if (unitDefs[id]) return id;
  }
  return null;
}

// Tilt the existing purchase list. Other units stay on it, at least one,
// so a flavor cannot make them impossible.
export function tiltPurchasePriorities(priorities, specialization, {
  mechanized = false,
  nukeUnit = null,
  gameOptions = null,
  mobileArtillery = false,
  jets = false,
  threatened = false,
} = {}) {
  const source = Array.isArray(priorities) ? priorities : [];
  const id = normalizeAiSpecialization(specialization, gameOptions);
  if (id === 'general' || id === 'logistics_officer' || id === 'admiral') return source;
  if (id === 'rico') {
    if (!nukeUnit || source.some((row) => row.unitType === nukeUnit)) return source;
    return [{ unitType: nukeUnit, maxCount: 1 }, ...source.map((row) => ({ ...row }))];
  }
  const rows = source.map((row) => ({ ...row }));
  const raise = (type, count) => {
    const at = rows.findIndex((row) => row.unitType === type);
    if (at >= 0) rows[at] = { ...rows[at], maxCount: Math.max(rows[at].maxCount || 0, count) };
    else rows.push({ unitType: type, maxCount: count });
  };
  const shrink = (keep) => {
    for (const row of rows) {
      if (keep.has(row.unitType)) continue;
      row.maxCount = Math.max(1, Math.ceil((row.maxCount || 1) * 0.5));
    }
  };
  const moveTo = (type, index) => {
    const at = rows.findIndex((row) => row.unitType === type);
    if (at < 0) return;
    const [row] = rows.splice(at, 1);
    rows.splice(Math.max(0, Math.min(index, rows.length)), 0, row);
  };
  if (id === 'infantry_man') {
    raise('infantry', 10);
    raise('fighter', 3);
    raise('armour', 2);
    raise('aaGun', 2);
    shrink(new Set(['infantry', 'fighter', 'armour', 'aaGun']));
    moveTo('infantry', 0);
    moveTo('fighter', 1);
    moveTo('armour', 2);
    moveTo('aaGun', 3);
    return rows;
  }
  if (id === 'blitzkrieg') {
    // Capital defense stays on the difficulty list. An offensive tilt
    // would spend the threatened purse on tanks.
    if (threatened) return rows;
    const infantryType = mechanized ? 'mechanizedInfantry' : 'infantry';
    raise('armour', 6);
    raise(infantryType, mechanized ? 5 : 6);
    raise('fighter', jets ? 3 : 2);
    raise('bomber', 2);
    if (mobileArtillery) raise('artillery', 4);
    const keep = new Set(['armour', infantryType, 'fighter', 'bomber']);
    if (mobileArtillery) keep.add('artillery');
    shrink(keep);
    for (const row of rows) {
      if (row.unitType === 'infantry' && mechanized) {
        row.maxCount = Math.max(1, Math.min(row.maxCount || 1, 2));
      }
    }
    moveTo('armour', 0);
    moveTo(infantryType, 1);
    let next = 2;
    if (mobileArtillery) {
      moveTo('artillery', next);
      next += 1;
    }
    moveTo('fighter', next);
    moveTo('bomber', next + 1);
    return rows;
  }
  if (id === 'bombardier') {
    raise('infantry', 5);
    raise('bomber', 3);
    shrink(new Set(['infantry', 'bomber']));
    moveTo('infantry', 0);
    moveTo('bomber', 1);
    return rows;
  }
  return source;
}

export function attackPriorityBonus(specialization, facts = {}, gameOptions) {
  const id = normalizeAiSpecialization(specialization, gameOptions);
  const defense = Number(facts.defensePower) || 0;
  if (id === 'admiral') {
    let bonus = 0;
    if (facts.coastal) bonus += 12;
    if (defense > 0 && defense < 3) bonus += 8;
    return bonus;
  }
  if (id === 'infantry_man') {
    let bonus = defense > 0 && defense < 4 ? 8 : 2;
    if (facts.homeContinent) bonus += 16;
    if (facts.holdsContinent && facts.borderStronghold) bonus += 10;
    if (facts.holdsContinent && !facts.homeContinent && !facts.denial) bonus -= 8;
    return bonus;
  }
  if (id === 'blitzkrieg') {
    let bonus = facts.hasArmour ? 16 : 4;
    if (defense > 0 && defense < 4) bonus += 10;
    if (defense <= 0) bonus += 14;
    if (facts.pairedSupport) bonus += 8;
    return bonus;
  }
  if (id === 'bombardier') {
    let bonus = facts.factory ? 10 : 0;
    if (facts.factoryRange) bonus += 18;
    return bonus;
  }
  if (id === 'rico') return facts.nukeReady && facts.isEnemyCapital ? 20 : 0;
  return 0;
}

export function capitalBiasScore(bias, facts = {}) {
  const landN = Number(facts.landNeighborCount) || 0;
  const seaN = Number(facts.seaNeighborCount) || 0;
  const mass = Number(facts.landMassSize) || 0;
  const air = Number(facts.airReachLand) || 0;
  const island = facts.isIsland === true || (landN === 0 && seaN > 0);
  if (!bias || bias === 'none') return 0;
  if (bias === 'island') return island ? 1000 + seaN : 0;
  if (bias === 'seaAdjacent') return seaN > 0 ? 1000 + seaN : 0;
  if (bias === 'landCenter') {
    if (island || landN === 0) return 0;
    const coastal = seaN > 0 ? 40 : 0;
    return landN * 25 + mass * 3 - coastal;
  }
  if (bias === 'landBorder') {
    if (island || mass < 3) return 0;
    const border = seaN > 0 || landN <= 2;
    return border ? 400 + mass * 5 + landN : mass;
  }
  if (bias === 'coastalAir') {
    if (seaN <= 0) return 0;
    const entrances = Math.max(0, 4 - Math.min(landN, 4)) * 50;
    return 100 + entrances + Math.min(air, 20) * 8;
  }
  return 0;
}

// Land-step neighbors and every connection (air flies over sea).
export function capitalPlacementFacts(name, {
  territoryByName = {},
  landNeighbors = () => [],
  allNeighbors = () => [],
  airRange = BOMBER_AIR_RANGE,
} = {}) {
  const landList = landNeighbors(name) || [];
  const all = allNeighbors(name) || [];
  const seaList = all.filter((next) => territoryByName?.[next]?.isWater);
  const seen = new Set([name]);
  const queue = [name];
  while (queue.length) {
    const current = queue.pop();
    for (const next of landNeighbors(current) || []) {
      if (!next || seen.has(next)) continue;
      seen.add(next);
      queue.push(next);
    }
  }
  const airSeen = new Set([name]);
  const airQueue = [[name, 0]];
  let airLand = 0;
  const range = Math.max(0, Number(airRange) || 0);
  while (airQueue.length) {
    const [current, dist] = airQueue.shift();
    if (dist >= range) continue;
    for (const next of allNeighbors(current) || []) {
      if (!next || airSeen.has(next)) continue;
      airSeen.add(next);
      if (territoryByName?.[next] && !territoryByName[next].isWater) airLand += 1;
      airQueue.push([next, dist + 1]);
    }
  }
  const landN = landList.length;
  return {
    landNeighborCount: landN,
    seaNeighborCount: seaList.length,
    isIsland: landN === 0 && seaList.length > 0,
    landMassSize: seen.size,
    airReachLand: airLand,
    landEntrances: landN,
  };
}

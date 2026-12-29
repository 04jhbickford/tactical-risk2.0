// Panama-style canals: occupying the canal land blocks ONLY the hop
// between the two canal sea zones. Ships in either canal sea zone still
// sail to every other neighbouring sea zone.

export const CLASSIC_CANALS = Object.freeze([
  Object.freeze({
    id: 'panama',
    name: 'Panama Canal',
    style: 'panama',
    lands: Object.freeze(['Panama']),
    seas: Object.freeze(['West Panama Sea Zone', 'Carribean Sea Zone']),
    seaAliases: Object.freeze({
      'Carribean Sea Zone': Object.freeze(['Caribbean Sea Zone']),
    }),
  }),
  Object.freeze({
    id: 'suez',
    name: 'Suez Canal',
    style: 'suez',
    lands: Object.freeze(['Anglo Sudan Egypt', 'Syria Jordan']),
    seas: Object.freeze(['Red Sea Zone', 'East Mediteranean Sea Zone']),
    seaAliases: Object.freeze({
      'East Mediteranean Sea Zone': Object.freeze(['East Mediterranean Sea Zone']),
    }),
  }),
]);

function namesOf(canal, sea) {
  const aliases = canal?.seaAliases?.[sea] || [];
  return [sea, ...aliases];
}

function seaMatches(canal, name) {
  if (!name) return false;
  for (const sea of canal?.seas || []) {
    if (namesOf(canal, sea).includes(name)) return true;
  }
  return false;
}

function sameSide(canal, a, b) {
  for (const sea of canal?.seas || []) {
    const names = namesOf(canal, sea);
    if (names.includes(a) && names.includes(b)) return true;
  }
  return false;
}

// The canal whose two sea sides are `from` and `to`, or null.
export function canalForStep(canals, from, to) {
  if (!from || !to || from === to) return null;
  for (const canal of canals || []) {
    if (!seaMatches(canal, from) || !seaMatches(canal, to)) continue;
    if (sameSide(canal, from, to)) continue;
    return canal;
  }
  return null;
}

export function canalsForMap(map) {
  // A loaded map owns its canal list. An empty list means that map has none.
  // Only a missing map falls back to Classic, so an old caller without a
  // map id still sees Panama and Suez.
  if (!map) return CLASSIC_CANALS;
  if (Array.isArray(map.canals)) return map.canals;
  return [];
}

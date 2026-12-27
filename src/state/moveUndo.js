// Addressable combat-move history. No gameState import (undoPolicy and
// gameState both call this — keep the edge one-way).

// A later move continues an earlier one when it leaves the earlier destination
// with the same unit type or the same ship. Undoing the earlier row reverts
// that chain newest-first so units land back on the original hex.
function hullTypes(move) {
  return new Set((move?.units || []).map((u) => u?.type).filter(Boolean));
}

function isCargoHullType(type) {
  return type === 'transport' || type === 'cruiser' || type === 'carrier';
}

function moveHasCargoHull(move) {
  if ((move?.shipIds || []).length) return true;
  for (const type of hullTypes(move)) {
    if (isCargoHullType(type)) return true;
  }
  return false;
}

export function moveContinues(later, earlier) {
  if (!later || !earlier) return false;
  if (later.player && earlier.player && later.player !== earlier.player) return false;
  const types = hullTypes(earlier);
  // A load leaves land and arrives in the sea zone the hull just entered.
  if (later.loadedOntoTransport && later.to && later.to === earlier.to && moveHasCargoHull(earlier)) {
    return true;
  }
  if (later.loadedOntoCarrier && later.to && later.to === earlier.to && moveHasCargoHull(earlier)) {
    return true;
  }
  // The next sail or unload leaves the sea zone the cargo was loaded into.
  if (earlier.loadedOntoTransport && later.from && later.from === earlier.to) {
    if ((later.shipIds || []).length || later.isAmphibious || [...hullTypes(later)].some(isCargoHullType)) {
      return true;
    }
  }
  if (earlier.loadedOntoCarrier && later.from && later.from === earlier.to) {
    if ((later.shipIds || []).length || [...hullTypes(later)].some((type) => type === 'carrier')) {
      return true;
    }
  }
  if (!later.from || later.from !== earlier.to) return false;
  const laterTypes = (later.units || []).map((u) => u?.type).filter(Boolean);
  if (types.size && laterTypes.some((t) => types.has(t))) return true;
  const ships = new Set(earlier.shipIds || []);
  if ((later.shipIds || []).some((id) => ships.has(id))) return true;
  // An amphibious unload continues the naval move that delivered its transport.
  if (later.isAmphibious && later.transportId && ships.has(later.transportId)) return true;
  if (later.isAmphibious && types.has('transport')) return true;
  if (later.isAmphibious && types.has('cruiser')) return true;
  if (!types.size && !(earlier.shipIds || []).length && !laterTypes.length && !(later.shipIds || []).length) {
    return true;
  }
  return false;
}

// Descending indexes: the chosen row plus every later move that chains off it.
export function cascadeUndoIndexes(history, index) {
  const list = Array.isArray(history) ? history : [];
  const start = Number(index);
  if (!Number.isInteger(start) || start < 0 || start >= list.length) return [];
  const picked = new Set([start]);
  let grew = true;
  while (grew) {
    grew = false;
    for (let i = start + 1; i < list.length; i++) {
      if (picked.has(i)) continue;
      for (const j of picked) {
        if (i > j && moveContinues(list[i], list[j])) {
          picked.add(i);
          grew = true;
          break;
        }
      }
    }
  }
  return [...picked].sort((a, b) => b - a);
}

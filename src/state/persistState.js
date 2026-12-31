// Firestore rejects `undefined` anywhere in a document. A single
// undefined field on the game-doc `state` blob throws the transaction,
// surfaces as "Connection hiccup", and on exhaust reloads the last
// confirmed doc — wiping an un-persisted combat capture.

export function omitUndefinedDeep(value) {
  if (value === undefined) return undefined;
  if (value === null) return null;
  if (typeof value === 'number') return Number.isFinite(value) ? value : 0;
  if (typeof value !== 'object') return value;
  if (Array.isArray(value)) {
    return value.map((item) => {
      const next = omitUndefinedDeep(item);
      return next === undefined ? null : next;
    });
  }
  const out = {};
  for (const [key, child] of Object.entries(value)) {
    if (child === undefined) continue;
    const next = omitUndefinedDeep(child);
    if (next !== undefined) out[key] = next;
  }
  return out;
}

// Firestore rejects a document over 1 MiB. Stay under that with room for
// the rest of the game doc. Oldest match-log sections drop first.
export const ONLINE_STATE_BYTE_BUDGET = 900000;

export function serializedByteLength(value) {
  try {
    return JSON.stringify(value).length;
  } catch {
    return Number.POSITIVE_INFINITY;
  }
}

export function trimOnlineState(state, budget = ONLINE_STATE_BYTE_BUDGET) {
  if (!state || typeof state !== 'object') return state;
  const copy = { ...state };
  const over = () => serializedByteLength(copy) > budget;
  if (!over()) return copy;
  if (Array.isArray(copy.matchLog) && copy.matchLog.length) {
    const log = copy.matchLog.slice();
    while (log.length > 1 && serializedByteLength({ ...copy, matchLog: log }) > budget) {
      log.shift();
    }
    copy.matchLog = log;
  }
  if (over() && Array.isArray(copy.turnEvents) && copy.turnEvents.length) {
    const events = copy.turnEvents.slice();
    while (events.length > 1 && serializedByteLength({ ...copy, turnEvents: events }) > budget) {
      events.shift();
    }
    copy.turnEvents = events;
  }
  if (over() && Array.isArray(copy.phaseLog) && copy.phaseLog.length) {
    const rows = copy.phaseLog.slice();
    while (rows.length > 1 && serializedByteLength({ ...copy, phaseLog: rows }) > budget) {
      rows.shift();
    }
    copy.phaseLog = rows;
  }
  return copy;
}

// localMatchId is the desktop autosave identity. It must not ride on the
// Firestore game doc, or every client would share one local log key.
export function onlineSyncState(state) {
  if (!state || typeof state !== 'object') return state;
  const copy = { ...state };
  delete copy.localMatchId;
  return trimOnlineState(copy);
}

export function findUndefinedPaths(value, prefix = '') {
  const paths = [];
  if (value === undefined) {
    paths.push(prefix || '(root)');
    return paths;
  }
  if (value === null || typeof value !== 'object') return paths;
  if (Array.isArray(value)) {
    value.forEach((item, i) => {
      paths.push(...findUndefinedPaths(item, `${prefix}[${i}]`));
    });
    return paths;
  }
  for (const [key, child] of Object.entries(value)) {
    const path = prefix ? `${prefix}.${key}` : key;
    paths.push(...findUndefinedPaths(child, path));
  }
  return paths;
}

// Board units written back from the combat overlay. Spread copies UI-only
// fields (fromCarrier, landingOptions) and any explicit undefined.
export function persistableUnit(unit, extras = {}) {
  if (!unit || !unit.type) return null;
  const out = {
    type: unit.type,
    quantity: Number(unit.quantity) || 0,
    owner: unit.owner ?? null,
  };
  if (extras.moved || unit.moved) out.moved = true;
  if (unit.movementUsed) out.movementUsed = unit.movementUsed;
  if (unit.flightDistance) out.flightDistance = unit.flightDistance;
  if (unit.id) out.id = unit.id;
  if (unit.damaged) out.damaged = true;
  if (unit.damagedCount) out.damagedCount = unit.damagedCount;
  if (unit.paradropTurn) out.paradropTurn = true;
  if (unit.capturedThisTurn) out.capturedThisTurn = true;
  if (Array.isArray(unit.aircraft)) {
    out.aircraft = unit.aircraft.map((craft) => ({
      type: craft.type,
      owner: craft.owner ?? null,
      ...(craft.moved ? { moved: true } : {}),
    }));
  }
  if (Array.isArray(unit.cargo)) {
    out.cargo = unit.cargo.map((item) => ({
      type: item.type,
      owner: item.owner ?? null,
    }));
  }
  return out;
}

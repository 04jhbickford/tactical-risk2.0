// Compact right-pane Log rows that ride on the game save / Firestore doc.
// The device ActionLog stays the live editor. This list is what other seats
// and a reload use after moveHistory and pendingPurchases have been cleared.
// Combat volleys stay on turnEvents; do not copy those lines here.

export const PHASE_LOG_BYTE_BUDGET = 96 * 1024;

const KEEP_DATA_KEYS = [
  'message', 'phase', 'from', 'to', 'units', 'territory', 'moveId', 'undoOf',
  'ai', 'tech', 'amount', 'cardType', 'unitType', 'round', 'frozen', 'detail',
  'winner', 'conquered', 'attacker', 'defender', 'origin',
  'attackerLosses', 'defenderLosses',
];

function text(value) {
  return String(value ?? '').replace(/\s+/g, ' ').trim();
}

function compactUnits(units) {
  if (!Array.isArray(units)) return undefined;
  const rows = units
    .filter((unit) => unit && unit.type && (Number(unit.quantity) || 0) > 0)
    .map((unit) => ({ type: String(unit.type), quantity: Number(unit.quantity) || 0 }));
  return rows.length ? rows : undefined;
}

export function compactPhaseLogData(data) {
  const src = data && typeof data === 'object' ? data : {};
  const out = {};
  for (const key of KEEP_DATA_KEYS) {
    if (src[key] == null || src[key] === '') continue;
    if (key === 'units') {
      const units = compactUnits(src.units);
      if (units) out.units = units;
      continue;
    }
    if (key === 'attackerLosses' || key === 'defenderLosses') {
      if (src[key] && typeof src[key] === 'object' && !Array.isArray(src[key])) {
        const counts = {};
        for (const [type, qty] of Object.entries(src[key])) {
          const n = Number(qty) || 0;
          if (type && n > 0) counts[type] = n;
        }
        if (Object.keys(counts).length) out[key] = counts;
      }
      continue;
    }
    if (key === 'undoOf') {
      const list = Array.isArray(src.undoOf) ? src.undoOf : [src.undoOf];
      const ids = list.map((id) => text(id)).filter(Boolean);
      if (ids.length) out.undoOf = ids;
      continue;
    }
    if (typeof src[key] === 'object') continue;
    out[key] = src[key];
  }
  if (!out.message && src.message) out.message = text(src.message);
  return out;
}

function storedLogId(entry) {
  const logId = text(entry?.logId);
  if (logId) return logId;
  const id = entry?.id;
  if (typeof id === 'string' && id.trim()) return id.trim();
  return '';
}

export function compactPhaseLogRow(entry, seq = 0) {
  if (!entry || typeof entry !== 'object') return null;
  const type = text(entry.type);
  if (!type) return null;
  const playerId = text(entry.player?.id || entry.playerId || entry.actorId);
  const playerName = text(entry.player?.name || entry.playerName || entry.actorName);
  const timestamp = entry.timestamp instanceof Date
    ? entry.timestamp.toISOString()
    : (entry.timestamp || null);
  const row = {
    id: storedLogId(entry) || (seq ? `pl${seq}` : ''),
    type,
    data: compactPhaseLogData(entry.data),
    timestamp,
    round: Math.max(1, Number(entry.round || entry.data?.round) || 1),
  };
  if (!row.id) delete row.id;
  if (playerId) row.playerId = playerId;
  if (playerName) row.playerName = playerName;
  return row;
}

export function phaseLogRowKey(row) {
  if (!row || typeof row !== 'object') return '';
  const id = text(row.id || row.logId);
  if (id) return `id:${id}`;
  const data = row.data || {};
  return [
    Math.max(1, Number(row.round) || 1),
    text(row.playerId || row.player?.id),
    text(row.type),
    text(data.phase),
    text(data.message),
    text(data.from),
    text(data.to),
    text(row.timestamp),
  ].join('\n');
}

export function trimPhaseLogRows(rows, budget = PHASE_LOG_BYTE_BUDGET) {
  const list = Array.isArray(rows) ? rows.filter(Boolean) : [];
  if (!list.length) return [];
  const size = (slice) => JSON.stringify(slice).length;
  if (size(list) <= budget) return list.slice();
  let keep = 0;
  let low = 1;
  let high = list.length;
  while (low <= high) {
    const mid = Math.ceil((low + high) / 2);
    if (size(list.slice(list.length - mid)) <= budget) {
      keep = mid;
      low = mid + 1;
    } else {
      high = mid - 1;
    }
  }
  return keep > 0 ? list.slice(list.length - keep) : [];
}

function phaseLogMessageKey(row) {
  const data = row?.data || {};
  const message = text(data.message);
  if (!message) return '';
  return [
    Math.max(1, Number(row.round) || 1),
    text(row.playerId || row.player?.id),
    text(row.type),
    message,
  ].join('\n');
}

export function mergePhaseLogRows(existing, incoming) {
  const out = [];
  const seen = new Set();
  for (const row of [...(Array.isArray(existing) ? existing : []), ...(Array.isArray(incoming) ? incoming : [])]) {
    const compact = compactPhaseLogRow(row);
    if (!compact) continue;
    const key = phaseLogRowKey(compact);
    const msgKey = phaseLogMessageKey(compact);
    if ((key && seen.has(key)) || (msgKey && seen.has(msgKey))) continue;
    if (key) seen.add(key);
    if (msgKey) seen.add(msgKey);
    out.push(compact);
  }
  return trimPhaseLogRows(out);
}

export function hydratePhaseLogEntries(rows) {
  return (Array.isArray(rows) ? rows : []).map((row, index) => {
    const playerName = text(row?.playerName);
    const playerId = text(row?.playerId);
    const player = (playerName || playerId)
      ? {
        ...(playerName ? { name: playerName } : {}),
        ...(playerId ? { id: playerId } : {}),
      }
      : null;
    return {
      id: text(row?.id) || `phase-log-${index + 1}`,
      logId: text(row?.id) || '',
      type: text(row?.type),
      data: row?.data && typeof row.data === 'object' ? { ...row.data } : {},
      timestamp: row?.timestamp ? new Date(row.timestamp) : null,
      round: Math.max(1, Number(row?.round) || 1),
      player,
      playerName,
      ...(playerId ? { playerId, actorId: playerId } : {}),
      ...(playerName ? { actorName: playerName } : {}),
    };
  }).filter((entry) => entry.type);
}

// Tech, economy, paradrop, and stranded-air notes already live on turnEvents.
// Old saves have those rows even when phaseLog is missing.
export function entriesFromTurnEvents(gameState) {
  const events = Array.isArray(gameState?.turnEvents) ? gameState.turnEvents : [];
  const players = Array.isArray(gameState?.players) ? gameState.players : [];
  const nameOf = (id) => text(players.find((player) => player?.id === id)?.name || id);
  const entries = [];
  for (const ev of events) {
    if (!ev || ev.undone === true) continue;
    const round = Math.max(1, Number(ev.round) || 1);
    const playerId = text(ev.turnOwnerId || ev.playerId);
    const playerName = nameOf(playerId);
    const player = playerId || playerName ? { id: playerId, name: playerName || 'Player' } : null;
    if (ev.type === 'tech' && text(ev.message)) {
      entries.push({
        type: 'tech',
        round,
        player,
        playerId,
        playerName,
        data: { message: text(ev.message), tech: ev.techId || '' },
      });
    } else if (ev.type === 'economy' && text(ev.message)
      && !/queued against/i.test(text(ev.message))
      && !/^IPC Sabotage from /i.test(text(ev.message))) {
      entries.push({
        type: 'income',
        round,
        player,
        playerId,
        playerName,
        data: { message: text(ev.message) },
      });
    } else if (ev.type === 'paradrop' && text(ev.message)) {
      entries.push({
        type: 'paradrop',
        round,
        player,
        playerId,
        playerName,
        data: { message: text(ev.message), phase: 'Combat Movement' },
      });
    } else if (ev.type === 'air_destroyed' && (text(ev.message) || (ev.lines || []).length)) {
      const message = text(ev.message) || (ev.lines || []).map((line) => text(line)).filter(Boolean).join('; ');
      if (!message) continue;
      entries.push({
        type: 'air-destroyed',
        round,
        player,
        playerId,
        playerName,
        data: { message, phase: text(ev.phaseName) },
      });
    }
  }
  return entries;
}

export function mergeLogEntries(localEntries, gameState) {
  const local = Array.isArray(localEntries) ? localEntries.slice() : [];
  const seen = new Set();
  const remember = (entry) => {
    const key = phaseLogRowKey({
      id: entry?.logId || entry?.data?.logId,
      type: entry?.type,
      round: entry?.round,
      playerId: entry?.player?.id || entry?.playerId,
      timestamp: entry?.timestamp instanceof Date ? entry.timestamp.toISOString() : entry?.timestamp,
      data: entry?.data,
    });
    const message = text(entry?.data?.message);
    if (key) seen.add(key);
    if (message) seen.add(`msg:${Math.max(1, Number(entry?.round) || 1)}\n${text(entry?.player?.id || entry?.playerId)}\n${message}`);
  };
  for (const entry of local) remember(entry);

  const extra = [
    ...hydratePhaseLogEntries(gameState?.phaseLog),
    ...entriesFromTurnEvents(gameState),
  ];
  for (const entry of extra) {
    const key = phaseLogRowKey({
      id: entry?.logId,
      type: entry?.type,
      round: entry?.round,
      playerId: entry?.player?.id || entry?.playerId,
      timestamp: entry?.timestamp instanceof Date ? entry.timestamp.toISOString() : entry?.timestamp,
      data: entry?.data,
    });
    const message = text(entry?.data?.message);
    const msgKey = message
      ? `msg:${Math.max(1, Number(entry?.round) || 1)}\n${text(entry?.player?.id || entry?.playerId)}\n${message}`
      : '';
    if ((key && seen.has(key)) || (msgKey && seen.has(msgKey))) continue;
    local.push(entry);
    remember(entry);
  }
  return local;
}

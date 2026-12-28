// Action Log - tracks and displays all player actions during the game
// Now integrated into the sidebar/player panel

import { possessivePhrase } from '../utils/possessive.js';
import { formatUnitName } from '../utils/unitNames.js';
import { emitGameEvent, mapActionLogTypeToKind, shouldFanOutActionLogType } from '../multiplayer/gameEventLog.js';
import { chronologicalCasualtyLines, flyoverAaLogLines, formatLogLossLine, ownerLossFacts } from '../state/ownerLosses.js';
import {
  ACTION_LOG_STORAGE_PREFIX,
  actionLogStorageKey,
  forgetActionLog,
  onlineActionLogMatchId,
  rememberResumableOnlineGame,
  resolveActionLogMatchId,
  resumableActionLogMatchIds,
  sweepStaleActionLogs,
} from '../state/actionLogStorage.js';
import { compactPhaseLogRow, mergeLogEntries } from '../state/phaseLog.js';
import { formatTechLogText } from '../state/radioDeception.js';
import { formatUnitCountList } from '../state/ownerLosses.js';

export { mergeLogEntries };

export {
  ACTION_LOG_STORAGE_PREFIX,
  actionLogStorageKey,
  forgetActionLog,
  onlineActionLogMatchId,
  sweepStaleActionLogs,
};

// One combat or non-combat move. Player, counts, origin, and destination
// stay on the line. Separate moves are not folded into "Moved to X".
export function formatMobilizeLine(quantity, unitType, territory) {
  const count = Number(quantity) || 0;
  if (count <= 0 || !unitType) return '';
  const place = String(territory ?? '').replace(/\s+/g, ' ').trim();
  return `${count} ${formatUnitName(unitType)} → ${place || 'the board'}`;
}

export function formatUndoLine(units, from, to) {
  const parts = (Array.isArray(units) ? units : [])
    .filter((unit) => unit && (Number(unit.quantity) || 0) > 0 && unit.type)
    .map((unit) => `${Number(unit.quantity) || 0} ${formatUnitName(unit.type)}`);
  const body = parts.length ? parts.join(', ') : 'units';
  const origin = String(from ?? '').replace(/\s+/g, ' ').trim();
  const dest = String(to ?? '').replace(/\s+/g, ' ').trim();
  return `Undo: ${body} ${origin} → ${dest}`;
}

export function formatCombatMoveMessage(playerName, units, from, to) {
  const name = String(playerName || 'Player').replace(/\s+/g, ' ').trim() || 'Player';
  const unitStr = (Array.isArray(units) ? units : [])
    .filter((unit) => unit && (Number(unit.quantity) || 0) > 0 && unit.type)
    .map((unit) => `${Number(unit.quantity) || 0} ${unit.type}`)
    .join(', ');
  const body = unitStr || 'units';
  const origin = String(from || '').replace(/\s+/g, ' ').trim();
  const dest = String(to || '').replace(/\s+/g, ' ').trim();
  return `${name} moved ${body} from ${origin} to ${dest}`;
}

export function entriesForLogTab(entries) {
  return Array.isArray(entries) ? entries.slice() : [];
}

// U+21B6. A text glyph, drawn in the existing gold accent.
export const LOG_UNDO_MARK = '\u21B6';

const MOVE_LOG_TYPES = new Set(['move', 'attack', 'ncm']);

export function undoOfIds(entry) {
  const raw = entry?.data?.undoOf;
  const list = Array.isArray(raw) ? raw : (raw == null || raw === '' ? [] : [raw]);
  const ids = [];
  for (const id of list) {
    if (id == null || typeof id === 'object') continue;
    const text = String(id).trim();
    if (text) ids.push(text);
  }
  return ids;
}

function entryRound(entry) {
  return Math.max(1, Number(entry?.round || entry?.data?.round) || 1);
}

function entryPlayerId(entry) {
  return String(entry?.player?.id || entry?.playerId || '');
}

function bareMoveId(entry) {
  if (!entry || !MOVE_LOG_TYPES.has(entry.type)) return '';
  const moveId = entry.data?.moveId;
  return moveId != null && moveId !== '' ? String(moveId) : '';
}

// Round, player, and move id. A recycled mv1 from another turn does not match.
export function moveLineKey(entry) {
  const moveId = bareMoveId(entry);
  if (!moveId) return '';
  return `${entryRound(entry)}\n${entryPlayerId(entry)}\n${moveId}`;
}

export function undoTargetKey(round, playerId, moveId) {
  if (moveId == null || moveId === '') return '';
  return `${Math.max(1, Number(round) || 1)}\n${String(playerId || '')}\n${String(moveId)}`;
}

function unitSignature(units) {
  return (Array.isArray(units) ? units : [])
    .filter((unit) => unit && unit.type && (Number(unit.quantity) || 0) > 0)
    .map((unit) => `${unit.type}:${Number(unit.quantity) || 0}`)
    .sort()
    .join('|');
}

// The newest history row this turn has not already claimed.
// Another player's line, or another round, does not use up the id.
// Same from/to and the same units win. A from/to match is the fallback.
export function claimMoveId(entries, history, data, scope = {}) {
  if (!data || typeof data !== 'object' || data.moveId) return '';
  const round = Math.max(1, Number(scope.round) || 1);
  const playerId = String(scope.playerId || '');
  const used = new Set();
  for (const entry of entries || []) {
    if (!bareMoveId(entry)) continue;
    if (entryRound(entry) !== round) continue;
    const owner = entryPlayerId(entry);
    if (playerId && owner && owner !== playerId) continue;
    used.add(String(entry.data.moveId));
  }
  const origin = String(data.from ?? '');
  const dest = String(data.to ?? '');
  if (!origin || !dest) return '';
  const want = unitSignature(data.units);
  let fallback = '';
  const rows = Array.isArray(history) ? history : [];
  for (let i = rows.length - 1; i >= 0; i -= 1) {
    const move = rows[i];
    if (!move?.id || String(move.from ?? '') !== origin || String(move.to ?? '') !== dest) continue;
    const id = String(move.id);
    if (used.has(id)) continue;
    if (!fallback) fallback = id;
    if (want && unitSignature(move.units) === want) return id;
  }
  return fallback;
}

function routeSignature(entry) {
  const data = entry?.data || {};
  return `${String(data.from ?? '')}\n${String(data.to ?? '')}\n${unitSignature(data.units)}`;
}

// Only a link that names exactly one logged line is safe to paint.
// A repeated mv1, or undoOf on a line that is not an undo, marks nothing.
export function undoneMoveIds(entries) {
  const list = Array.isArray(entries) ? entries : [];
  const keyCount = new Map();
  const bareCount = new Map();
  for (const entry of list) {
    const key = moveLineKey(entry);
    if (key) keyCount.set(key, (keyCount.get(key) || 0) + 1);
    const bare = bareMoveId(entry);
    if (bare) bareCount.set(bare, (bareCount.get(bare) || 0) + 1);
  }
  const ids = new Set();
  for (const entry of list) {
    if (entry?.type !== 'undo-move') continue;
    for (const token of undoOfIds(entry)) {
      const scoped = token.includes('\n');
      const count = scoped ? keyCount.get(token) : bareCount.get(token);
      if (count === 1) ids.add(token);
    }
  }
  return ids;
}

// '' | 'undo' | 'undone'. Derived from undoOf. Old rows without it stay ''.
export function logLineUndoRole(entry, undoneIds) {
  if (!undoneIds?.has) return '';
  if (entry?.type === 'undo-move') {
    return undoOfIds(entry).some((token) => undoneIds.has(token)) ? 'undo' : '';
  }
  const key = moveLineKey(entry);
  if (key && undoneIds.has(key)) return 'undone';
  const bare = bareMoveId(entry);
  if (bare && undoneIds.has(bare)) return 'undone';
  return '';
}

function actionLogStorage() {
  return typeof globalThis !== 'undefined' ? globalThis.localStorage : null;
}

let restoredEntrySeq = 0;

export function serializeActionLog(entries) {
  return (Array.isArray(entries) ? entries : []).map((entry) => {
    const playerId = String(entry?.player?.id || entry?.playerId || '');
    const row = {
      type: entry?.type || '',
      data: entry?.data || {},
      timestamp: entry?.timestamp instanceof Date
        ? entry.timestamp.toISOString()
        : (entry?.timestamp || null),
      round: entry?.round || 1,
      playerName: String(entry?.player?.name || entry?.playerName || ''),
    };
    // Old rows omit this. A custom name is not the faction id, so a reload
    // must keep the id or the same turn splits into two rows.
    if (playerId) row.playerId = playerId;
    const actorId = String(entry?.actorId || '');
    if (actorId) row.actorId = actorId;
    const actorName = String(entry?.actorName || '');
    if (actorName) row.actorName = actorName;
    return row;
  });
}

// One live log. 768 KB keeps a long game (a few thousand lines) and leaves
// the rest of the origin quota for the autosave and the Game Logs archive.
export const ACTION_LOG_BYTE_BUDGET = 768 * 1024;
export const ACTION_LOG_PERSIST_MS = 400;

export function trimSerializedLog(rows, budget = ACTION_LOG_BYTE_BUDGET) {
  const list = Array.isArray(rows) ? rows : [];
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

function warnActionLog(message, err) {
  try { console.warn(message, err); } catch { /* console can be sealed */ }
}

// The game autosave uses a different key. A quota error drops this log only.
export function writeActionLog(storage, matchId, rows) {
  const key = actionLogStorageKey(matchId);
  if (!key || !storage?.setItem) return false;
  const body = JSON.stringify(trimSerializedLog(rows));
  try {
    storage.setItem(key, body);
    return true;
  } catch (err) {
    warnActionLog('Action log could not be saved. The game save is unchanged.', err);
    const shorter = trimSerializedLog(rows, Math.floor(ACTION_LOG_BYTE_BUDGET / 8));
    if (!shorter.length) {
      try { storage.removeItem?.(key); } catch { /* the autosave key is untouched */ }
      return false;
    }
    try {
      storage.setItem(key, JSON.stringify(shorter));
      return true;
    } catch (again) {
      warnActionLog('Action log dropped after a quota error.', again);
      try { storage.removeItem?.(key); } catch { /* the autosave key is untouched */ }
      return false;
    }
  }
}

export function persistActionLog(storage, matchId, entries) {
  return writeActionLog(storage, matchId, serializeActionLog(entries));
}

function hydrateStoredRows(rows) {
  return (Array.isArray(rows) ? rows : []).map((entry) => {
    restoredEntrySeq += 1;
    const playerName = String(entry?.playerName || entry?.actorName || '');
    const playerId = String(entry?.playerId || '');
    const actorId = String(entry?.actorId || '');
    const actorName = String(entry?.actorName || '');
    const player = (playerName || playerId)
      ? {
        ...(playerName ? { name: playerName } : {}),
        ...(playerId ? { id: playerId } : {}),
      }
      : null;
    return {
      id: `restored-${restoredEntrySeq}`,
      type: entry?.type || '',
      data: entry?.data || {},
      timestamp: new Date(entry?.timestamp || Date.now()),
      round: entry?.round || 1,
      player,
      playerName,
      ...(playerId ? { playerId } : {}),
      ...(actorId ? { actorId } : {}),
      ...(actorName ? { actorName } : {}),
    };
  });
}

// Same storage key as GAME_LOG_STORAGE_KEY in gameLogArchive.js.
const ARCHIVED_GAME_LOGS_KEY = 'tacticalRisk_gameLogs';

function rowsFromArchivedMatch(storage, matchId) {
  if (!matchId || !storage?.getItem) return [];
  try {
    const parsed = JSON.parse(storage.getItem(ARCHIVED_GAME_LOGS_KEY) || 'null');
    if (!Array.isArray(parsed)) return [];
    const row = parsed.find((item) => String(item?.id || '') === String(matchId));
    const lines = Array.isArray(row?.lines) ? row.lines : [];
    return lines.map((line) => ({
      // A phase header has data.phase. These are finished-game lines.
      // Marking them as phase headers dropped every line from the Log tab.
      type: 'archived',
      data: { message: String(line || '').replace(/\s+/g, ' ').trim() },
      timestamp: null,
      round: Number(row?.round) || 1,
      playerName: '',
    })).filter((entry) => entry.data.message);
  } catch {
    return [];
  }
}

export function readPersistedActionLog(storage, matchId) {
  const key = actionLogStorageKey(matchId);
  if (!key || !storage?.getItem) return [];
  try {
    const raw = storage.getItem(key);
    if (raw == null || raw === '') return hydrateStoredRows(rowsFromArchivedMatch(storage, matchId));
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return hydrateStoredRows(parsed);
  } catch {
    return [];
  }
}

// Lines already on the synced doc. Purchases, phase changes, and the
// individual from/to move lines are not in turnEvents or matchLog.
export function syncedActionLines(gameState) {
  const sections = Array.isArray(gameState?.matchLog) ? gameState.matchLog : [];
  const lines = [];
  for (const section of sections) {
    for (const line of section?.lines || []) {
      const text = String(line || '').replace(/\s+/g, ' ').trim();
      if (!text || text === '-No units lost' || text === '-No territories lost') continue;
      if (/queued against/i.test(text) || /^IPC Sabotage from /i.test(text)) continue;
      lines.push(text);
    }
  }
  return lines;
}

// One row per line the flat archive stores. undoOf is empty except on
// undo-move rows that carry a link.
export function actionLogLineFacts(actionLog) {
  const entries = Array.isArray(actionLog?.entries) ? actionLog.entries : [];
  const facts = [];
  for (const entry of entries) {
    const data = entry?.data || {};
    const message = data.message || entry?.type || '';
    const text = String(message).replace(/\s+/g, ' ').trim();
    if (!text) continue;
    facts.push({
      text,
      linkKey: moveLineKey(entry),
      undoOf: entry?.type === 'undo-move' ? undoOfIds(entry) : [],
    });
  }
  const seen = new Set(facts.map((fact) => fact.text));
  for (const line of syncedActionLines(actionLog?.gameState)) {
    if (!line || seen.has(line)) continue;
    facts.push({ text: line, linkKey: '', undoOf: [] });
  }
  return facts;
}

// Indexes into that flat list. Null when nothing is linked.
export function undoLinksForActionLog(actionLog) {
  const facts = actionLogLineFacts(actionLog);
  const keyCount = new Map();
  for (const fact of facts) {
    if (!fact.linkKey) continue;
    keyCount.set(fact.linkKey, (keyCount.get(fact.linkKey) || 0) + 1);
  }
  const moveIndex = new Map();
  facts.forEach((fact, index) => {
    if (fact.linkKey && keyCount.get(fact.linkKey) === 1) moveIndex.set(fact.linkKey, index);
  });
  const links = facts.map((fact) => {
    if (!fact.undoOf.length) return null;
    const idxs = [];
    for (const id of fact.undoOf) {
      const index = moveIndex.get(id);
      if (Number.isInteger(index) && !idxs.includes(index)) idxs.push(index);
    }
    return idxs.length ? idxs : null;
  });
  return links.some(Boolean) ? links : null;
}

export function panelLogView(entries, gameState) {
  const local = mergeLogEntries(entriesForLogTab(entries), gameState);
  const seen = new Set(local.map((entry) => String(entry?.data?.message || '').replace(/\s+/g, ' ').trim()));
  const synced = syncedActionLines(gameState).filter((line) => line && !seen.has(line));
  return { local, synced };
}

// A capital already stored on the seat (synced playerState) with no local
// line. Does not move an existing line. Old mis-filed rows stay where
// they were saved.
export function withCapitalPlacements(entries, gameState) {
  const list = Array.isArray(entries) ? entries.slice() : [];
  const players = Array.isArray(gameState?.players) ? gameState.players : [];
  const seen = new Set();
  for (const entry of list) {
    if (entry?.type !== 'capital') continue;
    const place = logText(entry?.data?.territory);
    if (place) seen.add(place);
  }
  const seatOf = (id) => players.findIndex((player) => player?.id === id);
  for (let i = 0; i < players.length; i += 1) {
    const player = players[i];
    const place = logText(gameState?.playerState?.[player?.id]?.capitalTerritory);
    if (!place || seen.has(place)) continue;
    seen.add(place);
    const snap = actorSnapshot(player);
    const row = {
      type: 'capital',
      round: 1,
      player: snap,
      ...(snap?.id ? { playerId: snap.id, actorId: snap.id } : {}),
      ...(snap?.name ? { playerName: snap.name, actorName: snap.name } : {}),
      data: {
        message: formatCapitalLine(place),
        territory: place,
        color: typeof player?.color === 'string' ? player.color : '',
      },
    };
    let at = list.length;
    for (let j = 0; j < list.length; j += 1) {
      const owner = logPlayerId(list[j]);
      const seat = seatOf(owner);
      if (seat > i) {
        at = j;
        break;
      }
    }
    list.splice(at, 0, row);
  }
  return list;
}

const LOG_QUIET_LINES = new Set(['-No units lost', '-No territories lost']);

function logText(value) {
  return String(value ?? '').replace(/\s+/g, ' ').trim();
}

function logPlayerName(entry) {
  return logText(entry?.player?.name || entry?.actorName || entry?.playerName) || 'Player';
}

function logPlayerId(entry) {
  return logText(entry?.player?.id || entry?.actorId || entry?.playerId || '');
}

// The seat who did the action, copied at write time. A later current-player
// change cannot retarget the line. Old rows omit this and keep playerId.
export function actorSnapshot(player) {
  if (!player || typeof player !== 'object') return null;
  const id = logText(player.id);
  const name = logText(player.name);
  if (!id && !name) return null;
  const snap = {};
  if (id) snap.id = id;
  if (name) snap.name = name;
  return snap;
}

// The Log summary already used for a human capital. AI lines use it too.
export function formatCapitalLine(territory) {
  const place = logText(territory);
  if (!place) return '';
  return `Initial Capital Deployment ${place}`;
}

export function formatBattleLossPhrase(types) {
  return formatCombatLogUnits(types);
}

function forceCountMap(raw) {
  if (!raw) return {};
  if (Array.isArray(raw)) {
    const map = {};
    for (const unit of raw) {
      const type = unit?.type;
      const qty = Number(unit?.quantity) || 0;
      if (!type || qty <= 0) continue;
      map[type] = (map[type] || 0) + qty;
    }
    return map;
  }
  if (typeof raw === 'object') return raw;
  return {};
}

const COMBAT_LOG_UNIT_ORDER = [
  'infantry', 'garrison', 'mechanizedInfantry', 'artillery', 'armour', 'tank',
  'submarine', 'destroyer', 'cruiser', 'carrier', 'battleship', 'transport',
  'fighter', 'tacticalBomber', 'bomber', 'aaGun', 'factory',
];

function formatCombatLogUnits(types) {
  const rows = Object.entries(forceCountMap(types))
    .filter(([, n]) => n > 0)
    .sort((a, b) => {
      const ai = COMBAT_LOG_UNIT_ORDER.indexOf(a[0]);
      const bi = COMBAT_LOG_UNIT_ORDER.indexOf(b[0]);
      return (ai === -1 ? 99 : ai) - (bi === -1 ? 99 : bi) || a[0].localeCompare(b[0]);
    });
  if (!rows.length) return 'None';
  return rows.map(([type, n]) => {
    const word = formatUnitName(type);
    const plural = n === 1 || word === 'Infantry' || word === 'Artillery' || /s$/i.test(word)
      ? word
      : `${word}s`;
    return `${n} ${plural}`;
  }).join(', ');
}

export function formatCombatForceLine(name, role, force) {
  const who = logText(name) || (role === 'Defender' ? 'Defender' : 'Attacker');
  return `->${who} (${role}): ${formatBattleLossPhrase(forceCountMap(force))}`;
}

export function formatCombatOutcomeLine(territory, attackerName, defenderName, attackerWon) {
  const place = logText(territory);
  if (!place) return '';
  const attacker = logText(attackerName) || 'Attacker';
  const defender = logText(defenderName) || 'Defender';
  if (attackerWon) return `${attacker} takes ${place} from ${defender}`;
  return `${defender} holds ${place}`;
}

export function formatCombatBattleLine(territory, attackerLosses, defenderLosses, extras = {}) {
  const place = logText(territory);
  if (!place) return '';
  const attacker = logText(extras.attacker) || 'Attacker';
  const defender = logText(extras.defender) || 'Defender';
  const attackerWon = extras.attackerWon === true;
  return [
    `${place} Battle`,
    formatCombatForceLine(attacker, 'Attacker', extras.attackerForce),
    formatCombatForceLine(defender, 'Defender', extras.defenderForce),
    'Losses:',
    formatCombatForceLine(attacker, 'Attacker', attackerLosses),
    formatCombatForceLine(defender, 'Defender', defenderLosses),
    formatCombatOutcomeLine(place, attacker, defender, attackerWon),
  ].join('\n');
}

export function logOriginTerritory(entry) {
  const data = entry?.data || {};
  const origin = logText(data.origin || data.from || data.territory);
  if (origin) return origin;
  const rawMessage = String(data.message ?? '').replace(/\r/g, '');
  const firstLine = logText(rawMessage.split('\n')[0]);
  const message = logText(data.message);
  const battle = /^(.+) Battle$/.exec(firstLine);
  if (battle) return battle[1];
  const oldBattle = /^(.+) BATTLE - /.exec(message);
  if (oldBattle) return oldBattle[1];
  const takesFrom = / takes (.+) from /.exec(message);
  if (takesFrom) return takesFrom[1];
  const holds = / holds (.+)$/.exec(message);
  if (holds) return holds[1];
  const takes = / Takes (.+)$/.exec(message);
  if (takes) return takes[1];
  const oldHolds = / Holds (.+)$/.exec(message);
  if (oldHolds) return oldHolds[1];
  const capital = /^Initial Capital Deployment (.+)$/.exec(message);
  if (capital) return capital[1];
  return '';
}

// "Round 2 - Robert's turn begins", "Round 2 - British turn begins",
// "Round 2 - Germans' turn begins".
function turnBegan(message) {
  const match = /^Round (\d+) - (.+) turn begins$/.exec(logText(message));
  if (!match) return null;
  let playerName = match[2].trim();
  if (playerName.endsWith("'s")) playerName = playerName.slice(0, -2).trim();
  else if (playerName.endsWith("'")) playerName = playerName.slice(0, -1).trim();
  if (!playerName) return null;
  return { round: Math.max(1, Number(match[1]) || 1), playerName };
}

function isPhaseHeader(entry) {
  return entry?.type === 'phase' && !!logText(entry?.data?.phase);
}

function isArchivedLine(entry) {
  return entry?.type === 'archived' || (entry?.type === 'phase' && !logText(entry?.data?.phase));
}

const PURCHASE_ORDER = [
  'infantry', 'mechanizedInfantry', 'artillery', 'armour', 'fighter', 'tacticalBomber',
  'bomber', 'transport', 'submarine', 'destroyer', 'cruiser', 'battleship', 'carrier', 'aaGun', 'factory',
];

function purchasePlural(name, n) {
  if (n === 1 || name === 'Infantry' || name === 'Artillery' || /s$/i.test(name)) return name;
  return `${name}s`;
}

// "Bastion purchased 3 Infantry, 1 Tank".
export function formatPurchaseLine(playerName, units) {
  const totals = new Map();
  for (const unit of units || []) {
    const type = unit?.type;
    const qty = Number(unit?.quantity) || 0;
    if (!type || qty <= 0) continue;
    totals.set(type, (totals.get(type) || 0) + qty);
  }
  const parts = [...totals.entries()]
    .sort((a, b) => {
      const ai = PURCHASE_ORDER.indexOf(a[0]);
      const bi = PURCHASE_ORDER.indexOf(b[0]);
      return (ai === -1 ? 99 : ai) - (bi === -1 ? 99 : bi) || a[0].localeCompare(b[0]);
    })
    .map(([type, qty]) => `${qty} ${purchasePlural(formatUnitName(type), qty)}`);
  const who = logText(playerName);
  if (!who || !parts.length) return '';
  return `${who} purchased ${parts.join(', ')}`;
}

// Combat losses from turnEvents (already on the doc), labelled with the
// unit's owner. A loss outside Conduct Combat keeps that phase. Quiet
// ping lines are not log rows.
export function lossSectionsForLog(entries, gameState) {
  const seen = new Set((Array.isArray(entries) ? entries : []).map((entry) => logText(entry?.data?.message)));
  const localAirRounds = new Set((Array.isArray(entries) ? entries : [])
    .filter((entry) => entry?.type === 'air-destroyed')
    .map((entry) => Math.max(1, Number(entry.round) || 1)));
  const players = gameState?.players || [];
  const events = gameState?.turnEvents;
  const flyover = flyoverAaLogLines(events, players);
  const chrono = chronologicalCasualtyLines(events, players);
  const flyoverKeys = new Set(flyover.map((row) => `${row.round}\n${row.place}\n${row.phase}`));
  const facts = ownerLossFacts(events, { players }).filter((fact) => {
    if (fact.phase === 'Conduct Combat') return false;
    if (flyoverKeys.has(`${fact.round}\n${fact.place}\n${fact.phase}`)) return false;
    return true;
  });
  const groups = new Map();
  const sectionFor = (round, turnOwnerId, phase) => {
    const key = `${round}:${turnOwnerId}:${phase}`;
    let group = groups.get(key);
    if (!group) {
      group = {
        round,
        playerId: turnOwnerId,
        playerName: logText(
          (gameState?.players || []).find((player) => player?.id === turnOwnerId)?.name || turnOwnerId,
        ) || 'Seat',
        phase,
        lines: [],
      };
      groups.set(key, group);
    }
    return group;
  };
  for (const row of flyover) {
    sectionFor(row.round, row.turnOwnerId || '', row.phase).lines.push(row.line);
  }
  for (const row of chrono) {
    if (row.phase === 'Conduct Combat') continue;
    sectionFor(row.round, row.turnOwnerId || '', row.phase).lines.push(row.line);
  }
  const captures = new Set((Array.isArray(events) ? events : [])
    .filter((ev) => ev && ev.undone !== true && ev.type === 'territory_captured')
    .map((ev) => `${Math.max(1, Number(ev.round) || 1)}\n${logText(ev.territory)}`));
  const seenBattles = new Set();
  for (const ev of Array.isArray(events) ? events : []) {
    if (!ev || ev.undone === true || ev.type !== 'combat' || ev.raid) continue;
    const place = logText(ev.territory);
    if (!place) continue;
    const round = Math.max(1, Number(ev.round) || 1);
    const turnOwnerId = logText(ev.turnOwnerId || ev.attackerId || ev.playerId);
    const key = `${round}\n${place}\n${turnOwnerId}`;
    if (seenBattles.has(key)) continue;
    seenBattles.add(key);
    const attackerWon = ev.outcome === 'attacker' || captures.has(`${round}\n${place}`);
    const nameOf = (id, fallback) => logText(
      (players || []).find((player) => player?.id === id)?.name || fallback || id,
    );
    const battle = formatCombatBattleLine(place, ev.attackerLosses, ev.defenderLosses, {
      attacker: ev.attacker || nameOf(ev.attackerId || ev.playerId, 'Attacker'),
      defender: ev.defender || nameOf(ev.defenderId, 'Defender'),
      attackerForce: ev.attackerForce,
      defenderForce: ev.defenderForce,
      attackerWon,
    });
    const section = sectionFor(round, turnOwnerId, 'Conduct Combat');
    if (battle) section.lines.push(battle);
  }
  for (const fact of facts) {
    // Stranded-air lines are already on the local log. Flyover AA is not
    // one of those facts, so a same-round air-destroyed entry must not hide it.
    if (fact.phase === 'Non-Combat Movement' && localAirRounds.has(fact.round)) continue;
    const line = formatLogLossLine(fact.ownerName, fact.types, fact.place);
    if (!line || LOG_QUIET_LINES.has(line) || seen.has(line)) continue;
    sectionFor(fact.round, fact.turnOwnerId || fact.ownerId, fact.phase).lines.push(line);
  }
  const phaseRank = {
    Setup: 0,
    'Develop Tech': 1,
    'Purchase Units': 2,
    'Combat Movement': 3,
    'Conduct Combat': 4,
    'Non-Combat Movement': 5,
    'Mobilize Units': 6,
    'Collect Income': 7,
  };
  return [...groups.values()]
    .filter((section) => section.lines.length)
    .sort((a, b) => (
      (Number(a.round) || 0) - (Number(b.round) || 0)
      || (phaseRank[a.phase] ?? 50) - (phaseRank[b.phase] ?? 50)
    ));
}

function isMobilizeTitle(title) {
  return /mobilize/i.test(String(title || ''));
}

function isPurchaseTitle(title) {
  return /^purchase/i.test(String(title || ''));
}

function isNonCombatTitle(title) {
  return /non[-\s]?combat/i.test(String(title || ''));
}

function isCombatMovesTitle(title) {
  const text = String(title || '');
  return /combat/i.test(text) && !isNonCombatTitle(text);
}

// Log section titles. Game HUD phase names stay Combat Movement / Purchase Units.
export function normalizeLogPhaseTitle(title) {
  const text = logText(title);
  if (!text || /^moves$/i.test(text)) return '';
  if (isPurchaseTitle(text)) return 'Purchases';
  if (isNonCombatTitle(text)) return 'Non-Combat Moves';
  if (isCombatMovesTitle(text) && !/conduct/i.test(text)) return 'Combat Moves';
  if (isMobilizeTitle(text)) return 'Mobilize';
  return text;
}

const LOG_PHASE_RANK = {
  Setup: 0,
  'Develop Tech': 1,
  Purchases: 2,
  'Combat Moves': 3,
  'Conduct Combat': 4,
  'Non-Combat Moves': 5,
  Mobilize: 6,
  'Collect Income': 7,
};

function isMoveLogEntry(entry) {
  const type = entry?.type;
  if (type === 'move' || type === 'attack' || type === 'ncm' || type === 'undo-move') return true;
  const message = logText(entry?.data?.message);
  return /\bmoved\b/i.test(message) || /^Undo:/i.test(message);
}

function inferMoveSectionTitle(entry, currentTitle) {
  const current = normalizeLogPhaseTitle(currentTitle);
  if (current === 'Combat Moves' || current === 'Non-Combat Moves') return current;
  if (entry?.type === 'ncm') return 'Non-Combat Moves';
  const named = normalizeLogPhaseTitle(entry?.data?.phase || entry?.phase || '');
  if (named === 'Combat Moves' || named === 'Non-Combat Moves') return named;
  return 'Combat Moves';
}

function inferLooseSectionTitle(entry) {
  const type = entry?.type;
  if (type === 'purchase' || type === 'purchase-note' || type === 'repair') return 'Purchases';
  if (type === 'mobilize') return 'Mobilize';
  if (type === 'placement' || type === 'placement-summary' || type === 'capital') return 'Setup';
  if (type === 'combat' || type === 'combat-summary' || type === 'capture' || type === 'combat-battle' || type === 'combat-outcome') return 'Conduct Combat';
  if (type === 'tech') return 'Develop Tech';
  if (type === 'income') return 'Collect Income';
  return '';
}

function mergeAndSortLogPhases(phases) {
  const merged = [];
  const byTitle = new Map();
  for (const phase of phases || []) {
    const title = normalizeLogPhaseTitle(phase?.title) || logText(phase?.title) || 'Phase';
    const existing = byTitle.get(title);
    if (existing) {
      existing.entries.push(...(phase.entries || []));
      continue;
    }
    const row = { ...phase, title, entries: [...(phase.entries || [])] };
    byTitle.set(title, row);
    merged.push(row);
  }
  return merged
    .map((phase, index) => ({ phase, index }))
    .sort((a, b) => {
      const aRank = LOG_PHASE_RANK[a.phase.title];
      const bRank = LOG_PHASE_RANK[b.phase.title];
      const left = aRank == null ? 50 + a.index : aRank;
      const right = bRank == null ? 50 + b.index : bRank;
      return left - right || a.index - b.index;
    })
    .map((row) => row.phase);
}

// One Purchase phase, ahead of Mobilize. Lines already filed under a
// purchase header move with it. An empty header is dropped.
function withPurchase(turn) {
  const kept = [];
  const bought = [];
  for (const phase of turn.phases) {
    const stay = [];
    for (const entry of phase.entries) {
      if (entry?.type === 'purchase') bought.push(entry);
      else stay.push(entry);
    }
    if (!stay.length) continue;
    if (isPurchaseTitle(phase.title) && !stay.length) continue;
    kept.push({ ...phase, entries: stay });
  }
  if (!bought.length) return kept;
  const phase = {
    key: `${turn.key}:Purchases`,
    title: 'Purchases',
    entries: bought,
  };
  const mobilize = kept.findIndex((item) => isMobilizeTitle(item.title));
  if (mobilize >= 0) kept.splice(mobilize, 0, phase);
  else kept.unshift(phase);
  return kept;
}

// Pull purchased placements into one Mobilize phase and put that phase
// immediately after Non-Combat. No placements means no Mobilize row, so an
// old save that never recorded them stays as it was.
function withMobilize(turn) {
  const kept = [];
  const mobilized = [];
  for (const phase of turn.phases) {
    if (isMobilizeTitle(phase.title)) {
      mobilized.push(...phase.entries);
      continue;
    }
    const stay = [];
    for (const entry of phase.entries) {
      if (entry?.type === 'mobilize') mobilized.push(entry);
      else stay.push(entry);
    }
    if (stay.length) kept.push({ ...phase, entries: stay });
  }
  if (!mobilized.length) return kept;
  const phase = {
    key: `${turn.key}:Mobilize`,
    title: 'Mobilize',
    entries: mobilized,
  };
  const ncm = kept.findIndex((item) => isNonCombatTitle(item.title));
  if (ncm >= 0) {
    kept.splice(ncm + 1, 0, phase);
    return kept;
  }
  const later = kept.findIndex((item) => /collect income|^losses$/i.test(item.title));
  if (later >= 0) kept.splice(later, 0, phase);
  else kept.push(phase);
  return kept;
}

function isSetupEntry(entry) {
  const type = entry?.type;
  return type === 'capital' || type === 'placement' || type === 'placement-summary';
}

function withSetup(turn, isFirstTurn) {
  const kept = [];
  const setup = [];
  for (const phase of turn.phases) {
    if (phase.title === 'Setup') {
      setup.push(...phase.entries);
      continue;
    }
    const stay = [];
    for (const entry of phase.entries) {
      if (isSetupEntry(entry)) setup.push(entry);
      else stay.push(entry);
    }
    if (stay.length) kept.push({ ...phase, entries: stay });
  }
  if (!isFirstTurn || !setup.length) return kept;
  const capital = [];
  const rest = [];
  for (const entry of setup) {
    if (entry?.type === 'capital') capital.push(entry);
    else rest.push(entry);
  }
  kept.unshift({
    key: `${turn.key}:Setup`,
    title: 'Setup',
    entries: [...capital, ...rest],
  });
  return kept;
}

function rewriteCombatPhase(turn) {
  return (turn.phases || []).map((phase) => {
    if (phase.title !== 'Conduct Combat') return phase;
    const entries = [];
    const seen = new Set();
    for (const entry of phase.entries || []) {
      const rewritten = rewriteCombatEntry(entry);
      const rows = Array.isArray(rewritten) ? rewritten : (rewritten ? [rewritten] : []);
      for (const row of rows) {
        const message = logText(row?.data?.message);
        if (message && seen.has(message)) continue;
        if (message) seen.add(message);
        entries.push(row);
      }
    }
    return { ...phase, entries };
  });
}

function rewriteCombatEntry(entry) {
  const type = entry?.type;
  const data = entry?.data || {};
  if (type === 'combat-battle' || type === 'combat-outcome') return entry;
  if (type === 'capture') {
    const place = logText(data.territory);
    const who = logText(entry?.player?.name || data.attacker) || 'Attacker';
    if (!place) return entry;
    return {
      ...entry,
      type: 'combat-outcome',
      data: { ...data, message: `${who} takes ${place}`, territory: place, origin: place },
    };
  }
  if (type !== 'combat' && type !== 'combat-summary') return entry;
  const place = logText(data.territory);
  if (!place) return entry;
  const attackerWon = data.conquered === true || data.winner === 'attacker' || data.winner === data.attacker || /conquered|wins/i.test(String(data.message || ''));
  const battle = formatCombatBattleLine(
    place,
    data.attackerLosses || data.result?.attackerLosses,
    data.defenderLosses || data.result?.defenderLosses,
    {
      attacker: data.attacker || entry?.player?.name,
      defender: data.defender,
      attackerForce: data.attackerForce || data.result?.attackerForce,
      defenderForce: data.defenderForce || data.result?.defenderForce,
      attackerWon,
    },
  );
  if (!battle) return entry;
  return {
    ...entry,
    type: 'combat-battle',
    data: { ...data, message: battle, territory: place, origin: place },
  };
}

// One disclosure per round ("Turn N", oldest first), then one per player
// turn ("Name Turn N", in the order those turns were played), then the
// phase rows. Move lines stay in the order they were logged. Every level
// starts closed; the caller remembers what the player opened.
export function buildLogDisclosure(entries, lossSections = []) {
  const rounds = [];
  const roundByNumber = new Map();
  const byKey = new Map();
  let phase = null;
  let carriedTurn = null;

  const ensureRound = (round) => {
    let group = roundByNumber.get(round);
    if (!group) {
      group = {
        key: `round:${round}`,
        round,
        title: `Turn ${round}`,
        turns: [],
      };
      roundByNumber.set(round, group);
      rounds.push(group);
    }
    return group;
  };

  const ensureTurn = (entry, fallback = {}) => {
    const round = Math.max(1, Number(entry?.round || entry?.data?.round || fallback.round) || 1);
    const named = logPlayerName(entry);
    const playerName = named !== 'Player'
      ? named
      : (logText(fallback.playerName) || 'Player');
    const explicitId = logPlayerId(entry) || logText(fallback.playerId);
    let turn = explicitId ? byKey.get(`${round}:${explicitId}`) : null;
    if (!turn && playerName && playerName !== 'Player') {
      for (const group of rounds) {
        turn = group.turns.find((item) => item.round === round && item.playerName === playerName) || null;
        if (turn) break;
      }
    }
    if (!turn && !explicitId) turn = byKey.get(`${round}:${playerName}`) || null;
    if (!turn) {
      const playerId = explicitId || playerName || 'Player';
      const key = `${round}:${playerId}`;
      turn = {
        key,
        round,
        playerId,
        playerName: playerName || 'Player',
        title: `${playerName || 'Player'} Turn ${round}`,
        phases: [],
      };
      byKey.set(key, turn);
      ensureRound(round).turns.push(turn);
    } else if (playerName && playerName !== 'Player') {
      turn.playerName = playerName;
      turn.title = `${playerName} Turn ${round}`;
    }
    if (explicitId) {
      turn.playerId = explicitId;
      byKey.set(`${round}:${explicitId}`, turn);
    }
    return turn;
  };

  const ensurePhaseRow = (turn, title) => {
    const normalized = normalizeLogPhaseTitle(title) || logText(title) || 'Phase';
    let row = turn.phases.find((item) => item.title === normalized);
    if (!row) {
      row = {
        key: `${turn.key}:${normalized}`,
        title: normalized,
        entries: [],
      };
      turn.phases.push(row);
    }
    return row;
  };

  const pushLine = (turn, entry) => {
    const currentTitle = (phase && String(phase.key).startsWith(`${turn.key}:`))
      ? normalizeLogPhaseTitle(phase.title)
      : '';
    let title = currentTitle;
    const inferred = inferLooseSectionTitle(entry);
    if (isMoveLogEntry(entry)) title = inferMoveSectionTitle(entry, currentTitle);
    else if (inferred === 'Purchases' || inferred === 'Setup' || inferred === 'Conduct Combat') title = inferred;
    else if (!title) title = inferred;
    if (!title) {
      turn._pending = turn._pending || [];
      turn._pending.push(entry);
      return;
    }
    const row = ensurePhaseRow(turn, title);
    row.entries.push(entry);
  };

  const flushPending = (turn) => {
    const pending = turn._pending || [];
    delete turn._pending;
    if (!pending.length) return;
    const hostTitle = turn.phases[0]?.title
      || inferLooseSectionTitle(pending[0])
      || (isMoveLogEntry(pending[0]) ? inferMoveSectionTitle(pending[0], '') : 'Setup');
    const host = ensurePhaseRow(turn, hostTitle);
    host.entries.unshift(...pending);
  };

  for (const entry of Array.isArray(entries) ? entries : []) {
    if (!entry || typeof entry !== 'object') continue;
    if (/queued against/i.test(String(entry?.data?.message || ''))
      || /^IPC Sabotage from /i.test(String(entry?.data?.message || ''))) continue;
    if (isArchivedLine(entry)) {
      const began = turnBegan(entry?.data?.message);
      if (began) {
        carriedTurn = ensureTurn({
          round: began.round,
          player: { name: began.playerName },
          playerName: began.playerName,
        });
        phase = null;
      }
      const turn = began ? carriedTurn : (carriedTurn || ensureTurn(entry));
      pushLine(turn, entry);
      continue;
    }
    carriedTurn = null;
    if (entry.type === 'turn') {
      ensureTurn(entry);
      phase = null;
      continue;
    }
    if (isPhaseHeader(entry)) {
      const turn = ensureTurn(entry);
      const title = normalizeLogPhaseTitle(entry?.data?.phase) || logText(entry?.data?.phase) || 'Phase';
      let key = `${turn.key}:${title}`;
      let n = 2;
      while (turn.phases.some((item) => item.key === key)) {
        key = `${turn.key}:${title}:${n}`;
        n += 1;
      }
      phase = {
        key,
        title,
        entries: [],
      };
      turn.phases.push(phase);
      continue;
    }
    const turn = ensureTurn(entry);
    pushLine(turn, entry);
  }

  for (const round of rounds) {
    for (const turn of round.turns) flushPending(turn);
  }

  for (const section of lossSections || []) {
    if (!section?.lines?.length) continue;
    const turn = ensureTurn({
      round: section.round,
      player: { id: section.playerId, name: section.playerName },
    });
    const title = normalizeLogPhaseTitle(section.phase) || 'Conduct Combat';
    let phaseRow = turn.phases.find((item) => item.title === title);
    if (!phaseRow) {
      phaseRow = {
        key: `${turn.key}:${title}`,
        title,
        entries: [],
      };
      turn.phases.push(phaseRow);
    }
    for (const line of section.lines) {
      const origin = logOriginTerritory({ data: { message: line } });
      phaseRow.entries.push({
        type: origin && (/ Battle(?:\n|$)/.test(line) || / BATTLE - | Takes | Holds | takes | holds /.test(line)) ? 'combat-battle' : 'synced',
        timestamp: null,
        data: { message: line, ...(origin ? { territory: origin, origin } : {}) },
      });
    }
  }

  const firstRoundByPlayer = new Map();
  for (const round of rounds) {
    for (const turn of round.turns) {
      const id = turn.playerId || turn.playerName;
      if (!firstRoundByPlayer.has(id) || round.round < firstRoundByPlayer.get(id)) {
        firstRoundByPlayer.set(id, round.round);
      }
    }
  }

  for (const round of rounds) {
    for (const turn of round.turns) {
      turn.phases = withMobilize(turn);
      turn.phases = withPurchase(turn);
      turn.phases = withSetup(turn, firstRoundByPlayer.get(turn.playerId || turn.playerName) === round.round);
      turn.phases = rewriteCombatPhase(turn);
      turn.phases = mergeAndSortLogPhases(turn.phases);
    }
  }
  rounds.sort((a, b) => a.round - b.round);
  return rounds;
}

export function summarizeLogEntry(entry) {
  if (entry?.type === 'capital') {
    const line = formatCapitalLine(entry?.data?.territory);
    if (line) return line;
  }
  if (entry?.type === 'combat-battle' || entry?.type === 'combat-outcome') {
    return String(entry?.data?.message || '');
  }
  const data = entry?.data || {};
  if (data.ai && data.message) return String(data.message);
  if (entry?.type === 'move' || entry?.type === 'attack' || entry?.type === 'ncm') {
    if (data.from && data.to) {
      const who = entry?.player?.name || '';
      if (Array.isArray(data.units) && data.units.length) {
        return formatCombatMoveMessage(who, data.units, data.from, data.to);
      }
      if (data.message && String(data.message).includes(String(data.from)) && String(data.message).includes(String(data.to))) {
        return String(data.message);
      }
      return formatCombatMoveMessage(who, data.units, data.from, data.to);
    }
    return String(data.message || '');
  }
  return null;
}

export class ActionLog {
  constructor() {
    this.gameState = null;
    this.entries = [];
    // The right-panel log and the main-menu Game Logs keep the whole game.
    this.maxEntries = Infinity;
    this._unsubscribe = null;
    this.onHighlightTerritory = null; // Callback for territory highlighting
    this.onHighlightMovement = null; // Callback for movement arrow highlighting
    this.onCenterTerritory = null;
    this.isCollapsed = true; // Start collapsed

    this._create();
  }

  // Set callback for highlighting territories on hover
  setHighlightCallback(callback) {
    this.onHighlightTerritory = callback;
  }

  // Set callback for highlighting movement arrows
  setMovementHighlightCallback(callback) {
    this.onHighlightMovement = callback;
  }

  setCenterCallback(callback) {
    this.onCenterTerritory = callback;
  }

  _create() {
    // Note: Visual display is now handled by PlayerPanel's Log tab
    // This class just stores entries and provides logging methods
    this.el = null;
    this.contentEl = null;
  }

  setGameState(gameState) {
    if (this._unsubscribe) {
      this._unsubscribe();
    }

    if (this._undoBoundState && this._undoBoundState.onMovementUndone === this._onMovementUndone) {
      Object.defineProperty(this._undoBoundState, 'onMovementUndone', {
        value: null,
        writable: true,
        configurable: true,
        enumerable: false,
      });
    }
    if (this._undoBoundState && this._undoBoundState.onMobilizationUndone === this._onMobilizationUndone) {
      Object.defineProperty(this._undoBoundState, 'onMobilizationUndone', {
        value: null,
        writable: true,
        configurable: true,
        enumerable: false,
      });
    }
    this._undoBoundState = null;
    this.gameState = gameState;
    this._bindCapitalHook(gameState);
    this._onMovementUndone = (moves) => {
      for (const move of moves || []) this.logMoveUndo(move);
    };
    this._onMobilizationUndone = (placement) => {
      this.unlogMobilize(placement);
    };
    if (gameState) {
      Object.defineProperty(gameState, 'onMovementUndone', {
        value: this._onMovementUndone,
        writable: true,
        configurable: true,
        enumerable: false,
      });
      Object.defineProperty(gameState, 'onMobilizationUndone', {
        value: this._onMobilizationUndone,
        writable: true,
        configurable: true,
        enumerable: false,
      });
      this._undoBoundState = gameState;
    }
    this.matchId = resolveActionLogMatchId(gameState);
    this.sessionId = this.matchId
      || this.sessionId
      || `g${Date.now().toString(36)}`;
    const storage = actionLogStorage();
    const onlineGameId = gameState?.syncManager?.gameId || gameState?.onlineGameId || '';
    if (gameState?.isMultiplayer && onlineGameId) {
      rememberResumableOnlineGame(storage, { id: onlineGameId, status: 'active' });
    }
    this._archived = false;
    sweepStaleActionLogs(storage, resumableActionLogMatchIds(storage, gameState));
    this.entries = mergeLogEntries(readPersistedActionLog(storage, this.matchId), gameState);
    if (this._phaseLogUnsub) {
      this._phaseLogUnsub();
      this._phaseLogUnsub = null;
    }
    if (gameState?.subscribe) {
      this._phaseLogUnsub = gameState.subscribe(() => this.hydrateCloudPhaseLog());
    }
    this._bindUnloadFlush();
    if (gameState) {
      gameState.onNcmAirDestroyed = (rows, copy) => this.logAirDestroyed(rows, copy);
      gameState.onPurchasesChanged = () => this.syncPurchaseLine();
      gameState.onPurchasesCommitted = () => this.commitPurchaseLine();
    }
    // Note: Visual rendering is handled by PlayerPanel
  }

  show() {
    // No-op: display handled by PlayerPanel
  }

  hide() {
    // No-op: display handled by PlayerPanel
  }

  // Log a game action without fanning it out to games/{id}/events.
  // The compact phaseLog on the game doc still carries the line to other seats.
  logLocal(type, data, actor) {
    this._push(type, data, actor);
  }

  // Non-enumerable, same as the undo hooks, so it never rides on the game doc.
  _bindCapitalHook(gameState) {
    if (this._capitalBound && this._capitalBound.onCapitalPlaced === this._onCapitalPlaced) {
      Object.defineProperty(this._capitalBound, 'onCapitalPlaced', {
        value: null,
        writable: true,
        configurable: true,
        enumerable: false,
      });
    }
    this._capitalBound = null;
    this._onCapitalPlaced = (player, territory) => {
      this.logCapitalPlacement(territory, player);
    };
    if (!gameState) return;
    Object.defineProperty(gameState, 'onCapitalPlaced', {
      value: this._onCapitalPlaced,
      writable: true,
      configurable: true,
      enumerable: false,
    });
    this._capitalBound = gameState;
  }

  _purchaseEntry(playerId, round) {
    const who = logText(playerId);
    const turn = Math.max(1, Number(round) || 1);
    for (let i = this.entries.length - 1; i >= 0; i--) {
      const entry = this.entries[i];
      if (entry?.type !== 'purchase') continue;
      const entryRound = Math.max(1, Number(entry.round) || 1);
      if (entryRound !== turn) continue;
      const entryOwner = entry.player?.id || entry.playerId || '';
      if (who && entryOwner && entryOwner !== who) continue;
      return entry;
    }
    return null;
  }

  // One purchase line per player per round. Undo rewrites it. Leaving
  // Purchase freezes it so Mobilize does not erase the line.
  _replacePurchase(data, player) {
    const gs = this.gameState;
    const who = player || data?.player || gs?.currentPlayer;
    const round = Math.max(1, Number(gs?.round || data?.round) || 1);
    const units = Array.isArray(data?.units) ? data.units : [];
    const message = logText(data?.message) || formatPurchaseLine(who?.name, units);
    const existing = this._purchaseEntry(who?.id, round);
    if (!message) {
      if (existing && !existing.data?.frozen) {
        this.entries = this.entries.filter((entry) => entry !== existing);
        this._schedulePersist();
      }
      return;
    }
    if (existing) {
      existing.data = {
        ...(existing.data || {}),
        message,
        units,
        frozen: existing.data?.frozen === true || data?.frozen === true,
      };
      this._writeCloudPhaseLog(existing, { replacePurchase: true });
      this._schedulePersist();
      return;
    }
    this._push('purchase', {
      message,
      units,
      frozen: data?.frozen === true,
      color: who?.color,
    }, who);
  }

  syncPurchaseLine() {
    const gs = this.gameState;
    const player = gs?.currentPlayer;
    if (!gs || !player) return;
    const rows = (gs.pendingPurchases || []).filter((row) => row?.owner === player.id && (Number(row.quantity) || 0) > 0);
    if (gs.turnPhase === 'purchase') {
      this._replacePurchase({
        message: formatPurchaseLine(player.name, rows),
        units: rows,
        player,
      });
      return;
    }
    const existing = this._purchaseEntry(player.id, gs.round);
    if (existing?.data?.frozen) return;
    if (!rows.length) return;
    this._replacePurchase({
      message: formatPurchaseLine(player.name, rows),
      units: rows,
      player,
      frozen: true,
    });
  }

  commitPurchaseLine() {
    this.syncPurchaseLine();
    const gs = this.gameState;
    const entry = this._purchaseEntry(gs?.currentPlayer?.id, gs?.round);
    if (entry?.data) entry.data.frozen = true;
  }

  // Log a game action. actor is the seat who did it, when the caller
  // still has that seat after the turn index has moved on.
  log(type, data, actor) {
    if (type === 'purchase') {
      this._replacePurchase(data, actor);
      return;
    }
    this._push(type, data, actor);

    // Cloud fan-out for UI-only actions (phase/move/combat already emit from gameState).
    try {
      if (shouldFanOutActionLogType(type)) {
        emitGameEvent(mapActionLogTypeToKind(type), {
          gameState: this.gameState,
          territory: data?.territory || data?.to || null,
          payload: { action: type, ...data },
        });
      }
    } catch {
      // fail-closed
    }
  }

  _push(type, data, actor) {
    const named = actor && typeof actor === 'object' && (actor.id || actor.name);
    const player = named ? actor : (this.gameState?.currentPlayer || null);
    const actorId = logText(player?.id);
    const actorName = logText(player?.name);
    let stored = (data && typeof data === 'object') ? { ...data } : {};
    delete stored.actor;
    delete stored.actorId;
    delete stored.actorName;
    if (type === 'tech' && stored.message) {
      stored.message = formatTechLogText(stored.message, this.gameState?.gameOptions);
    }
    if (type === 'tech' && stored.tech) {
      stored.tech = formatTechLogText(stored.tech, this.gameState?.gameOptions);
    }
    if (MOVE_LOG_TYPES.has(type) && !stored.moveId) {
      const moveId = claimMoveId(this.entries, this.gameState?.moveHistory, stored, {
        round: this.gameState?.round,
        playerId: actorId,
      });
      if (moveId) stored = { ...stored, moveId };
    }
    const entry = {
      id: Date.now() + Math.random(),
      type,
      data: stored,
      timestamp: new Date(),
      round: this.gameState?.round || 1,
      player: player || null,
      ...(actorId ? { playerId: actorId, actorId } : {}),
      ...(actorName ? { playerName: actorName, actorName } : {}),
    };

    this.entries.push(entry);
    this._writeCloudPhaseLog(entry);

    if (Number.isFinite(this.maxEntries) && this.entries.length > this.maxEntries) {
      this.entries = this.entries.slice(-this.maxEntries);
    }

    try { this.onAppend?.(); } catch { /* panel may be unmounted */ }
    this._schedulePersist();
  }

  hydrateCloudPhaseLog() {
    const merged = mergeLogEntries(this.entries, this.gameState);
    const before = this.entries.map((entry) => `${entry?.type}|${entry?.data?.message || ''}`).join('\n');
    const after = merged.map((entry) => `${entry?.type}|${entry?.data?.message || ''}`).join('\n');
    if (before === after) return;
    this.entries = merged;
    try { this.onAppend?.(); } catch { /* panel may be unmounted */ }
    this._schedulePersist();
  }

  _writeCloudPhaseLog(entry, opts = {}) {
    const gs = this.gameState;
    if (!gs || !entry) return;
    if (opts.drop) {
      const id = String(entry.logId || entry.id || '');
      if (id && Array.isArray(gs.phaseLog)) {
        gs.phaseLog = gs.phaseLog.filter((row) => String(row?.id || '') !== id);
      }
      return;
    }
    if (opts.replacePurchase && typeof gs.replacePhaseLogRow === 'function') {
      const who = String(entry.player?.id || entry.playerId || '');
      const round = Math.max(1, Number(entry.round) || 1);
      const saved = gs.replacePhaseLogRow((item) => (
        item?.type === 'purchase'
        && Math.max(1, Number(item.round) || 1) === round
        && (!who || String(item.playerId || '') === who)
      ), { ...entry, data: entry.data });
      if (saved?.id) entry.logId = saved.id;
      return;
    }
    if (typeof gs.appendPhaseLog === 'function') {
      const saved = gs.appendPhaseLog(entry);
      if (saved?.id) entry.logId = saved.id;
      return;
    }
    const row = compactPhaseLogRow(entry, (Number(gs._phaseLogSeq) || 0) + 1);
    if (row && Array.isArray(gs.phaseLog)) gs.phaseLog.push(row);
  }

  _schedulePersist() {
    if (this._archived) return;
    if (this._persistTimer) return;
    if (typeof setTimeout !== 'function') {
      this.flush();
      return;
    }
    this._persistTimer = setTimeout(() => {
      this._persistTimer = null;
      this.flush();
    }, ACTION_LOG_PERSIST_MS);
  }

  releaseAfterArchive() {
    if (this._persistTimer) {
      clearTimeout(this._persistTimer);
      this._persistTimer = null;
    }
    this.entries = [];
    this._archived = true;
  }

  flush() {
    if (this._archived) return;
    if (this._persistTimer) {
      clearTimeout(this._persistTimer);
      this._persistTimer = null;
    }
    const storage = actionLogStorage();
    const rows = trimSerializedLog(serializeActionLog(this.entries));
    if (rows.length < this.entries.length) this.entries = this.entries.slice(-rows.length);
    writeActionLog(storage, this.matchId, rows);
  }

  _bindUnloadFlush() {
    if (this._flushBound || typeof globalThis.addEventListener !== 'function') return;
    this._flushBound = true;
    const flush = () => this.flush();
    globalThis.addEventListener('pagehide', flush);
    globalThis.addEventListener('beforeunload', flush);
  }

  // Convenience methods for common actions
  logMove(from, to, units, player) {
    this.log('move', {
      message: formatCombatMoveMessage(player?.name, units, from, to),
      from, to, units,
      color: player.color
    }, player);
  }

  logAttack(from, to, attacker, defender, units) {
    void defender;
    this.log('attack', {
      message: formatCombatMoveMessage(attacker?.name, units, from, to),
      from, to, units: units || [],
      color: attacker?.color
    }, attacker?.id ? attacker : null);
  }

  logCombatResult(territory, result, attacker, defender) {
    const winner = result.winner === 'attacker' ? attacker.name : defender?.name || 'Defender';
    this.log('combat', {
      message: `Battle at ${territory}: ${winner} wins! (${result.attackHits} vs ${result.defenseHits} hits)`,
      territory, result,
      color: result.winner === 'attacker' ? attacker.color : defender?.color || '#888'
    }, attacker?.id ? attacker : null);
  }

  // Log a complete combat summary with attacker, defender, losses, and winner
  logCombatSummary(territory, attacker, defender, attackerLosses, defenderLosses, winner, conquered) {
    const attackerLossStr = attackerLosses.length > 0
      ? attackerLosses.map(u => `${u.quantity} ${u.type}`).join(', ')
      : 'none';
    const defenderLossStr = defenderLosses.length > 0
      ? defenderLosses.map(u => `${u.quantity} ${u.type}`).join(', ')
      : 'none';

    const winnerName = winner === 'attacker' ? attacker.name : defender?.name || 'Defender';
    const outcome = conquered ? 'CONQUERED' : 'DEFENDED';

    const attackerLossMap = {};
    for (const unit of attackerLosses || []) {
      if (unit?.type) attackerLossMap[unit.type] = (attackerLossMap[unit.type] || 0) + (Number(unit.quantity) || 0);
    }
    const defenderLossMap = {};
    for (const unit of defenderLosses || []) {
      if (unit?.type) defenderLossMap[unit.type] = (defenderLossMap[unit.type] || 0) + (Number(unit.quantity) || 0);
    }
    this.log('combat-summary', {
      message: formatCombatBattleLine(territory, attackerLossMap, defenderLossMap, {
        attacker: attacker.name,
        defender: defender?.name || 'Defender',
        attackerForce: attackerLossMap,
        defenderForce: defenderLossMap,
        attackerWon: conquered || winner === 'attacker',
      }),
      detail: formatCombatOutcomeLine(territory, attacker.name, defender?.name || 'Defender', conquered || winner === 'attacker'),
      territory,
      origin: territory,
      attacker: attacker.name,
      defender: defender?.name || 'Defender',
      winner: winnerName,
      conquered,
      attackerLosses: attackerLossMap,
      defenderLosses: defenderLossMap,
      color: winner === 'attacker' ? attacker.color : defender?.color || '#888'
    }, attacker?.id ? attacker : null);
  }

  logCapture(territory, player) {
    this.log('capture', {
      message: `${player.name} captures ${territory}!`,
      territory,
      color: player.color
    }, player);
  }

  logPurchase(units, player) {
    const unitStr = units.map(u => `${u.quantity} ${u.type}`).join(', ');
    this.log('purchase', {
      message: `${player.name} purchased ${unitStr}`,
      units,
      color: player.color
    }, player);
  }

  logCapitalPlacement(territory, player) {
    const line = formatCapitalLine(territory);
    this.log('capital', {
      message: line || `${player?.name || 'Player'} placed capital at ${territory}`,
      territory,
      color: player?.color
    }, player);
  }

  logPhaseChange(phase, player) {
    this.log('phase', {
      message: `${player.name}: ${phase}`,
      phase,
      color: player.color
    }, player);
  }

  logTurnStart(player, round) {
    const message = `Round ${round} - ${possessivePhrase(player.name, 'turn')} begins`;
    const already = this.entries.some((entry) => String(entry?.data?.message || '') === message);
    if (already) return;
    this.log('turn', {
      message,
      round,
      color: player.color
    }, player);
  }

  logTechResearch(player, techName, success) {
    if (success) {
      const label = formatTechLogText(techName, this.gameState?.gameOptions);
      this.log('tech', {
        message: `${player.name} unlocked ${label}!`,
        tech: label,
        color: player.color
      }, player);
    } else {
      this.log('tech', {
        message: `${player.name} failed to research technology`,
        color: player.color
      }, player);
    }
  }

  logCardTrade(player, value) {
    this.log('cards', {
      message: `${player.name} traded RISK cards for ${value} IPCs`,
      value,
      color: player.color
    }, player);
  }

  logCardEarned(player, cardType) {
    this.log('card-earned', {
      message: `${player.name} earned a Risk card: ${cardType}`,
      cardType,
      color: player.color
    }, player);
  }

  logIncome(player, amount) {
    this.log('income', {
      message: `${player.name} collected ${amount} IPCs`,
      amount,
      color: player.color
    }, player);
  }

  logInitialPlacement(player, unitType, territory) {
    this.log('placement', {
      message: `${player.name} placed ${unitType} in ${territory}`,
      unitType,
      territory,
      color: player.color
    }, player);
  }

  logNonCombatMove(from, to, units, player) {
    this.log('ncm', {
      message: formatCombatMoveMessage(player?.name, units, from, to),
      from, to, units,
      color: player.color
    }, player);
  }

  logAirDestroyed(rows, copy) {
    const title = copy?.title
      || `${(rows || []).reduce((sum, row) => sum + (Number(row?.quantity) || 0), 0)} aircraft will be destroyed for lack of a landing site`;
    const lines = copy?.lines || (rows || []).map((row) => `${row.quantity}x ${row.type} in ${row.territory}`);
    this.log('air-destroyed', {
      message: lines.length ? `${title}: ${lines.join('; ')}` : title,
      rows,
      lines,
    });
  }

  logMobilize(player, units, territory) {
    const rows = (Array.isArray(units) ? units : [])
      .filter((unit) => unit?.type && (Number(unit.quantity) || 0) > 0);
    if (!rows.length) {
      this.log('mobilize', {
        message: `${player?.name || 'Player'} mobilized units`,
        territory,
        units: [],
        color: player?.color,
      }, player);
      return;
    }
    // One stored line per unit type so the Mobilize list, a reload, and the
    // flat archive all name each type and place separately.
    for (const unit of rows) {
      const quantity = Number(unit.quantity) || 1;
      this.log('mobilize', {
        message: formatMobilizeLine(quantity, unit.type, territory),
        territory,
        units: [{ type: unit.type, quantity }],
        color: player?.color,
      }, player);
    }
  }

  // Drop one placed unit from the most recent matching Mobilize line for
  // this player and turn. The phase lists what is still on the board.
  // Stays on this device. No Undo line: that wording is for movement only.
  unlogMobilize(placement) {
    const unitType = placement?.unitType;
    const territory = String(placement?.territory || '').replace(/\s+/g, ' ').trim();
    const owner = placement?.owner || this.gameState?.currentPlayer?.id || '';
    const round = Math.max(1, Number(this.gameState?.round) || 1);
    if (!unitType || !territory) return false;
    for (let i = this.entries.length - 1; i >= 0; i--) {
      const entry = this.entries[i];
      if (!entry || entry.type !== 'mobilize') continue;
      const entryRound = Math.max(1, Number(entry.round || entry.data?.round) || 1);
      if (entryRound !== round) continue;
      const entryOwner = entry.player?.id || entry.playerId || '';
      if (owner && entryOwner && entryOwner !== owner) continue;
      if (String(entry.data?.territory || '').replace(/\s+/g, ' ').trim() !== territory) continue;
      const units = Array.isArray(entry.data?.units) ? entry.data.units : [];
      const at = units.findIndex((unit) => unit?.type === unitType && (Number(unit.quantity) || 0) > 0);
      if (at < 0) continue;
      units[at].quantity = (Number(units[at].quantity) || 1) - 1;
      if (units[at].quantity <= 0) units.splice(at, 1);
      if (!units.length) this.entries.splice(i, 1);
      else {
        entry.data.units = units;
        entry.data.message = units
          .map((unit) => formatMobilizeLine(unit.quantity, unit.type, territory))
          .filter(Boolean)
          .join('; ');
      }
      this._writeCloudPhaseLog(units.length ? entry : { ...entry, data: { ...(entry.data || {}), message: '' } }, {
        drop: !units.length,
      });
      try { this._schedulePersist(); } catch { /* private mode */ }
      return true;
    }
    return false;
  }

  // Combat Move and Non-Combat Move only. The caller is undoMoveAt, which
  // already refuses every other phase. Stays on this device.
  logMoveUndo(move) {
    const units = Array.isArray(move?.units) ? move.units : [];
    const gs = this.gameState;
    const key = undoTargetKey(gs?.round, gs?.currentPlayer?.id, move?.id);
    const route = `${String(move?.from ?? '')}\n${String(move?.to ?? '')}\n${unitSignature(units)}`;
    const candidates = key
      ? this.entries.filter((entry) => moveLineKey(entry) === key && routeSignature(entry) === route)
      : [];
    this.logLocal('undo-move', {
      message: formatUndoLine(units, move?.from, move?.to),
      from: move?.from || '',
      to: move?.to || '',
      units,
      ...(candidates.length === 1 ? { undoOf: key } : {}),
    }, gs?.currentPlayer);
  }

  // Note: Visual rendering methods removed - display is handled by PlayerPanel's Log tab

  // Get entries for save/load
  toJSON() {
    return this.entries.map(e => ({
      type: e.type,
      data: e.data,
      timestamp: e.timestamp instanceof Date ? e.timestamp.toISOString() : e.timestamp,
      round: e.round,
      ...(e.player?.id || e.playerId ? { playerId: e.player?.id || e.playerId } : {}),
      ...(e.player?.name || e.playerName ? { playerName: e.player?.name || e.playerName } : {}),
      ...(e.actorId ? { actorId: e.actorId } : {}),
      ...(e.actorName ? { actorName: e.actorName } : {}),
    }));
  }

  loadFromJSON(data) {
    this.entries = (Array.isArray(data) ? data : []).map(e => {
      const playerId = String(e?.playerId || '');
      const playerName = String(e?.playerName || e?.actorName || '');
      const actorId = String(e?.actorId || '');
      const player = (playerId || playerName)
        ? {
          ...(playerId ? { id: playerId } : {}),
          ...(playerName ? { name: playerName } : {}),
        }
        : (e?.player || null);
      return {
        ...e,
        id: Date.now() + Math.random(),
        timestamp: new Date(e.timestamp),
        player,
        ...(playerId ? { playerId } : {}),
        ...(actorId ? { actorId } : {}),
      };
    });
    this._render();
  }
}

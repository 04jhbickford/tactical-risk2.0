// Live action-log keys. The game save does not import the panel. My Games
// decides which online matches are still resumable: the same list filter
// the menu uses, plus the desktop autosave.

import { readLastMatch, recoverMyGamesOnLoad, shouldListGameInMyGames } from '../multiplayer/lastMatch.js';

export const ACTION_LOG_STORAGE_PREFIX = 'tacticalRisk_actionLog_';
export const RESUMABLE_ONLINE_GAMES_KEY = 'tacticalRisk_resumableGames';

export function actionLogStorageKey(matchId) {
  const id = String(matchId || '').replace(/[^\w.-]/g, '').slice(0, 48);
  return id ? `${ACTION_LOG_STORAGE_PREFIX}${id}` : '';
}

export function onlineActionLogMatchId(gameId) {
  const id = String(gameId || '').replace(/[^\w.-]/g, '').slice(0, 32);
  return id ? `online.${id}` : '';
}

export function gameIdFromOnlineLogMatchId(matchId) {
  const id = String(matchId || '');
  return id.startsWith('online.') ? id.slice('online.'.length) : '';
}

export function resolveActionLogMatchId(gameState) {
  if (gameState?.isMultiplayer) {
    const gameId = gameState.syncManager?.gameId || gameState.onlineGameId || '';
    const derived = onlineActionLogMatchId(gameId);
    if (derived) return derived;
  }
  return String(gameState?.localMatchId || '');
}

export function storageKeys(storage) {
  if (!storage || typeof storage.key !== 'function') return [];
  const keys = [];
  const count = Number(storage.length) || 0;
  for (let i = 0; i < count; i += 1) {
    const key = storage.key(i);
    if (key) keys.push(key);
  }
  return keys;
}

export function forgetActionLog(storage, matchId) {
  const key = actionLogStorageKey(matchId);
  if (!key || !storage?.removeItem) return;
  try { storage.removeItem(key); } catch { /* private mode */ }
}

function readResumableOnlineGames(storage) {
  try {
    const parsed = JSON.parse(storage?.getItem?.(RESUMABLE_ONLINE_GAMES_KEY) || 'null');
    return Array.isArray(parsed) ? parsed.filter((game) => game && game.id) : [];
  } catch {
    return [];
  }
}

function writeResumableOnlineGames(storage, games) {
  if (!storage?.setItem) return;
  try {
    storage.setItem(RESUMABLE_ONLINE_GAMES_KEY, JSON.stringify(games));
  } catch { /* the autosave still wins */ }
}

// Remember a match My Games can still open. Save & Exit forgets lastMatch
// and must not forget this list.
export function rememberResumableOnlineGame(storage, game) {
  const id = String(game?.id || '');
  if (!id) return;
  const status = game?.status || 'active';
  const games = readResumableOnlineGames(storage).filter((row) => row.id !== id);
  games.push({ id, status });
  writeResumableOnlineGames(storage, games);
}

export function forgetResumableOnlineGame(storage, gameId) {
  const id = String(gameId || '');
  if (!id) return;
  const games = readResumableOnlineGames(storage).filter((row) => row.id !== id);
  writeResumableOnlineGames(storage, games);
}

// Same listing My Games uses: active or starting games, plus a last-match
// stub when that match is still listable.
export function resumableOnlineGames(storage) {
  const cached = readResumableOnlineGames(storage);
  let lastMatch = null;
  try { lastMatch = readLastMatch(storage); } catch { lastMatch = null; }
  return recoverMyGamesOnLoad({ games: cached, lastMatch });
}

export function resumableActionLogMatchIds(storage, gameState) {
  const ids = new Set();
  const current = resolveActionLogMatchId(gameState);
  if (current) ids.add(current);
  try {
    const raw = storage?.getItem?.('tacticalRisk_autoSave');
    const save = raw ? JSON.parse(raw) : null;
    if (save && !save.isMultiplayer && save.localMatchId) ids.add(String(save.localMatchId));
  } catch { /* a broken autosave is not a resume target */ }
  for (const game of resumableOnlineGames(storage)) {
    if (!shouldListGameInMyGames(game)) continue;
    const id = onlineActionLogMatchId(game.id);
    if (id) ids.add(id);
  }
  return ids;
}

export function sweepStaleActionLogs(storage, keepMatchIds) {
  const keep = new Set();
  const list = keepMatchIds instanceof Set ? [...keepMatchIds] : [].concat(keepMatchIds || []);
  for (const id of list) {
    const key = actionLogStorageKey(id);
    if (key) keep.add(key);
  }
  for (const key of storageKeys(storage)) {
    if (!key.startsWith(ACTION_LOG_STORAGE_PREFIX) || keep.has(key)) continue;
    try { storage.removeItem(key); } catch { /* private mode */ }
  }
}

export function isQuotaError(err) {
  const name = String(err?.name || '');
  if (name === 'QuotaExceededError' || name === 'NS_ERROR_DOM_QUOTA_REACHED') return true;
  return /quota/i.test(String(err?.message || ''));
}

function dropLogKey(storage, key) {
  if (!key) return;
  try { storage?.removeItem?.(key); } catch { /* keep freeing the next key */ }
}

// Stale keys first, then the oldest other resumable log, current match last.
// `write` is one autosave attempt. It runs again after each of those steps.
export function freeActionLogSpaceForAutosave(storage, { currentMatchId, write } = {}) {
  if (!storage || typeof write !== 'function') return false;
  const currentKey = actionLogStorageKey(currentMatchId);
  const resumableKeys = new Set();
  for (const id of resumableActionLogMatchIds(storage, { localMatchId: currentMatchId, isMultiplayer: false })) {
    const key = actionLogStorageKey(id);
    if (key) resumableKeys.add(key);
  }
  const keys = storageKeys(storage).filter((key) => key.startsWith(ACTION_LOG_STORAGE_PREFIX));
  const stale = keys.filter((key) => key !== currentKey && !resumableKeys.has(key));
  const other = keys.filter((key) => key !== currentKey && resumableKeys.has(key));
  const retry = () => {
    try {
      return write() === true;
    } catch (err) {
      if (!isQuotaError(err)) throw err;
      return false;
    }
  };
  for (const key of stale) dropLogKey(storage, key);
  if (stale.length && retry()) return true;
  for (const key of other) {
    dropLogKey(storage, key);
    if (retry()) return true;
  }
  if (currentKey && keys.includes(currentKey)) {
    dropLogKey(storage, currentKey);
    if (retry()) return true;
  }
  return false;
}

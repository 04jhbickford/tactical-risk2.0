// Last five game logs on this device. The action log stays out of the
// synced game doc. Newest first. Player-entered text is stored as text
// and escaped when drawn.

import { actionLogLineFacts, forgetActionLog, LOG_UNDO_MARK, undoLinksForActionLog } from './actionLog.js';
import { forgetResumableOnlineGame, gameIdFromOnlineLogMatchId } from '../state/actionLogStorage.js';

export const GAME_LOG_STORAGE_KEY = 'tacticalRisk_gameLogs';
export const GAME_LOG_LIMIT = 5;
// The finished game keeps every line. The menu still lists the last five logs.

export function escapeGameLogText(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function linesFromActionLog(actionLog) {
  return actionLogLineFacts(actionLog).map((fact) => fact.text);
}

function sanitizeUndoLinks(raw, count) {
  if (!Array.isArray(raw) || raw.length !== count) return null;
  const links = raw.map((cell) => {
    if (!Array.isArray(cell)) return null;
    const idxs = [];
    for (const n of cell) {
      if (!Number.isInteger(n) || n < 0 || n >= count || idxs.includes(n)) continue;
      idxs.push(n);
    }
    return idxs.length ? idxs : null;
  });
  return links.some(Boolean) ? links : null;
}

export function loadGameLogs(storage) {
  try {
    const raw = storage?.getItem?.(GAME_LOG_STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    if (!Array.isArray(parsed)) return [];
    return parsed.slice(0, GAME_LOG_LIMIT).map(normalizeLog).filter((row) => row.lines.length || row.players.length);
  } catch {
    return [];
  }
}

// Keep every line already archived. A later snapshot may be shorter
// (a resume that only restored "turn begins") and must not replace them.
export function mergeGameLogLines(previous, incoming) {
  const prev = (Array.isArray(previous) ? previous : []).map((line) => String(line || '').trim()).filter(Boolean);
  const next = (Array.isArray(incoming) ? incoming : []).map((line) => String(line || '').trim()).filter(Boolean);
  if (!prev.length) return next;
  if (next.length >= prev.length && prev.every((line, index) => next[index] === line)) return next;
  const seen = new Set(prev);
  return prev.concat(next.filter((line) => !seen.has(line)));
}

export function rememberGameLog(storage, entry) {
  const next = normalizeLog(entry);
  if (!next.id) return loadGameLogs(storage);
  const existing = loadGameLogs(storage);
  const prior = existing.find((row) => row.id === next.id);
  if (prior) {
    const incoming = next.lines;
    const merged = mergeGameLogLines(prior.lines, incoming);
    const same = merged.length === incoming.length
      && incoming.every((line, index) => merged[index] === line);
    next.lines = merged;
    if (!same) delete next.undoLinks;
    if (!next.players.length) next.players = prior.players;
    next.round = Math.max(prior.round, next.round);
  }
  if (!next.lines.length) return existing;
  const kept = existing.filter((row) => row.id !== next.id);
  const logs = [next, ...kept].slice(0, GAME_LOG_LIMIT);
  try {
    storage?.setItem?.(GAME_LOG_STORAGE_KEY, JSON.stringify(logs));
  } catch {
    /* quota or private mode */
  }
  return logs;
}

// Finished games only. Save & Exit keeps the live key so a resume still
// has every line. The archive merges with any earlier copy of this match.
export function archiveMatchLog(storage, actionLog, gameState) {
  try { actionLog?.flush?.(); } catch { /* archive the lines already in memory */ }
  const snap = snapshotActionLog(actionLog, gameState);
  const logs = snap ? rememberGameLog(storage, snap) : loadGameLogs(storage);
  const matchId = actionLog?.matchId || gameState?.localMatchId;
  forgetActionLog(storage, matchId);
  forgetResumableOnlineGame(storage, gameIdFromOnlineLogMatchId(matchId));
  try { actionLog?.releaseAfterArchive?.(); } catch { /* the key is already gone */ }
  return logs;
}

export function snapshotActionLog(actionLog, gameState, savedAt = Date.now()) {
  const lines = linesFromActionLog(actionLog);
  if (!lines.length || !actionLog?.sessionId) return null;
  const players = (gameState?.players || [])
    .map((player) => String(player?.name || player?.id || '').replace(/\s+/g, ' ').trim().slice(0, 40))
    .filter(Boolean);
  const undoLinks = undoLinksForActionLog(actionLog);
  return {
    id: String(actionLog.sessionId),
    savedAt: Number(savedAt) || Date.now(),
    round: Math.max(1, Number(gameState?.round) || 1),
    players,
    lines,
    ...(undoLinks && undoLinks.length === lines.length ? { undoLinks } : {}),
  };
}

function normalizeLog(entry) {
  const lines = Array.isArray(entry?.lines)
    ? entry.lines.map((line) => String(line || '').replace(/\s+/g, ' ').trim()).filter(Boolean)
    : [];
  const players = Array.isArray(entry?.players)
    ? entry.players.map((name) => String(name || '').replace(/\s+/g, ' ').trim().slice(0, 40)).filter(Boolean).slice(0, 8)
    : [];
  const undoLinks = sanitizeUndoLinks(entry?.undoLinks, lines.length);
  return {
    id: String(entry?.id || '').slice(0, 40),
    savedAt: Number(entry?.savedAt) || 0,
    round: Math.max(1, Number(entry?.round) || 1),
    players,
    lines,
    ...(undoLinks ? { undoLinks } : {}),
  };
}

export function renderGameLogsPage({ logs = [], openId = '' } = {}) {
  const open = logs.find((row) => row.id === openId) || null;
  if (open) return renderGameLogDetail(open);
  return `
    <div class="lobby-my-games lobby-game-logs">
      <div class="setup-header">
        <button class="back-btn" data-action="back" type="button" aria-label="Back">
          <svg viewBox="0 0 24 24" fill="currentColor"><path d="M20 11H7.83l5.59-5.59L12 4l-8 8 8 8 1.41-1.41L7.83 13H20v-2z"/></svg>
        </button>
        <div class="setup-title">
          <h2>Game Logs</h2>
        </div>
      </div>
      <div class="games-list">
        ${logs.length === 0 ? `
          <div class="empty-state">
            <h3>No game logs yet</h3>
          </div>
        ` : logs.map((row) => `
          <button class="game-item game-log-row" type="button" data-action="open-game-log" data-log-id="${escapeGameLogText(row.id)}">
            <span class="game-log-row-title">Round ${row.round}</span>
            <span class="game-log-row-meta">${escapeGameLogText(row.players.join(', ') || 'Local game')}</span>
          </button>
        `).join('')}
      </div>
    </div>
  `;
}

function renderGameLogDetail(row) {
  const links = Array.isArray(row.undoLinks) ? row.undoLinks : [];
  const undone = new Set();
  const undoAt = new Set();
  links.forEach((cell, index) => {
    if (!Array.isArray(cell) || !cell.length) return;
    undoAt.add(index);
    for (const n of cell) if (Number.isInteger(n)) undone.add(n);
  });
  const lines = row.lines.map((line, index) => {
    const text = escapeGameLogText(line);
    if (undoAt.has(index)) {
      return `<li class="game-log-undo"><span class="game-log-undo-mark" aria-hidden="true">${LOG_UNDO_MARK}</span><span class="game-log-undo-text">${text}</span></li>`;
    }
    if (undone.has(index)) return `<li class="game-log-undone">${text}</li>`;
    return `<li>${text}</li>`;
  }).join('');
  return `
    <div class="lobby-my-games lobby-game-logs">
      <div class="setup-header">
        <button class="back-btn" data-action="back" type="button" aria-label="Back">
          <svg viewBox="0 0 24 24" fill="currentColor"><path d="M20 11H7.83l5.59-5.59L12 4l-8 8 8 8 1.41-1.41L7.83 13H20v-2z"/></svg>
        </button>
        <div class="setup-title">
          <h2>Round ${row.round}</h2>
          <p>${escapeGameLogText(row.players.join(', '))}</p>
        </div>
      </div>
      <ol class="game-log-lines">${lines}</ol>
    </div>
  `;
}
